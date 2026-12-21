// Client books: Shortlist keeps its clients' books here, in the Desk's own double-entry ledger (owners' decisions 124-126, 8 Dec 2026).
// Its own area ("books"), so access is given apart from the firm's Accounts.
//   book_clients  one book per client from the clients register: framework (Full IFRS / IFRS for SMEs), VAT, financial year, locked period
//   book_accounts the chart: one IFRS-based template (1 Assets ... 6 Operating expenses, UAE heads) copied into each book; groups hold heads
//   book_journals entries. A draft keeps its lines as JSON and may change; posting numbers it, checks debits = credits and the open period,
//                 and writes the ledger rows. A posted entry never changes: it is corrected by a reversal (a new entry, opposite lines).
//   book_lines    the ledger: posted lines only, never updated or deleted. VAT treatment on every line (SR 5%, ZR, EX, OS, RC);
//                 standard-rated lines get their VAT line added automatically (input VAT 1270 / output VAT 2130).
// The AI files uploaded client invoices and receipts: the inbox reads the document (intake "client_document"), the book is found
// (the client's upload page, the person's note or the names / TRN on it, else the Desk asks), then a second AI step picks the heads
// from that book's chart (job "books.classify") and proposes the entry (kit.act "books.post"). When nothing fits it proposes a new
// sub-head under the right group; that entry always waits for an owner's approval: the AI never creates heads by itself.
const FRAMEWORKS = ["ifrs", "ifrs-sme"];
const TYPES = ["asset", "liability", "equity", "income", "cos", "expense"];
const VAT = { SR: 5, ZR: 0, EX: 0, OS: 0, RC: 5 }; // standard, zero-rated, exempt, out of scope, reverse charge (import of services)
const VAT_LABEL = { SR: "Standard 5%", ZR: "Zero-rated", EX: "Exempt", OS: "Out of scope", RC: "Reverse charge 5%" };
const str = { type: ["string", "null"] }, numb = { type: ["number", "null"] };
const fmt = (n, cur = "AED") => `${cur} ${Number(n || 0).toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
/** Name for matching: lower case, no spaces or punctuation, without the legal ending ("River Stone FZ-LLC" -> "riverstone"). */
const squeeze = (s) => String(s || "").toLowerCase().replace(/\b(fz-?llc|fzco|fze|llc|l\.l\.c|ltd|limited|est|establishment|dmcc|plc|inc)\b\.?/g, "").replace(/[^a-z0-9]/g, "");
const norm = (s) => String(s || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
const words = (s) => String(s || "").toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 2 && !["llc", "fze", "fzco", "ltd", "the", "and", "trading", "general", "est", "co"].includes(w));

// ---------- the chart template (IFRS-based, UAE heads). [code, name, type, vat default, system key] ; 1- and 2-digit codes are groups ----------
export const TEMPLATE = [
  ["1", "Assets", "asset"], ["11", "Non-current assets", "asset"],
  ["1110", "Property, plant and equipment", "asset", "SR"], ["1115", "Accumulated depreciation", "asset", "OS"], ["1120", "Intangible assets", "asset", "SR"],
  ["1130", "Right-of-use assets", "asset", "OS"], ["1140", "Investments", "asset", "OS"], ["1150", "Security deposits (long term)", "asset", "OS"],
  ["12", "Current assets", "asset"],
  ["1210", "Cash on hand", "asset", "OS", "cash"], ["1220", "Bank - current account", "asset", "OS", "bank"], ["1230", "Trade receivables", "asset", "OS", "ar"],
  ["1235", "Allowance for expected credit losses", "asset", "OS"], ["1240", "Inventory", "asset", "SR"], ["1250", "Prepayments", "asset", "SR"],
  ["1260", "Deposits and advances", "asset", "OS"], ["1270", "VAT recoverable (input VAT)", "asset", "OS", "vat_in"], ["1280", "Due from related parties", "asset", "OS"],
  ["2", "Liabilities", "liability"], ["21", "Current liabilities", "liability"],
  ["2110", "Trade payables", "liability", "OS", "ap"], ["2120", "Accrued expenses", "liability", "OS"], ["2130", "VAT payable (output VAT)", "liability", "OS", "vat_out"],
  ["2140", "Corporate tax payable", "liability", "OS"], ["2150", "Salaries payable", "liability", "OS"], ["2160", "Customer advances and deferred income", "liability", "OS"],
["2170", "Due to related parties", "liability", "OS"], ["2175", "Due to Shortlist (fees and costs it paid for you)", "liability", "OS", "due_firm"], ["2180", "Short-term borrowings", "liability", "OS"], ["2190", "Lease liabilities (current)", "liability", "OS"],
  ["22", "Non-current liabilities", "liability"],
  ["2210", "End-of-service benefits provision", "liability", "OS"], ["2220", "Lease liabilities (non-current)", "liability", "OS"], ["2230", "Long-term borrowings", "liability", "OS"],
  ["2240", "Deferred tax liability", "liability", "OS"],
  ["3", "Equity", "equity"], ["31", "Share capital and reserves", "equity"],
  ["3110", "Share capital", "equity", "OS"], ["3120", "Statutory reserve", "equity", "OS"], ["3130", "Retained earnings", "equity", "OS", "retained"],
  ["3140", "Owners' current account", "equity", "OS"], ["3150", "Shareholder contributions", "equity", "OS"],
  ["4", "Income", "income"], ["41", "Revenue", "income"],
  ["4110", "Revenue from services", "income", "SR"], ["4120", "Revenue from sale of goods", "income", "SR"], ["4130", "Export revenue (zero-rated)", "income", "ZR"],
  ["42", "Other income", "income"], ["4210", "Other income", "income", "SR"], ["4220", "Interest income", "income", "EX"], ["4230", "Foreign exchange gains", "income", "OS"],
  ["5", "Cost of sales", "cos"], ["51", "Direct costs", "cos"],
  ["5110", "Cost of goods sold", "cos", "SR"], ["5120", "Subcontractors and direct services", "cos", "SR"], ["5130", "Direct staff costs", "cos", "OS"], ["5140", "Freight, customs and duties", "cos", "SR"],
  ["6", "Operating expenses", "expense"],
  ["61", "Staff costs", "expense"], ["6110", "Salaries and wages", "expense", "OS"], ["6120", "End-of-service benefit expense", "expense", "OS"],
  ["6130", "Medical insurance and staff benefits", "expense", "SR"], ["6140", "Government and visa fees", "expense", "OS"],
  ["62", "Premises", "expense"], ["6210", "Rent", "expense", "SR"], ["6220", "Utilities and telecoms", "expense", "SR"], ["6230", "Repairs and maintenance", "expense", "SR"],
  ["63", "General and administrative", "expense"], ["6310", "Trade licence and registration fees", "expense", "OS"], ["6320", "Professional fees", "expense", "SR"],
  ["6330", "Marketing and advertising", "expense", "SR"], ["6340", "Travel and transport", "expense", "SR"], ["6350", "Office supplies and software", "expense", "SR"],
  ["6360", "Insurance", "expense", "SR"], ["6370", "Meals and entertainment", "expense", "SR"], ["6380", "Bank charges", "expense", "SR"], ["6390", "Other expenses", "expense", "SR"],
  ["64", "Depreciation and amortisation", "expense"], ["6410", "Depreciation", "expense", "OS"], ["6420", "Amortisation", "expense", "OS"],
  ["65", "Finance costs", "expense"], ["6510", "Interest expense", "expense", "EX"], ["6520", "Foreign exchange losses", "expense", "OS"],
  ["66", "Income tax", "expense"], ["6610", "Corporate tax expense", "expense", "OS"],
];
const isGroupCode = (code) => String(code).length <= 2;
const DEBIT_NORMAL = new Set(["asset", "expense", "cos"]);

// ---------- helpers ----------
const book = (kit, id) => {
  const b = kit.sql.all(`SELECT * FROM book_clients WHERE id = ? AND entity IN (${kit.marks})`, +id, ...kit.mine)[0];
  return b || kit.fail(404, "That client's books were not found");
};
const accounts = (kit, bookId) => kit.sql.all("SELECT * FROM book_accounts WHERE book_id = ? ORDER BY code", +bookId);
const sysAccount = (kit, bookId, key) => kit.sql.all("SELECT * FROM book_accounts WHERE book_id = ? AND system = ?", +bookId, key)[0] || kit.fail(400, `This book has no ${key} head`);
function seedChart(kit, b) {
  const t = kit.now();
  for (const [code, name, type, vat, system] of TEMPLATE) kit.sql.run("INSERT INTO book_accounts (entity, book_id, code, name, type, is_group, vat_default, system, active, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,1,?,?)",
    b.entity, b.id, code, name, type, isGroupCode(code) ? 1 : 0, vat || null, system || null, t, t);
}
/** The next free 4-digit code under a 2-digit group (e.g. 63 -> 6391 when 6310..6390 are taken). */
function nextCode(kit, bookId, group) {
  const used = new Set(accounts(kit, bookId).map((a) => a.code)), mine = [...used].filter((c) => c.length === 4 && c.startsWith(group)).map(Number);
  const after = (mine.length ? Math.max(...mine) : +`${group}00`) + 1; // after the last head in the group, else the first gap
  if (after <= +`${group}99`) return String(after);
  for (let n = +`${group}01`; n <= +`${group}99`; n++) if (!used.has(String(n))) return String(n);
  return kit.fail(400, "That group has no free codes left");
}
function addAccount(kit, b, { group_code, name, vat_default }) {
  const group = kit.sql.all("SELECT * FROM book_accounts WHERE book_id = ? AND code = ? AND is_group = 1", b.id, String(group_code || ""))[0];
  if (!group || String(group.code).length !== 2) kit.fail(400, "Pick the group the new head belongs under (a two-digit group, e.g. 63 General and administrative)");
  const clean = String(name || "").trim().slice(0, 120) || kit.fail(400, "Give the new head a name");
  if (kit.sql.all("SELECT 1 FROM book_accounts WHERE book_id = ? AND lower(name) = lower(?)", b.id, clean).length) kit.fail(409, `"${clean}" is already in this chart`);
  const code = nextCode(kit, b.id, group.code), t = kit.now(), vat = VAT[vat_default] !== undefined ? vat_default : null;
  kit.sql.run("INSERT INTO book_accounts (entity, book_id, code, name, type, is_group, vat_default, system, active, created_at, updated_at) VALUES (?,?,?,?,?,0,?,NULL,1,?,?)", b.entity, b.id, code, clean, group.type, vat, t, t);
  const rec = kit.sql.all("SELECT * FROM book_accounts WHERE book_id = ? AND code = ?", b.id, code)[0];
  kit.log("create", "book-accounts", rec.id, rec.entity, null, rec, "books");
  return rec;
}

/** Lines as a person or the AI gives them -> the full set, VAT lines added. In: [{ account_id | account_code, debit, credit, vat_code?, description?, party? }]. */
function cleanLines(kit, b, input) {
  const list = typeof input === "string" ? kit.parse(input, null) : input ?? [];
  if (!Array.isArray(list) || !list.length) kit.fail(400, "An entry needs lines");
  if (list.length > 200) kit.fail(400, "An entry can have up to 200 lines");
  const chart = accounts(kit, b.id), byId = new Map(chart.map((a) => [a.id, a])), byCode = new Map(chart.map((a) => [a.code, a]));
  const vin = chart.find((a) => a.system === "vat_in"), vout = chart.find((a) => a.system === "vat_out");
  const out = [];
  list.forEach((l, i) => {
    if (l?.vat_for != null) return; // VAT lines are always worked out again
    const acc = (l?.account_id && byId.get(+l.account_id)) || (l?.account_code != null && byCode.get(String(l.account_code))) || kit.fail(400, `Line ${i + 1}: pick a head from this book's chart`);
    if (acc.is_group) kit.fail(400, `Line ${i + 1}: ${acc.code} ${acc.name} is a group; pick a head under it`);
    if (!acc.active) kit.fail(400, `Line ${i + 1}: ${acc.code} ${acc.name} is switched off`);
    let debit = kit.round2(l.debit || 0), credit = kit.round2(l.credit || 0);
    if (!Number.isFinite(debit) || !Number.isFinite(credit) || debit < 0 || credit < 0) kit.fail(400, `Line ${i + 1}: amounts must be positive numbers`);
    if ((debit > 0) === (credit > 0)) kit.fail(400, `Line ${i + 1}: put the amount in either debit or credit`);
    const isVatHead = acc.system === "vat_in" || acc.system === "vat_out";
    let code = isVatHead ? "OS" : VAT[l.vat_code] !== undefined ? l.vat_code : acc.vat_default || "OS";
    if (!b.vat_registered && VAT[code]) { // not VAT registered: no VAT lines; VAT paid is part of the cost (reverse charge adds nothing)
      const fold = code === "RC" ? 0 : kit.round2((debit || credit) * VAT[code] / 100);
      if (debit) debit = kit.round2(debit + fold); else credit = kit.round2(credit + fold);
      code = "OS";
    }
    const amount = debit || credit, vat_amount = VAT[code] ? kit.round2(amount * VAT[code] / 100) : 0;
    const line = { account_id: acc.id, code: acc.code, name: acc.name, debit, credit, vat_code: code, vat_rate: VAT[code], vat_amount, vat_for: null,
      description: l.description ? String(l.description).slice(0, 300) : null, party: l.party ? String(l.party).slice(0, 200) : null };
    const n = out.push(line) - 1;
    if (!vat_amount) return;
    const add = (acc2, side) => out.push({ account_id: acc2.id, code: acc2.code, name: acc2.name, debit: side === "d" ? vat_amount : 0, credit: side === "c" ? vat_amount : 0,
      vat_code: code, vat_rate: VAT[code], vat_amount: 0, vat_for: n, description: `VAT ${VAT_LABEL[code]} on line ${n + 1}`, party: line.party });
    if (code === "RC") { add(vin, "d"); add(vout, "c"); } // reverse charge: the client accounts for both sides
    else add(DEBIT_NORMAL.has(acc.type) ? vin : vout, debit ? "d" : "c"); // costs and assets: input VAT; income and the rest: output VAT (a credit note reverses it)
  });
  return out;
}
const sums = (kit, lines) => ({ debit: kit.round2(lines.reduce((n, l) => n + l.debit, 0)), credit: kit.round2(lines.reduce((n, l) => n + l.credit, 0)) });
function openPeriod(kit, b, date) {
  if (!kit.isDate(date)) kit.fail(400, "Give the entry a date");
  if (b.locked_until && date <= b.locked_until) kit.fail(400, `The books of ${b.name} are locked up to ${b.locked_until}. Unlock the period first, or date the entry after it.`);
  if (b.start_date && date < b.start_date) kit.fail(400, `The books of ${b.name} start on ${b.start_date}`);
}
/** Posts a draft: number, balance check, open period, ledger rows. Posted rows are never changed. */
function post(kit, j) {
  if (j.status !== "draft") kit.fail(409, "This entry is already posted");
  const b = book(kit, j.book_id); openPeriod(kit, b, j.date);
  const lines = cleanLines(kit, b, j.lines), s = sums(kit, lines);
  if (s.debit !== s.credit) kit.fail(400, `Debits (${fmt(s.debit, b.currency)}) and credits (${fmt(s.credit, b.currency)}) must be equal`);
  if (!(s.debit > 0)) kit.fail(400, "The entry has no amounts");
  const number = `JV-${String(kit.nextNumber(`books.jv.${b.id}`)).padStart(5, "0")}`, t = kit.now();
  lines.forEach((l, i) => kit.sql.run("INSERT INTO book_lines (entity, book_id, journal_id, date, account_id, debit, credit, vat_code, vat_rate, vat_amount, vat_for, description, party, position, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",
    b.entity, b.id, j.id, j.date, l.account_id, l.debit, l.credit, l.vat_code, l.vat_rate, l.vat_amount, l.vat_for, l.description, l.party, i + 1, t, t));
  kit.sql.run("UPDATE book_journals SET status = 'posted', number = ?, lines = ?, total = ?, posted_at = ?, posted_by = ?, updated_at = ? WHERE id = ?", number, JSON.stringify(lines), s.debit, t, kit.user.id, t, j.id);
  kit.log("post", "book-journals", j.id, j.entity, { status: "draft" }, { status: "posted", number, total: s.debit, date: j.date, book: b.name }, "books");
  return kit.sql.all("SELECT * FROM book_journals WHERE id = ?", j.id)[0];
}
function makeJournal(kit, b, { date, memo, reference, lines, file_id, source, party, reverses_id }) {
  openPeriod(kit, b, date);
  const full = cleanLines(kit, b, lines), t = kit.now();
  kit.sql.run("INSERT INTO book_journals (entity, book_id, date, memo, reference, party, lines, total, status, source, file_id, reverses_id, created_by, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,'draft',?,?,?,?,?,?)",
    b.entity, b.id, date, memo ? String(memo).slice(0, 500) : null, reference ? String(reference).slice(0, 200) : null, party ? String(party).slice(0, 200) : null,
    JSON.stringify(full), sums(kit, full).debit, source || "manual", file_id ? +file_id : null, reverses_id || null, kit.user.id, t, t);
  const j = kit.sql.all("SELECT * FROM book_journals WHERE id = last_insert_rowid()")[0];
  kit.log("create", "book-journals", j.id, j.entity, null, j, "books");
  return j;
}
function reverse(kit, j, body) {
  if (j.status !== "posted") kit.fail(400, j.status === "reversed" ? "This entry is already reversed" : "Only a posted entry is reversed; a draft can simply be changed or deleted");
  const b = book(kit, j.book_id), date = body?.date || (b.locked_until && j.date <= b.locked_until ? kit.today : j.date);
  const reason = String(body?.reason || "").trim().slice(0, 300) || kit.fail(400, "Say why it is reversed");
  const orig = kit.sql.all("SELECT * FROM book_lines WHERE journal_id = ? AND vat_for IS NULL ORDER BY position", j.id);
  const r = makeJournal(kit, b, { date, memo: `Reversal of ${j.number}: ${reason}`, reference: j.number, party: j.party, source: "reversal", reverses_id: j.id,
    lines: orig.map((l) => ({ account_id: l.account_id, debit: l.credit, credit: l.debit, vat_code: l.vat_code, description: l.description, party: l.party })) });
  const posted = post(kit, r);
  kit.sql.run("UPDATE book_journals SET status = 'reversed', reversed_by = ?, updated_at = ? WHERE id = ?", posted.id, kit.now(), j.id);
  kit.log("reverse", "book-journals", j.id, j.entity, { status: "posted" }, { status: "reversed", reversed_by: posted.id, reason }, "books");
  return posted;
}

// ---------- reports ----------
const D = (a) => (a.type === "asset" || a.type === "expense" || a.type === "cos" ? 1 : -1);
function balances(kit, b, { from, to } = {}) {
  const where = ["l.book_id = ?"], args = [b.id];
  if (from) { where.push("l.date >= ?"); args.push(from); }
  if (to) { where.push("l.date <= ?"); args.push(to); }
  const rows = kit.sql.all(`SELECT l.account_id, ROUND(SUM(l.debit), 2) AS debit, ROUND(SUM(l.credit), 2) AS credit FROM book_lines l WHERE ${where.join(" AND ")} GROUP BY l.account_id`, ...args);
  const m = new Map(rows.map((r) => [r.account_id, r]));
  return accounts(kit, b.id).filter((a) => !a.is_group).map((a) => { const r = m.get(a.id) || { debit: 0, credit: 0 }; return { ...a, debit: kit.round2(r.debit), credit: kit.round2(r.credit), balance: kit.round2(r.debit - r.credit) }; });
}
function trialBalance(kit, b, to) {
  const rows = balances(kit, b, { to }).filter((a) => a.balance).map((a) => ({ code: a.code, name: a.name, type: a.type, debit: a.balance > 0 ? a.balance : 0, credit: a.balance < 0 ? -a.balance : 0 }));
  const debit = kit.round2(rows.reduce((n, r) => n + r.debit, 0)), credit = kit.round2(rows.reduce((n, r) => n + r.credit, 0));
  return { to: to || kit.today, rows, debit, credit, balanced: debit === credit };
}
const fyStart = (b, date) => { const m = +b.fy_start_month || 1, [y, mm] = date.split("-").map(Number); const year = mm >= m ? y : y - 1; return `${year}-${String(m).padStart(2, "0")}-01`; };
function groupsOf(kit, b, list, types) {
  const chart = accounts(kit, b.id), groups = chart.filter((a) => a.is_group && String(a.code).length === 2 && types.includes(a.type));
  return groups.map((g) => { const items = list.filter((a) => a.code.startsWith(g.code) && a.amount); return { code: g.code, name: g.name, type: g.type, items: items.map(({ code, name, amount }) => ({ code, name, amount })), total: kit.round2(items.reduce((n, a) => n + a.amount, 0)) }; }).filter((g) => g.items.length);
}
function profitLoss(kit, b, from, to) {
  const list = balances(kit, b, { from, to }).filter((a) => ["income", "cos", "expense"].includes(a.type)).map((a) => ({ ...a, amount: kit.round2(a.type === "income" ? -a.balance : a.balance) }));
  const total = (t) => kit.round2(list.filter((a) => a.type === t).reduce((n, a) => n + a.amount, 0));
  const income = total("income"), cos = total("cos"), expense = total("expense"), gross = kit.round2(income - cos);
  return { from, to, framework: b.framework, income, cost_of_sales: cos, gross_profit: gross, expenses: expense, profit: kit.round2(gross - expense), groups: groupsOf(kit, b, list, ["income", "cos", "expense"]) };
}
function balanceSheet(kit, b, to) {
  const start = fyStart(b, to), all = balances(kit, b, { to });
  const list = all.filter((a) => ["asset", "liability", "equity"].includes(a.type)).map((a) => ({ ...a, amount: kit.round2(a.type === "asset" ? a.balance : -a.balance) }));
  const pl = (from, until) => balances(kit, b, { from, to: until }).filter((a) => ["income", "cos", "expense"].includes(a.type)).reduce((n, a) => n - a.balance, 0);
  const earlier = kit.round2(pl(null, kit.addDays(start, -1))), year = kit.round2(pl(start, to)); // not yet closed to retained earnings
  const assets = kit.round2(list.filter((a) => a.type === "asset").reduce((n, a) => n + a.amount, 0)), liabilities = kit.round2(list.filter((a) => a.type === "liability").reduce((n, a) => n + a.amount, 0));
  const equity = kit.round2(list.filter((a) => a.type === "equity").reduce((n, a) => n + a.amount, 0) + earlier + year);
  return { to, framework: b.framework, assets, liabilities, equity, earlier_profit: earlier, year_profit: year, year_from: start, balanced: kit.round2(assets - liabilities - equity) === 0,
    groups: groupsOf(kit, b, list, ["asset", "liability", "equity"]) };
}
function ledger(kit, b, accountId, from, to) {
  const acc = kit.sql.all("SELECT * FROM book_accounts WHERE id = ? AND book_id = ?", +accountId, b.id)[0] || kit.fail(404, "That head is not in this book");
  const open = from ? kit.sql.all("SELECT COALESCE(SUM(debit - credit), 0) AS n FROM book_lines WHERE account_id = ? AND date < ?", acc.id, from)[0].n : 0;
  const where = ["l.account_id = ?"], args = [acc.id];
  if (from) { where.push("l.date >= ?"); args.push(from); } if (to) { where.push("l.date <= ?"); args.push(to); }
  let run = kit.round2(open);
  const rows = kit.sql.all(`SELECT l.*, j.number, j.memo FROM book_lines l JOIN book_journals j ON j.id = l.journal_id WHERE ${where.join(" AND ")} ORDER BY l.date, j.number, l.position`, ...args)
    .map((l) => { run = kit.round2(run + l.debit - l.credit); return { date: l.date, number: l.number, journal_id: l.journal_id, memo: l.memo, description: l.description, party: l.party, vat_code: l.vat_code, debit: l.debit, credit: l.credit, balance: run }; });
  return { account: { id: acc.id, code: acc.code, name: acc.name, type: acc.type }, from, to, opening: kit.round2(open), closing: run, rows };
}
const csvCell = (v) => { const s = v == null ? "" : String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
const csv = (rows) => rows.map((r) => r.map(csvCell).join(",")).join("\n") + "\n";
function exportCsv(kit, b, kind, from, to) {
  const tag = `${norm(b.name).slice(0, 20) || "BOOK"}-${to || kit.today}`;
  if (kind === "tb") { const t = trialBalance(kit, b, to); return { filename: `trial-balance-${tag}.csv`, csv: csv([["Code", "Head", "Type", "Debit", "Credit"], ...t.rows.map((r) => [r.code, r.name, r.type, r.debit.toFixed(2), r.credit.toFixed(2)]), ["", "Total", "", t.debit.toFixed(2), t.credit.toFixed(2)]]) }; }
  if (kind === "chart") return { filename: `chart-${tag}.csv`, csv: csv([["Code", "Head", "Type", "Group", "VAT default"], ...accounts(kit, b.id).map((a) => [a.code, a.name, a.type, a.is_group ? "yes" : "", a.vat_default || ""])]) };
  const where = ["l.book_id = ?"], args = [b.id];
  if (from) { where.push("l.date >= ?"); args.push(from); } if (to) { where.push("l.date <= ?"); args.push(to); }
  const rows = kit.sql.all(`SELECT l.*, j.number, j.memo, j.reference, j.status, a.code, a.name FROM book_lines l JOIN book_journals j ON j.id = l.journal_id JOIN book_accounts a ON a.id = l.account_id WHERE ${where.join(" AND ")} ORDER BY l.date, j.number, l.position`, ...args);
  return { filename: `journal-${tag}.csv`, csv: csv([["Date", "Entry", "Entry status", "Memo", "Reference", "Line", "Code", "Head", "Description", "Party", "Debit", "Credit", "VAT code", "VAT rate", "VAT on this line"],
    ...rows.map((l) => [l.date, l.number, l.status, l.memo, l.reference, l.position, l.code, l.name, l.description, l.party, l.debit.toFixed(2), l.credit.toFixed(2), l.vat_code, l.vat_rate, l.vat_amount.toFixed(2)])]) };
}

// ---------- matching a document to a client's book ----------
function findBook(kit, fields, file, hint, note) {
  const open = kit.sql.all(`SELECT * FROM book_clients WHERE status = 'active' AND entity IN (${kit.marks}) ORDER BY name`, ...kit.mine);
  if (hint?.book_id) return { b: open.find((x) => x.id === +hint.book_id) || null, why: "you chose it" };
  if (file.ref_type === "book" && file.ref_id) return { b: open.find((x) => x.id === +file.ref_id) || null, why: "it was sent from this client's books" };
  const trns = [fields.issuer_trn, fields.customer_trn].map(norm).filter(Boolean);
  const byTrn = open.filter((x) => x.trn && trns.includes(norm(x.trn)));
  if (byTrn.length === 1) return { b: byTrn[0], why: "the TRN on it is this client's" };
  const text = words(`${fields.issuer_name || ""} ${fields.customer_name || ""} ${note || ""}`);
  const byName = open.filter((x) => { const w = words(x.name); return w.length && w.every((y) => text.includes(y)); });
  if (byName.length === 1) return { b: byName[0], why: "the client's name is on it" };
  return { b: null, why: open.length ? (byName.length > 1 ? "it could belong to more than one client" : "no client's name or TRN is on it") : "no client books are open yet", options: (byName.length > 1 ? byName : open).slice(0, 8) };
}
/** Which side the client is on: they issued it (a sale) or it is addressed to them / paid by them (a purchase). */
function sideOf(b, fields) {
  const mine = (name, trn) => (b.trn && norm(trn) === norm(b.trn)) || (words(b.name).length && words(b.name).every((w) => words(name).includes(w)));
  if (mine(fields.issuer_name, fields.issuer_trn)) return "sale";
  return "purchase";
}

// ---------- module ----------
const resources = {
  "book-clients": { table: "book_clients", area: "books", fields: ["entity", "client_id", "framework", "currency", "fy_start_month", "vat_registered", "trn", "start_date", "status", "notes"],
    required: ["client_id"], order: "status, name", enums: { framework: FRAMEWORKS, status: ["active", "closed"] }, numbers: ["client_id", "fy_start_month"], bools: ["vat_registered"], dates: ["start_date"],
    filters: ["status", "framework", "client_id"], search: ["name", "trn"], write: ["owner", "manager"], defaults: { framework: "ifrs-sme", currency: "AED", fy_start_month: 1, vat_registered: 1, status: "active" },
    prepare: (kit, row, before) => {
      if (row.client_id !== undefined) {
        if (before && +row.client_id !== before.client_id) kit.fail(400, "A book stays with its client");
        let c = null; try { c = kit.sql.all("SELECT * FROM clients WHERE id = ?", +row.client_id)[0]; } catch { /* the clients module is not there */ }
        if (!c) kit.fail(400, "Pick the client from the clients register");
        if (!before) { row.entity = c.entity; row.name = c.name; }
        if (!before && kit.sql.all("SELECT 1 FROM book_clients WHERE client_id = ?", c.id).length) kit.fail(409, `${c.name} already has books`);
      }
      if (row.fy_start_month != null && !(row.fy_start_month >= 1 && row.fy_start_month <= 12)) kit.fail(400, "The financial year starts in a month from 1 to 12");
      if (row.trn) row.trn = String(row.trn).replace(/\s/g, "").slice(0, 20);
      if (row.currency) row.currency = String(row.currency).toUpperCase().slice(0, 3);
      if (before && row.start_date && row.start_date !== before.start_date && kit.sql.all("SELECT 1 FROM book_lines WHERE book_id = ? AND date < ?", before.id, row.start_date).length) kit.fail(400, "Entries are already posted before that date");
    },
    after: (kit, rec, before) => { if (!before) seedChart(kit, rec); },
    beforeDelete: (kit, rec) => {
      if (kit.sql.all("SELECT 1 FROM book_journals WHERE book_id = ?", rec.id).length) kit.fail(400, "These books have entries. Close them instead (status closed): books are never deleted.");
      kit.sql.run("DELETE FROM book_accounts WHERE book_id = ?", rec.id);
    },
    shape: (rec, kit) => ({ ...rec, client_name: rec.name, entries: kit.sql.all("SELECT COUNT(*) AS n FROM book_journals WHERE book_id = ? AND status != 'draft'", rec.id)[0].n,
      drafts: kit.sql.all("SELECT COUNT(*) AS n FROM book_journals WHERE book_id = ? AND status = 'draft'", rec.id)[0].n }),
    actions: {
      /** Lock the books up to a date (nothing can be posted or reversed on or before it). Moving the lock back needs an owner and a reason. */
      lock: (kit, b, body) => {
        kit.canWrite(["owner", "manager"]);
        const until = body?.until || null; if (until && !kit.isDate(until)) kit.fail(400, "Give a date");
        if ((b.locked_until || "") > (until || "")) { if (!kit.can("owner")) kit.fail(403, "Only an owner can open a locked period again"); if (!String(body?.reason || "").trim()) kit.fail(400, "Say why the period is opened again"); }
        kit.sql.run("UPDATE book_clients SET locked_until = ?, updated_at = ? WHERE id = ?", until, kit.now(), b.id);
        kit.log(until && until > (b.locked_until || "") ? "lock" : "unlock", "book-clients", b.id, b.entity, { locked_until: b.locked_until }, { locked_until: until, reason: body?.reason || null }, "books");
        return { record: kit.get("book-clients", b.id) };
      },
    } },
  "book-accounts": { table: "book_accounts", area: "books", fields: ["entity", "book_id", "name", "vat_default", "active", "notes"], order: "code", enums: { vat_default: Object.keys(VAT) },
    numbers: ["book_id"], bools: ["active"], filters: ["book_id", "type", "active", "is_group"], search: ["name", "code"], write: ["owner", "manager"],
    prepare: (kit, row, before) => {
      if (!before) kit.fail(400, "New heads are added under a group: use \"Add a head\" in the chart (POST /api/books/<book>/accounts)");
      if (before.system && row.active === 0) kit.fail(400, "This head is used by the Desk itself and stays on");
      if (row.active === 0 && kit.sql.all("SELECT 1 FROM book_lines WHERE account_id = ? GROUP BY account_id HAVING ROUND(SUM(debit - credit), 2) != 0", before.id).length) kit.fail(400, "This head still has a balance");
      if (before.is_group && row.vat_default) kit.fail(400, "A group has no VAT setting");
    },
    beforeDelete: (kit) => kit.fail(400, "Heads are never deleted: switch it off instead") },
  "book-journals": { table: "book_journals", area: "books", fields: ["entity", "book_id", "date", "memo", "reference", "party", "lines", "file_id"], required: ["book_id"], order: "date DESC, id DESC",
    dates: ["date"], numbers: ["book_id", "file_id"], json: ["lines"], filters: ["book_id", "status", "source", "file_id"], search: ["number", "memo", "reference", "party"],
    prepare: (kit, row, before) => {
      if (before && before.status !== "draft") kit.fail(400, "A posted entry never changes. Reverse it and post a corrected one.");
      const b = book(kit, before?.book_id ?? row.book_id);
      if (before && row.book_id !== undefined && +row.book_id !== before.book_id) kit.fail(400, "An entry stays in its book");
      if (!before) { row.entity = b.entity; row.status = "draft"; row.source = "manual"; row.created_by = kit.user.id; row.date ??= kit.today; }
      if (row.date !== undefined) openPeriod(kit, b, row.date);
      if (row.lines !== undefined || !before) { const full = cleanLines(kit, b, row.lines ?? before?.lines); row.lines = JSON.stringify(full); row.total = sums(kit, full).debit; }
    },
    beforeDelete: (kit, j) => { if (j.status !== "draft") kit.fail(400, "A posted entry is never deleted. Reverse it instead."); },
    shape: (rec, kit) => { const lines = typeof rec.lines === "string" ? kit.parse(rec.lines, []) : rec.lines || [], s = sums(kit, lines); const f = rec.file_id ? kit.sql.all("SELECT blob_id, name FROM files WHERE id = ?", rec.file_id)[0] : null;
      return { ...rec, lines, debit: s.debit, credit: s.credit, difference: kit.round2(s.debit - s.credit), file_blob: f?.blob_id ?? null, file_name: f?.name ?? null }; },
    actions: {
      post: (kit, j) => { kit.canWrite(); return { record: kit.get("book-journals", post(kit, j).id) }; },
      reverse: (kit, j, body) => { kit.canWrite(["owner", "manager"]); const r = reverse(kit, j, body); return { reversal: kit.get("book-journals", r.id), record: kit.get("book-journals", j.id) }; },
    } },
};

const executable = {
  /** Post an entry to a client's books (the AI's filing of an invoice or receipt, or a person's request in the chat). */
  "books.post": { label: "Post an entry to a client's books", auto: true, chat: true,
    payload: "{ book_id (GET /api/book-clients), date, memo, reference?, party?, file_id?, lines: [{ account_code (from GET /api/book-accounts?book_id=..; never a group), debit, credit, vat_code: SR|ZR|EX|OS|RC (VAT lines are added by the Desk), description }], new_account?: { group_code, name, vat_default } (only when no head fits: then it waits for an owner) }",
    run(kit, p) {
      kit.need("books");
      const b = book(kit, p.book_id); let lines = p.lines, created = null;
      if (p.new_account) { created = addAccount(kit, b, p.new_account); lines = (lines || []).map((l) => (l.account_code === "NEW" ? { ...l, account_code: created.code } : l)); }
      const j = post(kit, makeJournal(kit, b, { ...p, lines, source: p.source || "ai" }));
      return { resource: "book-journals", id: j.id, number: j.number, new_account: created?.code };
    } },
  /** Open books for a client from the register; everything but the client has a default the person can change on the book's page. */
  "books.open": { label: "Open books for a client", auto: true, chat: true,
    payload: "{ client_id or client (the name as the person typed it; spaces, case and FZ-LLC / LLC endings do not matter), framework?: ifrs-sme (default) | ifrs, trn?, vat_registered? (default true), fy_start_month? (default 1), start_date?, currency? (default AED). Only the client is needed: do not ask for the rest, say the defaults used.",
    run(kit, p) {
      kit.need("books");
      let c = p.client_id ? kit.sql.all(`SELECT * FROM clients WHERE id = ? AND entity IN (${kit.marks})`, +p.client_id, ...kit.mine)[0] : null;
      if (!c && p.client) {
        const want = squeeze(p.client), all = kit.sql.all(`SELECT * FROM clients WHERE entity IN (${kit.marks})${p.entity ? " AND entity = ?" : ""}`, ...kit.mine, ...(p.entity ? [p.entity] : []));
        const exact = all.filter((x) => squeeze(x.name) === want || squeeze(x.trade_name) === want), part = exact.length ? exact : all.filter((x) => want && (squeeze(x.name).includes(want) || want.includes(squeeze(x.name))));
        if (part.length > 1) kit.fail(400, `More than one client matches "${p.client}": ${part.slice(0, 6).map((x) => `${x.name} (id ${x.id})`).join(", ")}. Say which.`);
        c = part[0];
      }
      if (!c) kit.fail(400, `No client in the register matches "${p.client || p.client_id}". Add the client first (or check the name).`);
      const have = kit.sql.all("SELECT id FROM book_clients WHERE client_id = ?", c.id)[0];
      if (have) return { resource: "book-clients", id: have.id, already: true };
      const b = kit.create("book-clients", { client_id: c.id, framework: FRAMEWORKS.includes(p.framework) ? p.framework : "ifrs-sme", trn: p.trn || null, vat_registered: p.vat_registered === false ? 0 : 1,
        fy_start_month: +p.fy_start_month || 1, start_date: kit.isDate(p.start_date) ? p.start_date : null, currency: p.currency || "AED" });
      return { resource: "book-clients", id: b.id, client: c.name, defaults: "IFRS for SMEs unless said, AED, year from January unless said, VAT registered unless said" };
    } },
  /** A new sub-head on its own (a person's request); the AI only proposes these. */
  "books.account": { label: "Add a head to a client's chart", auto: false, payload: "{ book_id, group_code (two digits, e.g. 63), name, vat_default? }",
    run(kit, p) { kit.need("books"); const a = addAccount(kit, book(kit, p.book_id), p); return { resource: "book-accounts", id: a.id, code: a.code }; } },
};

const DOC_FIELDS = { issuer_name: str, issuer_trn: str, customer_name: str, customer_trn: str, invoice_number: str, date: str, due_date: str, currency: str,
  total: numb, vat_total: numb, paid: { type: ["boolean", "null"], description: "true when it shows it was paid (receipt, 'paid' stamp, card slip)" },
  payment_method: { ...str, description: "cash, card, bank transfer, as printed" },
  lines: { type: ["array", "null"], items: { type: "object", additionalProperties: false, required: ["description", "net", "vat_rate"], properties: { description: { type: "string" }, net: numb, vat_rate: numb } } } };

const intake = {
  client_document: { area: "books", label: "A client's invoice or receipt for their books",
    hint: "An invoice, bill, receipt or credit note that belongs to one of the CLIENTS whose books the firm keeps: issued by or addressed to a company that is not Shortlist or Africa Trade Connect, or the note says it is for a client's books. Not for the firm's own expenses. total includes VAT; lines are the items with their net amount and VAT rate.",
    fields: DOC_FIELDS,
    apply(kit, { file, fields, confidence, hint }) {
      const total = kit.round2(fields.total);
      if (!(total > 0)) kit.fail(400, "The total could not be read");
      const { b, why, options } = findBook(kit, fields, file, hint, file.notes);
      if (!b) return { summary: `${fields.issuer_name || "A document"} ${fmt(total, fields.currency || "AED")}: which client's books? (${why})`, review: true, links: [{ label: "Client books", go: "#/books/Books" }],
        question: options?.length ? { title: `Which client's books is this ${fmt(total, fields.currency || "AED")} document from ${fields.issuer_name || "an unknown issuer"} for?`, options: options.map((o) => ({ label: o.name, hint: { book_id: o.id } })) } : null };
      const side = sideOf(b, fields);
      kit.ai.enqueue("books.classify", { entity: b.entity, input: { book_id: b.id, file_id: file.id, side, fields, read_confidence: confidence ?? 0.5, why }, ref_type: "file", ref_id: file.id });
      return { summary: `Read as a ${side} for ${b.name} (${why}); choosing the heads now.`, ref_type: "book", ref_id: b.id, links: [{ label: b.name, go: `#/books/Books?id=${b.id}` }] };
    } },
};

const ai = {
  /** Picks the heads for one read document from the book's own chart, and proposes the entry. */
  "books.classify": { area: "books",
    build(kit, job) {
      const b = kit.sql.all("SELECT * FROM book_clients WHERE id = ?", job.input.book_id)[0] || kit.fail(400, "The book was removed");
      const chart = accounts(kit, b.id).filter((a) => a.active).map((a) => `${a.code}${a.is_group ? " [group]" : ""} ${a.name} (${a.type}${a.vat_default ? `, VAT ${a.vat_default}` : ""})`).join("\n");
      const side = job.input.side;
      return {
        effort: "low",
        system: `You are the bookkeeper for ${b.name}, a UAE company (${b.framework === "ifrs" ? "full IFRS" : "IFRS for SMEs"}, ${b.vat_registered ? "VAT registered" : "not VAT registered"}). ` +
          `Choose the head (account code) from THIS chart for each item of the document, and the VAT code of each item: SR standard 5%, ZR zero-rated, EX exempt, OS out of scope (government fees, salaries, fines, items with no VAT), RC reverse charge (services bought from abroad). ` +
          `${b.vat_registered ? "" : "The client is not VAT registered: VAT paid is part of the cost, so use OS and put the gross amount on the item. "}` +
          `Use only heads, never [group] codes. If no head fits an item, use account_code "NEW" and fill new_account with the two-digit group it belongs under and a short plain name; the owners decide. ` +
          `Amounts in "items" are before VAT. Say how sure you are (0 to 1) and list anything doubtful (a personal expense, a missing TRN on a VAT invoice, a different currency, a total that does not add up). ` +
          `If you need the person to answer something first, put it in "question".\n\nChart:\n${chart}`,
        content: [{ type: "text", text: `This is a ${side === "sale" ? "SALE (the client issued it)" : "PURCHASE (the client bought or paid)"}. Read document:\n${JSON.stringify(job.input.fields).slice(0, 6000)}` }],
        schema: { type: "object", additionalProperties: false, required: ["items", "settled", "confidence", "doubts", "question", "new_account"],
          properties: {
            items: { type: "array", items: { type: "object", additionalProperties: false, required: ["account_code", "description", "net", "vat_code"],
              properties: { account_code: { type: "string" }, description: { type: "string" }, net: { type: "number" }, vat_code: { type: "string", enum: Object.keys(VAT) } } } },
            settled: { type: "string", enum: ["unpaid", "bank", "cash"], description: "unpaid = on account (payable / receivable); bank or cash when the document shows it was paid" },
            confidence: { type: "number" }, doubts: { type: "array", items: { type: "string" } }, question: { type: ["string", "null"] },
            new_account: { anyOf: [{ type: "null" }, { type: "object", additionalProperties: false, required: ["group_code", "name", "vat_default"], properties: { group_code: { type: "string" }, name: { type: "string" }, vat_default: { type: "string", enum: Object.keys(VAT) } } }] } } },
      };
    },
    apply(kit, job, out) {
      const { book_id, file_id, side, fields, read_confidence, why } = job.input;
      const b = kit.sql.all("SELECT * FROM book_clients WHERE id = ?", book_id)[0]; if (!b) return { skipped: "the book was removed" };
      const chart = new Map(accounts(kit, b.id).map((a) => [a.code, a])), doubts = [...(out.doubts || [])];
      const items = (out.items || []).filter((i) => i && kit.round2(i.net) !== 0);
      if (!items.length) kit.fail(400, "No items to post");
      for (const i of items) if (i.account_code !== "NEW" && (!chart.get(i.account_code) || chart.get(i.account_code).is_group)) kit.fail(400, `The AI picked ${i.account_code}, which is not a head in this chart`);
      if (items.some((i) => i.account_code === "NEW") && !out.new_account) kit.fail(400, "The AI wanted a new head but did not say which");
      const vatOf = (i) => kit.round2(Math.abs(i.net) * (VAT[i.vat_code] || 0) / 100) * (i.vat_code === "RC" ? 0 : 1); // RC adds VAT on both sides: no cash effect
      const gross = kit.round2(items.reduce((n, i) => n + kit.round2(i.net) + vatOf(i), 0)), total = kit.round2(fields.total);
      if (Math.abs(gross - total) > 0.05) doubts.push(`the items come to ${fmt(gross)} but the document says ${fmt(total)}`);
      if (fields.currency && String(fields.currency).toUpperCase() !== b.currency) doubts.push(`the document is in ${fields.currency}, the books in ${b.currency}`);
      if (!kit.isDate(fields.date)) doubts.push("no date could be read, so today's was used");
      const date = kit.isDate(fields.date) ? fields.date : kit.today;
      if (b.locked_until && date <= b.locked_until) doubts.push(`its date is in the locked period (up to ${b.locked_until})`);
      if (kit.sql.all("SELECT 1 FROM book_journals WHERE book_id = ? AND reference = ? AND party = ? AND status != 'reversed'", b.id, fields.invoice_number || "-", (side === "sale" ? fields.customer_name : fields.issuer_name) || "-").length) doubts.push("an entry with the same reference and party is already in these books");
      const party = side === "sale" ? fields.customer_name : fields.issuer_name;
      const counter = out.settled === "bank" ? "bank" : out.settled === "cash" ? "cash" : side === "sale" ? "ar" : "ap";
      const counterAcc = [...chart.values()].find((a) => a.system === counter);
      const lines = items.map((i) => { const net = kit.round2(Math.abs(i.net)), neg = kit.round2(i.net) < 0; const dr = (side === "purchase") !== neg;
        return { account_code: i.account_code, debit: dr ? net : 0, credit: dr ? 0 : net, vat_code: i.vat_code, description: i.description, party }; });
      const s = items.reduce((n, i) => n + kit.round2(i.net) + vatOf(i), 0), amt = kit.round2(Math.abs(s));
      lines.push({ account_code: counterAcc.code, debit: (side === "sale") === (s >= 0) ? amt : 0, credit: (side === "sale") === (s >= 0) ? 0 : amt, vat_code: "OS", description: `${side === "sale" ? "Due from" : "Due to"} ${party || "the other party"}`, party });
      const isNew = items.some((i) => i.account_code === "NEW");
      const conf = isNew ? 0 : Math.min(+out.confidence || 0, +read_confidence || 0.5, doubts.length ? 0.5 : 1, out.question ? 0.3 : 1);
      const body = [`Found the book because ${why}.`, isNew ? `New head proposed: "${out.new_account.name}" under group ${out.new_account.group_code}. New heads always wait for an owner.` : null,
        out.question ? `Question: ${out.question}` : null, doubts.length ? `Check before approving: ${doubts.join("; ")}.` : null].filter(Boolean).join("\n");
      const p = kit.act({ entity: b.entity, kind: "books.post", title: `${b.name}: ${side === "sale" ? "sale to" : "purchase from"} ${party || "unknown"} ${fmt(total, b.currency)}`, body, dedupe: `books.file.${file_id}`, quiet_days: 3650,
        confidence: conf, area: "books", payload: { book_id: b.id, date, memo: `${side === "sale" ? "Sale" : "Purchase"}${fields.invoice_number ? ` ${fields.invoice_number}` : ""} ${party || ""}`.trim(), reference: fields.invoice_number || null, party, file_id, lines, new_account: isNew ? out.new_account : undefined } });
      if (!p) return { skipped: "already proposed" };
      return p.status === "auto" ? { posted: p.result?.number, book_id: b.id } : { waiting: p.id, book_id: b.id };
    } },
};

/** Agent: drafts that have waited a week, and AI entries waiting in Approvals for more than 3 days, as a reminder task (no money moves). */
const agents = [{ id: "books-keeper", name: "Books keeper", about: "Reminds about draft entries left for a week and client documents waiting in Approvals.", run(kit) {
  const old = kit.sql.all(`SELECT b.id, b.name, b.entity, COUNT(*) AS n FROM book_journals j JOIN book_clients b ON b.id = j.book_id WHERE j.status = 'draft' AND j.created_at < ? GROUP BY b.id`, kit.addDays(kit.today, -7) + "T00:00:00Z");
  return old.map((r) => ({ entity: r.entity, kind: "task.create", title: `${r.name}: ${r.n} draft entr${r.n > 1 ? "ies" : "y"} left unposted for a week`, dedupe: `books.drafts.${r.id}.${kit.today.slice(0, 7)}`,
    payload: { title: `Post or delete the drafts in ${r.name}'s books`, due: kit.addDays(kit.today, 3), ref_type: "book", ref_id: r.id } }));
} }];

export default {
  id: "books", label: "Client books", area: "books",
  schema: `
CREATE TABLE IF NOT EXISTS book_clients (id INTEGER PRIMARY KEY AUTOINCREMENT, entity TEXT NOT NULL, client_id INTEGER NOT NULL, name TEXT NOT NULL, framework TEXT NOT NULL DEFAULT 'ifrs-sme',
  currency TEXT NOT NULL DEFAULT 'AED', fy_start_month INTEGER NOT NULL DEFAULT 1, vat_registered INTEGER NOT NULL DEFAULT 1, trn TEXT, start_date TEXT, locked_until TEXT, status TEXT NOT NULL DEFAULT 'active',
  notes TEXT, created_at TEXT, updated_at TEXT);
CREATE UNIQUE INDEX IF NOT EXISTS book_clients_client ON book_clients (client_id);
CREATE TABLE IF NOT EXISTS book_accounts (id INTEGER PRIMARY KEY AUTOINCREMENT, entity TEXT NOT NULL, book_id INTEGER NOT NULL, code TEXT NOT NULL, name TEXT NOT NULL, type TEXT NOT NULL,
  is_group INTEGER NOT NULL DEFAULT 0, vat_default TEXT, system TEXT, active INTEGER NOT NULL DEFAULT 1, notes TEXT, created_at TEXT, updated_at TEXT);
CREATE UNIQUE INDEX IF NOT EXISTS book_accounts_code ON book_accounts (book_id, code);
CREATE TABLE IF NOT EXISTS book_journals (id INTEGER PRIMARY KEY AUTOINCREMENT, entity TEXT NOT NULL, book_id INTEGER NOT NULL, number TEXT, date TEXT NOT NULL, memo TEXT, reference TEXT, party TEXT,
  lines TEXT, total REAL NOT NULL DEFAULT 0, status TEXT NOT NULL DEFAULT 'draft', source TEXT NOT NULL DEFAULT 'manual', file_id INTEGER, reverses_id INTEGER, reversed_by INTEGER,
  created_by INTEGER, posted_at TEXT, posted_by INTEGER, created_at TEXT, updated_at TEXT);
CREATE INDEX IF NOT EXISTS book_journals_book ON book_journals (book_id, date);
CREATE TABLE IF NOT EXISTS book_lines (id INTEGER PRIMARY KEY AUTOINCREMENT, entity TEXT NOT NULL, book_id INTEGER NOT NULL, journal_id INTEGER NOT NULL, date TEXT NOT NULL, account_id INTEGER NOT NULL,
  debit REAL NOT NULL DEFAULT 0, credit REAL NOT NULL DEFAULT 0, vat_code TEXT, vat_rate REAL, vat_amount REAL NOT NULL DEFAULT 0, vat_for INTEGER, description TEXT, party TEXT, position INTEGER,
  created_at TEXT, updated_at TEXT);
CREATE INDEX IF NOT EXISTS book_lines_account ON book_lines (account_id, date);
CREATE INDEX IF NOT EXISTS book_lines_book ON book_lines (book_id, date)`,
  resources, executable, intake, ai, agents,
  /** Heads added to the template later are added to books opened before (8 Dec: 2175 Due to Shortlist). Does nothing once they are there. */
  backfill(sql) {
    const t = new Date().toISOString();
    for (const [code, name, type, vat, system] of TEMPLATE.filter((r) => r[4] === "due_firm"))
      for (const b of sql.all("SELECT b.id, b.entity FROM book_clients b WHERE NOT EXISTS (SELECT 1 FROM book_accounts a WHERE a.book_id = b.id AND a.code = ?)", code))
        sql.run("INSERT INTO book_accounts (entity, book_id, code, name, type, is_group, vat_default, system, active, created_at, updated_at) VALUES (?,?,?,?,?,0,?,?,1,?,?)", b.entity, b.id, code, name, type, vat, system, t, t);
  },
  links: { "book-clients": { table: "book_clients", go: (r) => `#/books/Books?id=${r.id}`, name: (r) => r.name }, book: { table: "book_clients", go: (r) => `#/books/Books?id=${r.id}`, name: (r) => r.name } },
  routes: {
    /** GET /api/books/<book>/{tb|pl|bs|gl|csv}?from&to&account_id&kind ; POST /api/books/<book>/accounts { group_code, name, vat_default } */
    books: (kit, req) => {
      kit.need("books");
      const b = book(kit, req.id), q = req.q || {}, to = kit.isDate(q.to) ? q.to : kit.today, from = kit.isDate(q.from) ? q.from : null;
      if (req.m === "POST" && req.sub === "accounts") { kit.canWrite(["owner", "manager"]); return kit.ok({ account: addAccount(kit, b, req.body || {}) }, 201); }
      if (req.m !== "GET") kit.fail(405, "Not supported");
      if (req.sub === "tb") return kit.ok(trialBalance(kit, b, to));
      if (req.sub === "pl") return kit.ok(profitLoss(kit, b, from || fyStart(b, to), to));
      if (req.sub === "bs") return kit.ok(balanceSheet(kit, b, to));
      if (req.sub === "gl") return kit.ok(ledger(kit, b, q.account_id, from, kit.isDate(q.to) ? q.to : null));
      if (req.sub === "csv") { const out = exportCsv(kit, b, q.kind, from, kit.isDate(q.to) ? q.to : null); kit.log("export", "book-clients", b.id, b.entity, null, { kind: q.kind || "journal", from, to: q.to || null }, "books"); return kit.ok(out); }
      if (!req.sub) return kit.ok({ book: kit.get("book-clients", b.id), chart: accounts(kit, b.id), vat_codes: VAT_LABEL, fy_from: fyStart(b, kit.today) });
      return kit.fail(404, "Not found");
    },
  },
  tiles(kit) {
    if (!kit.has("books")) return [];
    const sc = kit.scope, m = sc.map(() => "?").join(",") || "''";
    const waiting = kit.sql.all(`SELECT COUNT(*) AS n FROM proposals WHERE status = 'pending' AND kind LIKE 'books.%' AND entity IN (${m})`, ...sc)[0].n;
    return [{ label: "Client books", value: String(kit.sql.all(`SELECT COUNT(*) AS n FROM book_clients WHERE status = 'active' AND entity IN (${m})`, ...sc)[0].n), hint: waiting ? `${waiting} entr${waiting > 1 ? "ies" : "y"} waiting for approval` : "clients whose books we keep", go: "#/books/Books", tone: waiting ? "gold" : "" }];
  },
  search(kit, term, like) {
    if (!kit.has("books")) return [];
    return kit.sql.all(`SELECT j.id, j.number, j.memo, j.entity, j.book_id, b.name FROM book_journals j JOIN book_clients b ON b.id = j.book_id WHERE j.entity IN (${kit.marks}) AND (j.number LIKE ? OR j.memo LIKE ? OR j.reference LIKE ? OR j.party LIKE ?) LIMIT 10`, ...kit.mine, like, like, like, like)
      .map((j) => ({ type: "Entry", title: `${j.number || "Draft"} · ${j.memo || ""}`, sub: j.name, entity: j.entity, go: `#/books/Books?id=${j.book_id}&view=Entries&entry=${j.id}` }));
  },
  seed(kit) {
    let c; try { c = kit.sql.all("SELECT * FROM clients ORDER BY id LIMIT 1")[0]; } catch { return; }
    if (!c || kit.sql.all("SELECT 1 FROM book_clients WHERE client_id = ?", c.id).length) return;
    const b = kit.create("book-clients", { client_id: c.id, framework: "ifrs-sme", start_date: `${kit.today.slice(0, 4)}-01-01`, notes: "Sample books" });
    const bk = book(kit, b.id), d = (n) => `${kit.today.slice(0, 4)}-01-${String(n).padStart(2, "0")}`;
    post(kit, makeJournal(kit, bk, { date: d(2), memo: "Sample: share capital paid in", lines: [{ account_code: "1220", debit: 50000 }, { account_code: "3110", credit: 50000 }] }));
    post(kit, makeJournal(kit, bk, { date: d(5), memo: "Sample: office rent", party: "Sample Landlord LLC", lines: [{ account_code: "6210", debit: 10000, vat_code: "SR" }, { account_code: "1220", credit: 10500 }] }));
    post(kit, makeJournal(kit, bk, { date: d(9), memo: "Sample: consulting invoice", party: "Sample Customer FZ-LLC", lines: [{ account_code: "1230", debit: 21000 }, { account_code: "4110", credit: 20000, vat_code: "SR" }] }));
    makeJournal(kit, bk, { date: d(12), memo: "Sample: draft visa fees", lines: [{ account_code: "6140", debit: 3200, vat_code: "OS" }, { account_code: "1220", credit: 3200 }] });
  },
  exportTables: ["book_clients", "book_accounts", "book_journals", "book_lines"],
};
