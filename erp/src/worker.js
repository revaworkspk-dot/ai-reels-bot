// Cloudflare Worker + one Durable Object holding the Desk's database (built-in SQLite), its stored files and its job queue.
// Locked by default: without Cloudflare Access settings every request is refused.
// Test mode (owners' decision 7 Dec 2026, to try the system before sign-in is set up): when the secret TEST_KEY is set, the private
// link /enter?k=<TEST_KEY> (optionally &as=sara) signs the browser in as a stand-in owner for 7 days. Test mode has its OWN database
// ("test"), so nothing created while trying things out - people, agent keys, records - exists in the real one ("live").
import { findPhotos } from "./photofind.js";
import { DurableObject } from "cloudflare:workers";
import { accessEmail } from "./access.js";
import { migrate, handle, handlePublic, handleHook, runAgents, userForEmail, userForTokenHash, testUser, sha256, HttpError, makeKit, getBlob, setEmailHalt, staleBackupAlert, STALE_BACKUP_HOURS } from "./core.js";
import { snapshot, makeBackup, prune, listBackups, readManifest, readBackup, restoreRows, checkCounts, backupKeys, tablesOf, logBackup, lastLog, LOG_SCHEMA, ID_RE, afterRestore } from "./backup.js";
import { runJobs, runOutbox, runAssistant, runEmail } from "./jobs.js";
import { replyMime, newMime, MAX_MAIL } from "./mail.js";
import { dueReminders, sentReminder, reminderText, reminderFiles } from "./modules/reminders.js";
import { EmailMessage } from "cloudflare:email";
import { claude } from "./ai.js";
import { metaClient, hearer, signatureOk, challenge, takeHook, staffMap, nextDue, runWhatsApp, sendQuestions, sendReminderWa } from "./whatsapp.js";
import { runLeads, sendStaffReplies, chaseHandoffs, rescueAlerts, rescueDue } from "./leads.js";
import { verifyGithubToken } from "./oidc.js";
import { VIDEO, MAX_VIDEO } from "./modules/marketing-library.js";

const TEST_PEOPLE = ["fahad", "sara"];
const testKey = (env) => (typeof env.TEST_KEY === "string" && env.TEST_KEY.length >= 32 ? env.TEST_KEY : null);
const testCookie = (key, who) => sha256(`desk-test:${who}:${key}`);
function testPerson(request, env) {
  const key = testKey(env), m = /(?:^|;\s*)desk_test=([a-z]+)\.([0-9a-f]{64})(?:;|$)/.exec(request.headers.get("cookie") || "");
  if (!key || !m || !TEST_PEOPLE.includes(m[1])) return null;
  return testCookie(key, m[1]) === m[2] ? m[1] : null;
}
const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
/** Counts a webhook call and keeps its time (settings key -> { n, last }); read by the wa-status hook. */
const markHook = (sql, key) => { const v = (() => { try { return JSON.parse(sql.all("SELECT value FROM settings WHERE entity = '*' AND key = ?", key)[0]?.value || "{}"); } catch { return {}; } })(), t = new Date().toISOString();
  sql.run("INSERT INTO settings (entity, key, value, updated_at) VALUES ('*', ?, ?, ?) ON CONFLICT (entity, key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at", key, JSON.stringify({ n: (+v.n || 0) + 1, last: t }), t); };
const storeOf = (env) => env.ERP.get(env.ERP.idFromName(testKey(env) ? "test" : "live"));
const MAX_UPLOAD = 15 * 1024 * 1024;

export class ErpStore extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    setEmailHalt(env); // email kill switch (EMAIL_HALT, decision 237)
    const s = ctx.storage.sql, bin = (v) => (v instanceof Uint8Array ? v.buffer.slice(v.byteOffset, v.byteOffset + v.byteLength) : v);
    this.sql = { all: (q, ...p) => s.exec(q, ...p.map(bin)).toArray(), run: (q, ...p) => { s.exec(q, ...p.map(bin)); }, atomic: (fn) => ctx.storage.transactionSync(fn) };
    this.tx = (fn) => ctx.storage.transactionSync(() => fn(this.sql));
    migrate(this.sql);
    this.sql.run(LOG_SCHEMA);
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
  /** A verified call from one of our bots (/hooks/reels). */
  hook(name, body) { return this.guard((sql) => handleHook(sql, name, body, this.opts())); }
  /** The queue: Claude jobs, then anything waiting to be sent out. */
  async work() { await runJobs({ tx: this.tx, ai: claude(this.env), opts: this.opts() }); await runOutbox({ tx: this.tx, env: this.env }); await this.sendReminders();
    try { await sendStaffReplies({ tx: this.tx, wa: metaClient(this.env) }); } catch (e) { console.error(e); } // staff replies to WhatsApp leads
    try { await rescueAlerts({ tx: this.tx, mail: this.mailer(), base: this.env.DESK_URL || "https://desk.shortlist.ae", opts: this.opts() }); } catch (e) { console.error(e); } } // lead alerts WhatsApp did not deliver: email + Desk task
  /** A plain email from the Desk to a Desk person (Cloudflare Email Sending), or null when email is off or halted (decision 237). */
  mailer() { if (!this.env.SEND_EMAIL || setEmailHalt(this.env)) return null; const from = this.env.REMINDER_FROM || "reminders@desk.shortlist.ae";
    return (to, subject, text) => this.env.SEND_EMAIL.send(new EmailMessage(from, to, newMime({ from, to, subject, text }))); }
  /** Reminders that are due (src/modules/reminders.js), by email and / or WhatsApp. A channel that is not connected leaves its reminders waiting. */
  async sendReminders() {
    const halt = setEmailHalt(this.env), on = !!this.env.SEND_EMAIL && !halt, from = this.env.REMINDER_FROM || "reminders@desk.shortlist.ae", wa = metaClient(this.env);
    const due = this.tx((sql) => {
      sql.run("INSERT INTO settings (entity, key, value, updated_at) VALUES ('*', 'reminders.sending', ?, ?) ON CONFLICT (entity, key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at", JSON.stringify(halt ? "halted" : on ? `on:${from}` : "off"), new Date().toISOString());
      if (testKey(this.env)) return [];
      const list = dueReminders(sql).filter((r) => (r.channel === "whatsapp" ? wa : r.channel === "both" ? on && wa : on));
      for (const r of list) sql.run("UPDATE reminders SET status = 'sending', updated_at = ? WHERE id = ?", new Date().toISOString(), r.id); // claimed: a second check does not send it twice
      return list;
    });
    for (const r of due) {
      const attachments = this.tx((sql) => reminderFiles(sql, r, getBlob)), results = r.channel === "email" ? [] : await sendReminderWa({ tx: this.tx, wa, r, files: attachments }); // the files go on WhatsApp too (9 Dec)
      if (r.channel !== "whatsapp") for (const to of r.recipients.split(",").filter(Boolean)) {
        try { await this.env.SEND_EMAIL.send(new EmailMessage(from, to, newMime({ from, to, subject: r.title, text: reminderText(r), attachments }))); results.push({ to, ok: true }); }
        catch (e) { results.push({ to, ok: false, error: String(e?.message || e) }); }
      }
      this.tx((sql) => sentReminder(sql, r, results));
    }
  }
  /** The daily round: house agents, then the queue, then their questions by WhatsApp. */
  async tick() { this.tx((sql) => runAgents(sql, { test: !!testKey(this.env) })); await this.work(); await this.questions(); }
  /** New "Questions for you" to owners and managers by WhatsApp (08:00-20:00 UAE time). */
  async questions() { const wa = metaClient(this.env);
    try { await sendQuestions({ tx: this.tx, wa }); } catch (e) { console.error(e); }
    try { await chaseHandoffs({ tx: this.tx, wa, base: this.env.DESK_URL || "https://desk.shortlist.ae" }); } catch (e) { console.error(e); } } // leads still waiting for a person
  /** A WhatsApp webhook call, already checked against Meta's signature: keep it, then work on it a few seconds later (photos in a burst go together). */
  async whatsappIn(body) {
    const seen = []; this.tx((sql) => { takeHook(sql, body, seen, staffMap(this.env.WHATSAPP_STAFF)); markHook(sql, "whatsapp.hook_ok"); });
    const wa = metaClient(this.env); // blue ticks and "typing…" straight away, while the Desk works
    if (wa) await Promise.all(seen.map((id) => wa.read(id).catch(() => {})));
    const due = this.tx((sql) => nextDue(sql) ?? (rescueDue(sql) ? Date.now() + 1000 : null)), cur = await this.ctx.storage.getAlarm(); // a lead alert Meta reports undelivered is rescued at once
    if (due && (!cur || cur > due)) await this.ctx.storage.setAlarm(due);
  }
  /** A webhook call whose signature did not match (decision 265: counted, so the WhatsApp check can tell a wrong app secret). */
  whatsappRejected() { this.tx((sql) => markHook(sql, "whatsapp.hook_rejected")); }
  async alarm() {
    const w = { tx: this.tx, ai: claude(this.env), wa: metaClient(this.env), hear: hearer(this.env), opts: this.opts(), base: this.env.DESK_URL || "https://desk.shortlist.ae" };
    try { await runWhatsApp(w); } catch (e) { console.error(e); }
    try { await runLeads(w); } catch (e) { console.error(e); }
    const due = this.tx((sql) => nextDue(sql));
    if (due) await this.ctx.storage.setAlarm(Math.max(due, Date.now() + 1000));
    await this.work();
  }
  /** An email to the Desk (see mail.js). Returns the reply to send, or null. */
  async email(raw, envelopeFrom, owners) {
    const out = await runEmail({ tx: this.tx, ai: claude(this.env), raw: new Uint8Array(raw), envelopeFrom, owners, base: this.env.DESK_URL || "https://desk.shortlist.ae", opts: this.opts() });
    await this.work(); // anything the request queued (document reading, outbox) runs now
    return out;
  }
  mailNote(to, note) { this.tx((sql) => sql.run("UPDATE mail_in SET note = ? WHERE id = (SELECT id FROM mail_in WHERE from_addr = ? ORDER BY id DESC LIMIT 1)", note, String(to).toLowerCase())); }
  // ---------- backups (src/backup.js; bucket BACKUPS in R2, keys BACKUP_KEY / BACKUP_KEY_DESK) ----------
  backupState() {
    if (testKey(this.env)) return "Backups are off in test mode (only the live Desk is backed up).";
    if (!this.env.BACKUPS) return "Backups are off: no storage bucket is connected (see docs/go-live-keys.md, \"Backups\").";
    if (!backupKeys(this.env).length) return "Backups are off: no backup key is set.";
    return null;
  }
  /** Take a backup now (kind daily / manual / before-restore), then drop old ones. Never throws: the result says what happened. */
  async backup(kind = "daily", by = null) {
    const off = this.backupState();
    if (off) { logBackup(this.sql, { kind: "backup", ok: false, by, note: off }); return { ok: false, error: off }; }
    try {
      const snap = snapshot(this.sql); // taken in one go, before any waiting
      const m = await makeBackup({ bucket: this.env.BACKUPS, keys: backupKeys(this.env), kind, snap });
      logBackup(this.sql, { kind: "backup", ok: true, ref: m.id, rows: m.rows, bytes: m.bytes, by, note: kind });
      let pruned = [];
      try { pruned = await prune(this.env.BACKUPS); if (pruned.length) logBackup(this.sql, { kind: "prune", ok: true, note: `${pruned.length} old backup(s) removed` }); }
      catch (e) { logBackup(this.sql, { kind: "prune", ok: false, note: String(e?.message || e) }); }
      return { ok: true, id: m.id, rows: m.rows, bytes: m.bytes, pruned: pruned.length };
    } catch (e) { const note = String(e?.message || e); logBackup(this.sql, { kind: "backup", ok: false, by, note }); return { ok: false, error: note }; }
  }
  /** Hourly check: a backup when the newest good one is over 22 hours old; a restore drill when the last good drill is over 7 days old. */
  async hourly() {
    if (this.backupState()) return;
    const age = (row) => (row ? (Date.now() - Date.parse(row.at)) / 36e5 : Infinity);
    if (age(lastLog(this.sql, "backup")) > 22 && age(lastLog(this.sql, "backup", false)) > 0.9) await this.backup("daily");
    const last = lastLog(this.sql, "backup");
    if (age(last) > STALE_BACKUP_HOURS) this.tx((sql) => staleBackupAlert(sql, { hours: age(last), last })); // a task for the owners (Admin > Backups shows a warning too)
    if (last && age(lastLog(this.sql, "drill", false)) > 7 * 24) await this.drill(last.ref);
  }
  /** Restore drill: a separate empty copy of the Desk ("drill") takes the backup, every table's rows are counted, then it is emptied. */
  async drill(id) {
    try {
      const r = await this.env.ERP.get(this.env.ERP.idFromName("drill")).drillRun(id);
      logBackup(this.sql, { kind: "drill", ok: r.ok, ref: id, rows: r.rows, note: r.ok ? "restored into an empty copy and every table's rows counted" : r.note });
      return r;
    } catch (e) { const note = String(e?.message || e); logBackup(this.sql, { kind: "drill", ok: false, ref: id, note }); return { ok: false, note }; }
  }
  /** Runs only on the "drill" instance. */
  async drillRun(id) {
    const { manifest, texts } = await readBackup(this.env.BACKUPS, "live", id, backupKeys(this.env));
    const result = this.tx((sql) => {
      restoreRows({ all: sql.all, run: sql.run }, manifest, texts);
      const counts = Object.fromEntries(tablesOf(sql).map((t) => [t, sql.all(`SELECT COUNT(*) AS n FROM ${t}`)[0].n]));
      return checkCounts(manifest, counts);
    });
    this.tx((sql) => { for (const t of tablesOf(sql)) sql.run(`DELETE FROM ${t}`); }); // nothing is kept in the drill copy
    return { ok: result.ok, rows: manifest.rows, note: result.ok ? null : `Counts differ: ${[...result.wrong, ...result.missing.map((t) => t + " missing")].join("; ").slice(0, 400)}` };
  }
  owner(who, owners) {
    const user = this.tx((sql) => this.userOf(who, owners)(sql));
    if (!user || user.role !== "owner" || !user.active) throw new HttpError(403, "Only an owner can see or use backups");
    return user;
  }
  /** Admin > Backups. Owners only. */
  async backups(who, owners, req) {
    try {
      const user = this.owner(who, owners);
      if (req.method === "GET") {
        const off = this.backupState(), log = this.sql.all("SELECT * FROM backup_log ORDER BY id DESC LIMIT 40");
        let list = [];
        if (!off) for (const id of (await listBackups(this.env.BACKUPS)).slice(0, 60)) {
          try { const m = await readManifest(this.env.BACKUPS, "live", id); list.push({ id, at: m.at, kind: m.kind, rows: m.rows, bytes: m.bytes, parts: m.parts.length }); }
          catch { list.push({ id, error: "unreadable manifest" }); }
        }
        const last = lastLog(this.sql, "backup"), hours = last ? (Date.now() - Date.parse(last.at)) / 36e5 : null;
        return { status: 200, data: { off, last, last_drill: lastLog(this.sql, "drill", false), log, list, stale: !off && (hours == null ? list.length > 0 : hours > STALE_BACKUP_HOURS), stale_hours: hours == null ? null : Math.round(hours) } };
      }
      const body = req.body || {};
      if (req.action === "now") { const r = await this.backup("manual", user.id); return { status: r.ok ? 200 : 500, data: r.ok ? r : { error: r.error } }; }
      if (req.action === "drill") { const r = await this.drill(String(body.id || lastLog(this.sql, "backup")?.ref || "")); return { status: r.ok ? 200 : 500, data: r.ok ? r : { error: r.note } }; }
      if (req.action === "restore") {
        const id = String(body.id || "");
        if (!ID_RE.test(id)) throw new HttpError(400, "Pick a backup");
        if (body.confirm !== id) throw new HttpError(400, `To restore, type the backup's name exactly: ${id}`);
        const off = this.backupState(); if (off) throw new HttpError(503, off);
        const { manifest, texts } = await readBackup(this.env.BACKUPS, "live", id, backupKeys(this.env)); // opened and checked before anything changes
        const safety = await this.backup("before-restore", user.id);
        if (!safety.ok) throw new HttpError(500, `Nothing was changed: the safety backup of today's data failed (${safety.error})`);
        const r = this.tx((sql) => {
          const out = restoreRows({ all: sql.all, run: sql.run }, manifest, texts);
          afterRestore(sql); // what was waiting in the backup does not go out again by itself
          makeKit(sql, user, this.opts()).log("restore", "backup", null, null, null, { backup: id, safety_backup: safety.id, rows: manifest.rows });
          return out;
        });
        logBackup(this.sql, { kind: "restore", ok: true, ref: id, rows: manifest.rows, by: user.id, note: `safety backup ${safety.id} taken first` });
        return { status: 200, data: { ok: true, restored: id, safety_backup: safety.id, skipped: r.skipped } };
      }
      throw new HttpError(404, "Not found");
    } catch (e) { if (e instanceof HttpError) return { status: e.status, data: { error: e.message } }; return { status: 500, data: { error: String(e?.message || e) } }; }
  }
  /** Admin > Import, saving: owners only; the file is checked first (nothing saved), then a "before-import" backup is taken, and only
   *  when it succeeded is the import saved, in one transaction, with the backup's id on it. Test mode has no backups. */
  async importCommit(who, owners, body) {
    try {
      const user = this.owner(who, owners), path = "/api/data-import";
      const check = this.call(who, { method: "POST", path, query: {}, body: { ...body, op: "check" } }, owners);
      if (check.status >= 400) return check;
      let backup = null;
      if (!testKey(this.env)) {
        const b = await this.backup("before-import", user.id);
        if (!b.ok) return { status: 503, data: { error: `Nothing was imported: the backup taken before every import failed (${b.error})` } };
        backup = b.id;
      }
      return this.guard((sql) => handle(sql, this.userOf(who, owners)(sql), { method: "POST", path, query: {}, body, backup }, this.opts()));
    } catch (e) { if (e instanceof HttpError) return { status: e.status, data: { error: e.message } }; throw e; }
  }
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
      if (path === "/hooks/whatsapp") { // Meta's webhook. Cloudflare Access lets only this path through (erp-deploy.yml); every call must carry Meta's signature.
        if (!env.WHATSAPP_APP_SECRET || !env.WHATSAPP_VERIFY_TOKEN) return new Response("Not found", { status: 404 });
        if (request.method === "GET") { const c = challenge(Object.fromEntries(url.searchParams), env.WHATSAPP_VERIFY_TOKEN); return new Response(c ?? "Forbidden", { status: c == null ? 403 : 200, headers: { "content-type": "text/plain" } }); }
        if (request.method !== "POST") return new Response("Not supported", { status: 405 });
        if (+request.headers.get("content-length") > 1024 * 1024) return new Response("Too large", { status: 413 });
        const raw = new Uint8Array(await request.arrayBuffer());
        if (raw.length > 1024 * 1024) return new Response("Too large", { status: 413 });
        if (!signatureOk(raw, request.headers.get("x-hub-signature-256"), env.WHATSAPP_APP_SECRET)) { if (request.headers.get("x-hub-signature-256")) ctx.waitUntil(store().whatsappRejected()); return new Response("Forbidden", { status: 401 }); }
        let body; try { body = JSON.parse(new TextDecoder().decode(raw)); } catch { return new Response("Bad request", { status: 400 }); }
        await store().whatsappIn(body);
        return new Response("ok");
      }
      if (path === "/hooks/library-video") { // decision 165: the library sync bot downloads a person's video from desk-media (GitHub's signed identity, like the hooks below)
        if (request.method !== "POST") return new Response("Not supported", { status: 405 });
        try { await verifyGithubToken((request.headers.get("authorization") || "").replace(/^Bearer\s+/i, ""), { audience: url.hostname, repository: env.GITHUB_REPO }); }
        catch { return new Response("Forbidden", { status: 401 }); }
        if (!env.MEDIA_IN) return json({ error: "Video storage is not connected" }, 503);
        let body; try { body = JSON.parse(await request.text()); } catch { return new Response("Bad request", { status: 400 }); }
        const out = await store().hook("library", { op: "video-key", id: body.id });
        if (!out.data?.key) return json({ error: out.data?.error || "no video" }, 404);
        const obj = await env.MEDIA_IN.get(out.data.key);
        if (!obj) return json({ error: "The video file is missing" }, 404);
        return new Response(obj.body, { headers: { "content-type": obj.httpMetadata?.contentType || "video/mp4", "cache-control": "no-store" } });
      }
      if (path === "/hooks/reels" || path === "/hooks/ads" || path === "/hooks/library" || path === "/hooks/posts" || path === "/hooks/wa-status") { // wa-status: decision 265, counts only // our GitHub bots: the reels bot's cards (pipeline/desk.py), the Meta ads sync
        // (pipeline/meta_ads.py), the photo library sync (pipeline/library_sync.py) and Studio's posts (pipeline/social_post.py).
        // Open in Access (erp-deploy.yml); every call carries GitHub's signed identity token.
        if (request.method !== "POST") return new Response("Not supported", { status: 405 });
        if (+request.headers.get("content-length") > 512 * 1024) return new Response("Too large", { status: 413 });
        try { await verifyGithubToken((request.headers.get("authorization") || "").replace(/^Bearer\s+/i, ""), { audience: url.hostname, repository: env.GITHUB_REPO }); }
        catch { return new Response("Forbidden", { status: 401 }); }
        let body; try { body = JSON.parse(await request.text()); } catch { return new Response("Bad request", { status: 400 }); }
        return after(await store().hook(path.slice(7), body));
      }
      if (!url.pathname.startsWith("/api/")) {
        if (url.pathname === "/enter") { // the private test link: set the cookie, then drop the key from the address bar
          const key = testKey(env), who = TEST_PEOPLE.includes(url.searchParams.get("as")) ? url.searchParams.get("as") : TEST_PEOPLE[0];
          if (!key || sha256(url.searchParams.get("k") || "") !== sha256(key)) return new Response("This test link is wrong or no longer valid.", { status: 403, headers: { "cache-control": "no-store" } });
          return new Response(null, { status: 302, headers: { location: "/", "cache-control": "no-store", "referrer-policy": "no-referrer",
            "set-cookie": `desk_test=${who}.${testCookie(key, who)}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=604800` } });
        }
        if (url.pathname.startsWith("/u/")) return env.ASSETS.fetch(new Request(new URL("/upload.html", url), { headers: request.headers })); // an outside person's private page
        if (url.pathname.startsWith("/s/")) return env.ASSETS.fetch(new Request(new URL("/share.html", url), { headers: request.headers })); // a banker's or auditor's page of a client's annual accounts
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
      const videoUp = path === "/api/library-video" && request.method === "POST"; // decision 165: a library video, streamed into desk-media
      const bare = request.method === "DELETE" && !+(request.headers.get("content-length") || 0) && !request.headers.get("transfer-encoding"); // a Delete button sends no body (10 Dec fix)
      if (request.method !== "GET" && !upload && !videoUp && !isJson && !bare) return json({ error: "Send JSON" }, 415);
      if ((upload || videoUp) && !request.headers.get("x-file-name")) return json({ error: "Send the file name" }, 400); // also stops other sites posting files with a signed-in browser

      const agentToken = request.headers.get("x-agent-token");
      const tester = agentToken ? null : testPerson(request, env);
      const who = agentToken ? { tokenHash: sha256(agentToken) } : tester ? { test: tester } : { email: local ? env.DEV_EMAIL : await accessEmail(request, env) };
      if (!who.tokenHash && !who.email && !who.test) return json({ error: access ? "Please sign in." : "Open the Desk with your private test link." }, 401);
      const owners = (env.OWNER_EMAILS || "").split(",").filter(Boolean);
      if (path === "/api/reel-video" && request.method === "GET") { // a reel's video from our public R2, served from the Desk's own address so a
        // phone can hand the file to WhatsApp (Share to WhatsApp Status, decision 150). Only reel videos; signed-in people only.
        const src = String(query.u || "");
        if (!/^https:\/\/media\.reva-works\.com\/reels\/[\w/-]+\.mp4$/.test(src)) return json({ error: "Not a reel video" }, 400);
        const r = await fetch(src);
        if (!r.ok) return json({ error: `The video could not be fetched (${r.status})` }, 502);
        return new Response(r.body, { headers: { "content-type": "video/mp4", "cache-control": "private, max-age=3600", "content-disposition": 'attachment; filename="reel.mp4"' } });
      }

      if (upload) return after(await store().call(who, { method: "POST", path, query, ...(await readBody(request)) }, owners));
      if (videoUp) {
        if (!env.MEDIA_IN) return json({ error: "Video storage is not connected yet. Deploy the Desk again (erp-deploy.yml) to make it." }, 503);
        const mime = (request.headers.get("content-type") || "").split(";")[0].trim().toLowerCase(), size = +request.headers.get("content-length") || 0;
        if (!VIDEO[mime]) return json({ error: "Videos must be MP4, MOV or WebM" }, 415);
        if (!size) return json({ error: "Send the video's size" }, 411);
        if (size > MAX_VIDEO) return json({ error: "Videos can be up to 95 MB. Shorten or compress it first." }, 413);
        let name = "video"; try { name = decodeURIComponent(request.headers.get("x-file-name") || "video"); } catch { /* keep the default */ }
        const key = `library-video/${crypto.randomUUID()}.${VIDEO[mime]}`;
        await env.MEDIA_IN.put(key, request.body, { httpMetadata: { contentType: mime } });
        const out = await store().call(who, { method: "POST", path: "/api/marketing-library", query: {}, body: { op: "video-in", key, mime, size, name } }, owners);
        if (out.status >= 400) await env.MEDIA_IN.delete(key); // not a writer, or refused: the file does not stay
        return respond(out);
      }
      let body = {};
      if (request.method !== "GET" && !bare) { try { body = await request.json(); } catch { return json({ error: "Send JSON" }, 400); } }
      if (!body || typeof body !== "object" || Array.isArray(body)) return json({ error: "Send a JSON object" }, 400);
      if (path === "/api/assistant" && request.method === "POST") { const out = await store().assistant(who, body, owners); ctx.waitUntil(store().work()); return respond(out); } // anything the chat queued (reading, reminders due now) runs straight after
      if (path === "/api/data-import" && request.method === "POST" && body.op === "commit") return respond(await store().importCommit(who, owners, body)); // backup first, then save
      const bk = /^\/api\/backups(?:\/(now|drill|restore))?$/.exec(path);
      if (bk && (request.method === "GET" ? !bk[1] : request.method === "POST" && bk[1])) return respond(await store().backups(who, owners, { method: request.method, action: bk[1], body }));
      // A new agent gets its key once, here; only the hash is stored.
      let newToken = null;
      delete body.token_hash;
      if (request.method === "POST" && path === "/api/users" && body.role === "agent") {
        newToken = [...crypto.getRandomValues(new Uint8Array(32))].map((b) => b.toString(16).padStart(2, "0")).join("");
        body.token_hash = sha256(newToken);
      }
      if (path === "/api/marketing-library/find" && request.method === "GET") { // search Commons and Openverse first (no database), then the Desk checks the person and marks what it has
        const found = await findPhotos(query.q);
        return after(await store().call(who, { method: "POST", path: "/api/marketing-library", query: {}, body: { op: "found", ...found } }, owners));
      }
      const out = await store().call(who, { method: request.method, path, query, body }, owners);
      if (newToken && out.status === 201) out.data.token = newToken;
      return after(out);
    } catch (e) {
      if (e instanceof HttpError) return json({ error: e.message }, e.status);
      throw e;
    }
  },
  /** 03:00 UTC: the daily round. Every 15 minutes: due email reminders, and the backup check (a backup if the last good one is over 22 hours old, a weekly restore drill). */
  async scheduled(event, env, ctx) {
    const store = storeOf(env);
    ctx.waitUntil(event.cron === "0 3 * * *" ? store.tick() : Promise.all([store.hourly(), store.sendReminders(), store.questions()]));
  },
  /** Email Routing sends mail for the Desk's address here. Unknown or unverified senders get no answer at all. */
  async email(message, env) {
    if (message.rawSize > MAX_MAIL) { message.setReject("Messages to the Desk can be up to 20 MB."); return; }
    const raw = await new Response(message.raw).arrayBuffer(), store = storeOf(env);
    const out = await store.email(raw, message.from, (env.OWNER_EMAILS || "").split(",").filter(Boolean));
    if (!out) return;
    if (setEmailHalt(env)) { await store.mailNote(out.to, "No reply sent: email is halted (EMAIL_HALT). The request itself was done."); return; } // decision 237
    try { await message.reply(new EmailMessage(message.to, message.from, replyMime({ from: message.to, ...out }))); }
    catch (e) { await store.mailNote(out.to, `The reply could not be sent: ${String(e?.message || e).slice(0, 300)}`); }
  },
};
