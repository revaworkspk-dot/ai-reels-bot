// People (HR): staff records, leave, hiring, a light payroll register and staff documents. UAE labour-law aware, kept small.
// Pay is owners-only and lives in its own tables (employee_pay, payroll_runs) behind custom routes, so no amount is ever written to the
// shared history. Every figure the law would decide (leave, gratuity) is shown as an estimate with its rule spelled out.

const DAY = 864e5;
const utc = (d) => Date.parse(d + "T00:00:00Z");
const iso = (ms) => new Date(ms).toISOString().slice(0, 10);
const daysBetween = (a, b) => Math.round((utc(b) - utc(a)) / DAY);
const r2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);

export const LEAVE_RULE = "Annual leave (estimate): none in the first 6 months, 2 days for each finished month from 6 to 12 months, then 30 calendar days a year, building up day by day. " +
  "Annual leave is taken off the balance in calendar days (weekend days inside the leave count); the working-day figure is shown for planning. Sick, unpaid and other leave do not touch the balance.";
export const GRATUITY_RULE = "End-of-service estimate: 21 days of basic pay for each of the first 5 years, 30 days for each year after, pro rata, nothing under 1 year, never more than 2 years of basic pay. " +
  "One day is basic pay divided by 30. An estimate only: unpaid days, the contract and the final settlement can change it.";

/** Days from start to end (both counted) that are not weekend days. weekend = day numbers, 0 = Sunday … 6 = Saturday. */
export function workingDays(start, end, weekend = [6, 0]) {
  let n = 0;
  for (let t = utc(start); t <= utc(end); t += DAY) if (!weekend.includes(new Date(t).getUTCDay())) n++;
  return n;
}
/** Length of service: whole months, and years as a fraction (whole years plus days over 365). */
export function service(start, asOf) {
  if (!start || !asOf || asOf < start) return { months: 0, years: 0 };
  const [sy, sm, sd] = start.split("-").map(Number), [ay, am, ad] = asOf.split("-").map(Number);
  const months = (ay - sy) * 12 + (am - sm) - (ad < sd ? 1 : 0), whole = Math.floor(months / 12);
  return { months, years: whole + (utc(asOf) - Date.UTC(sy + whole, sm - 1, sd)) / DAY / 365 };
}
/** Annual leave built up so far, in calendar days (see LEAVE_RULE). */
export function leaveAccrued(start, asOf) {
  const s = service(start, asOf);
  return s.years >= 1 ? r2(30 * s.years) : s.months >= 6 ? 2 * s.months : 0;
}
/** End-of-service gratuity estimate (see GRATUITY_RULE). */
export function gratuity(basic, start, end) {
  const years = service(start, end).years, b = num(basic);
  if (years < 1 || b <= 0) return { years: r2(years), days: 0, amount: 0, capped: false };
  const days = 21 * Math.min(years, 5) + 30 * Math.max(0, years - 5), full = (b / 30) * days, cap = b * 24;
  return { years: r2(years), days: r2(days), amount: r2(Math.min(full, cap)), capped: full > cap };
}

const DOCS = { // staff documents that expire: kind -> columns on the employee
  passport: { no: "passport_no", exp: "passport_expiry", label: "Passport" },
  visa: { no: "visa_no", exp: "visa_expiry", label: "Residence visa" },
  "emirates-id": { no: "eid_no", exp: "eid_expiry", label: "Emirates ID" },
  "labour-card": { no: "labour_card_no", exp: "labour_card_expiry", label: "Labour card" },
  contract: { exp: "contract_end", label: "Employment contract" },
};
const DOC_KINDS = { passport: "passport", visa: "visa", emirates_id: "emirates-id", labour_card: "labour-card", labour_contract: "contract" };
const HIRING = { shortlist: "hiring", atc: "hiring-atc" };
const hiringPipe = (entity, name, prefix) => ({ entity, name, prefix, stages: ["Applied", "Screen", "Interview", "Offer", "Hired"], closed: ["Hired", "Rejected"], reason_for: ["Rejected"], won: "Hired",
  fields: ["role", "current_role", "experience_years", "skills", "fit_score", "fit_note", "expected_salary", "notice_period", "visa_status", "cv_summary"] });
const PLAYBOOKS = {
  onboarding: { name: "Staff onboarding", about: "A new joiner's first weeks: paperwork, visa, tools, probation.", steps: [
    { title: "Signed offer letter and labour contract on file", offset_days: 0, role: "HR" }, { title: "Collect passport copy, photo and certificates", offset_days: 0, role: "HR" },
    { title: "Start work permit and residence visa (or confirm current visa)", offset_days: 1, role: "PRO" }, { title: "Medical test and Emirates ID biometrics", offset_days: 7, role: "PRO" },
    { title: "Health insurance cover", offset_days: 7, role: "HR" }, { title: "Desk sign-in, email and tools", offset_days: 0, role: "Manager" },
    { title: "Salary account details and add to payroll", offset_days: 3, role: "Owner" }, { title: "First-week plan and introductions", offset_days: 1, role: "Manager" },
    { title: "One-month check-in", offset_days: 30, role: "Manager" }, { title: "Probation review (before the probation end date)", offset_days: 150, role: "Manager" }] },
  offboarding: { name: "Staff offboarding", about: "A leaver's last weeks: handover, final pay, visa cancellation.", steps: [
    { title: "Written resignation or notice on file", offset_days: 0, role: "HR" }, { title: "Handover plan for open work and clients", offset_days: 2, role: "Manager" },
    { title: "Final settlement: pay, unused leave, end-of-service gratuity", offset_days: 7, role: "Owner" }, { title: "Remove sign-ins, email and shared passwords", offset_days: 0, role: "Owner" },
    { title: "Return of laptop, phone, keys and cards", offset_days: 0, role: "Manager" }, { title: "Cancel work permit and residence visa", offset_days: 3, role: "PRO" },
    { title: "Experience letter and signed final-settlement receipt", offset_days: 7, role: "HR" }] },
};

// ---------- helpers ----------
const ownerOnly = (kit) => kit.can("owner") || kit.fail(403, "Only an owner can see or change pay");
const empById = (kit, id) => { const e = kit.sql.all("SELECT * FROM employees WHERE id = ?", +id)[0]; if (!e || !kit.mine.includes(e.entity)) kit.fail(404, "No such member of staff"); return e; };
const payOf = (kit, id) => kit.sql.all("SELECT * FROM employee_pay WHERE employee_id = ?", +id)[0] || null;
const weekendOf = (kit, entity) => { const w = kit.setting(entity, "hr.weekend", [6, 0]); return Array.isArray(w) ? w.map(Number) : [6, 0]; };
const marks = (list) => list.map(() => "?").join(",");
const managerUser = (kit, emp) => (emp.manager_id && kit.sql.all("SELECT user_id FROM employees WHERE id = ?", emp.manager_id)[0]?.user_id) || null;

function leaveBalance(kit, emp, asOf = kit.today) {
  const until = emp.end_date && emp.end_date < asOf ? emp.end_date : asOf;
  const accrued = emp.start_date ? leaveAccrued(emp.start_date, until) : 0;
  const taken = kit.sql.all("SELECT COALESCE(SUM(calendar_days), 0) AS n FROM leave_requests WHERE employee_id = ? AND type = 'annual' AND status = 'approved'", emp.id)[0].n;
  return { accrued, adjust: num(emp.leave_adjust), taken, balance: r2(accrued + num(emp.leave_adjust) - taken) };
}
function setPay(kit, emp, body) {
  const basic = Number(body.basic ?? body.basic_salary), allowances = Number(body.allowances || 0);
  if (!Number.isFinite(basic) || basic < 0 || !Number.isFinite(allowances) || allowances < 0) kit.fail(400, "Basic pay and allowances must be numbers, zero or more");
  const t = kit.now(), cur = String(body.currency || kit.setting(emp.entity, "company.currency", "AED")).slice(0, 8);
  kit.sql.run(`INSERT INTO employee_pay (entity, employee_id, basic, allowances, currency, created_at, updated_at) VALUES (?,?,?,?,?,?,?)
    ON CONFLICT (employee_id) DO UPDATE SET basic = excluded.basic, allowances = excluded.allowances, currency = excluded.currency, updated_at = excluded.updated_at`, emp.entity, emp.id, r2(basic), r2(allowances), cur, t, t);
  kit.log("pay", "employees", emp.id, emp.entity, null, { pay: "changed" }, "hr"); // the amounts stay out of the history on purpose
  return payOf(kit, emp.id);
}
/** Keep one line in the shared Expiries list for every staff document that has a date. Numbers stay in People. */
function syncDates(kit, emp) {
  for (const [kind, d] of Object.entries(DOCS)) {
    const want = emp.status === "left" ? null : emp[d.exp], title = `${d.label} · ${emp.name}`;
    const item = kit.sql.all("SELECT * FROM dated_items WHERE ref_type = 'employee' AND ref_id = ? AND kind = ? ORDER BY id DESC LIMIT 1", emp.id, kind)[0];
    if (want && !item) kit.create("dated-items", { entity: emp.entity, kind, title, expires: want, ref_type: "employee", ref_id: emp.id });
    else if (want && (item.expires !== want || item.title !== title)) kit.update("dated-items", item.id, { expires: want, title, ...(item.expires !== want ? { status: "active" } : {}) });
    else if (!want && item?.status === "active") kit.update("dated-items", item.id, { status: "closed" });
  }
}
function ensurePlaybook(kit, entity, which) {
  const def = PLAYBOOKS[which];
  return kit.sql.all("SELECT * FROM playbooks WHERE entity = ? AND name = ? AND area = 'hr' ORDER BY id LIMIT 1", entity, def.name)[0] || kit.create("playbooks", { entity, area: "hr", ...def });
}
/** A new joiner: the staff record (unless it exists) plus the onboarding checklist as dated tasks. */
function onboard(kit, p) {
  const emp = p.employee_id ? empById(kit, p.employee_id) : kit.create("employees", { entity: p.entity, name: p.name, role_title: p.role_title, department: p.department, start_date: p.start_date || kit.today,
    email: p.email, phone: p.phone, manager_id: p.manager_id, deal_id: p.deal_id, notes: p.notes });
  if (kit.sql.all("SELECT 1 FROM playbook_runs r JOIN playbooks p ON p.id = r.playbook_id WHERE r.ref_type = 'employee' AND r.ref_id = ? AND p.name = ?", emp.id, PLAYBOOKS.onboarding.name).length) kit.fail(409, "Onboarding was already started for this person");
  const run = kit.startPlaybook(ensurePlaybook(kit, emp.entity, "onboarding"), { ref_type: "employee", ref_id: emp.id, label: emp.name, start: emp.start_date > kit.today ? emp.start_date : kit.today, owner_id: managerUser(kit, emp) });
  return { employee: emp, run: run.run, tasks: run.tasks };
}
function canDecide(kit, emp) {
  if (kit.system) return false;
  if (kit.can("owner")) return true;
  if (emp.user_id === kit.user.id) return false; // nobody signs off their own leave
  return kit.can("manager") || (managerUser(kit, emp) === kit.user.id && kit.can("staff"));
}
function decideLeave(kit, rec, status, note) {
  const emp = kit.sql.all("SELECT * FROM employees WHERE id = ?", rec.employee_id)[0] || kit.fail(404, "That member of staff is no longer on record");
  if (status === "cancelled") {
    if (!["pending", "approved"].includes(rec.status)) kit.fail(409, "This request is already closed");
    if (!(rec.created_by === kit.user.id || emp.user_id === kit.user.id || canDecide(kit, emp))) kit.fail(403, "Only the person, their manager or an owner can cancel this");
  } else {
    if (rec.status !== "pending") kit.fail(409, "This request was already decided");
    if (!canDecide(kit, emp)) kit.fail(403, "Leave is decided by an owner or the person's manager, never by the person themselves");
  }
  const t = kit.now();
  kit.sql.run("UPDATE leave_requests SET status = ?, decided_by = ?, decided_at = ?, decision_note = ?, updated_at = ? WHERE id = ?", status, kit.user.id, t, note ? String(note).slice(0, 1000) : null, t, rec.id);
  kit.log(status === "approved" ? "approve" : status === "rejected" ? "reject" : "cancel", "leave-requests", rec.id, rec.entity, { status: rec.status }, { status, note: note || null }, "hr");
  return { record: shapeLeave(kit.sql.all("SELECT * FROM leave_requests WHERE id = ?", rec.id)[0], kit) };
}
const shapeLeave = (rec, kit) => { const emp = kit.sql.all("SELECT * FROM employees WHERE id = ?", rec.employee_id)[0];
  return { ...rec, employee_name: emp?.name || "(removed)", can_decide: !!emp && rec.status === "pending" && canDecide(kit, emp) }; };
function shapeEmployee(e, kit) {
  const until = e.end_date && e.end_date < kit.today ? e.end_date : kit.today;
  const out = { ...e, service_years: e.start_date ? r2(service(e.start_date, until).years) : null, leave: leaveBalance(kit, e), manager_name: e.manager_id ? kit.sql.all("SELECT name FROM employees WHERE id = ?", e.manager_id)[0]?.name || null : null };
  if (!kit.can("owner")) return out; // pay and anything worked out from it: owners only
  const pay = payOf(kit, e.id);
  return { ...out, basic_salary: pay?.basic ?? null, allowances: pay?.allowances ?? null, currency: pay?.currency || null,
    gratuity: pay && e.start_date ? { ...gratuity(pay.basic, e.start_date, e.end_date || kit.today), as_of: e.end_date || kit.today, estimate: true } : null };
}

// ---------- payroll register ----------
const shapeRun = (r, lines = true) => { if (!r) return r; const { lines: raw, ...rest } = r; return lines ? { ...rest, lines: JSON.parse(raw || "[]") } : rest; };
const totals = (lines) => ({ total_basic: r2(lines.reduce((n, l) => n + l.basic, 0)), total_allowances: r2(lines.reduce((n, l) => n + l.allowances, 0)),
  total_deductions: r2(lines.reduce((n, l) => n + l.deductions, 0)), total_net: r2(lines.reduce((n, l) => n + l.net, 0)) });
function saveRun(kit, id, lines, extra = {}) {
  const set = { lines: JSON.stringify(lines), ...totals(lines), ...extra, updated_at: kit.now() };
  kit.sql.run(`UPDATE payroll_runs SET ${Object.keys(set).map((k) => `${k} = ?`).join(", ")} WHERE id = ?`, ...Object.values(set), id);
  return shapeRun(kit.sql.all("SELECT * FROM payroll_runs WHERE id = ?", id)[0]);
}
/** A draft month for one entity: basic + allowances − deductions = net, one line per person with pay on record.
 *  Someone who joined or left during the month is paid for the days employed (calendar days of the month); one currency per run. */
function buildRun(kit, entity, month) {
  ownerOnly(kit); entity = kit.entityOf(entity);
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(String(month || ""))) kit.fail(400, "Month must look like 2027-01");
  if (kit.sql.all("SELECT 1 FROM payroll_runs WHERE entity = ? AND month = ?", entity, month).length) kit.fail(409, "That month already has a payroll run");
  const first = `${month}-01`, last = iso(Date.UTC(+month.slice(0, 4), +month.slice(5), 0));
  const staff = kit.sql.all(`SELECT e.*, p.basic, p.allowances, p.currency FROM employees e JOIN employee_pay p ON p.employee_id = e.id
    WHERE e.entity = ? AND (e.start_date IS NULL OR e.start_date <= ?) AND (e.end_date IS NULL OR e.end_date >= ?) AND (e.status != 'left' OR e.end_date >= ?) ORDER BY e.name`, entity, last, first, first);
  if (!staff.length) kit.fail(400, "Nobody in this entity has pay on record for that month. Add pay on each person's sheet first.");
  const home = kit.setting(entity, "company.currency", "AED") || "AED", curs = [...new Set(staff.map((e) => String(e.currency || home).toUpperCase()))];
  if (curs.length > 1) kit.fail(400, `Pay on record is in ${curs.join(" and ")} (${curs.map((c) => `${c}: ${staff.filter((e) => String(e.currency || home).toUpperCase() === c).map((e) => e.name).join(", ")}`).join("; ")}). A payroll run is in one currency: put everyone's pay in the same currency first.`);
  const monthDays = daysBetween(first, last) + 1;
  const lines = staff.map((e) => {
    const from = e.start_date && e.start_date > first ? e.start_date : first, to = e.end_date && e.end_date < last ? e.end_date : last, worked = Math.max(0, daysBetween(from, to) + 1), part = worked < monthDays;
    const basic = part ? r2(e.basic * worked / monthDays) : r2(e.basic), allowances = part ? r2(e.allowances * worked / monthDays) : r2(e.allowances);
    const unpaid = kit.sql.all("SELECT start_date, end_date FROM leave_requests WHERE employee_id = ? AND type = 'unpaid' AND status = 'approved' AND start_date <= ? AND end_date >= ?", e.id, last, first)
      .reduce((n, l) => n + daysBetween(l.start_date > first ? l.start_date : first, l.end_date < last ? l.end_date : last) + 1, 0);
    const owed = r2((e.basic / 30) * Math.min(unpaid, 30)), deductions = Math.min(owed, r2(basic + allowances));
    const note = [part && `${worked} of ${monthDays} days (${from > first ? `joined ${from}` : ""}${from > first && to < last ? ", " : ""}${to < last ? `last day ${to}` : ""})`,
      unpaid && `${unpaid} unpaid leave day${unpaid > 1 ? "s" : ""}`, deductions < owed && `deduction capped at the month's pay (${r2(owed)} worked out)`].filter(Boolean).join("; ");
    return { employee_id: e.id, name: e.name, role_title: e.role_title || "", basic, allowances, days: worked, unpaid_days: unpaid, deductions, note, net: r2(basic + allowances - deductions) };
  });
  const t = kit.now(), tt = totals(lines);
  kit.sql.run("INSERT INTO payroll_runs (entity, month, status, lines, total_basic, total_allowances, total_deductions, total_net, currency, created_by, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)",
    entity, month, "draft", JSON.stringify(lines), tt.total_basic, tt.total_allowances, tt.total_deductions, tt.total_net, curs[0], kit.user.id, t, t);
  const run = shapeRun(kit.sql.all("SELECT * FROM payroll_runs WHERE id = last_insert_rowid()")[0]);
  kit.log("create", "payroll", run.id, entity, null, { month, status: "draft", people: lines.length }, "hr");
  return run;
}
const cell = (v) => { let s = v == null ? "" : String(v); if (typeof v !== "number" && /^[=+\-@\t\r]/.test(s)) s = "'" + s; return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
export const payrollCsv = (run) => [["Employee", "Role", "Basic", "Allowances", "Deductions", "Net", "Note"], ...run.lines.map((l) => [l.name, l.role_title, l.basic, l.allowances, l.deductions, l.net, l.note]),
  ["Total", "", run.total_basic, run.total_allowances, run.total_deductions, run.total_net, `${run.month} · ${run.status} · ${run.currency}`]].map((r) => r.map(cell).join(",")).join("\n") + "\n";

function payrollRoute(kit, { m, id, sub, body }) {
  ownerOnly(kit);
  const one = () => { const r = kit.sql.all("SELECT * FROM payroll_runs WHERE id = ?", +id)[0]; if (!r || !kit.mine.includes(r.entity)) kit.fail(404, "No such payroll run"); return shapeRun(r); };
  const step = (run, from, status, extra) => { if (run.status !== from) kit.fail(409, `Only a run that is "${from}" can become "${status}"`);
    kit.log(status === "approved" ? "approve" : status, "payroll", run.id, run.entity, { status: from }, { status }, "hr"); return kit.ok({ run: saveRun(kit, run.id, run.lines, { status, ...extra }) }); };
  if (m === "GET" && !id) return kit.ok({ runs: kit.sql.all(`SELECT * FROM payroll_runs WHERE entity IN (${marks(kit.scope)}) ORDER BY month DESC, entity LIMIT 120`, ...kit.scope).map((r) => shapeRun(r, false)), note: GRATUITY_RULE });
  if (m === "GET" && sub === "csv") { const run = one(); kit.log("export", "payroll", run.id, run.entity, null, { month: run.month }, "hr");
    return { status: 200, data: null, binary: { bytes: new TextEncoder().encode(payrollCsv(run)), mime: "text/csv", name: `payroll-${run.entity}-${run.month}.csv` } }; }
  if (m === "GET") return kit.ok({ run: one() });
  if (m === "POST" && !id) return kit.ok({ run: buildRun(kit, body.entity, body.month || kit.today.slice(0, 7)) }, 201);
  if (m === "PATCH" && id) {
    const run = one(); if (run.status !== "draft") kit.fail(409, "Only a draft can be changed");
    for (const ch of Array.isArray(body.lines) ? body.lines : []) {
      const l = run.lines.find((x) => x.employee_id === +ch.employee_id); if (!l) continue;
      if (ch.deductions !== undefined) { const d = Number(ch.deductions); if (!Number.isFinite(d) || d < 0) kit.fail(400, "Deductions must be a number, zero or more");
        if (r2(d) > r2(l.basic + l.allowances)) kit.fail(400, `Deductions for ${l.name} (${r2(d)}) are more than the month's pay (${r2(l.basic + l.allowances)}): net pay cannot go below zero. Record the rest as owed separately.`); l.deductions = r2(d); }
      if (ch.note !== undefined) l.note = String(ch.note || "").slice(0, 300);
      l.net = r2(l.basic + l.allowances - l.deductions);
    }
    kit.log("update", "payroll", run.id, run.entity, null, { month: run.month, status: run.status }, "hr");
    return kit.ok({ run: saveRun(kit, run.id, run.lines, body.notes !== undefined ? { notes: String(body.notes || "").slice(0, 2000) || null } : {}) });
  }
  if (m === "POST" && sub === "approve") return step(one(), "draft", "approved", { approved_by: kit.user.id, approved_at: kit.now() });
  if (m === "POST" && sub === "paid") return step(one(), "approved", "paid", { paid_at: isDateStr(body.paid_at) ? body.paid_at : kit.today });
  if (m === "DELETE" && id) { const run = one(); if (run.status !== "draft") kit.fail(409, "Only a draft can be removed");
    kit.sql.run("DELETE FROM payroll_runs WHERE id = ?", run.id); kit.log("delete", "payroll", run.id, run.entity, { month: run.month }, null, "hr"); return kit.ok({ deleted: true }); }
  kit.fail(405, "Not supported");
}
const isDateStr = (v) => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v));

// ---------- the People agent's daily round ----------
/** Staff marked "leaving" become "left" once their last day has passed (their document dates then leave Expiries). */
export function settleLeavers(kit, today = kit.today) {
  for (const e of kit.sql.all("SELECT * FROM employees WHERE status = 'leaving' AND end_date IS NOT NULL AND end_date < ?", today)) {
    kit.sql.run("UPDATE employees SET status = 'left', updated_at = ? WHERE id = ?", kit.now(), e.id);
    kit.log("update", "employees", e.id, e.entity, { status: "leaving" }, { status: "left", why: `last day ${e.end_date} has passed` }, "hr");
    syncDates(kit, { ...e, status: "left" });
  }
}
/** "Renewed" (or a new date) on a staff document's Expiries line writes the employee record, so the People agent stops chasing it. */
function onDated(kit, item, before) {
  const d = item.ref_type === "employee" && DOCS[item.kind]; if (!d) return;
  const emp = kit.sql.all("SELECT * FROM employees WHERE id = ?", +item.ref_id)[0]; if (!emp) return;
  let want;
  if (item.expires !== before.expires && item.expires !== emp[d.exp]) want = item.expires; // a new date typed on the line
  else if (item.status === "renewed" && before.status !== "renewed" && emp[d.exp] === item.expires) want = null; // renewed, new date not known yet
  else return;
  const notes = want === null ? [emp.notes, `${d.label} renewed (marked ${kit.today}): add the new expiry date.`].filter(Boolean).join("\n") : emp.notes;
  kit.sql.run(`UPDATE employees SET ${d.exp} = ?, notes = ?, updated_at = ? WHERE id = ?`, want, notes, kit.now(), emp.id);
  kit.log("update", "employees", emp.id, emp.entity, { [d.exp]: emp[d.exp] }, { [d.exp]: want, from: "Expiries" }, "hr");
}
function nextDay(date, today) { // the next time this month-and-day comes round, today included
  const on = (y) => { const d = `${y}-${date.slice(5)}`; return iso(Date.UTC(y, +date.slice(5, 7) - 1, +date.slice(8))) === d ? d : `${y}-02-28`; };
  const y = +today.slice(0, 4), d = on(y);
  return d >= today ? d : on(y + 1);
}
/** What the People agent would raise on a given day. Kept as a plain function so the calendar rules can be tested. */
export function peopleRound(kit, today = kit.today) {
  settleLeavers(kit, today);
  const out = [], left = (d) => daysBetween(today, d);
  const task = (emp, title, due, dedupe, notes, quiet_days = 400) => out.push({ entity: emp.entity, kind: "task.create", title, body: notes,
    payload: { title, due, ref_type: "employee", ref_id: emp.id, owner_id: managerUser(kit, emp) || undefined, notes }, dedupe, quiet_days });
  for (const e of kit.sql.all("SELECT * FROM employees WHERE status != 'left' ORDER BY id")) {
    for (const [kind, d] of Object.entries(DOCS)) { // 60, 30 and 7 days before a staff document runs out
      const exp = e[d.exp]; if (!exp || left(exp) > 60) continue;
      const n = left(exp), mark = n <= 7 ? 7 : n <= 30 ? 30 : 60;
      task(e, `${n < 0 ? "Expired" : "Renew"}: ${d.label.toLowerCase()} of ${e.name} (${n < 0 ? "ran out" : "runs out"} ${exp})`, n > 14 ? kit.addDays(exp, -14) : today, `hr:doc:${e.id}:${kind}:${exp}:${mark}`,
        `${d.label} ${n < 0 ? `expired ${-n} day(s) ago` : `expires in ${n} day(s)`}. Start the renewal and drop the new document in the Inbox.`);
    }
    if (e.probation_end && left(e.probation_end) >= 0 && left(e.probation_end) <= 14)
      task(e, `Probation review: ${e.name} (ends ${e.probation_end})`, kit.addDays(e.probation_end, -3) > today ? kit.addDays(e.probation_end, -3) : today, `hr:probation:${e.id}:${e.probation_end}`,
        "Decide before the probation end date: confirm, or end with the written notice the contract requires.");
    if (e.start_date && e.start_date < today) { const d = nextDay(e.start_date, today), years = +d.slice(0, 4) - +e.start_date.slice(0, 4);
      if (left(d) <= 7 && years >= 1) task(e, `Work anniversary: ${e.name}, ${years} year${years > 1 ? "s" : ""} on ${d}`, d, `hr:anniversary:${e.id}:${d}`, "A note or a small thank-you goes a long way."); }
    if (e.date_of_birth) { const d = nextDay(e.date_of_birth, today); if (left(d) <= 7) task(e, `Birthday: ${e.name} on ${d}`, d, `hr:birthday:${e.id}:${d}`, "Birthday coming up."); }
  }
  const since = new Date(utc(today) - 2 * DAY).toISOString(); // leave waiting more than two days
  for (const l of kit.sql.all("SELECT l.*, e.name FROM leave_requests l JOIN employees e ON e.id = l.employee_id WHERE l.status = 'pending' AND l.created_at < ? ORDER BY l.id", since))
    out.push({ entity: l.entity, kind: "leave.approve", title: `Leave waiting for a decision: ${l.name}, ${l.days} working day(s) ${l.type} from ${l.start_date}`,
      body: `Asked ${l.created_at.slice(0, 10)}. ${l.start_date} to ${l.end_date}${l.reason ? `. Reason: ${l.reason}` : ""}. Approving here approves the leave; to refuse it, use Reject on the Leave tab.`,
      payload: { leave_id: l.id }, dedupe: `hr:leave:${l.id}`, quiet_days: 3 });
  if (+today.slice(8) >= 25) { const month = today.slice(0, 7); // payroll reminder from the 25th
    for (const r of kit.sql.all("SELECT e.entity, COUNT(*) AS n FROM employees e JOIN employee_pay p ON p.employee_id = e.id WHERE e.status != 'left' GROUP BY e.entity")) {
      if (kit.sql.all("SELECT 1 FROM payroll_runs WHERE entity = ? AND month = ?", r.entity, month).length) continue;
      out.push({ entity: r.entity, kind: "payroll.run", title: `Prepare the ${month} payroll (${r.n} ${r.n > 1 ? "people" : "person"})`, body: "Approving this (owners only) prepares a draft register for the month. Nothing is paid from the Desk: check the draft, approve it, pay from the bank, then mark it paid.",
        payload: { month }, dedupe: `hr:payroll:${r.entity}:${month}`, quiet_days: 40 });
    }
  }
  return out;
}

// ---------- reading staff documents and CVs ----------
const words = (s) => String(s || "").toLowerCase().replace(/[^\p{L}\p{N} ]/gu, " ").split(/\s+/).filter(Boolean);
const sameName = (a, b) => { const x = words(a), y = words(b); return x.length > 1 && y.length > 1 && (x.every((w) => y.includes(w)) || y.every((w) => x.includes(w))); };
const str = { type: ["string", "null"] }, nmb = { type: ["number", "null"] };
const openRoles = (kit, entity) => kit.sql.all("SELECT * FROM hr_openings WHERE entity = ? AND status = 'open' ORDER BY id", entity);

export default {
  id: "hr", label: "People", area: "hr",
  schema: `
CREATE TABLE IF NOT EXISTS employees (id INTEGER PRIMARY KEY AUTOINCREMENT, entity TEXT NOT NULL, name TEXT NOT NULL, role_title TEXT, department TEXT, start_date TEXT,
  contract_type TEXT NOT NULL DEFAULT 'limited', contract_end TEXT, probation_end TEXT, user_id INTEGER, manager_id INTEGER, status TEXT NOT NULL DEFAULT 'active', end_date TEXT,
  date_of_birth TEXT, nationality TEXT, email TEXT, phone TEXT, passport_no TEXT, passport_expiry TEXT, visa_no TEXT, visa_expiry TEXT, eid_no TEXT, eid_expiry TEXT,
  labour_card_no TEXT, labour_card_expiry TEXT, leave_adjust REAL NOT NULL DEFAULT 0, deal_id INTEGER, notes TEXT, created_at TEXT, updated_at TEXT);
CREATE TABLE IF NOT EXISTS employee_pay (id INTEGER PRIMARY KEY AUTOINCREMENT, entity TEXT NOT NULL, employee_id INTEGER NOT NULL UNIQUE, basic REAL NOT NULL DEFAULT 0,
  allowances REAL NOT NULL DEFAULT 0, currency TEXT, created_at TEXT, updated_at TEXT);
CREATE TABLE IF NOT EXISTS leave_requests (id INTEGER PRIMARY KEY AUTOINCREMENT, entity TEXT NOT NULL, employee_id INTEGER NOT NULL, type TEXT NOT NULL DEFAULT 'annual', start_date TEXT NOT NULL,
  end_date TEXT NOT NULL, days REAL NOT NULL DEFAULT 0, calendar_days REAL NOT NULL DEFAULT 0, status TEXT NOT NULL DEFAULT 'pending', reason TEXT, decided_by INTEGER, decided_at TEXT,
  decision_note TEXT, created_by INTEGER, created_at TEXT, updated_at TEXT);
CREATE TABLE IF NOT EXISTS payroll_runs (id INTEGER PRIMARY KEY AUTOINCREMENT, entity TEXT NOT NULL, month TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'draft', lines TEXT NOT NULL DEFAULT '[]',
  total_basic REAL, total_allowances REAL, total_deductions REAL, total_net REAL, currency TEXT, approved_by INTEGER, approved_at TEXT, paid_at TEXT, notes TEXT, created_by INTEGER, created_at TEXT, updated_at TEXT);
CREATE TABLE IF NOT EXISTS hr_openings (id INTEGER PRIMARY KEY AUTOINCREMENT, entity TEXT NOT NULL, title TEXT NOT NULL, department TEXT, about TEXT, status TEXT NOT NULL DEFAULT 'open', created_at TEXT, updated_at TEXT);
CREATE UNIQUE INDEX IF NOT EXISTS payroll_month ON payroll_runs (entity, month);
CREATE INDEX IF NOT EXISTS leave_employee ON leave_requests (employee_id, status);
CREATE INDEX IF NOT EXISTS employees_status ON employees (entity, status);`,

  resources: {
    employees: { fields: ["entity", "name", "role_title", "department", "start_date", "contract_type", "contract_end", "probation_end", "user_id", "manager_id", "status", "end_date", "date_of_birth", "nationality",
        "email", "phone", "passport_no", "passport_expiry", "visa_no", "visa_expiry", "eid_no", "eid_expiry", "labour_card_no", "labour_card_expiry", "leave_adjust", "deal_id", "notes"],
      required: ["name"], order: "status, name", write: ["owner", "manager"], remove: ["owner"], enums: { contract_type: ["limited", "unlimited"], status: ["active", "leaving", "left"] },
      redact: ["passport_no", "visa_no", "eid_no", "labour_card_no", "date_of_birth"], // ID numbers stay out of the history
      dates: ["start_date", "contract_end", "probation_end", "end_date", "date_of_birth", "passport_expiry", "visa_expiry", "eid_expiry", "labour_card_expiry"], numbers: ["user_id", "manager_id", "leave_adjust", "deal_id"],
      filters: ["status", "department", "manager_id", "user_id"], search: ["name", "role_title", "email"],
      prepare(kit, row, before) {
        if (!before && row.start_date && !row.probation_end) row.probation_end = kit.addDays(row.start_date, 180); // the longest probation the law allows: six months
        if (row.manager_id != null) { const m = kit.sql.all("SELECT * FROM employees WHERE id = ?", row.manager_id)[0];
          if (!m || !kit.mine.includes(m.entity) || m.id === before?.id) kit.fail(400, "Choose another member of staff as the manager"); }
        if (row.user_id != null) { if (!kit.sql.all("SELECT 1 FROM users WHERE id = ? AND role != 'agent'", row.user_id).length) kit.fail(400, "That Desk sign-in does not exist");
          if (kit.sql.all("SELECT 1 FROM employees WHERE user_id = ? AND id != ?", row.user_id, before?.id ?? 0).length) kit.fail(409, "That Desk sign-in is already linked to someone else"); }
        if ((row.end_date ?? before?.end_date) && (row.start_date ?? before?.start_date) > (row.end_date ?? before?.end_date)) kit.fail(400, "The last day cannot be before the start date");
      },
      after: (kit, rec) => syncDates(kit, rec),
      beforeDelete(kit, rec) { kit.sql.run("DELETE FROM employee_pay WHERE employee_id = ?", rec.id); kit.sql.run("DELETE FROM leave_requests WHERE employee_id = ?", rec.id);
        kit.sql.run("UPDATE dated_items SET status = 'closed' WHERE ref_type = 'employee' AND ref_id = ? AND status = 'active'", rec.id); },
      shape: shapeEmployee,
      actions: {
        onboard: (kit, rec) => { kit.canWrite(["owner", "manager"]); const o = onboard(kit, { employee_id: rec.id }); return { run: o.run, tasks: o.tasks }; },
        offboard(kit, rec, body) {
          kit.canWrite(["owner", "manager"]);
          const last = isDateStr(body.last_day) ? body.last_day : kit.fail(400, "The last working day is needed (YYYY-MM-DD)");
          const record = kit.update("employees", rec.id, { status: last < kit.today ? "left" : "leaving", end_date: last, notes: [rec.notes, body.reason && `Leaving: ${String(body.reason).slice(0, 500)}`].filter(Boolean).join("\n") || undefined });
          const run = kit.startPlaybook(ensurePlaybook(kit, rec.entity, "offboarding"), { ref_type: "employee", ref_id: rec.id, label: rec.name, start: kit.today, owner_id: managerUser(kit, rec) });
          return { record, run: run.run, tasks: run.tasks };
        },
      } },
    "leave-requests": { table: "leave_requests", fields: ["entity", "employee_id", "type", "start_date", "end_date", "reason"], required: ["employee_id", "start_date", "end_date"], order: "start_date DESC, id DESC",
      remove: ["owner"], enums: { type: ["annual", "sick", "unpaid", "other"] }, dates: ["start_date", "end_date"], numbers: ["employee_id"], filters: ["status", "employee_id", "type"], defaults: { type: "annual" },
      prepare(kit, row, before) {
        if (before && before.status !== "pending") kit.fail(409, "Only a request that is still waiting can be changed");
        if (before) delete row.employee_id;
        const cur = { ...(before || {}), ...row }, emp = kit.sql.all("SELECT * FROM employees WHERE id = ?", +cur.employee_id || 0)[0];
        if (!emp || !kit.mine.includes(emp.entity)) kit.fail(400, "Choose a member of staff");
        if (!cur.start_date || !cur.end_date) kit.fail(400, "The first and last day of the leave are needed");
        if (cur.end_date < cur.start_date) kit.fail(400, "The last day cannot be before the first day");
        if (!before) { row.entity = emp.entity; row.created_by = kit.user.id; }
        row.days = workingDays(cur.start_date, cur.end_date, weekendOf(kit, emp.entity)); row.calendar_days = daysBetween(cur.start_date, cur.end_date) + 1;
        if (!row.days) kit.fail(400, "Those dates are all weekend days");
        if (row.calendar_days > 366) kit.fail(400, "One request can cover a year at most");
        if (kit.sql.all("SELECT 1 FROM leave_requests WHERE employee_id = ? AND status IN ('pending','approved') AND start_date <= ? AND end_date >= ? AND id != ?", emp.id, cur.end_date, cur.start_date, before?.id ?? 0).length)
          kit.fail(409, "This person already has leave asked for or approved on those dates");
      },
      shape: shapeLeave,
      actions: { approve: (kit, rec, body) => decideLeave(kit, rec, "approved", body.note), reject: (kit, rec, body) => decideLeave(kit, rec, "rejected", body.note), cancel: (kit, rec, body) => decideLeave(kit, rec, "cancelled", body.note) } },
    openings: { table: "hr_openings", fields: ["entity", "title", "department", "about", "status"], required: ["title"], order: "status DESC, title", write: ["owner", "manager"], enums: { status: ["open", "closed"] }, defaults: { status: "open" } },
  },

  routes: {
    /** Who is away, staff documents running out, and the rules behind the numbers. Respects the entity chosen on screen. */
    "hr-summary": (kit) => {
      const sc = kit.scope, until = kit.addDays(kit.today, 60);
      const staff = kit.sql.all(`SELECT * FROM employees WHERE status != 'left' AND entity IN (${marks(sc)}) ORDER BY name`, ...sc);
      const docs = staff.flatMap((e) => Object.entries(DOCS).filter(([, d]) => e[d.exp] && e[d.exp] <= until).map(([kind, d]) => ({ employee_id: e.id, name: e.name, entity: e.entity, kind, label: d.label, expires: e[d.exp], days_left: daysBetween(kit.today, e[d.exp]) })))
        .sort((a, b) => a.expires.localeCompare(b.expires));
      const away = kit.sql.all(`SELECT l.id, l.entity, l.employee_id, l.type, l.start_date, l.end_date, l.days, e.name FROM leave_requests l JOIN employees e ON e.id = l.employee_id
        WHERE l.status = 'approved' AND l.end_date >= ? AND l.start_date <= ? AND l.entity IN (${marks(sc)}) ORDER BY l.start_date`, kit.today, until, ...sc).map((l) => ({ ...l, now: l.start_date <= kit.today }));
      return kit.ok({ today: kit.today, headcount: staff.length, away, docs, weekend: Object.fromEntries(sc.map((e) => [e, weekendOf(kit, e)])), leave_rule: LEAVE_RULE, gratuity_rule: GRATUITY_RULE });
    },
    /** One person's pay (owners only): GET hr-pay/<employee id>, PUT to set { basic, allowances, currency }. */
    "hr-pay": (kit, { m, id, body }) => {
      ownerOnly(kit); const emp = empById(kit, id);
      if (m === "GET") return kit.ok({ pay: payOf(kit, emp.id), gratuity: shapeEmployee(emp, kit).gratuity, note: GRATUITY_RULE });
      if (m === "PUT" || m === "POST" || m === "PATCH") return kit.ok({ pay: setPay(kit, emp, body) });
      kit.fail(405, "Not supported");
    },
    payroll: payrollRoute,
  },

  pipelines: { hiring: hiringPipe("shortlist", "Shortlist hiring", "HIRE"), "hiring-atc": hiringPipe("atc", "ATC hiring", "HIREA") },

  executable: {
    "leave.approve": { label: "Approve a leave request", auto: false, run(kit, p, pr) {
      if (kit.system) kit.fail(403, "Leave is always decided by a person");
      const rec = kit.sql.all("SELECT * FROM leave_requests WHERE id = ? AND entity = ?", +p.leave_id, pr.entity)[0] || kit.fail(400, "That leave request no longer exists");
      decideLeave(kit, rec, "approved", p.note); return { resource: "leave-requests", id: rec.id };
    } },
    "payroll.run": { label: "Prepare a month's payroll (draft)", auto: false, run(kit, p, pr) {
      if (kit.system) kit.fail(403, "Payroll is always started by an owner");
      return { resource: "payroll", id: buildRun(kit, pr.entity, p.month || kit.today.slice(0, 7)).id };
    } },
    "employee.onboard": { label: "Add a new joiner and start onboarding", auto: false, run(kit, p, pr) {
      if (!p.employee_id && !String(p.name || "").trim()) kit.fail(400, "The new joiner's name is needed");
      const o = onboard(kit, { ...p, entity: pr.entity }); return { resource: "employees", id: o.employee.id, run: o.run.id };
    } },
  },

  onDated,
  agents: [{ id: "people", name: "People agent", about: "Staff documents running out (60, 30 and 7 days), probation ends, anniversaries and birthdays, leave waiting more than two days, and the payroll reminder on the 25th.", run: (kit) => peopleRound(kit) }],

  ai: {
    /** Second look at a CV once it is in the hiring pipeline: how well it fits the roles that are open right now. */
    "cv.fit": {
      build(kit, job) {
        const roles = openRoles(kit, job.entity);
        return { effort: "low",
          system: "You help a small UAE firm screen CVs. Score how well this CV fits the open roles, from 0 to 100, on skills and experience only. Never let name, nationality, age, gender, religion, family status or a photo move the score. " +
            "Pick the best-matching open role, or null if none fits. Give one or two plain sentences of reasons a hiring manager can check against the CV.",
          content: [...job.blobs.map((b) => ({ blob: b })), { type: "text", text: `Open roles:\n${roles.map((r) => `- ${r.title}${r.department ? ` (${r.department})` : ""}${r.about ? `: ${String(r.about).slice(0, 600)}` : ""}`).join("\n") || "(none listed)"}` }],
          schema: { type: "object", additionalProperties: false, required: ["best_role", "fit_score", "reason"], properties: { best_role: str, fit_score: { type: "number" }, reason: { type: "string" } } } };
      },
      apply(kit, job, out) {
        const deal = kit.sql.all("SELECT * FROM deals WHERE id = ?", job.ref_id)[0]; if (!deal) return { skipped: "the candidate record was removed" };
        const score = Math.max(0, Math.min(100, Math.round(num(out.fit_score)))), data = kit.parse(deal.data, {});
        Object.assign(data, { fit_score: String(score), fit_note: String(out.reason || "").slice(0, 600) }, !data.role && out.best_role ? { role: String(out.best_role).slice(0, 200) } : {});
        kit.sql.run("UPDATE deals SET data = ?, updated_at = ? WHERE id = ?", JSON.stringify(data), kit.now(), deal.id);
        kit.addActivity(deal, "note", `Fit${out.best_role ? ` for ${out.best_role}` : ""}: ${score}/100. ${String(out.reason || "").slice(0, 600)} (an AI estimate from the CV alone: a person decides)`);
        return { deal_id: deal.id, fit_score: score, best_role: out.best_role || null };
      },
    },
  },

  intake: {
    cv: { label: "CV or job application", hint: "A CV, resume or job application from a candidate. fit_score is 0 to 100 for the role applied for, on skills and experience only; skills is a short comma-separated list.",
      fields: { name: str, email: str, phone: str, country: str, current_role: str, role_applied: str, experience_years: nmb, skills: str, summary: str, fit_score: nmb },
      apply(kit, { file, fields, entity }) {
        if (!fields.name) kit.fail(400, "No name could be read");
        const pipeline = HIRING[entity], roles = openRoles(kit, entity), role = fields.role_applied || (roles.length === 1 ? roles[0].title : null);
        const person = (fields.email && kit.sql.all("SELECT * FROM contacts WHERE entity = ? AND lower(email) = lower(?)", entity, fields.email)[0]) ||
          kit.create("contacts", { entity, name: fields.name, role: fields.current_role, email: fields.email, phone: fields.phone, country: fields.country, source: "CV", notes: `Candidate. From ${file.name}` });
        const link = (d) => ({ ref_type: "deal", ref_id: d.id, links: [{ label: d.title, go: `#/hr/Hiring?deal=${d.id}` }] });
        const open = kit.sql.all("SELECT * FROM deals WHERE pipeline = ? AND contact_id = ? AND closed_at IS NULL ORDER BY id DESC LIMIT 1", pipeline, person.id)[0];
        if (open) { kit.addActivity(open, "note", `Another CV arrived: ${file.name}`); return { summary: `${person.name} is already in the hiring pipeline; the new file was added to their record.`, ...link(open) }; }
        const deal = kit.createDeal({ pipeline, title: `${fields.name}${role ? ` · ${role}` : ""}`, contact_id: person.id, source: "cv", notes: fields.summary,
          data: { role, current_role: fields.current_role, experience_years: fields.experience_years, skills: fields.skills, fit_score: fields.fit_score == null ? null : Math.max(0, Math.min(100, Math.round(fields.fit_score))), cv_summary: fields.summary } });
        if (roles.length && file.blob_id) kit.ai.enqueue("cv.fit", { entity, blobs: [file.blob_id], ref_type: "deal", ref_id: deal.id });
        return { summary: `Added ${fields.name} to hiring${role ? ` for ${role}` : ""}.`, ...link(deal) };
      } },
    staff_document: { label: "Staff passport, visa, Emirates ID, labour card or labour contract",
      hint: "An identity or employment document of one of OUR OWN staff (not a client). person_name exactly as printed; number is the document number; expiry is the expiry date (for a labour contract: its end date).",
      fields: { doc_kind: { type: "string", enum: Object.keys(DOC_KINDS) }, person_name: str, number: str, expiry: str, nationality: str, date_of_birth: str },
      apply(kit, { file, fields, entity, confidence }) {
        const kind = DOC_KINDS[fields.doc_kind], d = DOCS[kind] || kit.fail(400, "Unknown kind of staff document");
        let emp = file.ref_type === "employee" && file.ref_id ? kit.sql.all("SELECT * FROM employees WHERE id = ?", file.ref_id)[0] : null;
        if (!emp) { const all = kit.sql.all(`SELECT * FROM employees WHERE status != 'left' AND entity IN (${marks(kit.mine)})`, ...kit.mine);
          let hits = all.filter((e) => sameName(e.name, fields.person_name) || (d.no && fields.number && e[d.no] && String(e[d.no]).toLowerCase() === String(fields.number).toLowerCase()));
          if (hits.length > 1 && hits.some((e) => e.entity === entity)) hits = hits.filter((e) => e.entity === entity);
          if (hits.length === 1) emp = hits[0]; }
        if (!emp) return { review: true, summary: `${d.label}: no single member of staff matches "${fields.person_name || "the name on it"}". Open the person in People and add the date by hand.` };
        const at = { ref_type: "employee", ref_id: emp.id, links: [{ label: emp.name, go: `#/hr/People?id=${emp.id}` }] };
        if (!isDateStr(fields.expiry)) return { review: true, summary: `${d.label} of ${emp.name}: no expiry date could be read. Check the file and add the date by hand.`, ...at };
        if (confidence != null && confidence < 0.8) return { review: true, summary: `${d.label} of ${emp.name}, expiry read as ${fields.expiry}, but the reading was unsure. Check it and add the date by hand.`, ...at };
        kit.update("employees", emp.id, { [d.exp]: fields.expiry, ...(d.no && fields.number ? { [d.no]: fields.number } : {}),
          ...(kind === "passport" && !emp.nationality && fields.nationality ? { nationality: fields.nationality } : {}), ...(kind === "passport" && !emp.date_of_birth && isDateStr(fields.date_of_birth) ? { date_of_birth: fields.date_of_birth } : {}) });
        return { summary: `${d.label} of ${emp.name} filed; it runs out ${fields.expiry} and is on the Expiries list.`, expires: fields.expiry, ...at };
      } },
  },

  /** A candidate moved to "Hired" becomes a member of staff with the onboarding checklist (the move is a person's own decision). */
  onDeal(kit, deal, before) {
    if (!before || !Object.values(HIRING).includes(deal.pipeline) || deal.stage !== "Hired" || before.stage === "Hired" || !kit.has("hr")) return;
    if (kit.sql.all("SELECT 1 FROM employees WHERE deal_id = ?", deal.id).length) return;
    const c = deal.contact_id ? kit.sql.all("SELECT * FROM contacts WHERE id = ?", deal.contact_id)[0] : null;
    try { onboard(kit, { entity: deal.entity, name: c?.name || deal.title.split(" · ")[0], role_title: deal.data?.role, email: c?.email, phone: c?.phone, deal_id: deal.id, notes: `Hired through ${deal.ref}` }); }
    catch (e) { if (!e.status) throw e; kit.addActivity(deal, "note", `The staff record could not be opened by itself: ${e.message}`); }
  },

  tiles(kit) {
    const sc = kit.scope, sm = marks(sc), n = (q, ...a) => kit.sql.all(q, ...a)[0].n, until = kit.addDays(kit.today, 60);
    const staff = kit.sql.all(`SELECT * FROM employees WHERE status != 'left' AND entity IN (${sm})`, ...sc);
    const docs = staff.reduce((k, e) => k + Object.values(DOCS).filter((d) => e[d.exp] && e[d.exp] <= until).length, 0);
    const out = [{ label: "Staff", value: staff.length, hint: "on record", go: "#/hr/People" },
      { label: "Away today", value: n(`SELECT COUNT(*) AS n FROM leave_requests WHERE status = 'approved' AND start_date <= ? AND end_date >= ? AND entity IN (${sm})`, kit.today, kit.today, ...sc), hint: "on approved leave", go: "#/hr/Leave" },
      { label: "Leave to decide", value: n(`SELECT COUNT(*) AS n FROM leave_requests WHERE status = 'pending' AND entity IN (${sm})`, ...sc), hint: "requests waiting", go: "#/hr/Leave", tone: "gold" },
      { label: "Staff documents", value: docs, hint: "running out within 60 days", go: "#/hr/Documents", tone: docs ? "red" : "" },
      { label: "Candidates", value: n(`SELECT COUNT(*) AS n FROM deals WHERE closed_at IS NULL AND pipeline IN (${marks(Object.values(HIRING))}) AND entity IN (${sm})`, ...Object.values(HIRING), ...sc), hint: "open in hiring", go: "#/hr/Hiring" }];
    if (kit.can("owner")) { const month = kit.today.slice(0, 7), runs = kit.sql.all(`SELECT status FROM payroll_runs WHERE month = ? AND entity IN (${sm})`, month, ...sc);
      out.push({ label: "Payroll " + month, value: runs.length ? runs.map((r) => r.status).join(", ") : "not started", hint: "this month's register", go: "#/hr/Payroll" }); }
    return out;
  },
  search: (kit, term, like) => kit.sql.all(`SELECT id, name, role_title, department, entity FROM employees WHERE entity IN (${kit.marks}) AND (name LIKE ? OR role_title LIKE ? OR email LIKE ?) LIMIT 8`, ...kit.mine, like, like, like)
    .map((e) => ({ type: "Staff", title: e.name, sub: [e.role_title, e.department].filter(Boolean).join(" · "), entity: e.entity, go: `#/hr/People?id=${e.id}` })),

  seed(kit) { // invented people only
    const t = kit.today, add = (b, pay) => { const e = kit.create("employees", b); if (pay) setPay(kit, e, pay); return e; };
    for (const entity of kit.mine) { ensurePlaybook(kit, entity, "onboarding"); ensurePlaybook(kit, entity, "offboarding"); }
    if (kit.mine.includes("shortlist")) {
      const lead = add({ entity: "shortlist", name: "Sample Amal Operations", role_title: "Operations lead", department: "Operations", start_date: kit.addDays(t, -6 * 365 - 40), contract_end: kit.addDays(t, 300), nationality: "Sample",
        email: "amal.sample@example.com", passport_no: "SAMPLE-P-001", passport_expiry: kit.addDays(t, 45), visa_no: "SAMPLE-V-001", visa_expiry: kit.addDays(t, 200), eid_no: "SAMPLE-E-001", eid_expiry: kit.addDays(t, 200), date_of_birth: "1988-03-14" }, { basic: 12000, allowances: 6000 });
      const pro = add({ entity: "shortlist", name: "Sample Bilal Pro", role_title: "PRO officer", department: "Operations", start_date: kit.addDays(t, -400), manager_id: lead.id, visa_expiry: kit.addDays(t, 20), eid_expiry: kit.addDays(t, 20),
        labour_card_expiry: kit.addDays(t, 20), email: "bilal.sample@example.com" }, { basic: 6000, allowances: 3000 });
      add({ entity: "shortlist", name: "Sample Chidi Newjoiner", role_title: "Sales consultant", department: "Sales", start_date: kit.addDays(t, -170), manager_id: lead.id, email: "chidi.sample@example.com" }, { basic: 7000, allowances: 2500 });
      kit.create("leave-requests", { employee_id: pro.id, type: "annual", start_date: kit.addDays(t, 21), end_date: kit.addDays(t, 30), reason: "Sample: family visit" });
      const sick = kit.create("leave-requests", { employee_id: lead.id, type: "sick", start_date: kit.addDays(t, -1), end_date: kit.addDays(t, 1), reason: "Sample: flu" });
      kit.sql.run("UPDATE leave_requests SET status = 'approved', decided_by = ?, decided_at = ? WHERE id = ?", kit.user.id, kit.now(), sick.id);
      kit.create("openings", { entity: "shortlist", title: "Client relationship officer", department: "Clients", about: "Sample opening: looks after company-setup clients from signing to handover. Two years in UAE company services, good written English." });
      const c = kit.create("contacts", { entity: "shortlist", name: "Sample Dana Candidate", email: "dana.sample@example.com", source: "CV", notes: "Sample candidate" });
      kit.createDeal({ pipeline: "hiring", title: "Sample Dana Candidate · Client relationship officer", contact_id: c.id, stage: "Interview", source: "cv", next_action: "Second interview", next_date: kit.addDays(t, 3),
        data: { role: "Client relationship officer", experience_years: 4, skills: "client care, free zone setups, Arabic", fit_score: 78 } });
    }
    if (kit.mine.includes("atc")) {
      add({ entity: "atc", name: "Sample Efua Analyst", role_title: "Trade analyst", department: "Trade desk", start_date: kit.addDays(t, -800), email: "efua.sample@example.com", passport_expiry: kit.addDays(t, 500), visa_expiry: kit.addDays(t, 120) }, { basic: 9000, allowances: 4000 });
      kit.create("openings", { entity: "atc", title: "Trade desk associate", department: "Trade desk", about: "Sample opening: screens importers and prepares introduction packs." });
    }
  },
  exportTables: ["employees", "employee_pay", "leave_requests", "payroll_runs", "hr_openings"],
};
