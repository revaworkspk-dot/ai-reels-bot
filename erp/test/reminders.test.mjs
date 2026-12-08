// Email reminders: times and repeats, who may send to whom, chat steps, the send loop, and the chat's tap-to-answer choices. Sample data only.
import { test } from "node:test";
import assert from "node:assert/strict";
import { world } from "./helper.mjs";
import { toUtc, toLocal, nextTime, dueReminders, sentReminder, reminderText } from "../src/modules/reminders.js";
import { runAssistant } from "../src/jobs.js";

const future = (days, hm = "09:00") => `${new Date(Date.now() + days * 864e5).toISOString().slice(0, 10)}T${hm}`;

test("local time and repeats: Dubai and Karachi, month ends, weekdays, until", () => {
  assert.equal(toUtc("2026-12-09T09:00", "Asia/Dubai"), "2026-12-09T05:00:00.000Z");
  assert.equal(toUtc("2026-12-09T09:00", "Asia/Karachi"), "2026-12-09T04:00:00.000Z");
  assert.equal(toLocal("2026-12-09T05:00:00.000Z", "Asia/Dubai"), "2026-12-09T09:00");
  assert.equal(toUtc("tomorrow", "Asia/Dubai"), null);
  const jan31 = toUtc("2027-01-31T10:00", "Asia/Dubai");
  const feb = nextTime(jan31, "monthly", "Asia/Dubai", 31), mar = nextTime(feb, "monthly", "Asia/Dubai", 31);
  assert.equal(toLocal(feb, "Asia/Dubai"), "2027-02-28T10:00"); assert.equal(toLocal(mar, "Asia/Dubai"), "2027-03-31T10:00");
  const fri = toUtc("2026-12-11T09:00", "Asia/Dubai"); // a Friday
  assert.equal(toLocal(nextTime(fri, "weekdays", "Asia/Dubai"), "Asia/Dubai"), "2026-12-14T09:00"); // Monday
  assert.equal(nextTime(fri, "none", "Asia/Dubai"), null);
  assert.equal(toLocal(nextTime(fri, "yearly", "Asia/Dubai", 11), "Asia/Dubai"), "2027-12-11T09:00");
});

test("Desk people get reminders at once; outside addresses need an owner or manager", () => {
  const { call, owner, person, refuses } = world();
  const sam = person("Sam");
  const r = call(sam, "POST", "reminders", { title: "Sample: file VAT", recipients: "sam@example.com, OWNER@example.com", at: future(2), repeat: "monthly" }).record;
  assert.deepEqual(r.recipients, ["sam@example.com", "owner@example.com"]); assert.equal(r.external, 0); assert.ok(r.next_at);
  refuses(403, () => call(sam, "POST", "reminders", { title: "x", recipients: "client@sample.test", at: future(2) }));
  refuses(400, () => call(sam, "POST", "reminders", { title: "x", recipients: "not-an-email", at: future(2) }));
  refuses(400, () => call(sam, "POST", "reminders", { title: "x", recipients: "sam@example.com", at: "2020-01-01T09:00" }));
  assert.equal(call(owner, "POST", "reminders", { title: "Sample: client licence", recipients: "client@sample.test", at: future(3) }).record.external, 1);
  // staff see their own and the ones addressed to them; owners see all
  assert.equal(call(sam, "GET", "reminders").reminders.length, 1);
  assert.equal(call(owner, "GET", "reminders").reminders.length, 2);
});

test("chat steps: reminder.create for Desk people runs, outsiders go through reminder.external", () => {
  const w = world(), { sys, REGISTRY, sql } = w;
  const run = (kind, p) => REGISTRY.EXEC[kind].run(sys(), { entity: "shortlist", ...p });
  const r = run("reminder.create", { title: "Sample: renew licence", message: "Renew the sample licence.", at: future(1, "10:30"), tz: "Asia/Karachi", recipients: ["owner@example.com"] });
  assert.equal(sql.all("SELECT tz FROM reminders WHERE id = ?", r.id)[0].tz, "Asia/Karachi");
  assert.throws(() => run("reminder.create", { title: "x", at: future(1), recipients: ["client@sample.test"] }), /reminder.external/);
  assert.throws(() => run("reminder.create", { title: "x", at: future(1), recipients: ["me"] }), /GET \/api\/me/);
  const e = run("reminder.external", { title: "Sample: your documents", at: future(1), recipients: ["client@sample.test"] });
  assert.equal(sql.all("SELECT external FROM reminders WHERE id = ?", e.id)[0].external, 1);
  assert.ok(REGISTRY.EXEC["reminder.external"].outward && !REGISTRY.EXEC["reminder.external"].auto);
});

test("the send loop: due ones go out, repeats move on, failures are kept, once-only ones finish", () => {
  const { call, owner, sql } = world();
  const once = call(owner, "POST", "reminders", { title: "Once", recipients: "owner@example.com", at: future(1) }).record;
  const monthly = call(owner, "POST", "reminders", { title: "Monthly", recipients: "owner@example.com,sam@example.com", at: future(1), repeat: "monthly", until: future(40).slice(0, 10) }).record;
  const later = new Date(Date.now() + 2 * 864e5).toISOString();
  const due = dueReminders(sql, later);
  assert.deepEqual(due.map((r) => r.title).sort(), ["Monthly", "Once"]);
  for (const r of due) sentReminder(sql, r, r.recipients.split(",").map((to) => ({ to, ok: to !== "sam@example.com", error: to === "sam@example.com" ? "destination address not verified" : null })), later);
  const a = sql.all("SELECT * FROM reminders WHERE id = ?", once.id)[0], b = sql.all("SELECT * FROM reminders WHERE id = ?", monthly.id)[0];
  assert.equal(a.status, "done"); assert.equal(a.next_at, null); assert.equal(a.sent_count, 1);
  assert.equal(b.status, "active"); assert.ok(b.next_at > later); assert.match(b.last_error, /not verified/);
  assert.equal(sql.all("SELECT COUNT(*) AS n FROM reminder_sends WHERE ok = 0")[0].n, 1);
  // the next month is past "until": the repeat ends there
  const next = dueReminders(sql, new Date(Date.parse(b.next_at) + 6e4).toISOString());
  sentReminder(sql, next[0], [{ to: "owner@example.com", ok: true }], new Date(Date.parse(b.next_at) + 6e4).toISOString());
  assert.equal(sql.all("SELECT status FROM reminders WHERE id = ?", monthly.id)[0].status, "done");
  assert.match(reminderText({ title: "T", message: "Body", repeat: "monthly", until: null }), /repeats monthly/);
  // send now: due straight away
  call(owner, "POST", `reminders/${once.id}/send-now`, {});
  assert.equal(dueReminders(sql).length, 1);
});

test("Ask the Desk can show tap-to-answer choices and ends its turn there", async () => {
  const w = world(); let calls = 0;
  const out = await runAssistant({ tx: (fn) => fn(w.sql), userOf: () => w.owner, text: "remind us about VAT", opts: w.opts, ai: { turn: async ({ tools, system }) => {
    calls++;
    assert.ok(tools.some((t) => t.name === "offer_choices")); assert.match(system, /offer_choices/);
    return { stop_reason: "tool_use", content: [{ type: "text", text: "Sure." }, { type: "tool_use", id: "c1", name: "offer_choices", input: { question: "Who should get it?", options: ["Me (owner@example.com)", "Sam (sam@example.com)"], multiple: true } }], usage: { input_tokens: 1, output_tokens: 1 } };
  } } });
  assert.equal(calls, 1);
  assert.equal(out.reply, "Sure.\n\nWho should get it?");
  assert.deepEqual(out.choices, { options: ["Me (owner@example.com)", "Sam (sam@example.com)"], multiple: true });
});

test("send_now: a chat reminder for right away is due within a minute", () => {
  const w = world();
  const r = w.REGISTRY.EXEC["reminder.create"].run(w.sys(), { entity: "shortlist", title: "Desk test", message: "Test", recipients: ["owner@example.com"], send_now: true });
  assert.equal(r.sending, "within a minute");
  assert.equal(dueReminders(w.sql, new Date(Date.now() + 2 * 6e4).toISOString()).length, 1);
});

test("a reminder asked for in the chat belongs to the person: they list and cancel it", () => {
  const w = world(), { call, person, REGISTRY, sys } = w;
  const sam = person("Sam");
  const r = REGISTRY.EXEC["reminder.create"].run(sys(), { entity: "shortlist", title: "Sample: call the bank", at: future(1), repeat: "daily", recipients: ["owner@example.com"], _asked_by: sam.id });
  const mine = call(sam, "GET", "reminders").reminders;
  assert.equal(mine.length, 1); assert.equal(mine[0].id, r.id);
  assert.equal(call(sam, "PATCH", `reminders/${r.id}`, { status: "cancelled" }).record.status, "cancelled");
});

test("an email with a stored document attached: the reminder keeps it and the message carries it", async () => {
  const w = world(), { call, owner, sql, REGISTRY, sys } = w;
  const { reminderFiles } = await import("../src/modules/reminders.js"), { newMime } = await import("../src/mail.js"), { getBlob } = await import("../src/core.js");
  const PostalMime = (await import("postal-mime")).default;
  const blob = call(owner, "POST", "upload", undefined, {}, { bytes: new Uint8Array([37, 80, 68, 70, 1, 2, 3]), mime: "application/pdf", filename: "Sample licence.pdf" }).blob;
  const file = call(owner, "POST", "files", { entity: "shortlist", name: "Sample licence.pdf", blob_id: blob.id }).record;
  const r = REGISTRY.EXEC["reminder.create"].run(sys(), { entity: "shortlist", title: "Sample: licence expiry", message: "The licence expires on 2027-09-28.", recipients: ["owner@example.com"], send_now: true, files: [file.id] });
  const rec = call(owner, "GET", `reminders/${r.id}`).record;
  assert.equal(rec.attachments.length, 1); assert.equal(rec.attachments[0].name, "Sample licence.pdf");
  assert.throws(() => REGISTRY.EXEC["reminder.create"].run(sys(), { entity: "shortlist", title: "x", recipients: ["owner@example.com"], send_now: true, files: [9999] }), /not found/);
  const att = reminderFiles(sql, sql.all("SELECT * FROM reminders WHERE id = ?", r.id)[0], getBlob);
  const raw = newMime({ from: "reminders@desk.example", to: "owner@example.com", subject: "Sample: licence expiry", text: "Body text", attachments: att });
  const mail = await PostalMime.parse(raw);
  assert.equal(mail.subject, "Sample: licence expiry"); assert.match(mail.text, /Body text/);
  assert.equal(mail.attachments.length, 1); assert.equal(mail.attachments[0].filename, "Sample licence.pdf");
  assert.deepEqual([...new Uint8Array(mail.attachments[0].content)], [37, 80, 68, 70, 1, 2, 3]);
});
