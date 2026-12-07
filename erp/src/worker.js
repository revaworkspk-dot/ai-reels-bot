// Cloudflare Worker + one Durable Object holding the ERP database (built-in SQLite).
// Locked by default: without Cloudflare Access settings every request is refused. No open mode exists in production.
import { DurableObject } from "cloudflare:workers";
import { accessEmail } from "./access.js";
import { migrate, handle, userForEmail, userForTokenHash, hashToken, HttpError } from "./core.js";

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
        const user = who.email ? userForEmail(this.sql, who.email, owners) : userForTokenHash(this.sql, who.tokenHash);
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
    if (!url.pathname.startsWith("/api/")) return env.ASSETS.fetch(request);
    const local = env.DEV_EMAIL && ["localhost", "127.0.0.1"].includes(url.hostname); // local development only
    if (!local && !(env.ACCESS_TEAM_DOMAIN && env.ACCESS_AUD)) return json({ error: "Locked: sign-in is not set up yet." }, 503);
    if (!["GET", "POST", "PATCH", "DELETE"].includes(request.method)) return json({ error: "Not supported" }, 405);
    if (request.method !== "GET" && request.headers.get("content-type")?.split(";")[0] !== "application/json") return json({ error: "Send JSON" }, 415);

    const agentToken = request.headers.get("x-agent-token");
    const who = agentToken ? { tokenHash: await hashToken(agentToken) } : { email: local ? env.DEV_EMAIL : await accessEmail(request, env) };
    if (!who.tokenHash && !who.email) return json({ error: "Please sign in." }, 401);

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
    return json(out.data, out.status);
  },
};
