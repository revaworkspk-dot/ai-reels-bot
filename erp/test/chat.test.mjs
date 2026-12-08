// Ask the Desk with attached files: reading, filing, acting through the automation rules, the fences, and Undo.
import test from "node:test";
import assert from "node:assert/strict";
import { world, days } from "./helper.mjs";
import { runAssistant } from "../src/jobs.js";

const PNG = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 1, 2, 3]);
const put = (w, user, name = "receipt.png", mime = "image/png") => w.raw(user, "POST", "upload", {}, {}, { bytes: PNG, mime, filename: name }).data.blob.id;
let n = 0;
const use = (name, input) => ({ type: "tool_use", id: `t${++n}`, name, input });
const receipt = (attachment, vendor, amount, extra = {}) => use("file_document", { attachment, doc_type: "receipt", entity: "shortlist", title: `Receipt - ${vendor}`, summary: `A receipt from ${vendor}.`, confidence: 0.95,
  fields: JSON.stringify({ vendor, amount, vat: 0, date: days(-1), currency: "AED", category: "Travel", ...extra }) });
const act = (kind, payload, extra = {}) => use("desk_act", { entity: "shortlist", kind, title: `Sample ${kind}`, body: "", payload: JSON.stringify(payload), confidence: 1, attachment: 0, ...extra });

/** Runs the assistant with a stand-in for Claude. `script` is a list of turns; each turn is a list of tool calls, or a function of sql returning one. */
async function chat(w, user, { text = "", files = [], script = [], entity } = {}) {
  const seen = []; let turn = 0;
  const out = await runAssistant({ tx: (fn) => fn(w.sql), userOf: () => user, text, files, entity, opts: w.opts, ai: { turn: async ({ messages, tools, system }) => {
    seen.push({ messages: structuredClone(messages), tools, system });
    const step = script[turn++];
    if (!step) return { stop_reason: "end_turn", content: [{ type: "text", text: "Done." }] };
    return { stop_reason: "tool_use", content: typeof step === "function" ? step(w.sql) : step };
  } } });
  return { ...out, seen, results: seen.slice(1).map((s) => s.messages.at(-1).content) };
}

test("file these receipts: read from the photos, recorded by themselves, linked, and undone one by one", async () => {
  const w = world(), { owner, call, sql } = w;
  const a = put(w, owner, "taxi.png"), b = put(w, owner, "lunch.png");
  const r = await chat(w, owner, { text: "file these receipts", files: [a, b], script: [[receipt(1, "Sample Taxi", 52.5), receipt(2, "Sample Cafe", 105, { vat: 5, category: "Meals" })]] });
  // Claude was shown both pictures, numbered, with the person's words after them
  const first = r.seen[0].messages.at(-1).content;
  assert.equal(first.filter((c) => c.type === "image").length, 2);
  assert.match(first.find((c) => c.type === "text").text, /Attachment 1: "taxi.png" \(Desk file \d+\)/);
  assert.match(first.at(-1).text, /^\[Now: \d{4}-\d{2}-\d{2} \d{2}:\d{2} UAE time.*\]\nfile these receipts$/);
  assert.ok(r.seen[0].tools.some((t) => t.name === "file_document"));
  const ex = call(owner, "GET", "expenses").expenses;
  assert.deepEqual(ex.map((e) => e.vendor).sort(), ["Sample Cafe", "Sample Taxi"]);
  assert.ok(ex.every((e) => e.file_id));
  assert.equal(r.steps.length, 2);
  assert.ok(r.steps.every((s) => s.status === "done" && s.undo && s.links.some((l) => l.go === "#/accounts/Expenses")));
  const files = sql.all("SELECT * FROM files WHERE source = 'chat' ORDER BY id");
  assert.equal(files.length, 2); assert.ok(files.every((f) => f.status === "filed" && f.kind === "receipt" && f.area === "accounts" && f.ref_type === "expense"));
  const props = sql.all("SELECT p.*, u.name AS by FROM proposals p JOIN users u ON u.id = p.proposed_by WHERE kind = 'expense.create'");
  assert.ok(props.every((p) => p.status === "auto" && p.by === "Desk AI"));
  // Undo the taxi: the expense goes, the document stays but is no longer filed against it
  const taxi = r.steps.find((s) => /Taxi/.test(s.title));
  const u = call(owner, "POST", `chat-steps/${taxi.id}/undo`, {});
  assert.equal(u.step.status, "undone"); assert.deepEqual(u.kept, []);
  assert.deepEqual(call(owner, "GET", "expenses").expenses.map((e) => e.vendor), ["Sample Cafe"]);
  assert.equal(sql.all("SELECT status FROM proposals WHERE kind = 'expense.create' AND title LIKE '%Taxi%'")[0].status, "undone");
  assert.equal(sql.all("SELECT ref_id FROM files WHERE name LIKE '%Taxi%'")[0].ref_id, null);
  w.refuses(409, () => call(owner, "POST", `chat-steps/${taxi.id}/undo`, {}));
  assert.equal(call(owner, "GET", "chat-steps").steps.length, 2);
});

test("a client from a licence, then its setup invoice by itself, while sending it waits for approval", async () => {
  const w = world(), { owner, call, sql } = w;
  const lic = put(w, owner, "licence.pdf", "application/pdf");
  const client = () => sql.all("SELECT * FROM clients WHERE licence_no = 'SAMPLE-123'")[0];
  const r = await chat(w, owner, { text: "make a client from this licence and raise their setup invoice, then send it", files: [lic], script: [
    [use("file_document", { attachment: 1, doc_type: "trade_licence", entity: "shortlist", title: "Trade licence - Sample Trading FZ-LLC", summary: "A free zone licence.", confidence: 0.97,
      fields: JSON.stringify({ legal_name: "Sample Trading FZ-LLC", licence_no: "SAMPLE-123", authority: "Sample Free Zone", expiry_date: days(300), activity: "General trading" }) })],
    () => [act("invoice.create", { client_id: client().id, bill_to: client().name, lines: [{ description: "Company setup", qty: 1, unit_price: 10000, vat_rate: 5 }] }, { title: "Setup invoice for Sample Trading FZ-LLC" })],
    (s) => [act("invoice.send", { invoice_id: s.all("SELECT id FROM invoices")[0].id }, { title: "Send the setup invoice" })],
  ] });
  assert.equal(r.seen[0].messages.at(-1).content.filter((c) => c.type === "document").length, 1);
  const c = client(); assert.equal(c.name, "Sample Trading FZ-LLC");
  const inv = call(owner, "GET", "invoices").invoices[0];
  assert.equal(inv.status, "draft"); assert.equal(inv.total, 10500); assert.equal(inv.client_id, c.id);
  assert.deepEqual(r.steps.map((s) => s.status), ["done", "done", "waiting"]);
  assert.ok(r.steps[0].links.some((l) => l.go === `#/clients/Clients?id=${c.id}`));
  assert.ok(r.steps[1].links.some((l) => l.go === `#/accounts/Invoices?id=${inv.id}`));
  assert.ok(r.steps[2].links.some((l) => l.go === "#/automation/Approvals"));
  assert.match(r.results[2][0].content, /waiting for approval/);
  assert.equal(sql.all("SELECT COUNT(*) AS n FROM outbox")[0].n, 0);
  // the person who asked can approve it: the Desk AI filed it, on their behalf
  const send = call(owner, "GET", "proposals", undefined, { status: "pending" }).proposals.find((p) => p.kind === "invoice.send");
  assert.match(send.body, /Asked by .* in Ask the Desk/);
  call(owner, "POST", `proposals/${send.id}/approve`, {});
  assert.equal(sql.all("SELECT COUNT(*) AS n FROM outbox")[0].n, 1);
  // the licence document is filed against the client
  assert.equal(sql.all("SELECT ref_type, ref_id FROM files WHERE source = 'chat'")[0].ref_id, c.id);
});

test("the owners' settings decide: per step, and the chat switch", async () => {
  const w = world(), { owner, call, sql } = w;
  const me = call(owner, "GET", "me"), inv = me.actions.find((a) => a.kind === "invoice.create");
  assert.equal(inv.auto, "ask"); assert.equal(inv.chat, "auto"); assert.equal(me.chat_mode, "internal");
  assert.equal(me.actions.find((a) => a.kind === "invoice.send").chat, "ask");
  call(owner, "PUT", "settings", { entity: "*", key: "auto.invoice.send", value: "auto" }); // an owner lets it run: the chat may then queue it for sending
  assert.equal(call(owner, "GET", "me").actions.find((a) => a.kind === "invoice.send").chat, "auto");
  call(owner, "PUT", "settings", { entity: "*", key: "auto.invoice.send", value: null });
  assert.equal(me.actions.find((a) => a.kind === "invoice.send").outward, true);
  const line = { bill_to: "Sample Client", lines: [{ description: "Advice", qty: 1, unit_price: 100, vat_rate: 5 }] };
  // the chat switch set to "ask": even internal steps wait
  call(owner, "PUT", "settings", { entity: "*", key: "auto.chat", value: "ask" });
  let r = await chat(w, owner, { text: "raise an invoice", script: [[act("invoice.create", line)]] });
  assert.equal(r.steps[0].status, "waiting"); assert.equal(sql.all("SELECT COUNT(*) AS n FROM invoices")[0].n, 0);
  // back to internal; the owners set expenses to "ask first": a receipt now waits
  call(owner, "PUT", "settings", { entity: "*", key: "auto.chat", value: "internal" });
  call(owner, "PUT", "settings", { entity: "*", key: "auto.expense.create", value: "ask" });
  r = await chat(w, owner, { text: "file this", files: [put(w, owner)], script: [[receipt(1, "Sample Fuel", 80)]] });
  assert.equal(r.steps[0].status, "waiting"); assert.equal(sql.all("SELECT COUNT(*) AS n FROM expenses")[0].n, 0);
  // an unclear reading waits even when the step may run by itself
  call(owner, "PUT", "settings", { entity: "*", key: "auto.expense.create", value: "auto" });
  r = await chat(w, owner, { text: "file this", files: [put(w, owner)], script: [[{ ...receipt(1, "Sample Shop", 40), input: { ...receipt(1, "Sample Shop", 40).input, confidence: 0.3 } }]] });
  assert.equal(r.steps[0].status, "waiting");
  // agents keep their own default
  assert.equal(call(owner, "GET", "me").actions.find((a) => a.kind === "invoice.create").auto, "ask");
});

test("fences: area, role, someone else's file, the vault and new records through desk_api", async () => {
  const w = world(), { owner, call, sql, person, refuses } = w;
  const sam = person("Sam", { areas: ["sales"] });
  const r = await chat(w, sam, { text: "file this and add a vault entry", files: [put(w, sam)], script: [[receipt(1, "Sample Taxi", 20), act("expense.create", { vendor: "X", amount: 5 }),
    act("record.create", { resource: "vault-items", title: "x" }), act("record.create", { resource: "files", name: "x" }),
    use("desk_api", { method: "POST", path: "/api/contacts", body: JSON.stringify({ name: "Sample Person" }) })]] });
  const res = r.results[0];
  assert.ok(res.every((x) => x.is_error), JSON.stringify(res));
  assert.match(res[0].content, /Refused \(403\)/); assert.match(res[1].content, /Refused \(403\)/);
  assert.match(res[4].content, /desk_act/);
  assert.equal(r.steps.length, 0); assert.equal(sql.all("SELECT COUNT(*) AS n FROM expenses")[0].n, 0);
  const types = r.seen[0].tools.find((t) => t.name === "file_document").input_schema.properties.doc_type.enum;
  assert.deepEqual(types, ["business_card"]); // only the document types of Sam's areas
  // a contact is fine for Sam, through desk_act
  const ok = await chat(w, sam, { text: "add Sample Person", script: [[act("record.create", { resource: "contacts", name: "Sample Person", email: "sample@example.com" })]] });
  assert.equal(ok.steps[0].status, "done"); assert.equal(call(owner, "GET", "contacts").contacts[0].name, "Sample Person");
  // files uploaded by someone else cannot be attached; a read-only person cannot attach at all
  await assert.rejects(chat(w, sam, { files: [put(w, owner)] }), (e) => e.status === 403);
  const rita = person("Rita", { role: "readonly" });
  await assert.rejects(chat(w, rita, { files: [put(w, owner)] }), (e) => e.status === 403);
  // another person's step: not theirs to undo; the owner may
  const st = ok.steps[0].id, tom = person("Tom");
  refuses(404, () => call(tom, "POST", `chat-steps/${st}/undo`, {}));
  assert.equal(call(tom, "GET", "chat-steps").steps.length, 0);
  assert.equal(call(owner, "POST", `chat-steps/${st}/undo`, {}).step.status, "undone");
  assert.equal(call(owner, "GET", "contacts").contacts.length, 0);
});

test("undo puts changed fields back and leaves what someone changed since", async () => {
  const w = world(), { owner, call, sql } = w;
  const c = call(owner, "POST", "contacts", { name: "Sample Person", role: "Buyer" }).record;
  const r = await chat(w, owner, { text: "she is now the manager; also add Sample Other", script: [[use("desk_api", { method: "PATCH", path: `/api/contacts/${c.id}`, body: JSON.stringify({ role: "Manager" }) }),
    act("record.create", { resource: "contacts", name: "Sample Other" })]] });
  assert.equal(r.steps.length, 2); assert.equal(r.actions.length, 1);
  assert.equal(r.steps[0].title, "Changed contact: Sample Person");
  sql.run("UPDATE contacts SET updated_at = '2999-01-01T00:00:00.000Z' WHERE name = 'Sample Other'"); // someone edited it afterwards
  call(owner, "POST", `chat-steps/${r.steps[0].id}/undo`, {});
  assert.equal(call(owner, "GET", `contacts/${c.id}`).record.role, "Buyer");
  const u = call(owner, "POST", `chat-steps/${r.steps[1].id}/undo`, {});
  assert.match(u.kept[0], /Sample Other was changed since/);
  assert.equal(call(owner, "GET", "contacts").contacts.length, 2);
});

test("a payment proof is matched to its invoice, and undoing it restores the balance", async () => {
  const w = world(), { owner, call } = w;
  const inv = call(owner, "POST", "invoices", { entity: "shortlist", bill_to: "Sample Client LLC", lines: [{ description: "Setup", qty: 1, unit_price: 1000, vat_rate: 5 }] }).record;
  call(owner, "POST", `invoices/${inv.id}/send`, {});
  const r = await chat(w, owner, { text: "they paid", files: [put(w, owner, "transfer.png")], script: [[use("file_document", { attachment: 1, doc_type: "payment_proof", entity: "shortlist", title: "Transfer", summary: "A bank transfer.", confidence: 0.95,
    fields: JSON.stringify({ payer: "Sample Client LLC", amount: 1050, date: days(0), reference: `Payment ${inv.number}`, invoice_number: inv.number, method: "bank-transfer", currency: "AED" }) })]] });
  assert.equal(r.steps[0].status, "done");
  assert.equal(call(owner, "GET", `invoices/${inv.id}`).record.status, "paid");
  call(owner, "POST", `chat-steps/${r.steps[0].id}/undo`, {});
  const back = call(owner, "GET", `invoices/${inv.id}`).record;
  assert.equal(back.balance, 1050); assert.equal(back.status, "sent");
  assert.equal(call(owner, "GET", "payments").payments.length, 0);
});

test("without the AI key the chat says so and keeps nothing", async () => {
  const w = world();
  const out = await runAssistant({ tx: (fn) => fn(w.sql), userOf: () => w.owner, text: "hi", files: [put(w, w.owner)], opts: w.opts, ai: null });
  assert.match(out.reply, /not connected/); assert.deepEqual(out.steps, []);
});

test("cost: the owners' model and effort are used, every request's cost is kept and shown", async () => {
  const w = world(), { owner, call } = w;
  call(owner, "PUT", "settings", { entity: "*", key: "ai.model", value: "claude-haiku-5-5" });
  const asks = [];
  const usage = { input_tokens: 1000, output_tokens: 200, cache_read_input_tokens: 8000, cache_creation_input_tokens: 0 };
  const out = await runAssistant({ tx: (fn) => fn(w.sql), userOf: () => owner, text: "hi", opts: w.opts, ai: { model: "claude-opus-5-5", turn: async (req) => { asks.push(req);
    return { stop_reason: "end_turn", content: [{ type: "text", text: "Hello." }], usage }; } } });
  assert.equal(asks[0].model, "claude-haiku-5-5"); assert.equal(asks[0].effort, "low");
  assert.ok(asks[0].tools.some((t) => t.name === "file_document")); // same tool list with or without attachments, so the cache is shared
  // Haiku: 1000 x 0.10 + 200 x 0.50 + 8000 x 0.01 per million = US$0.00028
  assert.equal(out.usage.cost, 0.0003); assert.equal(out.usage.model, "claude-haiku-5-5");
  const spend = call(owner, "GET", "ai-spend");
  assert.equal(spend.today.n, 1); assert.ok(Math.abs(spend.today.c - 0.00028) < 1e-9); assert.equal(spend.by[0].via, "chat");
  // an unknown model in the settings is ignored: the Worker's default is used
  call(owner, "PUT", "settings", { entity: "*", key: "ai.model", value: "something-else" });
  await runAssistant({ tx: (fn) => fn(w.sql), userOf: () => owner, text: "hi", opts: w.opts, ai: { model: "claude-opus-5-5", turn: async (req) => { asks.push(req); return { stop_reason: "end_turn", content: [{ type: "text", text: "x" }], usage }; } } });
  assert.equal(asks[1].model, undefined);
  assert.equal(call(owner, "GET", "me").ai_effort, "low");
});

test("a step with a wrong value goes back to the AI to fix, and nothing is filed or left waiting", async () => {
  const w = world(), { owner, call, sql } = w;
  const c = call(owner, "POST", "clients", { entity: "shortlist", type: "company", name: "Sample Consultancy FZE", status: "active" }).record;
  const person = { resource: "client-people", client_id: c.id, name: "Sample Owner", share_pct: 100 };
  const r = await chat(w, owner, { text: "add the owner from the licence", script: [[act("record.create", { ...person, role: "Shareholder and Manager" })],
    [act("record.create", { ...person, role: "shareholder", position: "Manager" })]] });
  assert.match(r.seen[0].system, /role \(one of: shareholder\|manager\|director/); // the AI is told the allowed values
  assert.ok(r.results[0][0].is_error); assert.match(r.results[0][0].content, /Nothing was filed: Role must be one of/i);
  assert.equal(r.steps.length, 1); assert.equal(r.steps[0].status, "done");
  assert.equal(sql.all("SELECT COUNT(*) AS n FROM proposals")[0].n, 1); // only the corrected one, which ran
  assert.equal(sql.all("SELECT role, position FROM client_people")[0].role, "shareholder");
  // a step that would wait for approval is tried too: sending an invoice that does not exist is refused at once
  const s = await chat(w, owner, { text: "send invoice 999", script: [[act("invoice.send", { invoice_id: 999 })]] });
  assert.ok(s.results[0][0].is_error); assert.equal(call(owner, "GET", "proposals", undefined, { status: "pending" }).proposals.length, 0);
});

test("the vault: the chat can add and change entries, never see a password", async () => {
  const w = world(), { owner, call, sql } = w;
  const r = await chat(w, owner, { text: "save the free zone portal login", script: [[use("desk_api", { method: "POST", path: "/api/vault-items",
    body: JSON.stringify({ entity: "shortlist", kind: "portal", title: "Sample free zone portal", url: "https://portal.example.com", username: "sample", secret: "Sample-Pass-123!" }) })],
    (s) => { const id = s.all("SELECT id FROM vault_items")[0].id; return [use("desk_api", { method: "PATCH", path: `/api/vault-items/${id}`, body: JSON.stringify({ notes: "One-time code goes to the office email." }) }),
      use("desk_api", { method: "POST", path: `/api/vault-items/${id}/reveal`, body: "{}" }), use("desk_api", { method: "GET", path: "/api/vault-access", body: "" }), use("desk_api", { method: "GET", path: `/api/vault-items/${id}`, body: "" })]; }] });
  assert.ok(!r.results[0][0].is_error, r.results[0][0].content);
  const [patch, reveal, access, get] = r.results[1];
  assert.ok(!patch.is_error); assert.match(reveal.content, /Refused \(403\)/); assert.match(access.content, /Refused \(403\)/);
  assert.ok(!get.is_error); assert.ok(!get.content.includes("Sample-Pass-123!"));
  assert.ok(!JSON.stringify(r.results).includes("Sample-Pass-123!"));
  const it = sql.all("SELECT * FROM vault_items")[0]; assert.equal(it.notes, "One-time code goes to the office email."); assert.ok(it.secret && !it.secret.includes("Sample-Pass"));
  assert.match(r.seen[0].system, /plain text \(no markdown/);
  assert.equal(call(owner, "GET", `vault-items/${it.id}`).item.title, "Sample free zone portal");
});

test("a login described in words becomes its parts, and the AI is told what is still missing", async () => {
  const w = world(), { owner, call, sql } = w;
  const r = await chat(w, owner, { text: "create a login for the bank: username sample, password Sample-Long-Pass-2026, code by SMS to my phone +971500000000, memorable word is sample-word", script: [
    [use("desk_api", { method: "POST", path: "/api/vault-items", body: JSON.stringify({ entity: "shortlist", kind: "login", login_type: "bank", title: "Sample bank", username: "sample", secret: "Sample-Long-Pass-2026" }) })],
    (s) => { const id = s.all("SELECT id FROM vault_items")[0].id; return [
      use("desk_api", { method: "POST", path: "/api/vault-factors", body: JSON.stringify({ item_id: id, kind: "otp_sms", detail: "+971500000000", holder_id: owner.id }) }),
      use("desk_api", { method: "POST", path: "/api/vault-factors", body: JSON.stringify({ item_id: id, kind: "memorable", detail: "Memorable word", secret: "sample-word" }) }),
      use("desk_api", { method: "POST", path: "/api/vault-factors/1/reveal", body: "{}" })]; }] });
  assert.match(r.seen[0].system, /end by asking one short question/);
  const created = JSON.parse(r.results[0][0].content).item;
  assert.deepEqual(created.missing.map((m) => m.kind), ["account_id", "memorable", "security_question", "otp_sms", "push", "pin", "recovery_codes"]);
  const [sms, word, reveal] = r.results[1];
  assert.ok(!sms.is_error && !word.is_error); assert.match(reveal.content, /Refused \(403\)/);
  const after = JSON.parse(word.content).item;
  assert.deepEqual(after.missing.map((m) => m.kind), ["account_id", "security_question", "push", "pin", "recovery_codes"]);
  assert.match(after.sign_in, /^Password, then One-time code by SMS or call \(\+971500000000\), .*, then Memorable word or phrase$/);
  assert.ok(!JSON.stringify(r.results).includes("sample-word") && !JSON.stringify(r.results).includes("Sample-Long-Pass-2026"));
  const f = sql.all("SELECT * FROM vault_factors ORDER BY id"); assert.equal(f.length, 2); assert.ok(f[1].secret && !f[1].secret.includes("sample-word"));
  assert.equal(call(owner, "POST", `vault-factors/${f[1].id}/reveal`, {}).secret, "sample-word"); // a person can see it, and it is written down
});

test("a passport attached while adding a person to a company is kept on the person", async () => {
  const w = world(), { owner, call, sql } = w;
  const c = call(owner, "POST", "clients", { entity: "shortlist", name: "Sample Attach FZE", type: "company" }).record;
  const r = await chat(w, owner, { text: "add her as manager", files: [put(w, owner, "passport.png")], script: [[act("record.create", { resource: "client-people", client_id: c.id, name: "Sample Her", roles: ["manager"] }, { attachment: 1 })]] });
  assert.equal(r.steps[0].status, "done");
  const ind = sql.all("SELECT id FROM individuals WHERE name = 'Sample Her'")[0], f = sql.all("SELECT * FROM files WHERE source = 'chat'")[0];
  assert.deepEqual([f.ref_type, f.ref_id], ["individual", ind.id]);
  assert.equal(call(owner, "GET", `person-sheet/${ind.id}`).files.length, 1);
  assert.match(r.seen[0].system, /ALWAYS use it first for every attached document/);
});
