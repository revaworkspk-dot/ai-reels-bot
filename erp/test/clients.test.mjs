import { test } from "node:test";
import assert from "node:assert/strict";
import { world, days } from "./helper.mjs";
import { REGISTRY } from "../src/core.js";

const cl = (w, body = {}, user = w.owner) => w.call(user, "POST", "clients", { entity: "shortlist", name: "Sample Trading FZ-LLC", ...body }).record;
const sheet = (w, id) => w.call(w.owner, "GET", `client-sheet/${id}`);
const pending = (w, kind) => w.call(w.owner, "GET", "proposals").proposals.filter((p) => p.kind === kind);
const dated = (w, ref_type, ref_id) => w.sql.all("SELECT * FROM dated_items WHERE ref_type = ? AND ref_id = ? AND status = 'active' ORDER BY kind", ref_type, ref_id);
/** Drop a document (optionally on a client's file) and let a stand-in AI read it as `type`. */
async function drop(w, type, fields, { confidence = 0.95, entity = "shortlist", client } = {}) {
  const { blob } = w.raw(w.owner, "POST", "upload", null, null, { bytes: new Uint8Array([1, 2, 3]), mime: "image/jpeg", filename: `${type}.jpg` }).data;
  const { file } = w.call(w.owner, "POST", "inbox", { blob_id: blob.id, entity, ...(client ? { ref_type: "client", ref_id: client.id } : {}) });
  await w.ai((req) => { const data = Object.fromEntries(req.schema.properties.data.required.map((k) => [k, null])); data[type] = fields;
    return { doc_type: type, confidence, title: `Sample ${type}`, summary: "A sample document.", entity, data }; });
  return w.call(w.owner, "GET", `files/${file.id}`).record;
}

test("register: company clients join the company list, licence numbers are unique per entity, dates are tracked and follow changes", () => {
  const w = world(), { owner, call, refuses, sql } = w;
  const c = cl(w, { licence_no: "SAMPLE-1", licence_issue: days(-300), licence_expiry: days(65), tenancy_expiry: days(40), tenancy_ref: "EJ-1" });
  assert.equal(c.status, "onboarding"); assert.ok(c.company_id);
  assert.equal(sql.all("SELECT name FROM companies WHERE id = ?", c.company_id)[0].name, "Sample Trading FZ-LLC");
  assert.deepEqual(c.required_docs, ["passport", "photo", "proof_address"]);
  refuses(409, () => cl(w, { name: "Other", licence_no: "sample 1" }));
  cl(w, { name: "Other", entity: "atc", licence_no: "SAMPLE-1" }); // another entity may hold the same number
  refuses(400, () => cl(w, { name: "Bad", licence_issue: days(0), licence_expiry: days(-1) }));
  refuses(400, () => cl(w, { name: "" }));
  assert.deepEqual(dated(w, "client", c.id).map((d) => [d.kind, d.expires, d.reference]), [["licence", days(65), "SAMPLE-1"], ["tenancy", days(40), "EJ-1"]]);
  call(owner, "PATCH", `clients/${c.id}`, { licence_expiry: days(400), tenancy_expiry: null });
  assert.deepEqual(dated(w, "client", c.id).map((d) => [d.kind, d.expires]), [["licence", days(400)]]);
  const i = cl(w, { type: "individual", name: "Sample Person" });
  assert.equal(i.company_id, null); assert.deepEqual(i.required_docs, ["passport", "photo"]);
  call(owner, "PATCH", `clients/${i.id}`, { required_docs: ["passport", "visa", "nonsense", "other"] });
  assert.deepEqual(call(owner, "GET", `clients/${i.id}`).record.required_docs, ["passport", "visa"]);
  assert.equal(call(owner, "GET", "search", null, { q: "SAMPLE-1" }).results.filter((r) => r.type === "Client").length, 2);
});

test("people: shares cannot pass 100%, 25% or more marks a beneficial owner, personal documents are tracked", () => {
  const w = world(), { owner, call, refuses } = w;
  const c = cl(w);
  const a = call(owner, "POST", "client-people", { client_id: c.id, name: "Sample Owner A", role: "shareholder", share_pct: 60.004, passport_no: "X1", passport_expiry: days(30) }).record;
  assert.equal(a.entity, "shortlist"); assert.equal(a.share_pct, 60); assert.equal(a.ubo, 1);
  const b = call(owner, "POST", "client-people", { client_id: c.id, name: "Sample Owner B", share_pct: 10 }).record;
  assert.equal(b.ubo, 0);
  refuses(400, () => call(owner, "POST", "client-people", { client_id: c.id, name: "Too much", share_pct: 30.01 }));
  refuses(400, () => call(owner, "POST", "client-people", { client_id: c.id, name: "Negative", share_pct: -1 }));
  call(owner, "PATCH", `client-people/${a.id}`, { share_pct: 90 }); // its own old share does not count against it
  refuses(400, () => call(owner, "PATCH", `client-people/${b.id}`, { share_pct: 10.01 }));
  refuses(404, () => call(owner, "POST", "client-people", { client_id: 999, name: "Nobody" }));
  assert.equal(sheet(w, c.id).ownership, 100);
  assert.deepEqual(dated(w, "individual", a.individual_id).map((d) => [d.kind, d.title]), [["passport", "Passport: Sample Owner A"]]); // tracked once, on the person
  assert.equal(w.sql.all("SELECT COUNT(*) AS n FROM individuals")[0].n, 2); // refused entries left nobody behind
  call(owner, "DELETE", `client-people/${a.id}`);
  assert.equal(dated(w, "individual", a.individual_id).length, 1); // the person stays on the register, and so do their dates
});

test("KYC: approving needs every check, high risk needs an owner or manager, the next review follows the risk", () => {
  const w = world(), { owner, call, refuses, sql } = w;
  const c = cl(w), staff = w.person("Sam", { areas: ["clients"] });
  refuses(400, () => call(owner, "POST", "client-kyc", { client_id: c.id, status: "approved", checks: ["identity"] }));
  const all = ["identity", "address", "owners", "sanctions", "pep", "funds", "media"];
  const k = call(staff, "POST", "client-kyc", { client_id: c.id, risk: "low", status: "approved", checks: [...all, "nonsense"] }).record;
  assert.deepEqual(k.checks, all); assert.equal(k.reviewed_on, days(0)); assert.equal(k.next_review, days(1095)); assert.equal(k.reviewer_id, staff.id);
  assert.deepEqual(Object.values(sql.all("SELECT risk, kyc_status, kyc_next FROM clients WHERE id = ?", c.id)[0]), ["low", "approved", days(1095)]);
  refuses(403, () => call(staff, "POST", "client-kyc", { client_id: c.id, risk: "high", status: "approved", checks: all }));
  const h = call(owner, "POST", "client-kyc", { client_id: c.id, risk: "high", status: "approved", checks: all }).record;
  assert.equal(h.next_review, days(365));
  refuses(403, () => call(staff, "DELETE", `client-kyc/${h.id}`)); // only owners remove a KYC record
});

test("fences: no Clients area sees nothing, an ATC-only person cannot reach Shortlist clients, readonly cannot write", () => {
  const w = world(), { owner, call, refuses } = w;
  const c = cl(w), sam = w.person("Sam", { areas: ["sales"] }), ann = w.person("Ann", { areas: ["clients"], entities: ["atc"] }), rita = w.person("Rita", { areas: ["clients"], role: "readonly" });
  for (const path of ["clients", "client-people", "client-kyc", "service-partners", "client-renewals", "client-playbooks", `client-sheet/${c.id}`]) refuses(403, () => call(sam, "GET", path));
  assert.equal(call(sam, "GET", "search", null, { q: "Sample Trading" }).results.filter((r) => r.type === "Client").length, 0);
  assert.equal(call(ann, "GET", "clients").clients.length, 0);
  refuses(404, () => call(ann, "GET", `clients/${c.id}`));
  refuses(404, () => call(ann, "GET", `client-sheet/${c.id}`));
  refuses(404, () => call(ann, "POST", "client-people", { client_id: c.id, name: "x" }));
  refuses(404, () => call(ann, "POST", `clients/${c.id}/upload-link`, {}));
  refuses(403, () => cl(w, {}, ann));
  cl(w, { entity: "atc", name: "Sample Agro Ltd" }, ann);
  assert.equal(call(rita, "GET", "clients").clients.length, 2);
  refuses(403, () => cl(w, { name: "x" }, rita));
  refuses(403, () => call(rita, "POST", "client-playbooks", {}));
  call(owner, "POST", "client-playbooks", {});
  assert.equal(call(ann, "GET", "client-playbooks").playbooks.every((p) => p.entity === "atc"), true);
});

test("renewals: the list, renewing with a new date moves the record, deleting a client with documents is refused", async () => {
  const w = world(), { owner, call, refuses, sql } = w;
  const c = cl(w, { licence_expiry: days(-2) }), p = call(owner, "POST", "client-people", { client_id: c.id, name: "Sample Owner", visa_expiry: days(20) }).record;
  cl(w, { name: "Later", licence_expiry: days(200) });
  const r = call(owner, "GET", "client-renewals", null, { days: "90" });
  assert.deepEqual(r.items.map((i) => [i.kind, i.client_name, i.days_left]), [["licence", "Sample Trading FZ-LLC", -2], ["visa", "Sample Trading FZ-LLC", 20]]);
  assert.equal(r.counts.expired, 1); assert.equal(r.counts.month, 1);
  const lic = r.items[0];
  refuses(400, () => call(owner, "POST", `client-renewals/${lic.id}/renew`, { expires: days(-3) }));
  call(owner, "POST", `client-renewals/${lic.id}/renew`, { expires: days(363) });
  assert.equal(call(owner, "GET", `clients/${c.id}`).record.licence_expiry, days(363));
  const visa = r.items[1];
  assert.equal(call(owner, "POST", `client-renewals/${visa.id}/renew`, {}).item.status, "renewed");
  assert.equal(call(owner, "GET", "client-renewals").items.length, 0);
  assert.equal(call(owner, "GET", `client-people/${p.id}`).record.visa_expiry, days(20));
  await drop(w, "passport", { full_name: "Sample Owner", passport_no: "X9", nationality: "Sampleland", date_of_birth: null, issue_date: null, expiry_date: days(900) }, { client: c });
  assert.equal(sql.all("SELECT ref_type FROM files ORDER BY id DESC")[0].ref_type, "individual"); // a passport belongs to the person, not the company
  call(owner, "POST", "files", { entity: "shortlist", name: "Sample company paper", ref_type: "client", ref_id: c.id });
  refuses(409, () => call(owner, "DELETE", `clients/${c.id}`)); // a company document on file: close it instead
  const gone = cl(w, { name: "Mistake", licence_expiry: days(30) });
  call(owner, "DELETE", `clients/${gone.id}`);
  assert.equal(dated(w, "client", gone.id).length, 0);
});

test("agents: renewal tasks, reminders and the renewal checklist; KYC reviews; the document chaser", () => {
  const w = world(), { owner, call, agents } = w;
  call(owner, "POST", "client-playbooks", {});
  const c = cl(w, { status: "active", licence_expiry: days(50), email: "client@example.com" });
  call(owner, "POST", "client-people", { client_id: c.id, name: "Sample Owner", emirates_id: "784-1", emirates_id_expiry: days(5) });
  agents("renewals");
  const tasks = call(owner, "GET", "tasks").tasks.filter((t) => t.ref_type === "client" && t.ref_id === c.id);
  assert.equal(tasks.length, 2);
  assert.ok(tasks.find((t) => t.title.startsWith("Renew: Trade licence")).due === days(20));
  assert.ok(tasks.find((t) => t.title.startsWith("Renew: Emirates ID")).due === days(0));
  assert.equal(pending(w, "client.message").length, 2);
  const pb = pending(w, "playbook.start"); assert.equal(pb.length, 1); assert.match(pb[0].title, /Licence renewal/);
  agents("renewals");
  assert.equal(pending(w, "client.message").length, 2); // no repeats
  const msg = pending(w, "client.message")[0];
  call(owner, "POST", `proposals/${msg.id}/approve`, {});
  assert.ok(call(owner, "GET", "tasks").tasks.some((t) => t.title.startsWith("Send to Sample Trading FZ-LLC") && t.notes.includes("Shortlist")));

  const k = cl(w, { name: "Sample KYC Client", status: "active" });
  agents("kyc-review");
  assert.ok(call(owner, "GET", "tasks").tasks.some((t) => t.title === "Complete KYC and risk rating: Sample KYC Client"));
  call(owner, "POST", "client-kyc", { client_id: k.id, risk: "low", status: "approved", checks: ["identity", "address", "owners", "sanctions", "pep", "funds", "media"], reviewed_on: days(-1090) });
  agents("kyc-review");
  assert.ok(call(owner, "GET", "tasks").tasks.some((t) => t.title === `KYC review (low risk) due ${days(5)}: Sample KYC Client`));

  agents("document-chaser");
  const ask = pending(w, "client.upload-request").find((p) => p.payload.client_id === k.id);
  assert.ok(ask); assert.deepEqual(ask.payload.docs, ["trade_licence", "incorporation", "tenancy", "passport"]);
  call(owner, "POST", `proposals/${ask.id}/approve`, {});
  assert.ok(call(owner, "GET", "tasks").tasks.some((t) => t.title === "Send Sample KYC Client an upload link for 4 missing documents"));
  call(owner, "PATCH", `clients/${k.id}`, { status: "closed" });
  agents("document-chaser");
  assert.equal(pending(w, "client.upload-request").filter((p) => p.payload.client_id === k.id).length, 0);
});

test("reading documents: a trade licence opens or updates a client; passports, visas and Emirates IDs update people; unclear readings wait", async () => {
  const w = world(), { owner, call } = w;
  const lic = { legal_name: "Sample Trading F.Z-L.L.C", trade_name: "Sample Trading", licence_no: "SL-100", authority: "Sample Free Zone", legal_form: "FZ-LLC", activity: "Trading", issue_date: days(-10), expiry_date: days(355), address: "Sample address" };
  const f1 = await drop(w, "trade_licence", lic);
  assert.equal(f1.status, "filed"); assert.equal(f1.ref_type, "client"); assert.equal(f1.expires, days(355));
  const c = call(owner, "GET", `clients/${f1.ref_id}`).record;
  assert.deepEqual([c.name, c.licence_no, c.status, c.licence_expiry], ["Sample Trading F.Z-L.L.C", "SL-100", "active", days(355)]);
  const old = await drop(w, "trade_licence", { ...lic, address: "Older address", expiry_date: days(-10), activity: "Old activity" }); // an older licence only fills gaps
  assert.equal(old.ref_id, c.id);
  assert.equal(call(owner, "GET", `clients/${c.id}`).record.activity, "Trading");
  const other = await drop(w, "trade_licence", { ...lic, licence_no: "SL-999" }, { client: c });
  assert.equal(other.status, "needs-review");
  const unclear = await drop(w, "trade_licence", { ...lic, legal_name: "Brand New Co", licence_no: "SL-200" }, { confidence: 0.3 });
  assert.equal(unclear.status, "needs-review"); assert.equal(call(owner, "GET", "clients").clients.length, 1);

  const pp = await drop(w, "passport", { full_name: "Sample Owner", passport_no: "P1", nationality: "Sampleland", date_of_birth: "1990-01-01", issue_date: null, expiry_date: days(100) }, { client: c });
  assert.equal(pp.status, "filed");
  const person = call(owner, "GET", "client-people", null, { client_id: String(c.id) })["client-people"][0];
  assert.deepEqual([person.name, person.passport_no, person.passport_expiry, person.dob], ["Sample Owner", "P1", days(100), "1990-01-01"]);
  await drop(w, "visa", { full_name: "SAMPLE OWNER", visa_no: "V1", passport_no: "P1", nationality: null, profession: "Manager", sponsor: "Sample Trading FZ LLC", issue_date: null, expiry_date: days(700) });
  await drop(w, "emirates_id", { full_name: "Sample Owner", id_number: "784-0000-0000000-1", nationality: null, date_of_birth: null, expiry_date: days(700) });
  const p2 = call(owner, "GET", `client-people/${person.id}`).record;
  assert.deepEqual([p2.visa_no, p2.visa_expiry, p2.position, p2.emirates_id, p2.emirates_id_expiry], ["V1", days(700), "Manager", "784-0000-0000000-1", days(700)]);
  assert.equal(call(owner, "GET", "client-people")["client-people"].length, 1); // the same person, not a second one
  const stranger = await drop(w, "passport", { full_name: "Unknown Person", passport_no: "P9", nationality: "Sampleland", date_of_birth: null, issue_date: null, expiry_date: days(500) });
  assert.equal(stranger.status, "needs-review"); // a new individual file is opened, flagged for a check
  assert.equal(call(owner, "GET", `clients/${stranger.ref_id}`).record.status, "prospect");
});

test("reading documents: a tenancy sets the end date; company papers record owners and shares", async () => {
  const w = world(), { owner, call } = w;
  const c = cl(w, { name: "Sample Consulting LLC" });
  const t = await drop(w, "tenancy", { tenant_name: "Sample Consulting L.L.C.", landlord: "Sample Landlord", contract_no: "EJ-9", premises: "Office 1", start_date: days(-5), end_date: days(360), annual_rent: 20000 });
  assert.equal(t.status, "filed");
  const after = call(owner, "GET", `clients/${c.id}`).record;
  assert.deepEqual([after.tenancy_ref, after.tenancy_expiry, after.address], ["EJ-9", days(360), "Office 1"]);
  const nobody = await drop(w, "tenancy", { tenant_name: "Nobody Here", landlord: null, contract_no: null, premises: null, start_date: null, end_date: days(100), annual_rent: null });
  assert.equal(nobody.status, "needs-review");

  call(owner, "POST", "client-people", { client_id: c.id, name: "Sample Partner A", share_pct: 100 });
  const moa = { company_name: "Sample Consulting LLC", registration_no: null, authority: "Sample Department", legal_form: "LLC", date: null,
    shareholders: [{ name: "Sample Partner A", role: "shareholder", share_pct: 51, nationality: null, passport_no: null }, { name: "Sample Partner B", role: "shareholder", share_pct: 49, nationality: "Sampleland", passport_no: "P2" }] };
  const f = await drop(w, "incorporation", moa);
  assert.equal(f.status, "filed");
  const people = call(owner, "GET", "client-people", null, { client_id: String(c.id) })["client-people"];
  assert.deepEqual(people.map((p) => [p.name, p.share_pct]), [["Sample Partner A", 51], ["Sample Partner B", 49]]);
  assert.equal(call(owner, "GET", `clients/${c.id}`).record.legal_form, "LLC");
  const bad = await drop(w, "incorporation", { ...moa, shareholders: [{ ...moa.shareholders[0], share_pct: 80 }, { ...moa.shareholders[1], share_pct: 80 }] });
  assert.equal(bad.status, "needs-review");
  assert.equal(sheet(w, c.id).ownership, 100);
});

test("upload link: the client sends documents through a private page, the AI files them, the checklist ticks off, closing the file closes the link", async () => {
  const w = world(), { owner, call, pub, refuses } = w;
  const c = cl(w, { type: "individual", name: "Sample Person" });
  const r = call(owner, "POST", `clients/${c.id}/upload-link`, { note: "Thank you" });
  assert.match(r.path, /^\/u\//); assert.deepEqual(r.docs, ["Passport copy of every owner and manager", "Passport-size photo"]); assert.match(r.message, /\{link\}/);
  const token = r.path.slice(3);
  const view = pub(token, "GET").data;
  assert.equal(view.client, "Sample Person"); assert.equal(view.firm, "Shortlist"); assert.equal(view.note, "Thank you");
  assert.deepEqual(view.docs.map((d) => [d.key, d.done]), [["passport", false], ["photo", false], ["other", false]]);
  const sent = pub(token, "POST", {}, { query: { doc: "photo" }, bytes: new Uint8Array([1, 2]), mime: "image/jpeg", filename: "me.jpg" }).data;
  assert.equal(sent.received.as, "Passport-size photo"); assert.equal(sent.docs.find((d) => d.key === "photo").done, true);
  pub(token, "POST", { data: Buffer.from("pdf").toString("base64"), mime: "application/pdf", name: "passport.pdf", doc: "passport" });
  await w.ai((req) => { const data = Object.fromEntries(req.schema.properties.data.required.map((k) => [k, null]));
    data.passport = { full_name: "Sample Person", passport_no: "P5", nationality: "Sampleland", date_of_birth: null, issue_date: null, expiry_date: days(800) };
    return { doc_type: "passport", confidence: 0.9, title: "Passport", summary: "A passport.", entity: "atc", data }; });
  const s = sheet(w, c.id);
  assert.equal(s.files.length, 2); assert.ok(s.files.every((f) => f.entity === undefined || f.entity === "shortlist"));
  assert.ok(s.checklist.every((d) => d.done));
  assert.equal(s.people[0].passport_no, "P5");
  assert.equal(s.links[0].open, true); assert.equal(s.links[0].uses, 2);
  call(owner, "PATCH", `clients/${c.id}`, { status: "closed" });
  refuses(404, () => pub(token, "GET"));
  refuses(409, () => call(owner, "POST", `clients/${c.id}/upload-link`, {}));
  const c2 = cl(w, { name: "Second" }), r2 = call(owner, "POST", `clients/${c2.id}/upload-link`, { docs: ["trade_licence"] });
  assert.deepEqual(r2.docs, ["Trade licence"]);
  call(owner, "POST", `clients/${c2.id}/close-link`, { link_id: sheet(w, c2.id).links[0].id });
  refuses(404, () => pub(r2.path.slice(3), "GET"));
});

test("a won sale proposes opening the client file; approving links the deals and starts the delivery checklist", () => {
  const w = world(), { owner, call } = w;
  const d = call(owner, "POST", "deals", { pipeline: "shortlist-sales", title: "Sample Newco", data: { service_line: "Free zone setup" } }).deal;
  call(owner, "POST", `deals/${d.id}/move`, { stage: "Paid" });
  const p = pending(w, "client.onboard"); assert.equal(p.length, 1); assert.equal(p[0].payload.playbook, "setup");
  call(owner, "POST", `proposals/${p[0].id}/approve`, {});
  const c = call(owner, "GET", "clients").clients.find((x) => x.name === "Sample Newco");
  assert.ok(c); assert.equal(c.status, "onboarding");
  const s = sheet(w, c.id);
  assert.equal(s.deals.length, 2); // the sale and its delivery job
  assert.ok(s.tasks.some((t) => t.title.startsWith("Collect passports, photos and proof of address")));
  call(owner, "POST", `deals/${d.id}/move`, { stage: "Proposal sent" }); call(owner, "POST", `deals/${d.id}/move`, { stage: "Paid" });
  assert.equal(pending(w, "client.onboard").length, 0); // once only
  const v = call(owner, "POST", "deals", { pipeline: "shortlist-sales", title: "Sample Visa Person", data: { service_line: "Family visa" } }).deal;
  call(owner, "POST", `deals/${v.id}/move`, { stage: "Paid" });
  assert.equal(pending(w, "client.onboard")[0].payload.playbook, "visa");
});

test("the seed loads sample records", () => {
  const w = world(), { owner, call } = w;
  call(owner, "POST", "seed");
  const clients = call(owner, "GET", "clients").clients;
  assert.ok(clients.length >= 4); assert.ok(clients.every((c) => c.name.startsWith("Sample")));
  assert.ok(call(owner, "GET", "client-renewals").items.length > 0);
  assert.ok(call(owner, "GET", "service-partners")["service-partners"].length >= 6);
  const tiles = call(owner, "GET", "dashboard").sections.find((s) => s.id === "clients").tiles;
  assert.equal(tiles.length, 4);
  for (const c of clients) sheet(w, c.id);
});

test("one person, many companies: one record, several roles each, documents update it once, ownership traced through companies", async () => {
  const w = world(), { owner, call, refuses, sql } = w;
  const a = cl(w, { name: "Sample Alpha FZE" }), b = cl(w, { name: "Sample Beta LLC" }), hold = cl(w, { name: "Sample Holding Ltd" });
  const onA = call(owner, "POST", "client-people", { client_id: a.id, name: "Sample Sara", roles: ["shareholder", "manager", "signatory"], share_pct: 100, signing: "Alone, any amount", passport_no: "S1", passport_expiry: days(200) }).record;
  assert.deepEqual(onA.roles, ["shareholder", "manager", "signatory"]); assert.equal(onA.role, "shareholder");
  refuses(400, () => call(owner, "POST", "client-people", { client_id: b.id, name: "Sample Sara", roles: ["shareholder", "astronaut"] }));
  // the same passport on another company links to the same person; so does exactly the same name
  const onB = call(owner, "POST", "client-people", { client_id: b.id, name: "Sample Sara", passport_no: "S1", roles: "manager, signatory", signing: "Jointly with the other manager, above AED 50,000" }).record;
  assert.equal(onB.individual_id, onA.individual_id);
  refuses(409, () => call(owner, "POST", "client-people", { client_id: b.id, name: "Sample Sara" })); // one entry per person per company
  assert.equal(sql.all("SELECT COUNT(*) AS n FROM individuals")[0].n, 1);
  // a company as shareholder: Holding owns 60% of Beta, Sara owns 50% of Holding, so she ultimately owns 30% of Beta
  call(owner, "POST", "client-people", { client_id: b.id, holder_client_id: hold.id, roles: ["shareholder"], share_pct: 60 });
  call(owner, "POST", "client-people", { client_id: b.id, name: "Sample Other", roles: ["shareholder"], share_pct: 40 });
  call(owner, "POST", "client-people", { client_id: hold.id, individual_id: onA.individual_id, roles: ["shareholder"], share_pct: 50 });
  refuses(400, () => call(owner, "POST", "client-people", { client_id: hold.id, holder_client_id: hold.id, share_pct: 10 }));
  const owners = sheet(w, b.id).owners;
  assert.deepEqual(owners.map((o) => [o.name, o.pct, o.owner]), [["Sample Other", 40, true], ["Sample Sara", 30, true]]);
  assert.deepEqual(owners[1].through, ["Sample Holding Ltd"]);
  // a new passport, read once, updates her on every company, and one reminder covers it
  await drop(w, "passport", { full_name: "Sample Sara", passport_no: "S2", nationality: "Sampleland", date_of_birth: null, issue_date: null, expiry_date: days(3000) }, { client: a });
  assert.equal(sql.all("SELECT COUNT(*) AS n FROM individuals WHERE name = 'Sample Sara'")[0].n, 1, "matched by exact name, not a second Sara");
  const rows = sql.all("SELECT passport_no, passport_expiry FROM client_people WHERE individual_id = ?", onA.individual_id);
  assert.equal(rows.length, 3); assert.ok(rows.every((r) => r.passport_no === "S2" && r.passport_expiry === days(3000)));
  assert.deepEqual(dated(w, "individual", onA.individual_id).map((d) => d.expires), [days(3000)]);
  // her own sheet: every company and role, and what she owns through other companies
  const ps = call(owner, "GET", `person-sheet/${onA.individual_id}`);
  assert.deepEqual(ps.roles.map((r) => [r.client_name, r.roles.join("+"), r.share_pct]), [["Sample Alpha FZE", "shareholder+manager+signatory", 100], ["Sample Beta LLC", "manager+signatory", null], ["Sample Holding Ltd", "shareholder", 50]]);
  assert.deepEqual(ps.indirect.map((x) => [x.client_name, x.pct]), [["Sample Beta LLC", 30]]);
  assert.equal(sheet(w, a.id).people[0].elsewhere.length, 2);
  // her passport shows on the renewals list once, under a company she is on
  call(owner, "PATCH", `individuals/${onA.individual_id}`, { passport_expiry: days(20) });
  const due = call(owner, "GET", "client-renewals", null, { days: "30" }).items.filter((i) => i.ref_type === "individual");
  assert.equal(due.length, 1); assert.equal(due[0].person_name, "Sample Sara");
  call(owner, "POST", `client-renewals/${due[0].id}/renew`, { expires: days(2000) });
  assert.equal(call(owner, "GET", `client-people/${onB.id}`).record.passport_expiry, days(2000));
  // search finds the person once, with her companies
  const hit = call(owner, "GET", "search", null, { q: "Sample Sara" }).results.filter((r) => r.type === "Person");
  assert.equal(hit.length, 1); assert.match(hit[0].sub, /Sample Alpha FZE/);
  refuses(409, () => call(owner, "DELETE", `individuals/${onA.individual_id}`)); // still holds roles
});

test("entries made before people were kept once are linked on start, without re-entering them", () => {
  const w = world(), { owner, call, sql } = w;
  const a = cl(w, { name: "Sample Old One" }), b = cl(w, { name: "Sample Old Two" }), t = new Date().toISOString();
  const old = (client, name, passport) => sql.run("INSERT INTO client_people (entity, client_id, name, role, passport_no, passport_expiry, pep, ubo, created_at, updated_at) VALUES ('shortlist',?,?,?,?,?,0,0,?,?)",
    client.id, name, "manager", passport, days(90), t, t);
  old(a, "Sample Kept Person", "K1"); old(b, "Sample Kept Person", "K1"); old(b, "Sample Lone Person", null);
  sql.run("INSERT INTO dated_items (entity, kind, title, expires, ref_type, ref_id, status, created_at, updated_at) VALUES ('shortlist','passport','Passport: old',?, 'client_person', 1, 'active', ?, ?)", days(90), t, t);
  REGISTRY.MODULES.find((m) => m.id === "clients").backfill(sql);
  assert.deepEqual(sql.all("SELECT name FROM individuals ORDER BY name").map((r) => r.name), ["Sample Kept Person", "Sample Lone Person"]);
  const links = sql.all("SELECT individual_id, roles FROM client_people ORDER BY id");
  assert.equal(links[0].individual_id, links[1].individual_id); assert.deepEqual(JSON.parse(links[0].roles), ["manager"]);
  assert.equal(dated(w, "client_person", 1).length, 0); assert.equal(dated(w, "individual", links[0].individual_id).length, 1); // the reminder moved to the person, once
  sql.run("INSERT INTO files (entity, name, kind, area, status, ref_type, ref_id, data, created_at, updated_at) VALUES ('shortlist', 'old passport', 'passport', 'clients', 'filed', 'client', ?, ?, ?, ?)", a.id, JSON.stringify({ passport_no: "K1" }), t, t);
  REGISTRY.MODULES.find((m) => m.id === "clients").backfill(sql); // again: nothing changes, except the old passport moves to its person
  assert.deepEqual([sql.all("SELECT ref_type, ref_id FROM files")[0].ref_type, sql.all("SELECT ref_id FROM files")[0].ref_id], ["individual", links[0].individual_id]);
  assert.equal(sql.all("SELECT COUNT(*) AS n FROM individuals")[0].n, 2);
  assert.equal(call(owner, "GET", `person-sheet/${links[0].individual_id}`).roles.length, 2);
});

test("a licence records the people it lists, each once with every role and their share", async () => {
  const w = world(), { owner, call, sql } = w;
  const lic = (people) => drop(w, "trade_licence", { legal_name: "Sample Listed FZE", trade_name: null, licence_no: "SAMPLE-LIC-9", authority: "Sample Free Zone", legal_form: "FZE", activity: "Consultancy",
    issue_date: days(-10), expiry_date: days(355), address: null, people });
  const f = await lic([{ name: "Sample Partner", roles: ["shareholder", "manager"], share_pct: 100, nationality: "Sampleland" }]);
  assert.equal(f.status, "filed"); assert.match(f.notes || "", /^$|/);
  const c = sql.all("SELECT * FROM clients WHERE licence_no = 'SAMPLE-LIC-9'")[0];
  const people = call(owner, "GET", "client-people", null, { client_id: String(c.id) })["client-people"];
  assert.equal(people.length, 1); assert.deepEqual(people[0].roles, ["shareholder", "manager"]); assert.equal(people[0].share_pct, 100); assert.equal(people[0].nationality, "Sampleland");
  // the renewed licence next year: same person, roles kept, nobody doubled; a new signatory is added
  await lic([{ name: "Sample Partner", roles: ["manager"], share_pct: 100, nationality: null }, { name: "Sample Signer", roles: ["signatory"], share_pct: null, nationality: null }]);
  const again = call(owner, "GET", "client-people", null, { client_id: String(c.id) })["client-people"];
  assert.equal(again.length, 2); assert.deepEqual(again.find((p) => p.name === "Sample Partner").roles, ["shareholder", "manager"]);
  assert.equal(sql.all("SELECT COUNT(*) AS n FROM individuals")[0].n, 2);
  // shares over 100% are not recorded and the reading waits for a check
  const bad = await lic([{ name: "Sample Partner", roles: ["shareholder"], share_pct: 80, nationality: null }, { name: "Sample Third", roles: ["shareholder"], share_pct: 40, nationality: null }]);
  assert.equal(bad.status, "needs-review"); assert.equal(call(owner, "GET", "client-people", null, { client_id: String(c.id) })["client-people"].find((p) => p.name === "Sample Partner").share_pct, 100);
});

test("an ID document is kept on the person with everything read from it, and counts for every company they are on", async () => {
  const w = world(), { owner, call, sql } = w;
  const a = cl(w, { name: "Sample Doc One" }), b = cl(w, { name: "Sample Doc Two" });
  call(owner, "POST", "client-people", { client_id: a.id, name: "Sample Holder", roles: ["shareholder"] });
  call(owner, "POST", "client-people", { client_id: b.id, name: "Sample Holder", roles: ["manager"] });
  const f = await drop(w, "passport", { full_name: "Sample Holder", surname: "Holder", given_names: "Sample", passport_no: "PX1", nationality: "Sampleland", sex: "F", date_of_birth: "1990-01-02", place_of_birth: "Sample City",
    issue_date: days(-100), expiry_date: days(3500), issuing_country: "Sampleland", place_of_issue: "Sample Office", personal_no: null, father_name: "Sample Father", mrz: "P<SMPHOLDER<<SAMPLE" }, { client: a });
  const ind = sql.all("SELECT * FROM individuals WHERE name = 'Sample Holder'")[0];
  assert.equal(f.ref_type, "individual"); assert.equal(f.ref_id, ind.id); // the passport belongs to the person
  assert.equal(ind.sex, "F"); assert.equal(ind.place_of_birth, "Sample City"); assert.equal(ind.passport_issue, days(-100)); assert.equal(ind.passport_country, "Sampleland"); assert.equal(ind.father_name, "Sample Father");
  const ps = call(owner, "GET", `person-sheet/${ind.id}`);
  assert.equal(ps.files.length, 1); assert.equal(ps.files[0].data.mrz, "P<SMPHOLDER<<SAMPLE"); // everything read stays with the stored copy
  for (const c of [a, b]) { const sh = sheet(w, c.id); assert.ok(sh.files.some((x) => x.id === f.id)); assert.ok(sh.checklist.find((d) => d.key === "passport")?.done ?? true); }
  const hist = JSON.stringify(sql.all("SELECT * FROM events WHERE resource = 'individuals'")); assert.ok(!hist.includes("PX1")); // ID numbers stay out of the history
});

test("questions: when a passport could be two people, the Desk asks, and the answer files it on the right one", async () => {
  const w = world(), { owner, call, sql, refuses } = w;
  const a = cl(w, { name: "Sample Q One" }), b = cl(w, { name: "Sample Q Two" });
  call(owner, "POST", "client-people", { client_id: a.id, name: "Sample Twin", passport_no: "T1", roles: ["manager"] });
  call(owner, "POST", "client-people", { client_id: b.id, name: "Sample Twin", passport_no: "T2", roles: ["manager"] }); // a different person with the same name
  assert.equal(sql.all("SELECT COUNT(*) AS n FROM individuals")[0].n, 1, "same exact name links them"); // exact name links: make the second one a separate person
  sql.run("UPDATE client_people SET individual_id = NULL WHERE client_id = ?", b.id); sql.run("INSERT INTO individuals (entity, name, passport_no, pep) VALUES ('shortlist', 'Sample Twin', 'T2', 0)");
  sql.run("UPDATE client_people SET individual_id = last_insert_rowid() WHERE client_id = ?", b.id);
  const f = await drop(w, "passport", { full_name: "Sample Twin", passport_no: "T9", nationality: null, date_of_birth: null, issue_date: null, expiry_date: days(2000) });
  assert.equal(f.status, "needs-review");
  const [q] = call(owner, "GET", "questions").questions;
  assert.match(q.title, /Whose passport is this\? It reads "Sample Twin"/);
  assert.deepEqual(q.options.map((o) => o.label), ["Sample Twin (Sample Q One)", "Sample Twin (Sample Q Two)", "Someone new", "Leave it, I will do it by hand"]);
  assert.equal(call(owner, "GET", "dashboard").tiles.find((t) => t.label === "Questions for you").value, 1);
  const r = call(owner, "POST", `questions/${q.id}/answer`, { option: 1 });
  assert.equal(r.question.status, "answered"); assert.match(r.question.result.summary, /Updated Sample Twin/);
  const second = sql.all("SELECT individual_id FROM client_people WHERE client_id = ?", b.id)[0].individual_id;
  assert.equal(sql.all("SELECT passport_no FROM individuals WHERE id = ?", second)[0].passport_no, "T9");
  assert.deepEqual([sql.all("SELECT ref_type, ref_id, status FROM files WHERE id = ?", f.id)[0].ref_id, sql.all("SELECT status FROM files WHERE id = ?", f.id)[0].status], [second, "filed"]);
  refuses(409, () => call(owner, "POST", `questions/${q.id}/answer`, { option: 0 }));
  assert.equal(call(owner, "GET", "questions").questions.length, 0);
  // someone without the clients area does not see it
  const sam = w.person("Sam", { areas: ["sales"] });
  await drop(w, "passport", { full_name: "Sample Twin", passport_no: "T8", nationality: null, date_of_birth: null, issue_date: null, expiry_date: days(2000) });
  assert.equal(call(sam, "GET", "questions").questions.length, 0); assert.equal(call(owner, "GET", "questions").questions.length, 1);
  const q2 = call(owner, "GET", "questions").questions[0];
  assert.equal(call(owner, "POST", `questions/${q2.id}/answer`, { option: 3 }).question.result.summary, "Left for you to file by hand.");
});

test("questions from agents and company papers: renewing or not, ask again later, which client, owners missing", async () => {
  const w = world(), { owner, call, sql } = w;
  const c = cl(w, { name: "Sample Renewing FZE", licence_expiry: days(20), status: "active" });
  w.agents("renewals");
  let [q] = call(owner, "GET", "questions").questions;
  assert.match(q.title, /^Is Sample Renewing FZE renewing its trade licence\?/);
  assert.equal(call(owner, "POST", `questions/${q.id}/answer`, { option: 2 }).question.result.summary.startsWith("The Desk asks again on"), true);
  w.agents("renewals"); assert.equal(call(owner, "GET", "questions").questions.length, 0); // put off: not asked again yet
  sql.run("UPDATE questions SET ask_again = ? WHERE id = ?", days(-1), q.id);
  w.agents("renewals"); [q] = call(owner, "GET", "questions").questions; assert.ok(q, "asked again once the week has passed");
  call(owner, "POST", `questions/${q.id}/answer`, { option: 0 });
  assert.ok(sql.all("SELECT * FROM tasks WHERE ref_type = 'client' AND ref_id = ?", c.id).some((t) => /renew/i.test(t.title) && !/^(Renewal|Urgent renewal|Expired):/.test(t.title)), "the renewal work started");
  // company papers that could be two clients: asked; owners short of 100%: asked again, and a task when some are missing
  cl(w, { name: "Sample Twin Co", licence_no: "TW-1" }); cl(w, { name: "Sample Twin Co LLC", licence_no: "TW-2" });
  await drop(w, "incorporation", { company_name: "Sample Twin Co", registration_no: null, authority: null, legal_form: null, date: null, shareholders: [{ name: "Sample Holder A", role: "shareholder", share_pct: 60, nationality: null, passport_no: null }] });
  [q] = call(owner, "GET", "questions").questions; assert.match(q.title, /Which client are these company papers for\?/);
  const next = call(owner, "POST", `questions/${q.id}/answer`, { option: 0 }).next;
  assert.match(next.title, /show owners holding 60% between them\. Is that everyone\?/);
  call(owner, "POST", `questions/${next.id}/answer`, { option: 1 });
  assert.ok(sql.all("SELECT title FROM tasks").some((t) => /Add the missing owners of Sample Twin Co/.test(t.title)));
});
