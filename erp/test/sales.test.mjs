import { test } from "node:test";
import assert from "node:assert/strict";
import { world, days } from "./helper.mjs";

const ago = (n) => new Date(Date.now() - n * 864e5).toISOString();
/** Make a deal look `n` days old with no later activity. */
const age = (sql, id, n) => { sql.run("UPDATE deals SET created_at = ? WHERE id = ?", ago(n), id); sql.run("UPDATE activities SET at = ? WHERE deal_id = ?", ago(n), id); };
const lead = (extra = {}) => ({ entity: "shortlist", name: "Sample Person", phone: "+971 50 000 0001", email: "sample.person@example.com", company: "Sample Co", service: "Free zone company", message: "Sample enquiry", ...extra });

test("website intake: makes a person, a company and a deal with its source, and does not double up", () => {
  const { owner, call, refuses } = world({ aiOn: false });
  const a = call(owner, "POST", "lead-intake", lead({ source: "Website", page: "/free-zone", consent: true }));
  assert.equal(a.duplicate, false); assert.match(a.ref, /^SL-/);
  const { deal } = call(owner, "GET", `deals/${a.deal_id}`);
  assert.equal(deal.title, "Sample Co"); assert.equal(deal.source, "website"); assert.equal(deal.page, "/free-zone"); assert.equal(deal.stage, "New enquiry");
  assert.equal(deal.next_action, "First reply"); assert.equal(deal.next_date, days(0)); assert.deepEqual(deal.data, { service_line: "Free zone company", whatsapp_consent: "yes" });
  const person = call(owner, "GET", "contacts").contacts[0];
  assert.equal(person.phone, "+971500000001"); assert.equal(person.consent, 1); assert.equal(person.company_id, call(owner, "GET", "companies").companies[0].id);
  // the same person again, by phone written differently, then by email: one contact, one open deal, a note on the record
  const b = call(owner, "POST", "lead-intake", lead({ phone: "050 000 0001", email: "", message: "Second message" }));
  const c = call(owner, "POST", "lead-intake", lead({ phone: "", email: "SAMPLE.PERSON@example.com" }));
  assert.equal(b.duplicate, true); assert.equal(b.deal_id, a.deal_id); assert.equal(c.deal_id, a.deal_id);
  assert.equal(call(owner, "GET", "contacts").contacts.length, 1); assert.equal(call(owner, "GET", "deals").deals.length, 1);
  assert.ok(call(owner, "GET", `deals/${a.deal_id}`).activities.some((x) => x.text.includes("Second message")));
  // once the first deal is closed, a new enquiry opens a new one for the same person
  call(owner, "POST", `deals/${a.deal_id}/move`, { stage: "No reply" });
  const d = call(owner, "POST", "lead-intake", lead());
  assert.equal(d.duplicate, false); assert.equal(d.known_contact, true); assert.equal(call(owner, "GET", "contacts").contacts.length, 1);
  // an ATC enquiry lands in the ATC pipeline
  const t = call(owner, "POST", "lead-intake", lead({ entity: "atc", name: "Sample Trader", email: "trader@example.com", phone: "", service: "Sample goods" }));
  assert.equal(call(owner, "GET", `deals/${t.deal_id}`).deal.pipeline, "atc"); assert.equal(call(owner, "GET", `deals/${t.deal_id}`).deal.data.goods, "Sample goods");
  refuses(400, () => call(owner, "POST", "lead-intake", { entity: "shortlist", name: "No details" }));
  refuses(400, () => call(owner, "POST", "lead-intake", { entity: "shortlist", phone: "+971500000009" }));
  refuses(400, () => call(owner, "POST", "lead-intake", lead({ email: "not-an-email" })));
  assert.equal(call(owner, "POST", "lead-intake", lead({ name: "Robot", hp: "filled" })).ignored, true);
  assert.ok(call(owner, "GET", "lead-intake").fields.name);
});

test("fences: area, entity and role on every sales address", () => {
  const { owner, call, refuses, person } = world({ aiOn: false });
  const a = call(owner, "POST", "lead-intake", lead()), t = call(owner, "POST", "lead-intake", lead({ entity: "atc", name: "Sample Trader", email: "trader@example.com", phone: "" }));
  const hr = person("Hana", { areas: ["hr"] }), atc = person("Adel", { entities: ["atc"] }), ro = person("Rima", { role: "readonly" }), staff = person("Sam");
  for (const path of ["sales-report", "sales-followups", "lead-intake", "sales-message"]) refuses(403, () => call(hr, "GET", path));
  refuses(403, () => call(hr, "POST", "lead-intake", lead()));
  refuses(403, () => call(atc, "POST", "lead-intake", lead())); // Shortlist is not theirs
  refuses(403, () => call(ro, "POST", "lead-intake", lead()));
  refuses(403, () => call(ro, "POST", "sales-ai", { deal_id: a.deal_id, job: "qualify" }));
  refuses(403, () => call(staff, "POST", "lead-intake/link", { entity: "shortlist" }));
  refuses(403, () => call(staff, "POST", "sales-message/starters", { entity: "shortlist" }));
  refuses(404, () => call(atc, "POST", "sales-message", { deal_id: a.deal_id, text: "Hello" }));
  refuses(404, () => call(atc, "POST", "sales-ai", { deal_id: a.deal_id, job: "qualify" }));
  assert.deepEqual(call(atc, "GET", "sales-followups").deals.map((d) => d.id), [t.deal_id]);
  assert.equal(call(atc, "GET", "sales-report", null, { days: 0 }).totals.leads, 1);
  assert.equal(call(owner, "GET", "sales-report", null, { days: 0 }).totals.leads, 2);
  assert.equal(call(owner, "GET", "sales-report", null, { days: 0, entity: "shortlist" }).totals.leads, 1); // the entity switch
  assert.equal(call(hr, "GET", "dashboard").sections.some((s) => s.id === "sales"), false);
  refuses(405, () => call(owner, "DELETE", "sales-report"));
});

test("a private form address takes enquiries from outside without saying what is on file", () => {
  const { owner, call, pub } = world({ aiOn: false });
  const link = call(owner, "POST", "lead-intake/link", { entity: "atc", label: "ATC site form" });
  assert.equal(pub(link.token, "GET").data.brand, "Africa Trade Connect");
  const out = pub(link.token, "POST", { name: "Sample Exporter", email: "exporter@example.com", message: "Sample enquiry", source: "website", entity: "shortlist" });
  assert.deepEqual(out.data, { ok: true, message: "Thank you. We will be in touch shortly." });
  assert.deepEqual(pub(link.token, "POST", { name: "Sample Exporter", email: "exporter@example.com" }).data, out.data);
  const { deals } = call(owner, "GET", "deals");
  assert.equal(deals.length, 1); assert.equal(deals[0].entity, "atc"); assert.equal(deals[0].pipeline, "atc"); // the link decides the entity, not the form
  assert.throws(() => pub(link.token, "POST", { name: "No way to reach" }), (e) => e.status === 400);
  assert.throws(() => pub("x".repeat(32), "POST", { name: "Sample", email: "s@example.com" }), (e) => e.status === 404);
});

test("message writer: fills the blanks, makes the WhatsApp or email link, and keeps the sent message on the record", () => {
  const { owner, call, refuses } = world({ aiOn: false });
  const a = call(owner, "POST", "lead-intake", lead({ name: "Sample Person" }));
  const added = call(owner, "POST", "sales-message/starters", { entity: "shortlist" }).added;
  assert.ok(added.length >= 4); assert.equal(call(owner, "POST", "sales-message/starters", { entity: "shortlist" }).added.length, 0);
  const wa = call(owner, "POST", "templates", { entity: "shortlist", channel: "whatsapp", name: "Hello", body: "Hi {{first_name}} of {{company}}, about {{service}} ({{ref}}). {{unknown}} - {{my_name}}, {{brand}}" }).record;
  const m = call(owner, "POST", "sales-message", { deal_id: a.deal_id, template_id: wa.id });
  assert.equal(m.text, `Hi Sample of Sample Co, about Free zone company (${a.ref}). {{unknown}} - owner, Shortlist`);
  assert.deepEqual(m.missing, ["unknown"]); assert.equal(m.channel, "whatsapp");
  assert.equal(m.link, `https://wa.me/971500000001?text=${encodeURIComponent(m.text)}`);
  const mail = call(owner, "POST", "sales-message", { contact_id: a.contact_id, channel: "email", subject: "From {{brand}}", text: "Dear {{name}}" });
  assert.equal(mail.link, `mailto:sample.person@example.com?subject=${encodeURIComponent("From Shortlist")}&body=${encodeURIComponent("Dear Sample Person")}`);
  // keeping it on the record sets the next step and counts as a touch
  const sent = call(owner, "POST", "sales-message", { deal_id: a.deal_id, text: "Hello again", log: true, next_date: days(3), next_action: "Call back" });
  assert.equal(sent.logged, true);
  const got = call(owner, "GET", `deals/${a.deal_id}`);
  assert.equal(got.deal.next_date, days(3)); assert.equal(got.deal.next_action, "Call back"); assert.ok(got.activities.some((x) => x.kind === "message" && x.text === "Sent by WhatsApp: Hello again"));
  refuses(400, () => call(owner, "POST", "sales-message", { deal_id: a.deal_id }));
  refuses(400, () => call(owner, "POST", "sales-message", { text: "Nobody" }));
  refuses(400, () => call(owner, "POST", "sales-message", { deal_id: a.deal_id, text: "x", channel: "fax" }));
  // ATC wording: no link is made, the message cannot be logged, and a Shortlist template cannot be used on an ATC deal
  const t = call(owner, "POST", "lead-intake", lead({ entity: "atc", name: "Sample Trader", email: "trader@example.com", phone: "+971500000002" }));
  const bad = call(owner, "POST", "sales-message", { deal_id: t.deal_id, text: "We can arrange financing for you" });
  assert.equal(bad.link, null); assert.match(bad.flags[0], /ATC wording/);
  refuses(400, () => call(owner, "POST", "sales-message", { deal_id: t.deal_id, text: "A loan is possible", log: true }));
  refuses(400, () => call(owner, "POST", "sales-message", { deal_id: t.deal_id, template_id: wa.id }));
  assert.ok(call(owner, "POST", "sales-message", { deal_id: t.deal_id, text: "We can introduce you to buyers" }).link.startsWith("https://wa.me/971500000002?text="));
  // someone with no phone gets no WhatsApp link
  const n = call(owner, "POST", "lead-intake", lead({ name: "Sample Email Only", phone: "", email: "only@example.com", company: "" }));
  assert.equal(call(owner, "POST", "sales-message", { deal_id: n.deal_id, text: "Hi" }).link, null);
});

test("follow-up discipline: new leads not answered, deals gone quiet, missing and overdue next steps", () => {
  const { sql, owner, call } = world({ aiOn: false });
  const mk = (title, extra = {}) => call(owner, "POST", "deals", { pipeline: "shortlist-sales", title, ...extra }).deal;
  const fresh = mk("Sample fresh", { next_action: "Call", next_date: days(2) }), untouched = mk("Sample untouched", { next_action: "Call", next_date: days(1) });
  const quiet = mk("Sample quiet", { stage: "Qualified", next_action: "Call", next_date: days(-2) }), none = mk("Sample no step", { stage: "Contacted" }), shut = mk("Sample shut");
  age(sql, untouched.id, 2); age(sql, quiet.id, 20); call(owner, "POST", `deals/${shut.id}/move`, { stage: "No reply" });
  call(owner, "POST", `deals/${quiet.id}/activities`, { kind: "call", text: "Spoke" }); sql.run("UPDATE activities SET at = ? WHERE deal_id = ? AND kind = 'call'", ago(9), quiet.id);
  const f = call(owner, "GET", "sales-followups"), by = Object.fromEntries(f.deals.map((d) => [d.id, d]));
  assert.deepEqual(f.counts, { open: 4, untouched: 1, stale: 1, no_next: 1, overdue: 1, healthy: 1 });
  assert.equal(by[untouched.id].untouched, true); assert.equal(by[untouched.id].quiet, 2); assert.equal(by[fresh.id].untouched, false);
  assert.equal(by[quiet.id].stale, true); assert.equal(by[quiet.id].quiet, 9); assert.equal(by[quiet.id].overdue, true); assert.equal(by[none.id].no_next, true); assert.equal(by[shut.id], undefined);
  assert.equal(f.deals.at(-1).id, fresh.id); // the ones that need something come first
  // the owners decide how many days count as quiet
  call(owner, "PUT", "settings", { entity: "shortlist", key: "sales.stale_days", value: 10 });
  assert.equal(call(owner, "GET", "sales-followups").counts.stale, 0);
  // a note from an agent is not a touch by a person
  call(owner, "PUT", "settings", { entity: "shortlist", key: "sales.stale_days", value: 7 });
  const tiles = call(owner, "GET", "dashboard").sections.find((s) => s.id === "sales").tiles;
  assert.equal(tiles.find((t) => t.label === "Open deals").value, 4); assert.equal(tiles.find((t) => t.label === "To chase").value, 2); assert.equal(tiles.find((t) => t.label === "No next step").value, 1);
  assert.equal(call(owner, "GET", "dashboard", null, { entity: "atc" }).sections.find((s) => s.id === "sales").tiles.find((t) => t.label === "Open deals").value, 0);
});

test("reports: funnel, win rate, sources, days to close, value by owner and lost reasons add up", () => {
  const { sql, owner, call, person } = world({ aiOn: false });
  const sam = person("Sam");
  const mk = (title, value, source, owner_id) => call(owner, "POST", "deals", { pipeline: "shortlist-sales", title, value, source, owner_id }).deal;
  const move = (d, stage, lost_reason) => call(owner, "POST", `deals/${d.id}/move`, { stage, lost_reason });
  const w1 = mk("Sample won 1", 10000.5, "Website", sam.id), w2 = mk("Sample won 2", 5000.25, "website", owner.id), l1 = mk("Sample lost 1", 8000, "instagram", sam.id), l2 = mk("Sample lost 2", 2000, "website", sam.id);
  const o1 = mk("Sample open 1", 7000, "instagram", sam.id), o2 = mk("Sample open 2", 3000.1, "", null);
  for (const d of [w1, w2]) { move(d, "Qualified"); move(d, "Paid"); }
  move(l1, "Proposal sent"); move(l1, "Lost", "Price"); move(l2, "No reply"); move(o1, "Proposal sent");
  sql.run("UPDATE deals SET created_at = ? WHERE id = ?", new Date(Date.parse(call(owner, "GET", `deals/${w1.id}`).deal.closed_at) - 10 * 864e5).toISOString(), w1.id);
  sql.run("UPDATE deals SET created_at = ? WHERE id = ?", new Date(Date.parse(call(owner, "GET", `deals/${w2.id}`).deal.closed_at) - 20 * 864e5).toISOString(), w2.id);
  const r = call(owner, "GET", "sales-report", null, { days: 90, pipeline: "shortlist-sales" }), t = r.totals;
  assert.equal(t.leads, 6); assert.equal(t.open, 2); assert.equal(t.open_value, 10000.1); assert.equal(t.won, 2); assert.equal(t.won_value, 15000.75); assert.equal(t.lost, 2);
  assert.equal(t.win_rate, 50); assert.equal(t.avg_days_to_close, 15); assert.equal(t.no_next_step, 2);
  assert.equal(t.forecast, 5428.59); // 7000 x 5/7 + 3000.1 x 1/7
  const stages = Object.fromEntries(r.funnels[0].stages.map((s) => [s.stage, s]));
  assert.equal(stages["New enquiry"].reached, 6); assert.equal(stages["New enquiry"].now, 1); assert.equal(stages["Proposal sent"].reached, 4); // two won, one open there, one lost from there
  assert.equal(stages["Proposal sent"].now, 1); assert.equal(stages["Paid"].reached, 2); assert.equal(stages["Paid"].share, 33);
  assert.deepEqual(r.sources.map((s) => [s.source, s.leads, s.won, s.lost, s.won_value, s.win_rate]), [["website", 3, 2, 1, 15000.75, 66.67], ["instagram", 2, 0, 1, 0, 0], ["not recorded", 1, 0, 0, 0, null]]);
  assert.deepEqual(r.owners.map((o) => [o.owner, o.open, o.open_value, o.won, o.won_value]), [["Sam", 1, 7000, 1, 10000.5], ["owner", 0, 0, 1, 5000.25], ["Nobody yet", 1, 3000.1, 0, 0]]);
  assert.deepEqual(r.lost_reasons, [{ reason: "Price", count: 1, value: 8000 }, { reason: "No reply", count: 1, value: 2000 }]);
  // deals closed before the period fall out of the win rate
  sql.run("UPDATE deals SET closed_at = ?, created_at = ? WHERE id = ?", ago(200), ago(220), w2.id);
  const short = call(owner, "GET", "sales-report", null, { days: 30 }).totals;
  assert.equal(short.won, 1); assert.equal(short.win_rate, 33.33); assert.equal(short.leads, 5);
  assert.equal(call(owner, "GET", "sales-report", null, { days: 0 }).totals.won, 2);
  assert.equal(call(owner, "GET", "sales-report", null, { pipeline: "atc" }).totals.leads, 0);
});

test("lead chaser: one task for each lead not answered, deal gone quiet or deal with no next step, never twice", () => {
  const { sql, owner, call, agents, person } = world({ aiOn: false });
  const sam = person("Sam"), mk = (title, extra = {}) => call(owner, "POST", "deals", { pipeline: "shortlist-sales", title, ...extra }).deal;
  const untouched = mk("Sample new", { next_action: "Call", next_date: days(1), owner_id: sam.id }), quiet = mk("Sample quiet", { stage: "Qualified", next_action: "Call", next_date: days(5) });
  const none = mk("Sample no step", { stage: "Contacted" }); mk("Sample fine", { next_action: "Call", next_date: days(1) });
  const shut = mk("Sample shut"); age(sql, shut.id, 30); call(owner, "POST", `deals/${shut.id}/move`, { stage: "No reply" });
  age(sql, untouched.id, 2); age(sql, quiet.id, 12);
  assert.deepEqual(agents("lead-chaser"), [{ agent: "lead-chaser", proposed: 0, done: 3, skipped: 0, error: null }]);
  const tasks = call(owner, "GET", "tasks").tasks, titles = tasks.map((t) => t.title).sort();
  assert.deepEqual(titles, ["Agree a next step: Sample no step", "Follow up: Sample quiet (quiet for 12 days)", "Reply to the new lead: Sample new"]);
  const first = tasks.find((t) => t.title.startsWith("Reply"));
  assert.equal(first.ref_type, "deal"); assert.equal(first.ref_id, untouched.id); assert.equal(first.owner_id, sam.id); assert.equal(first.due, days(0)); assert.equal(first.entity, "shortlist");
  assert.equal(call(owner, "GET", `deals/${untouched.id}`).tasks.length, 1);
  assert.equal(agents("lead-chaser")[0].skipped, 3); assert.equal(call(owner, "GET", "tasks").tasks.length, 3);
  const p = call(owner, "GET", "proposals", null, { status: "auto" }).proposals;
  assert.ok(p.every((x) => x.area === "sales" && x.kind === "task.create"));
  // when the owners want to be asked first, the tasks wait in Approvals
  call(owner, "PUT", "settings", { entity: "*", key: "auto.task.create", value: "ask" });
  const later = mk("Sample later", { stage: "Contacted" });
  assert.equal(agents("lead-chaser")[0].proposed, 1);
  assert.equal(call(owner, "GET", "proposals").proposals[0].payload.ref_id, later.id);
});

test("AI lead scoring: a new lead is queued, scored, and the score lands on the deal", async () => {
  const { owner, call, raw, ai, sql } = world();
  const made = raw(owner, "POST", "lead-intake", lead({ message: "Sample enquiry: need a licence and two visas this month" }));
  assert.equal(made.wake, true);
  const id = made.data.deal_id;
  assert.deepEqual(sql.all("SELECT kind, ref_id FROM ai_jobs").map((j) => [j.kind, j.ref_id]), [["lead.qualify", id]]);
  sql.run("UPDATE deals SET next_action = NULL, next_date = NULL WHERE id = ?", id);
  await ai((req) => { assert.match(req.system, /Shortlist is a business-setup firm/); assert.match(req.content[0].text, /two visas this month/); assert.deepEqual(req.schema.required, ["score", "reasons", "next_step", "service"]);
    return { score: 140, reasons: ["Clear timeline", "Named service"], next_step: "Call today to confirm the activity", service: "Free zone company" }; });
  const got = call(owner, "GET", `deals/${id}`), q = got.deal.data.qualify;
  assert.equal(q.score, 100); assert.equal(q.band, "hot"); assert.deepEqual(q.reasons, ["Clear timeline", "Named service"]);
  assert.equal(got.deal.next_action, "Call today to confirm the activity"); assert.equal(got.deal.next_date, days(0)); assert.equal(got.deal.data.service_line, "Free zone company"); // what the form said is kept
  assert.ok(got.activities.some((a) => a.kind === "note" && a.text.startsWith("Lead score 100 of 100 (hot).")));
  const done = call(owner, "GET", "proposals", null, { status: "auto" }).proposals[0];
  assert.equal(done.kind, "lead.score"); assert.equal(done.area, "sales"); assert.deepEqual(done.result, { deal_id: id, score: 100, band: "hot" });
  assert.equal(call(owner, "GET", "sales-followups").deals[0].score, 100);
  assert.equal(call(owner, "GET", "sales-followups").deals[0].untouched, false); // the AI's note is not a person's touch, but the lead is not a day old
  // a person can ask again; editing other details keeps the score
  assert.equal(call(owner, "POST", "sales-ai", { deal_id: id, job: "qualify" }).ai, true);
  await ai(() => ({ score: 35, reasons: ["Only asked for a price"], next_step: "Send the price guide", service: "Mainland licence" }));
  call(owner, "PATCH", `deals/${id}`, { data: { visas: 2 } });
  const again = call(owner, "GET", `deals/${id}`).deal;
  assert.equal(again.data.qualify.score, 35); assert.equal(again.data.qualify.band, "cold"); assert.equal(again.data.visas, "2"); assert.equal(again.next_action, "Call today to confirm the activity");
  // moved deals, other pipelines and switched-off AI queue nothing
  const before = sql.all("SELECT COUNT(*) AS n FROM ai_jobs")[0].n;
  call(owner, "POST", `deals/${id}/move`, { stage: "Contacted" }); call(owner, "POST", "deals", { pipeline: "shortlist-sales", title: "Sample late entry", stage: "Qualified" });
  call(owner, "POST", "deals", { pipeline: "shortlist-delivery", title: "Sample delivery" });
  assert.equal(sql.all("SELECT COUNT(*) AS n FROM ai_jobs")[0].n, before);
  const off = world({ aiOn: false });
  off.call(off.owner, "POST", "lead-intake", lead()); assert.equal(off.sql.all("SELECT COUNT(*) AS n FROM ai_jobs")[0].n, 0);
  refuses400(() => call(owner, "POST", "sales-ai", { deal_id: id, job: "other" }));
});
const refuses400 = (fn) => assert.throws(fn, (e) => e.status === 400);

test("follow-up writer: quiet deals get an AI draft that waits for approval; approving files it and makes the send task", async () => {
  const { sql, owner, call, ai, agents, refuses, person } = world();
  const a = call(owner, "POST", "lead-intake", lead()), b = call(owner, "POST", "lead-intake", lead({ name: "Sample Other", phone: "+971500000003", email: "other@example.com", company: "Sample Other Co" }));
  const noContact = call(owner, "POST", "deals", { pipeline: "shortlist-sales", title: "Sample nobody to write to" }).deal;
  sql.run("DELETE FROM ai_jobs"); // the scoring jobs are not what this test is about
  call(owner, "POST", `deals/${a.deal_id}/move`, { stage: "Qualified" });
  age(sql, a.deal_id, 15); age(sql, noContact.id, 15);
  assert.equal(call(owner, "GET", "sales-followups").ai, true); // an ordinary request tells the module the AI is connected
  agents("follow-up-writer");
  const jobs = sql.all("SELECT * FROM ai_jobs");
  assert.deepEqual(jobs.map((j) => [j.kind, j.ref_id]), [["message.draft", a.deal_id]]); // b is fresh, the third has nobody to write to
  agents("follow-up-writer"); assert.equal(sql.all("SELECT COUNT(*) AS n FROM ai_jobs")[0].n, 1);
  await ai((req) => { assert.match(req.content[0].text, /Channel wanted: whatsapp/); assert.match(req.content[0].text, /quiet for 15 days/);
    return { channel: "whatsapp", subject: "", text: "Hello Sample, just checking whether you would still like to go ahead. Shall we speak tomorrow?", why: "Quiet for two weeks after qualifying." }; });
  const p = call(owner, "GET", "proposals").proposals[0];
  assert.equal(p.kind, "message.followup"); assert.equal(p.status, "pending"); assert.equal(p.area, "sales"); assert.equal(p.payload.deal_id, a.deal_id); assert.match(p.body, /^Hello Sample/);
  assert.equal(call(owner, "GET", `deals/${a.deal_id}`).tasks.length, 0); // nothing happened yet
  agents("follow-up-writer"); assert.equal(sql.all("SELECT COUNT(*) AS n FROM ai_jobs")[0].n, 1); // not drafted twice
  refuses(404, () => call(person("Hana", { areas: ["hr"] }), "GET", `proposals/${p.id}`));
  const done = call(owner, "POST", `proposals/${p.id}/approve`, {}).proposal;
  assert.equal(done.status, "executed"); assert.equal(done.result.resource, "tasks"); assert.equal(done.result.deal_id, a.deal_id);
  const got = call(owner, "GET", `deals/${a.deal_id}`);
  assert.equal(got.tasks.length, 1); assert.match(got.tasks[0].title, /^Send the approved WhatsApp message: Sample Co/); assert.match(got.tasks[0].notes, /Shall we speak tomorrow/);
  assert.ok(got.activities.some((x) => x.text.startsWith("Approved WhatsApp message, ready to send:")));
  // a person can ask for a draft; an ATC draft with the wrong words is flagged and cannot be approved as it is
  const t = call(owner, "POST", "lead-intake", lead({ entity: "atc", name: "Sample Trader", email: "trader@example.com", phone: "" }));
  sql.run("DELETE FROM ai_jobs");
  call(owner, "POST", "sales-ai", { deal_id: t.deal_id, job: "draft" });
  await ai((req) => { assert.match(req.system, /introducer only/); assert.match(req.content[0].text, /Channel wanted: email/); return { channel: "email", subject: "Trade financing", text: "We can arrange a loan for your shipment.", why: "Asked." }; });
  const flagged = call(owner, "GET", "proposals").proposals[0];
  assert.equal(flagged.entity, "atc"); assert.match(flagged.flags[0], /ATC wording/); assert.equal(flagged.status, "pending");
  refuses(400, () => call(owner, "POST", `proposals/${flagged.id}/approve`, {}));
  const fixed = call(owner, "POST", `proposals/${flagged.id}/approve`, { payload: { deal_id: t.deal_id, channel: "email", subject: "Introduction", text: "We can introduce you to buyers for your shipment." } }).proposal;
  assert.equal(fixed.result.channel, "email");
  // with the AI switched off the writer does nothing
  const off = world({ aiOn: false }), x = off.call(off.owner, "POST", "lead-intake", lead());
  age(off.sql, x.deal_id, 15); off.call(off.owner, "GET", "sales-followups"); off.agents("follow-up-writer");
  assert.equal(off.sql.all("SELECT COUNT(*) AS n FROM ai_jobs")[0].n, 0);
});

test("weekly digest: one per entity per week, filed as an event", () => {
  const { sql, owner, call, agents } = world({ aiOn: false });
  const a = call(owner, "POST", "deals", { pipeline: "shortlist-sales", title: "Sample A", value: 1000 }).deal, b = call(owner, "POST", "deals", { pipeline: "shortlist-sales", title: "Sample B", value: 2500.5 }).deal;
  call(owner, "POST", "deals", { pipeline: "shortlist-sales", title: "Sample C", value: 400 }); call(owner, "POST", `deals/${a.id}/move`, { stage: "Paid" }); age(sql, b.id, 10);
  assert.deepEqual(agents("pipeline-digest"), [{ agent: "pipeline-digest", proposed: 0, done: 1, skipped: 0, error: null }]); // nothing for ATC: it has no deals
  const p = call(owner, "GET", "proposals", null, { status: "auto" }).proposals[0];
  assert.equal(p.kind, "sales.digest"); assert.equal(p.entity, "shortlist"); assert.match(p.title, /^Shortlist pipeline this week: 2 new, 1 won, 1 to chase$/);
  assert.deepEqual({ ...p.payload, week: null }, { week: null, new: 2, won: 1, won_value: 1000, lost: 0, open: 2, open_value: 2900.5, stale: 1, no_next_step: 2 });
  assert.equal(new Date(p.payload.week + "T00:00:00Z").getUTCDay(), 1); // weeks start on Monday
  const ev = call(owner, "GET", "events", null, { action: "digest" }).events;
  assert.equal(ev.length, 1); assert.equal(ev[0].after.open_value, 2900.5); assert.equal(ev[0].area, "sales");
  assert.equal(agents("pipeline-digest")[0].skipped, 1);
  assert.equal(call(owner, "GET", "dashboard").feed.some((f) => f.kind === "sales.digest"), true);
});

test("search, the action list, the sample records and the export", async () => {
  const { owner, call, agents, ai, sql } = world();
  const acts = call(owner, "GET", "me").actions;
  assert.equal(acts.find((x) => x.kind === "lead.score").auto, "auto"); assert.equal(acts.find((x) => x.kind === "message.followup").auto, "ask"); assert.equal(acts.find((x) => x.kind === "sales.digest").auto, "auto");
  assert.deepEqual(call(owner, "GET", "agents").agents.filter((x) => x.area === "sales").map((x) => x.id), ["lead-chaser", "follow-up-writer", "pipeline-digest"]);
  call(owner, "POST", "seed");
  assert.equal(sql.all("SELECT COUNT(*) AS n FROM ai_jobs WHERE kind IN ('lead.qualify','message.draft')")[0].n, 0); // sample records do not spend AI calls
  const deals = call(owner, "GET", "deals").deals.filter((d) => ["shortlist-sales", "atc"].includes(d.pipeline));
  assert.ok(deals.length >= 7); assert.ok(deals.every((d) => /sample/i.test(d.title))); // other departments may add sample deals of their own
  assert.ok(call(owner, "GET", "contacts").contacts.filter((c) => c.source).every((c) => c.name.startsWith("Sample") && c.email.endsWith("@example.com")));
  const r = call(owner, "GET", "sales-report", null, { days: 0 });
  assert.ok(r.totals.won >= 1); assert.ok(r.totals.won_value >= 32000); assert.ok(r.totals.lost >= 1); assert.ok(r.lost_reasons.some((x) => x.reason === "Sample reason: price"));
  const c = call(owner, "GET", "sales-followups").counts;
  assert.ok(c.untouched >= 2); assert.ok(c.stale >= 2); assert.ok(c.no_next >= 2);
  assert.ok(call(owner, "GET", "templates").templates.filter((t) => t.name === "First reply").length === 2);
  // search: a deal found by its person's details, and a template by its words
  const found = call(owner, "GET", "search", null, { q: "sample.founder.one" }).results;
  assert.ok(found.some((x) => x.type === "Deal" && x.title === "Sample Bakery LLC" && x.go.startsWith("#/sales/Pipeline?deal=")));
  assert.ok(call(owner, "GET", "search", null, { q: "short call today" }).results.some((x) => x.type === "Message template"));
  // the agents run on the sample records without a problem, and the drafts wait for approval
  for (const id of ["lead-chaser", "follow-up-writer", "pipeline-digest"]) assert.equal(agents(id)[0].error, null);
  sql.run("DELETE FROM ai_jobs WHERE kind NOT IN ('lead.qualify', 'message.draft')"); // other departments' jobs are theirs to test
  await ai((req) => (req.schema.required.includes("text") ? { channel: "whatsapp", subject: "", text: "Hello, a sample follow-up.", why: "Sample." } : { score: 50, reasons: ["Sample"], next_step: "Call", service: "Sample" }));
  assert.ok(call(owner, "GET", "proposals").proposals.some((p) => p.kind === "message.followup"));
  const dump = call(owner, "GET", "export");
  assert.ok(dump.deals.length >= 7); assert.ok(dump.templates.length >= 10);
});
