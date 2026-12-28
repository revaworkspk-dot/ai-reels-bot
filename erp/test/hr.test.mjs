import { test } from "node:test";
import assert from "node:assert/strict";
import { world, days } from "./helper.mjs";
import { workingDays, service, leaveAccrued, gratuity, peopleRound, payrollCsv } from "../src/modules/hr.js";

const hrPerson = (w, name, extra = {}) => w.person(name, { areas: ["hr"], ...extra });
const staff = (w, body = {}, pay) => { const e = w.call(w.owner, "POST", "employees", { entity: "shortlist", name: "Sample Person", start_date: days(-730), ...body }).record;
  if (pay) w.call(w.owner, "PUT", `hr-pay/${e.id}`, pay); return e; };
/** Drop a file in the inbox and let a stand-in model answer: intake(type, fields) for the reader, fit for the CV second look. */
async function drop(w, type, fields, { confidence = 0.95, entity = "shortlist", extra = {}, fit } = {}) {
  const { blob } = w.raw(w.owner, "POST", "upload", null, null, { bytes: new Uint8Array([1, 2, 3]), mime: "application/pdf", filename: `${type}.pdf` }).data;
  const { file } = w.call(w.owner, "POST", "inbox", { blob_id: blob.id, entity, ...extra });
  await w.ai((req) => { if (!req.schema.properties.doc_type) return fit;
    const data = Object.fromEntries(req.schema.properties.data.required.map((k) => [k, null])); data[type] = fields;
    return { doc_type: type, confidence, title: `Sample ${type}`, summary: "A sample document.", entity, data }; });
  return w.call(w.owner, "GET", `files/${file.id}`).record;
}

test("leave day counting, accrual and gratuity maths", () => {
  assert.equal(workingDays("2027-03-01", "2027-03-10"), 8);          // Mon to the next Wed, Saturday and Sunday off
  assert.equal(workingDays("2027-03-01", "2027-03-10", [5]), 9);     // Friday-only weekend
  assert.equal(workingDays("2027-03-06", "2027-03-07"), 0);
  assert.deepEqual(service("2024-01-15", "2027-01-15"), { months: 36, years: 3 });
  assert.equal(service("2026-01-31", "2026-07-30").months, 5);
  assert.equal(leaveAccrued("2026-01-01", "2026-06-30"), 0);         // under six months: nothing yet
  assert.equal(leaveAccrued("2026-01-01", "2026-07-01"), 12);        // 2 days for each finished month from six months
  assert.equal(leaveAccrued("2026-01-01", "2026-12-15"), 22);
  assert.equal(leaveAccrued("2026-01-01", "2027-01-01"), 30);        // 30 calendar days after a year
  assert.equal(leaveAccrued("2025-01-01", "2027-01-01"), 60);
  assert.equal(leaveAccrued("2026-01-01", "2027-07-02"), 44.96);     // pro rata: a year and 182 days
  assert.equal(gratuity(9000, "2026-01-01", "2026-12-31").amount, 0);                                       // under a year: none
  assert.deepEqual(gratuity(9000, "2024-01-01", "2027-01-01"), { years: 3, days: 63, amount: 18900, capped: false });   // 3 x 21 days x 300 a day
  assert.equal(gratuity(9000, "2020-01-01", "2027-01-01").amount, 49500);                                   // 5 x 21 + 2 x 30 = 165 days
  assert.equal(gratuity(9000, "2025-01-01", "2026-07-02").amount, round(300 * 21 * (1 + 182 / 365)));       // pro rata
  assert.deepEqual(gratuity(9000, "1987-01-01", "2027-01-01"), { years: 40, days: 1155, amount: 216000, capped: true }); // never above two years of basic pay
});
const round = (n) => Math.round(n * 100) / 100;

test("area and entity fences; pay is for owners only and never reaches the history", () => {
  const w = world(), { owner, call, refuses } = w;
  const e = staff(w, { name: "Sample Amal" }, { basic: 9000, allowances: 3000 });
  refuses(403, () => call(w.person("Sam"), "GET", "employees"));                       // not in the HR area
  refuses(403, () => call(w.person("Sim"), "GET", "hr-summary"));
  const atc = hrPerson(w, "Ada", { entities: ["atc"] });
  assert.equal(call(atc, "GET", "employees").employees.length, 0); refuses(404, () => call(atc, "GET", `employees/${e.id}`));
  refuses(400, () => call(atc, "POST", "leave-requests", { employee_id: e.id, start_date: "2027-03-01", end_date: "2027-03-02" }));

  const own = call(owner, "GET", `employees/${e.id}`).record;
  assert.equal(own.basic_salary, 9000); assert.equal(own.allowances, 3000); assert.equal(own.gratuity.amount, 12600); assert.equal(own.gratuity.estimate, true);
  const mgr = hrPerson(w, "Mona", { role: "manager" });
  for (const rec of [call(mgr, "GET", `employees/${e.id}`).record, call(mgr, "GET", "employees").employees[0], call(mgr, "PATCH", `employees/${e.id}`, { department: "Ops", basic_salary: 1 }).record]) {
    assert.equal(rec.name, "Sample Amal"); assert.ok(rec.leave.accrued >= 60);
    for (const k of ["basic_salary", "allowances", "gratuity", "currency", "basic"]) assert.ok(!(k in rec), `${k} must be hidden`);
  }
  refuses(403, () => call(mgr, "GET", `hr-pay/${e.id}`)); refuses(403, () => call(mgr, "PUT", `hr-pay/${e.id}`, { basic: 1 }));
  refuses(403, () => call(mgr, "GET", "payroll")); refuses(403, () => call(mgr, "POST", "payroll", { entity: "shortlist", month: "2027-03" }));
  refuses(403, () => call(hrPerson(w, "Stan"), "POST", "employees", { name: "x" }));   // staff may read HR records, not write them
  call(owner, "POST", "payroll", { entity: "shortlist", month: "2027-03" });
  assert.equal(call(owner, "GET", `hr-pay/${e.id}`).pay.basic, 9000);                 // the manager's patch changed nothing
  const history = JSON.stringify(call(mgr, "GET", "events", null, { limit: 500 }).events);
  assert.ok(!/9000|3000|12000|12600/.test(history), "no amount in the history"); assert.match(history, /"pay":"changed"/);
  assert.ok(!call(mgr, "GET", "dashboard").sections.find((s) => s.id === "hr").tiles.some((t) => /Payroll/.test(t.label)));
  refuses(400, () => call(owner, "PUT", `hr-pay/${e.id}`, { basic: -5 }));
});

test("staff document dates appear in Expiries and follow the record", () => {
  const w = world(), { owner, call } = w;
  const e = staff(w, { passport_no: "SAMPLE-1", passport_expiry: "2028-01-01", visa_expiry: "2027-06-01", contract_end: "2027-12-31", start_date: "2026-01-10" });
  assert.equal(e.probation_end, "2026-07-09");
  const items = () => call(owner, "GET", "dated-items", null, { ref_type: "employee", ref_id: e.id })["dated-items"];
  assert.deepEqual(items().map((i) => [i.kind, i.expires, i.status]), [["visa", "2027-06-01", "active"], ["contract", "2027-12-31", "active"], ["passport", "2028-01-01", "active"]]);
  assert.ok(!JSON.stringify(items()).includes("SAMPLE-1"));                           // numbers stay inside People
  call(owner, "PATCH", `employees/${e.id}`, { visa_expiry: "2029-06-01", passport_expiry: "" });
  assert.deepEqual(items().map((i) => [i.kind, i.expires, i.status]), [["contract", "2027-12-31", "active"], ["passport", "2028-01-01", "closed"], ["visa", "2029-06-01", "active"]]);
  const off = call(owner, "POST", `employees/${e.id}/offboard`, { last_day: days(-1), reason: "Sample resignation" });
  assert.equal(off.record.status, "left"); assert.equal(off.tasks.length, 7); assert.ok(off.tasks[0].title.endsWith("· Sample Person"));
  assert.ok(items().every((i) => i.status === "closed"));
  w.refuses(400, () => call(owner, "POST", "employees", { name: "Sample Two", manager_id: 999 }));
});

test("leave: working days, the weekend setting, overlaps, who may decide, and the balance", () => {
  const w = world(), { owner, call, refuses } = w;
  const boss = hrPerson(w, "Lena"), ali = hrPerson(w, "Ali"), mgr = hrPerson(w, "Mona", { role: "manager" });
  const lead = staff(w, { name: "Sample Lead", user_id: boss.id }), e = staff(w, { name: "Sample Ali", user_id: ali.id, manager_id: lead.id });
  const req = call(ali, "POST", "leave-requests", { employee_id: e.id, start_date: "2027-03-01", end_date: "2027-03-10", reason: "Sample trip" }).record;
  assert.deepEqual([req.days, req.calendar_days, req.status, req.type, req.employee_name, req.can_decide], [8, 10, "pending", "annual", "Sample Ali", false]);
  refuses(409, () => call(ali, "POST", "leave-requests", { employee_id: e.id, start_date: "2027-03-10", end_date: "2027-03-12" }));  // overlaps
  refuses(400, () => call(ali, "POST", "leave-requests", { employee_id: e.id, start_date: "2027-03-13", end_date: "2027-03-14" }));  // a weekend
  refuses(400, () => call(ali, "POST", "leave-requests", { employee_id: e.id, start_date: "2027-04-10", end_date: "2027-04-01" }));
  refuses(400, () => call(ali, "POST", "leave-requests", { employee_id: e.id, type: "holiday", start_date: "2027-04-01", end_date: "2027-04-02" }));
  call(owner, "PUT", "settings", { entity: "shortlist", key: "hr.weekend", value: [5] });                                              // Friday only
  assert.equal(call(ali, "PATCH", `leave-requests/${req.id}`, { end_date: "2027-03-11" }).record.days, 10);
  call(owner, "PUT", "settings", { entity: "shortlist", key: "hr.weekend", value: [6, 0] });
  assert.equal(call(ali, "PATCH", `leave-requests/${req.id}`, { end_date: "2027-03-10", status: "approved" }).record.status, "pending");   // status cannot be set by hand

  refuses(403, () => call(ali, "POST", `leave-requests/${req.id}/approve`));          // never your own
  refuses(403, () => call(hrPerson(w, "Omar"), "POST", `leave-requests/${req.id}/approve`));
  assert.equal(call(boss, "GET", `leave-requests/${req.id}`).record.can_decide, true); // the line manager may
  assert.equal(call(mgr, "GET", `leave-requests/${req.id}`).record.can_decide, true);
  const before = call(owner, "GET", `employees/${e.id}`).record.leave;
  assert.equal(call(boss, "POST", `leave-requests/${req.id}/approve`, { note: "Enjoy" }).record.status, "approved");
  refuses(409, () => call(owner, "POST", `leave-requests/${req.id}/reject`)); refuses(409, () => call(ali, "PATCH", `leave-requests/${req.id}`, { end_date: "2027-03-09" }));
  const after = call(owner, "GET", `employees/${e.id}`).record.leave;
  assert.equal(after.taken, 10); assert.equal(after.balance, round(before.balance - 10));   // annual leave comes off in calendar days
  const sick = call(mgr, "POST", "leave-requests", { employee_id: e.id, type: "sick", start_date: days(-1), end_date: days(5) }).record;
  call(mgr, "POST", `leave-requests/${sick.id}/approve`);
  assert.equal(call(owner, "GET", `employees/${e.id}`).record.leave.taken, 10);        // sick leave does not touch the balance
  const sum = call(owner, "GET", "hr-summary");
  assert.deepEqual(sum.away.map((a) => [a.name, a.type, a.now]), [["Sample Ali", "sick", true]]); assert.match(sum.leave_rule, /30 calendar days/);
  assert.equal(call(owner, "GET", "hr-summary", null, { entity: "atc" }).away.length, 0);
  assert.equal(call(ali, "POST", `leave-requests/${req.id}/cancel`).record.status, "cancelled");
  assert.equal(call(owner, "GET", `employees/${e.id}`).record.leave.taken, 0);
  call(owner, "PATCH", `employees/${e.id}`, { leave_adjust: 5 });
  assert.equal(call(owner, "GET", `employees/${e.id}`).record.leave.balance, round(after.balance + 15));
});

test("payroll register: basic + allowances - deductions = net, draft to approved to paid, and the CSV", () => {
  const w = world(), { owner, call, raw, refuses } = w;
  const a = staff(w, { name: "Sample Amal" }, { basic: 9000, allowances: 3000 }), b = staff(w, { name: "Sample, Bilal" }, { basic: 6000.5, allowances: 0 });
  staff(w, { name: "Sample No Pay" }); staff(w, { name: "Sample ATC", entity: "atc" }, { basic: 5000, allowances: 0 }); staff(w, { name: "Sample Later", start_date: "2027-04-01" }, { basic: 1, allowances: 0 });
  const un = call(owner, "POST", "leave-requests", { employee_id: a.id, type: "unpaid", start_date: "2027-02-27", end_date: "2027-03-03" }).record;
  call(owner, "POST", `leave-requests/${un.id}/approve`);
  refuses(400, () => call(owner, "POST", "payroll", { entity: "shortlist", month: "March" }));
  const run = call(owner, "POST", "payroll", { entity: "shortlist", month: "2027-03" }).run;
  assert.deepEqual(run.lines.map((l) => [l.name, l.basic, l.allowances, l.unpaid_days, l.deductions, l.net]), [["Sample Amal", 9000, 3000, 3, 900, 11100], ["Sample, Bilal", 6000.5, 0, 0, 0, 6000.5]]);
  assert.deepEqual([run.status, run.total_basic, run.total_allowances, run.total_deductions, run.total_net, run.currency], ["draft", 15000.5, 3000, 900, 17100.5, "AED"]);
  refuses(409, () => call(owner, "POST", "payroll", { entity: "shortlist", month: "2027-03" }));
  const edited = call(owner, "PATCH", `payroll/${run.id}`, { lines: [{ employee_id: b.id, deductions: 250.25, note: "=Sample advance" }] }).run;
  assert.equal(edited.lines[1].net, 5750.25); assert.equal(edited.total_net, 16850.25);
  refuses(409, () => call(owner, "POST", `payroll/${run.id}/paid`));
  assert.equal(call(owner, "POST", `payroll/${run.id}/approve`).run.status, "approved");
  refuses(409, () => call(owner, "PATCH", `payroll/${run.id}`, { lines: [] })); refuses(409, () => call(owner, "DELETE", `payroll/${run.id}`));
  const paid = call(owner, "POST", `payroll/${run.id}/paid`, { paid_at: "2027-03-28" }).run; assert.deepEqual([paid.status, paid.paid_at], ["paid", "2027-03-28"]);
  const csv = raw(owner, "GET", `payroll/${run.id}/csv`).binary; assert.equal(csv.mime, "text/csv"); assert.equal(csv.name, "payroll-shortlist-2027-03.csv");
  const text = new TextDecoder().decode(csv.bytes); assert.equal(text, payrollCsv(paid));
  assert.deepEqual(text.trim().split("\n"), ["Employee,Role,Basic,Allowances,Deductions,Net,Note", "Sample Amal,,9000,3000,900,11100,3 unpaid leave days", '"Sample, Bilal",,6000.5,0,250.25,5750.25,\'=Sample advance',
    "Total,,15000.5,3000,1150.25,16850.25,2027-03 · paid · AED"]);
  assert.equal(call(owner, "GET", "payroll").runs[0].lines, undefined); assert.equal(call(owner, "GET", "payroll", null, { entity: "atc" }).runs.length, 0);
  refuses(400, () => call(owner, "POST", "payroll", { entity: "atc", month: "2020-01" }));    // nobody was on the books then
});

test("the People agent: documents, probation, anniversaries, birthdays, waiting leave and the payroll reminder", () => {
  const w = world(), { owner, call, sql } = w, today = "2027-03-10";
  const e = staff(w, { name: "Sample Amal", start_date: "2025-03-14", passport_expiry: "2027-05-01", visa_expiry: "2027-04-01", eid_expiry: "2027-03-12", labour_card_expiry: "2027-08-01", date_of_birth: "1990-03-15" }, { basic: 9000, allowances: 0 });
  const n = staff(w, { name: "Sample New", start_date: "2026-09-20", probation_end: "2027-03-20" });
  const round1 = peopleRound(w.sys(), today), titles = round1.map((p) => p.title);
  assert.deepEqual(round1.filter((p) => p.payload.ref_id === e.id).map((p) => p.dedupe), [`hr:doc:${e.id}:passport:2027-05-01:60`, `hr:doc:${e.id}:visa:2027-04-01:30`, `hr:doc:${e.id}:emirates-id:2027-03-12:7`,
    `hr:anniversary:${e.id}:2027-03-14`, `hr:birthday:${e.id}:2027-03-15`]);
  assert.ok(titles.includes("Work anniversary: Sample Amal, 2 years on 2027-03-14")); assert.ok(titles.includes("Probation review: Sample New (ends 2027-03-20)"));
  assert.ok(round1.every((p) => p.kind === "task.create" && p.entity === "shortlist"));
  assert.equal(round1.find((p) => /passport/.test(p.title)).payload.due, "2027-04-17");
  assert.ok(peopleRound(w.sys(), "2027-03-13").some((p) => p.title.startsWith("Expired: emirates id of Sample Amal")));
  assert.deepEqual(peopleRound(w.sys(), "2027-03-25").filter((p) => p.kind === "payroll.run").map((p) => [p.entity, p.payload.month, p.dedupe]), [["shortlist", "2027-03", "hr:payroll:shortlist:2027-03"]]);
  call(owner, "POST", "payroll", { entity: "shortlist", month: "2027-03" });
  assert.equal(peopleRound(w.sys(), "2027-03-26").filter((p) => p.kind === "payroll.run").length, 0);     // already prepared

  // the real round, on today's date: a document 5 days out becomes a task by itself, once
  call(owner, "PATCH", `employees/${n.id}`, { visa_expiry: days(5), probation_end: days(40) }); call(owner, "PATCH", `employees/${e.id}`, { passport_expiry: "", visa_expiry: "", eid_expiry: "", date_of_birth: "", start_date: days(-400) });
  const lv = call(owner, "POST", "leave-requests", { employee_id: n.id, start_date: days(20), end_date: days(27) }).record;
  call(owner, "POST", "payroll", { entity: "shortlist", month: days(0).slice(0, 7) }); // this month is prepared, so the payroll reminder (from the 25th) stays out of this round on any date
  assert.deepEqual(w.agents("people").map((r) => [r.done, r.proposed, r.error]), [[1, 0, null]]);
  const t = call(owner, "GET", "tasks", null, { ref_type: "employee", ref_id: n.id }).tasks;
  assert.equal(t.length, 1); assert.match(t[0].title, /^Renew: residence visa of Sample New/); assert.equal(t[0].due, days(0));
  assert.deepEqual(w.agents("people").map((r) => [r.done, r.proposed, r.skipped]), [[0, 0, 1]]);
  sql.run("UPDATE leave_requests SET created_at = ? WHERE id = ?", new Date(Date.now() - 3 * 864e5).toISOString(), lv.id);   // now waiting three days
  assert.equal(w.agents("people")[0].proposed, 1);
  const p = call(owner, "GET", "proposals").proposals[0];
  assert.equal(p.kind, "leave.approve"); assert.equal(p.area, "hr"); assert.deepEqual(p.payload, { leave_id: lv.id });
  w.refuses(404, () => call(w.person("Sam"), "GET", `proposals/${p.id}`));           // HR proposals stay inside HR
  assert.equal(call(owner, "POST", `proposals/${p.id}/approve`).proposal.status, "executed");
  assert.equal(call(owner, "GET", `leave-requests/${lv.id}`).record.status, "approved");
});

test("proposal kinds: leave and payroll never run by themselves; onboarding opens the record and its checklist", () => {
  const w = world(), { owner, call, refuses } = w;
  const e = staff(w, { name: "Sample Amal" }, { basic: 4000, allowances: 1000 });
  const lv = call(owner, "POST", "leave-requests", { employee_id: e.id, start_date: "2027-05-03", end_date: "2027-05-04" }).record;
  const kinds = Object.fromEntries(call(owner, "GET", "me").actions.map((a) => [a.kind, a]));
  assert.deepEqual(["leave.approve", "payroll.run", "employee.onboard"].map((k) => [kinds[k].area, kinds[k].auto]), [["hr", "ask"], ["hr", "ask"], ["hr", "ask"]]);
  for (const k of ["leave.approve", "payroll.run"]) call(owner, "PUT", "settings", { entity: "*", key: `auto.${k}`, value: "auto" });   // even if an owner lets them run
  const p1 = w.sys().act({ entity: "shortlist", kind: "leave.approve", title: "Approve leave", payload: { leave_id: lv.id } });
  const p2 = w.sys().act({ entity: "shortlist", kind: "payroll.run", title: "Run payroll", payload: { month: "2027-05" } });
  assert.deepEqual([p1.status, p2.status], ["pending", "pending"]); assert.match(p1.flags[0], /decided by a person/); assert.match(p2.flags[0], /started by an owner/);
  assert.equal(call(owner, "GET", `leave-requests/${lv.id}`).record.status, "pending"); assert.equal(call(owner, "GET", "payroll").runs.length, 0);
  const mgr = hrPerson(w, "Mona", { role: "manager" });
  refuses(403, () => call(mgr, "POST", `proposals/${p2.id}/approve`));                // payroll needs an owner
  assert.deepEqual(call(owner, "POST", `proposals/${p2.id}/approve`).proposal.result, { resource: "payroll", id: 1 });
  assert.equal(call(owner, "GET", "payroll/1").run.total_net, 5000);
  assert.equal(call(mgr, "POST", `proposals/${p1.id}/approve`).proposal.status, "executed");
  assert.equal(call(owner, "GET", `leave-requests/${lv.id}`).record.status, "approved");
  const wrong = w.sys().act({ entity: "atc", kind: "leave.approve", title: "Cross-entity", payload: { leave_id: lv.id } });
  refuses(400, () => call(owner, "POST", `proposals/${wrong.id}/approve`));

  const p3 = w.sys().act({ entity: "atc", kind: "employee.onboard", title: "New joiner: Sample Efua", payload: { name: "Sample Efua", role_title: "Analyst", start_date: days(10) } });
  assert.equal(p3.status, "pending");
  const res = call(owner, "POST", `proposals/${p3.id}/approve`).proposal.result;
  const emp = call(owner, "GET", `employees/${res.id}`).record; assert.deepEqual([emp.entity, emp.name, emp.role_title, emp.status], ["atc", "Sample Efua", "Analyst", "active"]);
  const tasks = call(owner, "GET", "tasks", null, { ref_type: "employee", ref_id: emp.id }).tasks;
  assert.equal(tasks.length, 10); assert.ok(tasks.every((t) => t.entity === "atc" && t.title.endsWith("· Sample Efua") && t.due >= days(10)));
  assert.deepEqual(call(owner, "GET", "playbooks", null, { area: "hr" }).playbooks.map((p) => [p.entity, p.name]), [["atc", "Staff onboarding"]]);
  refuses(409, () => call(owner, "POST", `employees/${emp.id}/onboard`));             // only once
  refuses(403, () => call(w.person("Sam"), "GET", `employees/${emp.id}`));
});

test("hiring: a CV becomes a candidate with a fit score, and a hire becomes a member of staff", async () => {
  const w = world(), { owner, call } = w;
  assert.deepEqual(call(owner, "GET", "pipelines").pipelines.filter((p) => p.area === "hr").map((p) => [p.id, p.entity, p.stages.join(">"), p.closed.join(",")]),
    [["hiring", "shortlist", "Applied>Screen>Interview>Offer>Hired", "Hired,Rejected"], ["hiring-atc", "atc", "Applied>Screen>Interview>Offer>Hired", "Hired,Rejected"]]);
  const sam = w.person("Sam");
  assert.ok(!call(sam, "GET", "pipelines").pipelines.some((p) => p.area === "hr"));
  call(owner, "POST", "openings", { entity: "shortlist", title: "Client officer", about: "Sample opening" });
  const cv = { name: "Sample Dana", email: "dana.sample@example.com", phone: null, country: "UAE", current_role: "Coordinator", role_applied: null, experience_years: 4, skills: "client care, Arabic", summary: "Four years in client care.", fit_score: 61 };
  const file = await drop(w, "cv", cv, { fit: { best_role: "Client officer", fit_score: 82.4, reason: "Four years of matching client work." } });
  assert.deepEqual([file.status, file.kind, file.area, file.ref_type], ["filed", "cv", "hr", "deal"]);
  const got = call(owner, "GET", `deals/${file.ref_id}`), d = got.deal;
  assert.deepEqual([d.pipeline, d.stage, d.title, d.source], ["hiring", "Applied", "Sample Dana · Client officer", "cv"]); assert.match(d.ref, /^HIRE-\d{4}-0001$/);
  assert.deepEqual(d.data, { role: "Client officer", current_role: "Coordinator", experience_years: "4", skills: "client care, Arabic", fit_score: "82", cv_summary: "Four years in client care.", fit_note: "Four years of matching client work." });
  assert.equal(got.files[0].id, file.id); assert.ok(got.activities.some((a) => /Fit for Client officer: 82\/100/.test(a.text)));
  assert.equal(call(owner, "GET", "contacts").contacts[0].email, "dana.sample@example.com");
  const again = await drop(w, "cv", cv); assert.equal(again.ref_id, d.id); assert.equal(call(owner, "GET", "deals", null, { pipeline: "hiring" }).deals.length, 1);   // same person: no second card
  w.refuses(404, () => call(sam, "GET", `deals/${d.id}`)); w.refuses(404, () => call(sam, "GET", `files/${file.id}`));

  w.refuses(400, () => call(owner, "POST", `deals/${d.id}/move`, { stage: "Rejected" }));    // a reason is needed
  call(owner, "POST", `deals/${d.id}/move`, { stage: "Hired" });
  const emp = call(owner, "GET", "employees").employees[0];
  assert.deepEqual([emp.name, emp.role_title, emp.email, emp.deal_id, emp.start_date], ["Sample Dana", "Client officer", "dana.sample@example.com", d.id, days(0)]);
  assert.equal(call(owner, "GET", "tasks", null, { ref_type: "employee", ref_id: emp.id }).tasks.length, 10);
});

test("staff documents from the Inbox: matched to the person, dated, or left for review", async () => {
  const w = world(), { owner, call } = w;
  const e = staff(w, { name: "Sample Amal Rahman" }), other = staff(w, { name: "Sample Bilal Noor" });
  const doc = (o) => ({ doc_kind: "passport", person_name: "RAHMAN SAMPLE AMAL", number: "SAMPLE-P-9", expiry: "2031-02-03", nationality: "Sample", date_of_birth: "1990-01-02", ...o });
  const f1 = await drop(w, "staff_document", doc());
  assert.deepEqual([f1.status, f1.area, f1.ref_type, f1.ref_id, f1.expires], ["filed", "hr", "employee", e.id, "2031-02-03"]);
  const rec = call(owner, "GET", `employees/${e.id}`).record;
  assert.deepEqual([rec.passport_no, rec.passport_expiry, rec.nationality, rec.date_of_birth], ["SAMPLE-P-9", "2031-02-03", "Sample", "1990-01-02"]);
  assert.deepEqual(call(owner, "GET", "dated-items", null, { ref_type: "employee", ref_id: e.id })["dated-items"].map((i) => [i.kind, i.expires]), [["passport", "2031-02-03"]]);
  const f2 = await drop(w, "staff_document", doc({ doc_kind: "visa", expiry: "2028-05-05" }), { confidence: 0.5 });         // unsure: a person checks
  assert.deepEqual([f2.status, f2.ref_id], ["needs-review", e.id]); assert.equal(call(owner, "GET", `employees/${e.id}`).record.visa_expiry, null);
  const f3 = await drop(w, "staff_document", doc({ person_name: "Somebody Else", number: "SAMPLE-P-0" }));                                       // nobody matches
  assert.deepEqual([f3.status, f3.ref_type], ["needs-review", null]);
  const f4 = await drop(w, "staff_document", doc({ doc_kind: "labour_contract", person_name: "unreadable", number: null, expiry: "2029-01-01" }), { extra: { ref_type: "employee", ref_id: other.id } });
  assert.deepEqual([f4.status, f4.ref_id], ["filed", other.id]); assert.equal(call(owner, "GET", `employees/${other.id}`).record.contract_end, "2029-01-01");   // dropped on the person's own sheet
  const f5 = await drop(w, "staff_document", doc({ doc_kind: "emirates_id", person_name: null, number: "784-SAMPLE", expiry: null }), { extra: { ref_type: "employee", ref_id: other.id } });
  assert.equal(f5.status, "needs-review");
  assert.equal(call(w.person("Sam"), "GET", "inbox").files.length, 0);
});

test("seed, tiles, search and export", () => {
  const w = world(), { owner, call } = w;
  call(owner, "POST", "seed");
  const emps = call(owner, "GET", "employees").employees;
  assert.ok(emps.length >= 4); assert.ok(emps.every((e) => e.name.startsWith("Sample ") && (!e.email || e.email.endsWith("@example.com")) && e.basic_salary > 0));
  assert.equal(call(owner, "GET", "employees", null, { entity: "atc" }).employees.length, 1);
  const tiles = call(owner, "GET", "dashboard").sections.find((s) => s.id === "hr").tiles, tile = (l) => tiles.find((t) => t.label.startsWith(l));
  assert.equal(tile("Staff").value, emps.length); assert.equal(tile("Away today").value, 1); assert.equal(tile("Leave to decide").value, 1); assert.ok(tile("Staff documents").value >= 4);
  assert.ok(tile("Candidates").value >= 1); assert.equal(tile("Payroll").value, "not started");
  assert.equal(call(owner, "GET", "dashboard", null, { entity: "atc" }).sections.find((s) => s.id === "hr").tiles[0].value, 1);
  assert.ok(!call(w.person("Sam"), "GET", "dashboard").sections.some((s) => s.id === "hr"));
  const hit = call(owner, "GET", "search", null, { q: "Sample Bilal" }).results.find((r) => r.type === "Staff");
  assert.match(hit.go, /^#\/hr\/People\?id=\d+$/); assert.ok(!call(w.person("Sim"), "GET", "search", null, { q: "Sample Bilal" }).results.some((r) => r.type === "Staff"));
  assert.deepEqual(call(owner, "GET", "playbooks", null, { area: "hr" }).playbooks.map((p) => p.name).sort(), ["Staff offboarding", "Staff offboarding", "Staff onboarding", "Staff onboarding"]);
  const sum = call(owner, "GET", "hr-summary"); assert.ok(sum.docs.length >= 4 && sum.docs[0].days_left <= sum.docs.at(-1).days_left); assert.equal(sum.away[0].name, "Sample Amal Operations");
  assert.ok(w.agents("people")[0].error === null);
  const ex = call(owner, "GET", "export");
  for (const t of ["employees", "employee_pay", "leave_requests", "payroll_runs", "hr_openings"]) assert.ok(Array.isArray(ex[t]), t);
  assert.equal(ex.employee_pay.length, emps.length);
});
