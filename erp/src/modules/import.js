// Import (owners only, Admin > Import): bring records kept elsewhere (CSV files exported from Supabase's Table Editor, or any CSV)
// into the Desk without them passing through the AI, the chat, GitHub or a log.
//
// Flow: the owner's browser sends one CSV file's text with what it holds (clients, people, vault logins, other records) and a column
// mapping. "preview" works everything out and saves nothing: guessed mapping, which rows match existing clients / people / logins,
// which are new, which have problems. "commit" (only through the Worker, which takes a backup first and passes its id in req.backup)
// saves it in one transaction. Rules kept here:
// - Passwords, PINs, security answers and other secret columns are sealed by the Vault's own code (its routes call kit.seal with the
//   row binding) on the way in. They never go into a history line, the import summary, an error, a preview or notes. A column whose
//   header looks secret can only be sealed or left out.
// - Columns with no Desk field go to the record's notes ("extra details") unless the owner leaves them out.
// - Each import keeps counts only (`imports.counts`), the ids of what it made or filled (`import_items`) and the source ids it saw
//   (`import_refs`, so a logins file that points at companies by their Supabase id finds them). Undo removes what the import made and
//   empties what it filled, except records changed since (they are kept and counted).
// - The assistant can never reach these addresses (jobs.js), and the module refuses anyone but a signed-in owner.
import vault from "./vault.js";

export const MAX_TEXT = 4 * 1024 * 1024, MAX_ROWS = 5000, SHOW_ROWS = 400;
const KINDS = { clients: "Clients and companies", people: "People and contacts", logins: "Vault logins (passwords)", other: "Other records" };

// ---------- CSV ----------
/** RFC 4180 CSV: quoted fields with commas, quotes ("") and line breaks; CRLF or LF; a byte-order mark is dropped. Picks ; or tab
 *  when the header line has more of those than commas. Returns { headers, rows: [[...]] }; blank lines are skipped. */
export function parseCsv(text) {
  let s = String(text ?? ""); if (s.charCodeAt(0) === 0xfeff) s = s.slice(1);
  const first = s.slice(0, s.search(/\r?\n/) + 1 || s.length), count = (c) => first.split(c).length - 1;
  const d = count(";") > count(",") && count(";") >= count("\t") ? ";" : count("\t") > count(",") ? "\t" : ",";
  const out = []; let row = [], cell = "", q = false, i = 0, quoted = false;
  const endCell = () => { row.push(quoted ? cell : cell.trim()); cell = ""; quoted = false; };
  const endRow = () => { endCell(); if (row.some((c) => c !== "")) out.push(row); row = []; };
  while (i < s.length) {
    const c = s[i];
    if (q) { if (c === '"') { if (s[i + 1] === '"') { cell += '"'; i += 2; continue; } q = false; i++; continue; } cell += c; i++; continue; }
    if (c === '"' && cell.trim() === "") { q = true; quoted = true; cell = ""; i++; continue; }
    if (c === d) { endCell(); i++; continue; }
    if (c === "\r" && s[i + 1] === "\n") { endRow(); i += 2; continue; }
    if (c === "\n" || c === "\r") { endRow(); i++; continue; }
    cell += c; i++;
  }
  if (q) throw Object.assign(new Error("The file ends inside a quoted value: it may be cut off. Export it again."), { status: 400 });
  if (cell !== "" || row.length) endRow();
  const [head = [], ...rows] = out, seen = {};
  const headers = head.map((h, n) => { let x = String(h).trim() || `Column ${n + 1}`; if (seen[x]) x = `${x} (${++seen[x]})`; else seen[x] = 1; return x; });
  return { headers, rows: rows.map((r) => headers.map((_, n) => r[n] ?? "")) };
}

// ---------- what each kind of file can map to ----------
const T = (label, extra = {}) => ({ label, ...extra });
const COMMON = { skip: T("Leave out"), extra: T("Keep in notes (extra details)"), source_id: T("Its id in Supabase (to link other files)") };
const COMPANY = { company: T("Company name (links to the client)"), company_ref: T("Company id (from the clients file)") };
export const TARGETS = {
  clients: { name: T("Name", { need: true }), trade_name: T("Trade name"), type: T("Company or individual"), licence_no: T("Licence number"), authority: T("Licensing authority / free zone"),
    legal_form: T("Legal form"), activity: T("Activity"), licence_issue: T("Licence issued", { date: true }), licence_expiry: T("Licence expiry", { date: true }), establishment_card: T("Establishment card number"),
    establishment_expiry: T("Establishment card expiry", { date: true }), address: T("Address"), country: T("Country"), email: T("Email"), phone: T("Phone"), notes: T("Notes"), ...COMMON },
  people: { name: T("Full name"), first_name: T("First name"), last_name: T("Last name"), ...COMPANY, role: T("Role on the company"), share_pct: T("Share %"), nationality: T("Nationality"), dob: T("Date of birth", { date: true }),
    passport_no: T("Passport number"), passport_expiry: T("Passport expiry", { date: true }), emirates_id: T("Emirates ID"), emirates_id_expiry: T("Emirates ID expiry", { date: true }), visa_no: T("Visa number"),
    visa_expiry: T("Visa expiry", { date: true }), email: T("Email"), phone: T("Phone"), notes: T("Notes"), ...COMMON },
  logins: { ...COMPANY, provider: T("Provider (bank, authority, service)"), provider_ref: T("Provider id (from another imported file)"), title: T("Login name"), url: T("Website address"),
    username: T("Username or login email"), password: T("Password", { secret: true }), login_type: T("Type (bank, government...)"), notes: T("Notes"),
    otp_email: T("Code by email: the address"), otp_sms: T("Code by SMS: the number"), security_question: T("Security question"), security_answer: T("Security answer", { secret: true }),
    memorable: T("Memorable word", { secret: true }), pin: T("PIN", { secret: true }), account_id: T("Customer or user number", { secret: true }), recovery_codes: T("Backup codes", { secret: true }),
    other_secret: T("Another secret (sealed as a sign-in step)", { secret: true }),
    login_sets: T("List of logins in one cell (one Vault login each, passwords sealed)", { secret: true }), secret_questions: T("List of security questions and answers (answers sealed)", { secret: true }), ...COMMON },
  other: { title: T("Title"), ...COMPANY, secret: T("Secret: seal it in the Vault", { secret: true }), notes: T("Notes"), ...COMMON },
};
const words = (h) => String(h).replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
/** A header that looks like it holds a secret: such a column is never put into notes. */
export const looksSecret = (h) => /\b(pass|pass ?word|passwd|passcode|pwd|pin|pin ?code|secret|answer|otp ?secret|token|api ?key|cvv|cvc|security ?code|memorable|recovery ?codes?|backup ?codes?|private ?key|totp)\b/.test(words(h)) && !/\b(question|hint|expiry|expires|date|changed|updated)\b/.test(words(h));
const GUESS = {
  any: [[/^(id|uuid|row id)$/, "source_id"], [/^(created at|updated at|inserted at|user id|owner id|created by|deleted at)$/, "skip"]],
  clients: [[/^(name|company|company name|client|client name|legal name|business name|entity name|organisation|organization)$/, "name"], [/trade ?name|brand/, "trade_name"], [/^type$|client type/, "type"],
    [/licen[cs]e (no|number|num)|^licen[cs]e$|trade licen[cs]e/, "licence_no"], [/authority|free ?zone|issuer|jurisdiction/, "authority"], [/legal form|company type|entity type/, "legal_form"], [/activit/, "activity"],
    [/(licen[cs]e).*(issue|start)/, "licence_issue"], [/(licen[cs]e).*(expir|end|valid)|^expiry( date)?$/, "licence_expiry"], [/establishment.*(expir)/, "establishment_expiry"], [/establishment/, "establishment_card"],
    [/address|location/, "address"], [/country/, "country"], [/e ?mail/, "email"], [/phone|mobile|tel/, "phone"], [/^notes?$|remarks|comments?|description/, "notes"]],
  people: [[/^(name|full name|person|contact|contact name)$/, "name"], [/first ?name|given/, "first_name"], [/last ?name|surname|family/, "last_name"],
    [/^(company|company name|client|client name|organisation|organization|employer)$/, "company"], [/^(company|client|org|organisation|organization|business) ?(id|uuid|ref)$/, "company_ref"],
    [/role|position|title|designation/, "role"], [/share|percent|stake/, "share_pct"], [/nationality|citizenship/, "nationality"], [/birth|dob/, "dob"],
    [/passport.*(expir)/, "passport_expiry"], [/passport/, "passport_no"], [/(emirates id|eid).*(expir)/, "emirates_id_expiry"], [/emirates id|^eid/, "emirates_id"], [/visa.*(expir)/, "visa_expiry"], [/visa/, "visa_no"],
    [/e ?mail/, "email"], [/phone|mobile|tel|whatsapp/, "phone"], [/^notes?$|remarks|comments?/, "notes"]],
  logins: [[/^(login sets?|logins|credentials|accounts|users|login details)$/, "login_sets"], [/^(secret|security) questions?( and answers)?$|^questions?$/, "secret_questions"],
    [/^(entity name|authority|free ?zone|issuer)$/, "provider"], [/^(company|company name|client|client name|organisation|organization|business|business name)$/, "company"], [/^(company|client|org|organisation|organization|business) ?(id|uuid|ref)$/, "company_ref"],
    [/^(provider|bank|portal|service|platform|authority|institution|site name|website name)( name)?$/, "provider"], [/^(provider|bank|portal|service|platform|authority|institution) ?(id|uuid|ref)$/, "provider_ref"],
    [/^(title|name|login name|label|account name|account)$/, "title"], [/url|website|link|site|address/, "url"], [/user ?name|login|user ?id|^email$|login email|account email|^user$/, "username"],
    [/^(password|pass|pwd|passcode|passwd)$|^password/, "password"], [/question/, "security_question"], [/answer/, "security_answer"], [/memorable/, "memorable"], [/\bpin\b/, "pin"],
    [/customer (no|number|id)|account (no|number)|cif|user number/, "account_id"], [/backup codes?|recovery codes?/, "recovery_codes"], [/otp.*(mail)|(code|2fa).*(email)/, "otp_email"],
    [/otp.*(phone|sms|mobile)|(code|2fa).*(sms|phone|mobile)|recovery phone|mobile/, "otp_sms"], [/login type|^type$|category/, "login_type"], [/^notes?$|remarks|comments?|description/, "notes"]],
  other: [[/^(title|name|subject|label|document|item)$/, "title"], [/^(company|company name|client|client name|organisation|organization)$/, "company"], [/^(company|client|org) ?(id|uuid|ref)$/, "company_ref"], [/^notes?$|remarks|comments?/, "notes"]],
};
/** The mapping shown first: every header gets a target; secret-looking headers only ever get a secret target or "Leave out". */
export function guessMapping(kind, headers) {
  const used = new Set(), out = {}, multi = new Set(["extra", "skip", "security_question", "security_answer", "other_secret", "secret", "secret_questions"]);
  for (const h of headers) {
    const w = words(h); let t = null;
    for (const [re, target] of [...GUESS.any, ...(GUESS[kind] || [])]) if (re.test(w) && TARGETS[kind][target] && (multi.has(target) || !used.has(target))) { t = target; break; }
    if (looksSecret(h) && !TARGETS[kind][t]?.secret) t = kind === "logins" ? (used.has("password") ? "other_secret" : "password") : kind === "other" ? "secret" : "skip";
    t ||= "extra"; out[h] = t; if (!multi.has(t)) used.add(t);
  }
  return out;
}
function checkMapping(kit, kind, headers, mapping) {
  const map = {}, targets = TARGETS[kind];
  for (const h of headers) {
    const t = mapping?.[h] ?? "extra";
    if (!targets[t]) kit.fail(400, `"${h}" is mapped to something this kind of file does not have`);
    if (looksSecret(h) && !targets[t].secret && t !== "skip") kit.fail(400, `"${h}" looks like it holds secrets: seal it or leave it out (it cannot go into notes or a plain field)`);
    map[h] = t;
  }
  const once = Object.entries(map).filter(([, t]) => !["extra", "skip", "security_question", "security_answer", "other_secret", "secret", "secret_questions"].includes(t)).map(([, t]) => t);
  const twice = once.find((t, n) => once.indexOf(t) !== n); if (twice) kit.fail(400, `Two columns are mapped to "${targets[twice].label}": pick one`);
  if (kind === "clients" && !once.includes("name")) kit.fail(400, "Pick the column that holds the name");
  if (kind === "people" && !once.includes("name") && !once.includes("first_name") && !once.includes("last_name")) kit.fail(400, "Pick the column that holds the name");
  return map;
}

// ---------- values ----------
const key = (s) => String(s ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
const norm = (s) => String(s ?? "").toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, " ").trim();
const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
/** Dates as the Desk keeps them (YYYY-MM-DD) from ISO dates and timestamps (Supabase), DD/MM/YYYY, DD-MM-YYYY, DD.MM.YYYY or "5 Mar 2025". */
export function toDate(v) {
  const s = String(v ?? "").trim(); if (!s) return null;
  const ok = (y, m, d) => { const t = new Date(Date.UTC(+y, +m - 1, +d)); return t.getUTCFullYear() === +y && t.getUTCMonth() === +m - 1 && t.getUTCDate() === +d ? t.toISOString().slice(0, 10) : undefined; };
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T ][\d:.]+(Z|[+-]\d{2}(?::?\d{2})?)?)?$/.exec(s);
  if (m && m[4]) { const ms = Date.parse(s.replace(" ", "T").replace(/([+-]\d{2})(\d{2})$/, "$1:$2")); if (!Number.isNaN(ms)) return new Date(ms + 4 * 36e5).toISOString().slice(0, 10); } // a timestamp with a zone: its Dubai date
  if (m) return ok(m[1], m[2], m[3]);
  m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(s); if (m) return +m[2] > 12 && +m[1] <= 12 ? ok(m[3], m[1], m[2]) : ok(m[3], m[2], m[1]); // day first (UAE), unless only month first makes sense
  m = /^(\d{1,2})[ -]([A-Za-z]{3})[a-z]*[ -,]*(\d{4})$/.exec(s); if (m && MONTHS[m[2].toLowerCase()]) return ok(m[3], MONTHS[m[2].toLowerCase()], m[1]);
  return undefined; // not understood
}
/** Why a date cell needs a look: 03/04/2025 could be 3 April or 4 March (read day first), 04/25/2025 was read month first. */
export function dateDoubt(v) {
  const m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(String(v ?? "").trim()); if (!m) return null;
  const a = +m[1], b = +m[2], name = (d) => new Date(d + "T00:00:00Z").toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
  if (b > 12 && a <= 12) return `read month first as ${name(toDate(v))}`;
  if (a <= 12 && b <= 12 && a !== b) return `could be ${name(toDate(v))} or the other way round (read day first)`;
  return null;
}
/** A JSON cell (Supabase jsonb / arrays) becomes readable lines; anything else stays as it is. */
function readable(v) {
  const s = String(v).trim(); if (!/^[[{]/.test(s)) return s;
  try { const j = JSON.parse(s); if (Array.isArray(j)) return j.map((x) => (typeof x === "object" ? JSON.stringify(x) : String(x))).join(", ");
    if (j && typeof j === "object") return Object.entries(j).map(([k, x]) => `${k}: ${typeof x === "object" ? JSON.stringify(x) : x}`).join("; "); } catch { /* not JSON */ }
  return s;
}
const fnv = (s) => { let h = 0x811c9dc5; for (const c of String(s)) { h ^= c.codePointAt(0); h = Math.imul(h, 0x01000193) >>> 0; } return h.toString(16); };
const LOGIN_TYPE = [[/bank|payment|card|wallet/, "bank"], [/gov|ministry|authority|portal|free ?zone|visa|immigration|tax/, "government"], [/e ?mail|gmail|outlook/, "email"], [/social|facebook|instagram|linkedin|ads/, "social"],
  [/device|wifi|wi fi|router|alarm|office/, "device"], [/app|software|crm|cloud|accounting|zoho/, "business_app"]];
const loginType = (v) => { const w = norm(v); if (!w) return null; if (["bank", "government", "email", "business_app", "social", "device", "other"].includes(w.replace(/ /g, "_"))) return w.replace(/ /g, "_"); for (const [re, t] of LOGIN_TYPE) if (re.test(w)) return t; return "other"; };
const PERSON_ROLES = ["shareholder", "manager", "director", "signatory", "employee", "dependant", "individual", "other"];
const personRole = (v) => { const w = norm(v); if (!w) return null; const hit = PERSON_ROLES.find((r) => w.includes(r)); return hit || (/owner|partner|investor/.test(w) ? "shareholder" : /ceo|gm|general manager|md|managing/.test(w) ? "manager" : /sign/.test(w) ? "signatory" : /staff|employee/.test(w) ? "employee" : "other"); };
const httpsUrl = (v) => { let s = String(v ?? "").trim(); if (!s) return null; if (/^http:\/\//i.test(s)) s = "https://" + s.slice(7); else if (!/^https:\/\//i.test(s)) s = "https://" + s.replace(/^\/+/, "");
  try { const u = new URL(s); return /\./.test(u.hostname) && !/\s/.test(s) ? s.slice(0, 500) : undefined; } catch { return undefined; } };


// ---------- lists inside one cell (Supabase json / jsonb columns) ----------
const KEY_USER = /^(user ?name|user|login|email|e ?mail|user ?id|login ?id|account|account ?name)$/, KEY_LABEL = /^(label|name|title|type|role|description|portal)$/;
const KEY_PASS = /pass|pwd|secret|pin|encrypt|cipher|hash/, KEY_Q = /question|^q$|prompt/, KEY_A = /answer|^a$|response|reply|encrypt|cipher/;
/** A value the old app scrambled with its own key (or hashed): it cannot be used as a password as it is. */
export function looksEncrypted(key, v) {
  const s = String(v ?? "").trim(); if (!s) return false;
  if (/encrypt|cipher|hash/i.test(String(key))) return true;
  return /^(U2FsdGVkX1|\$2[aby]\$|\$argon2|\\x[0-9a-f]{16})/i.test(s) || (/^[A-Za-z0-9+/_-]{40,}={0,2}$/.test(s) && !/\s/.test(s)) || /^[0-9a-f]{24,}:[0-9a-f]{16,}(:[0-9a-f]+)?$/i.test(s);
}
const words2 = (k) => String(k).replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const parseJson = (v) => { try { return JSON.parse(String(v)); } catch { return undefined; } };
/** A cell holding several logins: [{ label, username, password / encrypted_password, ... }]. Returns [{ label, username, password, encrypted, steps, extra }] or null. */
export function loginList(v) {
  let j = parseJson(v); if (j === undefined) return null; if (j && !Array.isArray(j) && typeof j === "object") j = [j]; if (!Array.isArray(j)) return null;
  return j.filter((o) => o && typeof o === "object").map((o) => {
    const x = { label: null, username: null, password: null, encrypted: false, steps: [], extra: [] };
    for (const [k, val] of Object.entries(o)) {
      if (val == null || val === "") continue; const w = words2(k), text = typeof val === "object" ? JSON.stringify(val) : String(val);
      if (KEY_USER.test(w) && !x.username) x.username = text.slice(0, 200);
      else if (KEY_PASS.test(w) && !x.password) { x.password = text; if (looksEncrypted(k, text)) x.encrypted = true; }
      else if (KEY_PASS.test(w) || looksSecret(k)) { x.steps.push({ kind: "other", detail: k, secret: text }); if (looksEncrypted(k, text)) x.encrypted = true; }
      else if (KEY_LABEL.test(w) && !x.label) x.label = text.slice(0, 80);
      else if (/question|answer/.test(w)) { const got = questionList(text); if (got) for (const q of got) { if (q.encrypted) x.encrypted = true; x.steps.push({ kind: "security_question", detail: q.question, secret: q.answer }); } }
      else x.extra.push(`${k}: ${text.slice(0, 500)}`);
    }
    return x;
  });
}
/** A cell holding security questions: [{ question, answer }], { "question": "answer" } or ["question", ...]. Returns [{ question, answer, encrypted }] or null. */
export function questionList(v) {
  const j = typeof v === "string" ? parseJson(v) : v; if (j === undefined || j === null) return null;
  const list = Array.isArray(j) ? j : typeof j === "object" ? (Object.keys(j).some((k) => KEY_Q.test(words2(k)) || KEY_A.test(words2(k))) ? [j] : Object.entries(j).map(([question, answer]) => ({ question, answer }))) : null;
  if (!list) return null;
  return list.map((o) => {
    if (typeof o !== "object" || o === null) return { question: String(o).slice(0, 500), answer: null, encrypted: false };
    let question = null, answer = null, enc = false;
    for (const [k, val] of Object.entries(o)) { if (val == null || val === "") continue; const w = words2(k), text = typeof val === "object" ? JSON.stringify(val) : String(val);
      if (KEY_Q.test(w) && !question) question = text.slice(0, 500); else if (KEY_A.test(w) && !answer) { answer = text; if (looksEncrypted(k, text)) enc = true; } }
    return { question, answer, encrypted: enc };
  }).filter((q) => q.question || q.answer);
}

// ---------- reading one file into planned rows ----------
const owner = (kit) => { if (kit.system || kit.chat || kit.user.role !== "owner" || kit.user.agent_key) kit.fail(403, "Only an owner, signed in, can import"); };
/** Lines "Header: value" for every column kept as extra details (never a secret-looking column). */
const extras = (headers, map, cells) => headers.map((h, n) => (map[h] === "extra" && cells[n] !== "" ? `${h}: ${readable(cells[n])}` : null)).filter(Boolean);

function clientsOf(kit, entity) { try { return kit.sql.all("SELECT id, name, trade_name, licence_no FROM clients WHERE entity = ?", entity); } catch { return []; } }
function findClient(all, name) { const n = norm(name); if (!n) return []; return all.filter((c) => norm(c.name) === n || (c.trade_name && norm(c.trade_name) === n)); }
const refOf = (kit, entity, id, kinds) => (String(id ?? "").trim() ? kit.sql.all(`SELECT * FROM import_refs WHERE entity = ? AND source_id = ?${kinds ? ` AND kind IN (${kinds.map(() => "?").join(",")})` : ""} ORDER BY id DESC LIMIT 1`, entity, String(id).trim(), ...(kinds || []))[0] : null);

/** Works out what each row would do. Saves nothing. */
export function plan(kit, { kind, text, mapping, entity, options = {}, label }) {
  if (!KINDS[kind]) kit.fail(400, `Pick what the file holds: ${Object.keys(KINDS).join(", ")}`);
  if (typeof text !== "string" || !text.trim()) kit.fail(400, "The file is empty");
  if (text.length > MAX_TEXT) kit.fail(413, "The file is over 4 MB: export the table in parts (filter by date or name in Supabase) and import each part");
  let csv; try { csv = parseCsv(text); } catch (e) { kit.fail(400, e.message); }
  if (!csv.headers.length) kit.fail(400, "No header row was found");
  if (csv.rows.length > MAX_ROWS) kit.fail(413, `The file has ${csv.rows.length} rows; up to ${MAX_ROWS} at a time. Export it in parts.`);
  const guessed = guessMapping(kind, csv.headers), map = checkMapping(kit, kind, csv.headers, mapping && Object.keys(mapping).length ? { ...guessed, ...mapping } : guessed);
  const col = (cells, t) => { const n = csv.headers.findIndex((h) => map[h] === t); return n < 0 ? "" : String(cells[n] ?? "").trim(); };
  const cols = (cells, t) => csv.headers.map((h, n) => (map[h] === t ? [h, String(cells[n] ?? "")] : null)).filter(Boolean);
  const clients = clientsOf(kit, entity), seen = new Map(), shares = new Map(), addCompanies = !!options.add_missing_companies, newCompanies = new Map();
  const company = (cells, r) => { // the client a person, login or record belongs to: by id from an earlier file, else by name
    const ref = col(cells, "company_ref"), name = col(cells, "company");
    if (ref) { const hit = refOf(kit, entity, ref, ["clients"]); if (hit) return { id: hit.record_id, name: hit.title }; if (!name) { r.problems.push("company id not found: import the clients file first"); return undefined; } }
    if (!name) return null;
    const hits = findClient(clients, name);
    if (hits.length === 1) return { id: hits[0].id, name: hits[0].name };
    if (hits.length > 1) { r.problems.push(`company name matches ${hits.length} clients: use the company id or rename one`); return undefined; }
    if (addCompanies) { newCompanies.set(norm(name), name); r.notes.push(`adds company: ${name}`); return { create: name, name }; }
    r.problems.push(`company "${name}" is not on the register: import the clients file first, or tick "Add companies that are missing"`); return undefined;
  };
  const dates = (cells, r, fields) => { for (const [h, n] of csv.headers.map((h, n) => [h, n])) if (TARGETS[kind][map[h]]?.date && cells[n] !== "") {
    const d = toDate(cells[n]), doubt = d && dateDoubt(cells[n]);
    if (d) { fields[map[h]] = d; if (doubt) { r.notes.push(`${h} "${cells[n]}" ${doubt}: check it`); r.date_doubt = true; } }
    else { r.notes.push(`${h} not understood as a date: kept in notes`); r.extra.push(`${h}: ${cells[n]}`); } } };
  const rows = csv.rows.map((cells, i) => {
    const r = { n: i + 2, status: "new", label: "", problems: [], notes: [], extra: extras(csv.headers, map, cells), fields: {}, source_id: col(cells, "source_id") || null };
    if (kind === "clients") {
      const f = r.fields; for (const t of ["name", "trade_name", "licence_no", "authority", "legal_form", "activity", "establishment_card", "address", "country", "email", "phone", "notes"]) { const v = col(cells, t); if (v) f[t] = readable(v).slice(0, 2000); }
      const type = norm(col(cells, "type")); if (type) f.type = /individual|person|natural/.test(type) ? "individual" : "company";
      dates(cells, r, f); r.label = f.name || "";
      if (!f.name) r.problems.push("no name");
      const dupKey = f.licence_no ? `L${key(f.licence_no)}` : `N${norm(f.name)}`;
      const byLic = f.licence_no ? clients.filter((c) => c.licence_no && key(c.licence_no) === key(f.licence_no)) : [], hits = byLic.length ? byLic : findClient(clients, f.name);
      if (hits.length > 1) r.problems.push(`matches ${hits.length} clients on the register`);
      else if (hits.length === 1) { r.status = "match"; r.match = { type: "client", id: hits[0].id, name: hits[0].name }; }
      if (seen.has(dupKey)) { r.status = "duplicate"; r.notes.push(`same as row ${seen.get(dupKey)}`); } else seen.set(dupKey, r.n);
    } else if (kind === "people") {
      const f = r.fields; for (const t of ["nationality", "passport_no", "emirates_id", "visa_no", "email", "phone", "notes"]) { const v = col(cells, t); if (v) f[t] = readable(v).slice(0, 2000); }
      f.name = col(cells, "name") || [col(cells, "first_name"), col(cells, "last_name")].filter(Boolean).join(" ");
      if (!f.name) { delete f.name; r.problems.push("no name"); }
      dates(cells, r, f); r.label = f.name || "";
      const role = personRole(col(cells, "role")), share = col(cells, "share_pct");
      if (role) r.role = role;
      if (share) { const p = Number(share.replace(/[%\s]/g, "")); if (Number.isFinite(p) && p >= 0 && p <= 100) r.share = p; else { r.notes.push("share not understood: kept in notes"); r.extra.push(`Share: ${share}`); } }
      const co = company(cells, r); if (co) r.company = co; else if (co === undefined) r.status = "problem";
      const all = kit.sql.all("SELECT id, name, passport_no, emirates_id, visa_no FROM individuals WHERE entity = ?", entity);
      const byId = all.filter((p) => ["passport_no", "emirates_id", "visa_no"].some((k) => key(f[k]) && key(p[k]) === key(f[k]))), hits = byId.length ? byId : all.filter((p) => f.name && norm(p.name) === norm(f.name));
      if (hits.length > 1) r.problems.push(`matches ${hits.length} people on the register: add a passport or Emirates ID number`);
      else if (hits.length === 1) { r.status = "match"; r.match = { type: "person", id: hits[0].id, name: hits[0].name }; }
      const dupKey = ["passport_no", "emirates_id"].map((k) => key(f[k])).find(Boolean) || `N${norm(f.name)}|${norm(r.company?.name)}`;
      if (seen.has(dupKey)) { r.status = "duplicate"; r.notes.push(`same as row ${seen.get(dupKey)}`); } else seen.set(dupKey, r.n);
      if (r.share != null && r.company && r.status !== "duplicate") { // a company's shares never pass 100%: the person is still linked, the share is left for the owner to set
        const ck = r.company.id ? `c${r.company.id}` : `n${norm(r.company.name)}`;
        const linked = r.match && r.company.id && kit.sql.all("SELECT 1 FROM client_people WHERE client_id = ? AND individual_id = ?", r.company.id, r.match.id).length;
        if (!linked) {
          if (!shares.has(ck)) shares.set(ck, r.company.id ? kit.sql.all("SELECT COALESCE(SUM(share_pct), 0) AS s FROM client_people WHERE client_id = ?", r.company.id)[0].s : 0);
          const total = Math.round((shares.get(ck) + r.share) * 100) / 100;
          if (total > 100) { r.notes.push(`share ${r.share}% left out: ${r.company.name}'s shares would add up to ${total}%, set it on the company`); r.shareNote = `Share in the imported file: ${r.share}% (left out: the company's shares would have passed 100%)`; r.share = null; }
          else shares.set(ck, total);
        }
      }
    } else if (kind === "logins") {
      const co = company(cells, r);
      const providerRef = col(cells, "provider_ref"), provRef = providerRef ? refOf(kit, entity, providerRef) : null;
      if (providerRef && !provRef) r.notes.push("provider id not found in earlier imports");
      const url = col(cells, "url"), u = url ? httpsUrl(url) : null;
      if (url && u === undefined) { r.notes.push("website address not understood: kept in notes"); r.extra.push(`Website: ${url}`); }
      const base = { provider: col(cells, "provider") || provRef?.title || null, url: u || null, notes: col(cells, "notes") || null, login_type: loginType(col(cells, "login_type")) };
      let host = null; try { host = base.url ? new URL(base.url).hostname.replace(/^www\./, "") : null; } catch { /* none */ }
      const steps = [];
      const qs = cols(cells, "security_question"), as = cols(cells, "security_answer");
      for (let k = 0; k < Math.max(qs.length, as.length); k++) if ((qs[k]?.[1] || "") !== "" || (as[k]?.[1] || "") !== "") steps.push({ kind: "security_question", detail: qs[k]?.[1] || null, secret: as[k]?.[1] || null });
      for (const [t, kindOf] of [["memorable", "memorable"], ["pin", "pin"], ["account_id", "account_id"], ["recovery_codes", "recovery_codes"]]) for (const [h, v] of cols(cells, t)) if (v !== "") steps.push({ kind: kindOf, detail: h, secret: v });
      for (const [h, v] of cols(cells, "other_secret")) if (v !== "") steps.push({ kind: "other", detail: h, secret: v });
      for (const [t, kindOf] of [["otp_email", "otp_email"], ["otp_sms", "otp_sms"]]) for (const [, v] of cols(cells, t)) if (v !== "") steps.push({ kind: kindOf, detail: v.slice(0, 500), secret: null });
      let encrypted = false;
      for (const [h, v] of cols(cells, "secret_questions")) if (v.trim()) { const got = questionList(v); if (got === null) r.notes.push(`${h} not readable as a list: sealed as it is`), steps.push({ kind: "other", detail: h, secret: v }); else { for (const q of got) { if (q.encrypted) encrypted = true; steps.push({ kind: "security_question", detail: q.question, secret: q.answer }); } } }
      const pass = cols(cells, "password").find(([, v]) => v !== "")?.[1] || null;
      if (pass && looksEncrypted("password", pass)) encrypted = true;
      let sets = null; const setsCell = col(cells, "login_sets");
      if (setsCell) { sets = loginList(setsCell); if (sets === null) r.problems.push("the list of logins could not be read"); else if (sets.some((x) => x.encrypted)) encrypted = true; }
      const plain = col(cells, "username") || null;
      const titleOf = (username, label, many) => (col(cells, "title") || [base.provider || host || "Login", label && many ? `- ${label}` : "", username ? `(${username})` : ""].filter(Boolean).join(" ")).slice(0, 200);
      r.items = sets && sets.length ? sets.map((x) => ({ ...base, title: titleOf(x.username, x.label, sets.length > 1), username: x.username, password: x.password || (sets.length === 1 ? pass : null), notes: [base.notes, ...x.extra].filter(Boolean).join("\n") || null, steps: [...steps, ...x.steps] }))
        : [{ ...base, title: titleOf(plain, null, false), username: plain, password: pass, steps }];
      if (encrypted) r.problems.push("the passwords look encrypted by the old app: they would arrive still scrambled. Ask Claude before importing");
      r.label = `${r.items.length > 1 ? `${r.items.length} logins: ` : ""}${r.items[0].title}${co?.name ? ` · ${co.name}` : ""}`;
      r.sealed = r.items.reduce((n, it) => n + (it.password ? 1 : 0) + it.steps.filter((x) => x.secret).length, 0);
      if (r.items.every((it) => !it.password && !it.steps.length && !it.username && !it.url)) r.problems.push("nothing to keep: no password, username, address or sign-in step");
      if (co === undefined) r.status = "problem"; else if (co) r.company = co;
      if (co !== undefined) {
        const cid = co?.id ?? null, dups = r.items.map((it) => !co?.create && kit.sql.all("SELECT id FROM vault_items WHERE entity = ? AND COALESCE(client_id, 0) = ? AND lower(title) = lower(?) AND lower(COALESCE(username, '')) = lower(?)", entity, cid || 0, it.title, it.username || "")[0]);
        if (dups.every(Boolean)) { r.status = "duplicate"; r.match = { type: "login", id: dups[0].id, name: r.items[0].title }; r.notes.push("already in the Vault: left as it is"); }
        else if (dups.some(Boolean)) { r.items = r.items.filter((_, k) => !dups[k]); r.notes.push(`${dups.filter(Boolean).length} of its logins already in the Vault: left out`); }
      }
      const dupKey = `${norm(co?.name)}|${r.items.map((it) => `${norm(it.title)}/${norm(it.username)}`).join("|")}`;
      if (r.status !== "duplicate") { if (seen.has(dupKey)) { r.status = "duplicate"; r.notes.push(`same as row ${seen.get(dupKey)}`); } else seen.set(dupKey, r.n); }
    } else {
      const co = company(cells, r);
      const firstExtra = csv.headers.findIndex((h, n) => map[h] === "extra" && cells[n] !== ""); // never a secret column's value
      r.fields.title = (col(cells, "title") || (firstExtra >= 0 ? readable(cells[firstExtra]) : "") || `Row ${r.n}`).slice(0, 200);
      r.fields.notes = col(cells, "notes") || null;
      r.secretLines = cols(cells, "secret").filter(([, v]) => v !== "").map(([h, v]) => `${h}: ${v}`);
      r.sealed = r.secretLines.length;
      r.label = r.fields.title + (co?.name ? ` · ${co.name}` : "");
      if (co === undefined) r.status = "problem"; else if (co) r.company = co;
      r.data = Object.fromEntries(csv.headers.map((h, n) => (map[h] === "extra" && cells[n] !== "" ? [h, readable(cells[n]).slice(0, 4000)] : null)).filter(Boolean));
      const hash = fnv(JSON.stringify([r.fields.title, r.data, r.fields.notes]));
      const src = String(label || "Imported").slice(0, 120);
      if (kit.sql.all("SELECT 1 FROM import_records WHERE entity = ? AND source = ? AND hash = ?", entity, src, hash).length) { r.status = "duplicate"; r.notes.push("already imported"); }
      else if (seen.has(hash)) { r.status = "duplicate"; r.notes.push(`same as row ${seen.get(hash)}`); } else seen.set(hash, r.n);
      r.hash = hash; r.source = src;
    }
    if (r.problems.length) r.status = "problem";
    return r;
  });
  return { kind, headers: csv.headers, mapping: map, guessed, rows, newCompanies: [...newCompanies.values()] };
}

/** What the browser sees: no secret value, no extra details; examples per column, with secret columns hidden. */
function previewOut(p, cells0) {
  const count = (s) => p.rows.filter((r) => r.status === s).length;
  return { kind: p.kind, headers: p.headers, mapping: p.mapping, guessed: p.guessed,
    targets: Object.entries(TARGETS[p.kind]).map(([value, t]) => ({ value, label: t.label, secret: !!t.secret, need: !!t.need })),
    columns: p.headers.map((h, n) => ({ header: h, secret_looking: looksSecret(h), example: TARGETS[p.kind][p.mapping[h]]?.secret || looksSecret(h) ? (cells0.some((c) => c[n]) ? "(hidden)" : "") : (cells0.map((c) => c[n]).find((v) => v) || "").slice(0, 80) })),
    counts: { rows: p.rows.length, new: count("new"), match: count("match"), duplicate: count("duplicate"), problem: count("problem"), sealed: p.rows.filter((r) => r.status !== "problem" && r.status !== "duplicate").reduce((s, r) => s + (r.sealed || 0), 0), new_companies: p.newCompanies.length, date_doubts: p.rows.filter((r) => r.date_doubt).length },
    rows: p.rows.slice(0, SHOW_ROWS).map((r) => ({ n: r.n, status: r.status, label: r.label, match: r.match || null, company: r.company?.name || null, problems: r.problems, notes: r.notes, sealed: r.sealed || 0, extra: r.extra.length, date_doubt: !!r.date_doubt })),
    more: Math.max(0, p.rows.length - SHOW_ROWS) };
}

// ---------- saving ----------
const vroute = (kit, name, m, body, id) => vault.routes[name](kit, { m, id, sub: undefined, body, q: {} }).data;
function track(kit, imp, resource, id, action = "create", fields = null) {
  const t = kit.now(); kit.sql.run("INSERT INTO import_items (entity, import_id, resource, record_id, action, fields, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?)", imp.entity, imp.id, resource, id, action, fields ? JSON.stringify(fields) : null, t, t);
}
const TABLE = { clients: "clients", companies: "companies", individuals: "individuals", "client-people": "client_people", "vault-items": "vault_items", "import-records": "import_records" };
function ref(kit, imp, kind, source_id, resource, record_id, title) {
  if (!source_id) return; const t = kit.now();
  kit.sql.run("INSERT INTO import_refs (entity, import_id, kind, source_id, resource, record_id, title, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?)", imp.entity, imp.id, kind, String(source_id).slice(0, 200), resource, record_id, String(title || "").slice(0, 200), t, t);
}
/** Fill only what is empty on an existing record; remembers which fields (and a fingerprint of what went in) so Undo can empty them again. */
function fill(kit, imp, resource, rec, given) {
  const set = {}; for (const [f, v] of Object.entries(given)) if (v != null && v !== "" && (rec[f] == null || rec[f] === "")) set[f] = v;
  if (!Object.keys(set).length) return 0;
  kit.update(resource, rec.id, set);
  track(kit, imp, resource, rec.id, "fill", Object.fromEntries(Object.entries(set).map(([f, v]) => [f, fnv(v)])));
  return Object.keys(set).length;
}
const withExtra = (notes, extra) => [notes, extra.length ? `Imported details:\n${extra.join("\n")}` : null].filter(Boolean).join("\n\n").slice(0, 4000) || null;

export function commit(kit, input, backup) {
  const entity = kit.entityOf(input.entity), p = plan(kit, { ...input, entity }), t = kit.now();
  if (p.rows.some((r) => r.sealed && r.status !== "problem" && r.status !== "duplicate")) try { kit.seal("check", "check"); } catch { kit.fail(503, "The vault key is not set up, so passwords cannot be sealed. Nothing was imported."); }
  kit.sql.run("INSERT INTO imports (entity, kind, label, status, backup_id, created_by, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?)", entity, p.kind, String(input.label || KINDS[p.kind]).slice(0, 120), "saving", backup || null, kit.user.id, t, t);
  const imp = { id: kit.sql.all("SELECT last_insert_rowid() AS id")[0].id, entity };
  const c = { rows: p.rows.length, created: 0, matched: 0, filled_fields: 0, linked: 0, companies_added: 0, logins: 0, steps: 0, sealed: 0, records: 0, duplicates: 0, problems: 0, failed: 0 };
  const failures = [], madeCompanies = new Map();
  const clientFor = (r) => {
    if (!r.company) return null; if (r.company.id) return r.company.id;
    const k = norm(r.company.create); if (madeCompanies.has(k)) return madeCompanies.get(k);
    const id = newClient(kit, imp, { entity, name: r.company.create, type: "company" }); madeCompanies.set(k, id); c.companies_added++; return id;
  };
  for (const r of p.rows) {
    if (r.status === "problem") { c.problems++; continue; }
    if (r.status === "duplicate") { c.duplicates++; continue; }
    try { kit.atomic(() => {
      if (p.kind === "clients") {
        if (r.match) { const rec = kit.sql.all("SELECT * FROM clients WHERE id = ?", r.match.id)[0]; c.filled_fields += fill(kit, imp, "clients", rec, { ...r.fields, notes: withExtra(r.fields.notes, r.extra) }); c.matched++; ref(kit, imp, "clients", r.source_id, "clients", rec.id, rec.name); }
        else { const id = newClient(kit, imp, { entity, ...r.fields, notes: withExtra(r.fields.notes, r.extra) }); c.created++; ref(kit, imp, "clients", r.source_id, "clients", id, r.fields.name); }
      } else if (p.kind === "people") {
        const { notes, ...f } = r.fields, cid = clientFor(r); let pid;
        if (r.match) { pid = r.match.id; c.filled_fields += fill(kit, imp, "individuals", kit.sql.all("SELECT * FROM individuals WHERE id = ?", pid)[0], { ...f, notes: withExtra(notes, r.extra) }); c.matched++; }
        else { pid = kit.create("individuals", { entity, ...f, notes: withExtra(notes, r.extra) }).id; track(kit, imp, "individuals", pid); c.created++; }
        if (cid && !kit.sql.all("SELECT 1 FROM client_people WHERE client_id = ? AND individual_id = ?", cid, pid).length) {
          const link = kit.create("client-people", { client_id: cid, individual_id: pid, roles: [r.role || "other"], ...(r.share != null ? { share_pct: r.share } : {}), ...(r.shareNote ? { notes: r.shareNote } : {}) });
          track(kit, imp, "client-people", link.id); c.linked++;
        }
        ref(kit, imp, "people", r.source_id, "individuals", pid, f.name);
      } else if (p.kind === "logins") {
        const cid = clientFor(r); let first = null;
        for (const f of r.items) {
          const it = vroute(kit, "vault-items", "POST", { entity, kind: "login", title: f.title, url: f.url, username: f.username, provider: f.provider, login_type: f.login_type, client_id: cid, notes: withExtra(f.notes, r.extra), ...(f.password ? { secret: f.password } : {}) }).item;
          track(kit, imp, "vault-items", it.id); c.logins++; c.created++; if (f.password) c.sealed++; first ||= it;
          for (const s of f.steps) { vroute(kit, "vault-factors", "POST", { item_id: it.id, kind: s.kind, detail: s.detail, ...(s.secret ? { secret: s.secret } : {}) }); c.steps++; if (s.secret) c.sealed++; }
        }
        if (first) ref(kit, imp, "logins", r.source_id, "vault-items", first.id, first.title);
      } else {
        const cid = clientFor(r), tt = kit.now();
        kit.sql.run("INSERT INTO import_records (entity, import_id, source, title, client_id, data, notes, hash, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)", entity, imp.id, r.source, r.fields.title, cid, JSON.stringify(r.data), r.fields.notes, r.hash, tt, tt);
        const rid = kit.sql.all("SELECT last_insert_rowid() AS id")[0].id; track(kit, imp, "import-records", rid); c.records++; c.created++;
        if (r.secretLines.length) {
          const it = vroute(kit, "vault-items", "POST", { entity, kind: "note", title: `${r.fields.title} (imported secret parts)`.slice(0, 200), client_id: cid, notes: `Sealed from the import "${r.source}", row ${r.n}.`, secret: r.secretLines.join("\n") }).item;
          kit.sql.run("UPDATE import_records SET vault_item_id = ? WHERE id = ?", it.id, rid); track(kit, imp, "vault-items", it.id); c.sealed += r.secretLines.length;
        }
        ref(kit, imp, "other", r.source_id, "import-records", rid, r.fields.title);
      }
    }); } catch (e) { if (!(e?.status >= 400 && e.status < 500)) throw e; c.failed++; failures.push({ n: r.n, why: String(e.message).slice(0, 200) }); }
  }
  // the moment each record was left in: Undo keeps any record changed after this
  for (const it of kit.sql.all("SELECT id, resource, record_id FROM import_items WHERE import_id = ?", imp.id)) {
    const rec = kit.sql.all(`SELECT updated_at FROM ${TABLE[it.resource]} WHERE id = ?`, it.record_id)[0];
    kit.sql.run("UPDATE import_items SET stamp = ? WHERE id = ?", rec?.updated_at || null, it.id);
  }
  kit.sql.run("UPDATE imports SET status = 'done', counts = ?, updated_at = ? WHERE id = ?", JSON.stringify(c), kit.now(), imp.id);
  kit.log("import", "imports", imp.id, entity, null, { kind: p.kind, ...c, backup: backup || null }); // counts only
  return { import: shapeImport(kit, kit.sql.all("SELECT * FROM imports WHERE id = ?", imp.id)[0]), failures };
}
function newClient(kit, imp, body) {
  const had = kit.sql.all("SELECT id FROM companies WHERE entity = ? AND lower(name) = lower(?)", body.entity, body.name)[0];
  const rec = kit.create("clients", body); track(kit, imp, "clients", rec.id);
  const co = kit.sql.all("SELECT company_id FROM clients WHERE id = ?", rec.id)[0]?.company_id;
  if (co && !had) track(kit, imp, "companies", co); // the shared company list entry the client register made with it
  return rec.id;
}

// ---------- undo ----------
const LINKED = [["client_people", "client_id"], ["client_people", "holder_client_id"], ["vault_items", "client_id"], ["client_kyc", "client_id"], ["subscriptions", "client_id"], ["book_clients", "client_id"], ["invoices", "client_id"], ["deals", "client_id"]];
export function undo(kit, id) {
  const imp = kit.sql.all(`SELECT * FROM imports WHERE id = ? AND entity IN (${kit.marks})`, +id, ...kit.mine)[0] || kit.fail(404, "No such import");
  if (imp.status !== "done") kit.fail(409, "This import was already undone");
  const items = kit.sql.all("SELECT * FROM import_items WHERE import_id = ? ORDER BY id DESC", imp.id), mine = new Set(items.filter((i) => i.action === "create").map((i) => `${i.resource}:${i.record_id}`));
  const c = { removed: 0, emptied_fields: 0, kept_changed: 0, kept_in_use: 0, gone: 0 };
  return kit.atomic(() => {
    for (const it of items) {
      const table = TABLE[it.resource], rec = kit.sql.all(`SELECT * FROM ${table} WHERE id = ?`, it.record_id)[0];
      if (!rec) { c.gone++; continue; }
      if (it.action === "fill") {
        const fields = kit.parse(it.fields, {}), back = Object.keys(fields).filter((f) => rec[f] != null && fnv(rec[f]) === fields[f]);
        if (back.length < Object.keys(fields).length) c.kept_changed++;
        if (back.length) { kit.update(it.resource, rec.id, Object.fromEntries(back.map((f) => [f, null]))); c.emptied_fields += back.length; }
        continue;
      }
      if (it.stamp && rec.updated_at !== it.stamp) { c.kept_changed++; continue; }
      if (it.resource === "clients" && LINKED.some(([t, col]) => { try { return kit.sql.all(`SELECT id FROM ${t} WHERE ${col} = ?`, rec.id).some((x) => !mine.has(`${{ client_people: "client-people", vault_items: "vault-items" }[t] || t}:${x.id}`)); } catch { return false; } })
        || it.resource === "clients" && kit.sql.all("SELECT 1 FROM files WHERE ref_type = 'client' AND ref_id = ? LIMIT 1", rec.id).length
        || it.resource === "individuals" && kit.sql.all("SELECT id FROM client_people WHERE individual_id = ?", rec.id).some((x) => !mine.has(`client-people:${x.id}`))
        || it.resource === "companies" && kit.sql.all("SELECT 1 FROM clients WHERE company_id = ? UNION ALL SELECT 1 FROM contacts WHERE company_id = ? UNION ALL SELECT 1 FROM deals WHERE company_id = ? LIMIT 1", rec.id, rec.id, rec.id).length) { c.kept_in_use++; continue; }
      if (it.resource === "vault-items") vroute(kit, "vault-items", "DELETE", {}, rec.id);
      else if (it.resource === "import-records") { kit.sql.run("DELETE FROM import_records WHERE id = ?", rec.id); kit.log("delete", "import-records", rec.id, rec.entity, null, { title: rec.title }); }
      else { kit.remove(it.resource, rec.id); if (it.resource === "individuals") kit.sql.run("DELETE FROM dated_items WHERE ref_type = 'individual' AND ref_id = ?", rec.id); }
      c.removed++;
    }
    kit.sql.run("DELETE FROM import_refs WHERE import_id = ?", imp.id);
    kit.sql.run("UPDATE imports SET status = 'undone', undone_at = ?, undone_by = ?, undo_counts = ?, updated_at = ? WHERE id = ?", kit.now(), kit.user.id, JSON.stringify(c), kit.now(), imp.id);
    kit.log("undo", "imports", imp.id, imp.entity, { status: "done" }, { status: "undone", ...c });
    return { undone: true, ...c };
  });
}

function shapeImport(kit, i) { return { ...i, kind_label: KINDS[i.kind], counts: kit.parse(i.counts, {}), undo_counts: kit.parse(i.undo_counts, null), by: kit.userName(i.created_by) }; }

function route(kit, req) {
  owner(kit);
  const { m, id, sub, body, q } = req, sql = kit.sql;
  if (m === "GET" && !id) return kit.ok({ imports: sql.all(`SELECT * FROM imports WHERE entity IN (${kit.marks}) ORDER BY id DESC LIMIT 200`, ...kit.mine).map((i) => shapeImport(kit, i)),
    kinds: Object.entries(KINDS).map(([value, label]) => ({ value, label })), records: sql.all(`SELECT COUNT(*) AS n FROM import_records WHERE entity IN (${kit.marks})`, ...kit.mine)[0].n, test: kit.test });
  if (m === "GET" && id === "records") {
    const where = [`entity IN (${kit.marks})`], args = [...kit.mine];
    if (q.q) { where.push("(title LIKE ? OR data LIKE ? OR source LIKE ?)"); args.push(...Array(3).fill(`%${q.q}%`)); }
    if (q.client_id) { where.push("client_id = ?"); args.push(+q.client_id); }
    const recs = sql.all(`SELECT * FROM import_records WHERE ${where.join(" AND ")} ORDER BY source, title LIMIT 1000`, ...args);
    const names = Object.fromEntries((recs.some((r) => r.client_id) ? clientsOfAny(kit) : []).map((c) => [c.id, c.name]));
    return kit.ok({ records: recs.map((r) => ({ ...r, data: kit.parse(r.data, {}), client_name: r.client_id ? names[r.client_id] || null : null })) });
  }
  if (m === "GET" && id) return kit.ok({ import: shapeImport(kit, sql.all(`SELECT * FROM imports WHERE id = ? AND entity IN (${kit.marks})`, +id, ...kit.mine)[0] || kit.fail(404, "No such import")) });
  if (m === "POST" && !id) {
    const input = { kind: body.kind, text: body.text, mapping: body.mapping, entity: kit.entityOf(body.entity), options: body.options || {}, label: body.label };
    if (body.op === "preview" || body.op === "check") { const p = plan(kit, input); return kit.ok(body.op === "check" ? { ok: true, counts: previewOut(p, []).counts } : previewOut(p, parseCsv(body.text).rows.slice(0, 50))); }
    if (body.op === "commit") {
      if (!req.backup && !kit.test) kit.fail(409, "An import is saved only right after a backup. Use the Import screen (it backs up first).");
      if (body.confirm !== true) kit.fail(400, "Confirm the import first");
      return kit.ok(commit(kit, input, req.backup || null), 201);
    }
    kit.fail(400, "Say what to do: preview or commit");
  }
  if (m === "POST" && id && sub === "undo") return kit.ok(undo(kit, id));
  kit.fail(405, "Not supported");
}
function clientsOfAny(kit) { try { return kit.sql.all(`SELECT id, name FROM clients WHERE entity IN (${kit.marks})`, ...kit.mine); } catch { return []; } }

export default {
  id: "import", label: "Import", area: "core",
  schema: `;CREATE TABLE IF NOT EXISTS imports (id INTEGER PRIMARY KEY AUTOINCREMENT, entity TEXT NOT NULL, kind TEXT NOT NULL, label TEXT, status TEXT NOT NULL DEFAULT 'saving', counts TEXT, backup_id TEXT,
    created_by INTEGER, undone_at TEXT, undone_by INTEGER, undo_counts TEXT, created_at TEXT, updated_at TEXT);
  CREATE TABLE IF NOT EXISTS import_items (id INTEGER PRIMARY KEY AUTOINCREMENT, entity TEXT NOT NULL, import_id INTEGER NOT NULL, resource TEXT NOT NULL, record_id INTEGER NOT NULL, action TEXT NOT NULL,
    fields TEXT, stamp TEXT, created_at TEXT, updated_at TEXT);
  CREATE INDEX IF NOT EXISTS import_items_import ON import_items (import_id);
  CREATE TABLE IF NOT EXISTS import_refs (id INTEGER PRIMARY KEY AUTOINCREMENT, entity TEXT NOT NULL, import_id INTEGER NOT NULL, kind TEXT NOT NULL, source_id TEXT NOT NULL, resource TEXT NOT NULL,
    record_id INTEGER NOT NULL, title TEXT, created_at TEXT, updated_at TEXT);
  CREATE INDEX IF NOT EXISTS import_refs_source ON import_refs (entity, source_id);
  CREATE TABLE IF NOT EXISTS import_records (id INTEGER PRIMARY KEY AUTOINCREMENT, entity TEXT NOT NULL, import_id INTEGER, source TEXT NOT NULL, title TEXT NOT NULL, client_id INTEGER, data TEXT, notes TEXT,
    hash TEXT, vault_item_id INTEGER, created_at TEXT, updated_at TEXT);
  CREATE INDEX IF NOT EXISTS import_records_entity ON import_records (entity, source);`,
  routes: { "data-import": route },
  search(kit, term, like) {
    if (kit.user.role !== "owner") return [];
    return kit.sql.all(`SELECT id, entity, source, title FROM import_records WHERE entity IN (${kit.marks}) AND (title LIKE ? OR data LIKE ?) LIMIT 8`, ...kit.mine, like, like)
      .map((r) => ({ type: "Imported record", title: r.title, sub: r.source, entity: r.entity, go: `#/admin/Import?records=1&q=${encodeURIComponent(term)}` }));
  },
};
