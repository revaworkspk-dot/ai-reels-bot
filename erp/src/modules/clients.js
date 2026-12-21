// Clients: the register of every company and person the firms look after, the people behind each one, the KYC file,
// the documents and dates that expire, delivery checklists, the partners used along the way, and the private page a
// client uses to send documents. Dropped documents (licence, passport, visa, Emirates ID, tenancy, MOA) file themselves here.
import { makeKit, houseUser } from "../core.js"; // used only inside onDeal, so the hand-over proposal is filed by the Desk, not by whoever closed the sale

const FIRM = { shortlist: "Shortlist", atc: "Africa Trade Connect", loosegravel360: "LooseGravel360", brickandmortarglobal: "Brick & Mortar Global" };
const STATUSES = ["prospect", "onboarding", "active", "dormant", "closed"];
const LIVE = ["onboarding", "active"];
const ROLES = ["shareholder", "manager", "director", "signatory", "employee", "dependant", "individual", "other"];
const PARTNER_KINDS = ["free-zone", "mainland-authority", "bank", "pro-agent", "typing-centre", "auditor", "insurer", "translator", "other"];
/** What a client can be asked for. Keys that are also intake types are ticked off when the AI recognises the document. */
const DOCS = {
  passport: { label: "Passport copy of every owner and manager", hint: "The photo page, in colour, all four corners visible." },
  photo: { label: "Passport-size photo", hint: "White background, taken recently." },
  emirates_id: { label: "Emirates ID", hint: "Front and back, if you have one." },
  visa: { label: "UAE residence visa", hint: "The visa page or the e-visa, if you have one." },
  proof_address: { label: "Proof of home address", hint: "A utility bill or bank letter from the last three months." },
  trade_licence: { label: "Trade licence", hint: "The current licence, every page." },
  incorporation: { label: "Memorandum or articles of association", hint: "The signed version, every page." },
  tenancy: { label: "Tenancy contract or Ejari", hint: "The current office lease or flexi-desk agreement." },
  other: { label: "Something else", hint: "Any other document we asked you for." },
};
const READ = ["passport", "emirates_id", "visa", "trade_licence", "incorporation", "tenancy"]; // document keys the AI reader recognises
const KYC_CHECKS = { identity: "Identity documents seen and checked", address: "Proof of address", owners: "Beneficial owners identified", sanctions: "Sanctions lists screened",
  pep: "Politically exposed person check", funds: "Source of funds understood", media: "Adverse media search" };
const REVIEW_DAYS = { low: 1095, medium: 730, high: 365 };
// kind of dated item, the column that holds the date, the words used in the title, the column that holds its reference
const CLIENT_DATES = [["licence", "licence_expiry", "Trade licence", "licence_no"], ["establishment-card", "establishment_expiry", "Establishment card", "establishment_card"], ["tenancy", "tenancy_expiry", "Tenancy", "tenancy_ref"]];
const PERSON_DATES = [["passport", "passport_expiry", "Passport", "passport_no"], ["visa", "visa_expiry", "Residence visa", "visa_no"], ["emirates-id", "emirates_id_expiry", "Emirates ID", "emirates_id"]];
const PLAYBOOKS = {
  setup: { entity: "shortlist", name: "New company setup", about: "From signed engagement to handover: licence, establishment card, visas, bank account.", steps: [
    ["Open the client file and send the document upload link", 0, "Account manager"], ["Collect passports, photos and proof of address", 2, "Account manager"], ["Complete KYC and risk rating", 3, "Compliance"],
    ["Reserve the trade name and get activity approval", 5, "PRO"], ["Sign the memorandum and lease or flexi-desk agreement", 8, "PRO"], ["Pay authority fees and collect the licence", 12, "PRO"],
    ["Apply for the establishment card", 14, "PRO"], ["Start visa processing for owners", 16, "PRO"], ["Book the bank account opening meeting", 18, "Account manager"],
    ["Hand over the company file and renewal calendar", 30, "Account manager"]] },
  visa: { entity: "shortlist", name: "Residence visa", about: "One person's residence visa from entry permit to Emirates ID.", steps: [
    ["Collect passport, photo and current visa status", 0, "Account manager"], ["Apply for the entry permit", 2, "PRO"], ["Change of status or entry stamp", 6, "PRO"],
    ["Medical fitness test", 8, "PRO"], ["Emirates ID biometrics", 9, "PRO"], ["Visa stamping or e-residence issued", 14, "PRO"], ["Deliver Emirates ID and file copies", 20, "Account manager"]] },
  renewal: { entity: "shortlist", name: "Licence renewal", about: "Yearly trade licence renewal, started about 60 days before expiry.", steps: [
    ["Confirm with the client that they want to renew, and any changes", 0, "Account manager"], ["Check the tenancy or Ejari covers the new licence year", 3, "PRO"], ["Send the renewal fee note", 5, "Accounts"],
    ["Submit the renewal with the authority", 10, "PRO"], ["Collect the renewed licence and update the client file", 15, "PRO"], ["Renew the establishment card if it is due", 18, "PRO"]] },
  "trade-onboarding": { entity: "atc", name: "Trade client onboarding", about: "From a signed introducer agreement to the first introduction.", steps: [
    ["Open the client file and send the document upload link", 0, "Account manager"], ["Collect company documents and complete KYC", 3, "Compliance"], ["Confirm the trade need in writing", 5, "Account manager"],
    ["Introduce the client to the matching partner", 8, "Account manager"], ["Follow up after the introduction", 15, "Account manager"]] },
};

const key = (s) => String(s ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
const norm = (s) => String(s ?? "").toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, " ").trim();
/** A company name without its legal ending, so "Sample Trading L.L.C" and "Sample Trading LLC" are the same. */
const firmName = (s) => norm(s).replace(/\b(l l c|llc|fz|fze|fzc|fzco|f z e|f z c|ltd|limited|est|establishment|inc|plc|co)\b/g, " ").replace(/\s+/g, " ").trim();
function sameName(a, b) {
  const x = norm(a).split(" ").filter(Boolean), y = norm(b).split(" ").filter(Boolean);
  if (!x.length || !y.length) return false;
  const [few, many] = x.length <= y.length ? [x, y] : [y, x];
  return few.every((w) => many.includes(w)) && (few.length >= 2 || many.length === 1);
}
const clientGo = (c) => ({ label: c.name, go: `#/clients/Clients?id=${c.id}` });
const personGo = (i) => ({ label: i.name, go: `#/clients/People?id=${i.id}` });
/** A person's own details: kept once on `individuals` and copied onto each of their company roles in `client_people`. */
const IDENT = ["name", "nationality", "dob", "passport_no", "passport_expiry", "emirates_id", "emirates_id_expiry", "visa_no", "visa_expiry", "email", "phone", "pep"];
/** More of what ID documents say, kept on the person only. */
const MORE = { sex: "TEXT", place_of_birth: "TEXT", father_name: "TEXT", national_no: "TEXT", passport_issue: "TEXT", passport_country: "TEXT", passport_place: "TEXT", emirates_id_issue: "TEXT",
  emirates_id_card: "TEXT", visa_issue: "TEXT", visa_place: "TEXT", visa_type: "TEXT", uid_no: "TEXT", occupation: "TEXT", sponsor: "TEXT" };
const PERSON_FIELDS = [...IDENT, ...Object.keys(MORE)];
const rolesOf = (p) => (jsonList(p.roles) || (p.role ? [p.role] : [])).filter((r) => ROLES.includes(r));
/** The same person on this entity's register: by passport, Emirates ID or visa number first, then by exactly the same name. */
function findIndividuals(kit, entity, { passport_no, emirates_id, visa_no, name } = {}) {
  const all = kit.sql.all("SELECT * FROM individuals WHERE entity = ?", entity);
  const byId = all.filter((i) => [["passport_no", passport_no], ["emirates_id", emirates_id], ["visa_no", visa_no]].some(([k, v]) => key(v) && key(i[k]) === key(v)));
  if (byId.length) return byId;
  const n = norm(name); return n ? all.filter((i) => norm(i.name) === n) : [];
}
/** Copies a person's details onto every company role they hold (so lists, documents and dates read the same values everywhere). */
const mirror = (kit, ind) => kit.sql.run(`UPDATE client_people SET ${IDENT.map((f) => `${f} = ?`).join(", ")} WHERE individual_id = ?`, ...IDENT.map((f) => (f === "pep" ? ind.pep || 0 : ind[f] ?? null)), ind.id);
/** Who ultimately owns a company: shares followed through company shareholders, layer by layer (UAE beneficial-owner rules: 25% or more). */
function beneficialOwners(kit, clientId) {
  const out = new Map();
  const walk = (cid, factor, seen, path) => {
    if (seen.has(cid) || factor < 1e-6) return;
    const next = new Set(seen).add(cid);
    for (const p of kit.sql.all("SELECT * FROM client_people WHERE client_id = ? AND share_pct > 0 AND (end_date IS NULL OR end_date >= ?)", cid, kit.today)) {
      const f = factor * p.share_pct / 100;
      if (p.holder_client_id) walk(p.holder_client_id, f, next, [...path, p.name]);
      else { const k = p.individual_id || `row${p.id}`, o = out.get(k) || { individual_id: p.individual_id, name: p.name, pct: 0, through: [] };
        o.pct += f * 100; if (path.length) o.through.push(path.join(" > ")); out.set(k, o); }
    }
  };
  walk(+clientId, 1, new Set(), []);
  return [...out.values()].map((o) => ({ ...o, pct: kit.round2(o.pct), owner: o.pct >= 24.995 })).sort((a, b) => b.pct - a.pct);
}
const cleanDocs = (v) => [...new Set((Array.isArray(v) ? v : String(v ?? "").split(",")).map((k) => String(k).trim()).filter((k) => DOCS[k] && k !== "other"))];
const defaultDocs = (c) => c.type === "individual" ? ["passport", "photo"] : c.status === "active" ? ["trade_licence", "incorporation", "tenancy", "passport"] : ["passport", "photo", "proof_address"];
const jsonList = (v) => { try { const a = typeof v === "string" ? JSON.parse(v) : v; return Array.isArray(a) ? a : null; } catch { return null; } };
const requiredDocs = (c) => jsonList(c.required_docs) || defaultDocs(c);
const daysLeft = (kit, date) => Math.round((Date.parse(date) - Date.parse(kit.today)) / 864e5);
const marks = (list) => list.map(() => "?").join(",") || "''";

/** Keep one active dated item per (record, kind) in step with the date on the record. */
function track(kit, { entity, kind, title, expires, ref_type, ref_id, authority, reference }) {
  const cur = kit.sql.all("SELECT * FROM dated_items WHERE ref_type = ? AND ref_id = ? AND kind = ? AND status = 'active' ORDER BY id DESC LIMIT 1", ref_type, ref_id, kind)[0];
  if (!expires) { if (cur) kit.update("dated-items", cur.id, { status: "closed" }); return; }
  if (!cur) return void kit.create("dated-items", { entity, kind, title, expires, ref_type, ref_id, authority, reference });
  if (cur.expires !== expires || cur.title !== title || (cur.reference || null) !== (reference || null)) kit.update("dated-items", cur.id, { expires, title, authority: authority ?? "", reference: reference ?? "" });
}
const closeDates = (kit, ref_type, ref_id) => kit.sql.run("UPDATE dated_items SET status = 'closed', updated_at = ? WHERE ref_type = ? AND ref_id = ? AND status = 'active'", kit.now(), ref_type, ref_id);
function clientRow(kit, id, entity) {
  const c = kit.sql.all("SELECT * FROM clients WHERE id = ?", +id)[0];
  if (!c || !kit.mine.includes(c.entity) || (entity && c.entity !== entity)) kit.fail(404, "That client is not there any more");
  return c;
}
/** Document keys already on a client's file: what the AI recognised, plus what the client said a file was while it is unread or unrecognised. */
function onFile(kit, c) {
  const got = new Set();
  for (const f of kit.sql.all(`SELECT f.kind, u.doc FROM files f LEFT JOIN client_uploads u ON u.file_id = f.id WHERE (f.ref_type = 'client' AND f.ref_id = ?) OR u.client_id = ?
      OR (f.ref_type = 'individual' AND f.ref_id IN (SELECT individual_id FROM client_people WHERE client_id = ? AND individual_id IS NOT NULL))`, c.id, c.id, c.id)) {
    if (READ.includes(f.kind)) got.add(f.kind);
    if (f.doc && (!READ.includes(f.doc) || !f.kind || f.kind === "other" || f.kind === f.doc)) got.add(f.doc);
  }
  return got;
}
const checklist = (kit, c, keys = requiredDocs(c)) => { const got = onFile(kit, c); return keys.map((k) => ({ key: k, label: DOCS[k].label, hint: DOCS[k].hint, done: k !== "other" && got.has(k) })); };
const missingDocs = (kit, c) => checklist(kit, c).filter((d) => !d.done);
function ensurePlaybooks(kit, entities) {
  const made = [];
  for (const pb of Object.values(PLAYBOOKS)) {
    if (!entities.includes(pb.entity) || kit.sql.all("SELECT 1 FROM playbooks WHERE entity = ? AND name = ?", pb.entity, pb.name).length) continue;
    made.push(kit.create("playbooks", { entity: pb.entity, name: pb.name, about: pb.about, area: "clients", active: 1, steps: pb.steps.map(([title, offset_days, role]) => ({ title, offset_days, role })) }));
  }
  return made;
}
const playbookFor = (kit, which) => { const pb = PLAYBOOKS[which]; ensurePlaybooks(kit, [pb.entity]); return kit.sql.all("SELECT * FROM playbooks WHERE entity = ? AND name = ?", pb.entity, pb.name)[0]; };
/** Client-linked dates that run out by `until`, with the client (and person) each belongs to. */
function renewalRows(kit, until, entities) {
  return kit.sql.all(`SELECT d.id, d.entity, d.kind, d.title, d.expires, d.reference, d.ref_type, d.ref_id, COALESCE(c.id, pc.id, ic.id) AS client_id, COALESCE(c.name, pc.name, ic.name) AS client_name,
    COALESCE(c.owner_id, pc.owner_id, ic.owner_id) AS owner_id, COALESCE(p.name, i.name) AS person_name, i.id AS individual_id FROM dated_items d
    LEFT JOIN clients c ON d.ref_type = 'client' AND c.id = d.ref_id LEFT JOIN client_people p ON d.ref_type = 'client_person' AND p.id = d.ref_id LEFT JOIN clients pc ON pc.id = p.client_id
    LEFT JOIN individuals i ON d.ref_type = 'individual' AND i.id = d.ref_id
    LEFT JOIN clients ic ON ic.id = (SELECT MIN(x.client_id) FROM client_people x JOIN clients xc ON xc.id = x.client_id WHERE x.individual_id = i.id AND xc.status <> 'closed')
    WHERE d.status = 'active' AND d.ref_type IN ('client', 'client_person', 'individual') AND d.expires <= ? AND d.entity IN (${marks(entities)}) AND COALESCE(c.status, pc.status, ic.status) <> 'closed' ORDER BY d.expires, d.id`, until, ...entities)
    .map((r) => ({ ...r, days_left: daysLeft(kit, r.expires) }));
}

// ---------- reading documents ----------
const LOW = 0.6; // below this the AI's reading is not trusted to change the register
const str = { type: ["string", "null"] }, num = { type: ["number", "null"] };
const fileClient = (kit, file, entity) => (file.ref_type === "client" && file.ref_id && kit.sql.all("SELECT * FROM clients WHERE id = ? AND entity = ?", file.ref_id, entity)[0]) || null;
function findClients(kit, entity, { licence_no, names = [] }) {
  const all = kit.sql.all("SELECT * FROM clients WHERE entity = ?", entity), lic = key(licence_no);
  const byNo = lic ? all.filter((c) => key(c.licence_no) === lic) : [];
  if (byNo.length) return byNo;
  const ns = names.map(firmName).filter(Boolean);
  return all.filter((c) => ns.includes(firmName(c.name)) || (c.trade_name && ns.includes(firmName(c.trade_name))));
}
/** What to change on a record: a document at least as new as what is on file replaces values; an older one only fills gaps. `fill` never replaces. */
function merged(cur, inc, expiry, fill = {}) {
  const newer = !cur[expiry] || (inc[expiry] && inc[expiry] >= cur[expiry]), set = {}, blank = (v) => v == null || v === "";
  for (const [k, v] of Object.entries(inc)) if (!blank(v) && String(cur[k] ?? "") !== String(v) && (newer || blank(cur[k]))) set[k] = v;
  for (const [k, v] of Object.entries(fill)) if (!blank(v) && blank(cur[k])) set[k] = v;
  return set;
}
const companiesOf = (kit, iid) => kit.sql.all("SELECT c.name FROM client_people p JOIN clients c ON c.id = p.client_id WHERE p.individual_id = ? ORDER BY c.name", iid).map((r) => r.name).join(", ");
/** A question about which client a company document belongs to. */
const whichClient = (title, list) => ({ title, options: [...list.map((c) => ({ label: `${c.name}${c.licence_no ? ` (${c.licence_no})` : ""}`, hint: { client_id: c.id } })), { label: "A new client", hint: { new: true } }] });
/** A reading that was not clear enough: ask whether to file it as read (answering re-runs it as checked by a person). */
const readingQuestion = (what) => ({ title: `Is this reading of the ${what} right? Open the document to compare.`, options: [{ label: "Yes, file it as read", hint: { checked: true } }] });
const unsure = (summary, c) => ({ review: true, summary, ...(c ? { ref_type: "client", ref_id: c.id, links: [clientGo(c)] } : {}) });

/** A personal document (passport, visa, Emirates ID): update the one record for that person (every company they are on sees it),
 *  link them to the client the file came with, or open a new individual client file when nobody matches. */
function filePerson(kit, { file, entity, confidence, hint }, doc) {
  if (!doc.name) kit.fail(400, "No name could be read");
  let client = fileClient(kit, file, entity);
  if (!client && doc.sponsor) { const m = findClients(kit, entity, { names: [doc.sponsor] }); if (m.length === 1) client = m[0]; }
  const ids = Object.fromEntries(doc.ids), identity = Object.fromEntries(Object.entries({ ...doc.fill, ...doc.inc }).filter(([k]) => IDENT.includes(k)));
  const only = (o) => Object.fromEntries(Object.entries(o || {}).filter(([k, v]) => PERSON_FIELDS.includes(k) && v != null && v !== ""));
  let found = hint?.individual_id ? kit.sql.all("SELECT * FROM individuals WHERE id = ? AND entity = ?", +hint.individual_id, entity) : hint?.new ? [] : findIndividuals(kit, entity, { ...ids, name: doc.name });
  if (!found.length && client && !hint?.new) { // the old, looser match, among the people already on this client's file
    const pool = kit.sql.all("SELECT i.* FROM individuals i JOIN client_people p ON p.individual_id = i.id WHERE p.client_id = ?", client.id);
    found = pool.filter((i) => sameName(i.name, doc.name));
  }
  if (found.length > 1) return { ...unsure(`Read a ${doc.what} for ${doc.name}, but ${found.length} people on the register match.`, client),
    question: { title: `Whose ${doc.what} is this? It reads "${doc.name}".`, options: [...found.map((i) => ({ label: `${i.name}${companiesOf(kit, i.id) ? ` (${companiesOf(kit, i.id)})` : ""}`, hint: { individual_id: i.id } })), { label: "Someone new", hint: { new: true } }] } };
  const ind = found[0], links = ind ? kit.sql.all("SELECT * FROM client_people WHERE individual_id = ?", ind.id) : [];
  if (confidence != null && confidence < LOW) return { ...unsure(`This looks like a ${doc.what} for ${doc.name}, but the reading was not clear enough to change the register.`, client || (links[0] && clientRow(kit, links[0].client_id))), question: readingQuestion(doc.what) };
  const expires = doc.inc[doc.expiry] || null, until = expires ? `, valid to ${expires}` : "";
  if (ind) {
    const set = merged(ind, only(doc.inc), doc.expiry, only(doc.fill));
    if (Object.keys(set).length) kit.update("individuals", ind.id, set);
    if (client && !links.some((l) => l.client_id === client.id)) kit.create("client-people", { client_id: client.id, individual_id: ind.id, role: doc.role || "other", position: doc.fill?.position });
    else if (doc.fill?.position) for (const l of links.filter((l) => !l.position && (!client || l.client_id === client.id))) kit.update("client-people", l.id, { position: doc.fill.position });
    client ??= links[0] ? clientRow(kit, links[0].client_id) : null;
    const many = new Set([...links.map((l) => l.client_id), client?.id].filter(Boolean)).size;
    return { summary: `Updated ${ind.name}${many > 1 ? ` (on ${many} companies)` : client ? ` (${client.name})` : ""} from the ${doc.what}${until}.`, ref_type: "individual", ref_id: ind.id, expires,
      links: [personGo(ind), ...(client ? [clientGo(client)] : [])] };
  }
  const fresh = !client;
  if (fresh) client = kit.create("clients", { entity, type: "individual", name: doc.name, status: "prospect", country: doc.fill?.nationality });
  const link = kit.create("client-people", { client_id: client.id, name: doc.name, role: fresh ? "individual" : doc.role || "other", position: doc.fill?.position, ...identity });
  const extra = Object.fromEntries(Object.entries({ ...only(doc.fill), ...only(doc.inc) }).filter(([k]) => !IDENT.includes(k)));
  if (Object.keys(extra).length) kit.update("individuals", link.individual_id, extra);
  return { summary: fresh ? `No client matched, so a new individual client file was opened for ${doc.name} from the ${doc.what}${until}. Check it does not belong to an existing client.`
    : `Added ${doc.name} to ${client.name} from the ${doc.what}${until}.`, ref_type: "individual", ref_id: link.individual_id, expires, review: fresh, links: [personGo({ id: link.individual_id, name: doc.name }), clientGo(client)] };
}

/** The people a licence (or company papers) list: each becomes or updates one role entry on the client, with all their roles and their share.
 *  Shares that would pass 100% are left out and flagged. Returns { text, review, links }. */
function recordPeople(kit, c, list) {
  const people = (Array.isArray(list) ? list : []).filter((h) => h?.name && String(h.name).trim());
  if (!people.length) return { text: "", review: false, links: [] };
  const rows = kit.sql.all("SELECT * FROM client_people WHERE client_id = ? AND holder_client_id IS NULL", c.id);
  const plan = people.map((h) => { const ind = findIndividuals(kit, c.entity, { name: h.name })[0];
    return { h, pct: h.share_pct == null ? null : kit.round2(h.share_pct), roles: [...new Set((h.roles || []).filter((r) => ROLES.includes(r)))], p: rows.find((p) => (ind && p.individual_id === ind.id) || sameName(p.name, h.name)) }; });
  const total = kit.round2(plan.reduce((t, x) => t + (x.pct || 0), 0)), sharesOk = total <= 100.01;
  if (sharesOk) for (const { p, pct } of plan) if (p && pct != null && p.share_pct != null && p.share_pct !== pct) kit.update("client-people", p.id, { share_pct: null }); // clear first, so moving shares never passes 100% on the way
  const links = [];
  for (const { h, p, pct, roles } of plan) {
    const want = roles.length ? roles : pct ? ["shareholder"] : ["other"];
    const body = { ...(sharesOk && pct != null ? { share_pct: pct } : {}), ...(h.nationality ? { nationality: h.nationality } : {}) };
    const rec = p ? kit.update("client-people", p.id, { ...body, roles: [...new Set([...rolesOf(p).filter((r) => r !== "other"), ...want])] })
      : kit.create("client-people", { client_id: c.id, name: String(h.name).trim(), roles: want, ...body });
    if (rec.individual_id) links.push(personGo({ id: rec.individual_id, name: rec.name }));
  }
  return { text: ` People listed: ${plan.map((x) => `${x.h.name} (${(x.roles.length ? x.roles : ["shareholder"]).join(", ")}${x.pct != null ? `, ${x.pct}%` : ""})`).join("; ")}.${sharesOk ? "" : ` The shares add up to ${total}%, so they were not recorded: check them.`}`,
    review: !sharesOk, links };
}

const INTAKE = {
  trade_licence: { label: "Trade licence", hint: "A UAE trade, commercial or professional licence from a free zone or mainland authority. Opens or updates the client and tracks the renewal date.",
    fields: { legal_name: str, trade_name: str, licence_no: str, authority: { ...str, description: "The issuing free zone or department" }, legal_form: str, activity: { ...str, description: "Licensed activities, comma separated" },
      issue_date: str, expiry_date: str, address: str,
      people: { type: "array", description: "Every person or company the licence lists (partners, shareholders, owners, manager, director), each once with all of their roles",
        items: { type: "object", additionalProperties: false, required: ["name", "roles", "share_pct", "nationality"],
          properties: { name: { type: "string" }, roles: { type: "array", items: { type: "string", enum: ["shareholder", "manager", "director", "signatory"] } }, share_pct: num, nationality: str } } } },
    apply(kit, { file, fields: f, entity, confidence, hint }) {
      const name = f.legal_name || f.trade_name;
      if (!name && !f.licence_no) kit.fail(400, "No company name or licence number could be read");
      const date = (v) => (kit.isDate(v) ? v : null), low = confidence != null && confidence < LOW;
      const inc = { name: f.legal_name, trade_name: f.trade_name, licence_no: f.licence_no, authority: f.authority, legal_form: f.legal_form, activity: f.activity, licence_issue: date(f.issue_date), licence_expiry: date(f.expiry_date), address: f.address };
      const mine = hint?.client_id ? clientRow(kit, hint.client_id, entity) : hint?.new ? null : fileClient(kit, file, entity);
      const found = mine ? [mine] : hint?.new ? [] : findClients(kit, entity, { licence_no: f.licence_no, names: [f.legal_name, f.trade_name] });
      if (found.length > 1) return { ...unsure(`Read a trade licence for ${name}, but ${found.length} clients match that name.`), question: whichClient(`Which client is this licence for? It reads "${name}".`, found) };
      let c = found[0];
      if (low) return { ...unsure(`This looks like a trade licence for ${name || f.licence_no}, but the reading was not clear enough to change the register.`, c), question: readingQuestion("trade licence") };
      if (c) {
        if (c.licence_no && f.licence_no && key(c.licence_no) !== key(f.licence_no)) return unsure(`This licence (${f.licence_no}) has a different number from the one on file for ${c.name} (${c.licence_no}). Nothing was changed.`, c);
        if (mine && !c.licence_no && !LIVE.concat("prospect").includes(c.status) && name && firmName(name) !== firmName(c.name)) return unsure(`This licence is in the name of ${name}, not ${c.name}. Nothing was changed.`, c);
        const set = merged(c, inc, "licence_expiry");
        if (Object.keys(set).length) c = kit.update("clients", c.id, set);
      } else c = kit.create("clients", { entity, type: "company", status: "active", ...inc, name });
      const listed = recordPeople(kit, c, f.people);
      return { summary: `${found.length ? "Updated" : "Opened a client file for"} ${c.name} from its trade licence${inc.licence_expiry ? `; renewal tracked for ${inc.licence_expiry}` : ""}.${listed.text}`, ref_type: "client", ref_id: c.id,
        expires: inc.licence_expiry, review: listed.review, links: [clientGo(c), ...listed.links] };
    } },
  passport: { label: "Passport", hint: "The photo page of a passport. Updates the person on a client file and tracks the expiry. Read every printed field, and the two machine-readable lines at the bottom.",
    fields: { full_name: str, surname: str, given_names: str, passport_no: str, nationality: str, sex: { ...str, description: "M or F, as printed" }, date_of_birth: str, place_of_birth: str,
      issue_date: str, expiry_date: str, issuing_country: str, place_of_issue: { ...str, description: "Issuing office or authority" }, personal_no: { ...str, description: "Personal or national ID number, if printed" },
      father_name: str, mrz: { ...str, description: "The two machine-readable lines, exactly" } },
    apply: (kit, x) => { const f = x.fields, date = (v) => (kit.isDate(v) ? v : null);
      return filePerson(kit, x, { what: "passport", name: f.full_name || [f.given_names, f.surname].filter(Boolean).join(" "), expiry: "passport_expiry", ids: [["passport_no", f.passport_no]],
        inc: { passport_no: f.passport_no, passport_expiry: date(f.expiry_date), passport_issue: date(f.issue_date), passport_country: f.issuing_country, passport_place: f.place_of_issue },
        fill: { nationality: f.nationality, dob: date(f.date_of_birth), sex: f.sex, place_of_birth: f.place_of_birth, national_no: f.personal_no, father_name: f.father_name } }); } },
  visa: { label: "UAE residence visa", hint: "A residence visa page, e-visa or entry permit. Updates the person and tracks the expiry.",
    fields: { full_name: str, visa_no: { ...str, description: "File or permit number" }, uid_no: { ...str, description: "Unified number (UID), if printed" }, passport_no: str, nationality: str, sex: str, date_of_birth: str,
      profession: str, sponsor: { ...str, description: "The sponsoring company or person" }, place_of_issue: { ...str, description: "Emirate or authority that issued it" }, visa_type: { ...str, description: "e.g. residence, investor, partner, employment, entry permit" },
      issue_date: str, expiry_date: str },
    apply: (kit, x) => { const f = x.fields, date = (v) => (kit.isDate(v) ? v : null);
      return filePerson(kit, x, { what: "residence visa", name: f.full_name, sponsor: f.sponsor, role: "employee", expiry: "visa_expiry", ids: [["visa_no", f.visa_no], ["passport_no", f.passport_no]],
        inc: { visa_no: f.visa_no, visa_expiry: date(f.expiry_date), visa_issue: date(f.issue_date), visa_place: f.place_of_issue, visa_type: f.visa_type, uid_no: f.uid_no },
        fill: { passport_no: f.passport_no, nationality: f.nationality, position: f.profession, occupation: f.profession, sponsor: f.sponsor, sex: f.sex, dob: date(f.date_of_birth) } }); } },
  emirates_id: { label: "Emirates ID", hint: "A UAE identity card, front or back. Updates the person and tracks the expiry.",
    fields: { full_name: str, id_number: { ...str, description: "784-XXXX-XXXXXXX-X" }, card_number: { ...str, description: "Card number on the back, if shown" }, nationality: str, sex: str, date_of_birth: str,
      issue_date: str, expiry_date: str, occupation: { ...str, description: "From the back of the card" }, employer: { ...str, description: "From the back of the card" }, issuing_place: str },
    apply: (kit, x) => { const f = x.fields, date = (v) => (kit.isDate(v) ? v : null);
      return filePerson(kit, x, { what: "Emirates ID", name: f.full_name, expiry: "emirates_id_expiry", ids: [["emirates_id", f.id_number]],
        inc: { emirates_id: f.id_number, emirates_id_expiry: date(f.expiry_date), emirates_id_issue: date(f.issue_date), emirates_id_card: f.card_number },
        fill: { nationality: f.nationality, dob: date(f.date_of_birth), sex: f.sex, occupation: f.occupation, sponsor: f.employer } }); } },
  tenancy: { label: "Tenancy contract or Ejari", hint: "An office lease, flexi-desk agreement or Ejari certificate. Tracks the end date on the tenant's client file.",
    fields: { tenant_name: str, landlord: str, contract_no: { ...str, description: "Ejari or contract number" }, premises: str, start_date: str, end_date: str, annual_rent: num },
    apply(kit, { file, fields: f, entity, confidence, hint }) {
      const mine = hint?.client_id ? clientRow(kit, hint.client_id, entity) : fileClient(kit, file, entity), found = mine ? [mine] : f.tenant_name ? findClients(kit, entity, { names: [f.tenant_name] }) : [];
      if (found.length > 1) return { ...unsure(`Read a tenancy for ${f.tenant_name}, but ${found.length} clients match.`), question: { ...whichClient(`Which client is this tenancy for? It reads "${f.tenant_name}".`, found), options: whichClient("", found).options.slice(0, -1) } };
      if (found.length !== 1) return unsure(`Read a tenancy for ${f.tenant_name || "an unnamed tenant"}, but no client has that name. Open it and link it by hand.`);
      const c = found[0], end = kit.isDate(f.end_date) ? f.end_date : null;
      if (!end || (confidence != null && confidence < LOW)) return { ...unsure(`This looks like a tenancy for ${c.name}, but the end date could not be read with confidence.`, c), question: end ? readingQuestion("tenancy") : null };
      const set = merged(c, { tenancy_ref: f.contract_no, tenancy_expiry: end }, "tenancy_expiry", { address: f.premises });
      if (Object.keys(set).length) kit.update("clients", c.id, set);
      return { summary: `Tenancy for ${c.name} runs to ${end}${f.annual_rent != null ? ` (yearly rent ${kit.round2(f.annual_rent)})` : ""}; the date is tracked.`, ref_type: "client", ref_id: c.id, expires: end, links: [clientGo(c)] };
    } },
  incorporation: { label: "Memorandum or articles of association", hint: "An MOA, AOA, share certificate or register of shareholders. Records the owners and managers on the client file.",
    fields: { company_name: str, registration_no: str, authority: str, legal_form: str, date: str,
      shareholders: { type: "array", description: "Every owner, manager and director named, with the share each holds", items: { type: "object", additionalProperties: false, required: ["name", "role", "share_pct", "nationality", "passport_no"],
        properties: { name: { type: "string" }, role: { type: "string", enum: ["shareholder", "manager", "director", "signatory"] }, share_pct: num, nationality: str, passport_no: str } } } },
    apply(kit, { file, fields: f, entity, confidence, hint }) {
      if (!f.company_name) kit.fail(400, "No company name could be read");
      const mine = hint?.client_id ? clientRow(kit, hint.client_id, entity) : hint?.new ? null : fileClient(kit, file, entity);
      const found = mine ? [mine] : hint?.new ? [] : findClients(kit, entity, { licence_no: f.registration_no, names: [f.company_name] });
      if (found.length > 1) return { ...unsure(`Read company papers for ${f.company_name}, but ${found.length} clients match that name.`), question: whichClient(`Which client are these company papers for? They read "${f.company_name}".`, found) };
      if (confidence != null && confidence < LOW) return { ...unsure(`These look like company papers for ${f.company_name}, but the reading was not clear enough to change the register.`, found[0]), question: readingQuestion("company papers") };
      const holders = (f.shareholders || []).filter((h) => h?.name), total = kit.round2(holders.reduce((s, h) => s + (Number(h.share_pct) || 0), 0));
      let c = found[0] || kit.create("clients", { entity, type: "company", status: "onboarding", name: f.company_name, legal_form: f.legal_form, authority: f.authority, licence_no: f.registration_no });
      const set = merged(c, {}, "licence_expiry", { legal_form: f.legal_form, authority: f.authority, licence_no: mine ? null : f.registration_no });
      if (Object.keys(set).length) c = kit.update("clients", c.id, set);
      if (total > 100.01) return unsure(`The shares read from the papers for ${c.name} add up to ${total}%, so no owners were recorded. Open it and enter them by hand.`, c);
      const people = kit.sql.all("SELECT * FROM client_people WHERE client_id = ? AND holder_client_id IS NULL", c.id);
      const plan = holders.map((h) => ({ h, pct: h.share_pct == null ? null : kit.round2(h.share_pct), p: people.find((p) => (key(h.passport_no) && key(p.passport_no) === key(h.passport_no)) || sameName(p.name, h.name)) }));
      for (const { p, pct } of plan) if (p && pct != null && p.share_pct != null && p.share_pct !== pct) kit.update("client-people", p.id, { share_pct: null }); // clear first, so moving shares between owners never passes 100% on the way
      for (const { h, p, pct } of plan) {
        if (p) { const s = merged(p, {}, "passport_expiry", { nationality: h.nationality, passport_no: h.passport_no }); if (pct != null) s.share_pct = pct;
          if (ROLES.includes(h.role) && !rolesOf(p).includes(h.role)) s.roles = [...rolesOf(p).filter((r) => r !== "other"), h.role];
          if (Object.keys(s).length) kit.update("client-people", p.id, s); }
        else kit.create("client-people", { client_id: c.id, name: h.name, role: ROLES.includes(h.role) ? h.role : pct ? "shareholder" : "manager", share_pct: pct, nationality: h.nationality, passport_no: h.passport_no });
      }
      const partial = holders.length && total > 0 && total < 99.99 && !hint?.complete;
      if (hint?.missing) kit.create("tasks", { entity: c.entity, title: `Add the missing owners of ${c.name} (the papers show ${total}%)`, due: kit.addDays(kit.today, 3), owner_id: c.owner_id, ref_type: "client", ref_id: c.id });
      return { summary: `${found.length ? "Updated" : "Opened a client file for"} ${c.name} from its company papers: ${holders.length} ${holders.length === 1 ? "person" : "people"} recorded, shares add up to ${total}%.${partial ? " That is less than 100%: check for missing owners." : ""}`,
        ref_type: "client", ref_id: c.id, review: !holders.length || partial, links: [clientGo(c)],
        question: partial && !hint?.missing ? { title: `The company papers of ${c.name} show owners holding ${total}% between them. Is that everyone?`,
          options: [{ label: "Yes, that is everyone", hint: { complete: true } }, { label: "No, some owners are missing: add a task to find them", hint: { missing: true } }] } : null };
    } },
};

// ---------- the client's own upload page ----------
/** All files sent through one upload link together (stored files are inside every backup, which is held in memory). */
export const LINK_MAX_MB = 60;
function publicUpload(kit, link, req) {
  const gone = () => kit.fail(404, "This link is not valid any more. Please ask for a new one.");
  const c = (link.ref_type === "client" && kit.sql.all("SELECT * FROM clients WHERE id = ? AND entity = ?", link.ref_id, link.entity)[0]) || gone();
  const asked = kit.sql.all("SELECT * FROM client_links WHERE link_id = ?", link.id)[0];
  const keys = [...new Set([...(jsonList(asked?.docs) || requiredDocs(c)).filter((k) => DOCS[k]), "other"])];
  const view = () => ({ firm: FIRM[link.entity], client: c.name, note: asked?.note || null, expires: link.expires, max_mb: 15, docs: checklist(kit, c, keys),
    sent: kit.sql.all("SELECT name, doc, created_at FROM client_uploads WHERE link_id = ? ORDER BY id DESC LIMIT 50", link.id).map((u) => ({ name: u.name, as: DOCS[u.doc]?.label || DOCS.other.label, at: u.created_at })) });
  if (req.m === "GET") return kit.ok(view());
  if (req.m !== "POST") kit.fail(405, "Not supported");
  let { bytes, mime, filename: name } = req, doc = req.q.doc;
  if (!bytes && req.body.data) { // the same upload as JSON (base64), for callers that cannot send raw bytes; kept small
    if (String(req.body.data).length > 8_000_000) kit.fail(413, "Files sent this way can be up to 6 MB");
    bytes = new Uint8Array(Buffer.from(String(req.body.data), "base64")); mime = req.body.mime; name = req.body.name; doc = req.body.doc ?? doc;
  }
  if (!keys.includes(doc)) doc = "other";
  const used = kit.sql.all("SELECT COALESCE(SUM(b.size), 0) AS n FROM client_uploads u JOIN files f ON f.id = u.file_id JOIN blobs b ON b.id = f.blob_id WHERE u.link_id = ?", link.id)[0].n;
  if (used + (bytes?.length || 0) > LINK_MAX_MB * 1024 * 1024) kit.fail(413, `This link has taken ${LINK_MAX_MB} MB of files already. Please ask us for a new link for the rest, or send smaller scans.`);
  const blob = kit.blob.put(bytes, { mime, name }), said = DOCS[doc].label, t = kit.now();
  const file = kit.create("files", { entity: c.entity, name: blob.name, blob_id: blob.id, area: "clients", status: "reading", source: "upload-link", ref_type: "client", ref_id: c.id, notes: `Sent by the client through their upload page as: ${said}` });
  kit.sql.run("INSERT INTO client_uploads (entity, client_id, link_id, file_id, doc, name, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?)", c.entity, c.id, link.id, file.id, doc, blob.name, t, t);
  kit.ai.enqueue("intake", { entity: c.entity, input: { entity_fixed: true, note: `Sent by our client ${c.name} through their private upload page, as "${said}". It is the client's own document, not one of our own bills or receipts.` },
    blobs: [blob.id], ref_type: "file", ref_id: file.id });
  return kit.ok({ received: { name: blob.name, as: said }, ...view() }, 201);
}

// ---------- one person's sheet: every company and role, their documents' dates, and what they ultimately own ----------
function personSheet(kit, id) {
  const ind = kit.sql.all("SELECT * FROM individuals WHERE id = ?", +id)[0];
  if (!ind || !kit.mine.includes(ind.entity)) kit.fail(404, "Not found");
  const roles = kit.sql.all("SELECT p.*, c.name AS client_name, c.status AS client_status FROM client_people p JOIN clients c ON c.id = p.client_id WHERE p.individual_id = ? ORDER BY c.name", ind.id)
    .map((p) => ({ id: p.id, client_id: p.client_id, client_name: p.client_name, client_status: p.client_status, roles: rolesOf(p), position: p.position, share_pct: p.share_pct, signing: p.signing, start_date: p.start_date, end_date: p.end_date }));
  const owns = [...new Set(kit.sql.all("SELECT id FROM clients WHERE entity = ? AND type = 'company'", ind.entity).map((c) => c.id))]
    .map((cid) => ({ cid, o: beneficialOwners(kit, cid).find((o) => o.individual_id === ind.id) })).filter((x) => x.o && x.o.through.length)
    .map(({ cid, o }) => ({ client_id: cid, client_name: kit.sql.all("SELECT name FROM clients WHERE id = ?", cid)[0].name, pct: o.pct, through: o.through }));
  const files = kit.sql.all(`SELECT id, name, kind, blob_id, status, expires, summary, data, source, created_at FROM files WHERE ((ref_type = 'individual' AND ref_id = ?)
      OR (ref_type = 'client_person' AND ref_id IN (SELECT id FROM client_people WHERE individual_id = ?))) AND area IN (${marks(kit.areas)}) ORDER BY id DESC`, ind.id, ind.id, ...kit.areas)
    .map((f) => ({ ...f, data: kit.parse(f.data, {}) || {} }));
  return { person: ind, roles, indirect: owns, files, dated_items: kit.sql.all("SELECT * FROM dated_items WHERE status = 'active' AND ref_type = 'individual' AND ref_id = ? ORDER BY expires", ind.id).map((d) => ({ ...d, days_left: daysLeft(kit, d.expires) })) };
}

// ---------- one client's sheet ----------
function sheet(kit, id) {
  const c = clientRow(kit, id), def = kit.REGISTRY.RESOURCES;
  const people = kit.sql.all("SELECT * FROM client_people WHERE client_id = ? ORDER BY share_pct IS NULL, share_pct DESC, name", c.id).map((p) => ({ ...p, roles: rolesOf(p),
    elsewhere: p.individual_id ? kit.sql.all("SELECT x.client_id, x.roles, x.role, x.share_pct, xc.name AS client_name FROM client_people x JOIN clients xc ON xc.id = x.client_id WHERE x.individual_id = ? AND x.client_id <> ?", p.individual_id, c.id)
      .map((x) => ({ client_id: x.client_id, client_name: x.client_name, roles: rolesOf(x), share_pct: x.share_pct })) : [] }));
  const iids = people.map((p) => p.individual_id).filter(Boolean);
  const pipes = Object.entries(kit.PIPELINES).filter(([, p]) => kit.has(p.area)).map(([k]) => k);
  const deals = kit.sql.all(`SELECT id, ref, pipeline, stage, title, value, currency, next_action, next_date, closed_at FROM deals WHERE client_id = ? AND pipeline IN (${marks(pipes)}) ORDER BY closed_at IS NOT NULL, id DESC`, c.id, ...pipes)
    .map((d) => ({ ...d, pipeline_name: kit.PIPELINES[d.pipeline]?.name, area: kit.PIPELINES[d.pipeline]?.area }));
  const pids = people.map((p) => p.id), dids = deals.map((d) => d.id);
  return { client: { ...c, required_docs: requiredDocs(c) }, people, owners: beneficialOwners(kit, c.id), companies: kit.sql.all("SELECT id, name FROM clients WHERE entity = ? AND type = 'company' AND id <> ? ORDER BY name", c.entity, c.id), ownership: kit.round2(people.reduce((s, p) => s + (p.share_pct || 0), 0)),
    kyc: kit.sql.all("SELECT * FROM client_kyc WHERE client_id = ? ORDER BY id DESC", c.id).map((k) => ({ ...k, checks: jsonList(k.checks) || [] })), kyc_checks: KYC_CHECKS,
    checklist: checklist(kit, c), doc_options: Object.entries(DOCS).filter(([k]) => k !== "other").map(([k, d]) => ({ key: k, label: d.label })),
    files: kit.sql.all(`SELECT id, name, kind, blob_id, status, expires, summary, source, created_at FROM files WHERE ((ref_type = 'client' AND ref_id = ?) OR (ref_type = 'individual' AND ref_id IN (${marks(iids)})))
      AND area IN (${marks(kit.areas)}) ORDER BY id DESC`, c.id, ...iids, ...kit.areas),
    dated_items: kit.sql.all(`SELECT * FROM dated_items WHERE status = 'active' AND ((ref_type = 'client' AND ref_id = ?) OR (ref_type = 'client_person' AND ref_id IN (${marks(pids)})) OR (ref_type = 'individual' AND ref_id IN (${marks(iids)}))) ORDER BY expires`, c.id, ...pids, ...iids)
      .map((d) => ({ ...d, days_left: daysLeft(kit, d.expires) })),
    deals, tasks: kit.sql.all(`SELECT * FROM tasks WHERE (ref_type = 'client' AND ref_id = ?) OR (ref_type = 'deal' AND ref_id IN (${marks(dids)})) ORDER BY status DESC, due IS NULL, due, position LIMIT 300`, c.id, ...dids),
    links: kit.sql.all("SELECT l.id, l.label, l.expires, l.uses, l.max_uses, l.active, cl.docs, cl.created_at FROM client_links cl JOIN links l ON l.id = cl.link_id WHERE cl.client_id = ? ORDER BY l.id DESC LIMIT 20", c.id)
      .map((l) => ({ ...l, docs: (jsonList(l.docs) || []).map((k) => DOCS[k]?.label || k), open: !!l.active && l.expires >= kit.today && l.uses < l.max_uses })),
    playbooks: kit.sql.all("SELECT id, name, about FROM playbooks WHERE entity = ? AND active = 1 AND area IN ('clients', 'core') ORDER BY name", c.entity),
    company: c.company_id ? kit.sql.all("SELECT id, name FROM companies WHERE id = ?", c.company_id)[0] || null : null,
    contact: c.contact_id ? kit.sql.all("SELECT id, name, email, phone FROM contacts WHERE id = ?", c.contact_id)[0] || null : null,
    roles: ROLES, statuses: STATUSES, fields: def.clients.fields };
}

export default {
  id: "clients", label: "Clients", area: "clients",
  schema: `
CREATE TABLE IF NOT EXISTS clients (id INTEGER PRIMARY KEY AUTOINCREMENT, entity TEXT NOT NULL, type TEXT NOT NULL DEFAULT 'company', name TEXT NOT NULL, trade_name TEXT, licence_no TEXT, authority TEXT,
  legal_form TEXT, activity TEXT, licence_issue TEXT, licence_expiry TEXT, establishment_card TEXT, establishment_expiry TEXT, tenancy_ref TEXT, tenancy_expiry TEXT, address TEXT, country TEXT, email TEXT, phone TEXT,
  status TEXT NOT NULL DEFAULT 'onboarding', owner_id INTEGER, company_id INTEGER, contact_id INTEGER, required_docs TEXT, risk TEXT, kyc_status TEXT, kyc_next TEXT, notes TEXT, created_at TEXT, updated_at TEXT);
CREATE TABLE IF NOT EXISTS client_people (id INTEGER PRIMARY KEY AUTOINCREMENT, entity TEXT NOT NULL, client_id INTEGER NOT NULL, name TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'other', position TEXT, share_pct REAL,
  ubo INTEGER NOT NULL DEFAULT 0, pep INTEGER NOT NULL DEFAULT 0, nationality TEXT, dob TEXT, passport_no TEXT, passport_expiry TEXT, emirates_id TEXT, emirates_id_expiry TEXT, visa_no TEXT, visa_expiry TEXT,
  email TEXT, phone TEXT, notes TEXT, created_at TEXT, updated_at TEXT);
CREATE TABLE IF NOT EXISTS client_kyc (id INTEGER PRIMARY KEY AUTOINCREMENT, entity TEXT NOT NULL, client_id INTEGER NOT NULL, risk TEXT NOT NULL DEFAULT 'medium', status TEXT NOT NULL DEFAULT 'in-progress', checks TEXT,
  reviewed_on TEXT, next_review TEXT, reviewer_id INTEGER, notes TEXT, created_at TEXT, updated_at TEXT);
CREATE TABLE IF NOT EXISTS client_links (id INTEGER PRIMARY KEY AUTOINCREMENT, entity TEXT NOT NULL, client_id INTEGER NOT NULL, link_id INTEGER NOT NULL, docs TEXT, note TEXT, created_by INTEGER, created_at TEXT, updated_at TEXT);
CREATE TABLE IF NOT EXISTS client_uploads (id INTEGER PRIMARY KEY AUTOINCREMENT, entity TEXT NOT NULL, client_id INTEGER NOT NULL, link_id INTEGER, file_id INTEGER NOT NULL, doc TEXT, name TEXT, created_at TEXT, updated_at TEXT);
CREATE TABLE IF NOT EXISTS service_partners (id INTEGER PRIMARY KEY AUTOINCREMENT, entity TEXT NOT NULL, name TEXT NOT NULL, kind TEXT NOT NULL DEFAULT 'other', jurisdiction TEXT, contact_name TEXT, email TEXT, phone TEXT,
  website TEXT, services TEXT, terms TEXT, status TEXT NOT NULL DEFAULT 'active', notes TEXT, created_at TEXT, updated_at TEXT);
CREATE TABLE IF NOT EXISTS individuals (id INTEGER PRIMARY KEY AUTOINCREMENT, entity TEXT NOT NULL, name TEXT NOT NULL, nationality TEXT, dob TEXT, passport_no TEXT, passport_expiry TEXT, emirates_id TEXT,
  emirates_id_expiry TEXT, visa_no TEXT, visa_expiry TEXT, email TEXT, phone TEXT, pep INTEGER NOT NULL DEFAULT 0, notes TEXT, created_at TEXT, updated_at TEXT);
CREATE INDEX IF NOT EXISTS individuals_entity ON individuals (entity, name);
CREATE INDEX IF NOT EXISTS client_people_client ON client_people (client_id);
CREATE INDEX IF NOT EXISTS client_kyc_client ON client_kyc (client_id, id);
CREATE INDEX IF NOT EXISTS client_uploads_file ON client_uploads (file_id);
`,

  /** Entries made before people were kept once (8 Dec): link each to its person (by ID number, then exact name, else a new record),
   *  and move their passport, visa and Emirates ID dates onto the person. Runs on start; does nothing once every entry is linked. */
  backfill(sql) {
    const now = new Date().toISOString(), todo = sql.all("SELECT * FROM client_people WHERE individual_id IS NULL AND holder_client_id IS NULL ORDER BY id");
    for (const p of todo) {
      const all = sql.all("SELECT * FROM individuals WHERE entity = ?", p.entity);
      let ind = all.find((i) => [["passport_no"], ["emirates_id"], ["visa_no"]].some(([k]) => key(p[k]) && key(i[k]) === key(p[k]))) || all.find((i) => norm(i.name) === norm(p.name));
      if (!ind) {
        const cols = ["entity", ...IDENT, "created_at", "updated_at"];
        sql.run(`INSERT INTO individuals (${cols.join(",")}) VALUES (${cols.map(() => "?").join(",")})`, p.entity, ...IDENT.map((f) => (f === "pep" ? p.pep || 0 : p[f] ?? null)), now, now);
        ind = sql.all("SELECT * FROM individuals WHERE id = last_insert_rowid()")[0];
        for (const [kind, f, what, ref] of PERSON_DATES) if (ind[f]) sql.run("INSERT INTO dated_items (entity, kind, title, expires, reference, ref_type, ref_id, status, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)",
          ind.entity, kind, `${what}: ${ind.name}`, ind[f], ind[ref] ?? null, "individual", ind.id, "active", now, now);
      }
      sql.run("UPDATE client_people SET individual_id = ?, roles = COALESCE(roles, json_array(role)) WHERE id = ?", ind.id, p.id);
      sql.run("UPDATE dated_items SET status = 'closed', updated_at = ? WHERE ref_type = 'client_person' AND ref_id = ? AND status = 'active'", now, p.id);
    }
    // documents the chat filed on a company role: they belong to the person behind it
    sql.run("UPDATE files SET ref_type = 'individual', ref_id = (SELECT individual_id FROM client_people WHERE id = files.ref_id), updated_at = ? WHERE ref_type = 'client_person' AND (SELECT individual_id FROM client_people WHERE id = files.ref_id) IS NOT NULL", now);
    // ID documents filed on a company before they were filed on the person: move each to the person it names, if that is clear
    for (const f of sql.all("SELECT id, ref_id, data FROM files WHERE ref_type = 'client' AND kind IN ('passport', 'visa', 'emirates_id')")) {
      let d = {}; try { d = JSON.parse(f.data || "{}") || {}; } catch { /* unreadable: leave it */ }
      const people = sql.all("SELECT i.* FROM individuals i JOIN client_people p ON p.individual_id = i.id WHERE p.client_id = ?", f.ref_id);
      const nums = [d.passport_no, d.id_number, d.visa_no].map(key).filter(Boolean);
      let hit = people.filter((i) => nums.some((n) => [i.passport_no, i.emirates_id, i.visa_no].map(key).includes(n)));
      if (!hit.length && d.full_name) hit = people.filter((i) => norm(i.name) === norm(d.full_name));
      if (hit.length === 1) sql.run("UPDATE files SET ref_type = 'individual', ref_id = ?, updated_at = ? WHERE id = ?", hit[0].id, now, f.id);
    }
  },
  columns: { individuals: MORE, client_people: { individual_id: "INTEGER", roles: "TEXT", signing: "TEXT", holder_client_id: "INTEGER", start_date: "TEXT", end_date: "TEXT" } }, // 8 Dec: one person, many companies

  resources: {
    clients: { fields: ["entity", "type", "name", "trade_name", "licence_no", "authority", "legal_form", "activity", "licence_issue", "licence_expiry", "establishment_card", "establishment_expiry", "tenancy_ref", "tenancy_expiry",
        "address", "country", "email", "phone", "status", "owner_id", "company_id", "contact_id", "required_docs", "notes"],
      required: ["name"], order: "status = 'closed', name", enums: { type: ["company", "individual"], status: STATUSES }, dates: ["licence_issue", "licence_expiry", "establishment_expiry", "tenancy_expiry"],
      numbers: ["owner_id", "company_id", "contact_id"], json: ["required_docs"], filters: ["status", "type", "owner_id"], search: ["name", "trade_name", "licence_no"], defaults: { type: "company", status: "onboarding" },
      prepare(kit, row, before) {
        const entity = before?.entity ?? row.entity;
        if (row.licence_no && kit.sql.all("SELECT id, licence_no FROM clients WHERE entity = ? AND licence_no IS NOT NULL", entity).some((c) => c.id !== before?.id && key(c.licence_no) === key(row.licence_no)))
          kit.fail(409, "Another client already has that licence number");
        const issue = row.licence_issue ?? before?.licence_issue, expiry = row.licence_expiry ?? before?.licence_expiry;
        if (issue && expiry && expiry < issue) kit.fail(400, "The licence cannot expire before it was issued");
        for (const [f, table] of [["company_id", "companies"], ["contact_id", "contacts"]]) if (row[f] && !kit.sql.all(`SELECT 1 FROM ${table} WHERE id = ? AND entity = ?`, row[f], entity).length) kit.fail(400, `That ${f === "company_id" ? "company" : "person"} is not on this entity's list`);
        if (row.required_docs != null) row.required_docs = JSON.stringify(cleanDocs(jsonList(row.required_docs) ?? row.required_docs));
        else if (!before) row.required_docs = JSON.stringify(defaultDocs(row));
      },
      after(kit, rec, before) {
        if (!before && rec.type === "company" && !rec.company_id) { // every client company is also on the shared list of companies
          const co = kit.sql.all("SELECT id FROM companies WHERE entity = ? AND lower(name) = lower(?)", rec.entity, rec.name)[0] || kit.create("companies", { entity: rec.entity, name: rec.name, country: rec.country });
          kit.sql.run("UPDATE clients SET company_id = ? WHERE id = ?", co.id, rec.id);
        }
        for (const [kind, f, what, ref] of CLIENT_DATES) if (!before || before[f] !== rec[f] || before.name !== rec.name || before[ref] !== rec[ref])
          track(kit, { entity: rec.entity, kind, title: `${what}: ${rec.name}`, expires: rec[f], ref_type: "client", ref_id: rec.id, authority: kind === "tenancy" ? null : rec.authority, reference: rec[ref] });
        if (before && before.status !== "closed" && rec.status === "closed") for (const l of kit.sql.all("SELECT link_id FROM client_links WHERE client_id = ?", rec.id)) kit.sql.run("UPDATE links SET active = 0 WHERE id = ?", l.link_id);
      },
      beforeDelete(kit, rec) {
        if (kit.sql.all("SELECT 1 FROM deals WHERE client_id = ? LIMIT 1", rec.id).length || kit.sql.all("SELECT 1 FROM files WHERE ref_type = 'client' AND ref_id = ? LIMIT 1", rec.id).length)
          kit.fail(409, "This client has deals or documents on file. Set the status to closed instead.");
        for (const p of kit.sql.all("SELECT id FROM client_people WHERE client_id = ?", rec.id)) closeDates(kit, "client_person", p.id);
        closeDates(kit, "client", rec.id);
        for (const l of kit.sql.all("SELECT link_id FROM client_links WHERE client_id = ?", rec.id)) kit.sql.run("UPDATE links SET active = 0 WHERE id = ?", l.link_id);
        for (const t of ["client_people", "client_kyc", "client_links", "client_uploads"]) kit.sql.run(`DELETE FROM ${t} WHERE client_id = ?`, rec.id);
      },
      shape: (rec, kit) => ({ ...rec, required_docs: requiredDocs(rec), missing: LIVE.includes(rec.status) ? missingDocs(kit, rec).length : 0 }),
      actions: {
        /** A private page for the client to send documents. The address is shown once; only its hash is kept. */
        "upload-link"(kit, rec, body) {
          if (rec.status === "closed") kit.fail(409, "This client file is closed");
          const c = clientRow(kit, rec.id), picked = cleanDocs(body.docs ?? []), docs = picked.length ? picked : missingDocs(kit, c).map((d) => d.key), t = kit.now();
          const list = docs.length ? docs : requiredDocs(c), note = String(body.note || "").trim().slice(0, 500) || null;
          const link = kit.link.create("client-upload", { entity: c.entity, ref_type: "client", ref_id: c.id, label: `Documents from ${c.name}`, days: body.days || 14, max_uses: 40 });
          kit.sql.run("INSERT INTO client_links (entity, client_id, link_id, docs, note, created_by, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?)", c.entity, c.id, link.id, JSON.stringify(list), note, kit.user.id, t, t);
          const expires = kit.sql.all("SELECT expires FROM links WHERE id = ?", link.id)[0].expires;
          return { path: link.path, expires, docs: list.map((k) => DOCS[k].label),
            message: `Hello,\n\nPlease send us the following for ${c.name} through this private page. It works on a phone: you can take a photo of each document.\n\n{link}\n\n${list.map((k) => `- ${DOCS[k].label}`).join("\n")}\n\nThe page closes on ${expires}.\n\nThank you,\n${FIRM[c.entity]}` };
        },
        "close-link"(kit, rec, body) {
          const l = kit.sql.all("SELECT link_id FROM client_links WHERE client_id = ? AND link_id = ?", rec.id, +body.link_id)[0] || kit.fail(404, "No such link");
          kit.sql.run("UPDATE links SET active = 0 WHERE id = ?", l.link_id);
          kit.log("close", "links", l.link_id, rec.entity, { active: 1 }, { active: 0 }, "clients");
          return { closed: true };
        },
        "start-playbook"(kit, rec, body) {
          const pb = kit.sql.all("SELECT * FROM playbooks WHERE id = ? AND entity = ? AND active = 1 AND area IN ('clients', 'core')", +body.playbook_id, rec.entity)[0] || kit.fail(400, "Choose a playbook");
          return kit.startPlaybook(pb, { ref_type: "client", ref_id: rec.id, label: rec.name, start: body.start, owner_id: body.owner_id || rec.owner_id });
        },
      } },

    "client-people": { table: "client_people", fields: ["entity", "client_id", "individual_id", "holder_client_id", "name", "role", "roles", "position", "share_pct", "signing", "start_date", "end_date", "ubo", "pep",
        "nationality", "dob", "passport_no", "passport_expiry", "emirates_id", "emirates_id_expiry", "visa_no", "visa_expiry", "email", "phone", "notes"],
      required: ["client_id"], order: "client_id, share_pct IS NULL, share_pct DESC, name", enums: { role: ROLES }, dates: ["dob", "passport_expiry", "emirates_id_expiry", "visa_expiry", "start_date", "end_date"],
      numbers: ["client_id", "share_pct", "individual_id", "holder_client_id"], json: ["roles"], bools: ["ubo", "pep"], filters: ["client_id", "role", "individual_id", "holder_client_id"], search: ["name", "passport_no", "emirates_id"], defaults: { role: "other" },
      shape: (rec) => ({ ...rec, roles: rolesOf({ ...rec, roles: rec.roles }) }), go: (r) => `#/clients/Clients?id=${r.client_id}`,
      redact: ["passport_no", "emirates_id", "visa_no", "dob"], // ID numbers stay out of the history
      prepare(kit, row, before) {
        if (before) delete row.client_id;
        const c = clientRow(kit, before?.client_id ?? row.client_id ?? kit.fail(400, "client is needed"));
        if (!before) row.entity = c.entity;
        // roles: a person can be shareholder, manager and signatory at once; `role` keeps the first, for older screens
        if (row.roles !== undefined && row.roles !== null) {
          const list = [...new Set((jsonList(row.roles) ?? String(row.roles).split(",")).map((r) => String(r).trim().toLowerCase()).filter(Boolean))];
          const bad = list.filter((r) => !ROLES.includes(r)); if (bad.length) kit.fail(400, `Roles must be from: ${ROLES.join(", ")} (not ${bad.join(", ")})`);
          row.roles = JSON.stringify(list); if (list.length) row.role = list[0];
        } else if (row.role !== undefined) row.roles = JSON.stringify([row.role, ...(before ? rolesOf(before).filter((r) => r !== row.role) : [])]);
        else if (!before) row.roles = JSON.stringify([row.role || "other"]);
        if (row.start_date && row.end_date && row.end_date < row.start_date) kit.fail(400, "The role cannot end before it started");
        if ("share_pct" in row && row.share_pct != null) {
          if (row.share_pct < 0 || row.share_pct > 100) kit.fail(400, "A share is between 0 and 100 percent");
          row.share_pct = kit.round2(row.share_pct);
          const others = kit.sql.all("SELECT COALESCE(SUM(share_pct), 0) AS s FROM client_people WHERE client_id = ? AND id <> ?", c.id, before?.id ?? 0)[0].s, total = kit.round2(others + row.share_pct);
          if (total > 100) kit.fail(400, `The shares would add up to ${total}%. Lower another owner's share first.`);
          if (row.ubo === undefined && row.share_pct >= 25) row.ubo = 1; // 25% or more makes a beneficial owner
        }
        const holder = row.holder_client_id !== undefined ? row.holder_client_id : before?.holder_client_id;
        if (holder) { // a company holding shares in another: the beneficial owners are traced through it
          const h = clientRow(kit, holder, c.entity);
          if (h.id === c.id) kit.fail(400, "A company cannot hold shares in itself");
          if (h.type !== "company") kit.fail(400, "A shareholder that is a company must be a company client");
          row.name = h.name; row.individual_id = null;
        } else {
          // the person: the one record on this entity's register (found by ID number or exact name), created if new
          const given = Object.fromEntries(IDENT.filter((f) => row[f] !== undefined).map((f) => [f, row[f]]));
          let ind = row.individual_id ? kit.sql.all("SELECT * FROM individuals WHERE id = ? AND entity = ?", row.individual_id, c.entity)[0] || kit.fail(400, "That person is not on this entity's register")
            : before?.individual_id ? kit.sql.all("SELECT * FROM individuals WHERE id = ?", before.individual_id)[0] : null;
          if (!ind) { const f = findIndividuals(kit, c.entity, { ...(before || {}), ...given }); if (f.length === 1) ind = f[0]; }
          if (ind) { const set = Object.fromEntries(Object.entries(given).filter(([f, v]) => String(ind[f] ?? "") !== String(v ?? ""))); if (Object.keys(set).length) ind = kit.update("individuals", ind.id, set); }
          else { const base = Object.fromEntries(IDENT.map((f) => [f, given[f] ?? before?.[f]]).filter(([, v]) => v != null && v !== ""));
            ind = kit.create("individuals", { entity: c.entity, ...base, name: base.name || kit.fail(400, "A name is needed") }); }
          row.individual_id = ind.id;
          for (const f of IDENT) row[f] = f === "pep" ? ind.pep || 0 : ind[f] ?? null;
          if (kit.sql.all("SELECT 1 FROM client_people WHERE client_id = ? AND individual_id = ? AND id <> ?", c.id, ind.id, before?.id ?? 0).length)
            kit.fail(409, `${ind.name} is already on ${c.name}: add the role to that entry instead`);
        }
      },
      after(kit, rec) { if (rec.individual_id) closeDates(kit, "client_person", rec.id); }, // a person's dates are tracked once, on the person
      beforeDelete: (kit, rec) => closeDates(kit, "client_person", rec.id) },

    individuals: { fields: ["entity", ...PERSON_FIELDS, "notes"], required: ["name"], order: "name", dates: ["dob", "passport_expiry", "emirates_id_expiry", "visa_expiry", "passport_issue", "emirates_id_issue", "visa_issue"], bools: ["pep"],
      search: ["name", "passport_no", "emirates_id"], redact: ["passport_no", "emirates_id", "visa_no", "dob", "uid_no", "national_no", "emirates_id_card"], go: (r) => `#/clients/People?id=${r.id}`,
      shape: (rec, kit) => ({ ...rec, companies: kit.sql.all("SELECT COUNT(DISTINCT client_id) AS n FROM client_people WHERE individual_id = ?", rec.id)[0].n }),
      prepare(kit, row, before) {
        const entity = before?.entity ?? row.entity;
        for (const f of ["passport_no", "emirates_id"]) if (row[f] && kit.sql.all(`SELECT id, ${f} AS v FROM individuals WHERE entity = ? AND ${f} IS NOT NULL`, entity).some((i) => i.id !== before?.id && key(i.v) === key(row[f])))
          kit.fail(409, `Another person on the register already has that ${f === "passport_no" ? "passport" : "Emirates ID"} number`);
      },
      after(kit, rec, before) {
        for (const [kind, f, what, ref] of PERSON_DATES) if (!before || before[f] !== rec[f] || before.name !== rec.name || before[ref] !== rec[ref])
          track(kit, { entity: rec.entity, kind, title: `${what}: ${rec.name}`, expires: rec[f], ref_type: "individual", ref_id: rec.id, reference: rec[ref] });
        if (before) mirror(kit, rec);
      },
      beforeDelete(kit, rec) {
        if (kit.sql.all("SELECT 1 FROM client_people WHERE individual_id = ? LIMIT 1", rec.id).length) kit.fail(409, "This person still holds a role on a company. Remove the roles first.");
        closeDates(kit, "individual", rec.id);
      } },

    "client-kyc": { table: "client_kyc", fields: ["entity", "client_id", "risk", "status", "checks", "reviewed_on", "next_review", "reviewer_id", "notes"], required: ["client_id"], order: "id DESC", remove: ["owner"],
      enums: { risk: ["low", "medium", "high"], status: ["in-progress", "approved", "declined"] }, dates: ["reviewed_on", "next_review"], numbers: ["client_id", "reviewer_id"], json: ["checks"], filters: ["client_id", "status", "risk"],
      defaults: { risk: "medium", status: "in-progress" },
      prepare(kit, row, before) {
        if (before) delete row.client_id;
        const c = clientRow(kit, before?.client_id ?? row.client_id ?? kit.fail(400, "client is needed"));
        if (!before) row.entity = c.entity;
        if (row.checks != null) row.checks = JSON.stringify([...new Set((jsonList(row.checks) || String(row.checks).split(",")).map((k) => String(k).trim()).filter((k) => KYC_CHECKS[k]))]);
        const status = row.status ?? before?.status, risk = row.risk ?? before?.risk, checks = jsonList(row.checks ?? before?.checks) || [];
        if (status === "approved" && (!before || before.status !== "approved" || row.checks !== undefined || row.risk !== undefined)) {
          const open = Object.keys(KYC_CHECKS).filter((k) => !checks.includes(k));
          if (open.length) kit.fail(400, `Not every check is done yet: ${open.map((k) => KYC_CHECKS[k].toLowerCase()).join("; ")}`);
          if (risk === "high" && !kit.system && !kit.can("owner", "manager")) kit.fail(403, "A high-risk client needs an owner or manager to approve");
          row.reviewed_on ??= before?.reviewed_on && row.risk === undefined && row.checks === undefined ? before.reviewed_on : kit.today;
          row.reviewer_id ??= kit.user.id;
          if (row.next_review === undefined || row.next_review === null) row.next_review = kit.addDays(row.reviewed_on, REVIEW_DAYS[risk]);
        }
      },
      after(kit, rec) { // the client row carries the latest review, for lists and the review agent
        const last = kit.sql.all("SELECT * FROM client_kyc WHERE client_id = ? ORDER BY id DESC LIMIT 1", rec.client_id)[0];
        kit.sql.run("UPDATE clients SET risk = ?, kyc_status = ?, kyc_next = ? WHERE id = ?", last.risk, last.status, last.next_review, rec.client_id);
      },
      shape: (rec) => ({ ...rec, checks: rec.checks || [] }), go: (r) => `#/clients/Clients?id=${r.client_id}` },

    "service-partners": { table: "service_partners", fields: ["entity", "name", "kind", "jurisdiction", "contact_name", "email", "phone", "website", "services", "terms", "status", "notes"], required: ["name"], order: "kind, name",
      enums: { kind: PARTNER_KINDS, status: ["active", "paused"] }, filters: ["kind", "status"], search: ["name", "services", "jurisdiction"], defaults: { kind: "other", status: "active" }, go: () => "#/clients/Partners" },
  },

  routes: {
    "client-sheet": (kit, { m, id }) => (m === "GET" && id ? kit.ok(sheet(kit, id)) : kit.fail(405, "Not supported")),
    "person-sheet": (kit, { m, id }) => (m === "GET" && id ? kit.ok(personSheet(kit, id)) : kit.fail(405, "Not supported")),
    "client-renewals": (kit, { m, id, sub, body, q }) => {
      if (m === "GET") {
        const days = Math.max(1, Math.min(+q.days || 90, 730)), items = renewalRows(kit, kit.addDays(kit.today, days), kit.scope), n = (a, b) => items.filter((i) => i.days_left >= a && i.days_left <= b).length;
        return kit.ok({ today: kit.today, days, items, counts: { expired: n(-1e6, -1), week: n(0, 7), month: n(8, 30), two_months: n(31, 60), later: n(61, 1e6) } });
      }
      if (m === "POST" && id && sub === "renew") { // a new date goes on the client or person, and the tracked item follows; no date just marks it renewed
        kit.canWrite();
        const item = kit.sql.all("SELECT * FROM dated_items WHERE id = ? AND ref_type IN ('client', 'client_person', 'individual')", +id)[0];
        if (!item || !kit.mine.includes(item.entity)) kit.fail(404, "Not found");
        if (!body.expires) return kit.ok({ item: kit.update("dated-items", item.id, { status: "renewed" }) });
        if (!kit.isDate(body.expires) || body.expires <= item.expires) kit.fail(400, "The new date must be later than the one it replaces");
        const f = (item.ref_type === "client" ? CLIENT_DATES : PERSON_DATES).find((x) => x[0] === item.kind)?.[1];
        if (f) kit.update({ client: "clients", client_person: "client-people", individual: "individuals" }[item.ref_type], item.ref_id, { [f]: body.expires }); else kit.update("dated-items", item.id, { expires: body.expires });
        return kit.ok({ item: kit.sql.all("SELECT * FROM dated_items WHERE id = ?", item.id)[0] });
      }
      kit.fail(405, "Not supported");
    },
    "client-playbooks": (kit, { m }) => {
      const list = () => kit.sql.all(`SELECT * FROM playbooks WHERE area = 'clients' AND entity IN (${kit.marks}) ORDER BY entity, name`, ...kit.mine).map((p) => ({ ...p, steps: jsonList(p.steps) || [] }));
      const missing = () => Object.values(PLAYBOOKS).filter((p) => kit.mine.includes(p.entity) && !kit.sql.all("SELECT 1 FROM playbooks WHERE entity = ? AND name = ?", p.entity, p.name).length).map((p) => p.name);
      if (m === "GET") return kit.ok({ playbooks: list(), missing: missing() });
      if (m !== "POST") kit.fail(405, "Not supported");
      kit.canWrite(["owner", "manager"]);
      const added = ensurePlaybooks(kit, kit.mine).map((p) => p.name);
      return kit.ok({ added, playbooks: list(), missing: [] }, 201);
    },
  },

  executable: {
    "client.onboard": { auto: false, label: "Open a client file from a won deal and start its delivery checklist",
      run(kit, p, pr) {
        const deal = p.deal_id ? kit.sql.all("SELECT * FROM deals WHERE id = ? AND entity = ?", +p.deal_id, pr.entity)[0] : null, data = kit.parse(deal?.data, {}) || {};
        const name = String(p.name || deal?.title || "").trim() || kit.fail(400, "The client needs a name");
        const same = findClients(kit, pr.entity, { names: [name] });
        let c = (deal?.client_id && kit.sql.all("SELECT * FROM clients WHERE id = ? AND entity = ?", deal.client_id, pr.entity)[0]) || (same.length === 1 ? same[0] : null);
        if (!c) c = kit.create("clients", { entity: pr.entity, type: p.type === "individual" ? "individual" : "company", name, status: "onboarding", owner_id: deal?.owner_id, company_id: deal?.company_id, contact_id: deal?.contact_id,
          activity: data.activity || data.goods, authority: data.jurisdiction, notes: deal ? `Opened from ${deal.ref}.` : null });
        else if (c.status === "prospect") kit.update("clients", c.id, { status: "onboarding" });
        if (deal) for (const d of kit.sql.all("SELECT * FROM deals WHERE (id = ? OR parent_id = ?) AND (client_id IS NULL OR client_id <> ?)", deal.id, deal.id, c.id)) {
          kit.sql.run("UPDATE deals SET client_id = ?, updated_at = ? WHERE id = ?", c.id, kit.now(), d.id);
          kit.log("update", "deals", d.id, d.entity, { client_id: d.client_id }, { client_id: c.id }, kit.PIPELINES[d.pipeline]?.area);
        }
        const which = PLAYBOOKS[p.playbook]?.entity === pr.entity ? p.playbook : pr.entity === "atc" ? "trade-onboarding" : "setup";
        const run = kit.startPlaybook(playbookFor(kit, which), { ref_type: "client", ref_id: c.id, label: c.name, owner_id: c.owner_id }).run;
        return { resource: "clients", id: c.id, run: run.id };
      } },
    "client.message": { auto: false, label: "Approve a message to a client (it becomes a task to send it: the Desk sends nothing by itself)",
      run(kit, p, pr) {
        const c = clientRow(kit, p.client_id, pr.entity), text = String(p.text || pr.body || "").slice(0, 4000) || kit.fail(400, "The message has no text");
        return { resource: "tasks", id: kit.create("tasks", { entity: pr.entity, title: `Send to ${c.name}: ${p.subject || pr.title}`.slice(0, 200), due: kit.today, owner_id: c.owner_id, ref_type: "client", ref_id: c.id, notes: text }).id };
      } },
    "client.upload-request": { auto: false, label: "Ask a client for missing documents (it becomes a task to send them an upload link)",
      run(kit, p, pr) {
        const c = clientRow(kit, p.client_id, pr.entity), miss = missingDocs(kit, c);
        if (!miss.length) kit.fail(409, "Nothing is missing on this client's file any more");
        return { resource: "tasks", id: kit.create("tasks", { entity: pr.entity, title: `Send ${c.name} an upload link for ${miss.length} missing document${miss.length > 1 ? "s" : ""}`, due: kit.today, owner_id: c.owner_id, ref_type: "client", ref_id: c.id,
          notes: `Open the client, press "Upload link" and send the address to the client.\nMissing: ${miss.map((d) => d.label).join("; ")}` }).id };
      } },
  },

  agents: [
    { id: "renewals", name: "Renewals", about: "Watches client licences, establishment cards, tenancies, passports, visas and Emirates IDs. At 60, 30 and 7 days before expiry it adds a task, proposes a reminder to the client and, for a licence, proposes starting the renewal checklist.",
      run(kit) {
        const tasks = [], rest = [];
        for (const i of renewalRows(kit, kit.addDays(kit.today, 60), kit.mine)) {
          const band = i.days_left <= 7 ? 7 : i.days_left <= 30 ? 30 : 60, mark = `${i.id}:${i.expires}:${band}`, gone = i.days_left < 0;
          const due = band === 7 ? kit.today : [kit.today, kit.addDays(i.expires, band === 60 ? -30 : -14)].sort()[1];
          tasks.push({ entity: i.entity, kind: "task.create", title: `${gone ? "Expired" : band === 7 ? "Urgent renewal" : "Renewal"}: ${i.title} (${i.expires})`, dedupe: `renewal:${mark}`, quiet_days: 800,
            payload: { title: `${gone ? "Expired, renew now" : "Renew"}: ${i.title} (${gone ? "expired" : "expires"} ${i.expires})`, due, owner_id: i.owner_id, ref_type: "client", ref_id: i.client_id } });
          const text = `Dear ${i.client_name},\n\nA reminder that the following ${gone ? "expired" : "expires"} on ${i.expires}: ${i.title}.\nPlease let us know if you would like us to take care of the renewal, and we will confirm what we need from you.\n\nKind regards,\n${FIRM[i.entity]}`;
          rest.push({ entity: i.entity, kind: "client.message", title: `Remind ${i.client_name}: ${i.title} ${gone ? "expired" : "expires"} ${i.expires}`, body: text, text, dedupe: `renewal-msg:${mark}`, quiet_days: 800,
            payload: { client_id: i.client_id, subject: `renewal reminder, ${i.title}`, text, item_id: i.id } });
          const pb = i.kind === "licence" && band === 60 && kit.sql.all("SELECT id, name FROM playbooks WHERE entity = ? AND name = ? AND active = 1", i.entity, PLAYBOOKS.renewal.name)[0];
          if (i.kind === "licence" && band <= 30) { // a question for the team: is this client renewing?
            const pbq = kit.sql.all("SELECT id, name FROM playbooks WHERE entity = ? AND name = ? AND active = 1", i.entity, PLAYBOOKS.renewal.name)[0];
            rest.push({ entity: i.entity, kind: "question", title: `Is ${i.client_name} renewing its trade licence? It ${gone ? "expired" : "expires"} on ${i.expires}.`, dedupe: `renewal-q:${i.id}:${i.expires}`, quiet_days: 800,
              body: "Your answer starts the work or closes the reminder.", options: [
                pbq ? { label: "Yes, start the renewal checklist", do: { kind: "playbook.start", title: `Start "${pbq.name}" for ${i.client_name}`, payload: { playbook_id: pbq.id, ref_type: "client", ref_id: i.client_id, label: i.client_name, owner_id: i.owner_id } } }
                  : { label: "Yes, add a renewal task", task: { title: `Renew the trade licence of ${i.client_name} (${i.expires})`, due: kit.today, owner_id: i.owner_id, ref_type: "client", ref_id: i.client_id } },
                { label: "No, they are not renewing", task: { title: `Confirm with ${i.client_name} that the licence will not be renewed, and close the file`, due: kit.addDays(kit.today, 3), owner_id: i.owner_id, ref_type: "client", ref_id: i.client_id }, close_dated: i.id },
                { label: "Not sure yet: ask me again in a week", later: 7 }] });
          }
          if (pb) rest.push({ entity: i.entity, kind: "playbook.start", title: `Start "${pb.name}" for ${i.client_name}`, body: `The licence expires on ${i.expires}.`, dedupe: `renewal-pb:${i.id}:${i.expires}`, quiet_days: 800,
            payload: { playbook_id: pb.id, ref_type: "client", ref_id: i.client_id, label: i.client_name, owner_id: i.owner_id } });
        }
        return [...tasks, ...rest];
      } },
    { id: "kyc-review", name: "KYC reviews", about: "Adds a task when a client's KYC review is due within 14 days or overdue, and when a live client has no completed KYC on file.",
      run(kit) {
        const out = [], soon = kit.addDays(kit.today, 14);
        for (const c of kit.sql.all(`SELECT * FROM clients WHERE status IN (${marks(LIVE)}) AND entity IN (${kit.marks}) ORDER BY kyc_next IS NULL, kyc_next, id`, ...LIVE, ...kit.mine)) {
          if (c.kyc_status === "approved" && c.kyc_next && c.kyc_next <= soon) out.push({ entity: c.entity, kind: "task.create", title: `KYC review due ${c.kyc_next}: ${c.name}`, dedupe: `kyc:${c.id}:${c.kyc_next}`, quiet_days: 800,
            payload: { title: `KYC review (${c.risk} risk) due ${c.kyc_next}: ${c.name}`, due: c.kyc_next < kit.today ? kit.today : c.kyc_next, owner_id: c.owner_id, ref_type: "client", ref_id: c.id } });
          else if (c.kyc_status !== "approved" && c.kyc_status !== "declined") out.push({ entity: c.entity, kind: "task.create", title: `Complete KYC: ${c.name}`, dedupe: `kyc-open:${c.id}`, quiet_days: 30,
            payload: { title: `Complete KYC and risk rating: ${c.name}`, due: kit.addDays(kit.today, 3), owner_id: c.owner_id, ref_type: "client", ref_id: c.id } });
        }
        return out;
      } },
    { id: "document-chaser", name: "Document chaser", about: "Finds live clients whose required documents are not on file and proposes asking them through an upload link. Asks again every two weeks while something is missing.",
      run(kit) {
        const out = [];
        for (const c of kit.sql.all(`SELECT * FROM clients WHERE status IN (${marks(LIVE)}) AND entity IN (${kit.marks}) ORDER BY id`, ...LIVE, ...kit.mine)) {
          const miss = missingDocs(kit, c); if (!miss.length) continue;
          out.push({ entity: c.entity, kind: "client.upload-request", title: `Ask ${c.name} for ${miss.length} missing document${miss.length > 1 ? "s" : ""}`, body: `Not on file yet:\n${miss.map((d) => `- ${d.label}`).join("\n")}`,
            payload: { client_id: c.id, docs: miss.map((d) => d.key) }, dedupe: `docs:${c.id}` });
        }
        return out;
      } },
  ],

  intake: INTAKE,
  public: { "client-upload": publicUpload },

  tiles(kit) {
    const sc = kit.scope, sm = marks(sc), n = (s, ...a) => kit.sql.all(s, ...a)[0].n, due = renewalRows(kit, kit.addDays(kit.today, 30), sc);
    const live = kit.sql.all(`SELECT * FROM clients WHERE status IN (${marks(LIVE)}) AND entity IN (${sm})`, ...LIVE, ...sc);
    return [
      { label: "Active clients", value: live.filter((c) => c.status === "active").length, hint: `${live.filter((c) => c.status === "onboarding").length} being onboarded`, go: "#/clients/Clients" },
      { label: "Renewals in 30 days", value: due.length, hint: due.some((d) => d.days_left < 0) ? "some already expired" : "licences, visas, passports, tenancies", go: "#/clients/Renewals", tone: due.some((d) => d.days_left <= 7) ? "red" : due.length ? "gold" : "" },
      { label: "KYC reviews due", value: n(`SELECT COUNT(*) AS n FROM clients WHERE status IN (${marks(LIVE)}) AND entity IN (${sm}) AND (kyc_status IS NULL OR kyc_status = 'in-progress' OR (kyc_next IS NOT NULL AND kyc_next <= ?))`, ...LIVE, ...sc, kit.addDays(kit.today, 30)),
        hint: "not done, or due within 30 days", go: "#/clients/KYC" },
      { label: "Missing documents", value: live.filter((c) => missingDocs(kit, c).length).length, hint: "clients with gaps in their file", go: "#/clients/Clients?gaps=1" },
    ];
  },
  search(kit, term, like) {
    const out = [];
    for (const c of kit.sql.all(`SELECT id, name, trade_name, licence_no, status, entity FROM clients WHERE entity IN (${kit.marks}) AND (name LIKE ? OR trade_name LIKE ? OR licence_no LIKE ?) LIMIT 8`, ...kit.mine, like, like, like))
      out.push({ type: "Client", title: c.name, sub: [c.licence_no, c.status].filter(Boolean).join(" · "), entity: c.entity, go: `#/clients/Clients?id=${c.id}` });
    for (const i of kit.sql.all(`SELECT i.id, i.name, i.entity, (SELECT group_concat(c.name, ', ') FROM client_people p JOIN clients c ON c.id = p.client_id WHERE p.individual_id = i.id) AS companies FROM individuals i
        WHERE i.entity IN (${kit.marks}) AND (i.name LIKE ? OR i.passport_no LIKE ? OR i.emirates_id LIKE ?) LIMIT 8`, ...kit.mine, like, like, like))
      out.push({ type: "Person", title: i.name, sub: i.companies || "no company yet", entity: i.entity, go: `#/clients/People?id=${i.id}` });
    for (const p of kit.sql.all(`SELECT p.name, p.role, p.entity, c.id AS client_id, c.name AS client FROM client_people p JOIN clients c ON c.id = p.client_id WHERE p.individual_id IS NULL AND p.entity IN (${kit.marks}) AND (p.name LIKE ? OR p.passport_no LIKE ? OR p.emirates_id LIKE ?) LIMIT 8`, ...kit.mine, like, like, like))
      out.push({ type: "Client person", title: p.name, sub: `${p.role} · ${p.client}`, entity: p.entity, go: `#/clients/Clients?id=${p.client_id}` });
    for (const p of kit.sql.all(`SELECT name, kind, jurisdiction, entity FROM service_partners WHERE entity IN (${kit.marks}) AND name LIKE ? LIMIT 5`, ...kit.mine, like))
      out.push({ type: "Partner", title: p.name, sub: [p.kind, p.jurisdiction].filter(Boolean).join(" · "), entity: p.entity, go: "#/clients/Partners" });
    return out;
  },

  /** A won sale: propose opening the client file and starting delivery. Filed by the Desk so whoever closed the sale can approve it. */
  onDeal(kit, deal, before) {
    const p = kit.PIPELINES[deal.pipeline];
    if (!before || !p || p.area !== "sales" || !p.won || p.won !== deal.stage || before.stage === deal.stage) return;
    const data = deal.data || {}, visaOnly = /visa/i.test(data.service_line || "") && !/set ?up|formation|licen|company/i.test(data.service_line || "");
    const desk = makeKit(kit.sql, houseUser(kit.sql, "agent:client-onboarding", "Client onboarding"), { system: true, env: kit.env, test: kit.test });
    desk.act({ entity: deal.entity, area: "clients", kind: "client.onboard", title: `Open a client file for ${deal.title} and start delivery`, dedupe: `onboard:${deal.id}`, quiet_days: 3650,
      body: `${deal.ref} reached "${deal.stage}". Approving this opens the client file (or links the existing one), ties it to the deal and its delivery job, and starts the "${PLAYBOOKS[deal.entity === "atc" ? "trade-onboarding" : visaOnly ? "visa" : "setup"].name}" checklist.`,
      payload: { deal_id: deal.id, name: deal.title, playbook: deal.entity === "atc" ? "trade-onboarding" : visaOnly ? "visa" : "setup" } });
  },

  seed(kit) { // invented records only
    const day = (n) => kit.addDays(kit.today, n), has = (e) => kit.mine.includes(e);
    ensurePlaybooks(kit, kit.mine);
    if (has("shortlist")) {
      for (const [name, kind, jurisdiction, services, terms] of [["Sample Free Zone Authority", "free-zone", "Dubai", "Licences, flexi-desks, establishment cards", "Channel partner rates, renewed yearly"],
        ["Sample Northern Free Zone", "free-zone", "Ras Al Khaimah", "Low-cost licences, visa packages", "Standard published fees"], ["Sample Bank, business desk", "bank", "UAE", "Business accounts for new companies", "Introductions by email, 2 to 4 weeks"],
        ["Sample PRO Services", "pro-agent", "Dubai", "Immigration, labour, medical and Emirates ID runs", "Per-transaction fee"], ["Sample Typing Centre", "typing-centre", "Dubai", "Applications, translations, attestations", "Pay per document"],
        ["Sample Audit Firm", "auditor", "UAE", "Audits and corporate tax filings", "Fixed yearly fee"]])
        kit.create("service-partners", { entity: "shortlist", name, kind, jurisdiction, services, terms, contact_name: "Sample Contact", email: "partner@example.com" });
      const a = kit.create("clients", { entity: "shortlist", name: "Sample Trading FZ-LLC", trade_name: "Sample Trading", licence_no: "SAMPLE-10001", authority: "Sample Free Zone Authority", legal_form: "FZ-LLC", activity: "General trading",
        licence_issue: day(-340), licence_expiry: day(25), establishment_card: "SAMPLE-EC-1", establishment_expiry: day(25), tenancy_ref: "SAMPLE-EJ-1", tenancy_expiry: day(55), address: "Sample Business Centre, Dubai", country: "UAE",
        email: "owner@example.com", status: "active", owner_id: kit.user.id, notes: "Sample record." });
      kit.create("client-people", { client_id: a.id, name: "Sample Owner One", role: "shareholder", share_pct: 60, nationality: "Sampleland", passport_no: "X0000001", passport_expiry: day(400), emirates_id: "784-0000-0000001-1", emirates_id_expiry: day(6), visa_expiry: day(6) });
      kit.create("client-people", { client_id: a.id, name: "Sample Owner Two", role: "manager", share_pct: 40, nationality: "Sampleland", passport_no: "X0000002", passport_expiry: day(48) });
      kit.create("client-kyc", { client_id: a.id, risk: "medium", status: "approved", checks: Object.keys(KYC_CHECKS), reviewed_on: day(-720), notes: "Sample review." });
      const b = kit.create("clients", { entity: "shortlist", name: "Sample Consulting LLC", authority: "Sample mainland department", legal_form: "LLC", activity: "Management consultancy", status: "onboarding", owner_id: kit.user.id, notes: "Sample record: being set up." });
      kit.create("client-people", { client_id: b.id, name: "Sample Founder", role: "shareholder", share_pct: 100, nationality: "Sampleland" });
      kit.create("client-kyc", { client_id: b.id, risk: "high", status: "in-progress", checks: ["identity", "address"], notes: "Sample: waiting for proof of funds." });
      kit.createDeal({ pipeline: "shortlist-delivery", title: "Sample Consulting LLC", client_id: b.id, owner_id: kit.user.id, stage: "Name and activity approval", next_action: "Chase name approval", next_date: day(2), data: { service_line: "Mainland setup", visas: "2" } });
      const i = kit.create("clients", { entity: "shortlist", type: "individual", name: "Sample Individual", status: "active", country: "Sampleland", notes: "Sample record: family visa client." });
      kit.create("client-people", { client_id: i.id, name: "Sample Individual", role: "individual", nationality: "Sampleland", passport_no: "X0000003", passport_expiry: day(900), visa_expiry: day(75) });
    }
    if (has("atc")) {
      kit.create("service-partners", { entity: "atc", name: "Sample Trade Partner", kind: "other", jurisdiction: "Sampleland", services: "Trade partner for introductions", contact_name: "Sample Contact" });
      const t = kit.create("clients", { entity: "atc", name: "Sample Agro Exports Ltd", legal_form: "Ltd", activity: "Cashew export", country: "Sampleland", status: "onboarding", owner_id: kit.user.id, notes: "Sample record." });
      kit.create("client-people", { client_id: t.id, name: "Sample Director", role: "director", share_pct: 100, nationality: "Sampleland" });
    }
  },
  exportTables: ["clients", "individuals", "client_people", "client_kyc", "client_links", "client_uploads", "service_partners"],
};
