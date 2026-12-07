// Cloudflare Worker + one Durable Object holding the ERP database (built-in SQLite).
// Locked by default: without Cloudflare Access settings every request is refused.
// Test mode (owners' decision 7 Dec 2026, to try the system before sign-in is set up): when the secret TEST_KEY is set,
// the private link /enter?k=<TEST_KEY> (optionally &as=sara; /enter because the home page is a static file that never reaches this code) signs the browser in as a stand-in owner for 7 days.
// Sample data only while it is on. Deleting the TEST_KEY secret ends test mode at once.
const TEST_PEOPLE = ["fahad", "sara"];
const testKey = (env) => (typeof env.TEST_KEY === "string" && env.TEST_KEY.length >= 32 ? env.TEST_KEY : null);
const testCookie = (key, who) => hashToken(`desk-test:${who}:${key}`);
async function testPerson(request, env) {
  const key = testKey(env), m = /(?:^|;\s*)desk_test=([a-z]+)\.([0-9a-f]{64})(?:;|$)/.exec(request.headers.get("cookie") || "");
  if (!key || !m || !TEST_PEOPLE.includes(m[1])) return null;
  return (await testCookie(key, m[1])) === m[2] ? m[1] : null;
}
import { DurableObject } from "cloudflare:workers";
import { accessEmail } from "./access.js";
import { migrate, handle, userForEmail, userForTokenHash, testUser, hashToken, HttpError } from "./core.js";

const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
export class ErpStore extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    const s = ctx.storage.sql;
    this.sql = { all: (q, ...p) => s.exec(q, ...p).toArray(), run: (q, ...p) => { s.exec(q, ...p); } };
    migrate(this.sql);
  }
  /** who = { email } (already verified) or { tokenHash }. One call = one transaction, so a change and its history line land together. */
  call(who, req, owners) {
    try {
      return this.ctx.storage.transactionSync(() => {
        const user = who.test ? testUser(this.sql, who.test) : who.email ? userForEmail(this.sql, who.email, owners) : userForTokenHash(this.sql, who.tokenHash);
        if (!user) return { status: 403, data: { error: "You are not on the list of people who may use this system." } };
        return handle(this.sql, user, req);
      });
    } catch (e) {
      if (e instanceof HttpError) return { status: e.status, data: { error: e.message } };
      throw e;
    }
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (!url.pathname.startsWith("/api/")) {
      if (url.pathname === "/enter") { // the private test link: set the cookie, then drop the key from the address bar
        const key = testKey(env), who = TEST_PEOPLE.includes(url.searchParams.get("as")) ? url.searchParams.get("as") : TEST_PEOPLE[0];
        if (!key || (await hashToken(url.searchParams.get("k") || "")) !== (await hashToken(key))) return new Response("This test link is wrong or no longer valid.", { status: 403, headers: { "cache-control": "no-store" } });
        return new Response(null, { status: 302, headers: { location: "/", "cache-control": "no-store", "referrer-policy": "no-referrer",
          "set-cookie": `desk_test=${who}.${await testCookie(key, who)}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=604800` } });
      }
      return env.ASSETS.fetch(request);
    }
    const local = env.DEV_EMAIL && ["localhost", "127.0.0.1"].includes(url.hostname); // local development only
    const access = env.ACCESS_TEAM_DOMAIN && env.ACCESS_AUD;
    if (!local && !access && !testKey(env)) return json({ error: "Locked: sign-in is not set up yet." }, 503);
    if (!["GET", "POST", "PATCH", "DELETE"].includes(request.method)) return json({ error: "Not supported" }, 405);
    if (request.method !== "GET" && request.headers.get("content-type")?.split(";")[0] !== "application/json") return json({ error: "Send JSON" }, 415);

    const agentToken = request.headers.get("x-agent-token");
    const tester = agentToken ? null : await testPerson(request, env);
    const who = agentToken ? { tokenHash: await hashToken(agentToken) } : tester ? { test: tester } : { email: local ? env.DEV_EMAIL : await accessEmail(request, env) };
    if (!who.tokenHash && !who.email && !who.test) return json({ error: access ? "Please sign in." : "Open the Desk with your private test link." }, 401);

    let body = {};
    if (request.method !== "GET") { try { body = await request.json(); } catch { return json({ error: "Send JSON" }, 400); } }
    if (!body || typeof body !== "object" || Array.isArray(body)) return json({ error: "Send a JSON object" }, 400);
    // A new agent gets its key once, here; only the hash is stored.
    let newToken = null;
    delete body.token_hash;
    if (request.method === "POST" && /^\/api\/users\/?$/.test(url.pathname) && body.role === "agent") {
      newToken = [...crypto.getRandomValues(new Uint8Array(32))].map((b) => b.toString(16).padStart(2, "0")).join("");
      body.token_hash = await hashToken(newToken);
    }
    const store = env.ERP.get(env.ERP.idFromName("main"));
    const owners = (env.OWNER_EMAILS || "").split(",").filter(Boolean);
    const out = await store.call(who, { method: request.method, path: url.pathname.replace(/\/$/, ""), query: Object.fromEntries(url.searchParams), body }, owners);
    if (newToken && out.status === 201) out.data.token = newToken;
    if (who.test && url.pathname.replace(/\/$/, "") === "/api/me" && out.status === 200) out.data.test = true;
    return json(out.data, out.status);
  },
};
