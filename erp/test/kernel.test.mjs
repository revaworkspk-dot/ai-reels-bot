import { test } from "node:test";
import assert from "node:assert/strict";
import { world, days } from "./helper.mjs";

test("areas fence what a person sees; owners see everything", () => {
  const { owner, call, person, refuses } = world();
  const s = person("Sam"); // default areas: sales, clients, marketing
  assert.deepEqual(call(s, "GET", "me").areas, ["core", "sales", "clients", "marketing"]);
  assert.ok(call(owner, "GET", "me").areas.includes("hr"));
  const f = call(owner, "POST", "files", { name: "Payslip", area: "hr", location: "x" }).record;
  refuses(404, () => call(s, "GET", `files/${f.id}`));
  assert.equal(call(s, "GET", "files").files.length, 0);
  refuses(403, () => call(s, "POST", "files", { name: "x", area: "hr", location: "y" }));
});

test("files are stored in pieces and come back whole, only to people allowed to see them", () => {
  const { owner, raw, call, person, refuses } = world();
  const bytes = new Uint8Array(2.5 * 1024 * 1024).map((_, i) => i % 251);
  const { blob } = raw(owner, "POST", "upload", null, null, { bytes, mime: "application/pdf", filename: "big.pdf" }).data;
  const got = raw(owner, "GET", `blobs/${blob.id}`).binary;
  assert.equal(got.bytes.length, bytes.length); assert.deepEqual([...got.bytes.slice(1048570, 1048590)], [...bytes.slice(1048570, 1048590)]);
  refuses(404, () => call(person("Sam"), "GET", `blobs/${blob.id}`));
  refuses(415, () => raw(owner, "POST", "upload", null, null, { bytes, mime: "application/x-msdownload", filename: "a.exe" }));
});

test("inbox: the AI reads a dropped file and files it; a business card becomes a contact", async () => {
  const { owner, raw, call, ai } = world();
  const { blob } = raw(owner, "POST", "upload", null, null, { bytes: new Uint8Array([1, 2, 3]), mime: "image/png", filename: "card.png" }).data;
  const sent = raw(owner, "POST", "inbox", { blob_id: blob.id });
  assert.equal(sent.wake, true); assert.equal(sent.data.file.status, "reading");
  await ai((req) => { assert.equal(req.content[0].type, "image"); const data = Object.fromEntries(req.schema.properties.data.required.map((k) => [k, null]));
    data.business_card = { name: "Test Person", company: "Sample Co", role: "Director", email: "t@example.com", phone: null, country: "UAE" };
    return { doc_type: "business_card", confidence: 0.95, title: "Business card - Test Person", summary: "A card.", entity: "shortlist", data }; });
  const file = call(owner, "GET", "inbox").files[0];
  assert.equal(file.status, "filed"); assert.equal(file.kind, "business_card"); assert.equal(file.name, "Business card - Test Person");
  assert.equal(call(owner, "GET", "contacts").contacts[0].email, "t@example.com"); assert.equal(call(owner, "GET", "companies").companies[0].name, "Sample Co");
});

test("autonomy: routine steps run by themselves, flagged or switched-off ones wait, and auto steps can be undone", () => {
  const { owner, call, sys, sql } = world();
  const a = sys().act({ entity: "shortlist", kind: "task.create", title: "Chase", payload: { title: "Chase" }, dedupe: "x1" });
  assert.equal(a.status, "auto"); assert.equal(call(owner, "GET", "tasks").tasks.length, 1);
  assert.equal(sys().act({ entity: "shortlist", kind: "task.create", title: "Chase", payload: { title: "Chase" }, dedupe: "x1" }), null); // already raised
  call(owner, "PUT", "settings", { entity: "*", key: "auto.task.create", value: "ask" });
  assert.equal(sys().act({ entity: "shortlist", kind: "task.create", title: "T2", payload: { title: "T2" } }).status, "pending");
  assert.equal(sys().act({ entity: "shortlist", kind: "contact.create", title: "Low", payload: { name: "Low" }, confidence: 0.4 }).status, "pending");
  const flagged = sys().act({ entity: "atc", kind: "message.draft", title: "Reply", body: "We arrange financing and loans." });
  assert.equal(flagged.status, "pending"); assert.match(flagged.flags[0], /ATC wording/);
  assert.equal(call(owner, "POST", `proposals/${a.id}/undo`).proposal.status, "undone"); assert.equal(call(owner, "GET", "tasks").tasks.length, 0);
  assert.ok(sql.all("SELECT 1 FROM events WHERE action = 'auto'").length);
});

test("playbooks become dated tasks, and start by themselves at a pipeline stage", () => {
  const { owner, call } = world();
  const pb = call(owner, "POST", "playbooks", { entity: "shortlist", name: "Setup", trigger_pipeline: "shortlist-delivery", trigger_stage: "KYC collected", steps: [{ title: "Collect passports", offset_days: 0 }, { title: "Reserve name", offset_days: 3, role: "PRO" }] }).record;
  const run = call(owner, "POST", `playbooks/${pb.id}/start`, { label: "Client A", start: "2027-01-10" });
  assert.deepEqual(run.tasks.map((t) => [t.title, t.due]), [["Collect passports · Client A", "2027-01-10"], ["Reserve name · Client A", "2027-01-13"]]);
  const d = call(owner, "POST", "deals", { pipeline: "shortlist-sales", title: "Co B", stage: "Engagement signed" }).deal;
  const won = call(owner, "POST", `deals/${d.id}/move`, { stage: "Paid" });
  assert.equal(call(owner, "GET", `deals/${won.next.id}`).tasks.length, 2);
});

test("the vault seal round-trips and needs its key", () => {
  const { sys } = world(); const k = sys();
  const sealed = k.seal("s3cret"); assert.ok(!sealed.includes("s3cret")); assert.equal(k.open(sealed), "s3cret");
  assert.throws(() => world({ vaultKey: "" }).sys().seal("x"));
});

test("history keeps ID numbers out for resources that ask (client people, staff), and still shows that they changed", () => {
  const w = world(), { owner, call, sql } = w;
  const c = call(owner, "POST", "clients", { entity: "shortlist", name: "Sample Client" }).record;
  const p = call(owner, "POST", "client-people", { client_id: c.id, name: "Sample Person", passport_no: "PSAMPLE123", dob: "1990-01-01", nationality: "Sampleland" }).record;
  call(owner, "PATCH", `client-people/${p.id}`, { passport_no: "PSAMPLE999", nationality: "Otherland" });
  call(owner, "DELETE", `client-people/${p.id}`);
  const e = call(owner, "PATCH", "employees/" + call(owner, "POST", "employees", { entity: "shortlist", name: "Sample Staff", eid_no: "784-SAMPLE" }).record.id, { phone: "1" }).record;
  const text = JSON.stringify(sql.all("SELECT * FROM events"));
  for (const secret of ["PSAMPLE123", "PSAMPLE999", "1990-01-01", "784-SAMPLE"]) assert.ok(!text.includes(secret), secret);
  const ev = sql.all("SELECT action, before, after FROM events WHERE resource = 'client-people' ORDER BY id").map((x) => [x.action, JSON.parse(x.before || "null"), JSON.parse(x.after || "null")]);
  assert.equal(ev[0][2].passport_no, "[hidden]");
  assert.deepEqual([ev[1][1].passport_no, ev[1][2].passport_no, ev[1][2].nationality], ["[hidden]", "[changed]", "Otherland"]);
  assert.equal(ev[2][1].passport_no, "[hidden]");
  assert.equal(JSON.parse(sql.all("SELECT after FROM events WHERE resource = 'employees' AND action = 'update'")[0].after).eid_no, "[hidden]");
  assert.equal(e.eid_no, "784-SAMPLE"); // the record itself keeps the value
});

test("undoing a chat step never writes the history's placeholder back into a redacted column; it says so instead", () => {
  const w = world(), { owner, call, sql } = w;
  const c = call(owner, "POST", "clients", { entity: "shortlist", name: "Sample Client" }).record;
  const p = call(owner, "POST", "client-people", { client_id: c.id, name: "Sample Person", passport_no: "POLD1", nationality: "Sampleland" }).record;
  const from = sql.all("SELECT MAX(id) AS n FROM events")[0].n + 1;
  call(owner, "PATCH", `client-people/${p.id}`, { passport_no: "PNEW2", nationality: "Otherland" });
  const to = sql.all("SELECT MAX(id) AS n FROM events")[0].n;
  sql.run("INSERT INTO chat_steps (user_id, entity, title, summary, first_event, last_event, result, created_at) VALUES (?,?,?,?,?,?,?,?)", owner.id, "shortlist", "Sample step", "", from, to, "{}", new Date(Date.now() - 1000).toISOString());
  const step = sql.all("SELECT id FROM chat_steps ORDER BY id DESC LIMIT 1")[0];
  const u = call(owner, "POST", `chat-steps/${step.id}/undo`, {});
  const back = call(owner, "GET", `client-people/${p.id}`).record;
  assert.deepEqual([back.nationality, back.passport_no], ["Sampleland", "PNEW2"]); // put back what was written down, left the ID number alone
  assert.ok(u.kept.some((k) => /Passport no could not be put back/i.test(k)), JSON.stringify(u.kept));
});
