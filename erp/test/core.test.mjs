// Run: node --test erp/test   (uses Node's built-in SQLite; no data, no network)
import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { migrate, handle, userForEmail, userForTokenHash, testUser, hashToken, HttpError } from "../src/core.js";
const days = (n) => new Date(Date.now() + 4 * 36e5 + n * 864e5).toISOString().slice(0, 10); // Dubai dates, like the Desk

function world() {
  const db = new DatabaseSync(":memory:");
  const sql = { all: (q, ...p) => db.prepare(q).all(...p), run: (q, ...p) => { db.prepare(q).run(...p); } };
  migrate(sql); migrate(sql); // safe to run twice
  const owner = userForEmail(sql, "Owner@Example.com", ["owner@example.com"]);
  const call = (user, method, path, body, query) => handle(sql, user, { method, path: "/api/" + path, body, query }).data;
  const refuses = (status, fn) => assert.throws(fn, (e) => e instanceof HttpError && e.status === status);
  return { sql, owner, call, refuses };
}

test("only named people get in; owners from the deploy list are created on first sign-in", () => {
  const { sql, owner, call } = world();
  assert.equal(owner.role, "owner");
  assert.equal(userForEmail(sql, "stranger@example.com", ["owner@example.com"]), null);
  const { user } = call(owner, "POST", "users", { name: "Staff", email: "staff@example.com", role: "staff", entities: ["atc"] });
  assert.equal(userForEmail(sql, "staff@example.com").id, user.id);
  call(owner, "PATCH", `users/${user.id}`, { active: false });
  assert.equal(userForEmail(sql, "staff@example.com"), null);
});

test("the last active owner cannot be removed or demoted", () => {
  const { owner, call, refuses } = world();
  refuses(400, () => call(owner, "PATCH", `users/${owner.id}`, { active: false }));
  refuses(400, () => call(owner, "PATCH", `users/${owner.id}`, { role: "staff" }));
});

test("records are fenced by entity and by role", () => {
  const { sql, owner, call, refuses } = world();
  call(owner, "POST", "users", { name: "A", email: "a@example.com", role: "staff", entities: ["atc"] });
  call(owner, "POST", "users", { name: "R", email: "r@example.com", role: "readonly" });
  const a = userForEmail(sql, "a@example.com"), r = userForEmail(sql, "r@example.com");
  const { record } = call(owner, "POST", "contacts", { entity: "shortlist", name: "Test Person" });
  refuses(404, () => call(a, "GET", `contacts/${record.id}`));
  refuses(403, () => call(a, "POST", "contacts", { entity: "shortlist", name: "X" }));
  assert.equal(call(a, "POST", "contacts", { name: "Y" }).record.entity, "atc");
  assert.equal(call(a, "GET", "contacts").contacts.length, 1);
  refuses(403, () => call(r, "POST", "tasks", { title: "nope" }));
  refuses(403, () => call(a, "DELETE", `contacts/${call(a, "GET", "contacts").contacts[0].id}`));
  refuses(403, () => call(a, "POST", "users", { name: "Z", email: "z@example.com" }));
  refuses(403, () => call(a, "GET", "export"));
});

test("every change lands in the history, with before and after", () => {
  const { owner, call } = world();
  const { record } = call(owner, "POST", "tasks", { title: "Renew licence", due: "2027-01-10" });
  call(owner, "PATCH", `tasks/${record.id}`, { status: "done" });
  call(owner, "DELETE", `tasks/${record.id}`);
  const ev = call(owner, "GET", "events", null, { resource: "tasks", record_id: record.id }).events;
  assert.deepEqual(ev.map((e) => e.action), ["delete", "update", "create"]);
  assert.equal(ev[1].before.status, "open"); assert.equal(ev[1].after.status, "done");
  assert.equal(ev[0].after, null); assert.equal(ev[0].before.title, "Renew licence");
});

test("validation: required fields, dates, statuses, unknown columns ignored", () => {
  const { owner, call, refuses } = world();
  refuses(400, () => call(owner, "POST", "contacts", {}));
  refuses(400, () => call(owner, "POST", "dated-items", { kind: "licence", title: "L", expires: "next year" }));
  refuses(400, () => call(owner, "POST", "tasks", { title: "T", status: "weird" }));
  const { record } = call(owner, "POST", "contacts", { name: "N", id: 999, created_at: "x", "name; DROP TABLE users": 1 });
  assert.notEqual(record.id, 999); assert.notEqual(record.created_at, "x");
  refuses(400, () => call(owner, "PATCH", `contacts/${record.id}`, { name: "" }));
  refuses(404, () => call(owner, "GET", "nothing"));
});

test("agents can only propose; a person approves; the approver cannot be the proposer", async () => {
  const { sql, owner, call, refuses } = world();
  const hash = await hashToken("test-token");
  call(owner, "POST", "users", { name: "Renewals agent", role: "agent", token_hash: hash });
  const agent = userForTokenHash(sql, hash);
  assert.equal(agent.role, "agent"); assert.equal(userForTokenHash(sql, await hashToken("wrong")), null);
  refuses(403, () => call(agent, "POST", "tasks", { title: "direct write" }));
  const { proposal } = call(agent, "POST", "proposals", { entity: "shortlist", kind: "task.create", title: "Chase renewal", payload: { title: "Chase renewal", due: "2027-02-01" } });
  assert.equal(call(owner, "GET", "tasks").tasks.length, 0);
  refuses(403, () => call(agent, "POST", `proposals/${proposal.id}/approve`));
  const done = call(owner, "POST", `proposals/${proposal.id}/approve`, { note: "ok" }).proposal;
  assert.equal(done.status, "executed");
  assert.equal(call(owner, "GET", "tasks").tasks[0].id, done.result.id);
  refuses(409, () => call(owner, "POST", `proposals/${proposal.id}/reject`));
  // a message draft is approved for a person to send; nothing is sent by the system
  const msg = call(agent, "POST", "proposals", { kind: "message.draft", title: "Reply to enquiry", body: "Hello" }).proposal;
  assert.equal(call(owner, "POST", `proposals/${msg.id}/approve`).proposal.status, "approved");
  const mine = call(owner, "POST", "proposals", { kind: "task.create", title: "Own", payload: { title: "Own" } }).proposal;
  refuses(403, () => call(owner, "POST", `proposals/${mine.id}/approve`));
  // the users list never shows the token
  assert.ok(!JSON.stringify(call(owner, "GET", "users")).includes(hash));
});

test("due list and owner-only export", () => {
  const { owner, call } = world();
  const soon = days(30), far = days(300);
  call(owner, "POST", "dated-items", { kind: "licence", title: "Soon", expires: soon });
  call(owner, "POST", "dated-items", { kind: "visa", title: "Far", expires: far });
  call(owner, "POST", "tasks", { title: "Overdue", due: "2020-01-01" });
  const due = call(owner, "GET", "due", null, { days: 90 });
  assert.deepEqual(due.dated_items.map((d) => d.title), ["Soon"]); assert.equal(due.tasks.length, 1);
  const out = call(owner, "GET", "export");
  assert.equal(out.dated_items.length, 2); assert.ok(out.events.length >= 4); assert.ok(!("token_hash" in out.users[0]));
});

test("test mode gives two separate stand-in owners, so one can approve the other's proposal", () => {
  const { sql, call } = world();
  const f = testUser(sql, "fahad"), s = testUser(sql, "sara");
  assert.equal(f.role, "owner"); assert.equal(f.name, "Fahad (test)"); assert.notEqual(f.id, s.id); assert.equal(testUser(sql, "fahad").id, f.id);
  const p = call(f, "POST", "proposals", { kind: "task.create", title: "T", payload: { title: "T" } }).proposal;
  assert.equal(call(s, "POST", `proposals/${p.id}/approve`).proposal.status, "executed");
});
