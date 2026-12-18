// Credit notes (decision 247): against one issued invoice, full or part, applied to the open balance, the rest owed back until refunded;
// they lower revenue, VAT and government fees in the period issued, export for Zoho Books, and block voiding the invoice. Sample data only.
import { test } from "node:test";
import assert from "node:assert/strict";
import { world } from "./helper.mjs";

const LINES = [{ description: "Sample setup", qty: 1, unit_price: 1000 }, { description: "Sample licence fee", qty: 1, unit_price: 500, gov_fee: true }];
function setup() {
  const w = world(), { call, owner } = w;
  const sent = (lines = LINES) => call(owner, "POST", `invoices/${call(owner, "POST", "invoices", { entity: "shortlist", bill_to: "Sample Client LLC", bill_trn: "Sample TRN", lines }).record.id}/send`, {}).record;
  const cn = (inv, body = {}) => call(owner, "POST", "credit-notes", { invoice_id: inv.id, reason: "Sample: work not done", ...body }).record;
  const issue = (c) => call(owner, "POST", `credit-notes/${c.id}/issue`, {});
  const inv = (id) => call(owner, "GET", `invoices/${id}`).record;
  return { ...w, sent, cn, issue, inv };
}

test("a full credit note copies the invoice, is numbered CN, and once issued clears the balance", () => {
  const { sent, cn, issue, inv, refuses, call, owner } = setup();
  const i = sent(); assert.equal(i.total, 1550); // 1,000 + 5% VAT + 500 government fee
  const c = cn(i);
  assert.match(c.number, /^CN-SL-\d{4}-0001$/); assert.equal(c.status, "draft"); assert.equal(c.total, 1550); assert.equal(c.bill_to, "Sample Client LLC");
  assert.equal(inv(i.id).balance, 1550, "a draft changes nothing");
  const r = issue(c);
  assert.equal(r.record.status, "issued"); assert.equal(r.record.applied, 1550); assert.equal(r.record.to_refund, 0);
  assert.deepEqual([r.invoice.credited, r.invoice.balance, r.invoice.status], [1550, 0, "credited"]);
  refuses(400, () => call(owner, "PATCH", `credit-notes/${c.id}`, { reason: "changed" })); // issued never changes
  refuses(400, () => call(owner, "DELETE", `credit-notes/${c.id}`));
  refuses(400, () => cn(i)); // nothing left to credit
  refuses(400, () => call(owner, "POST", `invoices/${i.id}/void`, { reason: "x" })); // its credit notes first
  refuses(400, () => call(owner, "POST", `invoices/${i.id}/pay`, { amount: 10 })); // nothing left to pay
});

test("part credit: lowers the balance, payments are capped by it, a draft invoice cannot be credited, a reason is needed", () => {
  const { sent, cn, issue, inv, refuses, call, owner } = setup();
  const i = sent();
  refuses(400, () => cn(i, { reason: "" }));
  refuses(400, () => cn(i, { lines: [{ description: "Too much", unit_price: 5000 }] }));
  const draft = call(owner, "POST", "invoices", { entity: "shortlist", bill_to: "Sample Draft LLC", lines: LINES }).record;
  refuses(400, () => cn(draft));
  const c = cn(i, { lines: [{ description: "Sample setup, half", unit_price: 500 }] });
  assert.deepEqual([c.subtotal, c.vat, c.total], [500, 25, 525]);
  const changed = call(owner, "PATCH", `credit-notes/${c.id}`, { lines: [{ description: "Sample setup, part", unit_price: 400 }] }).record;
  assert.equal(changed.total, 420);
  issue(changed);
  const after = inv(i.id); assert.deepEqual([after.credited, after.balance, after.status], [420, 1130, "sent"]);
  refuses(400, () => call(owner, "POST", `invoices/${i.id}/pay`, { amount: 1131 }));
  assert.equal(call(owner, "POST", `invoices/${i.id}/pay`, { amount: 1130 }).record.status, "paid");
});

test("crediting a paid invoice: owed back to the client until the refund is recorded; void reverses an unrefunded note", () => {
  const { sent, cn, issue, inv, refuses, call, owner, person } = setup();
  const i = sent(); call(owner, "POST", `invoices/${i.id}/pay`, { amount: 1550 });
  const c = issue(cn(i, { lines: [{ description: "Sample refund of setup", unit_price: 200 }] })).record;
  assert.deepEqual([c.applied, c.to_refund], [0, 210]);
  assert.equal(inv(i.id).status, "paid");
  const staff = person("Sam", { areas: ["accounts"] });
  refuses(403, () => call(staff, "POST", `credit-notes/${c.id}/refund`, { amount: 210 }));
  refuses(400, () => call(owner, "POST", `credit-notes/${c.id}/refund`, { amount: 300 }));
  const r = call(owner, "POST", `credit-notes/${c.id}/refund`, { amount: 210, method: "bank-transfer", reference: "Sample refund" }).record;
  assert.deepEqual([r.refunded, r.to_refund], [210, 0]);
  refuses(400, () => call(owner, "POST", `credit-notes/${c.id}/void`, { reason: "x" })); // money already went back
  // an unrefunded note on an open invoice can be voided: the balance comes back
  const j = sent(), d = issue(cn(j, { lines: [{ description: "Sample", unit_price: 100 }] })).record;
  assert.equal(inv(j.id).balance, 1445);
  refuses(400, () => call(owner, "POST", `credit-notes/${d.id}/void`, {}));
  call(owner, "POST", `credit-notes/${d.id}/void`, { reason: "Sample: raised by mistake" });
  assert.deepEqual([inv(j.id).credited, inv(j.id).balance], [0, 1550]);
  assert.ok(cn(j).total === 1550, "a voided note frees the room again");
});

test("reports: credit notes lower revenue, VAT and government fees; refunds lower money received; Zoho CSV and the printable sheet", () => {
  const { sent, cn, issue, call, owner, raw } = setup();
  const i = sent(); call(owner, "POST", `invoices/${i.id}/pay`, { amount: 1550 });
  const c = issue(cn(i)).record; // full credit of a paid invoice: all owed back
  call(owner, "POST", `credit-notes/${c.id}/refund`, { amount: 1550 });
  const r = call(owner, "GET", "accounts-report");
  assert.equal(r.revenue, 0); assert.equal(r.vat.output_vat, 0); assert.equal(r.vat.taxable_sales, 0); assert.equal(r.vat.out_of_scope, 0); assert.equal(r.gov_fees.billed, 0);
  assert.equal(r.collected, 0); assert.deepEqual(r.credit_notes, { count: 1, total: 1550, vat: 50, refunded: 1550 });
  assert.ok(!r.by_service.length, "the credited service nets to nothing");
  const out = raw(owner, "GET", "accounts-export/credit-notes", null, {});
  const text = new TextDecoder().decode(out.binary.bytes);
  assert.match(text, /Credit Note Date,Credit Note Number,Credit Note Status/); assert.match(text, new RegExp(`${c.number},Closed,Sample Client LLC,Sample TRN,${i.number}`));
  const sheet = call(owner, "GET", `accounts-sheet/credit/${c.id}`);
  assert.equal(sheet.doc.number, c.number); assert.equal(sheet.invoice.number, i.number);
  const isheet = call(owner, "GET", `accounts-sheet/invoice/${i.id}`);
  assert.equal(isheet.credit_notes.length, 1); assert.equal(isheet.credit_room, 0);
  assert.ok(call(owner, "GET", "search", null, { q: c.number }).results.some((x) => x.type === "Credit note"));
});

test("fences: another entity's invoice cannot be credited; people without Accounts are refused", () => {
  const { sent, call, person, refuses } = setup();
  const i = sent();
  const atc = person("Ali", { areas: ["accounts"], entities: ["atc"] });
  refuses(400, () => call(atc, "POST", "credit-notes", { invoice_id: i.id, reason: "x" }));
  const sales = person("Ann", { areas: ["sales"] });
  refuses(403, () => call(sales, "GET", "credit-notes"));
});
