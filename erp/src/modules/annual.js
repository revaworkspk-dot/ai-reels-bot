// Annual accounts and corporate tax (owners' request, 18 Dec 2026, decision 246): each client's financial statements, one row per
// financial year, kept in the client's file like the incorporation papers.
//   client_tax         when a client's financial year ends, how long it has for its accounts, whether an audit is needed, whether it is CT registered
//   annual_accounts    one financial year: the files (Excel, PDF, photos: kernel `files`, ref_type "annual_accounts"), the figures the AI read,
//                      checks that the statements agree, the trial balance, the deadlines (accounts, corporate tax return) and the CT status
//   annual_shares      a private link for a banker or auditor to chosen years' files: end date, switch off any time, every opening logged
// Deadlines sit under Expiries (dated items, ref_type "annual_accounts"); the agent "Annual accounts and tax" adds the missing years,
// makes tasks before accounts are due and asks the team whether the CT return is filed. The trial balance can open the client's book
// (Client books): the AI maps each line to the book's chart and a draft opening entry waits there to be checked and posted.
// Corporate tax figures are an estimate for the person filing, never a filing: the rules are below in one place (check them with the FTA).

/** UAE corporate tax rules used for the estimate (Federal Decree-Law 47 of 2022 and its decisions; owners to re-check with the FTA). */
export const CT = {
  free_band: 375000,           // AED of taxable income at 0%
  rate: 9,                     // % above the band
  sbr_revenue: 3000000,        // Small Business Relief: revenue up to AED 3m in the period ...
  sbr_last_period: "2026-12-31", // ... for periods ending on or before this date
  months_to_file: 9,           // the return and the tax are due within 9 months of the period's end
  first_start: "2023-06-01",   // CT applies to financial years starting on or after this date (earlier periods: not required)
};
/** AED per unit of currency. The dirham is pegged to the US dollar; other currencies get no estimate until a rate is set here. */
const AED_PER = { AED: 1, USD: 3.6725 };
const CT_STATUS = ["not-started", "figures-ready", "filed", "paid", "not-required"];
const CT_DONE = ["filed", "paid", "not-required"];
const STATUS = ["expected", "received", "reading", "read", "checked"];
const FIRM = { shortlist: "Shortlist", atc: "Africa Trade Connect", loosegravel360: "LooseGravel360", brickandmortarglobal: "Brick & Mortar Global" };
const TB_TYPES = ["asset", "liability", "equity", "income", "expense"];
const FIG_KEYS = ["revenue", "expenses", "profit", "total_assets", "total_liabilities", "equity", "cash"];
const PNL = new Set(["income", "cos", "expense"]);

const marks = (list) => list.map(() => "?").join(",") || "''";
const daysLeft = (kit, date) => (date ? Math.round((Date.parse(date) - Date.parse(kit.today)) / 864e5) : null);
const fmt = (n, cur = "AED") => `${cur} ${Number(n || 0).toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const num = (v) => (v == null || v === "" || !Number.isFinite(+v) ? null : +v);
const lastDay = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate(); // m is 1-12
/** Exactly `n` months after `date` (same day of the month, or the month's last day when it is shorter): 30 Jun + 9 = 30 Mar. */
function monthsAfter(date, n) {
  const [y, m, d] = date.split("-").map(Number), t = new Date(Date.UTC(y, m - 1 + n, 1)), yy = t.getUTCFullYear(), mm = t.getUTCMonth() + 1;
  return `${yy}-${String(mm).padStart(2, "0")}-${String(Math.min(d, lastDay(yy, mm))).padStart(2, "0")}`;
}
/** The CT return of a period ending `fy` is due exactly 9 months later (not at the month's end). */
export const ctDue = (fy) => monthsAfter(fy, CT.months_to_file);
/** The first day of the 12-month period ending `fy`. */
export const periodStart = (fy) => { const prev = fyEndIn(+fy.slice(0, 4) - 1, fy.slice(5)); return new Date(Date.parse(prev + "T00:00:00Z") + 864e5).toISOString().slice(0, 10); };
/** Whether corporate tax applies to the period ending `fy` (periods starting before 1 June 2023 are outside it). */
export const ctApplies = (fy) => periodStart(fy) >= CT.first_start;
/** The financial year end in year `y` for "MM-DD" (29 Feb becomes 28 Feb in other years). */
function fyEndIn(y, mmdd) {
  const [m, d] = mmdd.split("-").map(Number);
  return `${y}-${String(m).padStart(2, "0")}-${String(Math.min(d, lastDay(y, m))).padStart(2, "0")}`;
}
/** The latest financial year end on or before `date`. */
function lastFyEnd(date, mmdd) { const y = +date.slice(0, 4), e = fyEndIn(y, mmdd); return e <= date ? e : fyEndIn(y - 1, mmdd); }
const label = (fy) => `year ended ${new Date(fy + "T00:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" })}`;

function clientOf(kit, id, { system = false } = {}) {
  const c = kit.sql.all("SELECT * FROM clients WHERE id = ?", +id)[0];
  if (!c || (!system && !kit.mine.includes(c.entity))) kit.fail(404, "That client is not there any more");
  return c;
}
const profileOf = (kit, clientId) => kit.sql.all("SELECT * FROM client_tax WHERE client_id = ?", +clientId)[0] || null;
function cleanProfile(kit, body, before) {
  const out = {};
  if (body.fy_end !== undefined) {
    const v = String(body.fy_end || "").trim(), m = /^(\d{4}-)?(\d{2})-(\d{2})$/.exec(v);
    if (!m || +m[2] < 1 || +m[2] > 12 || +m[3] < 1 || +m[3] > lastDay(2024, +m[2])) kit.fail(400, "Give the financial year end as a date (e.g. 2025-12-31) or month-day (12-31)");
    out.fy_end = `${m[2]}-${m[3]}`;
  }
  if (body.accounts_days !== undefined) { const d = Math.round(+body.accounts_days); if (!(d >= 1 && d <= 730)) kit.fail(400, "Days for the accounts: 1 to 730"); out.accounts_days = d; }
  for (const k of ["audit_required", "ct_registered", "active"]) if (body[k] !== undefined) out[k] = [true, 1, "1", "true", "on", "yes"].includes(body[k]) ? 1 : 0;
  if (body.first_year !== undefined) { if (body.first_year && !kit.isDate(body.first_year)) kit.fail(400, "The first year to track is a date (its financial year end)"); out.first_year = body.first_year || null; }
  if (body.notes !== undefined) out.notes = body.notes ? String(body.notes).slice(0, 2000) : null;
  return { ...(before ? {} : { fy_end: "12-31", accounts_days: 180, audit_required: 0, ct_registered: 1, active: 1 }), ...out };
}
/** Creates or changes a client's tax profile, then adds any missing years and refreshes their deadlines. */
function saveProfile(kit, c, body = {}) {
  const before = profileOf(kit, c.id), set = cleanProfile(kit, body, before), t = kit.now();
  if (!before) {
    const cols = ["entity", "client_id", ...Object.keys(set), "created_at", "updated_at"];
    kit.sql.run(`INSERT INTO client_tax (${cols.join(", ")}) VALUES (${marks(cols)})`, c.entity, c.id, ...Object.values(set), t, t);
  } else if (Object.keys(set).length) kit.sql.run(`UPDATE client_tax SET ${Object.keys(set).map((k) => `${k} = ?`).join(", ")}, updated_at = ? WHERE id = ?`, ...Object.values(set), t, before.id);
  const p = profileOf(kit, c.id);
  kit.log(before ? "update" : "create", "client-tax", p.id, c.entity, before, p, "clients");
  if (before && (set.fy_end || set.accounts_days || set.audit_required !== undefined)) // later years follow the new settings; years already done keep theirs
    for (const r of kit.sql.all("SELECT * FROM annual_accounts WHERE client_id = ? AND status = 'expected'", c.id)) {
      if (set.fy_end && r.fy_end.slice(5) !== p.fy_end && !kit.sql.all("SELECT 1 FROM files WHERE ref_type = 'annual_accounts' AND ref_id = ?", r.id).length) {
        kit.sql.run("DELETE FROM annual_accounts WHERE id = ?", r.id); kit.sql.run("UPDATE dated_items SET status = 'closed', updated_at = ? WHERE ref_type = 'annual_accounts' AND ref_id = ? AND status = 'active'", t, r.id); continue;
      }
      kit.sql.run("UPDATE annual_accounts SET accounts_due = ?, audit_required = ?, updated_at = ? WHERE id = ?", kit.addDays(r.fy_end, p.accounts_days), p.audit_required, t, r.id);
    }
  ensureYears(kit, c, p);
  return p;
}
/** One row per financial year from the first year tracked (at most three back) to the latest year that has ended. */
function ensureYears(kit, c, p) {
  if (!p?.active || c.status === "closed") return [];
  const last = lastFyEnd(kit.today, p.fy_end), made = [];
  let y = +last.slice(0, 4) - 2;
  if (p.first_year) y = Math.max(y, +lastFyEnd(p.first_year, p.fy_end).slice(0, 4));
  else y = +last.slice(0, 4);
  for (; y <= +last.slice(0, 4); y++) {
    const fy = fyEndIn(y, p.fy_end);
    if (!kit.sql.all("SELECT 1 FROM annual_accounts WHERE client_id = ? AND fy_end = ?", c.id, fy).length) made.push(addYear(kit, c, p, fy));
  }
  for (const r of kit.sql.all("SELECT * FROM annual_accounts WHERE client_id = ?", c.id)) syncDates(kit, r, c, p);
  return made;
}
function addYear(kit, c, p, fy, extra = {}) {
  const t = kit.now();
  kit.sql.run("INSERT INTO annual_accounts (entity, client_id, fy_end, status, accounts_due, audit_required, ct_status, ct_due, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)",
    c.entity, c.id, fy, extra.status || "expected", kit.addDays(fy, p.accounts_days), p.audit_required, p.ct_registered && ctApplies(fy) ? "not-started" : "not-required", ctDue(fy), t, t);
  const r = kit.sql.all("SELECT * FROM annual_accounts WHERE id = last_insert_rowid()")[0];
  kit.log("create", "annual-accounts", r.id, c.entity, null, { client_id: c.id, fy_end: fy }, "clients");
  return r;
}
/** Keep one active dated item per (year, kind) in step with the year's state. */
function track(kit, r, kind, title, expires, open) {
  const cur = kit.sql.all("SELECT * FROM dated_items WHERE ref_type = 'annual_accounts' AND ref_id = ? AND kind = ? AND status = 'active' ORDER BY id DESC LIMIT 1", r.id, kind)[0];
  if (!open || !expires) { if (cur) kit.sql.run("UPDATE dated_items SET status = 'closed', updated_at = ? WHERE id = ?", kit.now(), cur.id); return; }
  if (!cur) return void kit.create("dated-items", { entity: r.entity, kind, title, expires, ref_type: "annual_accounts", ref_id: r.id });
  if (cur.expires !== expires || cur.title !== title) kit.sql.run("UPDATE dated_items SET expires = ?, title = ?, updated_at = ? WHERE id = ?", expires, title, kit.now(), cur.id);
}
function syncDates(kit, r, c, p) {
  c ||= clientOf(kit, r.client_id, { system: true }); p ||= profileOf(kit, r.client_id);
  const due = ctDue(r.fy_end), status = !ctApplies(r.fy_end) && r.ct_status === "not-started" ? "not-required" : r.ct_status; // rows made before the 21 Dec fix
  if (due !== r.ct_due || status !== r.ct_status) { kit.sql.run("UPDATE annual_accounts SET ct_due = ?, ct_status = ?, updated_at = ? WHERE id = ?", due, status, kit.now(), r.id); r = { ...r, ct_due: due, ct_status: status }; }
  const live = c.status !== "closed" && (p ? !!p.active : true);
  track(kit, r, "annual-accounts", `${r.audit_required ? "Audited annual accounts" : "Annual accounts"} due: ${c.name} (${label(r.fy_end)})`, r.accounts_due,
    live && (r.status === "expected" || (!!r.audit_required && !r.audited)));
  track(kit, r, "corporate-tax", `Corporate tax return due: ${c.name} (${label(r.fy_end)})`, r.ct_due, live && !CT_DONE.includes(r.ct_status));
}

/** AED revenue of one year's figures, or null when unknown. */
const revenueAed = (r) => { const f = r.figures || {}, rate = AED_PER[String(r.currency || "AED").toUpperCase()]; return f.revenue == null || !rate ? null : Math.round(f.revenue * rate * 100) / 100; };
/** The corporate tax estimate for one year (never a filing): AED figures, whether Small Business Relief could apply, tax above the band.
 *  `earlier` = the client's earlier years (figures, currency, fy_end): Small Business Relief needs every earlier CT period within AED 3m too. */
export function ctEstimate(r, earlier = []) {
  const f = r.figures || {}, rate = AED_PER[String(r.currency || "AED").toUpperCase()], notes = [];
  if (f.profit == null && f.revenue == null) return null;
  if (r.fy_end && !ctApplies(r.fy_end)) return { aed_rate: rate || null, sbr_possible: false, tax_estimate: 0, tax_without_relief: 0, not_required: true,
    notes: [`This period started on ${periodStart(r.fy_end)}, before corporate tax began (periods starting on or after 1 June 2023): no return or tax for it.`] };
  if (!rate) return { notes: [`No AED rate for ${r.currency}: add the AED figures by hand to see an estimate.`] };
  const revenue = f.revenue == null ? null : Math.round(f.revenue * rate * 100) / 100, profit = f.profit == null ? null : Math.round(f.profit * rate * 100) / 100;
  const prior = earlier.filter((e) => e.fy_end < r.fy_end && ctApplies(e.fy_end)), over = prior.filter((e) => (revenueAed(e) ?? 0) > CT.sbr_revenue), unknown = prior.filter((e) => revenueAed(e) == null);
  const sbr = revenue != null && revenue <= CT.sbr_revenue && r.fy_end <= CT.sbr_last_period && !over.length;
  if (over.length) notes.push(`Small Business Relief is not open: revenue was over AED ${CT.sbr_revenue.toLocaleString("en-GB")} in an earlier period (${over.map((e) => e.fy_end).join(", ")}).`);
  else if (sbr && unknown.length) notes.push(`Check the revenue of the earlier period${unknown.length === 1 ? "" : "s"} ending ${unknown.map((e) => e.fy_end).join(", ")}: relief needs every earlier period within AED ${CT.sbr_revenue.toLocaleString("en-GB")}.`);
  const taxable = profit == null ? null : Math.max(0, profit), tax = taxable == null ? null : Math.round(Math.max(0, taxable - CT.free_band) * CT.rate) / 100;
  if (rate !== 1) notes.push(`Converted at ${rate} AED per ${String(r.currency).toUpperCase()}.`);
  if (profit != null && profit < 0) notes.push("A loss: no tax for the year; the loss may be carried forward against later profits.");
  if (sbr) notes.push(`Revenue is within AED ${CT.sbr_revenue.toLocaleString("en-GB")}: Small Business Relief can be elected for this period (then no tax is due).`);
  notes.push("Accounting profit before tax adjustments (exempt income, non-deductible costs, reliefs). An estimate for the person filing, not a filing.");
  return { aed_rate: rate, revenue_aed: revenue, profit_aed: profit, sbr_possible: sbr, tax_estimate: sbr ? 0 : tax, tax_without_relief: tax, notes };
}
function shapeYear(kit, r) {
  const parse = (v, d) => (typeof v === "string" ? kit.parse(v, d) : v ?? d);
  const y = { ...r, figures: parse(r.figures, null), prior: parse(r.prior, null), tb: parse(r.tb, []), flags: parse(r.flags, []), label: label(r.fy_end),
    accounts_days_left: daysLeft(kit, r.accounts_due), ct_days_left: daysLeft(kit, r.ct_due) };
  y.ct_estimate = ctEstimate(y, earlierYears(kit, r));
  y.tb_totals = y.tb.length ? { debit: kit.round2(y.tb.reduce((n, l) => n + (l.debit || 0), 0)), credit: kit.round2(y.tb.reduce((n, l) => n + (l.credit || 0), 0)) } : null;
  return y;
}
/** The client's earlier years, for the Small Business Relief check. */
function earlierYears(kit, r) {
  return kit.sql.all("SELECT fy_end, figures, currency FROM annual_accounts WHERE client_id = ? AND fy_end < ?", r.client_id, r.fy_end).map((e) => ({ ...e, figures: kit.parse(e.figures, null) }));
}
/** Checks the Desk itself makes on the figures (the AI adds its own on how things are classified). */
function ownChecks(kit, cur, tb, cy) {
  const out = [], near = (a, b) => Math.abs(a - b) <= Math.max(1, Math.abs(a) * 0.0005);
  if (tb.length) {
    const d = tb.reduce((n, l) => n + (l.debit || 0), 0), cr = tb.reduce((n, l) => n + (l.credit || 0), 0);
    if (!near(d, cr)) out.push({ level: "check", text: `The trial balance does not balance: debits ${fmt(d, cy)}, credits ${fmt(cr, cy)}.` });
  }
  if (cur.total_assets != null && cur.total_liabilities != null && cur.equity != null && !near(cur.total_assets, cur.total_liabilities + cur.equity))
    out.push({ level: "check", text: `Assets (${fmt(cur.total_assets, cy)}) do not equal liabilities plus equity (${fmt(cur.total_liabilities + cur.equity, cy)}).` });
  if (cur.revenue != null && cur.expenses != null && cur.profit != null && !near(cur.revenue - cur.expenses, cur.profit))
    out.push({ level: "note", text: `Revenue less expenses (${fmt(cur.revenue - cur.expenses, cy)}) is not the profit shown (${fmt(cur.profit, cy)}): other income, tax or rounding may explain it.` });
  return out;
}

// ---------- the AI ----------
const nstr = { type: ["string", "null"] }, nnum = { type: ["number", "null"] }, nbool = { type: ["boolean", "null"] };
const FIG = { type: "object", additionalProperties: false, required: FIG_KEYS, properties: Object.fromEntries(FIG_KEYS.map((k) => [k, nnum])) };
const READ_SCHEMA = { type: "object", additionalProperties: false, required: ["company_name", "fy_end", "currency", "audited", "auditor", "current", "prior", "trial_balance", "flags", "summary"],
  properties: { company_name: nstr, fy_end: { ...nstr, description: "YYYY-MM-DD: the end of the financial year these statements cover" }, currency: { ...nstr, description: "ISO code, e.g. AED, USD" },
    audited: { ...nbool, description: "true only if an auditor's report or audit opinion is part of the documents" }, auditor: nstr,
    current: { ...FIG, description: "This year. revenue = total income; expenses = total expenses (positive); profit = profit (negative for a loss); equity = net assets / total equity; cash = cash and bank at year end" },
    prior: { ...FIG, description: "The comparative year shown next to it; all null if there is none" },
    trial_balance: { type: "array", description: "Every line of the trial balance if one is included (empty if not). Use the balances as shown.",
      items: { type: "object", additionalProperties: false, required: ["name", "type", "debit", "credit"], properties: { name: { type: "string" }, type: { type: "string", enum: TB_TYPES }, debit: { type: "number" }, credit: { type: "number" } } } },
    flags: { type: "array", description: "Things an accountant should look at: statements that do not agree with each other, items classified in an unusual place, missing statements. Plain English, one point each. Empty if nothing.",
      items: { type: "object", additionalProperties: false, required: ["level", "text"], properties: { level: { type: "string", enum: ["check", "note"] }, text: { type: "string" } } } },
    summary: { ...nstr, description: "Two plain sentences on the year: what the company earned and spent, and where it stands" } } };
const MAP_SCHEMA = { type: "object", additionalProperties: false, required: ["lines", "note"], properties: {
  lines: { type: "array", items: { type: "object", additionalProperties: false, required: ["index", "code"], properties: { index: { type: "integer" }, code: { type: "string" } } } }, note: nstr } };

const ai = {
  "annual.read": { area: "clients",
    build(kit, job) {
      const r = kit.sql.all("SELECT * FROM annual_accounts WHERE id = ?", +job.ref_id)[0] || kit.fail(400, "That year was removed");
      const c = clientOf(kit, r.client_id, { system: true }), files = kit.sql.all("SELECT blob_id, name FROM files WHERE ref_type = 'annual_accounts' AND ref_id = ? AND blob_id IS NOT NULL ORDER BY id", r.id);
      if (!files.length) kit.fail(400, "No files for this year");
      return { effort: "medium",
        system: "You read a company's annual financial statements (UAE free zone and mainland companies, IFRS or IFRS for SMEs) for its accountants. Read every statement given: income statement, balance sheet (statement of financial position), cash flows, changes in equity, trial balance, ledger. Copy figures exactly as shown; do not invent numbers: use null for anything not shown. Expenses are positive numbers; a loss is a negative profit. In flags, point out anything that does not agree between the statements or looks classified in an unusual place (for example owner withdrawals or capital movements shown under operating cash flows instead of financing). Never give tax advice.",
        content: [{ type: "text", text: `Client on our register: ${c.name}. We filed these as the ${label(r.fy_end)}. Files: ${files.map((f) => f.name).join(", ")}.` }, ...files.map((f) => ({ blob: f.blob_id }))],
        schema: READ_SCHEMA };
    },
    apply(kit, job, out) {
      const r = kit.sql.all("SELECT * FROM annual_accounts WHERE id = ?", +job.ref_id)[0]; if (!r) return { skipped: "year removed" };
      const fig = (o) => Object.fromEntries(FIG_KEYS.map((k) => [k, num(o?.[k])]));
      const cur = fig(out.current), prior = fig(out.prior), cy = String(out.currency || r.currency || "AED").toUpperCase().slice(0, 3);
      const tb = (Array.isArray(out.trial_balance) ? out.trial_balance : []).filter((l) => l && l.name && TB_TYPES.includes(l.type)).slice(0, 300)
        .map((l) => ({ name: String(l.name).slice(0, 120), type: l.type, debit: kit.round2(Math.abs(num(l.debit) || 0)), credit: kit.round2(Math.abs(num(l.credit) || 0)) }));
      const flags = [...ownChecks(kit, cur, tb, cy), ...(Array.isArray(out.flags) ? out.flags : []).filter((f) => f?.text).slice(0, 20).map((f) => ({ level: f.level === "check" ? "check" : "note", text: String(f.text).slice(0, 500) }))];
      if (out.fy_end && kit.isDate(out.fy_end) && out.fy_end !== r.fy_end) flags.unshift({ level: "check", text: `The statements say the year ends ${out.fy_end}; they are filed here under ${r.fy_end}.` });
      const c = clientOf(kit, r.client_id, { system: true });
      const set = { status: "read", currency: cy, figures: JSON.stringify(cur), prior: JSON.stringify(Object.values(prior).some((v) => v != null) ? prior : null), tb: JSON.stringify(tb), flags: JSON.stringify(flags),
        summary: out.summary ? String(out.summary).slice(0, 1000) : null, read_at: kit.now(), read_error: null,
        audited: r.audited || (out.audited === true ? 1 : 0), auditor: r.auditor || (out.auditor ? String(out.auditor).slice(0, 200) : null),
        ct_status: r.ct_status === "not-started" && (cur.profit != null || cur.revenue != null) ? "figures-ready" : r.ct_status, updated_at: kit.now() };
      kit.sql.run(`UPDATE annual_accounts SET ${Object.keys(set).map((k) => `${k} = ?`).join(", ")} WHERE id = ?`, ...Object.values(set), r.id);
      kit.sql.run("UPDATE files SET status = 'filed', updated_at = ? WHERE ref_type = 'annual_accounts' AND ref_id = ? AND status = 'reading'", kit.now(), r.id);
      const after = kit.sql.all("SELECT * FROM annual_accounts WHERE id = ?", r.id)[0];
      kit.log("read", "annual-accounts", r.id, r.entity, { status: r.status }, { status: "read", currency: cy, flags: flags.length }, "clients");
      syncDates(kit, after, c);
      return { year: r.id, flags: flags.length, client: c.name };
    } },
  "annual.to-books": { area: "books",
    build(kit, job) {
      const r = kit.sql.all("SELECT * FROM annual_accounts WHERE id = ?", +job.ref_id)[0] || kit.fail(400, "That year was removed");
      const b = kit.sql.all("SELECT * FROM book_clients WHERE id = ?", +job.input.book_id)[0] || kit.fail(400, "The book was removed");
      const tb = kit.parse(r.tb, []), chart = kit.sql.all("SELECT code, name, type FROM book_accounts WHERE book_id = ? AND is_group = 0 AND active = 1 ORDER BY code", b.id);
      return { effort: "low",
        system: "You map a company's trial balance lines to the heads of its book (an IFRS-based chart with UAE heads). For each line give the code of the one head it belongs to. Use only codes from the chart, and only heads of a matching nature (assets to asset heads, and so on). Owner's equity, capital contributions and current accounts go to the owners' heads; prior years' results to retained earnings.",
        content: [{ type: "text", text: `Chart (code name type):\n${chart.map((a) => `${a.code} ${a.name} (${a.type})`).join("\n")}\n\nTrial balance lines (index name type debit credit):\n${tb.map((l, i) => `${i} ${l.name} (${l.type}) ${l.debit} ${l.credit}`).join("\n")}` }],
        schema: MAP_SCHEMA };
    },
    apply(kit, job, out) {
      const r = kit.sql.all("SELECT * FROM annual_accounts WHERE id = ?", +job.ref_id)[0]; if (!r) return { skipped: "year removed" };
      const note = (text, extra = {}) => { kit.sql.run("UPDATE annual_accounts SET books_note = ?, book_journal_id = COALESCE(?, book_journal_id), updated_at = ? WHERE id = ?", text, extra.journal ?? null, kit.now(), r.id); return { note: text, ...extra }; };
      try { const j = openingEntry(kit, r, +job.input.book_id, out.lines || []); return note(`Draft opening entry made in Client books for ${kit.addDays(r.fy_end, 1)}: check it and post it.`, { journal: j.id }); }
      catch (e) { if (!e?.status) throw e; return note(`Not sent to the books: ${e.message}`); }
    } },
};
/** Opening balances for the day after the year end: balance-sheet heads as they stand, this year's results folded into retained earnings. */
function openingEntry(kit, r, bookId, mapping) {
  const b = kit.sql.all("SELECT * FROM book_clients WHERE id = ?", bookId)[0] || kit.fail(400, "The book was removed");
  const tb = kit.parse(r.tb, []), chart = kit.sql.all("SELECT * FROM book_accounts WHERE book_id = ? AND is_group = 0 AND active = 1", b.id), byCode = new Map(chart.map((a) => [a.code, a]));
  const retained = chart.find((a) => a.system === "retained") || kit.fail(400, "The book has no retained earnings head");
  const from = String(r.currency || b.currency).toUpperCase(), to = String(b.currency || "AED").toUpperCase();
  const rate = from === to ? 1 : to === "AED" && AED_PER[from] ? AED_PER[from] : kit.fail(400, `The accounts are in ${from} and the book in ${to}: no rate to convert`);
  const net = new Map(), missing = [];
  tb.forEach((l, i) => {
    const code = mapping.find((m) => m.index === i)?.code, acc = code && byCode.get(String(code));
    if (!acc) return void missing.push(l.name);
    const target = PNL.has(acc.type) ? retained : acc; // this year's income and costs close into retained earnings
    net.set(target.code, (net.get(target.code) || 0) + ((l.debit || 0) - (l.credit || 0)) * rate);
  });
  if (missing.length) kit.fail(400, `no head was found for: ${missing.slice(0, 5).join(", ")}${missing.length > 5 ? "…" : ""}`);
  const lines = [...net].map(([code, v]) => ({ account_code: code, v: kit.round2(v) })).filter((l) => l.v !== 0)
    .map((l) => ({ account_code: l.account_code, debit: l.v > 0 ? l.v : 0, credit: l.v < 0 ? -l.v : 0, vat_code: "OS", description: "Opening balance" }));
  const diff = kit.round2(lines.reduce((n, l) => n + l.debit - l.credit, 0));
  if (Math.abs(diff) > 1) kit.fail(400, `the trial balance is out by ${fmt(diff, to)}`);
  if (diff) { let re = lines.find((l) => l.account_code === retained.code); if (!re) lines.push(re = { account_code: retained.code, debit: 0, credit: 0, vat_code: "OS", description: "Rounding" });
    const v = kit.round2(re.debit - re.credit - diff); re.debit = v > 0 ? v : 0; re.credit = v < 0 ? -v : 0; }
  if (!lines.length) kit.fail(400, "the trial balance has no balances to carry forward");
  const j = kit.create("book-journals", { book_id: b.id, date: kit.addDays(r.fy_end, 1), memo: `Opening balances from the annual accounts, ${label(r.fy_end)}${rate !== 1 ? ` (converted at ${rate} ${to} per ${from})` : ""}`,
    reference: `AA-${r.fy_end}`, lines });
  kit.sql.run("UPDATE book_journals SET source = 'opening' WHERE id = ?", j.id);
  return j;
}

// ---------- files, reading and the year sheet ----------
function attach(kit, r, blobs, c) {
  const ids = [...new Set((Array.isArray(blobs) ? blobs : [blobs]).map(Number).filter(Boolean))];
  if (!ids.length) kit.fail(400, "Add at least one file");
  if (ids.length > 10) kit.fail(400, "Up to 10 files at a time");
  const files = ids.map((id) => {
    const meta = kit.blob.meta(id) || kit.fail(400, "A file was not uploaded");
    if (!kit.system && meta.created_by !== kit.user.id) kit.fail(400, "A file was not uploaded by you");
    if (kit.sql.all("SELECT 1 FROM files WHERE blob_id = ?", id).length) kit.fail(400, `${meta.name} is already filed`);
    return kit.create("files", { entity: c.entity, name: meta.name, blob_id: id, area: "clients", status: "reading", source: "annual-accounts", ref_type: "annual_accounts", ref_id: r.id,
      notes: `Annual accounts, ${label(r.fy_end)}` });
  });
  readYear(kit, r);
  return files;
}
function readYear(kit, r) {
  if (!kit.sql.all("SELECT 1 FROM files WHERE ref_type = 'annual_accounts' AND ref_id = ?", r.id).length) kit.fail(400, "Add the accounts first");
  kit.sql.run("UPDATE annual_accounts SET status = ?, updated_at = ? WHERE id = ?", kit.ai.on ? "reading" : "received", kit.now(), r.id);
  if (kit.ai.on) kit.ai.enqueue("annual.read", { entity: r.entity, input: {}, ref_type: "annual_accounts", ref_id: r.id });
  syncDates(kit, kit.sql.all("SELECT * FROM annual_accounts WHERE id = ?", r.id)[0]);
}
const yearFiles = (kit, id) => kit.sql.all("SELECT id, name, blob_id, status, created_at FROM files WHERE ref_type = 'annual_accounts' AND ref_id = ? ORDER BY id", id)
  .map((f) => ({ ...f, size: kit.blob.meta(f.blob_id)?.size ?? null, mime: kit.blob.meta(f.blob_id)?.mime ?? null }));
function sheet(kit, c) {
  const p = profileOf(kit, c.id), years = kit.sql.all("SELECT * FROM annual_accounts WHERE client_id = ? ORDER BY fy_end DESC", c.id).map((r) => ({ ...shapeYear(kit, r), files: yearFiles(kit, r.id) }));
  const shares = kit.sql.all("SELECT s.*, l.active AS link_active, l.expires AS link_expires FROM annual_shares s LEFT JOIN links l ON l.id = s.link_id WHERE s.client_id = ? ORDER BY s.id DESC", c.id)
    .map((s) => ({ ...s, years: kit.parse(s.years, []), open: !!(s.active && s.link_active && s.link_expires >= kit.today),
      opens_log: kit.sql.all("SELECT at, what FROM annual_share_opens WHERE share_id = ? ORDER BY id DESC LIMIT 20", s.id) }));
  const book = kit.has("books") ? kit.sql.all("SELECT id, name, currency, start_date FROM book_clients WHERE client_id = ?", c.id)[0] || null : null;
  return { client: { id: c.id, name: c.name, entity: c.entity, status: c.status, ct_no: c.ct_no ?? null }, profile: p, years, shares, book, rules: CT, can_books: kit.has("books") };
}

// ---------- the page a banker or auditor opens ----------
function publicShare(kit, link, req) {
  const gone = () => kit.fail(404, "This link is not valid any more. Please ask for a new one.");
  const s = (link.ref_type === "annual_share" && kit.sql.all("SELECT * FROM annual_shares WHERE id = ? AND entity = ?", link.ref_id, link.entity)[0]) || gone();
  if (!s.active) gone();
  const c = kit.sql.all("SELECT * FROM clients WHERE id = ?", s.client_id)[0] || gone();
  const ids = kit.parse(s.years, []).map(Number), years = ids.length ? kit.sql.all(`SELECT * FROM annual_accounts WHERE id IN (${marks(ids)}) AND client_id = ? ORDER BY fy_end DESC`, ...ids, c.id) : [];
  const seen = (what) => { const t = kit.now();
    kit.sql.run("INSERT INTO annual_share_opens (entity, share_id, at, what, created_at, updated_at) VALUES (?,?,?,?,?,?)", s.entity, s.id, t, String(what).slice(0, 200), t, t);
    kit.sql.run("UPDATE annual_shares SET opens = opens + 1, last_open = ?, updated_at = ? WHERE id = ?", t, t, s.id); };
  if (req.m !== "GET") kit.fail(405, "Not supported");
  if (req.q.file) {
    const f = kit.sql.all("SELECT * FROM files WHERE id = ? AND ref_type = 'annual_accounts'", +req.q.file)[0];
    if (!f || !years.some((y) => y.id === f.ref_id)) kit.fail(404, "That file is not part of this link");
    const got = kit.blob.get(f.blob_id) || kit.fail(404, "That file is no longer stored");
    seen(`Downloaded ${f.name}`);
    return { status: 200, data: null, binary: { bytes: got.bytes, mime: got.mime, name: got.name } };
  }
  seen("Opened the page");
  return kit.ok({ kind: "annual-share", firm: kit.setting(link.entity, "company.legal_name", FIRM[link.entity]) || FIRM[link.entity], brand: link.entity, client: c.name, for: s.name, expires: link.expires,
    years: years.map((y) => ({ label: label(y.fy_end), fy_end: y.fy_end, audited: !!y.audited, files: yearFiles(kit, y.id).map((f) => ({ id: f.id, name: f.name, size: f.size })) })) });
}

// ---------- routes ----------
const boss = (kit) => { if (!kit.can("owner", "manager")) kit.fail(403, "Only an owner or a manager can share accounts outside the firm"); };
const routes = {
  /** GET annual-sheet/<client>: the client's profile, years, files and shares. */
  "annual-sheet": (kit, req) => { const c = clientOf(kit, req.id || kit.fail(400, "Which client?")); return kit.ok(sheet(kit, c)); },
  /** GET annual-overview: deadlines across clients (scope), years with figures to check, clients not tracked yet. */
  "annual-overview": (kit) => {
    const sc = kit.scope, until = kit.addDays(kit.today, +120);
    const rows = kit.sql.all(`SELECT a.*, c.name AS client_name FROM annual_accounts a JOIN clients c ON c.id = a.client_id LEFT JOIN client_tax p ON p.client_id = a.client_id
      WHERE a.entity IN (${marks(sc)}) AND c.status <> 'closed' AND COALESCE(p.active, 1) = 1 ORDER BY a.fy_end DESC, c.name`, ...sc).map((r) => shapeYear(kit, r));
    const due = [];
    for (const r of rows) {
      if ((r.status === "expected" || (r.audit_required && !r.audited)) && r.accounts_due <= until) due.push({ kind: "accounts", year_id: r.id, client_id: r.client_id, client: r.client_name, what: r.audit_required && r.status !== "expected" ? "Audit" : "Annual accounts", fy_end: r.fy_end, due: r.accounts_due, days_left: r.accounts_days_left });
      if (!CT_DONE.includes(r.ct_status) && r.ct_due <= until) due.push({ kind: "ct", year_id: r.id, client_id: r.client_id, client: r.client_name, what: `Corporate tax return (${r.ct_status.replace(/-/g, " ")})`, fy_end: r.fy_end, due: r.ct_due, days_left: r.ct_days_left });
    }
    due.sort((a, b) => a.due.localeCompare(b.due));
    const untracked = kit.sql.all(`SELECT c.id, c.name, c.entity FROM clients c WHERE c.entity IN (${marks(sc)}) AND c.status IN ('onboarding', 'active') AND c.type <> 'individual'
      AND NOT EXISTS (SELECT 1 FROM client_tax p WHERE p.client_id = c.id) ORDER BY c.name`, ...sc);
    return kit.ok({ due, to_check: rows.filter((r) => r.status === "read" && r.flags.some((f) => f.level === "check")).map((r) => ({ year_id: r.id, client_id: r.client_id, client: r.client_name, label: r.label, flags: r.flags.length })),
      years: rows.length, filed: rows.filter((r) => kit.sql.all("SELECT 1 FROM files WHERE ref_type = 'annual_accounts' AND ref_id = ? LIMIT 1", r.id).length).length, untracked, rules: CT });
  },
  /** POST annual-profile/<client>: when the year ends, days for the accounts, audit, CT registration. */
  "annual-profile": (kit, req) => {
    if (req.m !== "POST") kit.fail(405, "Not supported");
    kit.canWrite(); const c = clientOf(kit, req.id || kit.fail(400, "Which client?"));
    return kit.ok({ profile: saveProfile(kit, c, req.body || {}), ...sheet(kit, c) });
  },
  /** POST annual-track { entity? }: start tracking every live company client not tracked yet (year end 31 December, 180 days). */
  "annual-track": (kit, req) => {
    if (req.m !== "POST") kit.fail(405, "Not supported");
    if (!kit.can("owner", "manager")) kit.fail(403, "Only an owner or a manager can start tracking every client at once");
    const sc = req.body?.entity ? [kit.entityOf(req.body.entity)] : kit.scope, made = [];
    for (const c of kit.sql.all(`SELECT * FROM clients c WHERE c.entity IN (${marks(sc)}) AND c.status IN ('onboarding', 'active') AND c.type <> 'individual' AND NOT EXISTS (SELECT 1 FROM client_tax p WHERE p.client_id = c.id)`, ...sc)) {
      saveProfile(kit, c, { fy_end: req.body?.fy_end || "12-31" }); made.push(c.name);
    }
    return kit.ok({ tracked: made.length, clients: made });
  },
  /** POST annual-add/<client> { fy_end, blobs: [ids], audited?, auditor? }: file a year's accounts (adds the year if it is new) and read them. */
  "annual-add": (kit, req) => {
    if (req.m !== "POST") kit.fail(405, "Not supported");
    kit.canWrite(); const c = clientOf(kit, req.id || kit.fail(400, "Which client?")), b = req.body || {};
    if (!kit.isDate(b.fy_end)) kit.fail(400, "Give the date the financial year ended");
    if (b.fy_end > kit.today) kit.fail(400, "That financial year has not ended yet");
    return kit.atomic(() => {
      const p = profileOf(kit, c.id) || saveProfile(kit, c, { fy_end: b.fy_end, first_year: b.fy_end });
      let r = kit.sql.all("SELECT * FROM annual_accounts WHERE client_id = ? AND fy_end = ?", c.id, b.fy_end)[0] || addYear(kit, c, p, b.fy_end, { status: "received" });
      if (b.audited !== undefined || b.auditor) { kit.sql.run("UPDATE annual_accounts SET audited = ?, auditor = COALESCE(?, auditor), updated_at = ? WHERE id = ?", b.audited ? 1 : 0, b.auditor || null, kit.now(), r.id); }
      const files = attach(kit, r, b.blobs, c);
      r = kit.sql.all("SELECT * FROM annual_accounts WHERE id = ?", r.id)[0];
      return kit.ok({ year: { ...shapeYear(kit, r), files: yearFiles(kit, r.id) }, filed: files.length, reading: kit.ai.on }, 201);
    });
  },
  /** POST annual-share/<client> { name, years: [ids], days } -> { path } (shown once); POST annual-share/<client>/stop { share_id }. */
  "annual-share": (kit, req) => {
    if (req.m !== "POST") kit.fail(405, "Not supported");
    boss(kit); const c = clientOf(kit, req.id || kit.fail(400, "Which client?")), b = req.body || {};
    if (req.sub === "stop") {
      const s = kit.sql.all("SELECT * FROM annual_shares WHERE id = ? AND client_id = ?", +b.share_id, c.id)[0] || kit.fail(404, "That link is not there");
      kit.sql.run("UPDATE annual_shares SET active = 0, updated_at = ? WHERE id = ?", kit.now(), s.id);
      if (s.link_id) kit.sql.run("UPDATE links SET active = 0 WHERE id = ?", s.link_id);
      kit.log("stop", "annual-shares", s.id, c.entity, { active: 1 }, { active: 0 }, "clients");
      return kit.ok({ stopped: s.id });
    }
    const name = String(b.name || "").trim().slice(0, 200) || kit.fail(400, "Say who it is for (e.g. the bank and the person)");
    const ids = [...new Set((Array.isArray(b.years) ? b.years : [b.years]).map(Number).filter(Boolean))];
    if (!ids.length) kit.fail(400, "Pick at least one year");
    const years = kit.sql.all(`SELECT id FROM annual_accounts WHERE id IN (${marks(ids)}) AND client_id = ?`, ...ids, c.id);
    if (years.length !== ids.length) kit.fail(400, "A chosen year is not this client's");
    if (years.some((y) => !kit.sql.all("SELECT 1 FROM files WHERE ref_type = 'annual_accounts' AND ref_id = ?", y.id).length)) kit.fail(400, "A chosen year has no files yet");
    const days = Math.max(1, Math.min(90, Math.round(+b.days || 30))), t = kit.now();
    return kit.atomic(() => {
      kit.sql.run("INSERT INTO annual_shares (entity, client_id, name, years, active, opens, created_by, created_at, updated_at) VALUES (?,?,?,?,1,0,?,?,?)", c.entity, c.id, name, JSON.stringify(ids), kit.user.id, t, t);
      const sid = kit.sql.all("SELECT last_insert_rowid() AS id")[0].id;
      const link = kit.link.create("annual-share", { entity: c.entity, ref_type: "annual_share", ref_id: sid, label: `Annual accounts of ${c.name} for ${name}`, days, max_uses: 500 });
      kit.sql.run("UPDATE annual_shares SET link_id = ?, expires = ? WHERE id = ?", link.id, kit.addDays(kit.today, days), sid);
      kit.log("share", "annual-shares", sid, c.entity, null, { client_id: c.id, name, years: ids, days }, "clients");
      return kit.ok({ share_id: sid, path: `/s/${link.token}`, expires: kit.addDays(kit.today, days) }, 201);
    });
  },
};

// ---------- the year as a register (changes from the screen and the chat) ----------
const resources = {
  "annual-accounts": { table: "annual_accounts", area: "clients", order: "fy_end DESC, id DESC",
    fields: ["entity", "client_id", "fy_end", "status", "audited", "auditor", "ct_status", "ct_filed_on", "ct_paid_on", "ct_reference", "notes"],
    required: ["client_id", "fy_end"], enums: { status: STATUS, ct_status: CT_STATUS }, dates: ["fy_end", "ct_filed_on", "ct_paid_on"], numbers: ["client_id"], bools: ["audited"],
    filters: ["client_id", "status", "ct_status"], search: ["auditor", "ct_reference", "notes"],
    prepare: (kit, row, before) => {
      if (!before) {
        const c = clientOf(kit, row.client_id); row.entity = c.entity;
        if (row.fy_end > kit.today) kit.fail(400, "That financial year has not ended yet");
        if (kit.sql.all("SELECT 1 FROM annual_accounts WHERE client_id = ? AND fy_end = ?", c.id, row.fy_end).length) kit.fail(409, "That year is already on file");
        const p = profileOf(kit, c.id) || saveProfile(kit, c, { fy_end: row.fy_end, first_year: row.fy_end });
        Object.assign(row, { status: "expected", accounts_due: kit.addDays(row.fy_end, p.accounts_days), audit_required: p.audit_required, ct_due: ctDue(row.fy_end), ct_status: row.ct_status || (p.ct_registered && ctApplies(row.fy_end) ? "not-started" : "not-required") });
        return;
      }
      if (row.client_id !== undefined && +row.client_id !== before.client_id) kit.fail(400, "A year stays with its client");
      if (row.fy_end !== undefined && row.fy_end !== before.fy_end) kit.fail(400, "The year end of a filed year does not change: add the right year and delete this one");
      if (row.status !== undefined && row.status !== before.status && !(["read", "checked"].includes(row.status) && ["read", "checked"].includes(before.status))) kit.fail(400, "Only a read year can be marked checked (or back to read)");
      if (row.ct_status === "filed" && !row.ct_filed_on && !before.ct_filed_on) row.ct_filed_on = kit.today;
      if (row.ct_status === "paid") { if (!row.ct_paid_on && !before.ct_paid_on) row.ct_paid_on = kit.today; if (!row.ct_filed_on && !before.ct_filed_on) row.ct_filed_on = kit.today; }
    },
    after: (kit, rec) => syncDates(kit, kit.sql.all("SELECT * FROM annual_accounts WHERE id = ?", rec.id)[0]),
    beforeDelete: (kit, r) => {
      if (!kit.can("owner", "manager")) kit.fail(403, "Only an owner or a manager can delete a year");
      for (const f of kit.sql.all("SELECT id FROM files WHERE ref_type = 'annual_accounts' AND ref_id = ?", r.id)) kit.remove("files", f.id);
      kit.sql.run("UPDATE dated_items SET status = 'closed', updated_at = ? WHERE ref_type = 'annual_accounts' AND ref_id = ? AND status = 'active'", kit.now(), r.id);
    },
    shape: (rec, kit) => ({ ...shapeYear(kit, rec), files: yearFiles(kit, rec.id) }),
    actions: {
      /** Add more files to this year (blob ids from /api/upload); they are read again together. */
      attach: (kit, r, body) => { kit.canWrite(); const c = clientOf(kit, r.client_id); attach(kit, r, body.blobs, c); return { record: kit.get("annual-accounts", r.id) }; },
      /** Read the files again. */
      read: (kit, r) => { kit.canWrite(); if (!kit.ai.on) kit.fail(503, "The AI is not switched on yet"); readYear(kit, r); return { record: kit.get("annual-accounts", r.id) }; },
      /** Open the client's book from this trial balance: the AI maps the lines, a draft opening entry waits in Client books. */
      "to-books": (kit, r) => {
        kit.need("books"); if (!kit.can("owner", "manager", "staff")) kit.fail(403, "Not allowed");
        if (!(Array.isArray(r.tb) ? r.tb : kit.parse(r.tb, [])).length) kit.fail(400, "No trial balance was read for this year");
        const b = kit.sql.all("SELECT * FROM book_clients WHERE client_id = ?", r.client_id)[0] || kit.fail(400, "Open books for this client first (Client books > New book)");
        if (r.book_journal_id && kit.sql.all("SELECT 1 FROM book_journals WHERE id = ?", r.book_journal_id).length) kit.fail(409, "An opening entry from this year is already in the books");
        if (!kit.ai.on) kit.fail(503, "The AI is not switched on yet");
        kit.ai.enqueue("annual.to-books", { entity: r.entity, input: { book_id: b.id }, ref_type: "annual_accounts", ref_id: r.id });
        kit.sql.run("UPDATE annual_accounts SET books_note = ?, updated_at = ? WHERE id = ?", `Matching the trial balance to the chart of ${b.name}…`, kit.now(), r.id);
        return { record: kit.get("annual-accounts", r.id) };
      },
    } },
};

// ---------- the agent: missing years, tasks before deadlines, and the corporate tax question ----------
const agents = [{ id: "annual-tax", name: "Annual accounts and tax", area: "clients",
  about: "Adds each tracked client's new financial year when it ends, adds a task 30 and 7 days before the annual accounts (or audit) are due, and from 60 days before the corporate tax return is due asks whether it is filed.",
  run(kit) {
    const out = [], live = kit.sql.all(`SELECT p.*, c.name, c.status AS client_status, c.owner_id FROM client_tax p JOIN clients c ON c.id = p.client_id WHERE p.active = 1 AND c.status <> 'closed' AND p.entity IN (${kit.marks})`, ...kit.mine);
    for (const p of live) {
      const c = clientOf(kit, p.client_id, { system: true }); ensureYears(kit, c, p);
      for (const r of kit.sql.all("SELECT * FROM annual_accounts WHERE client_id = ? ORDER BY fy_end", c.id)) {
        const band = (d) => (d < 0 ? "late" : d <= 7 ? 7 : d <= 30 ? 30 : d <= 60 ? 60 : null), aDays = daysLeft(kit, r.accounts_due), cDays = daysLeft(kit, r.ct_due);
        const needAcc = r.status === "expected", needAudit = !!r.audit_required && !r.audited && !needAcc, ab = band(aDays);
        if ((needAcc || needAudit) && ab && ab !== 60) {
          const what = needAcc ? `the ${r.audit_required ? "audited " : ""}annual accounts` : "the audit report";
          out.push({ entity: r.entity, kind: "task.create", dedupe: `annual-acc:${r.id}:${needAcc ? "acc" : "audit"}:${ab}`, quiet_days: 800,
            title: `${aDays < 0 ? "Late" : "Due soon"}: ${what} of ${c.name} (${label(r.fy_end)}), due ${r.accounts_due}`,
            payload: { title: `Get ${what} of ${c.name} for the ${label(r.fy_end)} (due ${r.accounts_due})`, due: aDays < 0 ? kit.today : kit.addDays(r.accounts_due, -7) < kit.today ? kit.today : kit.addDays(r.accounts_due, -7),
              owner_id: p.owner_id || undefined, ref_type: "client", ref_id: c.id } });
        }
        const cb = band(cDays);
        if (p.ct_registered && !CT_DONE.includes(r.ct_status) && cb) {
          const est = ctEstimate({ ...r, figures: kit.parse(r.figures, null) }, earlierYears(kit, r)), estText = est?.tax_estimate != null ? ` Estimate from the accounts: ${fmt(est.tax_estimate)}${est.sbr_possible ? " (Small Business Relief possible)" : ""}.` : r.status === "expected" ? " The accounts are not in yet." : "";
          out.push({ entity: r.entity, kind: "question", dedupe: `annual-ct:${r.id}:${cb}`, quiet_days: 800,
            title: `Has ${c.name} filed its corporate tax return for the ${label(r.fy_end)}? It is due ${r.ct_due}${cDays < 0 ? " (late)" : ""}.`,
            body: `Your answer updates the client's tax record.${estText}`,
            options: [{ label: "Yes, it is filed", do: { kind: "annual.ct", title: `Corporate tax return of ${c.name} filed (${label(r.fy_end)})`, payload: { id: r.id, ct_status: "filed" } } },
              { label: "Not yet: add a task", task: { title: `File the corporate tax return of ${c.name} for the ${label(r.fy_end)} (due ${r.ct_due})`, due: cDays < 0 || cDays <= 7 ? kit.today : kit.addDays(r.ct_due, -7), owner_id: p.owner_id || undefined, ref_type: "client", ref_id: c.id } },
              { label: "Not needed for this year", do: { kind: "annual.ct", title: `No corporate tax return needed for ${c.name} (${label(r.fy_end)})`, payload: { id: r.id, ct_status: "not-required" } } },
              { label: "Ask me again in a week", later: 7 }] });
        }
      }
    }
    return out;
  } }];

// ---------- steps the chat and the answers can take ----------
const yearFor = (kit, p) => {
  if (p.id) return kit.sql.all("SELECT * FROM annual_accounts WHERE id = ?", +p.id)[0] || kit.fail(400, "That year is not on file");
  const c = p.client_id ? clientOf(kit, p.client_id) : (() => { const all = kit.sql.all(`SELECT * FROM clients WHERE entity IN (${kit.marks}) AND LOWER(name) LIKE ?`, ...kit.mine, `%${String(p.client || "").toLowerCase().trim()}%`);
    return all.length === 1 ? all[0] : kit.fail(400, all.length ? "More than one client matches: give the client_id" : "No client matches that name"); })();
  const fy = p.fy_end && kit.isDate(p.fy_end) ? p.fy_end : kit.sql.all("SELECT fy_end FROM annual_accounts WHERE client_id = ? ORDER BY fy_end DESC LIMIT 1", c.id)[0]?.fy_end;
  return kit.sql.all("SELECT * FROM annual_accounts WHERE client_id = ? AND fy_end = ?", c.id, fy || "")[0] || kit.fail(400, "That year is not on file: set the client's financial year end first");
};
const executable = {
  "annual.ct": { area: "clients", auto: true, chat: true, label: "Record a client's corporate tax return",
    payload: "{ id (a year from /api/annual-accounts) or client_id / client (name) with fy_end (YYYY-MM-DD; default: the latest year), ct_status: not-started | figures-ready | filed | paid | not-required, ct_reference?, ct_filed_on?, ct_paid_on? }",
    run(kit, p) {
      const r = yearFor(kit, p); if (!CT_STATUS.includes(p.ct_status)) kit.fail(400, `ct_status is one of: ${CT_STATUS.join(", ")}`);
      const set = { ct_status: p.ct_status }; for (const k of ["ct_reference", "ct_filed_on", "ct_paid_on"]) if (p[k]) set[k] = p[k];
      kit.update("annual-accounts", r.id, set); return { resource: "annual-accounts", id: r.id };
    } },
  "annual.profile": { area: "clients", auto: true, chat: true, label: "Set a client's financial year end (annual accounts and tax deadlines)",
    payload: "{ client_id or client (name), fy_end (MM-DD or a date, default 12-31), accounts_days? (default 180), audit_required?, ct_registered? (default true), first_year? (a year end date) }",
    run(kit, p) {
      const c = p.client_id ? clientOf(kit, p.client_id) : (() => { const all = kit.sql.all(`SELECT * FROM clients WHERE entity IN (${kit.marks}) AND LOWER(name) LIKE ?`, ...kit.mine, `%${String(p.client || "").toLowerCase().trim()}%`);
        return all.length === 1 ? all[0] : kit.fail(400, all.length ? "More than one client matches: give the client_id" : "No client matches that name"); })();
      const { client_id, client, ...rest } = p; const prof = saveProfile(kit, c, rest); return { resource: "clients", id: c.id, profile: prof.id };
    } },
};

export default {
  id: "annual", label: "Annual accounts and tax", area: "clients",
  schema: `
CREATE TABLE IF NOT EXISTS client_tax (id INTEGER PRIMARY KEY AUTOINCREMENT, entity TEXT NOT NULL, client_id INTEGER NOT NULL UNIQUE, fy_end TEXT NOT NULL DEFAULT '12-31', first_year TEXT,
  accounts_days INTEGER NOT NULL DEFAULT 180, audit_required INTEGER NOT NULL DEFAULT 0, ct_registered INTEGER NOT NULL DEFAULT 1, active INTEGER NOT NULL DEFAULT 1, notes TEXT, created_at TEXT, updated_at TEXT);
CREATE TABLE IF NOT EXISTS annual_accounts (id INTEGER PRIMARY KEY AUTOINCREMENT, entity TEXT NOT NULL, client_id INTEGER NOT NULL, fy_end TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'expected',
  accounts_due TEXT, audit_required INTEGER NOT NULL DEFAULT 0, audited INTEGER NOT NULL DEFAULT 0, auditor TEXT, currency TEXT, figures TEXT, prior TEXT, tb TEXT, flags TEXT, summary TEXT,
  read_at TEXT, read_error TEXT, ct_status TEXT NOT NULL DEFAULT 'not-started', ct_due TEXT, ct_filed_on TEXT, ct_paid_on TEXT, ct_reference TEXT, book_journal_id INTEGER, books_note TEXT,
  notes TEXT, created_at TEXT, updated_at TEXT, UNIQUE (client_id, fy_end));
CREATE TABLE IF NOT EXISTS annual_shares (id INTEGER PRIMARY KEY AUTOINCREMENT, entity TEXT NOT NULL, client_id INTEGER NOT NULL, link_id INTEGER, name TEXT NOT NULL, years TEXT, expires TEXT,
  active INTEGER NOT NULL DEFAULT 1, opens INTEGER NOT NULL DEFAULT 0, last_open TEXT, created_by INTEGER, created_at TEXT, updated_at TEXT);
CREATE TABLE IF NOT EXISTS annual_share_opens (id INTEGER PRIMARY KEY AUTOINCREMENT, entity TEXT NOT NULL, share_id INTEGER NOT NULL, at TEXT NOT NULL, what TEXT, created_at TEXT, updated_at TEXT);
CREATE INDEX IF NOT EXISTS annual_client ON annual_accounts (client_id, fy_end);
CREATE INDEX IF NOT EXISTS annual_opens_share ON annual_share_opens (share_id, id);
`,
  resources, routes, ai, agents, executable,
  public: { "annual-share": publicShare },
  links: { "annual-shares": { table: "annual_shares", go: (r) => `#/clients/Clients?id=${r.client_id}`, name: (r) => `Accounts shared with ${r.name}` } },
  tiles(kit) {
    const sc = kit.scope, soon = kit.addDays(kit.today, 30);
    const n = kit.sql.all(`SELECT COUNT(*) AS n FROM dated_items WHERE status = 'active' AND ref_type = 'annual_accounts' AND expires <= ? AND entity IN (${marks(sc)})`, soon, ...sc)[0].n;
    if (!kit.sql.all(`SELECT 1 FROM client_tax WHERE entity IN (${marks(sc)}) LIMIT 1`, ...sc).length) return [];
    return [{ label: "Accounts and tax due in 30 days", value: n, hint: "annual accounts, audits, corporate tax returns", go: "#/clients/Accounts and tax", tone: n ? "gold" : "" }];
  },
  search(kit, term, like) {
    return kit.sql.all(`SELECT a.*, c.name AS client_name FROM annual_accounts a JOIN clients c ON c.id = a.client_id WHERE a.entity IN (${kit.marks}) AND (c.name LIKE ? OR a.ct_reference LIKE ? OR a.auditor LIKE ?) ORDER BY a.fy_end DESC LIMIT 6`, ...kit.mine, like, like, like)
      .map((r) => ({ type: "Annual accounts", title: `${r.client_name} · ${label(r.fy_end)}`, sub: `${r.status} · corporate tax ${r.ct_status.replace(/-/g, " ")}`, entity: r.entity, go: `#/clients/Clients?id=${r.client_id}` }));
  },
  seed(kit) {
    const c = kit.sql.all("SELECT * FROM clients WHERE entity = 'shortlist' AND status = 'active' ORDER BY id LIMIT 1")[0];
    if (c) saveProfile(kit, c, { fy_end: "12-31", accounts_days: 180, notes: "Sample: tracked for annual accounts and corporate tax." });
  },
  exportTables: ["client_tax", "annual_accounts", "annual_shares", "annual_share_opens"],
};
