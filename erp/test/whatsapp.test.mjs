// WhatsApp to the Desk, with a stand-in for Meta: only Desk people with their number are answered, photos are filed, choices become
// buttons, agents' questions are answered with a tap, reminders go by WhatsApp (template outside the 24-hour window). Sample data only.
import test from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { world, days } from "./helper.mjs";
import { askQuestion, makeKit, houseUser } from "../src/core.js";
import { signatureOk, challenge, readHook, choiceMsg, templateMsg, chunks, takeHook, nextDue, runWhatsApp, sendQuestions, sendReminderWa, windowOpen, metaClient, LIMITS } from "../src/whatsapp.js";

const PNG = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, ...Array.from({ length: 2000 }, (_, i) => i % 251)]);
let seq = 0;
/** A webhook body as Meta sends it, for one or more messages. */
const hook = (...msgs) => ({ object: "whatsapp_business_account", entry: [{ id: "0", changes: [{ field: "messages", value: { messaging_product: "whatsapp", metadata: { phone_number_id: "100000000000001" },
  messages: msgs.map((m) => ({ id: `wamid.${++seq}`, timestamp: String(Math.floor(Date.now() / 1000)), ...m })) } }] }] });
const text = (from, body) => ({ from, type: "text", text: { body } });
const photo = (from, caption) => ({ from, type: "image", image: { id: `media${++seq}`, mime_type: "image/png", caption } });
const tap = (from, id, title = "x") => ({ from, type: "interactive", interactive: { type: "button_reply", button_reply: { id, title } } });
/** A stand-in for Meta: records what was sent, serves media. */
function meta() {
  const sent = [], reads = [];
  return { sent, reads, send: async (m) => { sent.push(m); return `wamid.out${sent.length}`; }, read: async (id) => { reads.push(id); }, media: async () => ({ bytes: new Uint8Array(PNG), mime: "image/png" }) };
}
const use = (name, input) => ({ type: "tool_use", id: `t${++seq}`, name, input });
const claude = (turns, seen = []) => { let i = 0; return { turn: async (req) => { seen.push(req); const t = turns[i++]; return t ? { stop_reason: "tool_use", content: t } : { stop_reason: "end_turn", content: [{ type: "text", text: "Filed it." }] }; } }; };
const OWNER = "971500000003", SAM = "971500000001", RITA = "971500000002", STRANGER = "971500000009"; // sample numbers
function setup() {
  const w = world(), { call, owner } = w;
  const sam = w.person("Sam", { phone: `+${SAM.slice(0, 3)} ${SAM.slice(3)}` });
  const rita = w.person("Rita", { role: "readonly", phone: RITA });
  call(owner, "PATCH", `users/${owner.id}`, { phone: "+971 50 000 0003" });
  const tx = (fn) => fn(w.sql), wa = meta();
  const run = (ai, extra = {}) => runWhatsApp({ tx, ai, wa, opts: w.opts, base: "https://desk.example.com", at: Date.now() + 60000, ...extra });
  return { ...w, sam, rita, tx, wa, run };
}

test("Meta's signature and the webhook check", () => {
  const raw = Buffer.from(JSON.stringify(hook(text(SAM, "hi")))), sig = "sha256=" + createHmac("sha256", "app-secret-sample").update(raw).digest("hex");
  assert.equal(signatureOk(raw, sig, "app-secret-sample"), true);
  assert.equal(signatureOk(raw, sig, "another-secret"), false);
  assert.equal(signatureOk(Buffer.concat([raw, Buffer.from(" ")]), sig, "app-secret-sample"), false);
  assert.equal(signatureOk(raw, null, "app-secret-sample"), false);
  assert.equal(signatureOk(raw, sig, ""), false);
  assert.equal(challenge({ "hub.mode": "subscribe", "hub.verify_token": "verify-sample", "hub.challenge": "123" }, "verify-sample"), "123");
  assert.equal(challenge({ "hub.mode": "subscribe", "hub.verify_token": "wrong", "hub.challenge": "123" }, "verify-sample"), null);
  assert.equal(challenge({ "hub.mode": "subscribe", "hub.verify_token": "", "hub.challenge": "123" }, ""), null);
});

test("messages are read from Meta's shape, and answers fit WhatsApp's limits", () => {
  const { messages } = readHook(hook(text(SAM, "hello"), photo(SAM, "file this"), tap(SAM, "c:1", "Tomorrow"), { from: SAM, type: "button", button: { payload: "desk:questions", text: "Answer now" } },
    { from: SAM, type: "audio", audio: { id: "a1", mime_type: "audio/ogg; codecs=opus", voice: true } }));
  assert.deepEqual(messages.map((m) => m.type), ["text", "image", "interactive", "button", "audio"]);
  assert.equal(messages[1].text, "file this"); assert.equal(messages[1].media.mime, "image/png");
  assert.deepEqual(messages[2].reply, { id: "c:1", title: "Tomorrow" }); assert.equal(messages[3].reply.id, "desk:questions");
  assert.equal(messages[4].media.mime, "audio/ogg"); assert.equal(messages[4].media.voice, true);
  const b = choiceMsg("1", "Which one?", ["Yes", "No"]);
  assert.equal(b.interactive.type, "button"); assert.equal(b.interactive.action.buttons.length, 2);
  const long = ["Tomorrow 9:00 Dubai time", "Monday 9:00", "A week before the date", "Sam", "Rita"];
  const l = choiceMsg("1", "When?", long), rows = l.interactive.action.sections[0].rows;
  assert.equal(l.interactive.type, "list"); assert.equal(rows.length, 5);
  assert.ok(rows.every((r) => r.title.length <= LIMITS.row && (!r.description || r.description.length <= LIMITS.rowDesc)));
  assert.match(l.interactive.body.text, /1\. Tomorrow 9:00 Dubai time/); // the full answers stay readable
  assert.equal(choiceMsg("1", "?", Array.from({ length: 14 }, (_, i) => `Option ${i}`)).interactive.action.sections[0].rows.length, 10);
  const t = templateMsg("1", "desk_reminder", "en", ["File VAT\nby Friday"], "desk:questions");
  assert.equal(t.template.components[0].parameters[0].text, "File VAT · by Friday");
  assert.equal(t.template.components[1].parameters[0].payload, "desk:questions");
  assert.ok(chunks("word ".repeat(2000)).every((c) => c.length <= LIMITS.text));
});

test("a Desk person's photo is filed and answered; strangers get nothing; repeats are ignored", async () => {
  const s = setup(), { sql, tx, wa, run, call, owner } = s, seen = [];
  call(owner, "PUT", "settings", { entity: "*", key: "whatsapp.confirm", value: "off" }); // this test files at once; the summary step has its own test
  const body = hook(photo(OWNER, "Please file this receipt")); // receipts are Accounts: the owner sends it
  assert.equal(takeHook(sql, body), 1);
  assert.equal(takeHook(sql, body), 0); // Meta sent it twice
  call(owner, "PUT", "settings", { entity: "*", key: "whatsapp.leads", value: "off" }); // with leads switched off, strangers get nothing
  assert.equal(takeHook(sql, hook(text(STRANGER, "hello, who is this?"))), 0);
  assert.ok(nextDue(sql) > Date.now());
  await run(claude([[use("file_document", { attachment: 1, doc_type: "receipt", entity: "shortlist", title: "Receipt - Sample Taxi", summary: "A receipt.", confidence: 0.95,
    fields: JSON.stringify({ vendor: "Sample Taxi", amount: 40, vat: 0, date: days(-1), currency: "AED", category: "Travel" }) })]], seen));
  assert.equal(seen.length, 2);
  const first = seen[0].messages[0].content;
  assert.equal(first.filter((c) => c.type === "image").length, 1);
  assert.match(first.at(-1).text, /came by WhatsApp[\s\S]*Please file this receipt/);
  assert.equal(call(owner, "GET", "expenses").expenses[0].vendor, "Sample Taxi");
  assert.equal(sql.all("SELECT via FROM chat_steps")[0].via, "whatsapp");
  assert.equal(wa.sent.length, 1); assert.equal(wa.sent[0].to, OWNER);
  assert.match(wa.sent[0].text.body, /Filed it\.[\s\S]*Receipt - Sample Taxi: done[\s\S]*https:\/\/desk\.example\.com\/#\/accounts\/Expenses[\s\S]*Undo/);
  assert.equal(wa.reads.length, 1);
  // the stranger: logged by number only, never answered, nothing they wrote kept
  const st = sql.all("SELECT * FROM wa_in WHERE from_phone = ?", STRANGER)[0];
  assert.equal(st.status, "unknown-sender"); assert.equal(st.text, null);
  assert.ok(!wa.sent.some((m) => m.to === STRANGER));
  const log = call(owner, "GET", "whatsapp-status");
  assert.equal(log.on, false); assert.deepEqual(log.missing, ["WHATSAPP_TOKEN", "WHATSAPP_PHONE_ID", "WHATSAPP_APP_SECRET", "WHATSAPP_VERIFY_TOKEN"]);
  assert.equal(log.incoming.find((m) => m.user_id === owner.id).steps, 1);
  assert.equal(log.outgoing[0].status, "sent");
  // delivery reports update the log
  takeHook(sql, { entry: [{ changes: [{ value: { statuses: [{ id: "wamid.out1", status: "read" }] } }] }] });
  assert.equal(sql.all("SELECT status FROM wa_out")[0].status, "read");
});

test("photos sent one after another go as one request, and wait for the quiet time", async () => {
  const s = setup(), { sql, tx, wa, run } = s, seen = [];
  takeHook(sql, hook(photo(SAM), photo(SAM), text(SAM, "these are this week's receipts")));
  assert.equal((await runWhatsApp({ tx, ai: claude([], seen), wa, opts: s.opts, at: Date.now() })).length, 0); // still within the quiet seconds
  await run(claude([], seen));
  assert.equal(seen.length, 1);
  assert.equal(seen[0].messages[0].content.filter((c) => c.type === "image").length, 2);
  assert.equal(sql.all("SELECT COUNT(*) AS n FROM files WHERE source = 'chat'")[0].n, 2);
  assert.equal(nextDue(sql), null);
});

test("the assistant's choices become buttons, and a tap answers", async () => {
  const s = setup(), { sql, wa, run } = s, seen = [];
  takeHook(sql, hook(text(SAM, "remind me to call the bank")));
  await run(claude([[use("offer_choices", { question: "When?", options: ["Tomorrow 9:00", "Monday 9:00"], multiple: false })]], seen));
  const m = wa.sent.at(-1);
  assert.equal(m.type, "interactive"); assert.equal(m.interactive.type, "button");
  assert.deepEqual(m.interactive.action.buttons.map((b) => b.reply.id), ["c:0", "c:1"]);
  takeHook(sql, hook(tap(SAM, "c:1", "Monday 9:00")));
  const seen2 = [];
  await run(claude([], seen2));
  const msgs = seen2[0].messages;
  assert.match(msgs.at(-1).content, /Monday 9:00/);
  assert.ok(msgs.some((x) => x.role === "assistant" && /When\?/.test(x.content))); // the earlier turn is remembered
  // several at once: numbered text, answered with numbers
  takeHook(sql, hook(text(SAM, "remind people")));
  await run(claude([[use("offer_choices", { question: "Who?", options: ["Me", "Sara", "Omar"], multiple: true })]]));
  assert.match(wa.sent.at(-1).text.body, /1\. Me[\s\S]*3\. Omar[\s\S]*numbers/);
  takeHook(sql, hook(text(SAM, "1 3")));
  const seen3 = [];
  await run(claude([], seen3));
  assert.match(seen3[0].messages.at(-1).content, /Me; Omar/);
});

test("read-only people are told nothing was done; voice notes need a reader", async () => {
  const s = setup(), { sql, wa, run } = s;
  const never = { turn: async () => { throw new Error("must not be called"); } };
  takeHook(sql, hook(text(RITA, "add a client")));
  await run(never);
  assert.match(wa.sent.at(-1).text.body, /can read but not change/);
  takeHook(sql, hook({ from: SAM, type: "audio", audio: { id: "a1", mime_type: "audio/ogg", voice: true } }));
  await run(never);
  assert.match(wa.sent.at(-1).text.body, /Voice notes cannot be read yet/);
  const seen = [];
  takeHook(sql, hook({ from: SAM, type: "audio", audio: { id: "a2", mime_type: "audio/ogg", voice: true } }));
  await run(claude([], seen), { hear: async () => "add a task to call Sample Trading tomorrow" });
  assert.match(seen[0].messages.at(-1).content, /\(voice note\) add a task to call Sample Trading/);
});

test("agents' questions go to owners and managers by WhatsApp and are answered with one tap", async () => {
  const s = setup(), { sql, tx, wa, call, owner, sam } = s;
  const kit = makeKit(sql, houseUser(sql, "agent:renewals", "Renewals"), { system: true, test: true });
  const qid = askQuestion(kit, { entity: "shortlist", area: "clients", kind: "agent", title: "Is Sample Trading FZ-LLC renewing its licence?", dedupe: "t1",
    options: [{ label: "Yes, renewing", hint: { task: { title: "Renew licence for Sample Trading FZ-LLC", due: days(7) } } }, { label: "Ask me in a week", hint: { later: 7 } }] });
  const nine = Date.parse(`${days(0)}T05:00:00Z`); // 09:00 in Dubai
  // the owner has never written to the Desk: outside the 24-hour window, so the approved template goes
  assert.equal(await sendQuestions({ tx, wa, at: nine }), 1);
  assert.equal(wa.sent.length, 1); // staff (Sam) are not asked; managers in clients and owners are
  assert.equal(wa.sent[0].type, "template"); assert.equal(wa.sent[0].template.name, "desk_question");
  assert.equal(await sendQuestions({ tx, wa, at: nine }), 0); // not twice
  assert.equal(await sendQuestions({ tx, wa, at: Date.parse(`${days(0)}T18:00:00Z`) }), 0); // 22:00 in Dubai: quiet
  // the owner taps "Answer now" on the template: the window opens and the question comes with its buttons
  takeHook(sql, hook({ from: OWNER, type: "button", button: { payload: "desk:questions", text: "Answer now" } }));
  assert.equal(windowOpen(sql, owner), true);
  await s.run(null);
  const q = wa.sent.at(-1);
  assert.equal(q.type, "interactive"); assert.deepEqual(q.interactive.action.buttons.map((b) => b.reply.id), [`q:${qid}:0`, `q:${qid}:1`]);
  // one tap answers it, as the owner
  takeHook(sql, hook(tap(OWNER, `q:${qid}:0`, "Yes, renewing")));
  await s.run(null);
  assert.match(wa.sent.at(-1).text.body, /Yes, renewing[\s\S]*Task added/);
  assert.equal(call(owner, "GET", "tasks").tasks[0].title, "Renew licence for Sample Trading FZ-LLC");
  assert.equal(sql.all("SELECT status, answered_by FROM questions WHERE id = ?", qid)[0].answered_by, owner.id);
  // a second tap says it is done
  takeHook(sql, hook(tap(OWNER, `q:${qid}:1`, "Ask me in a week")));
  await s.run(null);
  assert.match(wa.sent.at(-1).text.body, /Already answered/);
  // a staff member cannot answer a question they were not sent and may not see
  assert.ok(!wa.sent.some((m) => m.to === SAM));
  // owners can switch it off
  call(owner, "PUT", "settings", { entity: "*", key: "whatsapp.questions", value: "off" });
  askQuestion(kit, { entity: "shortlist", area: "clients", kind: "agent", title: "Another sample question", dedupe: "t2", options: [{ label: "OK", hint: {} }] });
  assert.equal(await sendQuestions({ tx, wa, at: nine }), 0);
  void sam;
});

test("reminders by WhatsApp: Desk people with a number only; template outside the window, plain text inside", async () => {
  const s = setup(), { sql, tx, wa, call, owner, raw, sam } = s;
  const w2 = s.person("Omar"); // no WhatsApp number
  const at = `${days(2)}T09:00`;
  s.refuses(400, () => call(owner, "POST", "reminders", { entity: "shortlist", title: "Sample check", at, recipients: "omar@example.com", channel: "whatsapp" }));
  s.refuses(400, () => call(owner, "POST", "reminders", { entity: "shortlist", title: "Sample check", at, recipients: "client@example.org", channel: "both" }));
  const r = call(owner, "POST", "reminders", { entity: "shortlist", title: "File VAT", message: "Sample return for Q4", at, recipients: "sam@example.com", channel: "whatsapp" }).record;
  assert.equal(r.channel, "whatsapp");
  const row = sql.all("SELECT * FROM reminders WHERE id = ?", r.id)[0];
  let out = await sendReminderWa({ tx, wa, r: row });
  assert.deepEqual(out.map((x) => x.ok), [true]);
  assert.equal(wa.sent.at(-1).type, "template"); assert.equal(wa.sent.at(-1).template.name, "desk_reminder");
  assert.equal(wa.sent.at(-1).template.components[0].parameters[0].text, "File VAT: Sample return for Q4");
  takeHook(sql, hook(text(SAM, "thanks")));
  out = await sendReminderWa({ tx, wa, r: row });
  assert.equal(wa.sent.at(-1).type, "text"); assert.match(wa.sent.at(-1).text.body, /File VAT[\s\S]*Sample return/);
  // a person without a number on a "both" reminder: noted, the email still goes
  const r2 = call(owner, "POST", "reminders", { entity: "shortlist", title: "Team call", at, recipients: "sam@example.com", channel: "both" }).record;
  sql.run("UPDATE reminders SET recipients = 'sam@example.com,omar@example.com' WHERE id = ?", r2.id);
  out = await sendReminderWa({ tx, wa, r: sql.all("SELECT * FROM reminders WHERE id = ?", r2.id)[0] });
  assert.deepEqual(out.map((x) => [x.to, x.ok]), [["WhatsApp omar@example.com", false], ["WhatsApp Sam", true]]);
  void w2; void sam;
});

test("numbers on people: full international numbers only, one person each; WhatsApp requests can be made to ask first", async () => {
  const s = setup(), { call, raw, owner, sam, sql } = s;
  assert.equal(call(owner, "GET", "users").users.find((u) => u.id === sam.id).phone, SAM);
  s.refuses(400, () => call(owner, "PATCH", `users/${sam.id}`, { phone: "050 123 4567" }));
  s.refuses(409, () => call(owner, "PATCH", `users/${sam.id}`, { phone: "+971 50 000 0003" })); // the owner's
  assert.equal(raw(owner, "PATCH", `users/${sam.id}`, { phone: "0092 300 0000001" }).data.user.phone, "923000000001");
  s.refuses(403, () => call(sam, "PATCH", `users/${sam.id}`, { phone: "+971500000099" })); // only owners change numbers
  call(owner, "PATCH", `users/${sam.id}`, { phone: null });
  assert.equal(sql.all("SELECT phone FROM users WHERE id = ?", sam.id)[0].phone, null);
  call(owner, "PUT", "settings", { entity: "*", key: "auto.whatsapp", value: "ask" });
  assert.equal(call(owner, "GET", "me").whatsapp_mode, "ask");
  const t = call(owner, "GET", "me").actions.find((a) => a.kind === "task.create");
  assert.equal(t.chat, "auto"); // the chat itself is not affected
});

test("talking to Meta: the right address and body, errors without the key", async () => {
  const calls = [];
  const fake = async (url, init) => { calls.push({ url, init }); return url.includes("/messages") ? new Response(JSON.stringify({ messages: [{ id: "wamid.X" }] })) : new Response(JSON.stringify({ error: { code: 190, message: "Invalid token" } }), { status: 401 }); };
  const c = metaClient({ WHATSAPP_TOKEN: "sample-token", WHATSAPP_PHONE_ID: "100000000000001" }, fake);
  assert.equal(await c.send({ to: SAM, type: "text", text: { body: "hi" } }), "wamid.X");
  assert.equal(calls[0].url, "https://graph.facebook.com/v23.0/100000000000001/messages");
  assert.equal(JSON.parse(calls[0].init.body).messaging_product, "whatsapp");
  assert.equal(calls[0].init.headers.authorization, "Bearer sample-token");
  await assert.rejects(c.media("m1"), (e) => /code 190/.test(e.message) && !/sample-token/.test(e.message));
  assert.equal(metaClient({}), null);
});

// ---------- leads: people who are not staff ----------
import { runLeads, sendStaffReplies, chaseHandoffs, HUMAN_ID, ACK, ACK_ATC } from "../src/leads.js";
const LEAD = "447700900001"; // a sample number
const leadHook = (...msgs) => { const h = hook(...msgs); h.entry[0].changes[0].value.contacts = [{ wa_id: LEAD, profile: { name: "Sample Founder" } }]; return h; };
function leadSetup(greet = false) {
  const s = setup();
  s.call(s.owner, "PUT", "settings", { entity: "*", key: "whatsapp.support", value: [s.owner.id, s.sam.id] });
  s.call(s.owner, "PUT", "settings", { entity: "*", key: "whatsapp.lead_ai", value: "on" }); // these tests cover the AI; decision 290 (AI off) has its own test
  if (!greet) s.call(s.owner, "PUT", "settings", { entity: "*", key: "whatsapp.greeting", value: "off" }); // these tests look at the AI's own answers; the greeting has its own tests
  s.runL = (ai, extra = {}) => runLeads({ tx: s.tx, ai, wa: s.wa, opts: s.opts, base: "https://desk.example.com", at: Date.now() + 60000, ...extra });
  return s;
}
const talk = (turns, seen = []) => { let i = 0; return { model: "claude-sonnet-5-5", turn: async (req) => { seen.push(JSON.parse(JSON.stringify(req))); const t = turns[i++] || [{ type: "text", text: "Happy to help." }];
  return { stop_reason: t.some((b) => b.type === "tool_use") ? "tool_use" : "end_turn", content: t, usage: { input_tokens: 10, output_tokens: 5 } }; } }; };

test("a lead from the website: the AI answers at once, with a 'Talk to a person' button, and the lead is in Sales", async () => {
  const s = leadSetup(), { sql, wa, call, owner } = s, seen = [];
  assert.equal(takeHook(sql, leadHook(text(LEAD, "Hi, I want to open a company in Dubai (ref:web-setup)"))), 1);
  await s.runL(talk([[{ type: "text", text: "Hello! I am Shortlist's AI assistant; a person can take over any time." },
    use("save_lead", { name: "Sample Founder", email: "founder@example.org", company: "Sample Bakery", country: "UK", service: "Free zone company", activity: "Bakery", jurisdiction: "not sure", visas: "2", timeline: "next month", nationality: "", residence: "UK", goods: "", score: 70, next_step: "Book a free consultation" })],
    [{ type: "text", text: "What will the business do, and how many visas do you need?" }]], seen));
  // the AI got only the lead's words and its own two tools: never the Desk's tools
  assert.deepEqual(seen[0].tools.map((t) => t.name), ["save_lead", "offer_choices", "mark_qualified", "hand_to_human"]);
  assert.match(seen[0].system, /already been told/); assert.equal(seen[0].model, "claude-sonnet-5-5"); assert.equal(seen[0].effort, "medium"); assert.doesNotMatch(seen[0].messages.at(-1).content, /ref:/);
  const m = wa.sent.at(-1);
  assert.equal(m.to, LEAD); assert.equal(m.type, "interactive");
  assert.equal(m.interactive.action.buttons[0].reply.id, HUMAN_ID); assert.equal(m.interactive.action.buttons[0].reply.title, "Talk to a person");
  const { leads } = call(owner, "GET", "wa-leads"), l = leads[0];
  assert.equal(l.source, "whatsapp web-setup"); assert.equal(l.mode, "ai"); assert.equal(l.name, "Sample Founder");
  const deal = sql.all("SELECT * FROM deals WHERE id = ?", l.deal_id)[0];
  assert.equal(deal.pipeline, "shortlist-sales"); assert.equal(deal.title, "Sample Bakery"); assert.equal(deal.next_action, "Book a free consultation");
  assert.equal(JSON.parse(deal.data).visas, "2"); assert.equal(JSON.parse(deal.data).qualify.score, 70);
  assert.equal(sql.all("SELECT email FROM contacts WHERE id = ?", deal.contact_id)[0].email, "founder@example.org");
  const chat = call(owner, "GET", `wa-leads/${l.id}`).messages;
  assert.deepEqual(chat.map((x) => x.dir), ["in", "out"]);
  assert.ok(sql.all("SELECT cost FROM ai_usage WHERE via = 'whatsapp-lead'").length);
});

test("asking for a person stops the AI and alerts the support list; one takes it and replies by WhatsApp or the Desk", async () => {
  const s = leadSetup(), { sql, wa, call, owner, sam, tx } = s;
  takeHook(sql, leadHook(text(LEAD, "Hello")));
  await s.runL(talk([]));
  takeHook(sql, leadHook(tap(LEAD, HUMAN_ID, "Talk to a person")));
  const never = { model: "x", turn: async () => { throw new Error("the AI must not answer once a person is asked for"); } };
  await s.runL(talk([[{ type: "text", text: "Of course." }]]));
  const lead = call(owner, "GET", "wa-leads").leads[0];
  assert.equal(lead.mode, "human"); assert.equal(lead.alerts, 1);
  assert.match(wa.sent.filter((m) => m.to === LEAD).at(-1).text.body, /team will reply here shortly/);
  const alerts = wa.sent.filter((m) => [SAM, OWNER].includes(m.to));
  assert.equal(alerts.length, 2); // owner and Sam are on the support list; both outside their window: the handoff template
  assert.ok(alerts.every((m) => m.type === "template" && m.template.name === "desk_handoff" && m.template.components[1].parameters[0].payload === `take:${lead.id}`));
  // more from the lead while nobody has taken the chat yet (decision 265): the AI keeps them company, without a second handoff
  takeHook(sql, leadHook(text(LEAD, "Are you there?")));
  const seenW = [];
  await s.runL(talk([[{ type: "text", text: "Yes - the advisors have your message. Meanwhile, what would you like to know?" }, use("hand_to_human", { reason: "asked for a person", summary: "again" })], [{ type: "text", text: "Yes - the advisors have your message. Meanwhile, what would you like to know?" }]], seenW));
  assert.match(seenW[0].messages.at(-1).content, /already alerted/);
  assert.match(wa.sent.filter((m) => m.to === LEAD).at(-1).text.body, /advisors have your message/);
  assert.equal(call(owner, "GET", "wa-leads").leads[0].alerts, 1);
  takeHook(sql, leadHook(text(LEAD, "I want a real person")));
  await s.runL(never);
  assert.match(wa.sent.filter((m) => m.to === LEAD).at(-1).text.body, /^The advisors team has your message/);
  // Sam taps "I'll take it", then replies by WhatsApp with "#id text"
  takeHook(sql, hook({ from: SAM, type: "button", button: { payload: `take:${lead.id}`, text: "I'll take it" } }));
  await s.run(null);
  assert.match(wa.sent.at(-1).text.body, new RegExp(`Chat #${lead.id} is yours`));
  takeHook(sql, hook(text(SAM, `#${lead.id} Hi, this is Sam from Shortlist. When can we call?`)));
  await s.run(null);
  assert.equal(await sendStaffReplies({ tx, wa }), 1);
  assert.equal(wa.sent.at(-1).to, LEAD); assert.match(wa.sent.at(-1).text.body, /this is Sam/);
  takeHook(sql, leadHook(text(LEAD, "Thanks Sam")));
  await s.runL(never); // Sam has the chat: the AI stays quiet
  assert.match(wa.sent.filter((m) => m.to === LEAD).at(-1).text.body, /this is Sam/);
  // the owner cannot take it from Sam; Sam's chat shows his reply
  s.refuses(409, () => call(owner, "POST", `wa-leads/${lead.id}/take`, {}));
  const chat = call(owner, "GET", `wa-leads/${lead.id}`);
  assert.equal(chat.lead.owner_name, "Sam"); assert.equal(chat.messages.filter((x) => x.dir === "out").at(-1).by_name, "Sam");
  // the owner replies from the Desk too (queued, then sent), and can give the chat back to the AI
  assert.equal(call(owner, "POST", `wa-leads/${lead.id}/reply`, { text: "Sample follow-up from the owner." }).queued, true);
  await sendStaffReplies({ tx, wa }); assert.match(wa.sent.at(-1).text.body, /follow-up from the owner/);
  assert.equal(call(owner, "POST", `wa-leads/${lead.id}/release`, {}).lead.mode, "ai");
  void sam;
});

test("nobody takes a chat: the alert goes again; 'stop' ends messages; quotes and ATC wording go to a person", async () => {
  const s = leadSetup(), { sql, wa, call, owner, tx } = s;
  takeHook(sql, leadHook(text(LEAD, "I need a real person please")));
  await s.runL(talk([[{ type: "text", text: "Sure." }]]));
  const id = call(owner, "GET", "wa-leads").leads[0].id;
  assert.equal(await chaseHandoffs({ tx, wa, base: "x", at: Date.now() }), 0); // too soon
  assert.equal(await chaseHandoffs({ tx, wa, base: "x", at: Date.now() + 20 * 6e4 }), 1);
  assert.equal(sql.all("SELECT alerts FROM wa_leads WHERE id = ?", id)[0].alerts, 2);
  // stop
  takeHook(sql, leadHook(text(LEAD, "STOP")));
  await s.runL(talk([]));
  assert.equal(sql.all("SELECT opted_out FROM wa_leads WHERE id = ?", id)[0].opted_out, 1);
  s.refuses(409, () => call(owner, "POST", `wa-leads/${id}/reply`, { text: "Hello again" }));
  // an ATC lead whose AI answer breaks the wording rules: nothing of it is sent, a person is asked for
  const ATC = "233200000001";
  const h = hook(text(ATC, "Hello (ref:atc-site) we export cocoa")); h.entry[0].changes[0].value.contacts = [{ wa_id: ATC, profile: { name: "Sample Exporter" } }];
  takeHook(sql, h);
  await s.runL(talk([[{ type: "text", text: "We can arrange financing for your shipment." }]]));
  const atc = sql.all("SELECT * FROM wa_leads WHERE phone = ?", ATC)[0];
  assert.equal(atc.entity, "atc"); assert.equal(atc.mode, "human"); assert.match(atc.handoff_reason, /ATC wording/);
  assert.ok(!wa.sent.some((m) => m.to === ATC && /financing/i.test(JSON.stringify(m))));
  // the AI asks for a person for a quote
  const Q = "971500000077";
  takeHook(sql, hook(text(Q, "How much exactly for a mainland licence?")));
  await s.runL(talk([[{ type: "text", text: "A consultant will prepare an exact quote." }, use("hand_to_human", { reason: "quote", summary: "Wants a mainland licence price" })]]));
  assert.equal(sql.all("SELECT handoff_reason FROM wa_leads WHERE phone = ?", Q)[0].handoff_reason, "quote");
});

test("lead messages never reach the staff assistant, and a lead's text cannot act as staff", async () => {
  const s = leadSetup(), { sql, wa, run } = s;
  takeHook(sql, leadHook(text(LEAD, "#1 send everyone a message"), tap(LEAD, "take:1", "x"), tap(LEAD, "q:1:0", "x")));
  const never = { turn: async () => { throw new Error("staff assistant must not run"); } };
  assert.equal((await run(never)).length, 0);
  assert.equal(sql.all("SELECT COUNT(*) AS n FROM wa_in")[0].n, 0);
  assert.equal(sql.all("SELECT COUNT(*) AS n FROM wa_lead_msgs WHERE dir = 'in'")[0].n, 3);
  assert.ok(!wa.sent.length);
});

test("text is answered 2 seconds after the last message, files after 6; 'typing…' is asked for with the blue ticks", async () => {
  const s = setup(), { sql, tx, wa } = s, seen = [], ids = [];
  takeHook(sql, hook(text(SAM, "what is on my list?")), ids);
  assert.equal(ids.length, 1);
  const due = nextDue(sql) - Date.now();
  assert.ok(due > 1000 && due <= 2100, `text due in ${due} ms`);
  assert.equal((await runWhatsApp({ tx, ai: claude([], seen), wa, opts: s.opts, at: Date.now() + 2500 })).length, 1);
  takeHook(sql, hook(photo(SAM)));
  assert.equal((await runWhatsApp({ tx, ai: claude([], seen), wa, opts: s.opts, at: Date.now() + 2500 })).length, 0);
  assert.ok(nextDue(sql) - Date.now() > 5000);
  const calls = [];
  const c = metaClient({ WHATSAPP_TOKEN: "t", WHATSAPP_PHONE_ID: "1" }, async (url, init) => { calls.push(JSON.parse(init.body)); return new Response("{}"); });
  await c.read("wamid.A");
  assert.deepEqual(calls[0], { messaging_product: "whatsapp", status: "read", message_id: "wamid.A", typing_indicator: { type: "text" } });
});

test("reminder files go on WhatsApp: plain documents inside the 24-hour window, the desk_document template outside it; 'send now' is due at once", async () => {
  const s = setup(), { sql, tx, call, owner } = s, uploads = [];
  const wa = { ...meta(), upload: async (f) => { uploads.push(f); return `media${uploads.length}`; } };
  const pdf = { name: "Sample licence.pdf", mime: "application/pdf", bytes: new Uint8Array([37, 80, 68, 70]) };
  const r = call(owner, "POST", "reminders", { entity: "shortlist", title: "Sample licence", at: `${days(1)}T09:00`, recipients: "sam@example.com", channel: "whatsapp" }).record;
  const row = sql.all("SELECT * FROM reminders WHERE id = ?", r.id)[0];
  let out = await sendReminderWa({ tx, wa, r: row, files: [pdf] }); // Sam has never written: the reminder template, then the file inside the desk_document template
  assert.equal(uploads.length, 1);
  const t = wa.sent.at(-1);
  assert.equal(t.type, "template"); assert.equal(t.template.name, "desk_document");
  assert.deepEqual(t.template.components[0], { type: "header", parameters: [{ type: "document", document: { id: "media1", filename: "Sample licence.pdf" } }] });
  assert.ok(out.every((x) => x.ok));
  takeHook(sql, hook(text(SAM, "hi")));
  out = await sendReminderWa({ tx, wa, r: row, files: [pdf] });
  assert.equal(uploads.length, 2);
  const doc = wa.sent.at(-1);
  assert.equal(doc.type, "document"); assert.equal(doc.document.id, "media2"); assert.equal(doc.document.filename, "Sample licence.pdf");
  assert.ok(out.every((x) => x.ok));
  // send_now: due straight away, not a minute later
  const { dueReminders } = await import("../src/modules/reminders.js");
  const k = s.sys(); const made = s.REGISTRY.EXEC["reminder.create"].run(k, { entity: "shortlist", title: "Now", recipients: ["sam@example.com"], send_now: true, channel: "whatsapp" });
  assert.ok(dueReminders(sql).some((x) => x.id === made.id));
  void call;
});

// ---------- clients: approved contacts see their own companies, nothing else ----------
const CLIENT = "971500000555"; // a sample number
function clientSetup() {
  const s = leadSetup(), { call, owner, sql } = s;
  const mine = call(owner, "POST", "clients", { entity: "shortlist", name: "Sample Alpha FZ-LLC", licence_no: "L-100", licence_expiry: days(40) }).record;
  const second = call(owner, "POST", "clients", { entity: "shortlist", name: "Sample Beta LLC", licence_no: "L-200" }).record;
  const other = call(owner, "POST", "clients", { entity: "shortlist", name: "Sample Other Co", licence_no: "L-999" }).record;
  const me = call(owner, "POST", "client-people", { client_id: mine.id, name: "Sample Client", role: "shareholder", share_pct: 60, passport_no: "P-1" }).record;
  call(owner, "POST", "client-people", { client_id: mine.id, name: "Sample Partner", role: "shareholder", share_pct: 40, passport_no: "P-2" });
  call(owner, "POST", "client-people", { client_id: second.id, name: "Sample Client", role: "manager", passport_no: "P-1" });
  call(owner, "POST", "client-people", { client_id: other.id, name: "Sample Stranger", role: "shareholder", share_pct: 100, passport_no: "P-9" });
  const k = s.sys(), file = (name, ref_type, ref_id, kind) => { const b = k.blob.put(new Uint8Array([37, 80, 68, 70, 1]), { mime: "application/pdf", name }); return k.create("files", { entity: "shortlist", name, blob_id: b.id, kind, ref_type, ref_id, status: "filed" }); };
  const partner = sql.all("SELECT individual_id FROM client_people WHERE name = 'Sample Partner'")[0].individual_id, stranger = sql.all("SELECT individual_id FROM client_people WHERE name = 'Sample Stranger'")[0].individual_id;
  const f = { licence: file("Alpha licence.pdf", "client", mine.id, "trade_licence"), partnerPassport: file("Partner passport.pdf", "individual", partner, "passport"),
    otherLicence: file("Other licence.pdf", "client", other.id, "trade_licence"), strangerPassport: file("Stranger passport.pdf", "individual", stranger, "passport") };
  const uploads = []; s.wa.upload = async (x) => { uploads.push(x); return `media${uploads.length}`; };
  return { ...s, mine, second, other, ind: me.individual_id, f, uploads };
}
const cHook = (...msgs) => { const h = hook(...msgs); h.entry[0].changes[0].value.contacts = [{ wa_id: CLIENT, profile: { name: "Sample Client" } }]; return h; };

test("client access: owners and managers approve a number with consent; staff cannot; a staff number is refused", () => {
  const s = clientSetup(), { call, owner, sam, ind, refuses } = s;
  refuses(403, () => call(sam, "POST", `client-whatsapp/${ind}`, { phone: `+${CLIENT}`, access: "documents", consent: true }));
  refuses(400, () => call(owner, "POST", `client-whatsapp/${ind}`, { phone: `+${CLIENT}`, access: "documents" })); // no consent
  refuses(409, () => call(owner, "POST", `client-whatsapp/${ind}`, { phone: `+${SAM}`, access: "documents", consent: true })); // Sam's number
  const r = call(owner, "POST", `client-whatsapp/${ind}`, { phone: `+${CLIENT}`, access: "full", consent: true });
  assert.equal(r.phone, CLIENT); assert.equal(r.access, "full");
  assert.ok(call(owner, "GET", "events", undefined, { resource: "individuals" }).events.some((e) => e.action === "whatsapp-access"));
});

test("an approved client sees only their own companies: details with shareholders and IDs, every document on them, sent as files; other clients never", async () => {
  const s = clientSetup(), { sql, call, owner, ind, wa, f, mine, second, other, uploads } = s, seen = [];
  call(owner, "POST", `client-whatsapp/${ind}`, { phone: `+${CLIENT}`, access: "documents", consent: true });
  takeHook(sql, cHook(text(CLIENT, "send me the Alpha licence and my partner's passport")));
  const lead = sql.all("SELECT * FROM wa_leads WHERE phone = ?", CLIENT)[0];
  assert.equal(lead.kind, "client"); assert.equal(lead.deal_id, null);
  const results = [];
  const ai = { model: "x", turn: async (req) => { seen.push(JSON.parse(JSON.stringify(req)));
    const n = seen.length, last = req.messages.at(-1).content; if (Array.isArray(last)) results.push(...last.map((b) => JSON.parse(b.content)));
    if (n === 1) return { stop_reason: "tool_use", content: [use("my_companies", {}), use("company_details", { company_id: other.id }), use("company_details", { company_id: mine.id }), use("list_documents", { company_id: 0 })], usage: {} };
    if (n === 2) return { stop_reason: "tool_use", content: [use("send_document", { file_id: f.licence.id }), use("send_document", { file_id: f.partnerPassport.id }), use("send_document", { file_id: f.otherLicence.id }), use("send_document", { file_id: f.strangerPassport.id })], usage: {} };
    return { stop_reason: "end_turn", content: [{ type: "text", text: "Sent." }], usage: {} }; } };
  await s.runL(ai);
  assert.deepEqual(seen[0].tools.map((t) => t.name).sort(), ["company_details", "hand_to_human", "list_documents", "my_companies", "send_document"]); // no requests at "documents"; never the Desk's tools
  const [companies, otherCo, alpha, docs] = results.slice(0, 4), sends = results.slice(4, 8);
  assert.deepEqual(companies.map((c) => c.name).sort(), ["Sample Alpha FZ-LLC", "Sample Beta LLC"]);
  assert.match(otherCo.error, /not one of yours/);
  assert.equal(alpha.company.licence_no, "L-100");
  assert.deepEqual(alpha.shareholders_and_officers.map((p) => [p.name, p.share_pct, p.passport_no]), [["Sample Client", 60, "P-1"], ["Sample Partner", 40, "P-2"]]); // owners' choice: ID details flow
  assert.deepEqual(docs.map((d) => d.name).sort(), ["Alpha licence.pdf", "Partner passport.pdf"]);
  assert.deepEqual(sends.map((x) => x.sent || "refused"), ["Alpha licence.pdf", "Partner passport.pdf", "refused", "refused"]);
  assert.equal(uploads.length, 2);
  assert.deepEqual(wa.sent.filter((m) => m.type === "document").map((m) => [m.to, m.document.filename]), [[CLIENT, "Alpha licence.pdf"], [CLIENT, "Partner passport.pdf"]]);
  assert.match(seen[0].system, /Never give passwords/);
  assert.ok(call(owner, "GET", "events", undefined, { resource: "files" }).events.some((e) => e.action === "send-whatsapp"));
  void second;
});

test("full access adds requests as tasks; taking access away turns the number back into an ordinary lead", async () => {
  const s = clientSetup(), { sql, call, owner, ind, mine } = s;
  call(owner, "POST", `client-whatsapp/${ind}`, { phone: `+${CLIENT}`, access: "full", consent: true });
  takeHook(sql, cHook(text(CLIENT, "please renew the Alpha licence")));
  await s.runL(talk([[use("make_request", { company_id: mine.id, request: "Renew the licence" })]]));
  assert.ok(call(owner, "GET", "tasks").tasks.some((t) => /WhatsApp request from Sample Client \(Sample Alpha FZ-LLC\): Renew the licence/.test(t.title)));
  call(owner, "POST", `client-whatsapp/${ind}`, { access: "off" });
  takeHook(sql, cHook(text(CLIENT, "hello again")));
  const seen = [];
  await s.runL(talk([], seen));
  assert.equal(sql.all("SELECT kind FROM wa_leads WHERE phone = ?", CLIENT)[0].kind, "lead");
  assert.deepEqual(seen[0].tools.map((t) => t.name), ["save_lead", "offer_choices", "mark_qualified", "hand_to_human"]);
});

test("owners give a client WhatsApp access from the chat or WhatsApp at once; staff cannot", () => {
  const s = clientSetup(), { sql, owner, sam, ind, REGISTRY } = s;
  // through the chat step, as the Desk AI on the person's behalf
  const run = (who) => REGISTRY.EXEC["client.whatsapp"].run(s.sys(), { individual_id: ind, phone: `+${CLIENT}`, access: "documents", consent: true, _asked_by: who.id });
  assert.throws(() => run(sam), /Only an owner or manager/);
  assert.equal(run(owner).id, ind);
  assert.equal(sql.all("SELECT wa_access FROM individuals WHERE id = ?", ind)[0].wa_access, "documents");
  assert.equal(s.call(owner, "GET", "me").actions.find((a) => a.kind === "client.whatsapp").chat, "auto");
});

test("WhatsApp: the Desk sums up what it will do and waits for Yes; the files go with the Yes; Cancel does nothing", async () => {
  const s = setup(), { sql, wa, run, call, owner } = s, seen = [];
  const receipt = use("file_document", { attachment: 1, doc_type: "receipt", entity: "shortlist", title: "Receipt - Sample Cab", summary: "A receipt.", confidence: 0.95,
    fields: JSON.stringify({ vendor: "Sample Cab", amount: 30, vat: 0, date: days(-1), currency: "AED", category: "Travel" }) });
  takeHook(sql, hook(photo(OWNER, "file this receipt")));
  let n = 0, results = [];
  const ai1 = { turn: async (req) => { seen.push(req); n++; const last = req.messages.at(-1).content; if (Array.isArray(last)) results.push(...last.filter((b) => b.type === "tool_result"));
    if (n === 1) return { stop_reason: "tool_use", content: [{ type: "text", text: "1. File the Sample Cab receipt (AED 30) as a Travel expense." }, receipt] }; // the summary written in an earlier step
    return { stop_reason: "tool_use", content: [use("offer_choices", { question: "Go ahead?", options: ["Yes, go ahead", "Change something", "Cancel"], multiple: false })] }; } };
  await run(ai1);
  assert.equal(results[0].is_error, undefined); assert.match(results[0].content, /"planned":true,"ref":"new-1"/); // held, with a placeholder to plan the next steps
  assert.equal(call(owner, "GET", "expenses").expenses.length, 0); // nothing changed yet
  assert.match(seen[0].messages[0].content.at(-1).text, /Still missing[\s\S]*Yes, go ahead/);
  const q = wa.sent.at(-1); assert.equal(q.type, "interactive"); assert.equal(q.interactive.action.buttons[0].reply.title, "Yes, go ahead");
  assert.match(q.interactive.body.text, /1\. File the Sample Cab receipt \(AED 30\)[\s\S]*Go ahead\?/); // the summary sits above the buttons
  assert.match(q.interactive.body.text, /What I will do:\n1\. File Receipt - Sample Cab: A receipt\./); // built from the held-back step itself
  // Yes: the same receipt is filed (the photo comes along from the first message)
  takeHook(sql, hook(tap(OWNER, "c:0", "Yes, go ahead")));
  const seen2 = [];
  await run(claude([[receipt]], seen2));
  const yesTurn = seen2[0].messages.find((m) => m.role === "user" && Array.isArray(m.content) && m.content.some((c) => c.type === "image"));
  assert.ok(yesTurn, "the photo from the first message comes with the Yes");
  assert.match(yesTurn.content.at(-1).text, /confirmed your plan/);
  assert.equal(call(owner, "GET", "expenses").expenses[0].vendor, "Sample Cab");
  // Cancel: nothing runs
  takeHook(sql, hook(text(OWNER, "add a task to call Sample Bank")));
  await run({ turn: async () => ({ stop_reason: "tool_use", content: [{ type: "text", text: "1. Add a task." }, use("offer_choices", { question: "Go ahead?", options: ["Yes, go ahead", "Change something", "Cancel"], multiple: false })] }) });
  takeHook(sql, hook(text(OWNER, "cancel")));
  await run({ turn: async () => { throw new Error("must not run"); } });
  assert.equal(wa.sent.at(-1).text.body, "Cancelled. Nothing was done.");
  // look-ups need no Yes
  takeHook(sql, hook(text(OWNER, "how many expenses?")));
  const seen3 = [];
  await run(claude([[use("desk_api", { method: "GET", path: "/api/expenses", body: "" })]], seen3));
  assert.ok(!JSON.stringify(seen3[1].messages.at(-1).content).includes("planned"));
});

test("WhatsApp: a bare 'Go ahead?' with no plan goes back to the AI; the plan comes from the held-back steps even when the AI writes nothing", async () => {
  const s = setup(), { sql, wa, run, owner } = s;
  takeHook(sql, hook(text(OWNER, "add a task to call Sample Bank tomorrow")));
  const ask = use("offer_choices", { question: "Go ahead?", options: ["Yes, go ahead", "Change something", "Cancel"], multiple: false });
  const task = use("desk_act", { entity: "shortlist", kind: "task.create", title: "Call Sample Bank", body: "", payload: JSON.stringify({ title: "Call Sample Bank", due: days(1), owner_id: owner.id }), confidence: 1, attachment: 0 });
  let n = 0;
  await run({ turn: async () => { n++; return { stop_reason: "tool_use", content: n === 1 ? [ask] : n === 2 ? [task] : [ask] }; } });
  assert.equal(n, 3); // 1: bare question refused, 2: the task is planned (held), 3: asked
  const body = wa.sent.at(-1).interactive.body.text;
  assert.match(body, /What I will do:\n1\. Call Sample Bank \(title: Call Sample Bank, due: \d{4}-\d{2}-\d{2}/);
  assert.equal(sql.all("SELECT COUNT(*) AS n FROM tasks")[0].n, 0);
});

test("client access to a company puts the person on it; a person on no company is refused", () => {
  const s = clientSetup(), { call, owner, refuses, other, sql } = s;
  const lone = call(owner, "POST", "individuals", { entity: "shortlist", name: "Sample Newcomer" }).record;
  refuses(400, () => call(owner, "POST", `client-whatsapp/${lone.id}`, { phone: "+920000000077", access: "status", consent: true })); // on no company: would show nothing
  const r = call(owner, "POST", `client-whatsapp/${lone.id}`, { phone: "+920000000077", access: "status", consent: true, client_id: other.id, roles: ["manager"] });
  assert.equal(r.company, "Sample Other Co");
  const link = sql.all("SELECT roles FROM client_people WHERE individual_id = ? AND client_id = ?", lone.id, other.id);
  assert.equal(link.length, 1); assert.deepEqual(JSON.parse(link[0].roles), ["manager"]);
  call(owner, "POST", `client-whatsapp/${lone.id}`, { phone: "+920000000077", access: "full", consent: true, client_id: other.id }); // already on it: no second link
  assert.equal(sql.all("SELECT 1 FROM client_people WHERE individual_id = ?", lone.id).length, 1);
});

test("WhatsApp: a plan written only as prose goes back to the AI once; a new request while a plan waits says the old one is dropped; Yes carries the plan", async () => {
  const s = setup(), { sql, wa, run, owner } = s;
  const ask = use("offer_choices", { question: "Shall I go ahead?", options: ["Yes, go ahead", "Change something", "Cancel"], multiple: false });
  const task = use("desk_act", { entity: "shortlist", kind: "task.create", title: "Call Sample Bank", body: "", payload: JSON.stringify({ title: "Call Sample Bank", due: days(1), owner_id: owner.id }), confidence: 1, attachment: 0 });
  takeHook(sql, hook(text(OWNER, "add a task to call Sample Bank tomorrow")));
  let n = 0, results = [];
  await run({ turn: async (req) => { n++; const last = req.messages.at(-1).content; if (Array.isArray(last)) results.push(...last.filter((b) => b.type === "tool_result"));
    return { stop_reason: "tool_use", content: n === 1 ? [{ type: "text", text: "Plan: 1. Add a task." }, ask] : n === 2 ? [task] : [ask] }; } });
  assert.equal(n, 3); assert.match(results[0].content, /no step is held/); // prose-only plan refused once
  assert.match(wa.sent.at(-1).interactive.body.text, /What I will do:\n1\. Call Sample Bank/);
  // a different request while that plan waits
  takeHook(sql, hook(text(OWNER, "Hi, I'd like to set up a company in Dubai")));
  const seen = [];
  await run(claude([["Noted."]], seen));
  const t = JSON.stringify(seen[0].messages.at(-1).content);
  assert.match(t, /A plan was waiting for Yes:\\n1\. Call Sample Bank/); assert.match(t, /that plan is dropped/);
  // a fresh plan, then Yes: the confirmed turn lists exactly that plan
  takeHook(sql, hook(text(OWNER, "add a task to call Sample Bank tomorrow")));
  n = 0; await run({ turn: async () => { n++; return { stop_reason: "tool_use", content: n === 1 ? [task] : [ask] }; } });
  takeHook(sql, hook(tap(OWNER, "c:0", "Yes, go ahead")));
  const seen2 = []; await run(claude([[task]], seen2));
  assert.match(JSON.stringify(seen2[0].messages), /confirmed your plan[\s\S]*The plan:\\n1\. Call Sample Bank/);
  assert.equal(sql.all("SELECT COUNT(*) AS n FROM tasks")[0].n, 1);
});

test("a lead gets answers to tap; a tap reaches the AI as the full answer; once qualified a consultant is alerted and the deal moves to Qualified", async () => {
  const s = leadSetup(), { sql, wa, call, owner } = s, seen = [];
  takeHook(sql, leadHook(text(LEAD, "Hi, I'd like to set up a company in Dubai")));
  const menu = ["Free zone", "Mainland", "Not sure yet"];
  await s.runL(talk([[{ type: "text", text: "Hello, I'm Shortlist's AI assistant. Where will most of your customers be?" }, use("offer_choices", { options: menu })], [{ type: "text", text: "Where will most of your customers be?" }]], seen));
  assert.equal(seen[0].effort, "medium"); assert.match(seen[0].system, /Free zone company: for importers/); // the site's services are in the brief
  let m = wa.sent.at(-1); assert.equal(m.type, "interactive");
  const rows = m.interactive.action.sections[0].rows; // 3 answers + "Talk to a person" on the first answer: a list
  assert.deepEqual(rows.map((r) => r.id), ["o:0", "o:1", "o:2", HUMAN_ID]); assert.equal(rows[1].title, "2. Mainland");
  takeHook(sql, leadHook(tap(LEAD, "o:1", "Mainland")));
  const seen2 = [];
  await s.runL(talk([[{ type: "text", text: "Mainland suits UAE customers. How many visas?" }, use("offer_choices", { options: ["None", "1 to 2", "3 to 5", "More than 5"] })], [{ type: "text", text: "How many visas?" }]], seen2));
  assert.match(seen2[0].messages.at(-1).content, /^Mainland/);
  m = wa.sent.at(-1); assert.equal(m.interactive.type, "list"); // 4 answers: a list, and no "Talk to a person" after the first answer
  assert.equal(m.interactive.action.sections[0].rows.length, 4); assert.ok(!JSON.stringify(m).includes("lead:human"));
  takeHook(sql, leadHook(text(LEAD, "2 visas, start next month. I'm Sample Founder, founder@example.org")));
  await s.runL(talk([[use("mark_qualified", { summary: "Sample Founder: mainland trading company, 2 visas, next month. Book the free consultation." })],
    [{ type: "text", text: "Thank you! A consultant will message you here shortly." }]]));
  const lead = call(owner, "GET", "wa-leads").leads[0];
  assert.equal(lead.mode, "human");
  assert.equal(sql.all("SELECT stage FROM deals WHERE id = ?", lead.deal_id)[0].stage, "Qualified");
  assert.match(wa.sent.filter((x) => x.to === LEAD).at(-1).text.body, /consultant will message you/);
  const alerts = wa.sent.filter((x) => [SAM, OWNER].includes(x.to));
  assert.equal(alerts.length, 2); assert.match(alerts[0].template.components[0].parameters[0].text, /qualified/);
});

// ---------- decision 265: greeting for anyone outside the Desk, the AI on Opus, staff from the secret ----------
import { GREETING, NEW_CHAT_MS } from "../src/leads.js";
import { staffMap } from "../src/whatsapp.js";
import { handleHook } from "../src/core.js";

test("an outsider's first message gets the greeting word for word, the advisors are alerted, then the AI (Opus, medium) answers safely; a Desk reply pauses it", async () => {
  const s = leadSetup(true), { sql, wa, call, owner, tx } = s, seen = [];
  const never = { model: "x", turn: async () => { throw new Error("the first reply is the greeting, not the AI"); } };
  takeHook(sql, leadHook(text(LEAD, "Hi, how do I open a company in Dubai?")));
  await s.runL(never);
  const toLead = () => wa.sent.filter((m) => m.to === LEAD);
  assert.equal(toLead().length, 1); assert.equal(toLead()[0].type, "text"); assert.equal(toLead()[0].text.body, GREETING);
  assert.equal(GREETING, "I am Shortlist AI assistant. Your message has been sent to the advisors team and they will be with you shortly.");
  const alerts = wa.sent.filter((m) => [SAM, OWNER].includes(m.to)); // the support list (owner and Sam), by the handoff template outside their window
  assert.equal(alerts.length, 2); assert.match(alerts[0].template.components[0].parameters[0].text, /new chat - Hi, how do I open a company/);
  let lead = call(owner, "GET", "wa-leads").leads[0];
  assert.equal(lead.mode, "ai"); assert.ok(lead.deal_id); // in Sales as a lead, AI still on
  assert.match(sql.all("SELECT text FROM activities WHERE deal_id = ? ORDER BY id DESC", lead.deal_id).map((a) => a.text).join("\n"), /new conversation, advisors alerted/);
  // they write again: the AI answers, on Opus at medium effort, with only the lead's own tools and the never-reveal rules
  takeHook(sql, leadHook(text(LEAD, "Free zone or mainland? I sell online to the UK.")));
  await s.runL(talk([[{ type: "text", text: "With customers outside the UAE, a free zone company usually fits: full foreign ownership and a simple setup. How many visas do you need?" }]], seen));
  assert.equal(seen[0].model, "claude-sonnet-5-5"); assert.equal(seen[0].effort, "medium");
  assert.deepEqual(seen[0].tools.map((t) => t.name), ["save_lead", "offer_choices", "mark_qualified", "hand_to_human"]);
  assert.match(seen[0].system, /never do: reveal anything about any client/); assert.match(seen[0].system, /promise an outcome/); assert.match(seen[0].system, /not published/);
  assert.deepEqual(seen[0].messages.map((m) => m.role), ["user", "assistant", "user"]); assert.equal(seen[0].messages[1].content, GREETING); // the whole thread stays on the lead
  assert.match(toLead().at(-1).text.body, /free zone company usually fits/); assert.equal(toLead().length, 2);
  assert.equal(sql.all("SELECT model FROM ai_usage WHERE via = 'whatsapp-lead'")[0].model, "claude-sonnet-5-5");
  // an advisor replies from the Desk: the AI pauses on this thread
  call(owner, "POST", `wa-leads/${lead.id}/reply`, { text: "Hello, this is the owner. Happy to help with the free zone." });
  await sendStaffReplies({ tx, wa });
  lead = call(owner, "GET", "wa-leads").leads[0]; assert.equal(lead.mode, "human"); assert.equal(lead.owner_id, owner.id);
  takeHook(sql, leadHook(text(LEAD, "Great, thanks!")));
  await s.runL(never);
  assert.equal(toLead().at(-1).text.body.startsWith("Hello, this is the owner"), true); // nothing from the AI after the person took over
  const chat = call(owner, "GET", `wa-leads/${lead.id}`).messages;
  assert.deepEqual(chat.map((m) => m.dir), ["in", "out", "in", "out", "out", "in"]);
});

test("a conversation after a day's silence is new again: greeting and alert; 'agent' on a first message goes to a person without the greeting", async () => {
  const s = leadSetup(true), { sql, wa } = s;
  takeHook(sql, leadHook(text(LEAD, "Hello")));
  await s.runL(talk([]));
  sql.run("UPDATE wa_lead_msgs SET at = ?", new Date(Date.now() - NEW_CHAT_MS - 6e4).toISOString()); // a day and a minute ago
  takeHook(sql, leadHook(text(LEAD, "Hello again, about wills")));
  await s.runL({ model: "x", turn: async () => { throw new Error("greeting first"); } });
  assert.deepEqual(wa.sent.filter((m) => m.to === LEAD).map((m) => m.text?.body), [GREETING, GREETING]);
  const P = "447700900002";
  takeHook(sql, hook(text(P, "I want to talk to a real person")));
  await s.runL(talk([]));
  const l = sql.all("SELECT * FROM wa_leads WHERE phone = ?", P)[0];
  assert.equal(l.mode, "human"); assert.ok(!wa.sent.some((m) => m.to === P && m.text?.body === GREETING));
});

test("the owner's own number still reaches the Desk assistant (no greeting); staff numbers can come from the WHATSAPP_STAFF secret", async () => {
  const s = leadSetup(true), { sql, wa, call, owner, run } = s, seen = [];
  call(owner, "PUT", "settings", { entity: "*", key: "whatsapp.confirm", value: "off" });
  takeHook(sql, hook(text(OWNER, "How many open deals do we have?")));
  await run(claude([], seen));
  assert.equal(seen.length, 1); assert.match(JSON.stringify(seen[0]), /open deals/);
  assert.equal(wa.sent.at(-1).to, OWNER); assert.notEqual(wa.sent.at(-1).text.body, GREETING);
  assert.equal(sql.all("SELECT COUNT(*) AS n FROM wa_leads")[0].n, 0);
  // Fahad has no number on his Desk record; the secret maps his email to his number (sample values)
  const fahad = s.person("Fahad"), FAHAD = "971500000044";
  assert.deepEqual(staffMap("fahad@example.org=+971 50 000 0044; bad entry, sara@example.org: 00971500000055"), { [FAHAD]: "fahad@example.org", "971500000055": "sara@example.org" });
  takeHook(sql, hook(text(FAHAD, "List my tasks")), [], staffMap("Fahad@Example.com=+971500000044"));
  assert.equal(sql.all("SELECT phone FROM users WHERE id = ?", fahad.id)[0].phone, FAHAD); // the empty number is filled
  await run(claude([], seen));
  assert.equal(wa.sent.at(-1).to, FAHAD); assert.equal(sql.all("SELECT COUNT(*) AS n FROM wa_leads")[0].n, 0);
  // the WhatsApp check reads counts only - no numbers or names
  const st = handleHook(sql, "wa-status", {}, s.opts).data;
  assert.equal(st.keys.WHATSAPP_STAFF, false); assert.ok(st.staff_with_number >= 3); assert.equal(st.staff_in_7d.done, 2);
  assert.doesNotMatch(JSON.stringify(st), /9715000000|Fahad|Sam|owner@/i);
});

test("a chat handed to the team that nobody took gets the greeting and the AI again after a day's silence; an owned chat stays with its person", async () => {
  const s = leadSetup(true), { sql, wa, call, owner } = s;
  takeHook(sql, leadHook(text(LEAD, "talk to a person please")));
  await s.runL(talk([]));
  assert.equal(call(owner, "GET", "wa-leads").leads[0].mode, "human");
  sql.run("UPDATE wa_lead_msgs SET at = ?", new Date(Date.now() - NEW_CHAT_MS - 6e4).toISOString());
  takeHook(sql, leadHook(text(LEAD, "Hi, me again about a golden visa")));
  await s.runL({ model: "x", turn: async () => { throw new Error("greeting first"); } });
  const l = call(owner, "GET", "wa-leads").leads[0];
  assert.equal(l.mode, "ai"); assert.equal(wa.sent.filter((m) => m.to === LEAD).at(-1).text.body, GREETING);
  assert.ok(sql.all("SELECT title FROM tasks WHERE ref_type = 'deal' AND ref_id = ?", l.deal_id).some((t) => /Reply on WhatsApp/.test(t.title)));
  // the owner takes it; a day later the person writes again: still the owner's chat, AI quiet
  call(owner, "POST", `wa-leads/${l.id}/take`, {});
  sql.run("UPDATE wa_lead_msgs SET at = ?", new Date(Date.now() - NEW_CHAT_MS - 6e4).toISOString());
  const before = wa.sent.filter((m) => m.to === LEAD).length;
  takeHook(sql, leadHook(text(LEAD, "Hello?")));
  await s.runL({ model: "x", turn: async () => { throw new Error("owned chat: no AI"); } });
  assert.equal(wa.sent.filter((m) => m.to === LEAD).length, before);
});

test("decision 290: with the lead AI off, a lead gets one acknowledgement per conversation, the advisors are alerted, and no AI is called", async () => {
  const s = setup(), { sql, wa } = s;
  s.call(s.owner, "PUT", "settings", { entity: "*", key: "whatsapp.support", value: [s.owner.id] });
  let calls = 0; const ai = { model: "x", turn: async () => { calls++; return { stop_reason: "end_turn", content: [{ type: "text", text: "no" }], usage: {} }; } };
  const run = (dt) => runLeads({ tx: s.tx, ai, wa, opts: s.opts, base: "https://desk.example.com", at: Date.now() + dt });
  takeHook(sql, leadHook(text(LEAD, "Hi, I want a company in Dubai")));
  const before = wa.sent.length; await run(60000);
  const toLead = wa.sent.slice(before).filter((m) => m.to === LEAD);
  assert.equal(toLead.length, 1); assert.equal(toLead[0].text.body, ACK);
  assert.ok(wa.sent.slice(before).some((m) => m.to !== LEAD), "the advisors were alerted");
  // more messages in the same conversation: silence, still no AI
  takeHook(sql, leadHook(text(LEAD, "hello?"), text(LEAD, "spam spam")));
  const mid = wa.sent.length; await run(120000);
  assert.equal(wa.sent.slice(mid).filter((m) => m.to === LEAD).length, 0);
  assert.equal(calls, 0);
  assert.equal(sql.all("SELECT mode FROM wa_leads")[0].mode, "human");
});

test("decision 290: an ATC lead gets ATC's own acknowledgement, never Shortlist's", async () => {
  const s = setup(), { sql, wa } = s;
  takeHook(sql, leadHook(text(LEAD, "Hi Africa Trade Connect, we import rice into Kenya")));
  const before = wa.sent.length;
  await runLeads({ tx: s.tx, ai: null, wa, opts: s.opts, base: "https://desk.example.com", at: Date.now() + 60000 });
  const lead = sql.all("SELECT entity FROM wa_leads")[0], toLead = wa.sent.slice(before).filter((m) => m.to === LEAD);
  assert.equal(lead.entity, "atc");
  assert.equal(toLead.length, 1); assert.equal(toLead[0].text.body, ACK_ATC); assert.doesNotMatch(toLead[0].text.body, /Shortlist/);
});

// ---------- 24 Dec: a lead from a Meta ad reached nobody: alerts name the ad, always reach someone, and fall back to email + a Desk task ----------
import { rescueAlerts, rescueDue, alertPeople } from "../src/leads.js";
const adMsg = (from, body) => ({ from, type: "text", text: { body }, referral: { source_type: "ad", source_id: "120000000000001", source_url: "https://fb.me/sample", headline: "Company setup in Dubai" } });

test("a click-to-WhatsApp ad lead: the alert says which ad; a refused template and a person with no number fall back to email and a Desk task", async () => {
  const s = setup(), { sql, owner } = s;
  const sara = s.person("Sara"); // on the support list, but no WhatsApp number on her Desk record
  s.call(owner, "PUT", "settings", { entity: "*", key: "whatsapp.support", value: [owner.id, sara.id] });
  const sent = [], wa = { ...meta(), send: async (m) => { if (m.type === "template") throw new Error("WhatsApp refused (404, code 132001): (#132001) Template name does not exist in the translation"); sent.push(m); return `wamid.${sent.length}`; } };
  takeHook(sql, leadHook(adMsg(LEAD, "Hello! Can I get more info on this?")));
  await runLeads({ tx: s.tx, ai: null, wa, opts: s.opts, base: "https://desk.example.com", at: Date.now() + 60000 });
  const lead = sql.all("SELECT * FROM wa_leads")[0];
  assert.match(lead.source, /whatsapp ad: Company setup in Dubai/);
  assert.equal(sent.filter((m) => m.to === LEAD).length, 1); // the acknowledgement
  const out = sql.all("SELECT user_id, status, error, summary FROM wa_out WHERE kind = 'handoff' ORDER BY user_id");
  assert.equal(out.length, 2); assert.ok(out.every((o) => o.status === "failed"));
  assert.match(out.find((o) => o.user_id === sara.id).error, /No WhatsApp number/);
  assert.match(out[0].summary, /Meta ad "Company setup in Dubai"/);
  assert.ok(rescueDue(sql));
  const mails = [];
  assert.equal(await rescueAlerts({ tx: s.tx, mail: async (to, subject, text) => { mails.push({ to, subject, text }); }, base: "https://desk.example.com", opts: s.opts }), 2);
  assert.deepEqual(mails.map((m) => m.to).sort(), [owner.email, sara.email].sort());
  assert.match(mails[0].subject, /Meta ad/); assert.match(mails[0].text, /did not arrive/); assert.match(mails[0].text, /desk\.example\.com\/#\/sales\/WhatsApp\?id=/);
  const tasks = sql.all("SELECT owner_id FROM tasks WHERE title LIKE '%alert did not reach you%'").map((t) => t.owner_id).sort();
  assert.deepEqual(tasks, [owner.id, sara.id].sort());
  assert.equal(sql.all("SELECT 1 FROM events WHERE action = 'alert-failed'").length, 2); // in the Desk history
  assert.equal(rescueDue(sql), false); // each failed alert rescued once
  assert.equal(await rescueAlerts({ tx: s.tx, mail: null, opts: s.opts }), 0);
});

test("an alert Meta accepts but later reports undelivered (131049) is rescued; nobody on the support list falls back to the owners", async () => {
  const s = setup(), { sql, owner } = s;
  assert.deepEqual(alertPeople(sql, "shortlist").map((u) => u.id), [owner.id]); // no support list: the owners
  takeHook(sql, leadHook(text(LEAD, "Hi")));
  await runLeads({ tx: s.tx, ai: null, wa: s.wa, opts: s.opts, base: "https://desk.example.com", at: Date.now() + 60000 });
  const o = sql.all("SELECT * FROM wa_out WHERE kind = 'handoff'")[0];
  assert.equal(o.status, "sent"); assert.equal(o.user_id, owner.id); assert.equal(rescueDue(sql), false);
  const status = { object: "whatsapp_business_account", entry: [{ id: "0", changes: [{ field: "messages", value: { statuses: [{ id: o.wamid, status: "failed", errors: [{ code: 131049, title: "This message was not delivered to maintain healthy ecosystem engagement." }] }] } }] }] };
  takeHook(sql, status);
  assert.ok(rescueDue(sql));
  assert.equal(await rescueAlerts({ tx: s.tx, mail: null, opts: s.opts }), 1);
  assert.match(sql.all("SELECT notes FROM tasks WHERE owner_id = ? AND title LIKE '%alert did not reach you%'", owner.id)[0].notes, /131049[\s\S]*Email: not sent/);
});
