// Fixes from the 21 Dec 2026 bug check (functional bugs only): money and currency, reminders, recurring dates, corporate tax,
// stuck queues, HR, undo, restore, backups, Studio and import. Sample data only.
import { test } from "node:test";
import assert from "node:assert/strict";
import { world, days } from "./helper.mjs";
import { ctDue, ctApplies, ctEstimate } from "../src/modules/annual.js";
import { peopleRound } from "../src/modules/hr.js";
import { dueReminders, sentReminder } from "../src/modules/reminders.js";
import { sweepStuck } from "../src/jobs.js";
import { afterRestore, newId, ID_RE, toPrune } from "../src/backup.js";
import { staleBackupAlert, handleHook } from "../src/core.js";
import { toDate, dateDoubt } from "../src/modules/import.js";

const inv = (w, body = {}) => w.call(w.owner, "POST", "invoices", { entity: "shortlist", bill_to: "Sample Client LLC", lines: [{ description: "Sample work", unit_price: 1000 }], ...body }).record;
const pending = (w, kind) => w.call(w.owner, "GET", "proposals").proposals.filter((p) => p.kind === kind);

test("a deal's currency reaches its invoice; a deal added as won is closed properly (closed date, delivery job, invoice)", () => {
  const w = world(), { owner, call, sql } = w;
  const d = call(owner, "POST", "deals", { pipeline: "shortlist-sales", title: "Sample USD deal", value: 10000, currency: "USD", stage: "Paid" }).deal;
  assert.equal(d.stage, "Paid"); assert.ok(d.closed_at);
  assert.equal(sql.all("SELECT COUNT(*) AS n FROM deals WHERE parent_id = ? AND pipeline = 'shortlist-delivery'", d.id)[0].n, 1);
  const i = sql.all("SELECT * FROM invoices WHERE deal_id = ?", d.id)[0];
  assert.equal(i.currency, "USD"); assert.equal(i.subtotal, 10000);
  w.refuses(400, () => inv(w, { currency: "dollars" }));
  assert.equal(inv(w, { currency: "usd" }).currency, "USD");
});

test("a sent invoice keeps its date, buyer, TRN and address; notes can still change", () => {
  const w = world(), { owner, call, refuses } = w;
  const i = inv(w, { bill_trn: "Sample TRN" }); call(owner, "POST", `invoices/${i.id}/send`, {});
  for (const set of [{ issue_date: days(-3) }, { bill_to: "Other LLC" }, { bill_trn: "Other" }, { bill_address: "Somewhere" }, { currency: "USD" }]) refuses(400, () => call(owner, "PATCH", `invoices/${i.id}`, set));
  assert.equal(call(owner, "PATCH", `invoices/${i.id}`, { notes: "Sample note", bill_to: "Sample Client LLC" }).record.notes, "Sample note");
});

test("reminders: one reminder goes out, not two; older-stage proposals close; sending twice is skipped", () => {
  const w = world(), { owner, call, sql, agents } = w;
  const i = inv(w, { issue_date: days(-40), due_date: days(-20), bill_email: "accounts@example.com" }); call(owner, "POST", `invoices/${i.id}/send`, {});
  const sam = w.person("Sam", { areas: ["accounts"] });
  const early = call(sam, "POST", "proposals", { entity: "shortlist", kind: "invoice.reminder", title: "Reminder 1 (late)", payload: { invoice_id: i.id, stage: 1 } }).proposal;
  agents("collections");
  const stage2 = pending(w, "invoice.reminder").find((p) => p.payload.stage === 2);
  call(owner, "POST", `proposals/${stage2.id}/approve`, {});
  const outbox = () => sql.all("SELECT * FROM outbox WHERE ref_type = 'invoice' AND ref_id = ? AND title LIKE 'Reminder%'", i.id);
  assert.equal(outbox().length, 1);
  assert.equal(sql.all("SELECT status FROM proposals WHERE id = ?", early.id)[0].status, "rejected"); // closed, never sent after the later one
  const again = call(sam, "POST", "proposals", { entity: "shortlist", kind: "invoice.reminder", title: "Reminder 2 again", payload: { invoice_id: i.id, stage: 2 } }).proposal;
  assert.match(call(owner, "POST", `proposals/${again.id}/approve`, {}).proposal.result.skipped, /went out/);
  assert.equal(outbox().length, 1);
  // invoice.send approved twice: the second does not email the client again
  const j = inv(w); const s1 = call(sam, "POST", "proposals", { entity: "shortlist", kind: "invoice.send", title: "Send", payload: { invoice_id: j.id } }).proposal;
  const s2 = call(sam, "POST", "proposals", { entity: "shortlist", kind: "invoice.send", title: "Send again", payload: { invoice_id: j.id } }).proposal;
  call(owner, "POST", `proposals/${s1.id}/approve`, {}); assert.ok(call(owner, "POST", `proposals/${s2.id}/approve`, {}).proposal.result.skipped);
  assert.equal(sql.all("SELECT COUNT(*) AS n FROM outbox WHERE ref_type = 'invoice' AND ref_id = ?", j.id)[0].n, 1);
});

test("recurring invoices: the 31st stays at month end; a rejected draft moves the date on and is raised again", () => {
  const w = world(), { owner, call, sql, agents } = w;
  const r = call(owner, "POST", "recurring-invoices", { entity: "shortlist", name: "Sample retainer", bill_to: "Sample Bakery", lines: [{ description: "Retainer", unit_price: 1500 }], every: "month", next_date: "2025-10-31" }).record;
  const step = (decide) => { agents("recurring"); const p = pending(w, "invoice.create").find((x) => x.payload.recurring_id === r.id); call(owner, "POST", `proposals/${p.id}/${decide}`, {}); return sql.all("SELECT next_date FROM recurring_invoices WHERE id = ?", r.id)[0].next_date; };
  assert.equal(step("approve"), "2025-11-30");
  assert.equal(step("approve"), "2025-12-31"); // back to the 31st, not stuck on the 30th
  step("reject"); agents("recurring");
  assert.equal(sql.all("SELECT next_date FROM recurring_invoices WHERE id = ?", r.id)[0].next_date, "2026-01-31");
  assert.ok(pending(w, "invoice.create").some((p) => p.payload.recurring_id === r.id && p.title)); // the next one is asked for
});

function subs() {
  const w = world(), { call, owner } = w;
  const c = call(owner, "POST", "clients", { entity: "shortlist", name: "Sample Falcon LLC" }).record;
  const book = call(owner, "POST", "book-clients", { client_id: c.id }).record;
  return { ...w, c, book };
}
test("subscription charges: foreign currency converted at a stored rate or refused; VAT lines balance to the fils", () => {
  const { call, owner, c, sql, refuses } = subs();
  const usd = call(owner, "POST", "subscriptions", { client_id: c.id, name: "Sample Cloud", amount: 10, currency: "USD", vat_rate: 0, paid_by: "shortlist-card" }).record;
  const r = call(owner, "POST", `subscriptions/${usd.id}/charge`, {});
  assert.equal(r.charge.amount, 36.73); assert.match(r.notes[0], /converted at 3.6725/);
  assert.equal(sql.all("SELECT amount FROM expenses WHERE id = ?", r.charge.expense_id)[0].amount, 36.73);
  const eur = call(owner, "POST", "subscriptions", { client_id: c.id, name: "Sample EU tool", amount: 10, currency: "EUR", vat_rate: 0, paid_by: "shortlist-card" }).record;
  refuses(400, () => call(owner, "POST", `subscriptions/${eur.id}/charge`, {}));
  call(owner, "PUT", "settings", { entity: "*", key: "fx.aed_per", value: { EUR: 4 } });
  assert.equal(call(owner, "POST", `subscriptions/${eur.id}/charge`, {}).charge.amount, 40);
  for (const amount of [1.15, 1.36, 2.2, 3.04, 105]) { // amounts whose 5% did not add up before: every one now posts
    const s = call(owner, "POST", "subscriptions", { client_id: c.id, name: `Sample ${amount}`, amount, paid_by: "shortlist-card" }).record;
    const ch = call(owner, "POST", `subscriptions/${s.id}/charge`, {});
    assert.ok(ch.charge.journal_id, `${amount}: ${ch.notes.join("; ")}`);
    const t = sql.all("SELECT ROUND(SUM(debit), 2) AS d, ROUND(SUM(credit), 2) AS c FROM book_lines WHERE journal_id = ?", ch.charge.journal_id)[0];
    assert.equal(t.d, amount); assert.equal(t.c, amount);
  }
});
test("a book that is not VAT registered gets no VAT lines: the VAT is part of the cost", () => {
  const { call, owner, c, book, sql } = subs();
  call(owner, "PATCH", `book-clients/${book.id}`, { vat_registered: false });
  const s = call(owner, "POST", "subscriptions", { client_id: c.id, name: "Sample Workspace", amount: 105, paid_by: "shortlist-card" }).record;
  const ch = call(owner, "POST", `subscriptions/${s.id}/charge`, {});
  const lines = sql.all("SELECT a.code, l.debit, l.credit, l.vat_code FROM book_lines l JOIN book_accounts a ON a.id = l.account_id WHERE l.journal_id = ? ORDER BY position", ch.charge.journal_id);
  assert.deepEqual(lines.map((l) => [l.code, l.debit, l.credit, l.vat_code]), [["6350", 105, 0, "OS"], ["2175", 0, 105, "OS"]]);
  const j = call(owner, "POST", "book-journals", { book_id: book.id, date: days(0), memo: "Sample rent", lines: [{ account_code: "6210", debit: 1000, vat_code: "SR" }, { account_code: "1220", credit: 1050 }] });
  assert.deepEqual(j.record.lines.map((l) => [l.code, l.debit, l.credit, l.vat_code]), [["6210", 1050, 0, "OS"], ["1220", 0, 1050, "OS"]]);
});

test("corporate tax: periods before June 2023 are not required; relief needs earlier periods under AED 3m; due exactly 9 months on", () => {
  assert.equal(ctDue("2025-12-31"), "2026-09-30"); assert.equal(ctDue("2025-06-30"), "2026-03-30"); assert.equal(ctDue("2024-03-15"), "2024-12-15");
  assert.equal(ctApplies("2023-12-31"), false); assert.equal(ctApplies("2024-05-31"), true); assert.equal(ctApplies("2024-12-31"), true);
  assert.equal(ctEstimate({ fy_end: "2023-12-31", figures: { revenue: 5e6, profit: 1e6 } }).tax_estimate, 0);
  const y = { fy_end: "2025-12-31", figures: { revenue: 2e6, profit: 500000 } };
  assert.equal(ctEstimate(y).sbr_possible, true);
  assert.equal(ctEstimate(y, [{ fy_end: "2024-12-31", figures: { revenue: 4e6 } }]).sbr_possible, false);
  assert.equal(ctEstimate(y, [{ fy_end: "2023-12-31", figures: { revenue: 4e6 } }]).sbr_possible, true); // that period was before CT
});

test("stuck work is swept after 15 minutes: AI jobs go back to the queue, sends that may have gone out are marked failed", () => {
  const { sql } = world(), old = new Date(Date.now() - 20 * 6e4).toISOString(), fresh = new Date().toISOString();
  sql.run("INSERT INTO ai_jobs (kind, entity, status, attempts, started_at, created_at) VALUES ('intake', 'shortlist', 'running', 1, ?, ?)", old, old);
  sql.run("INSERT INTO ai_jobs (kind, entity, status, attempts, started_at, created_at) VALUES ('intake', 'shortlist', 'running', 1, ?, ?)", fresh, fresh);
  sql.run("INSERT INTO outbox (entity, kind, status, claimed_at, created_at) VALUES ('shortlist', 'accounts.message', 'sending', ?, ?)", old, old);
  sql.run("INSERT INTO wa_leads (phone, entity, created_at, updated_at) VALUES ('971500000001', 'shortlist', ?, ?)", old, old);
  sql.run("INSERT INTO wa_lead_msgs (lead_id, dir, text, status, claimed_at, at) VALUES (1, 'in', 'hello', 'working', ?, ?)", old, old);
  sweepStuck(sql);
  assert.deepEqual(sql.all("SELECT status FROM ai_jobs ORDER BY id").map((r) => r.status), ["queued", "running"]);
  assert.equal(sql.all("SELECT status FROM outbox")[0].status, "failed");
  assert.equal(sql.all("SELECT status FROM wa_lead_msgs")[0].status, "queued");
});

test("reminders: Send now keeps a repeating reminder's usual time; a cancel made while it was sending is kept", () => {
  const { call, owner, sql } = world();
  const at = new Date(Date.now() + 2 * 864e5 + 4 * 36e5).toISOString().slice(0, 10) + "T09:00";
  const r = call(owner, "POST", "reminders", { title: "Daily", recipients: "owner@example.com", at, repeat: "daily" }).record;
  const usual = sql.all("SELECT next_at FROM reminders WHERE id = ?", r.id)[0].next_at;
  call(owner, "POST", `reminders/${r.id}/send-now`, {});
  const due = dueReminders(sql); assert.equal(due.length, 1);
  sentReminder(sql, due[0], [{ to: "owner@example.com", ok: true }]);
  assert.equal(sql.all("SELECT next_at FROM reminders WHERE id = ?", r.id)[0].next_at, usual);
  sql.run("UPDATE reminders SET status = 'sending' WHERE id = ?", r.id); const row = sql.all("SELECT * FROM reminders WHERE id = ?", r.id)[0];
  call(owner, "PATCH", `reminders/${r.id}`, { status: "cancelled" });
  sentReminder(sql, row, [{ to: "owner@example.com", ok: true }]);
  assert.equal(sql.all("SELECT status FROM reminders WHERE id = ?", r.id)[0].status, "cancelled");
});

test("HR: leaving becomes left after the last day; payroll pro-rates joiners, refuses mixed currencies and negative net pay", () => {
  const w = world(), { owner, call, sql, refuses } = w;
  const staff = (body, pay) => { const e = call(owner, "POST", "employees", { entity: "shortlist", name: "Sample Person", start_date: "2025-01-01", ...body }).record; if (pay) call(owner, "PUT", `hr-pay/${e.id}`, pay); return e; };
  const gone = staff({ name: "Sample Leaver", status: "leaving", end_date: days(-2), passport_expiry: days(20) });
  peopleRound(w.sys());
  assert.equal(sql.all("SELECT status FROM employees WHERE id = ?", gone.id)[0].status, "left");
  staff({ name: "Sample Full" }, { basic: 6000, allowances: 0 });
  staff({ name: "Sample Joiner", start_date: "2027-03-17" }, { basic: 3100, allowances: 0 });
  const run = call(owner, "POST", "payroll", { entity: "shortlist", month: "2027-03" }).run;
  const j = run.lines.find((l) => l.name === "Sample Joiner");
  assert.equal(j.basic, 1500); assert.equal(j.days, 15); assert.match(j.note, /joined 2027-03-17/);
  refuses(400, () => call(owner, "PATCH", `payroll/${run.id}`, { lines: [{ employee_id: j.employee_id, deductions: 2000 }] }));
  staff({ name: "Sample Dollar" }, { basic: 1000, allowances: 0, currency: "USD" });
  refuses(400, () => call(owner, "POST", "payroll", { entity: "shortlist", month: "2027-04" }));
});

test("Renewed on a staff document writes the employee record, so the People agent stops chasing it", () => {
  const w = world(), { owner, call, sql } = w;
  const e = call(owner, "POST", "employees", { entity: "shortlist", name: "Sample Staff", start_date: "2025-01-01", passport_expiry: days(20) }).record;
  const item = sql.all("SELECT * FROM dated_items WHERE ref_type = 'employee' AND ref_id = ? AND kind = 'passport'", e.id)[0];
  assert.ok(peopleRound(w.sys()).some((p) => /passport/i.test(p.title)));
  call(owner, "PATCH", `dated-items/${item.id}`, { status: "renewed" });
  assert.equal(sql.all("SELECT passport_expiry FROM employees WHERE id = ?", e.id)[0].passport_expiry, null);
  assert.ok(!peopleRound(w.sys()).some((p) => /passport/i.test(p.title)));
  call(owner, "PATCH", `dated-items/${item.id}`, { expires: days(3000) }); // a new date typed on the line goes on the record too
  assert.equal(sql.all("SELECT passport_expiry FROM employees WHERE id = ?", e.id)[0].passport_expiry, days(3000));
});

test("undoing an automatic payment puts the invoice back to unpaid", () => {
  const w = world(), { owner, call } = w;
  const i = inv(w); call(owner, "POST", `invoices/${i.id}/send`, {});
  const p = w.sys().act({ entity: "shortlist", kind: "payment.record", title: "Sample payment", payload: { invoice_id: i.id, amount: i.total } });
  assert.equal(p.status, "auto"); assert.equal(call(owner, "GET", `invoices/${i.id}`).record.status, "paid");
  call(owner, "POST", `proposals/${p.id}/undo`, {});
  const after = call(owner, "GET", `invoices/${i.id}`).record;
  assert.equal(after.status, "sent"); assert.equal(after.paid, 0); assert.equal(after.balance, i.total);
});

test("after a restore, waiting emails and AI jobs are held until an owner releases them", () => {
  const { sql, owner, call } = world(), t = new Date().toISOString();
  sql.run("INSERT INTO outbox (entity, kind, status, created_at) VALUES ('shortlist', 'accounts.message', 'queued', ?)", t);
  sql.run("INSERT INTO ai_jobs (kind, entity, status, created_at) VALUES ('intake', 'shortlist', 'queued', ?)", t);
  afterRestore(sql);
  assert.equal(sql.all("SELECT status FROM outbox")[0].status, "held"); assert.equal(sql.all("SELECT status FROM ai_jobs")[0].status, "held");
  call(owner, "POST", "jobs/release", {});
  assert.equal(sql.all("SELECT status FROM outbox")[0].status, "queued"); assert.equal(sql.all("SELECT status FROM ai_jobs")[0].status, "queued");
});

test("backups: ids never collide, an unknown kind is never pruned, a stale backup raises one task", () => {
  const a = newId(new Date("2026-12-08T03:17:00Z")), b = newId(new Date("2026-12-08T03:17:00Z"));
  assert.notEqual(a, b); assert.ok(ID_RE.test(a) && ID_RE.test("20261208T031700Z"));
  const now = new Date("2026-12-08T12:00:00Z"), ids = []; for (let d = 0; d < 500; d++) ids.push(new Date(now - d * 864e5).toISOString().slice(0, 10).replace(/-/g, "") + "T031700Z");
  const gone = toPrune(ids, { [ids[300]]: "?", [ids[301]]: "daily" }, now);
  assert.ok(!gone.includes(ids[300]) && gone.includes(ids[301]));
  const { sql } = world();
  staleBackupAlert(sql, { hours: 31, last: null }); staleBackupAlert(sql, { hours: 32, last: null });
  assert.equal(sql.all("SELECT COUNT(*) AS n FROM tasks WHERE ref_type = 'backup' AND status = 'open'")[0].n, 1);
});

test("Studio: article cards join their reel; cards with an id are filed once, across batches", () => {
  const w = world(), B = "https://media.reva-works.com/reels/shortlist/", hook = (body) => handleHook(w.sql, "reels", body, w.opts).data;
  w.call(w.owner, "PUT", "settings", { entity: "shortlist", key: "marketing.reel_channel", value: "shortlist" });
  const ev = (stage, run, data = {}) => ({ stage, run_id: String(run), base: B + run, ...data });
  hook({ channel: "shortlist", run_id: "201", inputs: { mode: "script", topic: "Sample" }, events: [ev("script", 201, { id: "e1", title: "Sample reel" })] });
  hook({ channel: "shortlist", run_id: "201", inputs: {}, events: [ev("script", 201, { id: "e1", title: "Sample reel" }), ev("caption", 201, { id: "e2", text: "x" })] });
  assert.equal(w.sql.all("SELECT COUNT(*) AS n FROM mkt_reel_cards WHERE run_id = '201'")[0].n, 2);
  hook({ channel: "shortlist", run_id: "300", inputs: { reel: "201" }, events: [ev("article", 300, { id: "a1", reel: "201", title: "Sample guide", words: 900 })] });
  const art = w.sql.all("SELECT * FROM mkt_reel_cards WHERE stage = 'article'")[0];
  assert.equal(art.thread, w.sql.all("SELECT thread FROM mkt_reel_cards WHERE run_id = '201' LIMIT 1")[0].thread);
  assert.equal(w.sql.all("SELECT stage FROM mkt_reels")[0].stage, "script"); // the reel's own stage is unchanged
});

test("import dates: timestamps with a zone become Dubai dates; unclear day and month are flagged", () => {
  assert.equal(toDate("2025-03-05T22:30:00Z"), "2025-03-06"); assert.equal(toDate("2025-03-05T10:00:00+05:00"), "2025-03-05"); assert.equal(toDate("2025-03-05"), "2025-03-05");
  assert.equal(toDate("03/04/2025"), "2025-04-03"); assert.match(dateDoubt("03/04/2025"), /other way round/);
  assert.equal(toDate("04/25/2025"), "2025-04-25"); assert.match(dateDoubt("04/25/2025"), /month first/);
  assert.equal(dateDoubt("25/04/2025"), null);
});

test("approvals and questions return how many there are, not only the first 200", () => {
  const w = world(), { owner, call } = w, sam = w.person("Sam");
  for (let i = 0; i < 3; i++) call(sam, "POST", "proposals", { entity: "shortlist", kind: "task.create", title: `Sample ${i}`, payload: { title: "x" } });
  assert.equal(call(owner, "GET", "proposals").total, 3);
  assert.equal(typeof call(owner, "GET", "questions").total, "number");
});
