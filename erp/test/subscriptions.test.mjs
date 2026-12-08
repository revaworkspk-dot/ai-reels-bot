// Client subscriptions: login details, who pays with which card, renewals, charges that the client owes Shortlist (Accounts + the
// client's books), our own company not recharged, the renewal agent. Sample data only.
import { test } from "node:test";
import assert from "node:assert/strict";
import { world, days } from "./helper.mjs";

function setup() {
  const w = world(), { call, owner } = w;
  call(owner, "PUT", "settings", { entity: "shortlist", key: "company.legal_name", value: "Sample Consultancy FZE" });
  const c = call(owner, "POST", "clients", { entity: "shortlist", name: "Sample Falcon LLC" }).record;
  const self = call(owner, "POST", "clients", { entity: "shortlist", name: "Sample Consultancy FZE" }).record;
  const book = call(owner, "POST", "book-clients", { client_id: c.id }).record;
  return { ...w, c, self, book };
}

test("a subscription keeps the login, who pays and the card name; never a card number; renewal shows under Expiries", () => {
  const { call, owner, c, refuses, sql } = setup();
  const s = call(owner, "POST", "subscriptions", { client_id: c.id, name: "Sample Workspace", kind: "email", provider: "Sample Mail Co", login_email: "Admin@SampleFalcon.test", login_type: "email",
    amount: 105, cycle: "monthly", start_date: days(-40), paid_by: "shortlist-card", card_label: "Shortlist Amex ending 1234" }).record;
  assert.equal(s.login_email, "admin@samplefalcon.test"); assert.equal(s.client_name, "Sample Falcon LLC"); assert.ok(s.by_shortlist);
  assert.ok(s.renews_on >= days(0) && s.renews_on <= days(31));
  assert.equal(sql.all("SELECT COUNT(*) AS n FROM dated_items WHERE ref_type = 'subscription' AND ref_id = ? AND status = 'active'", s.id)[0].n, 1);
  refuses(400, () => call(owner, "POST", "subscriptions", { client_id: c.id, name: "x", card_label: "4111 1111 1111 1111" }));
  refuses(400, () => call(owner, "POST", "subscriptions", { client_id: c.id, name: "x", paid_by: "someone" }));
  refuses(403, () => call(w2(), "GET", "subscriptions"));
  function w2() { return setup().person("Ali", { areas: ["sales"] }); }
});

test("Shortlist pays: the client owes it back (billable expense, entry against 2175 in their books, Owed to Shortlist)", () => {
  const { call, owner, c, book, sql } = setup();
  const s = call(owner, "POST", "subscriptions", { client_id: c.id, name: "Sample Workspace", provider: "Sample Mail Co", amount: 105, cycle: "monthly", renews_on: days(0), paid_by: "shortlist-card" }).record;
  const r = call(owner, "POST", `subscriptions/${s.id}/charge`, {});
  assert.equal(r.owed_by_client, 105); assert.equal(r.notes.length, 0);
  const e = sql.all("SELECT * FROM expenses WHERE id = ?", r.charge.expense_id)[0];
  assert.equal(e.billable, 1); assert.equal(e.client_id, c.id); assert.equal(e.vat, 5); assert.equal(e.category, "Software and subscriptions");
  const lines = sql.all("SELECT a.code, l.debit, l.credit FROM book_lines l JOIN book_accounts a ON a.id = l.account_id WHERE l.journal_id = ? ORDER BY position", r.charge.journal_id);
  assert.deepEqual(lines.map((l) => [l.code, l.debit, l.credit]), [["6350", 100, 0], ["1270", 5, 0], ["2175", 0, 105]]);
  assert.equal(r.record.renews_on > days(0), true); // moved on a month
  const owed = call(owner, "GET", "owed-to-us").clients;
  assert.equal(owed.length, 1); assert.equal(owed[0].client, "Sample Falcon LLC"); assert.equal(owed[0].to_invoice, 105);
  assert.throws(() => call(owner, "POST", `subscriptions/${s.id}/charge`, { date: r.charge.date }), /already recorded/);
  assert.ok(book);
});

test("the client pays with its own card: nothing is owed; our own company's subscriptions are never recharged", () => {
  const { call, owner, c, self, sql } = setup();
  const own = call(owner, "POST", "subscriptions", { client_id: c.id, name: "Sample Domain", amount: 50, vat_rate: 0, cycle: "yearly", paid_by: "client-card" }).record;
  const r = call(owner, "POST", `subscriptions/${own.id}/charge`, {});
  assert.equal(r.owed_by_client, 0); assert.equal(r.charge.expense_id, null);
  const lines = sql.all("SELECT a.code, l.credit FROM book_lines l JOIN book_accounts a ON a.id = l.account_id WHERE l.journal_id = ? AND l.credit > 0", r.charge.journal_id);
  assert.deepEqual(lines.map((l) => l.code), ["1220"]);
  const ours = call(owner, "POST", "subscriptions", { client_id: self.id, name: "Sample CRM", amount: 210, paid_by: "shortlist-card" }).record;
  const o = call(owner, "POST", `subscriptions/${ours.id}/charge`, {});
  assert.equal(o.owed_by_client, 0); assert.equal(sql.all("SELECT billable FROM expenses WHERE id = ?", o.charge.expense_id)[0].billable, 0);
  assert.equal(call(owner, "GET", "owed-to-us").clients.length, 0);
});

test("chat steps and the renewal agent's one-tap question", () => {
  const w = setup(), { REGISTRY, sys, c, sql, agents } = w;
  const r = REGISTRY.EXEC["subscription.create"].run(sys(), { entity: "shortlist", client_id: c.id, name: "Sample Office Suite", amount: 63, cycle: "monthly", renews_on: days(-1), paid_by: "shortlist-card", login_email: "it@samplefalcon.test", login_type: "business_app" });
  agents("subscriptions");
  const q = sql.all("SELECT * FROM questions WHERE status = 'open'")[0];
  assert.match(q.title, /Sample Office Suite for Sample Falcon LLC renewed/);
  const opt = JSON.parse(q.options)[0];
  assert.equal(opt.hint.do.kind, "subscription.charge");
  const ch = REGISTRY.EXEC["subscription.charge"].run(sys(), { entity: "shortlist", ...opt.hint.do.payload });
  assert.equal(ch.owed, 63); assert.equal(ch.id, r.id);
});
