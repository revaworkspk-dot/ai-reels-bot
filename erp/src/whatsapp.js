// WhatsApp to the Desk (Meta WhatsApp Cloud API). Staff message the Desk's own number; the Desk knows them by the number on their
// Desk user (Admin > Team), does the work as that person through the same assistant as Ask the Desk and Email the Desk, and replies
// with what it did. Strangers get no answer. Also: the assistant's choices as tap-to-answer buttons or lists, reminders by WhatsApp,
// and the house agents' questions sent to owners and managers, answered with one tap.
// Meta's 24-hour rule: the Desk may write freely only within 24 hours of the person's last message to it; outside that window it
// sends an approved template (desk_reminder, desk_question), and the person's tap or reply opens the window again.
// Nothing here messages clients: outward client messages are a later stage, only with the owners' go, always through Approvals.
import { createHmac, timingSafeEqual } from "node:crypto";
import { makeKit, handle, HttpError } from "./core.js";
import { XLSX_MIME } from "./xlsx.js";
import { runAssistant, CONFIRM_FIRST } from "./jobs.js";
import { takeLeadMsg, leadNextDue, takeOver, staffReply } from "./leads.js";

const now = () => new Date().toISOString();
const parse = (v, d) => { try { return v == null ? d : JSON.parse(v); } catch { return d; } };
export const WINDOW_MS = 23.5 * 36e5; // Meta allows 24 hours; half an hour kept in hand
export const QUIET_MS = 6000;          // photos or files sent one after another within 6 seconds go to the assistant as one request
export const TEXT_QUIET_MS = 2000;     // plain text: 2 seconds (owners, 8 Dec: "why the 20 second wait")
export const quietFor = (media) => (media ? QUIET_MS : TEXT_QUIET_MS);
export const LIMITS = { text: 4096, body: 1024, button: 20, buttons: 3, rows: 10, row: 24, rowDesc: 72, listButton: 20 };
const READABLE = (mime) => mime === "application/pdf" || mime === XLSX_MIME || /^image\/(png|jpe?g|webp)$/.test(mime);
const setting = (sql, key, fallback) => parse(sql.all("SELECT value FROM settings WHERE entity = '*' AND key = ?", key)[0]?.value, fallback) ?? fallback;
const cut = (s, n) => { s = String(s ?? "").trim(); return s.length > n ? s.slice(0, n - 1).trimEnd() + "…" : s; };

// ---------- protocol: checking Meta's calls, reading them, shaping messages ----------
/** Meta signs each webhook call: header X-Hub-Signature-256 = "sha256=" + HMAC-SHA256 of the raw body with the app secret. */
export function signatureOk(raw, header, secret) {
  if (!secret || !header || !/^sha256=[0-9a-f]{64}$/i.test(header)) return false;
  const want = Buffer.from(createHmac("sha256", secret).update(Buffer.from(raw)).digest("hex")), got = Buffer.from(header.slice(7).toLowerCase());
  return want.length === got.length && timingSafeEqual(want, got);
}
/** The one-time check when the webhook is set up in Meta: echo hub.challenge when hub.verify_token matches. */
export function challenge(query, token) {
  if (!token || query["hub.mode"] !== "subscribe") return null;
  const a = Buffer.from(String(query["hub.verify_token"] || "")), b = Buffer.from(token);
  return a.length === b.length && timingSafeEqual(a, b) ? String(query["hub.challenge"] || "") : null;
}
/** A webhook body -> { messages: [{ id, from, at, type, text, media, reply }], statuses: [{ id, status, error }] }. */
export function readHook(body) {
  const messages = [], statuses = [];
  for (const e of body?.entry || []) for (const c of e.changes || []) {
    const v = c.value || {}, names = Object.fromEntries((v.contacts || []).map((x) => [String(x.wa_id || ""), x.profile?.name || ""]));
    for (const m of v.messages || []) {
      const media = m.image || m.document || m.audio || m.video || m.sticker || null;
      const reply = m.interactive?.button_reply || m.interactive?.list_reply || (m.button ? { id: m.button.payload, title: m.button.text } : null);
      const r = m.referral; // a click-to-WhatsApp ad
      messages.push({ id: String(m.id || ""), from: String(m.from || "").replace(/\D/g, ""), name: String(names[m.from] || "").slice(0, 120), referral: r ? { source_type: r.source_type || null, source_id: r.source_id || null, source_url: r.source_url || null, headline: r.headline || null, ctwa_clid: r.ctwa_clid ? String(r.ctwa_clid).slice(0, 500) : null } : null, at: m.timestamp ? new Date(+m.timestamp * 1000).toISOString() : now(), type: m.type || "unknown",
        text: m.text?.body || media?.caption || reply?.title || "", reply: reply && { id: String(reply.id || ""), title: String(reply.title || "") },
        media: media && { id: String(media.id || ""), mime: String(media.mime_type || "").split(";")[0].trim().toLowerCase(), name: media.filename || null, voice: !!m.audio } });
    }
    for (const s of v.statuses || []) statuses.push({ id: String(s.id || ""), status: s.status, error: s.errors?.[0] ? `${s.errors[0].code}: ${s.errors[0].title || s.errors[0].message || ""}`.slice(0, 300) : null });
  }
  return { messages: messages.filter((m) => m.id && m.from), statuses };
}
/** Long answers split at paragraph or line ends, each part within WhatsApp's text limit. */
export function chunks(text, max = LIMITS.text) {
  const out = []; let rest = String(text || "").trim();
  while (rest.length > max) { let i = rest.lastIndexOf("\n", max); if (i < max / 2) i = rest.lastIndexOf(" ", max); if (i < max / 2) i = max; out.push(rest.slice(0, i).trim()); rest = rest.slice(i).trim(); }
  if (rest) out.push(rest);
  return out;
}
const textMsg = (to, body) => ({ to, type: "text", text: { body: cut(body, LIMITS.text), preview_url: false } });
/** A question with answers to tap: up to 3 short answers as buttons, otherwise a list (up to 10). ids say what a tap means ("c:2", "q:41:0"). */
export function choiceMsg(to, question, options, idOf = (i) => `c:${i}`) {
  const opts = options.slice(0, LIMITS.rows), numbered = opts.some((o) => o.length > LIMITS.button) || opts.length > LIMITS.buttons;
  const body = cut(numbered ? `${question}\n\n${opts.map((o, i) => `${i + 1}. ${o}`).join("\n")}` : question, LIMITS.body);
  if (!numbered) return { to, type: "interactive", interactive: { type: "button", body: { text: body }, action: { buttons: opts.map((o, i) => ({ type: "reply", reply: { id: idOf(i), title: o } })) } } };
  return { to, type: "interactive", interactive: { type: "list", body: { text: body }, action: { button: "Choose", sections: [{ title: "Answers", rows: opts.map((o, i) => ({ id: idOf(i),
    title: cut(`${i + 1}. ${o}`, LIMITS.row), ...(o.length > LIMITS.row - 3 ? { description: cut(o, LIMITS.rowDesc) } : {}) })) }] } } };
}
/** An approved template (needed outside the 24-hour window). Each body value is one line (templates refuse new lines and long runs of spaces). */
export function templateMsg(to, name, lang, values = [], button = null, header = null) { // header: { type: "document", document: { id, filename } } for a template with a file on top
  const clean = (v) => cut(String(v ?? "").replace(/[\r\n\t]+/g, " · ").replace(/ {4,}/g, "   "), 900);
  return { to, type: "template", template: { name, language: { code: lang || "en" }, components: [
    ...(header ? [{ type: "header", parameters: [header] }] : []),
    ...(values.length ? [{ type: "body", parameters: values.map((v) => ({ type: "text", text: clean(v) })) }] : []),
    ...(button ? [{ type: "button", sub_type: "quick_reply", index: "0", parameters: [{ type: "payload", payload: button }] }] : [])] } };
}

/** Talking to Meta. `fetchFn` is swapped for a stand-in in the tests. Never puts the token in an error. */
export function metaClient(env, fetchFn = fetch) {
  if (!env.WHATSAPP_TOKEN || !env.WHATSAPP_PHONE_ID) return null;
  const base = `https://graph.facebook.com/${env.WHATSAPP_API_VERSION || "v23.0"}`, auth = { authorization: `Bearer ${env.WHATSAPP_TOKEN}` };
  const call = async (url, init = {}) => {
    const r = await fetchFn(url, { ...init, headers: { ...auth, ...(typeof init.body === "string" ? { "content-type": "application/json" } : {}) } });
    if (!r.ok) { let e = {}; try { e = (await r.json()).error || {}; } catch { /* not JSON */ } throw new Error(`WhatsApp refused (${r.status}${e.code ? `, code ${e.code}` : ""}): ${String(e.message || r.statusText || "").slice(0, 200)}`); }
    return r;
  };
  return {
    send: async (msg) => { const r = await call(`${base}/${env.WHATSAPP_PHONE_ID}/messages`, { method: "POST", body: JSON.stringify({ messaging_product: "whatsapp", recipient_type: "individual", ...msg }) });
      return (await r.json()).messages?.[0]?.id || null; },
    read: async (id, typing = true) => { await call(`${base}/${env.WHATSAPP_PHONE_ID}/messages`, { method: "POST", body: JSON.stringify({ messaging_product: "whatsapp", status: "read", message_id: id, ...(typing ? { typing_indicator: { type: "text" } } : {}) }) }); }, // blue ticks + "typing…" (up to 25 s or until the reply)
    /** Upload a file to Meta (for sending as a document or picture); returns the media id. */
    upload: async ({ bytes, mime, name }) => {
      const form = new FormData(); form.append("messaging_product", "whatsapp"); form.append("type", mime); form.append("file", new Blob([bytes], { type: mime }), name || "document");
      return (await (await call(`${base}/${env.WHATSAPP_PHONE_ID}/media`, { method: "POST", body: form })).json()).id;
    },
    media: async (id) => {
      const info = await (await call(`${base}/${encodeURIComponent(id)}`)).json();
      if (+info.file_size > 15 * 1024 * 1024) throw new Error("over 15 MB");
      return { bytes: new Uint8Array(await (await call(info.url)).arrayBuffer()), mime: String(info.mime_type || "").split(";")[0].trim().toLowerCase() };
    },
  };
}
/** Voice notes to text with Cloudflare Workers AI (binding AI). Without the binding voice notes are not read. */
export const hearer = (env) => (env.AI ? async (bytes) => String((await env.AI.run("@cf/openai/whisper-large-v3-turbo", { audio: Buffer.from(bytes).toString("base64") }))?.text || "").trim() : null);

// ---------- the people, their 24-hour windows, and every message sent ----------
export const userForPhone = (sql, phone) => sql.all("SELECT * FROM users WHERE phone = ? AND active = 1 AND agent_key IS NULL AND role <> 'agent'", phone)[0] || null;
/** Decision 265: Desk people may also be matched from the Worker secret WHATSAPP_STAFF ("email=+971..., email2=+92...", never in the repo).
 *  A match fills that person's empty Desk number, so replies, reminders and alerts reach them too. Returns digits -> email. */
export function staffMap(raw) {
  const out = {};
  for (const part of String(raw || "").split(/[,;\n]+/)) { const m = /^\s*([^=:\s]+@[^=:\s]+)\s*[=:]\s*(\+?[\d\s()-]{8,20})\s*$/.exec(part); if (m) out[m[2].replace(/\D/g, "").replace(/^00/, "")] = m[1].toLowerCase(); }
  return out;
}
function staffFor(sql, phone, staff) {
  const u = userForPhone(sql, phone);
  if (u || !staff?.[phone]) return u;
  const v = sql.all("SELECT * FROM users WHERE lower(email) = ? AND active = 1 AND agent_key IS NULL AND role <> 'agent'", staff[phone])[0];
  if (!v) return null;
  if (!v.phone && !sql.all("SELECT 1 FROM users WHERE phone = ?", phone).length) { sql.run("UPDATE users SET phone = ? WHERE id = ?", phone, v.id); v.phone = phone; }
  return { ...v, phone }; // a different number on the record stays there; replies go to the number that wrote (runWhatsApp)
}
const thread = (sql, user) => sql.all("SELECT * FROM wa_threads WHERE user_id = ?", user.id)[0] || null;
export const windowOpen = (sql, user, at = Date.now()) => { const t = thread(sql, user); return !!t?.last_in_at && Date.parse(t.last_in_at) > at - WINDOW_MS; };
function saveThread(sql, user, set) {
  const t = thread(sql, user) || { history: "[]", pending: null, last_in_at: null };
  const next = { ...t, ...set };
  sql.run("INSERT INTO wa_threads (user_id, phone, last_in_at, history, pending, updated_at) VALUES (?,?,?,?,?,?) ON CONFLICT (user_id) DO UPDATE SET phone = excluded.phone, last_in_at = excluded.last_in_at, history = excluded.history, pending = excluded.pending, updated_at = excluded.updated_at",
    user.id, user.phone, next.last_in_at, typeof next.history === "string" ? next.history : JSON.stringify(next.history), next.pending == null ? null : typeof next.pending === "string" ? next.pending : JSON.stringify(next.pending), now());
}
/** Send one message to a Desk person and log it (wa_out). Returns { ok, wamid, error }. */
export async function sendTo({ tx, wa, user, msg, kind, ref_type = null, ref_id = null, summary = "" }) {
  let wamid = null, error = null;
  try { wamid = await wa.send({ ...msg, to: user.phone }); } catch (e) { error = String(e?.message || e).slice(0, 400); }
  tx((sql) => sql.run("INSERT INTO wa_out (user_id, phone, kind, ref_type, ref_id, summary, wamid, status, error, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)", user.id, user.phone, kind,
    ref_type, ref_id, cut(summary, 300), wamid, error ? "failed" : "sent", error, now(), now()));
  return { ok: !error, wamid, error };
}
/** Something the Desk starts (a reminder, a question): free text inside the window, the approved template outside it. */
export async function notify({ tx, wa, user, text, template, values, button, kind, ref_type, ref_id }) {
  const open = tx((sql) => windowOpen(sql, user)), tpl = tx((sql) => setting(sql, `whatsapp.template.${template}`, `desk_${template}`)), lang = tx((sql) => setting(sql, "whatsapp.template_lang", "en"));
  return sendTo({ tx, wa, user, kind, ref_type, ref_id, summary: text, msg: open ? textMsg(user.phone, text) : templateMsg(user.phone, tpl, lang, values, button) });
}

// ---------- in: store each message at once (Meta wants a quick 200), work on it a few seconds later ----------
/** Keeps the messages of one webhook call; updates delivery states. Strangers are logged by number only, nothing they sent is kept. */
export function takeHook(sql, body, seen = [], staff = null) { // seen: ids of messages from staff and leads, to show blue ticks and "typing…" at once
  const { messages, statuses } = readHook(body), t = now();
  let fresh = 0;
  for (const m of messages) {
    if (sql.all("SELECT 1 FROM wa_in WHERE msg_id = ?", m.id).length || sql.all("SELECT 1 FROM wa_lead_msgs WHERE wamid = ? AND dir = 'in'", m.id).length) continue; // Meta repeats calls it thinks were missed
    const u = staffFor(sql, m.from, staff);
    if (!u && takeLeadMsg(sql, m)) { fresh++; seen.push(m.id); continue; } // not staff: a lead (src/leads.js), unless the owners switched leads off
    const status = u ? "queued" : "unknown-sender"; // read-only people are answered (nothing done) when their turn comes
    sql.run("INSERT INTO wa_in (msg_id, from_phone, user_id, kind, text, reply, media, status, note, created_at) VALUES (?,?,?,?,?,?,?,?,?,?)", m.id, m.from, u?.id ?? null, m.type,
      u ? cut(m.text, 8000) : null, u && m.reply ? JSON.stringify(m.reply) : null, u && m.media ? JSON.stringify(m.media) : null, status, !u ? "This number is not on any Desk person (Admin > Team)." : null, t);
    if (u) { saveThread(sql, u, { last_in_at: t }); fresh++; seen.push(m.id); }
  }
  for (const s of statuses) if (s.id) sql.run("UPDATE wa_out SET status = ?, error = COALESCE(?, error), updated_at = ? WHERE wamid = ?", s.status === "failed" ? "failed" : s.status, s.error, t, s.id);
  return fresh;
}
/** When the next batch is due (ms since 1970), or null when nothing waits. */
export function nextDue(sql) {
  const times = [...sql.all("SELECT MAX(created_at) AS last, MAX(media IS NOT NULL) AS m FROM wa_in WHERE status = 'queued' GROUP BY user_id").map((r) => Date.parse(r.last) + quietFor(r.m)), leadNextDue(sql)].filter(Boolean); // each person's last message + the quiet time
  return times.length ? Math.min(...times) : null;
}

const STATUS = { done: "done", waiting: "waiting for approval", check: "done, please check it", undone: "undone" };
/** The answer as one WhatsApp text: what the assistant said, then each step with its first link. */
export function replyFor({ reply, steps = [], notes = [], base }) {
  return [reply || "Done.", ...(steps.length ? ["", ...steps.map((s) => `• ${s.title}: ${STATUS[s.status] || s.status}${s.links?.[0] ? `\n  ${base}/${s.links[0].go}` : ""}`),
    "", `Undo any of these: ${base}/#/automation/Requests`] : []), ...(notes.length ? ["", ...notes] : [])].join("\n");
}
const QUESTIONS_WORD = /^\s*(questions?|desk:questions)\s*$/i;

/** Work through waiting messages, one person at a time, all their messages from a short burst as one request.
 *  wa = { send, read, media } (Meta, or a stand-in); hear(bytes, mime) -> text for voice notes, or null. */
export async function runWhatsApp({ tx, ai, wa, hear = null, opts = {}, base = "https://desk.shortlist.ae", at = Date.now(), quiet = null }) {
  const handled = [];
  if (!wa) return handled;
  tx((sql) => sql.run("UPDATE wa_in SET status = 'failed', note = 'Stopped half way (the Desk was restarted): send it again.' WHERE status = 'working' AND created_at < ?", new Date(at - 15 * 6e4).toISOString()));
  for (let round = 0; round < 10; round++) {
    const batch = tx((sql) => {
      const who = sql.all("SELECT user_id, MAX(created_at) AS last, MAX(media IS NOT NULL) AS m FROM wa_in WHERE status = 'queued' AND user_id IS NOT NULL GROUP BY user_id ORDER BY MIN(id)")
        .find((r) => Date.parse(r.last) <= at - (quiet ?? quietFor(r.m)));
      if (!who) return null;
      const rows = sql.all("SELECT * FROM wa_in WHERE user_id = ? AND status = 'queued' ORDER BY id LIMIT 20", who.user_id);
      sql.run(`UPDATE wa_in SET status = 'working' WHERE id IN (${rows.map(() => "?").join(",")})`, ...rows.map((r) => r.id));
      const u0 = sql.all("SELECT * FROM users WHERE id = ?", who.user_id)[0];
      return { user: { ...u0, phone: rows.at(-1).from_phone || u0.phone }, rows: rows.map((r) => ({ ...r, reply: parse(r.reply, null), media: parse(r.media, null) })) };
    });
    if (!batch) break;
    const { user, rows } = batch, ids = rows.map((r) => r.id), finish = (status, extra = {}) => tx((sql) => sql.run(`UPDATE wa_in SET status = ?, note = COALESCE(?, note), reply = ?, steps = ?, done_at = ? WHERE id IN (${ids.map(() => "?").join(",")})`,
      status, extra.note ?? null, extra.reply ? cut(extra.reply, 20000) : null, extra.steps || 0, now(), ...ids));
    try { await wa.read(rows.at(-1).msg_id); } catch { /* blue ticks are a nicety */ }
    handled.push(...ids);
    if (user.role === "readonly" || !user.active) {
      await sendTo({ tx, wa, user, kind: "reply", msg: textMsg(user.phone, "Your Desk role can read but not change things, so nothing was done."), summary: "refused: read-only" });
      finish("refused", { note: "Read-only people cannot ask the Desk to change things." }); continue;
    }
    // Leads (src/leads.js): "I'll take it" on an alert, and "#12 text" relays a reply to lead chat 12.
    const take = rows.length === 1 && /^take:\d+$/.test(rows[0].reply?.id || "") ? +rows[0].reply.id.slice(5) : null;
    if (take) { const r = tx((sql) => takeOver(sql, user, take));
      await sendTo({ tx, wa, user, kind: "reply", msg: textMsg(user.phone, r.error || `Chat #${take} is yours. Reply here as "#${take} your message", or in the Desk.`), summary: r.error || `took chat ${take}` });
      finish("done", { reply: r.error || `took chat ${take}` }); continue; }
    const relay = rows.length === 1 && /^\s*#(\d+)\s+([\s\S]+)$/.exec(rows[0].text || "");
    if (relay) { let note; try { tx((sql) => staffReply(sql, user, +relay[1], relay[2])); note = `Sent to chat #${relay[1]}.`; } catch (e) { if (!(e instanceof HttpError)) throw e; note = `Not sent: ${e.message}`; }
      if (note.startsWith("Not")) await sendTo({ tx, wa, user, kind: "reply", msg: textMsg(user.phone, note), summary: note });
      finish("done", { reply: note }); continue; }
    // A tap on a question the Desk asked (house agents' "Questions for you"): answered at once, no AI needed.
    const tap = rows.length === 1 && rows[0].reply && /^q:\d+:\d+$/.test(rows[0].reply.id) ? rows[0].reply.id.split(":").map(Number) : null;
    if (tap) { const text = answerTap(tx, user, tap[1], tap[2], opts); await sendTo({ tx, wa, user, kind: "reply", msg: textMsg(user.phone, text.reply), ref_type: "question", ref_id: tap[1], summary: text.reply });
      if (text.next) await sendQuestion({ tx, wa, user, q: text.next, force: true });
      finish("done", { reply: text.reply }); continue; }
    if (rows.length === 1 && (QUESTIONS_WORD.test(rows[0].text || "") || rows[0].reply?.id === "desk:questions")) {
      const n = await sendOpenQuestions({ tx, wa, user, force: true });
      if (!n) await sendTo({ tx, wa, user, kind: "reply", msg: textMsg(user.phone, "No questions are waiting for you."), summary: "no questions" });
      finish("done", { reply: `${n} question(s) sent` }); continue;
    }
    // Files: photos and PDFs are kept as the person's own uploads (so Ask the Desk files them as usual); voice notes become text.
    const pending = tx((sql) => parse(thread(sql, user)?.pending, null)), notes = [], files = [], said = [], confirmOn = tx((sql) => setting(sql, "whatsapp.confirm", "on")) !== "off";
    for (const r of rows) {
      let line = r.text || "";
      if (r.reply?.id?.startsWith("c:") && pending?.options) line = pending.options[+r.reply.id.slice(2)] ?? r.reply.title; // a tap on the assistant's choices
      else if (pending?.options && /^\s*\d+([\s,;]+\d+)*\s*$/.test(line)) { const picks = line.match(/\d+/g).map((n) => pending.options[+n - 1]).filter(Boolean); if (picks.length) line = picks.join("; "); }
      if (r.media) {
        try {
          const got = await wa.media(r.media.id), mime = got.mime || r.media.mime;
          if (r.media.voice || mime.startsWith("audio/")) {
            const heard = hear ? await hear(got.bytes, mime) : null;
            if (heard) line = [line, `(voice note) ${heard}`].filter(Boolean).join("\n"); else notes.push("Voice notes cannot be read yet: please type the request.");
          } else if (READABLE(mime)) {
            files.push(tx((sql) => makeKit(sql, user, opts).blob.put(got.bytes, { mime, name: r.media.name || `WhatsApp ${r.kind} ${r.created_at.slice(0, 16).replace("T", " ")}.${mime.split("/")[1].replace("jpeg", "jpg")}` }).id));
          } else notes.push(`Not read (only PDFs and photos can be read): ${r.media.name || r.kind}.`);
        } catch (e) { notes.push(`A file could not be fetched from WhatsApp (${e instanceof HttpError ? e.message : String(e?.message || e).slice(0, 120)}).`); }
      }
      if (line) said.push(line);
    }
    // A summary waiting for "Yes" (owners, 9 Dec): yes runs it (with the files sent before), cancel ends it, anything else is a change.
    const answer = said.join(" ").trim(), confirmed = !!pending?.confirm && /^\s*(yes|y|ok|okay|go ahead|confirm(ed)?|do it|proceed|sure|👍)\b/i.test(answer) && !files.length;
    if (pending?.confirm && /^\s*(cancel|no|stop|forget it)\b/i.test(answer)) {
      await sendTo({ tx, wa, user, kind: "reply", msg: textMsg(user.phone, "Cancelled. Nothing was done."), summary: "cancelled" });
      tx((sql) => saveThread(sql, user, { pending: null })); finish("done", { reply: "cancelled" }); continue;
    }
    if (confirmed && Array.isArray(pending.files)) files.push(...pending.files.filter((id) => !files.includes(id)));
    if (!said.length && !files.length) {
      await sendTo({ tx, wa, user, kind: "reply", msg: textMsg(user.phone, notes.join("\n") || "Send a message, photos or PDFs and say what you want done."), summary: "nothing to do" });
      finish("done", { note: notes.join(" ") || null }); continue;
    }
    const history = tx((sql) => parse(thread(sql, user)?.history, [])), heldPlan = pending?.confirm && Array.isArray(pending.plan) ? pending.plan.map((b, n) => `${n + 1}. ${b}`).join("\n") : "";
    const text = ["(This request came by WhatsApp: keep the answer short, it is read on a phone.)",
      ...(confirmOn ? [confirmed ? `(The person confirmed your plan: do exactly those steps now, for real, with the same files (new records get real ids now; the new-N refs were only placeholders), nothing from earlier plans, then report what was done and ask for the first thing still missing.${heldPlan ? `\nThe plan:\n${heldPlan}` : ""})`
        : `(Look-ups and sending something to the person asking need no confirmation. ${CONFIRM_FIRST})${heldPlan ? `\n(A plan was waiting for Yes:\n${heldPlan}\nIf this message changes that plan, plan it again with the change. If it is a different request, that plan is dropped and nothing of it was done: say so in one short line and plan only the new request.)` : ""}`] : []),
      said.join("\n") || "(no text: do what the attached files call for)", ...notes.map((n) => `(${n})`)].join("\n\n");
    let out;
    try { out = await runAssistant({ tx, ai, via: "whatsapp", history, text, files: files.slice(0, 10), confirm: confirmOn ? { confirmed } : null, userOf: (sql) => sql.all("SELECT * FROM users WHERE id = ? AND active = 1", user.id)[0], opts }); }
    catch (e) { out = { reply: e instanceof HttpError ? `Nothing was done: ${e.message}` : "Something went wrong, so nothing more was done. Try again or use Ask the Desk.", steps: [], failed: true }; if (!(e instanceof HttpError)) console.error(e); }
    const body = replyFor({ reply: out.reply, steps: out.steps, notes: [...notes, ...(files.length > 10 ? ["Only the first 10 files were read: send the rest in another message."] : [])], base });
    const choices = out.choices?.options?.length ? out.choices : null;
    const parts = chunks(body);
    if (choices && !choices.multiple && parts.length === 1 && parts[0].length <= LIMITS.body - 200) parts.pop(); // the question goes in the buttons' message
    for (const p of parts) await sendTo({ tx, wa, user, kind: "reply", msg: textMsg(user.phone, p), summary: p });
    if (choices) {
      const q = choices.multiple ? `${body}\n\n${choices.options.map((o, i) => `${i + 1}. ${o}`).join("\n")}\n\nReply with the numbers, e.g. 1 3 (several are fine).` : parts.length ? out.reply.split("\n\n").at(-1) : body;
      await sendTo({ tx, wa, user, kind: "choices", msg: choices.multiple ? textMsg(user.phone, q) : choiceMsg(user.phone, cut(q, 700), choices.options), summary: q });
    }
    tx((sql) => saveThread(sql, user, { history: [...history, { role: "user", content: text.slice(0, 6000) }, { role: "assistant", content: String(out.reply || "").slice(0, 6000) }].slice(-12),
      pending: choices ? { options: choices.options, multiple: !!choices.multiple, ...(confirmOn && choices.options.some((o) => /^yes/i.test(o)) ? { confirm: true, files: files.slice(0, 10), plan: out.planned || [] } : {}) } : null }));
    finish(out.failed ? "failed" : "done", { reply: body, steps: out.steps?.length || 0 });
  }
  return handled;
}

// ---------- questions for you, by WhatsApp ----------
/** Who gets a question: owners, and managers who work in its area (setting whatsapp.questions: "managers" default, "owners", "off"). */
export function questionPeople(sql, q, who) {
  if (who === "off") return [];
  return sql.all("SELECT * FROM users WHERE active = 1 AND phone IS NOT NULL AND agent_key IS NULL AND role IN ('owner', 'manager')").filter((u) => u.entities.split(",").includes(q.entity) &&
    (u.role === "owner" || (who !== "owners" && (q.area === "core" || (u.areas || "").split(",").includes(q.area)))));
}
async function sendQuestion({ tx, wa, user, q, force = false }) {
  const options = parse(q.options, []).map((o) => o.label), title = [q.title, q.body].filter(Boolean).join("\n\n");
  const open = tx((sql) => windowOpen(sql, user));
  const r = open || force ? await sendTo({ tx, wa, user, kind: "question", ref_type: "question", ref_id: q.id, summary: q.title, msg: choiceMsg(user.phone, cut(title, 700), options, (i) => `q:${q.id}:${i}`) })
    : await notify({ tx, wa, user, kind: "question", ref_type: "question", ref_id: q.id, text: q.title, template: "question", values: [q.title], button: "desk:questions" });
  tx((sql) => sql.run("INSERT OR REPLACE INTO wa_question_sends (question_id, user_id, at, interactive, ok) VALUES (?,?,?,?,?)", q.id, user.id, now(), open || force ? 1 : 0, r.ok ? 1 : 0));
  return r.ok;
}
/** Open questions this person can answer that were not yet shown to them with buttons. force: they asked for them (window just opened). */
async function sendOpenQuestions({ tx, wa, user, force = false, max = 5 }) {
  const list = tx((sql) => { const set = setting(sql, "whatsapp.questions", "managers"), who = force && set === "off" ? "managers" : set;
    if (who === "off") return [];
    // who may answer is worked out in the query itself, so older questions for other people never crowd this person's out (was: first 50, then filtered)
    const ents = String(user.entities || "").split(",").filter(Boolean), areas = String(user.areas || "").split(",").filter(Boolean), m = (l) => l.map(() => "?").join(",") || "''";
    const fence = user.role === "owner" ? "" : who === "owners" ? " AND 0" : ` AND (q.area = 'core' OR q.area IN (${m(areas)}))`;
    return sql.all(`SELECT q.* FROM questions q LEFT JOIN wa_question_sends s ON s.question_id = q.id AND s.user_id = ? WHERE q.status = 'open' AND (s.question_id IS NULL OR (s.interactive = 0 AND ?))
      AND q.entity IN (${m(ents)})${fence} ORDER BY q.id LIMIT ?`, user.id, force ? 1 : 0, ...ents, ...(user.role === "owner" || who === "owners" ? [] : areas), max * 4)
      .filter((q) => questionPeople(sql, q, who).some((u) => u.id === user.id)).slice(0, max); });
  let n = 0;
  for (const q of list) if (await sendQuestion({ tx, wa, user, q, force })) n++;
  return n;
}
/** The 15-minute round: send new open questions to the right people, between 08:00 and 20:00 UAE time. */
export async function sendQuestions({ tx, wa, at = Date.now() }) {
  if (!wa) return 0;
  const h = new Date(at + 4 * 36e5).getUTCHours();
  if (h < 8 || h >= 20) return 0;
  const people = tx((sql) => { const who = setting(sql, "whatsapp.questions", "managers");
    const seen = new Map(); for (const q of sql.all("SELECT DISTINCT entity, area FROM questions WHERE status = 'open'")) for (const u of questionPeople(sql, q, who)) seen.set(u.id, u); return [...seen.values()]; });
  let n = 0;
  for (const u of people) n += await sendOpenQuestions({ tx, wa, user: u });
  return n;
}
/** A tap on one of a question's answers: answer it as that person, through the same route as the screen. */
export function answerTap(tx, user, qid, option, opts = {}) {
  return tx((sql) => {
    const q = sql.all("SELECT * FROM questions WHERE id = ?", qid)[0];
    if (!q) return { reply: "That question is no longer there." };
    if (q.status !== "open") { const by = q.answered_by && sql.all("SELECT name FROM users WHERE id = ?", q.answered_by)[0]?.name; return { reply: `Already ${q.status}${by ? ` by ${by}` : ""}: ${q.title}` }; }
    try {
      const out = handle(sql, user, { method: "POST", path: `/api/questions/${qid}/answer`, body: { option }, query: {} }, opts).data;
      const label = parse(q.options, [])[option]?.label || "";
      return { reply: `${label ? `“${label}”. ` : ""}${out.question?.result?.summary || "Done."}`, next: out.next && sql.all("SELECT * FROM questions WHERE id = ?", out.next.id)[0] };
    } catch (e) { if (e instanceof HttpError) return { reply: `Not done: ${e.message}` }; throw e; }
  });
}

// ---------- reminders by WhatsApp ----------
/** The Desk people (with a WhatsApp number) among a reminder's recipients, and the addresses that have none. */
export function reminderPeople(sql, recipients) {
  const list = String(recipients || "").split(",").filter(Boolean), people = [], missing = [];
  for (const e of list) { const u = sql.all("SELECT * FROM users WHERE lower(email) = ? AND active = 1", e.toLowerCase())[0]; if (u?.phone) people.push(u); else missing.push(e); }
  return { people, missing };
}
/** A stored file as a WhatsApp message: pictures as pictures, everything else as a document with its file name. */
export async function sendFile({ tx, wa, user, file, caption = "", ref_type = null, ref_id = null }) {
  let wamid = null, error = null;
  try {
    const id = await wa.upload(file), image = /^image\/(jpe?g|png)$/.test(file.mime);
    if (!tx((sql) => windowOpen(sql, user))) { // outside the 24-hour window: the approved template with the file on top (option 2, owners 9 Dec; Utility, charged per message)
      const tpl = tx((sql) => setting(sql, "whatsapp.template.document", "desk_document")), lang = tx((sql) => setting(sql, "whatsapp.template_lang", "en"));
      wamid = await wa.send(templateMsg(user.phone, tpl, lang, [caption || file.name || "a document"], null, { type: "document", document: { id, filename: cut(file.name || "document", 200) } }));
    } else
    wamid = await wa.send({ to: user.phone, type: image ? "image" : "document", [image ? "image" : "document"]: { id, ...(image ? {} : { filename: cut(file.name || "document", 200) }), ...(caption ? { caption: cut(caption, 1000) } : {}) } });
  } catch (e) { error = String(e?.message || e).slice(0, 400); }
  tx((sql) => sql.run("INSERT INTO wa_out (user_id, phone, kind, ref_type, ref_id, summary, wamid, status, error, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)", user.id, user.phone, "file",
    ref_type, ref_id, cut(file.name, 300), wamid, error ? "failed" : "sent", error, now(), now()));
  return { ok: !error, error };
}
/** files = [{ name, mime, bytes }] (reminderFiles): sent as documents after the text (inside the 24-hour window as plain files, outside it with the desk_document template). */
export async function sendReminderWa({ tx, wa, r, files = [] }) {
  const { people, missing } = tx((sql) => reminderPeople(sql, r.recipients)), results = missing.map((e) => ({ to: `WhatsApp ${e}`, ok: false, error: "no WhatsApp number on this person (Admin > Team)" }));
  const text = `⏰ ${r.title}${r.message && r.message !== r.title ? `\n\n${r.message}` : ""}`;
  for (const u of people) { const x = await notify({ tx, wa, user: u, kind: "reminder", ref_type: "reminder", ref_id: r.id, text, template: "reminder", values: [[r.title, r.message].filter(Boolean).join(": ")] });
    results.push({ to: `WhatsApp ${u.name}`, ok: x.ok, error: x.error });
    if (!files.length || !x.ok) continue;
    for (const f of files) { // outside the 24 hours each file goes with the desk_document template
      const y = await sendFile({ tx, wa, user: u, file: f, caption: r.title, ref_type: "reminder", ref_id: r.id }); results.push({ to: `WhatsApp ${u.name}: ${f.name}`, ok: y.ok, error: y.error }); }
  }
  return results;
}
