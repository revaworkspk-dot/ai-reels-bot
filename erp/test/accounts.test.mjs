import { test } from "node:test";
import assert from "node:assert/strict";
import { world, days } from "./helper.mjs";

const acct = (w, name, extra = {}) => w.person(name, { areas: ["accounts"], ...extra });
const inv = (w, body = {}, user = w.owner) => w.call(user, "POST", "invoices", { entity: "shortlist", bill_to: "Sample Client LLC", lines: [{ description: "Sample work", qty: 1, unit_price: 1000 }], ...body }).record;
const sent = (w, body) => w.call(w.owner, "POST", `invoices/${inv(w, body).id}/send`, {}).record;
const get = (w, id) => w.call(w.owner, "GET", `invoices/${id}`).record;
const pending = (w, kind) => w.call(w.owner, "GET", "proposals").proposals.filter((p) => p.kind === kind);
async function drop(w, type, fields, { confidence = 0.95, entity = "shortlist" } = {}) {
  const { blob } = w.raw(w.owner, "POST", "upload", null, null, { bytes: new Uint8Array([1, 2, 3]), mime: "image/jpeg", filename: `${type}.jpg` }).data;
  const { file } = w.call(w.owner, "POST", "inbox", { blob_id: blob.id, entity });
  await w.ai((req) => { const data = Object.fromEntries(req.schema.properties.data.required.map((k) => [k, null])); data[type] = fields;
    return { doc_type: type, confidence, title: `Sample ${type}`, summary: "A sample document.", entity, data }; });
  return w.call(w.owner, "GET", `files/${file.id}`).record;
}

test("line maths: VAT per line, government fees out of scope, services fill the price, numbering per entity and year", () => {
  const w = world(), { owner, call } = w;
  const svc = call(owner, "POST", "services", { entity: "shortlist", name: "Sample setup", price: 6500 }).record;
  const gov = call(owner, "POST", "services", { entity: "shortlist", name: "Sample licence fee", price: 12500, gov_fee: true, vat_rate: 5 }).record;
  assert.equal(gov.vat_rate, 0);
  const i = inv(w, { lines: [{ service_id: svc.id }, { service_id: gov.id }, { description: "Visa processing", qty: 3, unit_price: 333.33 }, { description: "Export work", unit_price: 100, vat_rate: 0 }] });
  const lines = typeof i.lines === "string" ? JSON.parse(i.lines) : i.lines;
  assert.equal(lines[0].description, "Sample setup"); assert.equal(lines[0].vat, 325); assert.equal(lines[1].gov_fee, true); assert.equal(lines[1].vat, 0);
  assert.equal(lines[2].net, 999.99); assert.equal(lines[2].vat, 50);
  assert.deepEqual([i.subtotal, i.gov_fees, i.vat, i.total, i.balance, i.status], [7599.99, 12500, 375, 20474.99, 20474.99, "draft"]);
  const year = i.issue_date.slice(0, 4);
  assert.equal(i.number, `INV-SL-${year}-0001`); assert.equal(i.currency, "AED"); assert.equal(i.due_date, days(14));
  assert.equal(inv(w).number, `INV-SL-${year}-0002`); assert.equal(inv(w, { entity: "atc" }).number, `INV-ATC-${year}-0001`);
  for (const bad of [[{ description: "", unit_price: 1 }], [{ description: "x", qty: 0, unit_price: 1 }], [{ description: "x", unit_price: "abc" }], [{ description: "x", unit_price: 1, vat_rate: 120 }], [{ description: "x", unit_price: -10 }]])
    w.refuses(400, () => inv(w, { lines: bad }));
  w.refuses(400, () => inv(w, { bill_to: "" }));
  w.refuses(400, () => inv(w, { issue_date: days(0), due_date: days(-1) }));
  w.refuses(400, () => call(owner, "POST", "services", { entity: "shortlist", name: "x", price: -1 }));
});

test("payments settle the invoice; overpaying, changing a sent invoice and deleting a sent one are refused; void keeps the number", () => {
  const w = world(), { owner, call, refuses } = w;
  const i = sent(w, { lines: [{ description: "Sample", unit_price: 1000 }] });
  assert.equal(i.status, "sent"); assert.equal(i.total, 1050);
  refuses(400, () => call(owner, "PATCH", `invoices/${i.id}`, { lines: [{ description: "x", unit_price: 1 }] }));
  refuses(400, () => call(owner, "DELETE", `invoices/${i.id}`));
  refuses(400, () => call(owner, "POST", "payments", { invoice_id: i.id, amount: 1050.01 }));
  refuses(400, () => call(owner, "POST", "payments", { invoice_id: i.id, amount: 0 }));
  const { payment, record } = call(owner, "POST", `invoices/${i.id}/pay`, { amount: 400.004, method: "card" });
  assert.equal(payment.amount, 400); assert.equal(payment.entity, "shortlist");
  assert.deepEqual([record.paid, record.balance, record.status], [400, 650, "part-paid"]);
  const p2 = call(owner, "POST", "payments", { invoice_id: i.id, amount: 650 }).record;
  assert.equal(get(w, i.id).status, "paid");
  call(owner, "PATCH", `payments/${p2.id}`, { amount: 1, reference: "Sample ref" }); // the amount cannot be changed, only the details
  assert.equal(call(owner, "GET", `payments/${p2.id}`).record.amount, 650);
  refuses(400, () => call(owner, "POST", `invoices/${i.id}/void`, { reason: "Sample" }));
  call(owner, "DELETE", `payments/${p2.id}`);
  assert.deepEqual([get(w, i.id).status, get(w, i.id).balance], ["part-paid", 650]);
  // the kernel's undo removes rows directly: the report heals the totals
  w.sql.run("DELETE FROM payments WHERE invoice_id = ?", i.id);
  call(owner, "GET", "accounts-report");
  assert.deepEqual([get(w, i.id).status, get(w, i.id).paid], ["sent", 0]);
  refuses(400, () => call(owner, "POST", `invoices/${i.id}/void`, {}));
  const v = call(owner, "POST", `invoices/${i.id}/void`, { reason: "Sample mistake" }).record;
  assert.deepEqual([v.status, v.balance, v.void_reason], ["void", 0, "Sample mistake"]);
  refuses(400, () => call(owner, "POST", "payments", { invoice_id: i.id, amount: 10 }));
  refuses(400, () => call(owner, "PATCH", `invoices/${i.id}`, { notes: "x" }));
  const d = inv(w); call(owner, "DELETE", `invoices/${d.id}`); // an unpaid draft can go
  refuses(400, () => call(owner, "POST", `invoices/${inv(w, { lines: [] }).id}/send`, {}));
});

test("quotes become invoices once; billable expenses go on a draft at cost or net plus VAT", () => {
  const w = world(), { owner, call, refuses } = w;
  const q = call(owner, "POST", "quotes", { entity: "shortlist", bill_to: "Sample Founder", lines: [{ description: "Setup", unit_price: 2000 }] }).record;
  assert.match(q.number, /^QUO-SL-\d{4}-0001$/); assert.equal(q.valid_until, days(30));
  const { invoice, record } = call(owner, "POST", `quotes/${q.id}/to-invoice`, {});
  assert.equal(invoice.total, 2100); assert.equal(invoice.quote_id, q.id); assert.equal(invoice.bill_to, "Sample Founder");
  assert.equal(record.status, "accepted"); assert.equal(record.invoice_id, invoice.id);
  refuses(409, () => call(owner, "POST", `quotes/${q.id}/to-invoice`, {}));
  refuses(400, () => call(owner, "PATCH", `quotes/${q.id}`, { lines: [] }));
  const fee = call(owner, "POST", "expenses", { entity: "shortlist", vendor: "Sample Authority", category: "Government fees", amount: 3000, vat: 100, billable: true }).record;
  assert.equal(fee.vat, 0); assert.equal(fee.status, "paid");
  const cab = call(owner, "POST", "expenses", { entity: "shortlist", vendor: "Sample Courier", category: "Travel and transport", amount: 105, vat: 5, billable: true }).record;
  const mine = call(owner, "POST", "expenses", { entity: "shortlist", vendor: "Sample Cafe", amount: 50 }).record;
  refuses(400, () => call(owner, "POST", `invoices/${invoice.id}/add-expenses`, { expense_ids: [mine.id] }));
  const after = call(owner, "POST", `invoices/${invoice.id}/add-expenses`, { expense_ids: [fee.id, cab.id] }).record;
  assert.deepEqual([after.subtotal, after.gov_fees, after.vat, after.total], [2100, 3000, 105, 5205]);
  refuses(400, () => call(owner, "POST", `invoices/${invoice.id}/add-expenses`, { expense_ids: [cab.id] })); // already billed
  refuses(400, () => call(owner, "DELETE", `expenses/${cab.id}`));
  call(owner, "POST", `invoices/${invoice.id}/send`, {});
  call(owner, "POST", `invoices/${invoice.id}/void`, { reason: "Sample" });
  assert.equal(call(owner, "GET", `expenses/${cab.id}`).record.billed_invoice_id, null); // free to bill again
  refuses(400, () => call(owner, "POST", "expenses", { entity: "shortlist", vendor: "x", amount: 10, vat: 11 }));
  refuses(400, () => call(owner, "POST", "expenses", { entity: "shortlist", vendor: "x", amount: 0 }));
});

test("a bill to pay shows under Expiries until it is paid", () => {
  const w = world(), { owner, call, sql } = w;
  const b = call(owner, "POST", "expenses", { entity: "shortlist", kind: "bill", vendor: "Sample Landlord", amount: 5250, vat: 250, due_date: days(10) }).record;
  assert.equal(b.status, "unpaid");
  assert.equal(sql.all("SELECT status FROM dated_items WHERE ref_type = 'expense' AND ref_id = ?", b.id)[0].status, "active");
  const paid = call(owner, "PATCH", `expenses/${b.id}`, { status: "paid" }).record;
  assert.equal(paid.paid_date, days(0));
  assert.equal(sql.all("SELECT status FROM dated_items WHERE ref_type = 'expense' AND ref_id = ?", b.id)[0].status, "closed");
});

test("fences: no Accounts area sees nothing; an ATC-only person cannot reach Shortlist money; readonly cannot write", () => {
  const w = world(), { owner, call, refuses } = w;
  const i = inv(w), sam = w.person("Sam"), ann = acct(w, "Ann", { entities: ["atc"] }), rita = acct(w, "Rita", { role: "readonly" });
  for (const path of ["invoices", "expenses", "quotes", "payments", "services", "recurring-invoices", "accounts-report", `accounts-sheet/invoice/${i.id}`]) refuses(403, () => call(sam, "GET", path));
  refuses(403, () => call(sam, "POST", "invoices", { entity: "shortlist", bill_to: "x", lines: [] }));
  assert.equal(call(sam, "GET", "search", null, { q: "Sample Client" }).results.filter((r) => r.type === "Invoice").length, 0);
  assert.equal(call(ann, "GET", "invoices").invoices.length, 0);
  refuses(404, () => call(ann, "GET", `invoices/${i.id}`));
  refuses(404, () => call(ann, "POST", `invoices/${i.id}/send`, {}));
  refuses(400, () => call(ann, "POST", "payments", { invoice_id: i.id, amount: 1 }));
  refuses(403, () => inv(w, {}, ann));
  const a = inv(w, { entity: "atc" }, ann);
  assert.equal(call(ann, "GET", "accounts-report").by_entity.length, 1);
  refuses(403, () => call(ann, "POST", `invoices/${a.id}/void`, { reason: "x" })); // voiding is for owners and managers
  refuses(403, () => call(ann, "POST", "services", { entity: "atc", name: "x" }));
  assert.equal(call(rita, "GET", "invoices").invoices.length, 2);
  refuses(403, () => inv(w, {}, rita));
});

test("report: VAT return figures, profit, aging buckets and the month bars", () => {
  const w = world(), { owner, call } = w;
  const a = sent(w, { issue_date: days(-50), due_date: days(-45), lines: [{ description: "A", unit_price: 1000 }, { description: "Fee", unit_price: 500, gov_fee: true }, { description: "Zero", unit_price: 200, vat_rate: 0 }] });
  sent(w, { issue_date: days(-2), due_date: days(12), lines: [{ description: "B", unit_price: 2000 }] });
  inv(w, { lines: [{ description: "Draft", unit_price: 9999 }] });
  call(owner, "POST", "payments", { invoice_id: a.id, amount: 500, date: days(-1) });
  call(owner, "POST", "expenses", { entity: "shortlist", vendor: "Sample Office", category: "Rent and office", amount: 1050, vat: 50, date: days(-3) });
  call(owner, "POST", "expenses", { entity: "shortlist", vendor: "Sample Authority", category: "Government fees", amount: 500, date: days(-3) });
  call(owner, "POST", "expenses", { entity: "atc", vendor: "Sample Airline", amount: 300, date: days(-3) });
  const r = call(owner, "GET", "accounts-report", null, { from: days(-60), to: days(0) });
  assert.equal(r.invoices, 2); assert.equal(r.revenue, 3200); assert.equal(r.expenses, 1300); assert.equal(r.profit, 1900); assert.equal(r.collected, 500);
  assert.deepEqual(r.vat, { taxable_sales: 3000, zero_rated_sales: 200, out_of_scope: 500, output_vat: 150, purchases: 1000, input_vat: 50, net: 100 });
  assert.deepEqual(r.gov_fees, { billed: 500, paid: 500 });
  assert.equal(r.aging.total, 3350); assert.equal(r.aging.overdue, 1250);
  assert.equal(r.aging.buckets[0].value, 2100); assert.equal(r.aging.buckets[2].value, 1250);
  assert.equal(r.by_month.length, 12); assert.equal(r.by_entity.length, 2);
  assert.equal(call(owner, "GET", "accounts-report", null, { entity: "atc", from: days(-60) }).revenue, 0);
  w.refuses(400, () => call(owner, "GET", "accounts-report", null, { from: days(0), to: days(-5) }));
  const tiles = call(owner, "GET", "dashboard").sections.find((s) => s.id === "accounts").tiles;
  assert.equal(tiles[0].value, "AED 3,350.00"); assert.equal(tiles[1].tone, "red");
});

test("CSV export for Zoho Books: one row per line, formulas neutralised, history written", () => {
  const w = world(), { owner, raw, sql } = w;
  sent(w, { bill_to: "=HYPERLINK(\"x\")", lines: [{ description: "Work, part one", unit_price: 100 }, { description: "Fee", unit_price: 50, gov_fee: true }] });
  inv(w); // drafts stay out
  const out = raw(owner, "GET", "accounts-export/invoices");
  assert.equal(out.binary.mime, "text/csv");
  const text = new TextDecoder().decode(out.binary.bytes).replace(/^﻿/, ""), rows = text.trim().split("\r\n");
  assert.equal(rows.length, 3); assert.match(rows[0], /^Invoice Date,Invoice Number/);
  assert.ok(rows[1].includes("\"'=HYPERLINK(\"\"x\"\")\"")); assert.ok(rows[1].includes("\"Work, part one\"")); assert.ok(rows[2].includes("Out of Scope"));
  w.call(owner, "POST", "expenses", { entity: "shortlist", vendor: "Sample Shop", amount: 21, vat: 1 });
  assert.equal(new TextDecoder().decode(raw(owner, "GET", "accounts-export/expenses").binary.bytes).trim().split("\r\n").length, 2);
  w.refuses(404, () => raw(owner, "GET", "accounts-export/other"));
  assert.equal(sql.all("SELECT COUNT(*) AS n FROM events WHERE action = 'export'")[0].n, 2);
});

test("collections agent: reminders at 3 and 14 days, a call task from the second, a question at 30 days, drafts left sitting; approving queues the email", () => {
  const w = world(), { owner, call, sql, agents } = w;
  const fresh = sent(w, { bill_to: "Sample One", issue_date: days(-20), due_date: days(-1) });
  const r1 = sent(w, { bill_to: "Sample Two", issue_date: days(-20), due_date: days(-5) });
  const r2 = sent(w, { bill_to: "Sample Three", issue_date: days(-40), due_date: days(-20), bill_email: "three@example.com" });
  const r3 = sent(w, { bill_to: "Sample Four", issue_date: days(-60), due_date: days(-40) });
  const d = inv(w, { bill_to: "Sample Draft" }); sql.run("UPDATE invoices SET created_at = ? WHERE id = ?", days(-5) + "T09:00:00Z", d.id);
  agents("collections");
  const rem = pending(w, "invoice.reminder");
  assert.deepEqual(rem.map((p) => p.payload.invoice_id).sort(), [r1.id, r2.id].sort());
  assert.ok(!rem.some((p) => p.payload.invoice_id === fresh.id));
  assert.deepEqual(Object.fromEntries(rem.map((p) => [p.payload.invoice_id, p.payload.stage])), { [r1.id]: 1, [r2.id]: 2 });
  assert.equal(sql.all("SELECT COUNT(*) AS n FROM tasks WHERE ref_type = 'invoice'")[0].n, 1); // the call task is added at once
  assert.equal(pending(w, "invoice.send")[0].payload.invoice_id, d.id);
  // a month late: the team is asked what to do
  const [q] = call(owner, "GET", "questions").questions;
  assert.match(q.title, new RegExp(`${r3.number} for Sample Four is \\d+ days late`)); assert.deepEqual(q.options.map((o) => o.label), ["Send the final reminder", "Add a task to call them", "They have paid: add a task to record it", "Ask me again in a week"]);
  agents("collections"); assert.equal(pending(w, "invoice.reminder").length, 2); assert.equal(call(owner, "GET", "questions").questions.length, 1); // no repeats
  assert.match(call(owner, "POST", `questions/${q.id}/answer`, { option: 0 }).question.result.summary, /^Done: Final reminder/);
  assert.equal(sql.all("SELECT COUNT(*) AS n FROM outbox WHERE ref_type = 'invoice' AND ref_id = ?", r3.id)[0].n, 1); assert.equal(get(w, r3.id).reminders, 1);
  agents("collections"); assert.equal(call(owner, "GET", "questions").questions.length, 0); // answered: not asked again
  const p = rem.find((x) => x.payload.invoice_id === r2.id);
  call(owner, "POST", `proposals/${p.id}/approve`, {});
  const box = sql.all("SELECT * FROM outbox WHERE ref_type = 'invoice' AND ref_id = ?", r2.id);
  assert.equal(box.length, 1); const msg = JSON.parse(box[0].payload);
  assert.equal(msg.to, "three@example.com"); assert.match(msg.subject, /20 days past due/); assert.ok(msg.body.startsWith("Dear Sample Three"));
  assert.equal(get(w, r2.id).reminders, 1);
  call(owner, "POST", `proposals/${pending(w, "invoice.send")[0].id}/approve`, {});
  assert.equal(get(w, d.id).status, "sent");
  // paid before the reminder was approved: the reminder refuses
  call(owner, "POST", "payments", { invoice_id: r1.id, amount: r1.total });
  w.refuses(400, () => call(owner, "POST", `proposals/${pending(w, "invoice.reminder").find((x) => x.payload.invoice_id === r1.id).id}/approve`, {}));
});

test("recurring and month-close agents", () => {
  const w = world(), { owner, call, sql, agents } = w;
  const r = call(owner, "POST", "recurring-invoices", { entity: "shortlist", name: "Sample retainer", bill_to: "Sample Bakery", lines: [{ description: "Retainer", unit_price: 1500 }], every: "quarter", next_date: days(0) }).record;
  assert.equal(r.total, 1575);
  call(owner, "POST", "recurring-invoices", { entity: "shortlist", name: "Later", bill_to: "x", lines: [], next_date: days(5) });
  agents("recurring");
  const p = pending(w, "invoice.create"); assert.equal(p.length, 1);
  call(owner, "POST", `proposals/${p[0].id}/approve`, {});
  const made = call(owner, "GET", "invoices").invoices[0];
  assert.equal(made.total, 1575); assert.equal(made.recurring_id, r.id);
  const after = call(owner, "GET", `recurring-invoices/${r.id}`).record;
  assert.equal(after.last_invoice_id, made.id); assert.ok(after.next_date > days(80));
  // month close: only in the first days of the month, and only if there was something
  const today = days(0), early = +today.slice(8) <= 5;
  sent(w, { issue_date: days(-35), due_date: days(-30) });
  agents("month-close");
  const closes = sql.all("SELECT * FROM proposals WHERE kind = 'month.close'");
  if (early) { assert.equal(closes.length, 1); assert.equal(closes[0].status, "auto"); } else assert.equal(closes.length, 0);
});

test("intake: a receipt and a bill become expenses, a payment proof finds its invoice; doubts wait for approval", async () => {
  const w = world(), { owner, call, sql } = w;
  let f = await drop(w, "receipt", { vendor: "Sample Taxi", amount: 52.5, vat: 2.5, date: days(-1), category: "Travel and transport", currency: "AED" });
  assert.equal(f.status, "filed");
  const e = call(owner, "GET", "expenses").expenses[0];
  assert.deepEqual([e.vendor, e.amount, e.vat, e.category, e.status, e.file_id], ["Sample Taxi", 52.5, 2.5, "Travel and transport", "paid", f.id]);
  f = await drop(w, "receipt", { vendor: "Sample Taxi", amount: 52.5, vat: 2.5, date: days(-1) }); // the same again
  assert.equal(f.status, "needs-review"); assert.match(pending(w, "expense.create")[0].body, /already recorded/);
  f = await drop(w, "supplier_invoice", { vendor: "Sample Printer", invoice_number: "P-1", amount: 210, vat: 10, date: days(-1), due_date: days(20), category: "Marketing" });
  const bill = call(owner, "GET", "expenses", null, { kind: "bill" }).expenses[0];
  assert.deepEqual([bill.status, bill.due_date, bill.reference], ["unpaid", days(20), "P-1"]);
  f = await drop(w, "receipt", { vendor: "Sample Hotel", amount: 900, currency: "USD", date: days(-1) });
  assert.equal(f.status, "needs-review"); assert.ok(pending(w, "expense.create").some((p) => /USD/.test(p.body)));
  f = await drop(w, "receipt", { vendor: null, amount: 10 });
  assert.equal(f.status, "needs-review");
  // payment proofs
  const a = sent(w, { bill_to: "Sample Bakery LLC", lines: [{ description: "x", unit_price: 1000 }] });
  sent(w, { bill_to: "Other Co", lines: [{ description: "x", unit_price: 1000 }] }); // same amount, different payer
  f = await drop(w, "payment_proof", { payer: "SAMPLE BAKERY", amount: 1050, date: days(0), reference: "transfer" });
  assert.equal(f.status, "filed"); assert.equal(get(w, a.id).status, "paid");
  const b = sent(w, { bill_to: "Sample Cafe", lines: [{ description: "x", unit_price: 400 }] });
  f = await drop(w, "payment_proof", { payer: "Someone", amount: 200, reference: `Payment for ${b.number}` });
  assert.equal(get(w, b.id).status, "part-paid");
  f = await drop(w, "payment_proof", { payer: "Unknown", amount: 77 });
  assert.equal(f.status, "needs-review"); assert.equal(sql.all("SELECT COUNT(*) AS n FROM payments")[0].n, 2);
  f = await drop(w, "payment_proof", { payer: "Someone", amount: 999, invoice_number: b.number }); // more than the balance: ask
  assert.equal(f.status, "needs-review"); assert.equal(pending(w, "payment.record").length, 1);
});

test("a sale that is won raises a draft invoice once", () => {
  const w = world(), { owner, call } = w;
  const pipes = call(owner, "GET", "pipelines").pipelines.filter((p) => p.area === "sales" && p.entity === "shortlist");
  assert.ok(pipes.length);
  const p = pipes[0], d = call(owner, "POST", "deals", { pipeline: p.id, title: "Sample deal", value: 10000 }).deal || call(owner, "GET", "deals", null, { pipeline: p.id }).deals[0];
  const target = p.all_stages.includes("Engagement signed") ? "Engagement signed" : p.won;
  call(owner, "POST", `deals/${d.id}/move`, { stage: target });
  const list = call(owner, "GET", "invoices", null, { deal_id: d.id }).invoices;
  assert.equal(list.length, 1); assert.equal(list[0].total, 10500); assert.equal(list[0].status, "draft");
});

test("the seed loads sample records that add up", () => {
  const w = world(), { owner, call } = w;
  call(owner, "POST", "seed");
  const r = call(owner, "GET", "accounts-report");
  assert.ok(call(owner, "GET", "invoices").invoices.length >= 4); assert.ok(r.aging.total > 0);
  assert.equal(call(owner, "GET", "quotes").quotes[0].status, "sent");
  assert.ok(call(owner, "GET", "accounts-sheet/invoice/1").seller.name);
});

test("questions: a payment that could be one of two invoices is asked about, and the answer records it", async () => {
  const w = world(), { owner, call, sql } = w;
  const inv = (to) => { const r = call(owner, "POST", "invoices", { entity: "shortlist", bill_to: to, lines: [{ description: "Setup", qty: 1, unit_price: 1000, vat_rate: 5 }] }).record; call(owner, "POST", `invoices/${r.id}/send`, {}); return r; };
  const one = inv("Sample Alpha LLC"), two = inv("Sample Beta LLC");
  const { blob } = w.raw(owner, "POST", "upload", null, null, { bytes: new Uint8Array([1, 2, 3]), mime: "image/jpeg", filename: "proof.jpg" }).data;
  call(owner, "POST", "inbox", { blob_id: blob.id, entity: "shortlist" });
  await w.ai((req) => { const data = Object.fromEntries(req.schema.properties.data.required.map((k) => [k, null]));
    data.payment_proof = { payer: "Someone", amount: 1050, date: null, reference: null, invoice_number: null, method: null, currency: "AED" };
    return { doc_type: "payment_proof", confidence: 0.95, title: "proof", summary: "A transfer.", entity: "shortlist", data }; });
  const [q] = call(owner, "GET", "questions").questions;
  assert.match(q.title, /Which invoice is this payment of/); assert.equal(q.options.length, 3); // two invoices and "leave it"
  const pick = q.options.findIndex((o) => o.label.startsWith(two.number));
  call(owner, "POST", `questions/${q.id}/answer`, { option: pick });
  assert.equal(call(owner, "GET", `invoices/${two.id}`).record.status, "paid"); assert.equal(call(owner, "GET", `invoices/${one.id}`).record.status, "sent");
  assert.equal(sql.all("SELECT COUNT(*) AS n FROM payments")[0].n, 1);
});

test("email kill switch (EMAIL_HALT): no email drafts, queued email kept as halted and released when the switch is off", async () => {
  const { setEmailHalt, EMAIL } = await import("../src/core.js");
  const { runOutbox } = await import("../src/jobs.js");
  const w = world(), { owner, call, sql, agents } = w;
  try {
    const queue = (i) => w.sys().outbox.add("accounts.message", { entity: "shortlist", title: `Send ${i.number}`, payload: { to: "x@example.com" }, ref_type: "invoice", ref_id: i.id, area: "accounts" });
    const before = sent(w, { bill_to: "Sample Queued" }); queue(before); // queued while email was on
    setEmailHalt({ EMAIL_HALT: "1" }); assert.equal(EMAIL.halt, true);
    sent(w, { bill_to: "Sample Late", issue_date: days(-20), due_date: days(-5) });
    sent(w, { bill_to: "Sample Month", issue_date: days(-60), due_date: days(-40) });
    const d = inv(w, { bill_to: "Sample Draft" }); sql.run("UPDATE invoices SET created_at = ? WHERE id = ?", days(-5) + "T09:00:00Z", d.id);
    agents("collections");
    assert.equal(pending(w, "invoice.reminder").length, 0); assert.equal(pending(w, "invoice.send").length, 0); // nothing drafted
    assert.equal(call(owner, "GET", "questions").questions.length, 0);                                           // no "send the final reminder?" question
    const manual = sent(w, { bill_to: "Sample Manual" }); queue(manual); // an invoice email queued while halted: kept, not lost
    const st = (id) => sql.all("SELECT status FROM outbox WHERE ref_type = 'invoice' AND ref_id = ?", id)[0].status;
    assert.equal(st(manual.id), "halted");
    await runOutbox({ tx: (fn) => fn(sql), env: { EMAIL_HALT: "1" } });
    assert.equal(st(before.id), "halted"); // the earlier queued email is held too
    await runOutbox({ tx: (fn) => fn(sql), env: {} }); // switch off: back in the queue
    assert.equal(st(before.id), "queued"); assert.equal(st(manual.id), "queued"); assert.equal(EMAIL.halt, false);
  } finally { setEmailHalt({}); }
});
