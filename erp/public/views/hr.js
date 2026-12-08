// People (HR): staff records and their documents, leave, hiring, and a light payroll register (owners only).
// Leave and end-of-service figures are estimates; the rule behind each is shown next to it.
import { $, api, state, scoped, head, tiles, table, list, row, facts, section, split, tag, etag, btn, ask, dialog, act, writer, can, note, day, when,
  money, label, today, setParams, entityField, peopleOptions, person, dropzone, upload, shrink, fileLink, toast, ENTITY } from "/ui.js";
import { pipelineView } from "/views/sales.js";

const DOCS = [["passport", "Passport", "passport_no", "passport_expiry"], ["visa", "Residence visa", "visa_no", "visa_expiry"], ["emirates-id", "Emirates ID", "eid_no", "eid_expiry"],
  ["labour-card", "Labour card", "labour_card_no", "labour_card_expiry"], ["contract", "Employment contract", null, "contract_end"]];
const LEAVE = { pending: ["Waiting", "gold"], approved: ["Approved", "green"], rejected: ["Refused", "late"], cancelled: ["Cancelled", ""] };
const STAFF = { active: ["Active", "green"], leaving: ["Leaving", "gold"], left: ["Left", ""] };
const RUN = { draft: ["Draft", ""], approved: ["Approved", "navy"], paid: ["Paid", "green"] };
const st = (map, s) => tag(...(map[s] || [label(s || ""), ""]));
const fail = (e) => toast(e.message, "bad");
const select = (opts, value) => $("select", {}, ...opts.map(([v, t]) => $("option", { value: v, textContent: t, selected: String(v) === String(value ?? "") })));
const pick = (k, opts, v, all) => { const s = select([["", all], ...opts], v); s.ariaLabel = all; s.onchange = () => setParams({ [k]: s.value, id: "" }); return s; };
const searchBox = (q, text) => $("span", { className: "inline" }, $("input", { type: "search", placeholder: text, value: q || "", onchange: (e) => setParams({ q: e.target.value }) }));
const left = (d) => Math.round((Date.parse(d + "T00:00:00Z") - Date.parse(today() + "T00:00:00Z")) / 864e5);
const expiry = (d) => { if (!d) return ""; const n = left(d); return n < 0 ? tag(`expired ${day(d)}`, "late") : n <= 60 ? tag(`${day(d)} · ${n} days`, n <= 30 ? "late" : "gold") : day(d); };
const boss = () => can("owner", "manager");
const staffList = async (all) => (await api("GET", scoped("employees" + (all ? "" : "?status=active")))).employees;

async function sendFiles(files, what) {
  let n = 0;
  for (const f of files) { try { const blob = await upload(f.type.startsWith("image/") ? await shrink(f) : f); await api("POST", "inbox", { blob_id: blob.id, entity: state.entity || undefined, note: `Sent from People: ${what}.` }); n++; } catch (e) { fail(e); } }
  if (n) toast(`${n} sent. ${state.me.ai ? "The Desk is reading them; each one is filed to its person, or waits in Approvals." : "Stored; they are read once the AI key is connected."}`);
  await state.refresh();
}

// ---------- staff record ----------
async function editStaff(e) {
  const staff = (await staffList(true)).filter((x) => x.id !== e?.id && (!e || x.entity === e.entity)), v = e || { start_date: today(), contract_type: "limited", status: "active" };
  const f = (key, lbl, type, extra = {}) => ({ key, label: lbl, type, value: v[key] ?? "", ...extra });
  ask(e ? `Change: ${e.name}` : "New member of staff", [...(e ? [] : entityField()), f("name", "Full name", "text", { required: true }), f("role_title", "Job title"), f("department", "Department"),
    f("start_date", "Start date", "date"), f("probation_end", "Probation ends", "date", { hint: e ? null : "Empty: six months after the start, the longest the law allows" }),
    { key: "contract_type", label: "Contract", options: [{ value: "limited", label: "Limited (fixed term)" }, { value: "unlimited", label: "Unlimited" }], value: v.contract_type }, f("contract_end", "Contract ends", "date"),
    { key: "manager_id", label: "Reports to", options: [{ value: "", label: "Nobody (an owner)" }, ...staff.map((x) => ({ value: String(x.id), label: x.name }))], value: String(v.manager_id ?? "") },
    { key: "user_id", label: "Desk sign-in", options: peopleOptions("No sign-in linked"), value: String(v.user_id ?? ""), hint: "Links this person to their Desk sign-in so they can ask for their own leave" },
    f("email", "Email", "email"), f("phone", "Phone"), f("nationality", "Nationality"), f("date_of_birth", "Date of birth", "date"),
    ...DOCS.filter((d) => d[2]).flatMap(([, lbl, no, exp]) => [f(no, `${lbl} number`), f(exp, `${lbl} expiry`, "date")]),
    ...(e ? [{ key: "status", label: "Status", options: Object.entries(STAFF).map(([value, [l]]) => ({ value, label: l })), value: v.status }] : []),
    f("leave_adjust", "Leave adjustment (days)", "number", { hint: "Plus or minus, e.g. days carried over from before the Desk" }), f("notes", "Notes", "textarea")],
  async (x) => { const body = { ...x }; for (const [k, val] of Object.entries(body)) if (val === "") body[k] = null;
    body.manager_id = x.manager_id ? +x.manager_id : null; body.user_id = x.user_id ? +x.user_id : null; body.leave_adjust = +x.leave_adjust || 0; if (!e) delete body.status;
    if (e) await api("PATCH", `employees/${e.id}`, body); else { const { record } = await api("POST", "employees", body); setTimeout(() => setParams({ id: record.id })); } }, { wide: true });
}

const askLeave = (e, staff) => ask(e ? `Leave for ${e.name}` : "Ask for leave", [
  ...(e ? [] : [{ key: "employee_id", label: "Who", options: staff.map((x) => ({ value: String(x.id), label: x.name })), value: String(staff.find((x) => x.user_id === state.me.user.id)?.id ?? staff[0]?.id ?? "") }]),
  { key: "type", label: "Kind", options: [{ value: "annual", label: "Annual leave" }, { value: "sick", label: "Sick leave" }, { value: "unpaid", label: "Unpaid leave" }, { value: "other", label: "Other" }], value: "annual" },
  { key: "start_date", label: "First day", type: "date", required: true }, { key: "end_date", label: "Last day", type: "date", required: true }, { key: "reason", label: "Reason (optional)", type: "textarea" }],
  (v) => api("POST", "leave-requests", { ...v, employee_id: e ? e.id : +v.employee_id }).then((r) => toast(`${r.record.days} working day(s) asked for. It waits for a decision on the Leave tab.`)), { save: "Ask" });

async function staffPage(id) {
  let got; try { got = await api("GET", `employees/${id}`); } catch { setParams({ id: "" }); return [note("That record is not there any more.")]; }
  const e = got.record, owner = can("owner"), w = boss();
  const [pay, leave, tasks, files] = await Promise.all([owner ? api("GET", `hr-pay/${e.id}`).catch(() => null) : null, api("GET", `leave-requests?employee_id=${e.id}`).then((r) => r["leave-requests"]),
    api("GET", `tasks?ref_type=employee&ref_id=${e.id}`).then((r) => r.tasks).catch(() => []), api("GET", `files?ref_type=employee&ref_id=${e.id}`).then((r) => r.files).catch(() => [])]);
  const setPay = () => ask(`Pay for ${e.name}`, [{ key: "basic", label: "Basic pay a month", type: "number", value: pay?.pay?.basic ?? "", required: true, hint: "End-of-service is worked out on basic pay only" },
    { key: "allowances", label: "Allowances a month (housing, transport…)", type: "number", value: pay?.pay?.allowances ?? 0 }, { key: "currency", label: "Currency", value: pay?.pay?.currency || "AED" }],
    (v) => api("PUT", `hr-pay/${e.id}`, { basic: +v.basic, allowances: +v.allowances || 0, currency: v.currency }), { save: "Save pay" });
  const offboard = () => ask(`${e.name} is leaving`, [{ key: "last_day", label: "Last working day", type: "date", required: true, value: e.end_date || "" }, { key: "reason", label: "Why (resigned, contract end…)", type: "textarea" }],
    (v) => api("POST", `employees/${e.id}/offboard`, v).then((r) => toast(`Offboarding checklist started: ${r.tasks?.length || 0} steps.`)), { save: "Start offboarding" });
  const g = pay?.gratuity || e.gratuity, l = e.leave;
  return [head(e.name, btn("All staff", () => setParams({ id: "" }), "ghost"),
      w && btn("Change", () => editStaff(e)), writer() && e.status !== "left" && btn("Ask for leave", () => askLeave(e), "ghost"),
      owner && btn(pay?.pay ? "Change pay" : "Add pay", setPay, "ghost"),
      w && e.status === "active" && btn("Start onboarding", act(async () => { const r = await api("POST", `employees/${e.id}/onboard`, {}); toast(`Onboarding checklist started: ${r.tasks?.length || 0} steps.`); }), "ghost"),
      w && e.status === "active" && btn("Leaving", offboard, "ghost"),
      owner && btn("Delete", act(async () => { if (confirm(`Delete ${e.name}'s record, pay and leave? Use "Leaving" instead to keep the history.`)) { await api("DELETE", `employees/${e.id}`); setParams({ id: "" }); } }), "no")),
    $("p", { className: "m" }, etag(e.entity), st(STAFF, e.status), e.probation_end && e.probation_end >= today() && tag(`probation to ${day(e.probation_end)}`, "gold")),
    split(section("Record", facts([["Job", [e.role_title, e.department].filter(Boolean).join(" · ")], ["Reports to", e.manager_name], ["Desk sign-in", e.user_id && person(e.user_id)],
        ["Started", e.start_date && `${day(e.start_date)}${e.service_years != null ? ` · ${e.service_years} years` : ""}`], ["Contract", `${label(e.contract_type)}${e.contract_end ? " to " + day(e.contract_end) : ""}`],
        ["Last day", e.end_date && day(e.end_date)], ["Email", e.email], ["Phone", e.phone], ["Nationality", e.nationality], ["Birthday", e.date_of_birth && day(e.date_of_birth)], ["Notes", e.notes]])),
      section("Documents", table([{ label: "Document", get: (d) => d[1] }, { label: "Number", get: (d) => (d[2] && e[d[2]]) || "" }, { label: "Expires", get: (d) => expiry(e[d[3]]) }], DOCS.filter((d) => e[d[3]] || (d[2] && e[d[2]])),
        { empty: "No document dates yet. Add them with Change, or drop a photo of the passport, visa or Emirates ID on the People overview." }),
        files.length ? list(files, (f) => row(fileLink(f), [f.kind && label(f.kind), f.expires && `expires ${day(f.expires)}`, day(f.created_at)].filter(Boolean))) : null)),
    split(section("Leave", facts([["Balance (estimate)", `${l.balance} days`], ["Built up", `${l.accrued} days`], ["Adjusted", l.adjust ? `${l.adjust} days` : null], ["Annual leave taken", `${l.taken} days`]]),
        list(leave.slice(0, 8), (r) => row(`${label(r.type)} · ${day(r.start_date)} to ${day(r.end_date)}`, [st(LEAVE, r.status), `${r.days} working day(s)`]), "No leave asked for yet."),
        $("small", { className: "note", textContent: (await rules()).leave_rule })),
      owner && section("Pay (owners only)", pay?.pay ? facts([["Basic", money(pay.pay.basic, pay.pay.currency)], ["Allowances", money(pay.pay.allowances, pay.pay.currency)],
          ["Monthly total", money(pay.pay.basic + pay.pay.allowances, pay.pay.currency)], ["End-of-service (estimate)", g ? `${money(g.amount, pay.pay.currency)} (${g.days} days of basic${g.capped ? ", capped at 2 years" : ""}) as of ${day(g.as_of || today())}` : "Not yet: needs a start date"]]) : note("No pay on record. Add it to include this person in the payroll register."),
        $("small", { className: "note", textContent: pay?.note || "" }))),
    section("Steps and tasks", list(tasks, (t) => row(t.title, [t.status !== "open" ? tag(t.status, "green") : t.due && t.due < today() ? tag("overdue", "late") : null, t.due && day(t.due), t.role].filter(Boolean),
      writer() && t.status === "open" && btn("Done", act(() => api("PATCH", `tasks/${t.id}`, { status: "done" })), "small")), "No checklist yet. Start onboarding or Leaving to get the steps as dated tasks.")),
    section("History", list(got.events.slice(0, 12), (x) => row(label(x.action), [when(x.at), x.actor].filter(Boolean).join(" · ")), "No changes yet."))];
}
let rulesCache = null;
const rules = async () => rulesCache || (rulesCache = await api("GET", scoped("hr-summary")));

// ---------- payroll ----------
async function runPage(id) {
  const { run } = await api("GET", `payroll/${id}`), draft = run.status === "draft", cur = run.currency;
  const edit = (l) => ask(`${l.name}: deductions for ${run.month}`, [{ key: "deductions", label: "Deductions", type: "number", value: l.deductions, hint: "Unpaid leave is filled in already (basic ÷ 30 a day)" }, { key: "note", label: "Note", value: l.note }],
    (v) => api("PATCH", `payroll/${run.id}`, { lines: [{ employee_id: l.employee_id, deductions: +v.deductions || 0, note: v.note }] }));
  return [head(`Payroll ${run.month} · ${ENTITY[run.entity]}`, btn("All months", () => setParams({ id: "" }), "ghost"),
      $("a", { className: "b ghost", href: `/api/payroll/${run.id}/csv`, download: `payroll-${run.entity}-${run.month}.csv`, textContent: "CSV" }),
      draft && btn("Approve", act(() => { if (confirm(`Approve the ${run.month} payroll? It can no longer be changed.`)) return api("POST", `payroll/${run.id}/approve`, {}); }), "gold"),
      run.status === "approved" && btn("Mark as paid", () => ask("Paid from the bank", [{ key: "paid_at", label: "Date paid", type: "date", value: today() }], (v) => api("POST", `payroll/${run.id}/paid`, v), { save: "Mark as paid" })),
      draft && btn("Remove", act(async () => { if (confirm("Remove this draft?")) { await api("DELETE", `payroll/${run.id}`); setParams({ id: "" }); } }), "no")),
    $("p", { className: "m" }, st(RUN, run.status), run.approved_at && `approved ${when(run.approved_at)}`, run.paid_at && ` · paid ${day(run.paid_at)}`),
    table([{ label: "Name", get: (l) => [l.name, l.role_title && $("small", { textContent: " " + l.role_title })] }, { label: "Basic", get: (l) => money(l.basic, cur), num: true },
      { label: "Allowances", get: (l) => money(l.allowances, cur), num: true }, { label: "Deductions", get: (l) => money(l.deductions, cur), num: true }, { label: "Net", get: (l) => money(l.net, cur), num: true },
      { label: "Note", get: (l) => l.note }, ...(draft ? [{ label: "", get: (l) => btn("Change", () => edit(l), "ghost small") }] : [])], run.lines),
    facts([["Basic", money(run.total_basic, cur)], ["Allowances", money(run.total_allowances, cur)], ["Deductions", money(run.total_deductions, cur)], ["Net to pay", money(run.total_net, cur)]]),
    note("Nothing is paid from the Desk. Check the draft, approve it, pay from the bank (or the WPS file), then mark it paid.")];
}

export default { id: "hr", label: "People", group: "Departments", area: "hr", tabs: {
  Overview: async () => {
    rulesCache = null;
    const [{ tiles: t }, s] = await Promise.all([api("GET", scoped("dashboard")).then((d) => d.sections.find((x) => x.id === "hr") || { tiles: [] }), rules()]);
    return [head("People", boss() && btn("New member of staff", () => editStaff(), "gold"), writer() && btn("Ask for leave", async () => askLeave(null, await staffList()), "ghost")),
      tiles(t),
      writer() && dropzone("Drop passports, visas, Emirates IDs, labour cards and CVs", (fs) => sendFiles(fs, "a staff document or a CV")),
      note("A staff document is matched to its person and its expiry date filled in; a CV becomes a candidate in Hiring with a fit score. Anything unclear waits in Automation, Approvals."),
      split(section("Away now and coming up", list(s.away, (a) => row(a.name, [etag(a.entity), tag(a.now ? "away now" : label(a.type), a.now ? "gold" : ""), `${day(a.start_date)} to ${day(a.end_date)}`]),
          "Nobody is on approved leave in the next 60 days.")),
        section("Documents running out", list(s.docs.slice(0, 10), (d) => row(`${d.label} · ${d.name}`, [etag(d.entity), expiry(d.expires)], null), "Nothing runs out in the next 60 days."))),
      section("How the numbers are worked out", note(s.leave_rule), note(s.gratuity_rule))];
  },
  People: async ({ params }) => {
    if (params.id) return staffPage(params.id);
    const s = params.status || "", q = params.q || "", qs = new URLSearchParams(Object.entries({ status: s, q }).filter(([, v]) => v)).toString();
    const { employees } = await api("GET", scoped("employees" + (qs ? "?" + qs : ""))), rows = s ? employees : employees.filter((e) => e.status !== "left");
    return [head("Staff", searchBox(q, "Name, job or email"), pick("status", Object.entries(STAFF).map(([k, [l]]) => [k, l]), s, "Everyone still here"), boss() && btn("New", () => editStaff(), "gold")),
      table([{ label: "Name", get: (e) => e.name }, { label: "Job", get: (e) => [e.role_title, e.department].filter(Boolean).join(" · ") }, { label: "Entity", get: (e) => etag(e.entity) },
        { label: "Started", get: (e) => day(e.start_date) }, { label: "Status", get: (e) => st(STAFF, e.status) }, { label: "Next document", get: (e) => { const d = DOCS.map((x) => e[x[3]]).filter(Boolean).sort()[0]; return d ? expiry(d) : ""; } },
        { label: "Leave left", get: (e) => `${e.leave.balance} d`, num: true }], rows,
        { onRow: (e) => setParams({ id: e.id }), empty: s || q ? "Nothing matches." : "No staff yet. Add someone with New, or move a candidate to Hired in Hiring." })];
  },
  Leave: async ({ params }) => {
    const s = params.status || "pending", { ["leave-requests"]: rows } = await api("GET", scoped("leave-requests" + (s !== "all" ? "?status=" + s : "")));
    const filter = select([...Object.entries(LEAVE).map(([k, [l]]) => [k, l]), ["all", "Every request"]], s); filter.ariaLabel = "Which requests"; filter.onchange = () => setParams({ status: filter.value });
    const decide = (r, how) => ask(`${how === "approve" ? "Approve" : how === "reject" ? "Refuse" : "Cancel"}: ${r.employee_name}`, [{ key: "note", label: "Note (optional)", type: "textarea" }],
      (v) => api("POST", `leave-requests/${r.id}/${how}`, v), { save: how === "approve" ? "Approve" : how === "reject" ? "Refuse" : "Cancel the leave" });
    const mine = (r) => r.created_by === state.me.user.id;
    return [head("Leave", filter, writer() && btn("Ask for leave", async () => askLeave(null, await staffList()), "gold")),
      table([{ label: "Who", get: (r) => r.employee_name }, { label: "Entity", get: (r) => etag(r.entity) }, { label: "Kind", get: (r) => label(r.type) },
        { label: "Dates", get: (r) => `${day(r.start_date)} to ${day(r.end_date)}` }, { label: "Days", get: (r) => `${r.days} working · ${r.calendar_days} calendar`, num: true },
        { label: "Status", get: (r) => [st(LEAVE, r.status), r.decision_note && $("small", { textContent: " " + r.decision_note })] },
        { label: "", get: (r) => [r.can_decide && btn("Approve", () => decide(r, "approve"), "small"), r.can_decide && btn("Refuse", () => decide(r, "reject"), "no small"),
          ["pending", "approved"].includes(r.status) && (mine(r) || r.can_decide || boss()) && btn("Cancel", () => decide(r, "cancel"), "ghost small")] }], rows,
        { empty: s === "pending" ? "No leave is waiting for a decision. Requests appear here; the People agent nudges after two days." : "Nothing here." }),
      note("Annual leave comes off the balance in calendar days; working days are shown for planning. Nobody decides their own leave.")];
  },
  Documents: async () => {
    const staff = await staffList(), all = staff.flatMap((e) => DOCS.filter((d) => e[d[3]]).map((d) => ({ e, d, exp: e[d[3]] }))).sort((a, b) => a.exp.localeCompare(b.exp));
    const missing = staff.filter((e) => !e.passport_expiry || !e.visa_expiry || !e.eid_expiry);
    return [head("Staff documents"), writer() && dropzone("Drop a passport, visa, Emirates ID or labour card", (fs) => sendFiles(fs, "a staff document")),
      table([{ label: "Document", get: (x) => x.d[1] }, { label: "Who", get: (x) => x.e.name }, { label: "Entity", get: (x) => etag(x.e.entity) }, { label: "Number", get: (x) => (x.d[2] && x.e[x.d[2]]) || "" },
        { label: "Expires", get: (x) => expiry(x.exp) }], all, { onRow: (x) => { location.hash = `#/hr/People?id=${x.e.id}`; }, empty: "No document dates yet. Drop photos above, or add dates on each person's record." }),
      missing.length ? section("Dates missing", list(missing, (e) => row(e.name, [etag(e.entity), [!e.passport_expiry && "passport", !e.visa_expiry && "visa", !e.eid_expiry && "Emirates ID"].filter(Boolean).join(", ")],
        btn("Open", () => { location.hash = `#/hr/People?id=${e.id}`; }, "ghost small")))) : null,
      note("Every date here is also in Home, Things that expire. The People agent makes a renewal task 60, 30 and 7 days before.")];
  },
  Hiring: async (ctx) => {
    const board = await pipelineView({ area: "hr", title: "Hiring" })(ctx);
    if (ctx.params.deal) return board;
    const { openings } = await api("GET", scoped("openings")), w = boss();
    const edit = (o) => ask(o ? `Change: ${o.title}` : "New opening", [...(o ? [] : entityField()), { key: "title", label: "Role", value: o?.title, required: true }, { key: "department", label: "Department", value: o?.department },
      { key: "about", label: "What the role needs (the AI scores CVs against this)", type: "textarea", value: o?.about }, ...(o ? [{ key: "status", label: "Status", options: ["open", "closed"], value: o.status }] : [])],
      (v) => (o ? api("PATCH", `openings/${o.id}`, v) : api("POST", "openings", v)));
    return [...board, writer() && dropzone("Drop CVs", (fs) => sendFiles(fs, "a CV or job application")),
      section("Openings", w && btn("New opening", () => edit(), "ghost small"), list(openings, (o) => row(o.title, [etag(o.entity), st({ open: ["Open", "green"], closed: ["Closed", ""] }, o.status), o.department].filter(Boolean),
        w && btn("Change", () => edit(o), "ghost small")), "No openings. Add one so CVs are scored against what the role needs.")),
      note("Moving a candidate to Hired opens their staff record and the onboarding checklist.")];
  },
  Payroll: async ({ params }) => {
    if (!can("owner")) return [head("Payroll"), note("Pay is for owners only.")];
    if (params.id) return runPage(params.id);
    const { runs, note: rule } = await api("GET", scoped("payroll"));
    const start = () => ask("Prepare a month", [...entityField(), { key: "month", label: "Month", type: "month", value: today().slice(0, 7), required: true }],
      async (v) => { const { run } = await api("POST", "payroll", { entity: v.entity || state.me.entities[0], month: v.month }); setTimeout(() => setParams({ id: run.id })); }, { save: "Prepare the draft" });
    return [head("Payroll", btn("Prepare a month", start, "gold")),
      table([{ label: "Month", get: (r) => r.month }, { label: "Entity", get: (r) => etag(r.entity) }, { label: "Status", get: (r) => st(RUN, r.status) },
        { label: "Net", get: (r) => money(r.total_net, r.currency), num: true }, { label: "Deductions", get: (r) => money(r.total_deductions, r.currency), num: true }], runs,
        { onRow: (r) => setParams({ id: r.id }), empty: "No payroll yet. Prepare a month: one line per person with pay on record, unpaid leave taken off." }),
      note("Pay amounts never go into the shared history. " + rule)];
  },
} };
