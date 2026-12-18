// Annual accounts and corporate tax: Excel reading, filing a year, the AI read and the Desk's own checks, the CT estimate,
// deadlines and the agent's question, banker / auditor share links, and the trial balance opening a client's book. Sample data only.
import { test } from "node:test";
import assert from "node:assert/strict";
import { deflateRawSync } from "node:zlib";
import { world, days } from "./helper.mjs";
import { readXlsx, xlsxText, XLSX_MIME } from "../src/xlsx.js";
import { ctEstimate } from "../src/modules/annual.js";

/** A tiny .xlsx built here: shared strings, numbers, two sheets (deflated entries, like Excel writes). */
function makeXlsx(sheets) {
  const strings = [], si = (s) => { let i = strings.indexOf(s); if (i < 0) i = strings.push(s) - 1; return i; }, esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;");
  const colName = (i) => String.fromCharCode(65 + i);
  const files = { "xl/workbook.xml": `<workbook xmlns:r="r"><sheets>${sheets.map((s, i) => `<sheet name="${esc(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join("")}</sheets></workbook>`,
    "xl/_rels/workbook.xml.rels": `<Relationships>${sheets.map((s, i) => `<Relationship Id="rId${i + 1}" Target="worksheets/sheet${i + 1}.xml"/>`).join("")}</Relationships>` };
  sheets.forEach((s, i) => { files[`xl/worksheets/sheet${i + 1}.xml`] = `<worksheet><sheetData>${s.rows.map((r, ri) => `<row r="${ri + 1}">${r.map((v, ci) => v == null ? "" : typeof v === "number"
    ? `<c r="${colName(ci)}${ri + 1}"><v>${v}</v></c>` : `<c r="${colName(ci)}${ri + 1}" t="s"><v>${si(v)}</v></c>`).join("")}</row>`).join("")}</sheetData></worksheet>`; });
  files["xl/sharedStrings.xml"] = `<sst>${strings.map((s) => `<si><t>${esc(s)}</t></si>`).join("")}</sst>`;
  const enc = new TextEncoder(), parts = [], central = []; let at = 0;
  for (const [name, text] of Object.entries(files)) {
    const nameB = enc.encode(name), raw = enc.encode(text), data = deflateRawSync(raw), h = Buffer.alloc(30);
    h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(8, 8); h.writeUInt32LE(data.length, 18); h.writeUInt32LE(raw.length, 22); h.writeUInt16LE(nameB.length, 26);
    const c = Buffer.alloc(46); c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(8, 10); c.writeUInt32LE(data.length, 20); c.writeUInt32LE(raw.length, 24); c.writeUInt16LE(nameB.length, 28); c.writeUInt32LE(at, 42);
    parts.push(h, nameB, data); central.push(c, nameB); at += 30 + nameB.length + data.length;
  }
  const cd = Buffer.concat(central), e = Buffer.alloc(22); e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(Object.keys(files).length, 8); e.writeUInt16LE(Object.keys(files).length, 10); e.writeUInt32LE(cd.length, 12); e.writeUInt32LE(at, 16);
  return new Uint8Array(Buffer.concat([...parts, cd, e]));
}
const SAMPLE = () => makeXlsx([
  { name: "SOFP", rows: [["Sample Orbit Tech FZ-LLC"], ["Statement of financial position"], [null, 2025, 2024], ["Cash at bank", 1200.5, 5000], ["Total assets", 1200.5, 5000]] },
  { name: "TB", rows: [["Account", "Debit", "Credit"], ["Bank", 1200.5, null], ["Rent", 3800, null], ["Share capital", null, 1000], ["Owner's current account", null, 4000.5]] }]);

function setup() {
  const w = world(), { call, owner } = w;
  const client = call(owner, "POST", "clients", { entity: "shortlist", name: "Sample Orbit Tech FZ-LLC", status: "active" }).record;
  const up = (bytes = SAMPLE(), name = "Sample accounts 2025.xlsx", mime = XLSX_MIME, who = owner) => w.raw(who, "POST", "upload", null, null, { bytes, mime, filename: name }).data.blob;
  return { ...w, client, up };
}
const READ = (over = {}) => ({ company_name: "Sample Orbit Tech FZ-LLC", fy_end: "2025-12-31", currency: "USD", audited: false, auditor: null,
  current: { revenue: 0, expenses: 3800, profit: -3800, total_assets: 1200.5, total_liabilities: 0, equity: 1200.5, cash: 1200.5 },
  prior: { revenue: null, expenses: null, profit: null, total_assets: 5000, total_liabilities: null, equity: 5000, cash: 5000 },
  trial_balance: [{ name: "Bank", type: "asset", debit: 1200.5, credit: 0 }, { name: "Rent", type: "expense", debit: 3800, credit: 0 },
    { name: "Share capital", type: "equity", debit: 0, credit: 1000 }, { name: "Owner's current account", type: "equity", debit: 0, credit: 4000.5 }],
  flags: [{ level: "note", text: "Owner withdrawals are shown under operating cash flows." }], summary: "A sample year.", ...over });

test("Excel workbooks are read: sheets, shared strings and numbers; old .xls and other types are refused", () => {
  const { sheets } = readXlsx(SAMPLE());
  assert.deepEqual(sheets.map((s) => s.name), ["SOFP", "TB"]);
  assert.deepEqual(sheets[1].rows[1], ["Bank", 1200.5]);
  assert.deepEqual(sheets[0].rows[2], [null, 2025, 2024]);
  const text = xlsxText(SAMPLE(), "x.xlsx");
  assert.match(text, /=== Sheet: TB ===/); assert.match(text, /Owner's current account \| {2}\| 4000\.50/);
  assert.throws(() => readXlsx(new Uint8Array([1, 2, 3, 4])), /not an Excel/);
  const { up, refuses, raw, owner } = setup();
  assert.equal(up().mime, XLSX_MIME);
  assert.equal(up(SAMPLE(), "Sample.xlsx", "application/octet-stream").mime, XLSX_MIME); // a browser that sends no type
  refuses(415, () => raw(owner, "POST", "upload", null, null, { bytes: new Uint8Array([1, 2]), mime: "application/vnd.ms-excel", filename: "Sample.xls" }));
});

test("filing a year: files kept in the client's file, the AI reads them, the Desk's own checks, CT figures ready", async () => {
  const { call, owner, client, up, ai, sql } = setup();
  const blob = up();
  const res = call(owner, "POST", `annual-add/${client.id}`, { fy_end: "2025-12-31", blobs: [blob.id] });
  assert.equal(res.year.status, "reading"); assert.equal(res.year.files.length, 1);
  assert.equal(res.year.accounts_due, "2026-06-29"); assert.equal(res.year.ct_due, "2026-09-30");
  let sent;
  await ai((req) => { sent = req; return READ({ current: { ...READ().current, total_assets: 1300 } }); });
  assert.ok(sent.content.some((b) => b.type === "text" && /=== Sheet: TB ===/.test(b.text)), "the Excel file reaches the AI as text");
  const y = call(owner, "GET", `annual-accounts/${res.year.id}`).record;
  assert.equal(y.status, "read"); assert.equal(y.currency, "USD"); assert.equal(y.ct_status, "figures-ready");
  assert.equal(y.tb.length, 4); assert.deepEqual(y.tb_totals, { debit: 5000.5, credit: 5000.5 });
  assert.ok(y.flags.some((f) => f.level === "check" && /Assets/.test(f.text)), "assets that do not equal liabilities plus equity are flagged");
  assert.ok(y.flags.some((f) => /operating cash flows/.test(f.text)), "the AI's own points are kept");
  assert.equal(y.files[0].status, "filed");
  // the annual accounts deadline closes once received; the CT return stays open under Expiries
  const open = sql.all("SELECT kind FROM dated_items WHERE ref_type = 'annual_accounts' AND ref_id = ? AND status = 'active'", y.id).map((d) => d.kind);
  assert.deepEqual(open, ["corporate-tax"]);
  // a year that has not ended, a second filing of the same year through the register, a file filed twice
  const { refuses } = setup();
  refuses(400, () => call(owner, "POST", `annual-add/${client.id}`, { fy_end: days(30), blobs: [up().id] }));
  refuses(409, () => call(owner, "POST", "annual-accounts", { client_id: client.id, fy_end: "2025-12-31" }));
  refuses(400, () => call(owner, "POST", `annual-accounts/${y.id}/attach`, { blobs: [blob.id] }));
  // marked checked by a person; CT filed and paid fill their dates; the deadline closes
  assert.equal(call(owner, "PATCH", `annual-accounts/${y.id}`, { status: "checked" }).record.status, "checked");
  refuses(400, () => call(owner, "PATCH", `annual-accounts/${y.id}`, { status: "expected" }));
  const paid = call(owner, "PATCH", `annual-accounts/${y.id}`, { ct_status: "paid", ct_reference: "Sample CT ref" }).record;
  assert.ok(paid.ct_filed_on && paid.ct_paid_on);
  assert.equal(sql.all("SELECT COUNT(*) AS n FROM dated_items WHERE ref_type = 'annual_accounts' AND ref_id = ? AND status = 'active'", y.id)[0].n, 0);
});

test("the corporate tax estimate: AED conversion, Small Business Relief, losses, tax above the band", () => {
  const usd = ctEstimate({ fy_end: "2025-12-31", currency: "USD", figures: { revenue: 100000, profit: 20000 } });
  assert.equal(usd.revenue_aed, 367250); assert.equal(usd.sbr_possible, true); assert.equal(usd.tax_estimate, 0);
  const big = ctEstimate({ fy_end: "2027-12-31", currency: "AED", figures: { revenue: 5000000, profit: 1000000 } });
  assert.equal(big.sbr_possible, false); assert.equal(big.tax_estimate, 56250);
  const late = ctEstimate({ fy_end: "2027-03-31", currency: "AED", figures: { revenue: 1000000, profit: 500000 } });
  assert.equal(late.sbr_possible, false, "relief only for periods ending by 31 Dec 2026"); assert.equal(late.tax_estimate, 11250);
  const loss = ctEstimate({ fy_end: "2025-12-31", currency: "AED", figures: { revenue: 0, profit: -3800 } });
  assert.equal(loss.tax_without_relief, 0); assert.ok(loss.notes.some((n) => /loss/.test(n)));
  assert.match(ctEstimate({ fy_end: "2025-12-31", currency: "EUR", figures: { profit: 10 } }).notes[0], /No AED rate/);
  assert.equal(ctEstimate({ fy_end: "2025-12-31", figures: {} }), null);
});

test("deadlines: the financial year end makes the years, tasks before the accounts are due, the CT question and its answer", () => {
  const { call, owner, client, agents, sql } = setup();
  // a year that ended about 8 months ago: accounts due in about 2 weeks (270 days), CT return due within 60 days
  const fy = days(-255), mmdd = fy.slice(5);
  const sheet = call(owner, "POST", `annual-profile/${client.id}`, { fy_end: mmdd, accounts_days: 270 });
  assert.equal(sheet.profile.fy_end, mmdd); assert.equal(sheet.years.length, 1);
  const y = sheet.years[0];
  assert.equal(y.fy_end, fy); assert.equal(y.status, "expected"); assert.equal(y.ct_status, "not-started");
  assert.deepEqual(sql.all("SELECT kind FROM dated_items WHERE ref_type = 'annual_accounts' AND ref_id = ? AND status = 'active' ORDER BY kind", y.id).map((d) => d.kind), ["annual-accounts", "corporate-tax"]);
  agents("annual-tax");
  const task = sql.all("SELECT * FROM tasks WHERE title LIKE 'Get the annual accounts of Sample Orbit%'")[0];
  assert.ok(task, "a task to collect the accounts"); assert.equal(task.ref_type, "client");
  const q = sql.all("SELECT * FROM questions WHERE title LIKE 'Has Sample Orbit Tech FZ-LLC filed its corporate tax return%'")[0];
  assert.ok(q, "the team is asked about the CT return");
  agents("annual-tax"); // not asked twice, no second task
  assert.equal(sql.all("SELECT COUNT(*) AS n FROM questions WHERE title LIKE 'Has Sample Orbit%'")[0].n, 1);
  assert.equal(sql.all("SELECT COUNT(*) AS n FROM tasks WHERE title LIKE 'Get the annual accounts of Sample Orbit%'")[0].n, 1);
  call(owner, "POST", `questions/${q.id}/answer`, { option: 0 });
  const after = call(owner, "GET", `annual-accounts/${y.id}`).record;
  assert.equal(after.ct_status, "filed"); assert.ok(after.ct_filed_on);
  assert.deepEqual(sql.all("SELECT kind FROM dated_items WHERE ref_type = 'annual_accounts' AND ref_id = ? AND status = 'active'", y.id).map((d) => d.kind), ["annual-accounts"]);
  const ov = call(owner, "GET", "annual-overview");
  assert.ok(ov.due.some((d) => d.kind === "accounts" && d.client_id === client.id));
  // bulk tracking: only owners and managers; individuals are left out
  call(owner, "POST", "clients", { entity: "shortlist", name: "Sample Second Trading LLC", status: "active" });
  call(owner, "POST", "clients", { entity: "shortlist", name: "Sample Person", type: "individual", status: "active" });
  const tracked = call(owner, "POST", "annual-track", {});
  assert.deepEqual(tracked.clients, ["Sample Second Trading LLC"]);
});

test("chat steps: corporate tax status and the financial year end, by client name", () => {
  const { client, sys, REGISTRY, sql, call, owner } = setup();
  const k = sys();
  REGISTRY.EXEC["annual.profile"].run(k, { client: "orbit tech", fy_end: "2024-12-31", first_year: "2024-12-31" });
  const years = call(owner, "GET", `annual-sheet/${client.id}`).years;
  assert.ok(years.length >= 2 && years.every((y) => y.fy_end.endsWith("-12-31")));
  REGISTRY.EXEC["annual.ct"].run(k, { client: "Orbit", fy_end: "2024-12-31", ct_status: "not-required" });
  assert.equal(sql.all("SELECT ct_status FROM annual_accounts WHERE client_id = ? AND fy_end = '2024-12-31'", client.id)[0].ct_status, "not-required");
  assert.throws(() => REGISTRY.EXEC["annual.ct"].run(k, { client: "Orbit", ct_status: "done" }), /ct_status is one of/);
});

test("share links: owners and managers only, the banker sees only the chosen years, every opening is logged, stop works", async () => {
  const { call, owner, client, up, pub, person, refuses, sql } = setup();
  const y25 = call(owner, "POST", `annual-add/${client.id}`, { fy_end: "2025-12-31", blobs: [up().id] }).year;
  const y24 = call(owner, "POST", `annual-add/${client.id}`, { fy_end: "2024-12-31", blobs: [up(SAMPLE(), "Sample 2024.xlsx").id] }).year;
  const sam = person("Sam", { areas: ["clients"] });
  refuses(403, () => call(sam, "POST", `annual-share/${client.id}`, { name: "Sample Bank", years: [y25.id] }));
  refuses(400, () => call(owner, "POST", `annual-share/${client.id}`, { years: [y25.id] }));
  const s = call(owner, "POST", `annual-share/${client.id}`, { name: "Sample Bank, relationship manager", years: [y25.id], days: 30 });
  assert.match(s.path, /^\/s\/[\w-]{20,}$/);
  const token = s.path.slice(3), page = pub(token, "GET", {}, { query: {} }).data;
  assert.equal(page.kind, "annual-share"); assert.equal(page.client, "Sample Orbit Tech FZ-LLC"); assert.equal(page.brand, "shortlist");
  assert.equal(page.years.length, 1); assert.equal(page.years[0].fy_end, "2025-12-31");
  const file = page.years[0].files[0];
  const got = pub(token, "GET", {}, { query: { file: String(file.id) } });
  assert.equal(got.binary.mime, XLSX_MIME); assert.ok(got.binary.bytes.length > 100);
  const other = call(owner, "GET", `annual-accounts/${y24.id}`).record.files[0];
  refuses(404, () => pub(token, "GET", {}, { query: { file: String(other.id) } })); // a year that was not shared
  const sheet = call(owner, "GET", `annual-sheet/${client.id}`);
  assert.equal(sheet.shares[0].opens, 2); assert.deepEqual(sheet.shares[0].opens_log.map((o) => o.what), [`Downloaded ${file.name}`, "Opened the page"]);
  assert.equal(sheet.shares[0].open, true);
  call(owner, "POST", `annual-share/${client.id}/stop`, { share_id: s.share_id });
  refuses(404, () => pub(token, "GET", {}, { query: {} }));
  assert.equal(call(owner, "GET", `annual-sheet/${client.id}`).shares[0].open, false);
  // the token is stored only as a hash
  assert.equal(sql.all("SELECT COUNT(*) AS n FROM links WHERE token_hash = ?", token)[0].n, 0);
});

test("fences: people without the clients area are refused; another entity's client is not there", () => {
  const { call, client, person, refuses, owner } = setup();
  const ann = person("Ann", { areas: ["sales"] });
  refuses(403, () => call(ann, "GET", `annual-sheet/${client.id}`));
  const atcOnly = person("Ali", { areas: ["clients"], entities: ["atc"] });
  refuses(404, () => call(atcOnly, "GET", `annual-sheet/${client.id}`));
  call(owner, "POST", "seed");
});

test("the trial balance opens the client's book: lines mapped to the chart, converted to AED, a balanced draft opening entry", async () => {
  const w = setup(), { call, owner, client, up, ai } = w;
  const y = call(owner, "POST", `annual-add/${client.id}`, { fy_end: "2025-12-31", blobs: [up().id] }).year;
  await ai(() => READ());
  const { refuses } = setup();
  refuses(400, () => call(owner, "POST", `annual-accounts/${y.id}/to-books`, {})); // no book yet
  const book = call(owner, "POST", "book-clients", { client_id: client.id, framework: "ifrs-sme", start_date: "2025-01-01" }).record;
  call(owner, "POST", `annual-accounts/${y.id}/to-books`, {});
  let asked;
  await ai((req) => { asked = req; return { lines: [{ index: 0, code: "1220" }, { index: 1, code: "6210" }, { index: 2, code: "3110" }, { index: 3, code: "3140" }], note: null }; });
  assert.match(asked.content[0].text, /3130 Retained earnings/);
  const after = call(owner, "GET", `annual-accounts/${y.id}`).record;
  assert.ok(after.book_journal_id, after.books_note);
  const j = call(owner, "GET", `book-journals/${after.book_journal_id}`).record;
  assert.equal(j.status, "draft"); assert.equal(j.source, "opening"); assert.equal(j.date, "2026-01-01"); assert.equal(j.difference, 0);
  const byCode = Object.fromEntries(j.lines.map((l) => [l.code, [l.debit, l.credit]]));
  assert.deepEqual(byCode["1220"], [4408.84, 0]); // 1,200.50 USD at 3.6725
  assert.deepEqual(byCode["3130"], [13955.5, 0]); // the year's rent closed into retained earnings
  assert.deepEqual(byCode["3110"], [0, 3672.5]);
  assert.ok(j.lines.every((l) => l.vat_amount === 0 && l.vat_for == null), "no VAT on opening balances");
  refuses(409, () => call(owner, "POST", `annual-accounts/${y.id}/to-books`, {}));
  assert.equal(book.client_id, client.id);
});
