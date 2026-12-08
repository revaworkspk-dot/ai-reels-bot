import { test } from "node:test";
import assert from "node:assert/strict";
import { world, days } from "./helper.mjs";
import { runAssistant } from "../src/jobs.js";
import { handle, REGISTRY } from "../src/core.js";

const PW = "Tr1cky-Horse-Battery-77!";
const vaulter = (w, name, extra = {}) => w.person(name, { areas: ["sales", "vault"], ...extra });
const add = (w, body = {}, user = w.owner) => w.call(user, "POST", "vault-items", { entity: "shortlist", title: "Sample portal", kind: "portal", url: "https://portal.example.com", username: "sample-user", secret: PW, ...body }).item;
const everything = (sql) => JSON.stringify(["events", "proposals", "tasks", "ai_jobs", "outbox", "settings", "files"].map((t) => sql.all(`SELECT * FROM ${t}`)));

test("a secret is sealed at rest and never comes back from a list, a sheet, the history, a search or the export", () => {
  const w = world(), { owner, call, sql } = w;
  const it = add(w);
  assert.equal(it.has_password, true); assert.ok(!("secret" in it)); assert.ok(!JSON.stringify(it).includes(PW));
  const rowText = JSON.stringify(sql.all("SELECT * FROM vault_items"));
  assert.ok(!rowText.includes(PW)); assert.match(sql.all("SELECT secret FROM vault_items")[0].secret, /^v2\.[0-9a-f]{8}\./);
  for (const out of [call(owner, "GET", "vault-items"), call(owner, "GET", `vault-items/${it.id}`), call(owner, "GET", "vault-items", null, { q: "Sample" }), call(owner, "GET", "search", null, { q: "Sample portal" }),
    call(owner, "GET", "events"), call(owner, "GET", "dashboard"), call(owner, "GET", "vault-access")]) { const text = JSON.stringify(out); assert.ok(!text.includes(PW)); assert.ok(!text.includes("v1.")); }
  assert.equal(call(owner, "GET", "search", null, { q: "Sample portal" }).results[0].title, "Sample portal");
  assert.equal(call(owner, "GET", "search", null, { q: PW.slice(0, 8) }).results.length, 0); // the secret is not searchable
  assert.ok(!everything(sql).includes(PW)); assert.ok(!everything(sql).includes("v1.")); // not even the sealed text reaches the history
  const exported = call(owner, "GET", "export");
  assert.ok(!JSON.stringify(exported).includes(PW)); assert.match(exported.vault_items[0].secret, /^v2\.[0-9a-f]{8}\./); // the backup holds sealed text only
});

test("reveal gives the secret back, writes a history line, and the sheet shows who looked", () => {
  const w = world(), { owner, call, sql } = w, it = add(w);
  assert.deepEqual(call(owner, "POST", `vault-items/${it.id}/reveal`, {}), { secret: PW, clear_after: 30 });
  call(owner, "POST", `vault-items/${it.id}/reveal`, { how: "copy" });
  const ev = sql.all("SELECT * FROM events WHERE action = 'reveal' ORDER BY id");
  assert.equal(ev.length, 2); assert.equal(ev[0].record_id, it.id); assert.equal(ev[0].actor_id, owner.id); assert.equal(ev[0].area, "vault"); assert.equal(ev[0].entity, "shortlist");
  assert.equal(JSON.parse(ev[1].after).how, "copied"); assert.ok(!JSON.stringify(ev).includes(PW));
  const sheet = call(owner, "GET", `vault-items/${it.id}`);
  assert.deepEqual(sheet.history.map((h) => h.action), ["reveal", "reveal", "create"]);
  const seen = call(owner, "GET", "vault-access").reveals;
  assert.equal(seen.length, 2); assert.equal(seen[0].item, "Sample portal"); assert.equal(seen[0].how, "copied");
  const none = add(w, { title: "No secret yet", secret: "" }); assert.equal(none.has_password, false);
  w.refuses(404, () => call(owner, "POST", `vault-items/${none.id}/reveal`, {}));
});

test("the fences: no vault area, not shared with you, the other entity, agents and the assistant", async () => {
  const w = world(), { owner, call, refuses, sql } = w;
  const sam = w.person("Sam"), vera = vaulter(w, "Vera"), will = vaulter(w, "Will"), ann = vaulter(w, "Ann", { entities: ["atc"] });
  const priv = add(w, { title: "Private item" }), named = add(w, { title: "Named item", shared_with: [vera.id] }), open = add(w, { title: "Open item", shared_with: "all" });
  const before = sql.all("SELECT COUNT(*) AS n FROM events WHERE action = 'reveal'")[0].n;
  // no vault area: nothing at all
  for (const path of ["vault-items", `vault-items/${open.id}`, "vault-documents", "vault-access"]) refuses(403, () => call(sam, "GET", path));
  refuses(403, () => call(sam, "POST", `vault-items/${open.id}/reveal`, {}));
  assert.equal(call(sam, "GET", "search", null, { q: "item" }).results.length, 0);
  assert.ok(!JSON.stringify(call(sam, "GET", "events")).includes("vault-items"));
  // vault area, but only what is shared
  assert.deepEqual(call(vera, "GET", "vault-items").items.map((i) => i.title), ["Named item", "Open item"]);
  assert.deepEqual(call(will, "GET", "vault-items").items.map((i) => i.title), ["Open item"]);
  assert.equal(call(vera, "POST", `vault-items/${named.id}/reveal`, {}).secret, PW);
  for (const id of [named.id, priv.id]) { refuses(404, () => call(will, "GET", `vault-items/${id}`)); refuses(404, () => call(will, "POST", `vault-items/${id}/reveal`, {})); refuses(404, () => call(will, "PATCH", `vault-items/${id}`, { title: "Mine now" })); }
  assert.deepEqual(call(will, "GET", "search", null, { q: "item" }).results.map((r) => r.title), ["Open item"]);
  assert.equal(call(will, "GET", "dashboard").sections.find((s) => s.id === "vault").tiles[0].value, 1);
  // sharing and handing over belong to an owner or the person looking after the item
  refuses(403, () => call(vera, "PATCH", `vault-items/${named.id}`, { shared_with: "all" }));
  refuses(403, () => call(vera, "PATCH", `vault-items/${named.id}`, { owner_id: vera.id }));
  refuses(403, () => call(vera, "DELETE", `vault-items/${named.id}`));
  refuses(403, () => call(vera, "GET", "vault-access"));
  assert.equal(call(vera, "GET", `vault-items/${named.id}`).history, null);
  assert.equal(call(vera, "PATCH", `vault-items/${named.id}`, { notes: "Sample note" }).item.notes, "Sample note");
  // entity fence
  assert.equal(call(ann, "GET", "vault-items").items.length, 0);
  refuses(404, () => call(ann, "POST", `vault-items/${open.id}/reveal`, {}));
  refuses(403, () => call(ann, "POST", "vault-items", { entity: "shortlist", title: "Wrong side", secret: PW }));
  const atc = add(w, { entity: "atc", title: "ATC item", shared_with: "all" });
  assert.deepEqual(call(ann, "GET", "vault-items").items.map((i) => i.title), ["ATC item"]);
  assert.deepEqual(call(owner, "GET", "vault-items", null, { entity: "atc" }).items.map((i) => i.id), [atc.id]);
  refuses(404, () => call(w.person("Sol", { areas: ["vault"], entities: ["shortlist"] }), "GET", `vault-items/${atc.id}`));
  // an outside agent with the vault area can see that an item exists, never its secret; read-only people may look but not change
  call(owner, "POST", "users", { name: "Bot", role: "agent", areas: ["vault"] });
  const bot = sql.all("SELECT * FROM users WHERE name = 'Bot'")[0];
  assert.ok(!JSON.stringify(call(bot, "GET", "vault-items")).includes(PW));
  refuses(403, () => call(bot, "POST", `vault-items/${open.id}/reveal`, {}));
  const ro = vaulter(w, "Rita", { role: "readonly" });
  refuses(403, () => call(ro, "POST", "vault-items", { title: "x" }));
  assert.equal(call(ro, "POST", `vault-items/${open.id}/reveal`, {}).secret, PW);
  assert.equal(sql.all("SELECT COUNT(*) AS n FROM events WHERE action = 'reveal'")[0].n - before, 2); // refused attempts reveal nothing and log no reveal
  // the assistant acts as the owner: it may list entries (owners' decision 8 Dec, to add and change them from the chat), but it can
  // never reveal a secret or read the access report, and no secret appears in what it is shown
  let turn = 0; const asked = [];
  const out = await runAssistant({ tx: (fn) => fn(sql), userOf: () => owner, text: "show me the password", opts: w.opts, ai: { turn: async ({ messages }) => {
    if (turn++ === 0) return { stop_reason: "tool_use", content: [`/api/vault-items/${open.id}/reveal`, "/api/vault-items", "/api/vault-access"].map((path, i) => ({ type: "tool_use", id: `t${i}`, name: "desk_api", input: { method: path.endsWith("reveal") ? "POST" : "GET", path, body: "" } })) };
    asked.push(...messages.at(-1).content); return { stop_reason: "end_turn", content: [{ type: "text", text: "No." }] }; } } });
  assert.equal(asked.length, 3); assert.ok([asked[0], asked[2]].every((r) => r.is_error && /Refused \(403\)/.test(r.content))); assert.ok(!asked[1].is_error);
  assert.ok(!JSON.stringify(asked).includes(PW)); assert.deepEqual(out.actions, []);
});

test("saving: checks, the missing vault key, and what the history keeps", () => {
  const w = world(), { owner, call, refuses, sql } = w;
  refuses(400, () => call(owner, "POST", "vault-items", { secret: PW }));
  refuses(400, () => add(w, { kind: "card" }));
  refuses(400, () => add(w, { url: "javascript:alert(1)" }));
  refuses(400, () => add(w, { url: "http://portal.example.com" }));
  refuses(400, () => add(w, { shared_with: [9999] }));
  refuses(400, () => add(w, { rotate_days: -1 }));
  refuses(400, () => add(w, { secret: { a: 1 } }));
  assert.equal(sql.all("SELECT COUNT(*) AS n FROM vault_items")[0].n, 0);
  // no key: a clear refusal, and nothing in plain text
  const dark = world({ vaultKey: "" });
  assert.throws(() => add(dark), (e) => e.status === 503 && /vault key is not set up/i.test(e.message) && /Nothing was stored/.test(e.message));
  assert.equal(dark.sql.all("SELECT COUNT(*) AS n FROM vault_items")[0].n, 0);
  assert.throws(() => add(world({ vaultKey: "too-short" })), (e) => e.status === 503);
  const plain = add(dark, { secret: "" }); assert.equal(plain.has_password, false); // an item without a secret can still be kept
  refuses(503, () => dark.call(dark.owner, "PATCH", `vault-items/${plain.id}`, { secret: PW }));
  assert.equal(dark.call(dark.owner, "GET", "vault-items").key_ready, false); assert.equal(call(owner, "GET", "vault-items").key_ready, true);
  assert.ok(!JSON.stringify(dark.sql.all("SELECT * FROM vault_items")).includes(PW));
  // a key that was changed later cannot open old secrets, and says so
  const it = add(w), other = "z".repeat(40);
  assert.throws(() => handleWith(w, other, `vault-items/${it.id}/reveal`), (e) => e.status === 500 && /cannot be read/.test(e.message));
  // changes: the history names the fields, never their values
  const next = "An0ther-Long-Sample-Secret-55?";
  call(owner, "PATCH", `vault-items/${it.id}`, { username: "sample-user-2", secret: next, notes: "Sample note" });
  assert.equal(call(owner, "POST", `vault-items/${it.id}/reveal`, {}).secret, next);
  const ev = sql.all("SELECT * FROM events WHERE resource = 'vault-items' AND record_id = ? ORDER BY id", it.id);
  assert.deepEqual(ev.map((e) => e.action), ["create", "rotate", "reveal"]);
  assert.deepEqual(JSON.parse(ev[1].after).changed.sort(), ["notes", "secret (new value)", "username"]);
  assert.ok(ev.every((e) => e.before === null && e.area === "vault")); assert.ok(!JSON.stringify(ev).includes("sample-user-2")); assert.ok(!everything(sql).includes(next));
  assert.equal(call(owner, "PATCH", `vault-items/${it.id}`, { secret: "" }).item.has_password, true); // an empty box keeps the stored secret
  assert.equal(call(owner, "PATCH", `vault-items/${it.id}`, { clear_secret: true }).item.has_password, false);
  assert.equal(call(owner, "PATCH", `vault-items/${it.id}`, { entity: "atc" }).item.entity, "shortlist"); // an item stays with its entity
  call(owner, "DELETE", `vault-items/${it.id}`); refuses(404, () => call(owner, "GET", `vault-items/${it.id}`));
});
function handleWith(w, vaultKey, path) { return handle(w.sql, w.owner, { method: "POST", path: "/api/" + path, body: {} }, { ...w.opts, vaultKey }); }

test("rotation dates, the weak flag and the vault-keeper agent", () => {
  const w = world(), { owner, call, sql, agents } = w, vera = vaulter(w, "Vera");
  const old = add(w, { title: "Old one", rotate_days: 90, owner_id: vera.id }), fresh = add(w, { title: "Fresh one", rotate_days: 90 });
  const never = add(w, { title: "Never", rotate_days: 0 }), weak = add(w, { title: "Weak one", secret: "abc123" }), note = add(w, { title: "A note", kind: "note", secret: "short" });
  assert.equal(fresh.due_on, days(90)); assert.equal(fresh.due, false); assert.equal(never.due_on, null); assert.equal(note.rotate_days, 0); // a secure note has no change date unless one is set
  assert.equal(weak.weak, true); assert.equal(fresh.weak, false); assert.equal(note.weak, false);
  sql.run("UPDATE vault_items SET changed_at = ? WHERE id IN (?, ?)", days(-100), old.id, never.id);
  assert.deepEqual(call(owner, "GET", "vault-items", null, { due: "1" }).items.map((i) => i.id), [old.id]);
  assert.equal(call(owner, "GET", "dashboard").sections.find((s) => s.id === "vault").tiles[1].value, 1);
  const lost = add(w, { entity: "atc", title: "Nobody's", owner_id: "" });
  assert.equal(lost.owner_id, null);

  const [r] = agents("vault-keeper");
  assert.equal(r.error, null); assert.equal(r.done, 3); // one change task, one weak-password task (shortlist), one nobody-looks-after task (atc)
  const tasks = call(owner, "GET", "tasks").tasks;
  const rot = tasks.find((t) => t.ref_type === "vault-item");
  assert.equal(rot.ref_id, old.id); assert.equal(rot.owner_id, vera.id); assert.equal(rot.entity, "shortlist"); assert.match(rot.title, new RegExp(`vault item #${old.id}`));
  assert.ok(tasks.some((t) => t.entity === "atc" && /nobody|someone to look after/.test(t.title))); assert.ok(tasks.some((t) => /weak/.test(t.title) && t.title.includes(`#${weak.id}`)));
  const text = JSON.stringify([tasks, sql.all("SELECT * FROM proposals")]);
  for (const s of [PW, "abc123", "Old one", "Weak one", "Nobody's", "v1."]) assert.ok(!text.includes(s)); // tasks are open to everyone: numbers only
  assert.equal(agents("vault-keeper")[0].done, 0); assert.equal(call(owner, "GET", "tasks").tasks.length, 3); // nothing raised twice
  // changing the password clears the reminder; a new one comes only after the next period
  call(owner, "PATCH", `vault-items/${old.id}`, { secret: "Brand-New-Sample-Secret-91!" });
  assert.equal(call(owner, "GET", `vault-items/${old.id}`).item.due, false);
  call(owner, "PATCH", `tasks/${rot.id}`, { status: "done" });
  assert.equal(agents("vault-keeper")[0].done, 0);
  // the agent's own kit has no vault key and never opens anything
  assert.equal(sql.all("SELECT COUNT(*) AS n FROM events WHERE action = 'reveal'")[0].n, 0);
  assert.equal(call(owner, "GET", "vault-access").unowned[0].title, "Nobody's");
});

test("document library: what a person may see, filters, expiries, and asking for a document", () => {
  const w = world(), { owner, call, refuses } = w, vera = vaulter(w, "Vera");
  const co = call(owner, "POST", "companies", { entity: "shortlist", name: "Sample Co" }).record;
  call(owner, "POST", "files", { entity: "shortlist", name: "Sample trade licence", kind: "trade_licence", location: "shelf", expires: days(20), ref_type: "company", ref_id: co.id });
  call(owner, "POST", "files", { entity: "shortlist", name: "Sample passport copy", kind: "passport", location: "shelf", expires: days(-5) });
  call(owner, "POST", "files", { entity: "shortlist", name: "Sample payslip", kind: "payslip", area: "hr", location: "shelf" });
  call(owner, "POST", "files", { entity: "atc", name: "Sample trade profile", kind: "profile", location: "shelf", expires: days(400) });
  const all = call(owner, "GET", "vault-documents");
  assert.equal(all.files.length, 4); assert.deepEqual(all.counts, { all: 4, expiring: 1, expired: 1 }); assert.deepEqual(all.areas, ["core", "hr"]);
  assert.equal(all.files.find((f) => f.kind === "trade_licence").ref_name, "Sample Co");
  assert.deepEqual(call(vera, "GET", "vault-documents").files.map((f) => f.name).sort(), ["Sample passport copy", "Sample trade licence", "Sample trade profile"]); // no HR area: no payslip
  assert.equal(call(vera, "GET", "vault-documents", null, { area: "hr" }).files.length, 3); // asking for an area you lack filters nothing in
  assert.ok(!call(vera, "GET", "vault-documents").kinds.includes("payslip"));
  assert.deepEqual(call(owner, "GET", "vault-documents", null, { entity: "atc" }).files.map((f) => f.name), ["Sample trade profile"]);
  assert.deepEqual(call(owner, "GET", "vault-documents", null, { expiring: "1" }).files.map((f) => f.kind), ["passport", "trade_licence"]);
  assert.deepEqual(call(owner, "GET", "vault-documents", null, { q: "licence" }).files.map((f) => f.kind), ["trade_licence"]);
  assert.equal(call(owner, "GET", "vault-documents", null, { kind: "payslip", area: "hr" }).files.length, 1);
  assert.equal(call(owner, "GET", "vault-documents", null, { ref_type: "company", ref_id: co.id }).files.length, 1);
  assert.equal(call(w.person("Otto", { areas: ["vault"], entities: ["atc"] }), "GET", "vault-documents").files.length, 1);
  const { task } = call(vera, "POST", "vault-documents", { entity: "shortlist", what: "Renewed trade licence", from: "Sample Co", due: days(10) });
  assert.equal(task.title, "Get document: Renewed trade licence · Sample Co"); assert.equal(task.due, days(10)); assert.equal(task.owner_id, vera.id); assert.equal(task.ref_type, "document-request");
  refuses(400, () => call(vera, "POST", "vault-documents", { what: "" }));
  refuses(403, () => call(vaulter(w, "Rita", { role: "readonly" }), "POST", "vault-documents", { what: "x" }));
});

test("access screen for owners, and the sample records", () => {
  const w = world(), { owner, call, sql } = w, vera = vaulter(w, "Vera"); w.person("Sam");
  call(owner, "POST", "seed");
  const list = call(owner, "GET", "vault-items").items;
  assert.equal(list.length, 6); assert.ok(list.every((i) => /^Sample/.test(i.title) && i.has_password)); assert.ok(list.some((i) => i.due));
  assert.ok(!JSON.stringify(sql.all("SELECT * FROM vault_items")).includes("sample-only-not-real"));
  assert.match(call(owner, "POST", `vault-items/${list.find((i) => i.kind === "portal").id}/reveal`, {}).secret, /^sample-only-not-real/);
  const a = call(owner, "GET", "vault-access");
  assert.deepEqual(a.people.map((p) => p.name).sort(), ["Vera", "owner"]); assert.equal(a.people.find((p) => p.id === vera.id).sees, 4); assert.equal(a.people.find((p) => p.id === owner.id).sees, 6);
  assert.equal(a.key_ready, true); assert.equal(a.reveals.length, 1); assert.equal(a.shared_all, 4);
  const dark = world({ vaultKey: "" }); dark.call(dark.owner, "POST", "seed"); // no key in test mode: the samples go in without secrets
  const d = dark.call(dark.owner, "GET", "vault-items").items;
  assert.equal(d.length, 6); assert.ok(d.every((i) => !i.has_password));
  call(owner, "POST", "reset"); assert.equal(sql.all("SELECT COUNT(*) AS n FROM vault_items")[0].n, 0);
});

test("a sealed secret is bound to its own row, old v1 text still opens, and a key can be rotated with re-sealing", async () => {
  const { createCipheriv, createHash, randomBytes } = await import("node:crypto");
  const w = world(), { owner, sql, refuses } = w;
  const withKeys = (keys) => (user, method, path, body) => handle(sql, user, { method, path: "/api/" + path, body }, { ...w.opts, ...keys }).data;
  const a = add(w), b = add(w, { title: "Sample other", secret: "Other-Secret-123!" });
  // copying one row's sealed text onto another row does not open there
  sql.run("UPDATE vault_items SET secret = (SELECT secret FROM vault_items WHERE id = ?) WHERE id = ?", a.id, b.id);
  refuses(500, () => w.call(owner, "POST", `vault-items/${b.id}/reveal`, {}));
  assert.equal(w.call(owner, "POST", `vault-items/${a.id}/reveal`, {}).secret, PW);
  // text sealed the old way (v1, no binding) still opens
  const iv = randomBytes(12), c = createCipheriv("aes-256-gcm", createHash("sha256").update(w.opts.vaultKey).digest(), iv), ct = Buffer.concat([c.update("Old-Way-1!"), c.final()]);
  sql.run("UPDATE vault_items SET secret = ? WHERE id = ?", `v1.${iv.toString("base64url")}.${ct.toString("base64url")}.${c.getAuthTag().toString("base64url")}`, b.id);
  assert.equal(w.call(owner, "POST", `vault-items/${b.id}/reveal`, {}).secret, "Old-Way-1!");
  // rotation: a new key alone cannot open; with the old key kept in VAULT_KEY_OLD it can, and rekey moves everything to the new key
  const NEW = "n".repeat(40), fresh = withKeys({ vaultKey: NEW, vaultKeyOld: "" }), both = withKeys({ vaultKey: NEW, vaultKeyOld: `short,${w.opts.vaultKey}` });
  refuses(500, () => fresh(owner, "POST", `vault-items/${a.id}/reveal`, {}));
  assert.equal(both(owner, "POST", `vault-items/${a.id}/reveal`, {}).secret, PW);
  const sam = vaulter(w, "Sam");
  refuses(403, () => both(sam, "POST", "vault-items/rekey", {}));
  assert.deepEqual(both(owner, "POST", "vault-items/rekey", {}), { resealed: 2, unreadable: [] });
  assert.deepEqual(both(owner, "POST", "vault-items/rekey", {}), { resealed: 0, unreadable: [] }); // nothing left to do
  assert.equal(fresh(owner, "POST", `vault-items/${a.id}/reveal`, {}).secret, PW);
  assert.equal(fresh(owner, "POST", `vault-items/${b.id}/reveal`, {}).secret, "Old-Way-1!");
  refuses(500, () => w.call(owner, "POST", `vault-items/${a.id}/reveal`, {})); // the old key alone no longer opens it
  assert.ok(!JSON.stringify(sql.all("SELECT * FROM events")).includes(PW));
});

test("sign-in steps: the structure of a login, sealed parts, who may see them, the checklist, and re-sealing", () => {
  const w = world(), { owner, call, sql, refuses } = w;
  const it = add(w, { kind: "login", login_type: "bank", title: "Sample bank" });
  assert.equal(it.rotate_days, 0); // current guidance: no change on a timer
  assert.deepEqual(it.missing.map((m) => m.kind), ["account_id", "memorable", "security_question", "otp_sms", "push", "pin", "recovery_codes"]);
  refuses(400, () => add(w, { login_type: "spaceship" }));
  const step = (b, u = owner) => call(u, "POST", "vault-factors", { item_id: it.id, ...b });
  const q = step({ kind: "security_question", detail: "First school?", secret: "Sample-Random-Answer" });
  const code = step({ kind: "otp_email", detail: "office@example.com", holder_id: owner.id });
  refuses(400, () => step({ kind: "otp_email", detail: "x@example.com", secret: "nope" })); // a code by email has nothing secret to keep
  refuses(400, () => step({ kind: "telepathy" }));
  assert.equal(q.factor.has_secret, true); assert.ok(!JSON.stringify(q).includes("Sample-Random-Answer"));
  const sheet = call(owner, "GET", `vault-items/${it.id}`).item;
  assert.equal(sheet.factors.length, 2); assert.match(sheet.sign_in, /^Password, then Security question, then One-time code by email \(office@example.com\), /);
  assert.ok(!sheet.missing.some((m) => m.kind === "security_question"));
  assert.ok(!JSON.stringify([call(owner, "GET", "vault-items"), sql.all("SELECT * FROM vault_factors"), sql.all("SELECT * FROM events")]).includes("Sample-Random-Answer"));
  assert.equal(call(owner, "POST", `vault-factors/${q.factor.id}/reveal`, { how: "copy" }).secret, "Sample-Random-Answer");
  assert.equal(JSON.parse(sql.all("SELECT after FROM events WHERE action = 'reveal' ORDER BY id DESC")[0].after).step, "Security question");
  refuses(404, () => call(owner, "POST", `vault-factors/${code.factor.id}/reveal`, {}));
  // someone the item is not shared with sees nothing of it, and agents never see a step's secret
  const sam = vaulter(w, "Sam");
  refuses(404, () => call(sam, "GET", "vault-factors", null, { item_id: it.id })); refuses(404, () => call(sam, "POST", `vault-factors/${q.factor.id}/reveal`, {}));
  refuses(404, () => step({ kind: "pin", secret: "1234" }, sam));
  call(owner, "PATCH", `vault-items/${it.id}`, { shared_with: "all" });
  assert.equal(call(sam, "GET", "vault-factors", null, { item_id: it.id }).factors.length, 2);
  call(owner, "POST", "users", { name: "Bot", role: "agent", areas: ["vault"] });
  refuses(403, () => call(sql.all("SELECT * FROM users WHERE name = 'Bot'")[0], "POST", `vault-factors/${q.factor.id}/reveal`, {}));
  // changing and removing a step
  call(owner, "PATCH", `vault-factors/${q.factor.id}`, { secret: "Sample-New-Answer" });
  assert.equal(call(owner, "POST", `vault-factors/${q.factor.id}/reveal`, {}).secret, "Sample-New-Answer");
  assert.equal(call(owner, "DELETE", `vault-factors/${code.factor.id}`).item.factors.length, 1);
  // the keeper notices a step that depends on someone who has left
  const sara = vaulter(w, "Sara"); step({ kind: "otp_sms", detail: "+971500000000", holder_id: sara.id });
  call(owner, "PATCH", `users/${sara.id}`, { active: false });
  w.agents("vault-keeper");
  assert.ok(sql.all("SELECT title FROM tasks").some((t) => /otp|code by sms/i.test(t.title) && t.title.includes(`#${it.id}`)));
  // re-sealing after a key change covers the steps; removing the item removes its steps
  const NEW = "n".repeat(40), both = (u, m, p, b) => handle(sql, u, { method: m, path: "/api/" + p, body: b }, { ...w.opts, vaultKey: NEW, vaultKeyOld: w.opts.vaultKey }).data;
  assert.equal(both(owner, "POST", "vault-items/rekey", {}).resealed, 2);
  assert.equal(handle(sql, owner, { method: "POST", path: `/api/vault-factors/${q.factor.id}/reveal`, body: {} }, { ...w.opts, vaultKey: NEW, vaultKeyOld: "" }).data.secret, "Sample-New-Answer");
  call(owner, "DELETE", `vault-items/${it.id}`); assert.equal(sql.all("SELECT COUNT(*) AS n FROM vault_factors")[0].n, 0);
});

test("logins are kept per client: picked from the register, found by name, filtered, and old ones linked on start", () => {
  const w = world(), { owner, call, sql, refuses } = w;
  const c = call(owner, "POST", "clients", { entity: "shortlist", name: "Sample Vault Client FZE", type: "company" }).record;
  const one = add(w, { title: "Sample client portal", client_id: c.id });
  assert.equal(one.client_name, "Sample Vault Client FZE"); // the name follows the client
  const byName = add(w, { title: "Sample client bank", client_name: "sample vault client fze" }); assert.equal(byName.client_id, c.id);
  const own = add(w, { title: "Sample own login" });
  refuses(400, () => add(w, { title: "x", client_id: 99999 }));
  assert.deepEqual(call(owner, "GET", "vault-items", null, { client_id: String(c.id) }).items.map((i) => i.title).sort(), ["Sample client bank", "Sample client portal"]);
  assert.deepEqual(call(owner, "GET", "vault-items", null, { client_id: "none" }).items.map((i) => i.id), [own.id]);
  assert.ok(call(owner, "GET", "vault-items").clients.some((x) => x.id === c.id));
  // an older login that only carried the name is linked when the Desk starts
  sql.run("UPDATE vault_items SET client_id = NULL WHERE id = ?", byName.id);
  REGISTRY.MODULES.find((m) => m.id === "vault").backfill(sql);
  assert.equal(sql.all("SELECT client_id FROM vault_items WHERE id = ?", byName.id)[0].client_id, c.id);
});

test("provider: worked out from the address, kept when set by hand, searchable, and filled in for older logins", async () => {
  const w = world(), { owner, call, sql } = w;
  const { providerOf } = await import("../src/modules/vault.js");
  assert.equal(providerOf("https://eservices.tax.gov.ae/en-us/"), "FTA (EmaraTax)"); assert.equal(providerOf("https://online.emiratesnbd.com/"), "Emirates NBD");
  assert.equal(providerOf("https://portal.sample-zone.gov.ae/x"), "Sample-zone"); assert.equal(providerOf("not a url"), null);
  const fta = add(w, { title: "Sample FTA login", url: "https://eservices.tax.gov.ae/login" }); assert.equal(fta.provider, "FTA (EmaraTax)");
  const mine = add(w, { title: "Sample hand-named", url: "https://portal.example.com", provider: "Sample Authority" }); assert.equal(mine.provider, "Sample Authority");
  assert.equal(call(owner, "PATCH", `vault-items/${mine.id}`, { notes: "x" }).item.provider, "Sample Authority"); // not overwritten
  assert.deepEqual(call(owner, "GET", "vault-items", null, { q: "EmaraTax" }).items.map((i) => i.id), [fta.id]);
  sql.run("UPDATE vault_items SET provider = NULL WHERE id = ?", fta.id);
  REGISTRY.MODULES.find((m) => m.id === "vault").backfill(sql);
  assert.equal(sql.all("SELECT provider FROM vault_items WHERE id = ?", fta.id)[0].provider, "FTA (EmaraTax)");
  assert.ok(call(owner, "GET", "vault-items").providers.includes("Sample Authority"));
});

test("a login at a well-known authority gets its official site; the chat's step cards name and link what was made", async () => {
  const w = world(), { owner, call, sql } = w;
  const m = add(w, { title: "MOHRE - Sample Client", url: "" }); assert.equal(m.url, "https://www.mohre.gov.ae"); assert.equal(m.provider, "MOHRE");
  const own = add(w, { title: "Sample odd portal", url: "", provider: "Sample Authority" }); assert.equal(own.url, null); // unknown: nothing guessed
  sql.run("UPDATE vault_items SET url = NULL, provider = NULL WHERE id = ?", m.id);
  REGISTRY.MODULES.find((x) => x.id === "vault").backfill(sql);
  assert.equal(sql.all("SELECT url FROM vault_items WHERE id = ?", m.id)[0].url, "https://www.mohre.gov.ae");
  const { runAssistant } = await import("../src/jobs.js"); let turn = 0;
  const out = await runAssistant({ tx: (fn) => fn(sql), userOf: () => owner, text: "add the FTA login", opts: w.opts, ai: { turn: async () => turn++ ? { stop_reason: "end_turn", content: [{ type: "text", text: "Done." }] }
    : { stop_reason: "tool_use", content: [{ type: "tool_use", id: "t1", name: "desk_api", input: { method: "POST", path: "/api/vault-items", body: JSON.stringify({ entity: "shortlist", kind: "login", title: "FTA - Sample Client", username: "sample" }) } }] } } });
  assert.equal(out.steps[0].title, "Added vault login: FTA - Sample Client");
  assert.ok(out.steps[0].links.some((l) => /^#\/vault\/Passwords\?id=\d+$/.test(l.go) && l.label === "FTA - Sample Client"));
  assert.equal(sql.all("SELECT url FROM vault_items WHERE title = 'FTA - Sample Client'")[0].url, "https://eservices.tax.gov.ae");
});
