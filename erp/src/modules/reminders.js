// Reminders by email (owners' request, 8 Dec 2026): set from Ask the Desk or the Reminders screen, sent at the chosen time
// (once, or repeating) to the chosen addresses. The Worker's 15-minute check sends what is due (worker.js -> dueReminders / sentReminder).
// Who receives them: Desk people (their sign-in email) run at once; any other address (a client, a partner) is outward, so from the
// chat it waits for an owner's approval (kind "reminder.external"), and on the screen only owners and managers may add one.
// Times are typed in local time with a zone (Dubai by default; Karachi for the owner in Pakistan) and kept in UTC.
export const ZONES = { "Asia/Dubai": 4, "Asia/Karachi": 5, UTC: 0 };
export const REPEATS = ["none", "daily", "weekdays", "weekly", "monthly", "yearly"];
export const CHANNELS = ["email", "whatsapp", "both"]; // 8 Dec: WhatsApp too (Desk people with a number in Admin > Team; outside people only by email for now)
const EMAIL = /^[^\s@,;<>"]+@[^\s@,;<>"]+\.[a-z]{2,}$/i;
const pad = (n) => String(n).padStart(2, "0");

/** "2026-12-09T09:00" in a zone -> UTC ISO. */
export function toUtc(local, tz) {
  const m = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})$/.exec(String(local || ""));
  if (!m) return null;
  const ms = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]) - (ZONES[tz] ?? 4) * 36e5;
  return Number.isNaN(ms) ? null : new Date(ms).toISOString();
}
export function toLocal(utc, tz) { const d = new Date(Date.parse(utc) + (ZONES[tz] ?? 4) * 36e5); return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}T${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`; }
/** The next time after `utc` for a repeat, worked out in local time (so 09:00 stays 09:00; the 31st becomes the month's last day). */
export function nextTime(utc, repeat, tz, anchorDay) {
  if (!repeat || repeat === "none") return null;
  const off = (ZONES[tz] ?? 4) * 36e5, d = new Date(Date.parse(utc) + off);
  if (repeat === "daily") d.setUTCDate(d.getUTCDate() + 1);
  else if (repeat === "weekdays") do d.setUTCDate(d.getUTCDate() + 1); while ([0, 6].includes(d.getUTCDay())); // UAE weekend: Saturday, Sunday
  else if (repeat === "weekly") d.setUTCDate(d.getUTCDate() + 7);
  else {
    const months = repeat === "monthly" ? 1 : 12, day = anchorDay || d.getUTCDate();
    const y = d.getUTCFullYear(), mo = d.getUTCMonth() + months, last = new Date(Date.UTC(y, mo + 1, 0)).getUTCDate();
    d.setUTCFullYear(y, mo, Math.min(day, last));
  }
  return new Date(d.getTime() - off).toISOString();
}
function cleanRecipients(kit, value) {
  const list = [...new Set((Array.isArray(value) ? value : String(value || "").split(/[,;\s]+/)).map((e) => String(e).trim().toLowerCase()).filter(Boolean))];
  if (!list.length) kit.fail(400, "Say who gets the reminder (an email address, or a Desk person)");
  if (list.length > 20) kit.fail(400, "Up to 20 addresses per reminder");
  for (const e of list) if (!EMAIL.test(e)) kit.fail(400, `"${e}" is not an email address`);
  return list;
}
/** Addresses that are not a Desk person's sign-in email: a client or anyone outside. */
export function outsiders(kit, list) {
  const inside = new Set(kit.sql.all("SELECT lower(email) AS e FROM users WHERE active = 1 AND email IS NOT NULL").map((r) => r.e));
  for (const e of String(kit.env?.OWNER_EMAILS || "").split(",")) if (e.trim()) inside.add(e.trim().toLowerCase());
  return list.filter((e) => !inside.has(e));
}

const resources = {
  reminders: { area: "core", fields: ["entity", "title", "message", "recipients", "at", "tz", "repeat", "until", "status", "ref_type", "ref_id", "files", "channel"], required: ["title", "at"],
    order: "status = 'active' DESC, next_at", enums: { tz: Object.keys(ZONES), repeat: REPEATS, status: ["active", "paused", "done", "cancelled"], channel: CHANNELS }, dates: ["until"],
    filters: ["status", "ref_type", "ref_id"], search: ["title", "message", "recipients"], defaults: { tz: "Asia/Dubai", repeat: "none", status: "active", channel: "email" },
    scope: (kit) => (kit.can("owner") ? { where: "1 = 1", args: [] } : { where: "created_by = ? OR (',' || recipients || ',') LIKE ?", args: [kit.user.id, `%,${String(kit.user.email || "-").toLowerCase()},%`] }),
    prepare: (kit, row, before) => {
      if (row.title != null) row.title = String(row.title).trim().slice(0, 200);
      if (row.message != null) row.message = String(row.message).slice(0, 5000);
      if (row.recipients !== undefined || !before) {
        const list = cleanRecipients(kit, row.recipients ?? before?.recipients ?? kit.user.email), out = outsiders(kit, list);
        if (out.length && !kit._outsideOk && !(kit.can("owner", "manager") && !kit.system)) kit.fail(403, `${out.join(", ")} ${out.length > 1 ? "are" : "is"} outside the Desk: a reminder to them is approved by an owner (from the chat it waits in Approvals)`);
        row.recipients = list.join(","); row.external = out.length ? 1 : 0;
      }
      const channel = row.channel ?? before?.channel ?? "email";
      if ((row.channel !== undefined || row.recipients !== undefined) && channel !== "email") { // WhatsApp goes to Desk people with a number only
        const list = String(row.recipients ?? before?.recipients ?? "").split(",").filter(Boolean);
        if (outsiders(kit, list).length) kit.fail(400, "WhatsApp reminders go to Desk people only for now: send reminders to people outside the Desk by email");
        const none = list.filter((e) => !kit.sql.all("SELECT 1 FROM users WHERE lower(email) = ? AND phone IS NOT NULL AND active = 1", e).length);
        if (none.length) kit.fail(400, `${none.join(", ")} ${none.length > 1 ? "have" : "has"} no WhatsApp number in the Desk (an owner adds it in Admin > Team)${channel === "both" ? "" : ": send by email, or add the number first"}`);
      }
      const tz = row.tz ?? before?.tz ?? "Asia/Dubai", at = row.at ?? before?.at;
      if (row.at !== undefined || row.tz !== undefined || !before) {
        const utc = toUtc(at, tz) || kit.fail(400, "Give the time as date and time, e.g. 2026-12-09T09:00");
        if (!before && Date.parse(utc) < Date.now() - 5 * 6e4) kit.fail(400, "That time has already passed");
        row.at = String(at).replace(" ", "T"); row.next_at = utc; if (before && before.status === "done" && Date.parse(utc) > Date.now()) row.status ??= "active";
      }
      if (row.files !== undefined) { // documents kept in the Desk, attached to the email (up to 5, 20 MB together)
        const ids = [...new Set((Array.isArray(row.files) ? row.files : String(row.files || "").split(/[,\s]+/)).map(Number).filter(Boolean))];
        if (ids.length > 5) kit.fail(400, "Up to 5 attachments per email");
        let size = 0;
        for (const id of ids) {
          const f = kit.sql.all(`SELECT f.id, f.entity, f.area, f.blob_id, b.size FROM files f LEFT JOIN blobs b ON b.id = f.blob_id WHERE f.id = ?`, id)[0];
          if (!f || !kit.mine.includes(f.entity) || !(kit.system || kit.has(f.area || "core"))) kit.fail(400, `Document ${id} was not found`);
          if (!f.blob_id) kit.fail(400, `Document ${id} has no stored file to attach`);
          size += f.size || 0;
        }
        if (size > 20 * 1024 * 1024) kit.fail(400, "The attachments come to more than 20 MB");
        row.files = ids.length ? ids.join(",") : null;
      }
      if (!before) { row.created_by = kit.user.id; row.sent_count = 0; }
    },
    shape: (rec, kit) => ({ ...rec, recipients: rec.recipients ? rec.recipients.split(",") : [],
      attachments: rec.files ? kit.sql.all(`SELECT id, name, blob_id FROM files WHERE id IN (${rec.files.split(",").map(() => "?").join(",")})`, ...rec.files.split(",").map(Number)) : [] }),
    actions: {
      "send-now": (kit, r) => { // goes out now; a repeating reminder then carries on at its usual time (resume_at), not at "now" plus a day
        const keep = r.repeat !== "none" && r.status === "active" && r.next_at && Date.parse(r.next_at) > Date.now() ? r.resume_at || r.next_at : r.resume_at || null;
        kit.sql.run("UPDATE reminders SET next_at = ?, resume_at = ?, status = 'active', updated_at = ? WHERE id = ?", new Date().toISOString(), keep, kit.now(), r.id); kit.log("send-now", "reminders", r.id, r.entity, null, null, "core"); return { record: kit.get("reminders", r.id), wake: true }; },
    } },
};

const PAYLOAD = "{ title (the subject line), message (the email text; plain words), at (local date and time 'YYYY-MM-DDTHH:MM') or send_now: true (goes out straight away; use it for 'now', a test, or 'send X an email'), files?: [Desk document ids to attach, up to 5] (find them with GET /api/files?ref_type=client&ref_id=<client id> or ?q=; a licence, passport, invoice...) (by email they are attachments; on WhatsApp each goes as its own document, but WhatsApp allows files only to someone who wrote to the Desk in the last 24 hours: if not, say the file goes by email and offer channel both), tz: Asia/Dubai (default) | Asia/Karachi | UTC, " +
  "repeat: none | daily | weekdays | weekly | monthly | yearly, channel: email (default) | whatsapp | both (WhatsApp only to Desk people with a WhatsApp number; when the person asks by WhatsApp or says \"on WhatsApp\", use whatsapp), until? (YYYY-MM-DD, last date for repeats), recipients: [email addresses] (a Desk person's sign-in email from GET /api/users; the person asking is in GET /api/me), ref_type?, ref_id? }. " +
  "To send an existing reminder at once: POST /api/reminders/<id>/send-now. Needed: what, when and who. If any of them is missing or unclear, do not guess: call offer_choices with likely answers (e.g. for who: the person's own email, the people it concerns from GET /api/users, a client's email from their record; for when: tomorrow 9:00, Monday 9:00, a week before the date).";
function make(kit, p, outside) {
  const list = (Array.isArray(p.recipients) ? p.recipients : String(p.recipients || "").split(/[,;\s]+/)).filter(Boolean);
  if (list.some((e) => String(e).toLowerCase() === "me")) kit.fail(400, "Use the person's own email (GET /api/me), not \"me\"");
  if (!outside && outsiders(kit, cleanRecipients(kit, list)).length) kit.fail(400, "Some addresses are outside the Desk: use reminder.external (it waits for an owner's approval)");
  kit._outsideOk = !!outside;
  const tz = p.tz || "Asia/Dubai", at = p.send_now ? toLocal(new Date().toISOString(), tz) : p.at; // "now": due at once, sent by the queue straight after the request (9 Dec: was the next minute, so it waited for the 15-minute round)
  const { send_now, _asked_by, ...rest } = p;
  if (Array.isArray(rest.files)) rest.files = rest.files.join(",");
  try { const r = kit.create("reminders", { ...rest, tz, at, recipients: list.join(",") });
    if (_asked_by && kit.sql.all("SELECT 1 FROM users WHERE id = ?", +_asked_by).length) kit.sql.run("UPDATE reminders SET created_by = ? WHERE id = ?", +_asked_by, r.id); // the person who asked owns it
    return { resource: "reminders", id: r.id, next: r.at, tz: r.tz, sending: send_now ? "now" : undefined }; } finally { kit._outsideOk = false; }
}
const executable = {
  "reminder.create": { label: "Set a reminder (email or WhatsApp) for Desk people", auto: true, chat: true, payload: PAYLOAD, run: (kit, p) => make(kit, p, false) },
  "reminder.external": { label: "Set an email reminder to someone outside the Desk (a client, a partner)", auto: false, outward: true, payload: PAYLOAD, run: (kit, p) => make(kit, p, true) },
};

export default {
  id: "reminders", label: "Reminders", area: "core",
  schema: `CREATE TABLE IF NOT EXISTS reminders (id INTEGER PRIMARY KEY AUTOINCREMENT, entity TEXT NOT NULL, title TEXT NOT NULL, message TEXT, recipients TEXT NOT NULL, at TEXT NOT NULL,
  tz TEXT NOT NULL DEFAULT 'Asia/Dubai', repeat TEXT NOT NULL DEFAULT 'none', until TEXT, next_at TEXT, status TEXT NOT NULL DEFAULT 'active', external INTEGER NOT NULL DEFAULT 0, ref_type TEXT, ref_id INTEGER,
  created_by INTEGER, sent_count INTEGER NOT NULL DEFAULT 0, last_sent_at TEXT, last_error TEXT, created_at TEXT, updated_at TEXT);
CREATE INDEX IF NOT EXISTS reminders_due ON reminders (status, next_at);
CREATE TABLE IF NOT EXISTS reminder_sends (id INTEGER PRIMARY KEY AUTOINCREMENT, entity TEXT NOT NULL, reminder_id INTEGER NOT NULL, at TEXT NOT NULL, recipient TEXT NOT NULL, ok INTEGER NOT NULL, error TEXT, created_at TEXT, updated_at TEXT)`,
  columns: { reminders: { files: "TEXT", channel: "TEXT NOT NULL DEFAULT 'email'", resume_at: "TEXT" } }, // 8 Dec: attachments; email / WhatsApp; 21 Dec: the usual time after "Send now"
  resources, executable,
  links: { reminders: { table: "reminders", go: () => "#/reminders/Reminders", name: (r) => r.title } },
  routes: { "reminder-status": (kit) => { const v = kit.setting("*", "reminders.sending", "off") || "off"; return kit.ok({ sending: v.startsWith("on"), halted: v === "halted", from: v.startsWith("on:") ? v.slice(3) : null }); },
    "reminder-sends": (kit, req) => kit.ok({ sends: kit.sql.all(`SELECT s.* FROM reminder_sends s JOIN reminders r ON r.id = s.reminder_id WHERE s.reminder_id = ? AND r.entity IN (${kit.marks})${kit.can("owner") ? "" : " AND r.created_by = ?"} ORDER BY s.id DESC LIMIT 50`, +req.id, ...kit.mine, ...(kit.can("owner") ? [] : [kit.user.id])) }) },
  tiles(kit) {
    const n = kit.sql.all(`SELECT COUNT(*) AS n FROM reminders WHERE status = 'active' AND entity IN (${kit.scope.map(() => "?").join(",") || "''"})${kit.can("owner") ? "" : " AND created_by = ?"}`, ...kit.scope, ...(kit.can("owner") ? [] : [kit.user.id]))[0].n;
    const failed = kit.sql.all("SELECT COUNT(*) AS n FROM reminder_sends WHERE ok = 0 AND at >= ?", kit.addDays(kit.today, -7))[0].n;
    return [{ label: "Reminders", value: String(n), hint: failed ? `${failed} email${failed > 1 ? "s" : ""} not sent this week` : "scheduled emails", go: "#/reminders/Reminders", tone: failed ? "late" : "" }];
  },
  exportTables: ["reminders", "reminder_sends"],
};

/** For the Worker: reminders due now (each with its recipients). */
export function dueReminders(sql, now = new Date().toISOString(), limit = 25) {
  sql.run("UPDATE reminders SET status = 'active' WHERE status = 'sending' AND updated_at < ?", new Date(Date.parse(now) - 30 * 6e4).toISOString()); // a check that stopped half way
  return sql.all("SELECT * FROM reminders WHERE status = 'active' AND next_at IS NOT NULL AND next_at <= ? ORDER BY next_at LIMIT ?", now, limit);
}
/** After sending: log each address, then move the reminder to its next time (or finish it). results = [{ to, ok, error }]. */
export function sentReminder(sql, r, results, now = new Date().toISOString()) {
  for (const x of results) sql.run("INSERT INTO reminder_sends (entity, reminder_id, at, recipient, ok, error, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?)", r.entity, r.id, now, x.to, x.ok ? 1 : 0, x.error ? String(x.error).slice(0, 300) : null, now, now);
  const cur = sql.all("SELECT status, resume_at FROM reminders WHERE id = ?", r.id)[0] || {}, resume = cur.resume_at ?? r.resume_at;
  let next = r.repeat !== "none" && resume ? resume : nextTime(r.next_at, r.repeat, r.tz, +String(r.at).slice(8, 10)); // after "Send now": back to the usual time
  if (next && Date.parse(next) <= Date.parse(now) && r.repeat !== "none") next = nextTime(next, r.repeat, r.tz, +String(r.at).slice(8, 10));
  while (next && Date.parse(next) <= Date.parse(now)) next = nextTime(next, r.repeat, r.tz, +String(r.at).slice(8, 10)); // skip times missed while switched off
  if (next && r.until && toLocal(next, r.tz).slice(0, 10) > r.until) next = null;
  const errs = results.filter((x) => !x.ok);
  // a person who paused or cancelled it while it was being sent wins: their status is kept
  sql.run("UPDATE reminders SET next_at = ?, resume_at = NULL, status = CASE WHEN status IN ('paused', 'cancelled') THEN status ELSE ? END, sent_count = sent_count + ?, last_sent_at = ?, last_error = ?, updated_at = ? WHERE id = ?", next, next ? "active" : "done",
    results.filter((x) => x.ok).length ? 1 : 0, now, errs.length ? errs.map((x) => `${x.to}: ${x.error}`).join("; ").slice(0, 500) : null, now, r.id);
}
export function reminderText(r) {
  return `${r.message || r.title}\n\n--\nA reminder from the Desk${r.repeat !== "none" ? ` (repeats ${r.repeat}${r.until ? ` until ${r.until}` : ""})` : ""}. Change or stop it in the Desk under Reminders.`;
}

/** The stored documents to attach to a reminder's email: [{ name, mime, bytes }]. */
export function reminderFiles(sql, r, getBlob) {
  if (!r.files) return [];
  return r.files.split(",").map(Number).filter(Boolean).map((id) => sql.all("SELECT name, blob_id FROM files WHERE id = ?", id)[0]).filter((f) => f?.blob_id)
    .map((f) => { const b = getBlob(sql, f.blob_id); return b && { name: b.name || f.name || "document", mime: b.mime, bytes: b.bytes }; }).filter(Boolean);
}
