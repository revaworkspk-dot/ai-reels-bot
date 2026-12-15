// Admin > Import: CSV files (e.g. exported from Supabase) into clients, people, vault logins and other records. Invented "Sample" data only.
import { test } from "node:test";
import assert from "node:assert/strict";
import { world } from "./helper.mjs";
import { parseCsv, guessMapping, looksSecret, toDate } from "../src/modules/import.js";

const BK = { backup: "20261215T000000Z" };
const SECRETS = ["Sample-Pass-91!xyz", "SampleAnswerBlue", "4321", "SampleMemorableWord", "CUST-SAMPLE-777", "Other-Secret-Sample", "Rec-Sample-Secret"];
const go = (w, user, body, extra = BK) => w.raw(user, "POST", "data-import", { entity: "shortlist", ...body }, {}, extra).data;
const preview = (w, kind, text, more = {}) => go(w, w.owner, { op: "preview", kind, text, ...more }, {});
const commit = (w, kind, text, more = {}) => go(w, w.owner, { op: "commit", confirm: true, kind, text, ...more });

/** Every text value in every table of the database. */
function everyValue(sql) {
  const out = [];
  for (const { name } of sql.all("SELECT name FROM sqlite_master WHERE type = 'table'")) for (const r of sql.all(`SELECT * FROM "${name}"`)) for (const v of Object.values(r)) if (typeof v === "string") out.push([name, v]);
  return out;
}

test("CSV: quotes, commas, line breaks, doubled quotes, BOM, CRLF, semicolons, blank lines", () => {
  const t = '﻿id,name,notes\r\n1,"Sample, Co","He said ""hi""\nsecond line"\r\n\r\n2,Plain Sample,\r\n';
  const { headers, rows } = parseCsv(t);
  assert.deepEqual(headers, ["id", "name", "notes"]);
  assert.deepEqual(rows, [["1", "Sample, Co", 'He said "hi"\nsecond line'], ["2", "Plain Sample", ""]]);
  assert.deepEqual(parseCsv("a;b\n1;2").rows, [["1", "2"]]);
  assert.deepEqual(parseCsv("a,a,\n1,2,3").headers, ["a", "a (2)", "Column 3"]);
  assert.throws(() => parseCsv('a\n"open'), /cut off/);
});

test("dates and secret-looking headers", () => {
  assert.equal(toDate("2025-03-05 10:00:00+00"), "2025-03-05");
  assert.equal(toDate("05/03/2025"), "2025-03-05");
  assert.equal(toDate("5 Mar 2025"), "2025-03-05");
  assert.equal(toDate("31/02/2025"), undefined);
  for (const h of ["password", "Password", "pin", "security_answer_1", "otp_secret", "apiKey", "memorable_word"]) assert.ok(looksSecret(h), h);
  for (const h of ["security_question_1", "name", "shipping", "password_changed_at", "spinner"]) assert.ok(!looksSecret(h), h);
});

test("the guessed mapping, and secrets never guessed into notes", () => {
  const m = guessMapping("logins", ["id", "company_id", "bank", "url", "username", "password", "security_question_1", "security_answer_1", "pin", "created_at", "remarks", "branch"]);
  assert.deepEqual(m, { id: "source_id", company_id: "company_ref", bank: "provider", url: "url", username: "username", password: "password", security_question_1: "security_question",
    security_answer_1: "security_answer", pin: "pin", created_at: "skip", remarks: "notes", branch: "extra" });
  const c = guessMapping("clients", ["id", "company_name", "licence_number", "free_zone", "licence_expiry", "email", "portal_password"]);
  assert.equal(c.company_name, "name"); assert.equal(c.licence_number, "licence_no"); assert.equal(c.free_zone, "authority"); assert.equal(c.portal_password, "skip");
  assert.equal(guessMapping("other", ["title", "secret_code"]).secret_code, "secret");
});

test("fences: owners only; managers, staff, agents and the assistant are refused; commit needs the Worker's backup outside test mode", () => {
  const w = world(), csv = "name\nSample Co";
  w.refuses(403, () => go(w, w.person("Mona", { role: "manager" }), { op: "preview", kind: "clients", text: csv }));
  w.refuses(403, () => go(w, w.person("Sam"), { op: "preview", kind: "clients", text: csv }));
  w.refuses(403, () => w.raw(w.person("Rita", { role: "readonly" }), "GET", "data-import"));
  const live = world({ test: false });
  live.refuses(409, () => go(live, live.owner, { op: "commit", confirm: true, kind: "clients", text: csv }, {}));
  assert.equal(go(live, live.owner, { op: "commit", confirm: true, kind: "clients", text: csv }).import.backup_id, BK.backup);
  w.refuses(400, () => go(w, w.owner, { op: "commit", kind: "clients", text: csv })); // not confirmed
});

test("clients: preview saves nothing, matches existing clients, flags problems and duplicates; commit fills blanks and keeps extras in notes", () => {
  const w = world();
  const old = w.call(w.owner, "POST", "clients", { entity: "shortlist", name: "Sample Existing FZE", licence_no: "L-0001" }).record;
  const csv = "id,company_name,licence_number,free_zone,licence_expiry,email,owner_notes,pass\nu1,Sample Existing FZE,L 0001,Sample Zone,2027-01-31,a@example.com,likes tea,\nu2,Sample New LLC,,,31/12/2026,,,\nu3,,,,,,,\nu4,Sample New LLC,,,,,,\nu5,Sample Odd Date Co,,,next year,,,";
  const before = w.sql.all("SELECT COUNT(*) AS n FROM clients")[0].n;
  const p = preview(w, "clients", csv);
  assert.equal(w.sql.all("SELECT COUNT(*) AS n FROM clients")[0].n, before, "a preview saves nothing");
  assert.deepEqual(p.rows.map((r) => r.status), ["match", "new", "problem", "duplicate", "new"]);
  assert.equal(p.rows[0].match.id, old.id); assert.equal(p.mapping.pass, "skip");
  const r = commit(w, "clients", csv, { label: "companies" });
  assert.equal(r.import.counts.created, 2); assert.equal(r.import.counts.matched, 1); assert.equal(r.import.counts.problems, 1); assert.equal(r.import.counts.duplicates, 1);
  const filled = w.sql.all("SELECT * FROM clients WHERE id = ?", old.id)[0];
  assert.equal(filled.authority, "Sample Zone"); assert.equal(filled.licence_expiry, "2027-01-31"); assert.match(filled.notes, /owner_notes: likes tea/);
  assert.equal(w.sql.all("SELECT licence_expiry FROM clients WHERE name = 'Sample New LLC'")[0].licence_expiry, "2026-12-31");
  assert.match(w.sql.all("SELECT notes FROM clients WHERE name = 'Sample Odd Date Co'")[0].notes, /licence_expiry: next year/);
  assert.equal(preview(w, "clients", csv).rows[1].status, "match", "a second run finds what the first one made");
  const ev = w.sql.all("SELECT after FROM events WHERE resource = 'imports' AND action = 'import'")[0];
  assert.deepEqual(Object.keys(JSON.parse(ev.after)).sort(), Object.keys(JSON.parse(ev.after)).filter((k) => k === "kind" || k === "backup" || typeof JSON.parse(ev.after)[k] === "number").sort(), "the summary holds counts only");
});

test("people: matched by passport, linked to companies by Supabase id, no duplicates", () => {
  const w = world();
  commit(w, "clients", "id,name\nc-1,Sample Holding FZE\nc-2,Sample Trading LLC");
  const ind = w.call(w.owner, "POST", "individuals", { entity: "shortlist", name: "Sample Person One", passport_no: "P0000001" }).record;
  const csv = "id,first_name,last_name,company_id,role,share,passport_number,passport_expiry,phone\np1,Sample,Person One,c-1,Shareholder,60,P 0000001,2030-01-01,+971500000001\np2,Sample,Person Two,c-2,Manager,,,,\np3,Sample,Person Three,c-9,,,,,";
  const p = preview(w, "people", csv);
  assert.deepEqual(p.rows.map((r) => r.status), ["match", "new", "problem"]);
  assert.equal(p.rows[0].company, "Sample Holding FZE");
  const r = commit(w, "people", csv);
  assert.equal(r.import.counts.matched, 1); assert.equal(r.import.counts.created, 1); assert.equal(r.import.counts.linked, 2);
  assert.equal(w.sql.all("SELECT COUNT(*) AS n FROM individuals")[0].n, 2);
  const link = w.sql.all("SELECT * FROM client_people WHERE individual_id = ?", ind.id)[0];
  assert.equal(link.share_pct, 60); assert.equal(JSON.parse(link.roles)[0], "shareholder");
  assert.equal(w.sql.all("SELECT phone, passport_expiry FROM individuals WHERE id = ?", ind.id)[0].phone, "+971500000001");
  const again = commit(w, "people", csv);
  assert.equal(again.import.counts.linked, 0); assert.equal(w.sql.all("SELECT COUNT(*) AS n FROM individuals")[0].n, 2);
});

test("vault logins: sealed on the way in, linked to the client, sign-in steps kept; no secret in any table, history, summary or preview", () => {
  const w = world();
  commit(w, "clients", "id,name\nc-1,Sample Holding FZE");
  const csv = ["id,company_id,company,bank,url,username,password,security_question_1,security_answer_1,pin,customer_number,otp_mobile,remarks,branch",
    `l1,c-1,,Sample Bank,www.samplebank.example,sample.user,${SECRETS[0]},First pet?,${SECRETS[1]},${SECRETS[2]},${SECRETS[4]},+971500000009,main account,Sample branch`,
    `l2,,,Sample Portal,https://portal.example,ops@example.com,${SECRETS[3]},,,,,,,`,
    `l3,,Sample Missing Co,Sample Bank,,someone,${SECRETS[5]},,,,,,,`].join("\n");
  const p = preview(w, "logins", csv);
  assert.deepEqual(p.rows.map((r) => r.status), ["new", "new", "problem"]);
  assert.equal(p.columns.find((c) => c.header === "password").example, "(hidden)");
  const shown = JSON.stringify(p); for (const s of SECRETS) assert.ok(!shown.includes(s), "no secret in the preview");
  const r = commit(w, "logins", csv);
  assert.equal(r.import.counts.logins, 2); assert.equal(r.import.counts.sealed, 5); assert.equal(r.import.counts.problems, 1);
  for (const s of SECRETS) assert.ok(!JSON.stringify(r).includes(s), "no secret in the answer");
  const it = w.sql.all("SELECT * FROM vault_items WHERE username = 'sample.user'")[0];
  assert.equal(it.client_name, "Sample Holding FZE"); assert.equal(it.url, "https://www.samplebank.example"); assert.equal(it.provider, "Sample Bank");
  assert.match(it.notes, /branch: Sample branch/); assert.match(it.notes, /main account/);
  const steps = w.sql.all("SELECT kind, detail, secret FROM vault_factors WHERE item_id = ? ORDER BY id", it.id);
  assert.deepEqual(steps.map((s) => s.kind), ["security_question", "pin", "account_id", "otp_sms"]);
  assert.equal(steps[0].detail, "First pet?");
  for (const [table, v] of everyValue(w.sql)) for (const s of SECRETS) assert.ok(!v.includes(s), `a secret was found in ${table}`);
  assert.equal(w.call(w.owner, "POST", `vault-items/${it.id}/reveal`, {}).secret, SECRETS[0], "and it opens again for an owner");
  const f = w.sql.all("SELECT id FROM vault_factors WHERE item_id = ? AND kind = 'security_question'", it.id)[0];
  assert.equal(w.call(w.owner, "POST", `vault-factors/${f.id}/reveal`, {}).secret, SECRETS[1]);
  assert.equal(preview(w, "logins", csv).rows[0].status, "duplicate", "already in the Vault: not added twice");
  // add missing companies on request
  const r2 = commit(w, "logins", csv, { options: { add_missing_companies: true } });
  assert.equal(r2.import.counts.companies_added, 1); assert.equal(r2.import.counts.logins, 1);
});

test("other records: extra columns kept, secret columns sealed into a Vault note, refusing secrets in plain fields", () => {
  const w = world();
  w.refuses(400, () => preview(w, "other", "title,pin_code\nSample,1", { mapping: { pin_code: "extra" } }));
  const r = commit(w, "other", `title,trade_portal,portal_secret\nSample Record,Sample value,${SECRETS[6]}`, { label: "Sample table" });
  assert.equal(r.import.counts.records, 1); assert.equal(r.import.counts.sealed, 1);
  const rec = w.call(w.owner, "GET", "data-import/records").records[0];
  assert.equal(rec.data.trade_portal, "Sample value"); assert.ok(rec.vault_item_id);
  for (const [table, v] of everyValue(w.sql)) assert.ok(!v.includes(SECRETS[6]), `a secret was found in ${table}`);
  assert.equal(w.call(w.owner, "POST", `vault-items/${rec.vault_item_id}/reveal`, {}).secret, `portal_secret: ${SECRETS[6]}`);
});

test("undo: removes what the import made, empties what it filled, keeps what was changed since", () => {
  const w = world();
  const old = w.call(w.owner, "POST", "clients", { entity: "shortlist", name: "Sample Existing FZE" }).record;
  const a = commit(w, "clients", "id,name,email\nc-1,Sample Existing FZE,x@example.com\nc-2,Sample Gone LLC,\nc-3,Sample Kept LLC,");
  const b = commit(w, "logins", `id,company_id,title,password\nl1,c-2,Sample login,${SECRETS[0]}`);
  commit(w, "people", "name,company_id\nSample Person,c-2");
  const kept = w.sql.all("SELECT id FROM clients WHERE name = 'Sample Kept LLC'")[0];
  w.call(w.owner, "PATCH", `clients/${kept.id}`, { phone: "+971" }); // changed since the import
  const ub = w.call(w.owner, "POST", `data-import/${b.import.id}/undo`, {});
  assert.equal(ub.removed, 1); assert.equal(w.sql.all("SELECT COUNT(*) AS n FROM vault_items")[0].n, 0);
  w.refuses(409, () => w.call(w.owner, "POST", `data-import/${b.import.id}/undo`, {}));
  const ua = w.call(w.owner, "POST", `data-import/${a.import.id}/undo`, {});
  assert.equal(w.sql.all("SELECT email FROM clients WHERE id = ?", old.id)[0].email, null, "the filled email is emptied again");
  assert.ok(w.sql.all("SELECT id FROM clients WHERE name = 'Sample Kept LLC'").length, "changed since: kept");
  assert.ok(w.sql.all("SELECT id FROM clients WHERE name = 'Sample Gone LLC'").length, "still has a person from another import: kept");
  assert.ok(ua.kept_changed >= 1 && ua.kept_in_use >= 1);
  assert.equal(w.call(w.owner, "GET", "data-import").imports.find((i) => i.id === a.import.id).status, "undone");
});

test("the assistant cannot reach the import", async () => {
  const w = world();
  const { runAssistant } = await import("../src/jobs.js");
  let answered = 0;
  const ai = { complete: async () => (++answered === 1 ? { content: [{ type: "tool_use", id: "t1", name: "desk_api", input: { method: "POST", path: "/api/data-import", body: JSON.stringify({ op: "preview", kind: "clients", text: "name\nX" }) } }], stop_reason: "tool_use", usage: {} }
    : { content: [{ type: "text", text: "ok" }], stop_reason: "end_turn", usage: {} }) };
  const out = await runAssistant({ tx: (fn) => fn(w.sql), ai, userOf: () => w.owner, history: [], text: "import this", files: [], opts: w.opts }).catch((e) => ({ error: e.message }));
  assert.ok(!w.sql.all("SELECT 1 FROM imports").length);
  assert.ok(out);
});

test("people: shares that would pass 100% are left out with a note, and the person is still linked", () => {
  const w = world();
  commit(w, "clients", "id,name\nc-1,Sample Holding FZE");
  const csv = "name,company_id,share\nSample Owner A,c-1,100\nSample Owner B,c-1,100";
  const p = preview(w, "people", csv);
  assert.deepEqual(p.rows.map((r) => r.status), ["new", "new"]); assert.match(p.rows[1].notes.join(" "), /left out/);
  const r = commit(w, "people", csv);
  assert.equal(r.failures.length, 0); assert.equal(r.import.counts.linked, 2);
  const b = w.sql.all("SELECT share_pct, notes FROM client_people WHERE name = 'Sample Owner B'")[0];
  assert.equal(b.share_pct, null); assert.match(b.notes, /100%/);
  const again = commit(w, "people", "name,company_id,share\nSample Owner A,c-1,100\nSample Owner C,c-1,100");
  assert.equal(again.failures.length, 0); assert.equal(again.import.counts.linked, 1, "the one already linked is not counted again");
});

test("vault logins kept as a list in one cell (Supabase json): one Vault login each, questions sealed, scrambled passwords stopped", () => {
  const w = world();
  commit(w, "clients", "id,name\nc-1,Sample Holding FZE");
  const q = (o) => `"${JSON.stringify(o).replace(/"/g, '""')}"`;
  const sets = q([{ label: "Admin", username: "sample.admin", password: "Sample-Set-Pass-1" }, { label: null, username: "sample.ops", password: "Sample-Set-Pass-2", note: "front desk" }]);
  const qs = q([{ question: "Sample city?", answer: "Sample-Answer-City" }]);
  const csv = `id,company_id,entity_name,portal_url,login_sets,secret_questions,notes,created_at\nl1,c-1,Sample Zone,https://portal.sample.example/,${sets},${qs},OTP to the office phone,2026-01-01`;
  const p = preview(w, "logins", csv);
  assert.equal(p.mapping.login_sets, "login_sets"); assert.equal(p.mapping.secret_questions, "secret_questions"); assert.equal(p.mapping.entity_name, "provider");
  assert.equal(p.rows[0].status, "new"); assert.equal(p.rows[0].sealed, 4);
  for (const s of ["Sample-Set-Pass-1", "Sample-Set-Pass-2", "Sample-Answer-City"]) assert.ok(!JSON.stringify(p).includes(s));
  const r = commit(w, "logins", csv);
  assert.equal(r.import.counts.logins, 2); assert.equal(r.import.counts.sealed, 4);
  const items = w.sql.all("SELECT * FROM vault_items ORDER BY id");
  assert.deepEqual(items.map((i) => i.username), ["sample.admin", "sample.ops"]);
  assert.equal(items[0].client_name, "Sample Holding FZE"); assert.equal(items[0].provider, "Sample Zone");
  assert.match(items[1].notes, /note: front desk/);
  assert.equal(w.call(w.owner, "POST", `vault-items/${items[1].id}/reveal`, {}).secret, "Sample-Set-Pass-2");
  const f = w.sql.all("SELECT id, detail FROM vault_factors WHERE item_id = ? AND kind = 'security_question'", items[0].id)[0];
  assert.equal(f.detail, "Sample city?"); assert.equal(w.call(w.owner, "POST", `vault-factors/${f.id}/reveal`, {}).secret, "Sample-Answer-City");
  for (const [table, v] of everyValue(w.sql)) for (const s of ["Sample-Set-Pass-1", "Sample-Set-Pass-2", "Sample-Answer-City"]) assert.ok(!v.includes(s), `a secret was found in ${table}`);
  assert.equal(preview(w, "logins", csv).rows[0].status, "duplicate");
  const enc = q([{ label: null, username: "sample.x", encrypted_password: "U2FsdGVkX19sampleSampleSampleSampleSample" }]);
  const pe = preview(w, "logins", `id,company_id,login_sets\nl2,c-1,${enc}`);
  assert.equal(pe.rows[0].status, "problem"); assert.match(pe.rows[0].problems.join(" "), /encrypted/);
});
