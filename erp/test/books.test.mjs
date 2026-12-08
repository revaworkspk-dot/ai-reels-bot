// Client books: chart from the IFRS template, double entry, VAT per line, posting and reversal, locked periods, the fence,
// AI filing of a client's document (and the new-head proposal that waits), reports and CSV. Sample data only.
import { test } from "node:test";
import assert from "node:assert/strict";
import { world } from "./helper.mjs";

function setup() {
  const w = world(), { call, owner } = w;
  const client = call(owner, "POST", "clients", { entity: "shortlist", name: "Sample Falcon Trading LLC" }).record;
  const book = call(owner, "POST", "book-clients", { client_id: client.id, framework: "ifrs-sme", trn: "100 000 000 000 003" }).record;
  const acc = (code) => w.sql.all("SELECT id FROM book_accounts WHERE book_id = ? AND code = ?", book.id, code)[0].id;
  const entry = (lines, extra = {}) => call(owner, "POST", "book-journals", { book_id: book.id, date: "2026-03-10", memo: "Sample", lines, ...extra }).record;
  const postIt = (j) => call(owner, "POST", `book-journals/${j.id}/post`, {}).record;
  return { ...w, client, book, acc, entry, postIt };
}

test("a new book gets the IFRS chart with UAE heads and is linked to the clients register", () => {
  const { call, owner, book, sql, refuses, client } = setup();
  assert.equal(book.name, "Sample Falcon Trading LLC");
  assert.equal(book.trn, "100000000000003");
  const codes = sql.all("SELECT code, name, is_group FROM book_accounts WHERE book_id = ?", book.id);
  for (const c of ["1", "2", "3", "4", "5", "6", "1270", "2130", "2140", "2210", "6140"]) assert.ok(codes.some((a) => a.code === c), c);
  assert.ok(codes.find((a) => a.code === "6").is_group && !codes.find((a) => a.code === "6140").is_group);
  refuses(409, () => call(owner, "POST", "book-clients", { client_id: client.id }));
  refuses(400, () => call(owner, "POST", "book-clients", { client_id: 9999 }));
  refuses(400, () => call(owner, "PATCH", `book-clients/${book.id}`, { framework: "full" }));
  assert.equal(call(owner, "PATCH", `book-clients/${book.id}`, { framework: "ifrs" }).record.framework, "ifrs");
});

test("double entry: VAT lines are added, debits must equal credits, drafts change, posted entries never do", () => {
  const { call, owner, entry, postIt, acc, refuses, sql } = setup();
  const j = entry([{ account_code: "6210", debit: 10000, vat_code: "SR" }, { account_code: "1220", credit: 10000 }]);
  assert.equal(j.lines.length, 3); // rent, bank, input VAT 500
  const vat = j.lines.find((l) => l.vat_for === 0);
  assert.equal(vat.code, "1270"); assert.equal(vat.debit, 500);
  assert.equal(j.difference, 500);
  refuses(400, () => postIt(j)); // 10,500 debit vs 10,000 credit
  const fixed = call(owner, "PATCH", `book-journals/${j.id}`, { lines: [{ account_id: acc("6210"), debit: 10000, vat_code: "SR" }, { account_id: acc("1220"), credit: 10500 }] }).record;
  assert.equal(fixed.difference, 0);
  const posted = postIt(fixed);
  assert.equal(posted.status, "posted"); assert.equal(posted.number, "JV-00001");
  assert.equal(sql.all("SELECT COUNT(*) AS n FROM book_lines WHERE journal_id = ?", j.id)[0].n, 3);
  refuses(400, () => call(owner, "PATCH", `book-journals/${j.id}`, { memo: "changed" }));
  refuses(400, () => call(owner, "DELETE", `book-journals/${j.id}`));
  refuses(409, () => postIt(posted));
  // a line in both columns, a group head, an unknown head
  refuses(400, () => entry([{ account_code: "6210", debit: 5, credit: 5 }, { account_code: "1220", credit: 0 }]));
  refuses(400, () => entry([{ account_code: "62", debit: 5 }, { account_code: "1220", credit: 5 }]));
  refuses(400, () => entry([{ account_code: "9999", debit: 5 }, { account_code: "1220", credit: 5 }]));
  // a draft can be deleted
  const d = entry([{ account_code: "6140", debit: 300, vat_code: "OS" }, { account_code: "1210", credit: 300 }]);
  call(owner, "DELETE", `book-journals/${d.id}`);
});

test("sales put VAT on the credit side; reverse charge adds both sides; zero / exempt add none", () => {
  const { entry } = setup();
  const sale = entry([{ account_code: "1230", debit: 21000 }, { account_code: "4110", credit: 20000, vat_code: "SR" }]);
  const out = sale.lines.find((l) => l.vat_for != null); assert.equal(out.code, "2130"); assert.equal(out.credit, 1000); assert.equal(sale.difference, 0);
  const rc = entry([{ account_code: "6320", debit: 4000, vat_code: "RC" }, { account_code: "1220", credit: 4000 }]);
  assert.deepEqual(rc.lines.filter((l) => l.vat_for != null).map((l) => [l.code, l.debit, l.credit]), [["1270", 200, 0], ["2130", 0, 200]]);
  assert.equal(rc.difference, 0);
  const zr = entry([{ account_code: "1230", debit: 900 }, { account_code: "4130", credit: 900 }]);
  assert.equal(zr.lines.length, 2); assert.equal(zr.lines[1].vat_code, "ZR");
});

test("reversal corrects a posted entry; locked periods refuse posting; only an owner re-opens one", () => {
  const { call, owner, entry, postIt, book, refuses, person, sql } = setup();
  const j = postIt(entry([{ account_code: "6340", debit: 1000, vat_code: "SR" }, { account_code: "1220", credit: 1050 }]));
  refuses(400, () => call(owner, "POST", `book-journals/${j.id}/reverse`, {}));
  const r = call(owner, "POST", `book-journals/${j.id}/reverse`, { reason: "Wrong head" });
  assert.equal(r.record.status, "reversed"); assert.equal(r.reversal.status, "posted"); assert.equal(r.reversal.reverses_id, j.id);
  const net = sql.all("SELECT ROUND(SUM(debit - credit), 2) AS n, COUNT(*) AS c FROM book_lines WHERE book_id = ?", book.id)[0];
  assert.equal(net.n, 0); assert.equal(net.c, 6);
  assert.equal(call(owner, "GET", `books/${book.id}/tb`, undefined, { to: "2026-12-31" }).rows.length, 0); // everything nets to nil
  refuses(400, () => call(owner, "POST", `book-journals/${j.id}/reverse`, { reason: "again" }));

  call(owner, "POST", `book-clients/${book.id}/lock`, { until: "2026-03-31" });
  refuses(400, () => entry([{ account_code: "6340", debit: 10 }, { account_code: "1220", credit: 10 }]));
  const april = entry([{ account_code: "6340", debit: 10 }, { account_code: "1220", credit: 10 }], { date: "2026-04-02" });
  refuses(400, () => call(owner, "PATCH", `book-journals/${april.id}`, { date: "2026-03-30" }));
  const mgr = person("Mina", { role: "manager", areas: ["books"] });
  refuses(403, () => call(mgr, "POST", `book-clients/${book.id}/lock`, { until: "2026-02-28", reason: "fix" }));
  refuses(400, () => call(owner, "POST", `book-clients/${book.id}/lock`, { until: "2026-02-28" }));
  call(owner, "POST", `book-clients/${book.id}/lock`, { until: "2026-02-28", reason: "Late invoice found" });
  assert.ok(sql.all("SELECT 1 FROM events WHERE action = 'unlock' AND resource = 'book-clients'").length);
});

test("its own area: Accounts staff do not see client books; a books person does", () => {
  const { call, book, refuses, person } = setup();
  const acct = person("Ali", { areas: ["accounts"] }), keeper = person("Bea", { areas: ["books"] });
  refuses(403, () => call(acct, "GET", "book-clients"));
  refuses(403, () => call(acct, "GET", `books/${book.id}/tb`));
  assert.equal(call(keeper, "GET", "book-clients")["book-clients"].length, 1);
  refuses(403, () => call(keeper, "POST", "book-clients", { client_id: 1 })); // staff cannot open books (owner / manager)
});

test("reports: trial balance balances, P&L, balance sheet adds up, ledger runs, CSV for auditors", () => {
  const { call, owner, entry, postIt, book, acc } = setup();
  postIt(entry([{ account_code: "1220", debit: 50000 }, { account_code: "3110", credit: 50000 }], { date: "2026-01-02" }));
  postIt(entry([{ account_code: "6210", debit: 10000, vat_code: "SR" }, { account_code: "1220", credit: 10500 }], { date: "2026-01-05" }));
  postIt(entry([{ account_code: "1230", debit: 21000 }, { account_code: "4110", credit: 20000, vat_code: "SR" }], { date: "2026-01-09" }));
  postIt(entry([{ account_code: "5120", debit: 3000, vat_code: "SR" }, { account_code: "2110", credit: 3150 }], { date: "2025-12-20" }));
  const tb = call(owner, "GET", `books/${book.id}/tb`, undefined, { to: "2026-12-31" });
  assert.ok(tb.balanced); assert.equal(tb.debit, 39500 + 10000 + 650 + 21000 + 3000);
  const pl = call(owner, "GET", `books/${book.id}/pl`, undefined, { from: "2026-01-01", to: "2026-12-31" });
  assert.deepEqual([pl.income, pl.cost_of_sales, pl.gross_profit, pl.expenses, pl.profit], [20000, 0, 20000, 10000, 10000]);
  const bs = call(owner, "GET", `books/${book.id}/bs`, undefined, { to: "2026-06-30" });
  assert.ok(bs.balanced, JSON.stringify(bs));
  assert.equal(bs.year_profit, 10000); assert.equal(bs.earlier_profit, -3000); // December 2025 cost, before this financial year
  assert.equal(bs.assets, 39500 + 21000 + 650); assert.equal(bs.liabilities, 3150 + 1000);
  const gl = call(owner, "GET", `books/${book.id}/gl`, undefined, { account_id: acc("1220"), from: "2026-01-03" });
  assert.equal(gl.opening, 50000); assert.equal(gl.closing, 39500); assert.equal(gl.rows.length, 1);
  const { csv, filename } = call(owner, "GET", `books/${book.id}/csv`, undefined, { kind: "journal" });
  assert.match(filename, /^journal-/); assert.equal(csv.trim().split("\n").length, 1 + 11);
  assert.match(csv.split("\n")[0], /VAT code/);
  assert.match(call(owner, "GET", `books/${book.id}/csv`, undefined, { kind: "tb" }).csv, /Total/);
});

test("the AI files a client's purchase invoice: finds the book by TRN, picks heads, posts with VAT", async () => {
  const { call, owner, book, sql, ai } = setup();
  const up = call(owner, "POST", "upload", undefined, {}, { bytes: new Uint8Array([1, 2, 3]), mime: "application/pdf", filename: "bill.pdf" }).blob;
  call(owner, "POST", "inbox", { blob_id: up.id, entity: "shortlist" });
  let classified = null;
  await ai((req) => {
    if (req.schema.properties.doc_type) return { doc_type: "client_document", confidence: 0.95, title: "Sample bill", summary: "A bill", entity: "shortlist",
      data: { client_document: { issuer_name: "Sample Office Supplies LLC", issuer_trn: "100222333444003", customer_name: "Sample Falcon Trading LLC", customer_trn: "100000000000003", invoice_number: "INV-77",
        date: "2026-05-04", due_date: null, currency: "AED", total: 1050, vat_total: 50, paid: false, payment_method: null, lines: [{ description: "Paper and toner", net: 1000, vat_rate: 5 }] } } };
    classified = req;
    return { items: [{ account_code: "6350", description: "Paper and toner", net: 1000, vat_code: "SR" }], settled: "unpaid", confidence: 0.95, doubts: [], question: null, new_account: null };
  });
  assert.match(classified.system, /6350 Office supplies and software/);
  const j = sql.all("SELECT * FROM book_journals WHERE book_id = ?", book.id)[0];
  assert.equal(j.status, "posted"); assert.equal(j.source, "ai"); assert.equal(j.reference, "INV-77");
  const lines = sql.all("SELECT a.code, l.debit, l.credit FROM book_lines l JOIN book_accounts a ON a.id = l.account_id WHERE journal_id = ? ORDER BY position", j.id);
  assert.deepEqual(lines.map((l) => [l.code, l.debit, l.credit]), [["6350", 1000, 0], ["1270", 50, 0], ["2110", 0, 1050]]);
});

test("when no head fits the AI proposes a new sub-head; the entry waits for an owner and posts once approved", async () => {
  const { call, owner, book, sql, ai } = setup();
  call(owner, "PUT", "settings", { entity: "*", key: "auto.books.post", value: "auto" }); // even when the owners let postings run by themselves
  const up = call(owner, "POST", "upload", undefined, {}, { bytes: new Uint8Array([4, 5]), mime: "application/pdf", filename: "x.pdf" }).blob;
  call(owner, "POST", "inbox", { blob_id: up.id, note: "for Falcon's books" });
  await ai((req) => req.schema.properties.doc_type
    ? { doc_type: "client_document", confidence: 0.9, title: "t", summary: "s", entity: "shortlist", data: { client_document: { issuer_name: "Sample Drone Club", issuer_trn: null, customer_name: null, customer_trn: null,
      invoice_number: "77", date: "2026-05-05", due_date: null, currency: "AED", total: 525, vat_total: 25, paid: true, payment_method: "card", lines: null } } }
    : { items: [{ account_code: "NEW", description: "Drone pilot licence course", net: 500, vat_code: "SR" }], settled: "bank", confidence: 0.9, doubts: [], question: null, new_account: { group_code: "63", name: "Training and courses", vat_default: "SR" } });
  assert.equal(sql.all("SELECT COUNT(*) AS n FROM book_journals")[0].n, 0);
  assert.ok(!sql.all("SELECT 1 FROM book_accounts WHERE name = 'Training and courses'").length);
  const p = sql.all("SELECT * FROM proposals WHERE kind = 'books.post'")[0];
  assert.equal(p.status, "pending"); assert.match(p.body, /New heads always wait/);
  call(owner, "POST", `proposals/${p.id}/approve`, {});
  const acc = sql.all("SELECT * FROM book_accounts WHERE book_id = ? AND name = 'Training and courses'", book.id)[0];
  assert.equal(acc.code, "6391"); assert.equal(acc.type, "expense");
  assert.equal(sql.all("SELECT status FROM book_journals")[0].status, "posted");
});

test("a document for an unknown client asks which books; the answer files it", async () => {
  const { call, owner, sql, ai, book } = setup();
  const up = call(owner, "POST", "upload", undefined, {}, { bytes: new Uint8Array([9]), mime: "application/pdf", filename: "y.pdf" }).blob;
  call(owner, "POST", "inbox", { blob_id: up.id });
  const answer = (req) => req.schema.properties.doc_type
    ? { doc_type: "client_document", confidence: 0.9, title: "t", summary: "s", entity: "shortlist", data: { client_document: { issuer_name: "Sample Hotel", issuer_trn: null, customer_name: "Someone", customer_trn: null,
      invoice_number: "H1", date: "2026-06-01", due_date: null, currency: "AED", total: 105, vat_total: 5, paid: true, payment_method: "card", lines: null } } }
    : { items: [{ account_code: "6370", description: "Client dinner", net: 100, vat_code: "SR" }], settled: "bank", confidence: 0.6, doubts: ["may be personal"], question: "Was this a business meal?", new_account: null };
  await ai(answer);
  const q = sql.all("SELECT * FROM questions WHERE status = 'open'")[0];
  assert.match(q.title, /Which client's books/);
  const opt = JSON.parse(q.options).findIndex((o) => o.hint?.book_id === book.id);
  call(owner, "POST", `questions/${q.id}/answer`, { option: opt });
  await ai(answer);
  const p = sql.all("SELECT * FROM proposals WHERE kind = 'books.post'")[0];
  assert.equal(p.status, "pending"); // unsure (doubt + question): waits in Approvals
  assert.match(p.body, /business meal/);
});

test("seed and the agent run", () => {
  const { call, owner, agents, sql } = world();
  call(owner, "POST", "seed", {});
  const b = sql.all("SELECT * FROM book_clients")[0];
  assert.ok(call(owner, "GET", `books/${b.id}/tb`).balanced);
  agents("books-keeper");
  assert.ok(sql.all("SELECT 1 FROM book_journals").length);
});

test("the chat opens books from a loosely typed name with defaults, and register search ignores spaces", () => {
  const w = world(), { call, owner, sys, refuses } = w;
  call(owner, "POST", "clients", { entity: "shortlist", name: "River Stone FZ-LLC" });
  call(owner, "POST", "clients", { entity: "shortlist", name: "Sample Blue Fin LLC" });
  assert.equal(call(owner, "GET", "clients", undefined, { q: "Riverstone" }).clients.length, 1);
  assert.equal(call(owner, "GET", "clients", undefined, { q: "river stone" }).clients.length, 1);
  const run = (p) => w.REGISTRY.EXEC["books.open"].run(sys(), { entity: "shortlist", ...p });
  const r = run({ client: "riverstone" });
  const b = w.sql.all("SELECT * FROM book_clients WHERE id = ?", r.id)[0];
  assert.equal(b.name, "River Stone FZ-LLC"); assert.equal(b.framework, "ifrs-sme"); assert.equal(b.vat_registered, 1); assert.equal(b.fy_start_month, 1);
  assert.equal(run({ client: "River Stone" }).already, true);
  assert.throws(() => run({ client: "Nowhere Trading" }), /No client/);
  call(owner, "POST", "clients", { entity: "shortlist", name: "River Stone Holdings LLC" });
  assert.throws(() => run({ client: "river" }), /More than one/);
});

test("the built-in Desk AI made before Client books existed can still post and open books", () => {
  const w = world(), { call, owner, sql } = w;
  const c = call(owner, "POST", "clients", { entity: "shortlist", name: "River Stone FZ-LLC" }).record;
  w.sys(); { sql.run("UPDATE users SET areas = 'sales,clients,marketing,accounts,hr,vault' WHERE agent_key IS NOT NULL"); } // as on the live Desk
  const r = w.REGISTRY.EXEC["books.open"].run(w.sys(), { entity: "shortlist", client: "riverstone" });
  assert.equal(sql.all("SELECT client_id FROM book_clients WHERE id = ?", r.id)[0].client_id, c.id);
  const p = w.REGISTRY.EXEC["books.post"].run(w.sys(), { entity: "shortlist", book_id: r.id, date: "2026-12-01", memo: "Sample", lines: [{ account_code: "6340", debit: 100, vat_code: "SR" }, { account_code: "1220", credit: 105 }] });
  assert.match(p.number, /^JV-/);
});
