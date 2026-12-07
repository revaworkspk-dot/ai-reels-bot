import { test } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { migrate, handle, userForEmail, userForTokenHash, hashToken, HttpError } from "../src/core.js";

function world() {
  const db = new DatabaseSync(":memory:");
  const sql = { all: (q, ...p) => db.prepare(q).all(...p), run: (q, ...p) => { db.prepare(q).run(...p); } };
  migrate(sql);
  const owner = userForEmail(sql, "owner@example.com", ["owner@example.com"]);
  const call = (user, method, path, body, query) => handle(sql, user, { method, path: "/api/" + path, body, query }).data;
  const refuses = (status, fn) => assert.throws(fn, (e) => e instanceof HttpError && e.status === status);
  return { sql, owner, call, refuses };
}

test("each pipeline has its own stages, reference numbers and fields", () => {
  const { owner, call, refuses } = world();
  assert.deepEqual(call(owner, "GET", "pipelines").pipelines.map((p) => p.id).slice(0, 3), ["atc", "shortlist-sales", "shortlist-delivery"]);   // departments add their own after these
  const a = call(owner, "POST", "deals", { pipeline: "atc", title: "Sample importer", data: { sector: "plastics", service_line: "not an ATC field" } }).deal;
  const s = call(owner, "POST", "deals", { pipeline: "shortlist-sales", title: "Sample founder", source: "instagram", reel_id: "T-1", data: { visas: 2 } }).deal;
  assert.match(a.ref, /^ATC-\d{4}-0001$/); assert.match(s.ref, /^SL-\d{4}-0002$/);
  assert.equal(a.entity, "atc"); assert.equal(a.stage, "New"); assert.deepEqual(a.data, { sector: "plastics" });
  assert.equal(s.stage, "New enquiry"); assert.deepEqual(s.data, { visas: "2" });
  refuses(400, () => call(owner, "POST", `deals/${a.id}/move`, { stage: "Proposal sent" })); // a Shortlist stage on an ATC deal
  refuses(400, () => call(owner, "POST", "deals", { pipeline: "nope", title: "x" }));
  refuses(400, () => call(owner, "POST", "deals", { pipeline: "atc" }));
  refuses(400, () => call(owner, "PATCH", `deals/${a.id}`, { next_date: "soon" }));
  assert.deepEqual(call(owner, "PATCH", `deals/${a.id}`, { data: { band: "B", sector: "" } }).deal.data, { band: "B" });
});

test("moving stages is logged; Lost needs a reason; Paid opens the delivery job once", () => {
  const { owner, call, refuses } = world();
  const d = call(owner, "POST", "deals", { pipeline: "shortlist-sales", title: "Sample", data: { service_line: "free zone", timeline: "now" } }).deal;
  refuses(400, () => call(owner, "POST", `deals/${d.id}/move`, { stage: "Lost" }));
  refuses(409, () => call(owner, "POST", `deals/${d.id}/move`, { stage: "New enquiry" }));
  call(owner, "POST", `deals/${d.id}/move`, { stage: "Contacted" });
  const won = call(owner, "POST", `deals/${d.id}/move`, { stage: "Paid" });
  assert.ok(won.deal.closed_at); assert.equal(won.next.pipeline, "shortlist-delivery"); assert.equal(won.next.stage, "KYC collected");
  assert.equal(won.next.parent_id, d.id); assert.deepEqual(won.next.data, { service_line: "free zone" }); // only fields delivery knows
  call(owner, "POST", `deals/${d.id}/move`, { stage: "Proposal sent" });
  assert.equal(call(owner, "POST", `deals/${d.id}/move`, { stage: "Paid" }).next, null);
  const { deal, activities } = call(owner, "GET", `deals/${d.id}`);
  assert.equal(deal.stage, "Paid");
  assert.ok(activities.some((a) => a.kind === "stage" && a.text === "New enquiry → Contacted"));
  call(owner, "POST", `deals/${d.id}/activities`, { kind: "call", text: "Spoke for ten minutes" });
  refuses(400, () => call(owner, "POST", `deals/${d.id}/activities`, { kind: "note" }));
  const ev = call(owner, "GET", "events", null, { resource: "deals", record_id: d.id }).events;
  assert.ok(ev.filter((e) => e.action === "move").length === 4);
});

test("entity fence, overdue next steps and agent proposals for deals", async () => {
  const { sql, owner, call, refuses } = world();
  call(owner, "POST", "users", { name: "ATC staff", email: "a@example.com", role: "staff", entities: ["atc"] });
  const a = userForEmail(sql, "a@example.com");
  const s = call(owner, "POST", "deals", { pipeline: "shortlist-sales", title: "Hidden from ATC", next_action: "Call", next_date: "2020-01-01" }).deal;
  refuses(404, () => call(a, "GET", `deals/${s.id}`));
  refuses(403, () => call(a, "POST", "deals", { pipeline: "shortlist-sales", title: "x" }));
  assert.deepEqual(call(a, "GET", "pipelines").pipelines.map((p) => p.id), ["atc"]);
  assert.equal(call(a, "GET", "deals").deals.length, 0);
  const due = call(owner, "GET", "due");
  assert.equal(due.deals[0].id, s.id); assert.equal(due.no_next_step, 0);
  refuses(403, () => call(a, "DELETE", `deals/${s.id}`));

  const hash = await hashToken("k"); call(owner, "POST", "users", { name: "Agent", role: "agent", token_hash: hash });
  const agent = userForTokenHash(sql, hash);
  refuses(403, () => call(agent, "POST", "deals", { pipeline: "atc", title: "direct" }));
  refuses(403, () => call(agent, "POST", `deals/${s.id}/move`, { stage: "Contacted" }));
  const p1 = call(agent, "POST", "proposals", { entity: "shortlist", kind: "deal.move", title: "Mark as contacted", payload: { deal_id: s.id, stage: "Contacted" } }).proposal;
  const p2 = call(agent, "POST", "proposals", { entity: "atc", kind: "deal.create", title: "New prospect", payload: { pipeline: "atc", title: "Prospect" } }).proposal;
  const p3 = call(agent, "POST", "proposals", { entity: "atc", kind: "deal.move", title: "Cross-entity", payload: { deal_id: s.id, stage: "Lost", lost_reason: "x" } }).proposal;
  const p4 = call(agent, "POST", "proposals", { entity: "atc", kind: "deal.create", title: "Wrong pipeline", payload: { pipeline: "shortlist-sales", title: "x" } }).proposal;
  assert.equal(call(owner, "POST", `proposals/${p1.id}/approve`).proposal.status, "executed");
  assert.equal(call(owner, "GET", `deals/${s.id}`).deal.stage, "Contacted");
  assert.equal(call(owner, "POST", `proposals/${p2.id}/approve`).proposal.result.resource, "deals");
  refuses(400, () => call(owner, "POST", `proposals/${p3.id}/approve`));
  refuses(400, () => call(owner, "POST", `proposals/${p4.id}/approve`));
  assert.equal(call(owner, "GET", "export").activities.length >= 3, true);
});
