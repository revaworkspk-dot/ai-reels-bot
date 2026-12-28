// Sales > Leads (owners, 28 Dec 2026): an outcome with one Save on every lead, the lead's WhatsApp chat on its sheet, the step it is at and
// what comes next, a fast triage list, and the follow-up template to unanswered WhatsApp chats (counted and priced first, sent only on a
// confirm). Sample data only.
import { test } from "node:test";
import assert from "node:assert/strict";
import { world, days } from "./helper.mjs";
import { takeHook } from "../src/whatsapp.js";
import { runLeads, sendStaffReplies, ACK } from "../src/leads.js";

let seq = 0;
const LEAD = "923000000001", LEAD2 = "923000000002", LEAD3 = "971500000077"; // sample numbers
const hook = (from, msg, name = "Sample Founder") => ({ object: "whatsapp_business_account", entry: [{ id: "0", changes: [{ field: "messages", value: { messaging_product: "whatsapp",
  contacts: [{ wa_id: from, profile: { name } }], messages: [{ id: `wamid.t${++seq}`, timestamp: String(Math.floor(Date.now() / 1000)), from, ...msg }] } }] }] });
const text = (body) => ({ type: "text", text: { body } });
const button = (payload, title) => ({ type: "button", button: { payload, text: title } });
function meta() { const sent = []; return { sent, send: async (m) => { sent.push(m); return `wamid.out${sent.length}`; }, read: async () => {}, media: async () => ({ bytes: new Uint8Array(4), mime: "image/png" }) }; }
function setup() {
  const w = world({ aiOn: false }), tx = (fn) => fn(w.sql), wa = meta();
  w.call(w.owner, "PATCH", `users/${w.owner.id}`, { phone: "+971 50 000 0003" });
  const runL = (at = Date.now() + 60000) => runLeads({ tx, ai: null, wa, opts: w.opts, base: "https://desk.example.com", at });
  /** A WhatsApp lead that wrote and got the automatic acknowledgement. */
  const chat = async (from = LEAD, words = "Hi, I want a company in Dubai", name = "Sample Founder") => { takeHook(w.sql, hook(from, text(words), name)); await runL(); return w.sql.all("SELECT * FROM wa_leads WHERE phone = ?", from)[0]; };
  /** Make a chat look as if the person last wrote `h` hours ago. */
  const hoursAgo = (id, h) => { const t = new Date(Date.now() - h * 36e5).toISOString(); w.sql.run("UPDATE wa_leads SET last_in_at = ? WHERE id = ?", t, id); w.sql.run("UPDATE wa_lead_msgs SET at = ? WHERE lead_id = ?", t, id); };
  return { ...w, tx, wa, runL, chat, hoursAgo };
}

test("outcome: one Save sets the next step, takes the chat, moves on from the first stage, and a closing outcome closes the record", async () => {
  const s = setup(), { call, owner, refuses } = s;
  const l = await s.chat(), id = l.deal_id;
  assert.ok(id);
  let sheet = call(owner, "GET", `sales-lead/${id}`);
  assert.equal(sheet.step.stage, "New enquiry"); assert.equal(sheet.step.next_stage, "Contacted"); assert.equal(sheet.outcome, null);
  assert.equal(sheet.wa.id, l.id); assert.equal(sheet.wa.waiting, true); assert.equal(sheet.wa.needs_reply, true);
  assert.deepEqual(sheet.wa.messages.map((m) => m.dir), ["in", "out"]); assert.equal(sheet.wa.messages[1].text, ACK);
  assert.equal(sheet.primary.do, "reply"); // they wrote and nobody answered: the one obvious action (replying takes the chat)
  assert.equal(sheet.outcomes.length, 8);
  refuses(400, () => call(owner, "POST", `sales-lead/${id}/outcome`, { outcome: "maybe" }));
  refuses(400, () => call(owner, "POST", `sales-lead/${id}/outcome`, { outcome: "follow_up", next_date: days(-1) }));
  const r = call(owner, "POST", `sales-lead/${id}/outcome`, { outcome: "hot", note: "Wants two visas, ready to start" });
  assert.ok(r.saved_at); assert.equal(r.moved_to, "Contacted");
  assert.equal(r.deal.next_action, "Call them"); assert.equal(r.deal.next_date, days(0)); assert.equal(r.deal.owner_id, owner.id); assert.equal(r.deal.data.outcome.key, "hot");
  sheet = call(owner, "GET", `sales-lead/${id}`);
  assert.equal(sheet.wa.owner_id, owner.id); assert.equal(sheet.wa.waiting, false); // deciding it is worth working takes the chat
  assert.ok(sheet.activities.some((a) => /Outcome: Interested: call today - Wants two visas/.test(a.text)));
  assert.ok(sheet.tasks.every((t) => !/^Reply on WhatsApp/.test(t.title) || t.status === "done")); // the Desk's reminder is dealt with
  // no answer twice: the next step says so, the count goes up
  call(owner, "POST", `sales-lead/${id}/outcome`, { outcome: "no_answer" });
  const n2 = call(owner, "POST", `sales-lead/${id}/outcome`, { outcome: "no_answer" });
  assert.equal(n2.deal.data.outcome.attempts, 2); assert.match(n2.deal.next_action, /no answer 2 times/); assert.equal(n2.deal.next_date, days(1));
  // follow up on a chosen date with my own words
  const f = call(owner, "POST", `sales-lead/${id}/outcome`, { outcome: "follow_up", next_action: "Send the free zone comparison", next_date: days(5) });
  assert.equal(f.deal.next_action, "Send the free zone comparison"); assert.equal(f.deal.next_date, days(5));
  // not a fit: closed at Lost with the reason; then reopened by an open outcome, at the stage it was at
  const x = call(owner, "POST", `sales-lead/${id}/outcome`, { outcome: "not_fit", note: "Looking for a job" });
  assert.equal(x.deal.stage, "Lost"); assert.ok(x.deal.closed_at); assert.match(x.deal.lost_reason, /^Not a fit: job or visa seeker - Looking for a job/); assert.equal(x.deal.next_date, null);
  const back = call(owner, "POST", `sales-lead/${id}/outcome`, { outcome: "nurture" });
  assert.equal(back.deal.stage, "Contacted"); assert.equal(back.deal.closed_at, null); assert.equal(back.deal.next_date, days(30));
  // lost with a reason; won opens the delivery job
  assert.equal(call(owner, "POST", `sales-lead/${id}/outcome`, { outcome: "lost" }).deal.lost_reason, "Not interested"); // a reason is optional
  assert.equal(call(owner, "POST", `sales-lead/${id}/outcome`, { outcome: "nurture" }).deal.closed_at, null);
  assert.equal(call(owner, "POST", `sales-lead/${id}/outcome`, { outcome: "lost", reason: "Price" }).deal.lost_reason, "Price");
  assert.equal(call(owner, "POST", `sales-lead/${id}/outcome`, { outcome: "lost", reason: "Chose another firm" }).deal.lost_reason, "Chose another firm"); // a new reason replaces the old
  const won = call(owner, "POST", `sales-lead/${id}/outcome`, { outcome: "won" });
  assert.equal(won.deal.stage, "Paid"); assert.ok(call(owner, "GET", "deals", null, { pipeline: "shortlist-delivery" }).deals.some((d) => d.parent_id === id));
});

test("outcome: ATC closes at its own stages, read-only people cannot save, and other entities' leads stay out of reach", () => {
  const { call, owner, person, refuses } = world({ aiOn: false });
  const a = call(owner, "POST", "lead-intake", { entity: "atc", name: "Sample Trader", email: "trader@example.com", service: "Sample goods" });
  assert.equal(call(owner, "POST", `sales-lead/${a.deal_id}/outcome`, { outcome: "not_fit" }).deal.stage, "Declined");
  const b = call(owner, "POST", "lead-intake", { entity: "atc", name: "Sample Trader Two", email: "trader2@example.com" });
  assert.equal(call(owner, "POST", `sales-lead/${b.deal_id}/outcome`, { outcome: "won" }).deal.stage, "Funded");
  const viewer = person("Vera", { role: "readonly", areas: ["sales"], entities: ["shortlist", "atc"] }), slim = person("Sana", { areas: ["sales"], entities: ["shortlist"] });
  const c = call(owner, "POST", "lead-intake", { entity: "shortlist", name: "Sample Person", email: "p@example.com" });
  refuses(403, () => call(viewer, "POST", `sales-lead/${c.deal_id}/outcome`, { outcome: "hot" }));
  refuses(404, () => call(slim, "GET", `sales-lead/${a.deal_id}`));
  assert.equal(call(slim, "POST", `sales-lead/${c.deal_id}/outcome`, { outcome: "hot" }).deal.owner_id, slim.id);
});

test("the triage list: newest first, filters by outcome, source, stage and owner, hot first, and the chats waiting for a reply", async () => {
  const s = setup(), { call, owner } = s;
  const one = await s.chat(LEAD, "Hi (ref:ad1)"), two = await s.chat(LEAD2, "Hello, I need a job visa", "Sample Seeker");
  const web = call(owner, "POST", "lead-intake", { entity: "shortlist", name: "Sample Web", email: "web@example.com", source: "website" });
  s.sql.run("UPDATE wa_leads SET source = 'whatsapp ad: Sample headline' WHERE id = ?", one.id); s.sql.run("UPDATE deals SET source = 'whatsapp ad: Sample headline' WHERE id = ?", one.deal_id);
  let r = call(owner, "GET", "sales-leads");
  assert.equal(r.leads.length, 3); assert.equal(r.leads[0].id, web.deal_id); // newest activity first
  assert.equal(r.counts.none, 3); assert.equal(r.counts.needs_reply, 2); assert.equal(r.counts.unassigned, 3);
  assert.deepEqual(r.leads.find((x) => x.id === one.deal_id).source_kind, "ad"); assert.ok(r.leads.find((x) => x.id === two.deal_id).wa.needs_reply);
  assert.deepEqual(call(owner, "GET", "sales-leads", null, { source: "ad" }).leads.map((x) => x.id), [one.deal_id]);
  assert.deepEqual(call(owner, "GET", "sales-leads", null, { source: "website" }).leads.map((x) => x.id), [web.deal_id]);
  assert.equal(call(owner, "GET", "sales-leads", null, { show: "reply" }).leads.length, 2);
  call(owner, "POST", `sales-lead/${two.deal_id}/outcome`, { outcome: "not_fit" });
  call(owner, "POST", `sales-lead/${web.deal_id}/outcome`, { outcome: "hot" });
  r = call(owner, "GET", "sales-leads", null, { sort: "hot" });
  assert.equal(r.leads.length, 2); assert.equal(r.leads[0].id, web.deal_id); assert.equal(r.counts.hot, 1);
  assert.deepEqual(call(owner, "GET", "sales-leads", null, { outcome: "none" }).leads.map((x) => x.id), [one.deal_id]);
  assert.deepEqual(call(owner, "GET", "sales-leads", null, { owner: "me" }).leads.map((x) => x.id), [web.deal_id]);
  assert.deepEqual(call(owner, "GET", "sales-leads", null, { stage: "Contacted" }).leads.map((x) => x.id), [web.deal_id]);
  assert.deepEqual(call(owner, "GET", "sales-leads", null, { closed: "1" }).leads.map((x) => x.id), [two.deal_id]); // closed in the last 30 days
  assert.deepEqual(call(owner, "GET", "sales-leads", null, { q: "0001" }).leads.map((x) => x.id), [one.deal_id]); // by the end of the number
  // the sheet's one action follows the lead: reply when they wrote last and the window is open, the next step when it is due
  call(owner, "POST", `wa-leads/${one.id}/take`, {});
  assert.equal(call(owner, "GET", `sales-lead/${one.deal_id}`).primary.do, "reply");
  const w = call(owner, "GET", `sales-lead/${web.deal_id}`);
  assert.equal(w.primary.do, "outcome"); assert.match(w.primary.label, /^Call them, then say what happened/); assert.equal(w.step.due, "today"); assert.equal(w.wa, null);
});

test("follow-up to unanswered chats: counted and priced first, sent only on a confirm with the same count, as the template, once", async () => {
  const s = setup(), { call, owner, person, refuses, sql, wa, tx } = s;
  const a = await s.chat(LEAD, "Hi", "Sample Founder"), b = await s.chat(LEAD2, "Hello", "~~"), c = await s.chat(LEAD3, "Salam", "Sample Answered"), d = await s.chat("923000000004", "Hey", "Sample Taken");
  const e = await s.chat("923000000005", "Hey", "Sample Recent");
  for (const l of [a, b, c, d]) s.hoursAgo(l.id, 30);
  call(owner, "POST", `wa-leads/${d.id}/take`, {}); // claimed: not on the list
  sql.run("INSERT INTO wa_lead_msgs (lead_id, dir, by_user, text, status, at) VALUES (?,?,?,?,?,?)", c.id, "out", owner.id, "Sample staff reply", "sent", new Date(Date.now() - 29 * 36e5).toISOString()); // answered by staff
  const plan = call(owner, "GET", "wa-followup");
  assert.equal(plan.count, 2); assert.equal(plan.template, "shortlist_lead_followup"); assert.equal(plan.lang, "en"); assert.equal(plan.estimate, true);
  assert.deepEqual(plan.by_country, { 92: 2 }); assert.equal(plan.cost_usd, 0.09); assert.deepEqual(plan.answers, ["This month", "In 1-3 months", "Just exploring"]);
  assert.equal(e.followup_at, null); // still inside its 24 hours
  // nothing is sent without a confirm, by a staff member, or with a count that changed
  refuses(400, () => call(owner, "POST", "wa-followup", { count: 2 }));
  refuses(403, () => call(person("Sam"), "POST", "wa-followup", { confirm: true, count: 2 }));
  refuses(409, () => call(owner, "POST", "wa-followup", { confirm: true, count: 3 }));
  assert.equal(sql.all("SELECT COUNT(*) AS n FROM wa_lead_msgs WHERE tpl IS NOT NULL")[0].n, 0);
  // the template name is a Desk setting
  call(owner, "PUT", "settings", { entity: "*", key: "whatsapp.template.lead_followup", value: "sample_followup_v2" });
  const out = call(owner, "POST", "wa-followup", { confirm: true, count: 2 });
  assert.equal(out.queued, 2); assert.equal(out.template, "sample_followup_v2");
  assert.equal(call(owner, "GET", "wa-followup").count, 0); // once per chat
  wa.sent.length = 0; await sendStaffReplies({ tx, wa });
  assert.equal(wa.sent.length, 2);
  const m = wa.sent.find((x) => x.to === LEAD);
  assert.equal(m.type, "template"); assert.equal(m.template.name, "sample_followup_v2"); assert.equal(m.template.language.code, "en");
  assert.deepEqual(m.template.components[0], { type: "body", parameters: [{ type: "text", text: "Sample" }] });
  assert.deepEqual(m.template.components.slice(1).map((x) => x.parameters[0].payload), ["fu:month", "fu:soon", "fu:exploring"]);
  assert.equal(wa.sent.find((x) => x.to === LEAD2).template.components[0].parameters[0].text, "there"); // no usable first name
  assert.ok(call(owner, "GET", `sales-lead/${a.deal_id}`).activities.some((x) => /follow-up template sent/.test(x.text)));
});

test("follow-up answers: saved on the deal as timeline and score, the person thanked, a hot answer alerts the advisers, no second acknowledgement", async () => {
  const s = setup(), { call, owner, sql, wa } = s;
  call(owner, "PUT", "settings", { entity: "*", key: "whatsapp.support", value: [owner.id] });
  const a = await s.chat(LEAD, "Hi", "Sample Founder"), b = await s.chat(LEAD2, "Hello", "Sample Explorer");
  for (const l of [a, b]) s.hoursAgo(l.id, 30);
  call(owner, "POST", "wa-followup", { confirm: true, count: 2 });
  wa.sent.length = 0;
  takeHook(sql, hook(LEAD, button("fu:month", "This month"))); takeHook(sql, hook(LEAD2, button("fu:exploring", "Just exploring"), "Sample Explorer"));
  await s.runL();
  const toA = wa.sent.filter((x) => x.to === LEAD), alerts = wa.sent.filter((x) => x.to === "971500000003");
  assert.equal(toA.length, 1); assert.match(toA[0].text.body, /adviser will message you/); assert.ok(!wa.sent.some((x) => x.text?.body === ACK));
  assert.equal(alerts.length, 1); assert.match(JSON.stringify(alerts[0]), /follow-up: wants to start this month/); // only the hot one
  const hot = call(owner, "GET", `sales-lead/${a.deal_id}`), cold = call(owner, "GET", `sales-lead/${b.deal_id}`);
  assert.equal(hot.deal.data.qualify.score, 85); assert.equal(hot.deal.data.timeline, "This month"); assert.equal(hot.outcome.key, "hot"); assert.equal(hot.deal.next_date, days(0));
  assert.ok(hot.activities.some((x) => /follow-up answer: This month/.test(x.text))); assert.ok(hot.tasks.some((t) => /^Call today/.test(t.title)));
  assert.equal(cold.deal.data.qualify.score, 25); assert.equal(cold.outcome.key, "nurture"); assert.equal(cold.deal.next_date, days(30));
  assert.equal(sql.all("SELECT followup_answer FROM wa_leads WHERE id = ?", a.id)[0].followup_answer, "This month");
  assert.equal(sql.all("SELECT alerts FROM wa_leads WHERE id = ?", b.id)[0].alerts, 3); // "just exploring" is not chased every 15 minutes
});

test("Send intro on my WhatsApp: the intro carries the first name, the press logs who picked the lead, and another person's lead needs a take-over", async () => {
  const s = setup(), { call, owner, refuses, person, sql } = s;
  const l = await s.chat(LEAD, "Hi, company in Dubai please", "Sample Founder"), id = l.deal_id;
  let sheet = call(owner, "GET", `sales-lead/${id}`);
  assert.match(sheet.intro, /^Hi Sample, thank you for getting in touch regarding business setup in the UAE\./);
  assert.match(sheet.intro, /1\. What business activity/); assert.match(sheet.intro, /visit https:\/\/shortlist\.ae$/); assert.equal(sheet.picked, null);
  let list = call(owner, "GET", "sales-leads");
  assert.ok(list.leads.find((x) => x.id === id).intro);
  const sara = person("Sara", { areas: ["sales"], entities: ["shortlist"] });
  const r = call(sara, "POST", `sales-lead/${id}/pick`, {});
  assert.equal(r.picked.by, "Sara"); assert.equal(r.moved_to, "Contacted");
  sheet = call(owner, "GET", `sales-lead/${id}`);
  assert.equal(sheet.deal.owner_id, sara.id); assert.equal(sheet.picked.by_id, sara.id); assert.equal(sheet.step.next_action, "Read their answers, then call");
  assert.equal(sql.all("SELECT owner_id FROM wa_leads WHERE id = ?", l.id)[0].owner_id, sara.id); // the Desk chat is hers too: no more chasing alerts
  assert.ok(sheet.activities.some((a) => /Picked by Sara: opened the intro message/.test(a.text)));
  list = call(owner, "GET", "sales-leads");
  const row = list.leads.find((x) => x.id === id); assert.equal(row.picked.by, "Sara"); assert.ok(row.intro); // still offered: the Desk cannot know it was really sent
  assert.equal(row.wa.needs_reply, false); assert.equal(sheet.wa.needs_reply, false); assert.equal(row.wa.last_dir, "in"); assert.ok(row.wa.last_text); // she answered from her own WhatsApp: not in "Reply now" any more
  refuses(409, () => call(owner, "POST", `sales-lead/${id}/pick`, {})); // Sara has it: the screen asks first
  call(owner, "POST", `sales-lead/${id}/pick`, { force: true });
  sheet = call(owner, "GET", `sales-lead/${id}`);
  assert.equal(sheet.deal.owner_id, owner.id); assert.ok(sheet.activities.some((a) => /took over from Sara/.test(a.text)));
  // owners can change the wording; ATC has no intro until its own is set
  call(owner, "PUT", "settings", { entity: "*", key: "sales.intro_text.shortlist", value: "Hello {first name}, a few questions please." });
  assert.equal(call(owner, "GET", `sales-lead/${id}`).intro, "Hello Sample, a few questions please.");
});

test("the intro says where they found us: the Meta ad by its headline, the website, or nothing", async () => {
  const s = setup(), { call, owner } = s;
  const adMsg = { ...text("Hi, I saw your ad"), referral: { source_type: "ad", source_id: "120000000001", headline: "Start your UAE company", source_url: "https://example.com/ad" } };
  takeHook(s.sql, hook(LEAD2, adMsg, "Sample Adlead")); await s.runL();
  const ad = s.sql.all("SELECT * FROM wa_leads WHERE phone = ?", LEAD2)[0];
  assert.match(call(owner, "GET", `sales-lead/${ad.deal_id}`).intro, /in the UAE\. You reached us through our ad "Start your UAE company"\. Kindly answer/);
  assert.match(call(owner, "GET", "sales-leads").leads.find((x) => x.id === ad.deal_id).intro, /through our ad "Start your UAE company"/);
  const priv = { ...text("Hi"), referral: { source_type: "ad", source_id: "120000000002", headline: "Free zone in a week", source_url: "https://www.facebook.com/adsmanager/ad?account=1&adgroup=2" } };
  takeHook(s.sql, hook("923000000009", priv, "Sample Private")); await s.runL();
  const pr = call(owner, "GET", `sales-lead/${s.sql.all("SELECT deal_id FROM wa_leads WHERE phone = ?", "923000000009")[0].deal_id}`).intro;
  assert.match(pr, /through our ad "Free zone in a week"\. Kindly/); assert.doesNotMatch(pr, /facebook|fb\.me|example\.com/); // no ad link: Facebook shows WhatsApp a login card
  assert.equal((pr.match(/https?:\/\//g) || []).length, 1); // shortlist.ae is the only link, so it is the preview
  const plain = await s.chat(LEAD3, "Hello", "Sample Plain");
  assert.match(call(owner, "GET", `sales-lead/${plain.deal_id}`).intro, /in the UAE\. Kindly answer/); // a plain WhatsApp chat: nothing invented
});

test("Junk: one tap closes the lead as junk and stops the still-waiting alerts", async () => {
  const s = setup(), { call, owner, sql } = s;
  const l = await s.chat(LEAD, "asdf", "Sample Junk");
  const r = call(owner, "POST", `sales-lead/${l.deal_id}/outcome`, { outcome: "junk" });
  assert.equal(r.moved_to, "Lost"); assert.equal(r.deal.lost_reason, "Junk: spam or nonsense"); assert.equal(r.deal.owner_id, owner.id);
  assert.ok(sql.all("SELECT alerts FROM wa_leads WHERE id = ?", l.id)[0].alerts >= 3);
  assert.ok(!call(owner, "GET", "sales-leads").leads.some((x) => x.id === l.deal_id)); // gone from the open list
});
