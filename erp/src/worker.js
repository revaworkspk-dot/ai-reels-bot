// Cloudflare Worker + one Durable Object holding the Desk's database (built-in SQLite), its stored files and its job queue.
// Locked by default: without Cloudflare Access settings every request is refused.
// Test mode (owners' decision 7 Dec 2026, to try the system before sign-in is set up): when the secret TEST_KEY is set, the private
// link /enter?k=<TEST_KEY> (optionally &as=sara) signs the browser in as a stand-in owner for 7 days. Test mode has its OWN database
// ("test"), so nothing created while trying things out - people, agent keys, records - exists in the real one ("live").
import { DurableObject } from "cloudflare:workers";
import { accessEmail } from "./access.js";
import { migrate, handle, handlePublic, runAgents, userForEmail, userForTokenHash, testUser, sha256, HttpError } from "./core.js";
import { runJobs, runOutbox, runAssistant, runEmail } from "./jobs.js";
import { replyMime, MAX_MAIL } from "./mail.js";
import { EmailMessage } from "cloudflare:email";
import { claude } from "./ai.js";

const TEST_PEOPLE = ["fahad", "sara"];
const testKey = (env) => (typeof env.TEST_KEY === "string" && env.TEST_KEY.length >= 32 ? env.TEST_KEY : null);
const testCookie = (key, who) => sha256(`desk-test:${who}:${key}`);
function testPerson(request, env) {
  const key = testKey(env), m = /(?:^|;\s*)desk_test=([a-z]+)\.([0-9a-f]{64})(?:;|$)/.exec(request.headers.get("cookie") || "");
  if (!key || !m || !TEST_PEOPLE.includes(m[1])) return null;
  return testCookie(key, m[1]) === m[2] ? m[1] : null;
}
const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
const storeOf = (env) => env.ERP.get(env.ERP.idFromName(testKey(env) ? "test" : "live"));
const MAX_UPLOAD = 15 * 1024 * 1024;

export class ErpStore extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    const s = ctx.storage.sql, bin = (v) => (v instanceof Uint8Array ? v.buffer.slice(v.byteOffset, v.byteOffset + v.byteLength) : v);
    this.sql = { all: (q, ...p) => s.exec(q, ...p.map(bin)).toArray(), run: (q, ...p) => { s.exec(q, ...p.map(bin)); }, atomic: (fn) => ctx.storage.transactionSync(fn) };
    this.tx = (fn) => ctx.storage.transactionSync(() => fn(this.sql));
    migrate(this.sql);
  }
  opts() { const env = this.env; return { test: !!testKey(env), vaultKey: env.VAULT_KEY, vaultKeyOld: env.VAULT_KEY_OLD, aiOn: !!env.ANTHROPIC_API_KEY, envNames: Object.keys(env).filter((k) => typeof env[k] === "string" && env[k]) }; }
  userOf(who, owners) { return (sql) => (who.test ? testUser(sql, who.test) : who.email ? userForEmail(sql, who.email, owners) : userForTokenHash(sql, who.tokenHash)); }
  guard(fn) { try { return this.tx(fn); } catch (e) { if (e instanceof HttpError) return { status: e.status, data: { error: e.message } }; throw e; } }
  /** who = { email } (already verified), { test } or { tokenHash }. One call = one transaction, so a change and its history line land together. */
  call(who, req, owners) {
    return this.guard((sql) => {
      const user = this.userOf(who, owners)(sql);
      if (!user) return { status: 403, data: { error: "You are not on the list of people who may use this system." } };
      return handle(sql, user, req, this.opts());
    });
  }
  public(token, req) { return this.guard((sql) => handlePublic(sql, token, req, this.opts())); }
  /** The queue: Claude jobs, then anything waiting to be sent out. */
  async work() { await runJobs({ tx: this.tx, ai: claude(this.env), opts: this.opts() }); await runOutbox({ tx: this.tx, env: this.env }); }
  /** The daily round: house agents, then the queue. */
  async tick() { this.tx((sql) => runAgents(sql, { test: !!testKey(this.env) })); await this.work(); }
  /** An email to the Desk (see mail.js). Returns the reply to send, or null. */
  async email(raw, envelopeFrom, owners) {
    const out = await runEmail({ tx: this.tx, ai: claude(this.env), raw: new Uint8Array(raw), envelopeFrom, owners, base: this.env.DESK_URL || "https://desk.shortlist.ae", opts: this.opts() });
    await this.work(); // anything the request queued (document reading, outbox) runs now
    return out;
  }
  mailNote(to, note) { this.tx((sql) => sql.run("UPDATE mail_in SET note = ? WHERE id = (SELECT id FROM mail_in WHERE from_addr = ? ORDER BY id DESC LIMIT 1)", note, String(to).toLowerCase())); }
  async assistant(who, body, owners) {
    try { return { status: 200, data: await runAssistant({ tx: this.tx, ai: claude(this.env), userOf: this.userOf(who, owners), history: body.history || [], text: body.text || "", files: body.files || [], entity: body.entity, opts: this.opts() }) }; }
    catch (e) { if (e instanceof HttpError) return { status: e.status, data: { error: e.message } }; throw e; }
  }
}

async function readBody(request) {
  const type = (request.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
  if (+request.headers.get("content-length") > MAX_UPLOAD) throw new HttpError(413, "Files can be up to 15 MB");
  const bytes = new Uint8Array(await request.arrayBuffer());
  if (bytes.length > MAX_UPLOAD) throw new HttpError(413, "Files can be up to 15 MB");
  let name = "file"; try { name = decodeURIComponent(request.headers.get("x-file-name") || "file"); } catch { /* keep the default */ }
  return { bytes, mime: type, filename: name };
}
function respond(out) {
  if (out.binary) return new Response(out.binary.bytes, { status: 200, headers: { "content-type": out.binary.mime, "cache-control": "private, no-store", "x-content-type-options": "nosniff",
    "content-security-policy": "sandbox; default-src 'none'; style-src 'unsafe-inline'", "content-disposition": `inline; filename*=UTF-8''${encodeURIComponent(out.binary.name || "file")}` } });
  return json(out.data, out.status);
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url), path = url.pathname.replace(/\/$/, "");
    const store = () => storeOf(env), after = (out) => { if (out.wake) ctx.waitUntil(store().work()); return respond(out); };
    try {
      if (!url.pathname.startsWith("/api/")) {
        if (url.pathname === "/enter") { // the private test link: set the cookie, then drop the key from the address bar
          const key = testKey(env), who = TEST_PEOPLE.includes(url.searchParams.get("as")) ? url.searchParams.get("as") : TEST_PEOPLE[0];
          if (!key || sha256(url.searchParams.get("k") || "") !== sha256(key)) return new Response("This test link is wrong or no longer valid.", { status: 403, headers: { "cache-control": "no-store" } });
          return new Response(null, { status: 302, headers: { location: "/", "cache-control": "no-store", "referrer-policy": "no-referrer",
            "set-cookie": `desk_test=${who}.${testCookie(key, who)}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=604800` } });
        }
        if (url.pathname.startsWith("/u/")) return env.ASSETS.fetch(new Request(new URL("/upload.html", url), { headers: request.headers })); // an outside person's private page
        return env.ASSETS.fetch(request);
      }
      const local = env.DEV_EMAIL && ["localhost", "127.0.0.1"].includes(url.hostname); // local development only
      const access = env.ACCESS_TEAM_DOMAIN && env.ACCESS_AUD;
      if (!local && !access && !testKey(env)) return json({ error: "Locked: sign-in is not set up yet." }, 503);
      if (!["GET", "POST", "PATCH", "PUT", "DELETE"].includes(request.method)) return json({ error: "Not supported" }, 405);
      const query = Object.fromEntries(url.searchParams), isJson = request.headers.get("content-type")?.split(";")[0] === "application/json";

      const pub = /^\/api\/public\/([\w-]{20,})$/.exec(path); // through a private link: no sign-in, only what the link allows
      if (pub) {
        if (!["GET", "POST"].includes(request.method)) return json({ error: "Not supported" }, 405);
        const req = { method: request.method, query };
        if (request.method === "POST") Object.assign(req, isJson ? { body: await request.json().catch(() => ({})) } : await readBody(request));
        return after(await store().public(pub[1], req));
      }

      const upload = path === "/api/upload" && request.method === "POST";
      if (request.method !== "GET" && !upload && !isJson) return json({ error: "Send JSON" }, 415);
      if (upload && !request.headers.get("x-file-name")) return json({ error: "Send the file name" }, 400); // also stops other sites posting files with a signed-in browser

      const agentToken = request.headers.get("x-agent-token");
      const tester = agentToken ? null : testPerson(request, env);
      const who = agentToken ? { tokenHash: sha256(agentToken) } : tester ? { test: tester } : { email: local ? env.DEV_EMAIL : await accessEmail(request, env) };
      if (!who.tokenHash && !who.email && !who.test) return json({ error: access ? "Please sign in." : "Open the Desk with your private test link." }, 401);
      const owners = (env.OWNER_EMAILS || "").split(",").filter(Boolean);

      if (upload) return after(await store().call(who, { method: "POST", path, query, ...(await readBody(request)) }, owners));
      let body = {};
      if (request.method !== "GET") { try { body = await request.json(); } catch { return json({ error: "Send JSON" }, 400); } }
      if (!body || typeof body !== "object" || Array.isArray(body)) return json({ error: "Send a JSON object" }, 400);
      if (path === "/api/assistant" && request.method === "POST") return respond(await store().assistant(who, body, owners));
      // A new agent gets its key once, here; only the hash is stored.
      let newToken = null;
      delete body.token_hash;
      if (request.method === "POST" && path === "/api/users" && body.role === "agent") {
        newToken = [...crypto.getRandomValues(new Uint8Array(32))].map((b) => b.toString(16).padStart(2, "0")).join("");
        body.token_hash = sha256(newToken);
      }
      const out = await store().call(who, { method: request.method, path, query, body }, owners);
      if (newToken && out.status === 201) out.data.token = newToken;
      return after(out);
    } catch (e) {
      if (e instanceof HttpError) return json({ error: e.message }, e.status);
      throw e;
    }
  },
  async scheduled(event, env, ctx) { ctx.waitUntil(storeOf(env).tick()); },
  /** Email Routing sends mail for the Desk's address here. Unknown or unverified senders get no answer at all. */
  async email(message, env) {
    if (message.rawSize > MAX_MAIL) { message.setReject("Messages to the Desk can be up to 20 MB."); return; }
    const raw = await new Response(message.raw).arrayBuffer(), store = storeOf(env);
    const out = await store.email(raw, message.from, (env.OWNER_EMAILS || "").split(",").filter(Boolean));
    if (!out) return;
    try { await message.reply(new EmailMessage(message.to, message.from, replyMime({ from: message.to, ...out }))); }
    catch (e) { await store.mailNote(out.to, `The reply could not be sent: ${String(e?.message || e).slice(0, 300)}`); }
  },
};
