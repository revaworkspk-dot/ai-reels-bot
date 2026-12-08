// Vault: shared logins, portal accounts, API keys and secure notes, plus the document library.
// Rules this file keeps: a secret is sealed (kit.seal) before it is stored; no list, sheet, search result, task, proposal or history
// line ever carries one; the only way out is `reveal`, which checks who is asking and writes a history line. Every address starts
// with "vault": the assistant may list, add and change items (owners' decision 8 Dec) but is barred from reveal, rekey and the
// access report (see jobs.js). History lines are written here, not by the kernel's generic
// resource code, so they hold the names of the fields that changed and nothing else.
const KINDS = ["login", "portal", "api_key", "note"];
const KIND_LABEL = { login: "Login", portal: "Portal", api_key: "API key", note: "Secure note" };
/** What sort of account a login is. `asks` is what such accounts usually need, in the order a person would be asked about it. */
const LOGIN_TYPES = {
  bank: { label: "Bank or payment account", asks: ["account_id", "memorable", "security_question", "otp_sms", "push", "pin", "recovery_codes"] },
  government: { label: "Government, free zone or authority portal", asks: ["otp_email", "otp_sms", "push", "recovery_contact"] },
  email: { label: "Email account", asks: ["authenticator", "otp_sms", "passkey", "recovery_codes", "recovery_contact"] },
  business_app: { label: "Business software (accounting, CRM, cloud)", asks: ["otp_email", "authenticator", "passkey", "recovery_codes"] },
  social: { label: "Social media or ads account", asks: ["authenticator", "otp_sms", "recovery_codes", "recovery_contact"] },
  device: { label: "Device, Wi-Fi or office system", asks: ["pin"] },
  other: { label: "Something else", asks: [] },
};
/** The ways into an account besides the main password. `secret`: the value is sealed and shown to people only; `detail`: what the plain
 *  description is about (never secret); `holder`: whose inbox, phone or device it depends on. */
const FACTORS = {
  otp_email: { label: "One-time code by email", detail: "Email address the code goes to", holder: true },
  otp_sms: { label: "One-time code by SMS or call", detail: "Phone number the code goes to", holder: true },
  authenticator: { label: "Code from an authenticator app", detail: "Which app, on whose phone", holder: true, secret: "Setup key (better kept off this vault: it would let one person hold both factors)" },
  push: { label: "Approve on a phone app", detail: "Which app (e.g. UAE Pass, the bank's app), on whose phone", holder: true },
  passkey: { label: "Passkey or security key", detail: "Which device or key, and where it is kept", holder: true },
  security_question: { label: "Security question", detail: "The question", secret: "The answer (a random answer is safest)" },
  memorable: { label: "Memorable word or phrase", detail: "What the site calls it", secret: "The word or phrase" },
  pin: { label: "PIN", detail: "What it is for (e.g. phone banking, card, alarm)", secret: "The PIN" },
  recovery_codes: { label: "Backup or recovery codes", detail: "Where they came from and when", secret: "The codes" },
  account_id: { label: "Customer, company or user number", detail: "What the site calls it", secret: "The number" },
  recovery_contact: { label: "Account recovery email or phone", detail: "The address or number", holder: true },
  other: { label: "Other step", detail: "What it is", secret: "Secret part, if any" },
};
const missingFor = (type, factors) => (LOGIN_TYPES[type]?.asks || []).filter((k) => !factors.some((f) => f.kind === k)).map((k) => ({ kind: k, label: FACTORS[k].label }));
const TEXT = { title: 200, url: 500, username: 200, notes: 4000, otp_note: 500, client_name: 200, login_type: 40, provider: 120 };
/** Who a login is with, worked out from its address: the authority, free zone, bank or service. Unknown sites get their domain name. */
const PROVIDERS = [[/(^|\.)tax\.gov\.ae$|emaratax/, "FTA (EmaraTax)"], [/(^|\.)mohre\.gov\.ae$/, "MOHRE"], [/(^|\.)icp\.gov\.ae$/, "ICP"], [/(^|\.)gdrfad\.gov\.ae$/, "GDRFA Dubai"],
  [/(^|\.)(dubaided\.gov\.ae|ded\.ae|invest\.dubai\.ae|det\.gov\.ae)$/, "Dubai Economy and Tourism"], [/(^|\.)dubailand\.gov\.ae$/, "Dubai Land Department (Ejari)"], [/(^|\.)dewa\.gov\.ae$/, "DEWA"],
  [/(^|\.)uaepass\.ae$/, "UAE Pass"], [/(^|\.)dmcc\.ae$/, "DMCC"], [/(^|\.)ifza\.com$/, "IFZA"], [/(^|\.)meydanfz\.ae$/, "Meydan Free Zone"], [/(^|\.)rakez\.com$/, "RAKEZ"], [/(^|\.)shams\.ae$/, "SHAMS"],
  [/(^|\.)adgm\.com$/, "ADGM"], [/(^|\.)difc\.ae$/, "DIFC"], [/(^|\.)jafza\.ae$/, "JAFZA"], [/(^|\.)dafz\.ae$/, "DAFZA"], [/(^|\.)dso\.ae$/, "Dubai Silicon Oasis"], [/(^|\.)spcfz\.ae$/, "SPC Free Zone"],
  [/(^|\.)emiratesnbd\.com$/, "Emirates NBD"], [/(^|\.)mashreq(bank)?\.com$/, "Mashreq"], [/(^|\.)adcb\.com$/, "ADCB"], [/(^|\.)bankfab\.com$/, "First Abu Dhabi Bank"], [/(^|\.)rakbank\.ae$/, "RAKBANK"],
  [/(^|\.)wio\.io$/, "Wio Bank"], [/(^|\.)cbd\.ae$/, "Commercial Bank of Dubai"], [/(^|\.)dib\.ae$/, "Dubai Islamic Bank"], [/(^|\.)zoho\.(com|eu|in)$/, "Zoho"], [/(^|\.)(google|gmail)\.com$/, "Google"],
  [/(^|\.)(microsoft|office|outlook|live)\.com$/, "Microsoft"], [/(^|\.)etisalat\.ae$|(^|\.)eand\.com$/, "e&"], [/(^|\.)du\.ae$/, "du"], [/(^|\.)(facebook|meta|instagram)\.com$/, "Meta"], [/(^|\.)linkedin\.com$/, "LinkedIn"],
  [/(^|\.)shortlist\.ae$/, "Shortlist systems"]];
/** Official sites of authorities, free zones, banks and services people log in to, found by the provider or the login's name. */
const KNOWN = [[/\b(fta|emaratax|federal tax)\b/i, "FTA (EmaraTax)", "https://eservices.tax.gov.ae"], [/\b(mohre|ministry of human resources)/i, "MOHRE", "https://www.mohre.gov.ae"],
  [/\b(icp|federal authority for identity)/i, "ICP", "https://smartservices.icp.gov.ae"], [/\bgdrfa/i, "GDRFA Dubai", "https://gdrfad.gov.ae"], [/\buae ?pass\b/i, "UAE Pass", "https://uaepass.ae"],
  [/\b(ejari|dubai land|dld)\b/i, "Dubai Land Department (Ejari)", "https://dubailand.gov.ae"], [/\bdewa\b/i, "DEWA", "https://www.dewa.gov.ae"],
  [/\b(ded|dubai economy|invest in dubai|det)\b/i, "Dubai Economy and Tourism", "https://invest.dubai.ae"], [/\bdmcc\b/i, "DMCC", "https://www.dmcc.ae"], [/\bifza\b/i, "IFZA", "https://ifza.com"],
  [/\bmeydan\b/i, "Meydan Free Zone", "https://www.meydanfz.ae"], [/\brakez\b/i, "RAKEZ", "https://rakez.com"], [/\bshams\b/i, "SHAMS", "https://www.shams.ae"], [/\badgm\b/i, "ADGM", "https://www.adgm.com"],
  [/\bdifc\b/i, "DIFC", "https://www.difc.ae"], [/\bjafza\b/i, "JAFZA", "https://www.jafza.ae"], [/\bdafz/i, "DAFZA", "https://www.dafz.ae"], [/\bemirates ?nbd|\benbd\b/i, "Emirates NBD", "https://www.emiratesnbd.com"],
  [/\bmashreq\b/i, "Mashreq", "https://www.mashreq.com"], [/\badcb\b/i, "ADCB", "https://www.adcb.com"], [/\b(fab|first abu dhabi)\b/i, "First Abu Dhabi Bank", "https://www.bankfab.com"],
  [/\brakbank\b/i, "RAKBANK", "https://www.rakbank.ae"], [/\bwio\b/i, "Wio Bank", "https://www.wio.io"], [/\bzoho\b/i, "Zoho", "https://accounts.zoho.com"]];
export const knownProvider = (text) => { const t = String(text || ""); for (const [re, name, url] of KNOWN) if (re.test(t)) return { name, url }; return null; };
export function providerOf(url) {
  let host = ""; try { host = new URL(url).hostname.toLowerCase(); } catch { return null; }
  for (const [re, name] of PROVIDERS) if (re.test(host)) return name;
  const parts = host.replace(/^www\./, "").split("."), base = parts.length > 2 && /^(gov|com|co|org|net|ac)$/.test(parts.at(-2)) ? parts.at(-3) : parts.at(-2) || parts[0];
  return base ? base.charAt(0).toUpperCase() + base.slice(1) : null;
}
const NO_KEY = "The vault key is not set up yet, so nothing secret can be saved. Ask an owner to add the VAULT_KEY secret (32 characters or more) to the Desk. Nothing was stored.";
const DOC_SOON = 60;

/** A rough strength check done once, at saving time, so nothing has to be decrypted later to find weak passwords. */
function isWeak(secret) {
  const s = String(secret), pool = (/[a-z]/.test(s) ? 26 : 0) + (/[A-Z]/.test(s) ? 26 : 0) + (/\d/.test(s) ? 10 : 0) + (/[^A-Za-z0-9]/.test(s) ? 32 : 0);
  return s.length < 12 || new Set(s).size < 6 || s.length * Math.log2(pool || 1) < 60 || /^(.)\1+$/.test(s) || /pass ?word|123456|qwerty|letmein|welcome/i.test(s);
}
const hasVault = (u) => u.role === "owner" || String(u.areas ?? "").split(",").includes("vault");
const sharedIds = (v) => String(v || "").split(",").filter(Boolean).map(Number);
const sees = (u, it) => u.role === "owner" || it.owner_id === u.id || it.shared_with === "all" || sharedIds(it.shared_with).includes(u.id);
/** Which items this person may see: owners all of them; others the ones they look after or that are shared with them. */
function vis(kit) {
  const all = kit.system || kit.user.role === "owner";
  return { where: `entity IN (${kit.marks})${all ? "" : " AND (owner_id = ? OR shared_with = 'all' OR instr(shared_with, ?) > 0)"}`, args: all ? [...kit.mine] : [...kit.mine, kit.user.id, `,${kit.user.id},`] };
}
const dueOn = (it) => (it.secret && it.rotate_days > 0 && it.changed_at ? addDays(it.changed_at, it.rotate_days) : null);
const addDays = (date, n) => new Date(Date.parse(date + "T00:00:00Z") + n * 864e5).toISOString().slice(0, 10);
const manages = (kit, it) => kit.user.role === "owner" || it.owner_id === kit.user.id;
/** What leaves the server: everything except the sealed secret. */
function shape(kit, it, factors) {
  const { secret, ...rest } = it, due = dueOn(it), fs = factors ?? factorsOf(kit, [it.id])[it.id] ?? [];
  return { ...rest, kind_label: KIND_LABEL[it.kind], type_label: LOGIN_TYPES[it.login_type]?.label || null, factors: fs, sign_in: signIn(it, fs), missing: it.kind === "note" || it.kind === "api_key" ? [] : missingFor(it.login_type, fs), has_password: !!secret, weak: !!it.weak, shared_with: it.shared_with === "all" ? "all" : sharedIds(it.shared_with), owner_name: kit.userName(it.owner_id),
    due_on: due, due: !!due && due <= kit.today, can_manage: manages(kit, it) };
}
const bound = (id) => `vault-item:${id}`; // a sealed secret only opens on its own row
/** A client on the register with exactly this name (legal or trade name), if the register is there. */
function clientByName(kit, name, entity) {
  const n = String(name || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim(); if (!n) return null;
  try { const hits = kit.sql.all(`SELECT id, name, trade_name FROM clients WHERE entity IN (${kit.marks})${entity ? " AND entity = ?" : ""}`, ...kit.mine, ...(entity ? [entity] : []))
    .filter((c) => [c.name, c.trade_name].some((x) => String(x || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim() === n)); return hits.length === 1 ? hits[0].id : null; }
  catch { return null; }
}
const fbound = (id) => `vault-factor:${id}`;
/** The sign-in steps of some items, without their secrets: { itemId: [step, ...] }. */
function factorsOf(kit, ids) {
  const out = {}; if (!ids.length) return out;
  for (const f of kit.sql.all(`SELECT * FROM vault_factors WHERE item_id IN (${ids.map(() => "?").join(",")}) ORDER BY position, id`, ...ids)) (out[f.item_id] ||= []).push(shapeFactor(kit, f));
  return out;
}
function shapeFactor(kit, f) {
  const { secret, ...rest } = f;
  return { ...rest, kind_label: FACTORS[f.kind]?.label || f.kind, has_secret: !!secret, holder_name: kit.userName(f.holder_id) };
}
/** One line a person can read: "Password, then a code by email (office@...), read by Sara". */
function signIn(it, fs) {
  const parts = [it.secret ? (it.kind === "api_key" ? "Key" : it.kind === "note" ? "" : "Password") : ""].filter(Boolean);
  for (const f of fs) parts.push(`${FACTORS[f.kind]?.label || f.kind}${f.detail && !FACTORS[f.kind]?.secret ? ` (${f.detail})` : ""}${f.holder_name ? `, ${f.holder_name}` : ""}`);
  return parts.join(", then ");
}
function seal(kit, secret, id) { return sealAs(kit, secret, bound(id)); }
function sealAs(kit, secret, binding) {
  try { return kit.seal(secret, binding); } catch (e) { if (e?.status === 503) kit.fail(503, NO_KEY); throw e; }
}
const keyReady = (kit) => { try { kit.seal("check", "check"); return true; } catch { return false; } };
function one(kit, id) {
  const v = vis(kit), it = kit.sql.all(`SELECT * FROM vault_items WHERE id = ? AND ${v.where}`, +id, ...v.args)[0];
  return it || kit.fail(404, "Not found");
}
/** Read and check what the caller sent. Returns the columns to set (the secret is not handled here). */
function clean(kit, body, before) {
  const row = {};
  for (const [f, max] of Object.entries(TEXT)) if (body[f] !== undefined) { if (typeof body[f] === "object" && body[f] !== null) kit.fail(400, `${f.replace(/_/g, " ")} has the wrong shape`); row[f] = String(body[f] ?? "").trim().slice(0, max) || null; }
  if (!before || "title" in row) if (!row.title) kit.fail(400, "A name is needed");
  if (body.kind !== undefined || !before) { row.kind = body.kind || "login"; if (!KINDS.includes(row.kind)) kit.fail(400, `Kind must be one of: ${KINDS.join(", ")}`); }
  if (row.url && !/^https:\/\/[^\s]+$/i.test(row.url)) kit.fail(400, "The address must start with https://");
  if (row.login_type && !LOGIN_TYPES[row.login_type]) kit.fail(400, `Type must be one of: ${Object.keys(LOGIN_TYPES).join(", ")}`);
  if (!row.url && !before?.url && (!before || row.provider !== undefined || row.title !== undefined)) { // a well-known authority or bank: its official site
    const k = knownProvider(row.provider) || knownProvider(row.title); if (k) { row.url = k.url; row.provider ||= k.name; }
  }
  if (!row.provider && !(before?.provider && body.provider === undefined) && (row.url || before?.url)) row.provider = providerOf(row.url || before.url); // filled from the address unless someone set one
  if (body.client_id !== undefined) { row.client_id = body.client_id === "" || body.client_id == null ? null : +body.client_id; if (row.client_id !== null && !Number.isInteger(row.client_id)) kit.fail(400, "Client must be a number"); }
  if (body.rotate_days !== undefined) { const n = body.rotate_days === "" || body.rotate_days == null ? 0 : Number(body.rotate_days); if (!Number.isInteger(n) || n < 0 || n > 3650) kit.fail(400, "Change every: a number of days from 0 (never) to 3650"); row.rotate_days = n; }
  else if (!before) row.rotate_days = 0; // current guidance (NIST SP 800-63B): no change on a timer; change it when it may have leaked or someone leaves
  if (row.client_id) { // the client register belongs to another module: used only if it is there
    let c = null; try { c = kit.sql.all("SELECT id, name, entity FROM clients WHERE id = ?", row.client_id)[0]; } catch { /* no client register */ }
    if (c && !kit.mine.includes(c.entity)) c = null;
    if (!c) kit.fail(400, "That client is not on the register"); row.client_name = c.name;
  } else if (row.client_name && body.client_id === undefined && !before?.client_id) row.client_id = clientByName(kit, row.client_name, body.entity || before?.entity);
  const person = (id) => kit.sql.all("SELECT id, role, areas, entities FROM users WHERE id = ? AND active = 1 AND agent_key IS NULL", +id)[0];
  if (body.owner_id !== undefined) { // who looks after it
    if (before && !manages(kit, before)) kit.fail(403, "Only an owner or the person who looks after this item can hand it over");
    row.owner_id = body.owner_id === "" || body.owner_id == null ? null : +body.owner_id;
    if (row.owner_id !== null && !person(row.owner_id)) kit.fail(400, "That person does not exist or is switched off");
  } else if (!before) row.owner_id = kit.user.id;
  if (body.shared_with !== undefined) {
    if (before && !manages(kit, before)) kit.fail(403, "Only an owner or the person who looks after this item can change who sees it");
    if (body.shared_with === "all") row.shared_with = "all";
    else { const ids = [...new Set((Array.isArray(body.shared_with) ? body.shared_with : String(body.shared_with || "").split(",")).map((x) => String(x).trim()).filter(Boolean).map(Number))];
      if (ids.length > 100 || ids.some((i) => !Number.isInteger(i) || !person(i))) kit.fail(400, "Share with: choose people who can sign in");
      row.shared_with = ids.length ? `,${ids.join(",")},` : ""; }
  } else if (!before) row.shared_with = "";
  return row;
}
const secretOf = (kit, body) => { const s = body.secret ?? body.password; if (s == null || s === "") return null; if (typeof s !== "string") kit.fail(400, "The secret must be text"); if (s.length > 10000) kit.fail(400, "The secret is too long (10,000 characters at most)"); return s; };
const logItem = (kit, action, it, detail) => kit.log(action, "vault-items", it.id, it.entity, null, detail || null, "vault");

function items(kit, req) {
  const { m, id, sub, body, q } = req, sql = kit.sql;
  if (m === "GET" && !id) {
    const v = vis(kit), where = [v.where], args = [...v.args];
    if (q.entity) { where.push("entity = ?"); args.push(q.entity); }
    if (q.kind) { where.push("kind = ?"); args.push(q.kind); }
    if (q.client_id && q.client_id !== "none") { where.push("client_id = ?"); args.push(+q.client_id); }
    if (q.q) { where.push("(title LIKE ? OR username LIKE ? OR client_name LIKE ? OR url LIKE ? OR provider LIKE ?)"); args.push(...Array(5).fill(`%${q.q}%`)); }
    const list = sql.all(`SELECT * FROM vault_items WHERE ${where.join(" AND ")} ORDER BY title COLLATE NOCASE LIMIT 1000`, ...args), fs = factorsOf(kit, list.map((i) => i.id));
    const rows = list.map((it) => shape(kit, it, fs[it.id] || []));
    let clients = []; // for the client picker and the per-client groups
    try { clients = kit.has("clients") ? kit.sql.all(`SELECT id, name, entity FROM clients WHERE entity IN (${kit.marks}) AND status <> 'closed' ORDER BY name`, ...kit.mine)
      : [...new Map(rows.filter((r) => r.client_id).map((r) => [r.client_id, { id: r.client_id, name: r.client_name, entity: r.entity }])).values()]; } catch { /* no client register */ }
    return kit.ok({ items: (q.due === "1" ? rows.filter((r) => r.due) : rows).filter((r) => q.client_id !== "none" || !r.client_id), clients, kinds: KINDS.map((k) => ({ value: k, label: KIND_LABEL[k] })), key_ready: keyReady(kit),
      providers: [...new Set([...PROVIDERS.map(([, n]) => n), ...rows.map((r) => r.provider).filter(Boolean)])].sort(),
      login_types: Object.entries(LOGIN_TYPES).map(([k, t]) => ({ value: k, label: t.label, asks: t.asks })), factor_kinds: Object.entries(FACTORS).map(([k, f]) => ({ value: k, ...f })) });
  }
  if (m === "GET" && !sub) {
    const it = one(kit, id);
    const history = manages(kit, it) ? sql.all("SELECT at, actor, action, after FROM events WHERE resource = 'vault-items' AND record_id = ? ORDER BY id DESC LIMIT 100", it.id)
      .map((e) => ({ at: e.at, actor: e.actor, action: e.action, detail: kit.parse(e.after) })) : null;
    return kit.ok({ item: shape(kit, it), history });
  }
  if (m === "POST" && id && sub === "reveal") { // the one place a secret leaves the vault: checked, then written down
    if (!["owner", "manager", "staff", "readonly"].includes(kit.user.role) || kit.system) kit.fail(403, "Secrets are shown to people only, never to an agent or the assistant");
    const it = one(kit, id);
    if (!it.secret) kit.fail(404, "Nothing secret is stored on this item");
    let secret; try { secret = kit.open(it.secret, bound(it.id)); } catch (e) { kit.fail(e?.status === 503 ? 503 : 500, e?.status === 503 ? "The vault key is not set up, so this secret cannot be opened." : "This secret cannot be read. The vault key may have been changed since it was saved."); }
    logItem(kit, "reveal", it, { how: body.how === "copy" ? "copied" : "shown" });
    return kit.ok({ secret, clear_after: 30 });
  }
  if (m === "POST" && id === "rekey") { // after a key change (new VAULT_KEY, old one in VAULT_KEY_OLD): re-seal every secret with the new key
    if (kit.user.role !== "owner" || kit.system) kit.fail(403, "Only an owner can re-seal the vault");
    seal(kit, "check", 0); // stops here with a clear message when no key is set
    let done = 0; const failed = [];
    for (const it of sql.all(`SELECT id, entity, secret FROM vault_items WHERE secret IS NOT NULL AND entity IN (${kit.marks})`, ...kit.mine)) {
      if (kit.sealedFresh(it.secret)) continue;
      let plain; try { plain = kit.open(it.secret, bound(it.id)); } catch { failed.push(it.id); continue; }
      sql.run("UPDATE vault_items SET secret = ? WHERE id = ?", seal(kit, plain, it.id), it.id); done++;
    }
    for (const f of sql.all(`SELECT id, secret FROM vault_factors WHERE secret IS NOT NULL AND entity IN (${kit.marks})`, ...kit.mine)) {
      if (kit.sealedFresh(f.secret)) continue;
      let plain; try { plain = kit.open(f.secret, fbound(f.id)); } catch { failed.push(`step ${f.id}`); continue; }
      sql.run("UPDATE vault_factors SET secret = ? WHERE id = ?", sealAs(kit, plain, fbound(f.id)), f.id); done++;
    }
    kit.log("rekey", "vault-items", null, kit.mine[0], null, { resealed: done, unreadable: failed.length }, "vault");
    return kit.ok({ resealed: done, unreadable: failed });
  }
  kit.canWrite();
  if (m === "POST" && !id) {
    const entity = kit.entityOf(body.entity), row = clean(kit, body, null), secret = secretOf(kit, body), t = kit.now();
    if (secret) seal(kit, "check", 0); // no key: refuse before anything is stored
    Object.assign(row, { entity, secret: null, weak: secret && row.kind !== "note" && isWeak(secret) ? 1 : 0, changed_at: secret ? kit.today : null, created_by: kit.user.id, created_at: t, updated_at: t });
    const cols = Object.keys(row);
    sql.run(`INSERT INTO vault_items (${cols.join(",")}) VALUES (${cols.map(() => "?").join(",")})`, ...Object.values(row));
    let it = sql.all("SELECT * FROM vault_items WHERE id = last_insert_rowid()")[0];
    if (secret) { sql.run("UPDATE vault_items SET secret = ? WHERE id = ?", seal(kit, secret, it.id), it.id); it = sql.all("SELECT * FROM vault_items WHERE id = ?", it.id)[0]; }
    logItem(kit, "create", it, { kind: it.kind, secret: secret ? "set" : "none" });
    return kit.ok({ item: shape(kit, it) }, 201);
  }
  if (m === "PATCH" && id) {
    const before = one(kit, id), set = clean(kit, body, before), secret = secretOf(kit, body);
    if (secret) Object.assign(set, { secret: seal(kit, secret, before.id), changed_at: kit.today });
    else if (body.clear_secret === true) Object.assign(set, { secret: null, changed_at: null, weak: 0 });
    if (secret) set.weak = (set.kind || before.kind) !== "note" && isWeak(secret) ? 1 : 0; // only ever worked out from a secret the caller just sent
    else if (set.kind === "note") set.weak = 0;
    const changed = Object.keys(set).filter((k) => k !== "changed_at" && k !== "weak" && (k === "secret" || set[k] !== before[k]));
    if (Object.keys(set).length) sql.run(`UPDATE vault_items SET ${Object.keys(set).map((k) => `${k} = ?`).join(", ")}, updated_at = ? WHERE id = ?`, ...Object.values(set), kit.now(), before.id);
    const it = sql.all("SELECT * FROM vault_items WHERE id = ?", before.id)[0];
    logItem(kit, secret ? "rotate" : "update", it, { changed: changed.map((k) => (k === "secret" ? (set.secret ? "secret (new value)" : "secret (removed)") : k)) });
    return kit.ok({ item: shape(kit, it) });
  }
  if (m === "DELETE" && id) {
    const it = one(kit, id);
    if (!manages(kit, it)) kit.fail(403, "Only an owner or the person who looks after this item can remove it");
    sql.run("DELETE FROM vault_items WHERE id = ?", it.id); sql.run("DELETE FROM vault_factors WHERE item_id = ?", it.id);
    logItem(kit, "delete", it, { kind: it.kind });
    return kit.ok({ deleted: true });
  }
  kit.fail(405, "Not supported");
}

/** The sign-in steps of one item: list, add, change, remove, and (people only) show a step's secret. */
function factors(kit, req) {
  const { m, id, sub, body, q } = req, sql = kit.sql;
  const step = () => { const f = sql.all("SELECT * FROM vault_factors WHERE id = ?", +id)[0] || kit.fail(404, "Not found"); return { f, it: one(kit, f.item_id) }; };
  if (m === "GET" && !id) { const it = one(kit, q.item_id); return kit.ok({ factors: factorsOf(kit, [it.id])[it.id] || [], missing: missingFor(it.login_type, factorsOf(kit, [it.id])[it.id] || []) }); }
  if (m === "POST" && id && sub === "reveal") {
    if (!["owner", "manager", "staff", "readonly"].includes(kit.user.role) || kit.system) kit.fail(403, "Secrets are shown to people only, never to an agent or the assistant");
    const { f, it } = step();
    if (!f.secret) kit.fail(404, "Nothing secret is stored on this step");
    let secret; try { secret = kit.open(f.secret, fbound(f.id)); } catch (e) { kit.fail(e?.status === 503 ? 503 : 500, e?.status === 503 ? "The vault key is not set up, so this secret cannot be opened." : "This secret cannot be opened with the current key."); }
    logItem(kit, "reveal", it, { how: body.how === "copy" ? "copied" : "shown", step: FACTORS[f.kind]?.label || f.kind });
    return kit.ok({ secret, clear_after: 30 });
  }
  kit.canWrite();
  const read = (before) => {
    const row = {};
    if (!before || body.kind !== undefined) { row.kind = String(body.kind || ""); if (!FACTORS[row.kind]) kit.fail(400, `Kind must be one of: ${Object.keys(FACTORS).join(", ")}`); }
    for (const [k, max] of [["label", 120], ["detail", 500]]) if (body[k] !== undefined) { if (body[k] !== null && typeof body[k] === "object") kit.fail(400, `${k} has the wrong shape`); row[k] = String(body[k] ?? "").trim().slice(0, max) || null; }
    if (body.holder_id !== undefined) { row.holder_id = body.holder_id === "" || body.holder_id == null ? null : +body.holder_id;
      if (row.holder_id !== null && !sql.all("SELECT 1 FROM users WHERE id = ? AND agent_key IS NULL", row.holder_id).length) kit.fail(400, "That person does not exist"); }
    if (body.position !== undefined) row.position = Math.max(0, Math.min(99, +body.position || 0));
    return row;
  };
  const secretIn = () => { const s = body.secret; if (s == null || s === "") return null; if (typeof s !== "string") kit.fail(400, "The secret must be text"); if (s.length > 10000) kit.fail(400, "The secret is too long"); return s; };
  if (m === "POST" && !id) {
    const it = one(kit, body.item_id), row = read(null), secret = secretIn(), t = kit.now();
    if (secret && !FACTORS[row.kind].secret) kit.fail(400, `A ${FACTORS[row.kind].label.toLowerCase()} has nothing secret to keep`);
    if (secret) sealAs(kit, "check", "check");
    Object.assign(row, { item_id: it.id, entity: it.entity, position: row.position ?? sql.all("SELECT COUNT(*) AS n FROM vault_factors WHERE item_id = ?", it.id)[0].n, created_by: kit.user.id, created_at: t, updated_at: t });
    const cols = Object.keys(row);
    sql.run(`INSERT INTO vault_factors (${cols.join(",")}) VALUES (${cols.map(() => "?").join(",")})`, ...Object.values(row));
    const fid = sql.all("SELECT last_insert_rowid() AS id")[0].id;
    if (secret) sql.run("UPDATE vault_factors SET secret = ? WHERE id = ?", sealAs(kit, secret, fbound(fid)), fid);
    sql.run("UPDATE vault_items SET updated_at = ? WHERE id = ?", t, it.id);
    logItem(kit, "step-add", it, { step: FACTORS[row.kind].label, secret: secret ? "set" : "none" });
    const fresh = one(kit, it.id);
    return kit.ok({ factor: shapeFactor(kit, sql.all("SELECT * FROM vault_factors WHERE id = ?", fid)[0]), item: shape(kit, fresh) }, 201);
  }
  if (m === "PATCH" && id) {
    const { f, it } = step(), set = read(f), secret = secretIn(), kind = set.kind || f.kind;
    if (secret && !FACTORS[kind].secret) kit.fail(400, `A ${FACTORS[kind].label.toLowerCase()} has nothing secret to keep`);
    if (secret) set.secret = sealAs(kit, secret, fbound(f.id)); else if (body.clear_secret === true) set.secret = null;
    if (Object.keys(set).length) sql.run(`UPDATE vault_factors SET ${Object.keys(set).map((k) => `${k} = ?`).join(", ")}, updated_at = ? WHERE id = ?`, ...Object.values(set), kit.now(), f.id);
    logItem(kit, "step-change", it, { step: FACTORS[kind].label, changed: Object.keys(set).map((k) => (k === "secret" ? (set.secret ? "secret (new value)" : "secret (removed)") : k)) });
    return kit.ok({ factor: shapeFactor(kit, sql.all("SELECT * FROM vault_factors WHERE id = ?", f.id)[0]), item: shape(kit, one(kit, it.id)) });
  }
  if (m === "DELETE" && id) {
    const { f, it } = step();
    sql.run("DELETE FROM vault_factors WHERE id = ?", f.id);
    logItem(kit, "step-remove", it, { step: FACTORS[f.kind]?.label || f.kind });
    return kit.ok({ deleted: true, item: shape(kit, one(kit, it.id)) });
  }
  kit.fail(405, "Not supported");
}

/** Names for what a file is linked to, where this person may see them. The clients table belongs to another module: used only if it is there. */
function refNames(kit, files) {
  const out = {}, ids = (type) => [...new Set(files.filter((f) => f.ref_type === type && f.ref_id).map((f) => +f.ref_id))].slice(0, 400);
  const fill = (type, table, col, ok) => { const list = ids(type); if (!list.length || !ok) return;
    try { for (const r of kit.sql.all(`SELECT id, ${col} AS name FROM ${table} WHERE id IN (${list.map(() => "?").join(",")}) AND entity IN (${kit.marks})`, ...list, ...kit.mine)) out[`${type}:${r.id}`] = r.name; } catch { /* that table is not there */ } };
  fill("client", "clients", "name", kit.has("clients")); fill("contact", "contacts", "name", true); fill("company", "companies", "name", true);
  const pipes = Object.entries(kit.PIPELINES).filter(([, p]) => kit.has(p.area)).map(([k]) => k), deals = ids("deal");
  if (deals.length && pipes.length) for (const d of kit.sql.all(`SELECT id, title FROM deals WHERE id IN (${deals.map(() => "?").join(",")}) AND entity IN (${kit.marks}) AND pipeline IN (${pipes.map(() => "?").join(",")})`, ...deals, ...kit.mine, ...pipes)) out[`deal:${d.id}`] = d.title;
  return out;
}
function documents(kit, req) {
  const { m, id, body, q } = req, sql = kit.sql;
  if (m === "GET" && !id) { // every stored document this person may see, across departments
    const am = kit.areas.map(() => "?").join(","), sm = kit.scope.map(() => "?").join(",");
    const base = `entity IN (${sm}) AND area IN (${am})`, baseArgs = [...kit.scope, ...kit.areas], where = [base], args = [...baseArgs];
    if (q.kind) { where.push("kind = ?"); args.push(q.kind); }
    if (q.area && kit.has(q.area)) { where.push("area = ?"); args.push(q.area); }
    if (q.ref_type) { where.push("ref_type = ?"); args.push(q.ref_type); }
    if (q.ref_id) { where.push("ref_id = ?"); args.push(+q.ref_id); }
    if (q.q) { where.push("(name LIKE ? OR summary LIKE ? OR notes LIKE ?)"); args.push(...Array(3).fill(`%${q.q}%`)); }
    if (q.expiring === "1") { where.push("expires IS NOT NULL AND expires <= ?"); args.push(kit.addDays(kit.today, DOC_SOON)); }
    const files = sql.all(`SELECT id, entity, name, kind, location, blob_id, area, status, source, ref_type, ref_id, expires, summary, notes, created_at FROM files WHERE ${where.join(" AND ")}
      ORDER BY ${q.expiring === "1" ? "expires" : "id DESC"} LIMIT ?`, ...args, Math.min(+q.limit || 500, 2000));
    const names = refNames(kit, files), n = (extra, ...a) => sql.all(`SELECT COUNT(*) AS n FROM files WHERE ${base}${extra}`, ...baseArgs, ...a)[0].n;
    return kit.ok({ today: kit.today, soon_days: DOC_SOON, files: files.map((f) => ({ ...f, ref_name: f.ref_type ? names[`${f.ref_type}:${f.ref_id}`] || null : null })),
      counts: { all: n(""), expiring: n(" AND expires IS NOT NULL AND expires >= ? AND expires <= ?", kit.today, kit.addDays(kit.today, DOC_SOON)), expired: n(" AND expires IS NOT NULL AND expires < ?", kit.today) },
      kinds: sql.all(`SELECT DISTINCT kind FROM files WHERE ${base} AND kind IS NOT NULL ORDER BY kind`, ...baseArgs).map((r) => r.kind),
      areas: sql.all(`SELECT DISTINCT area FROM files WHERE ${base} ORDER BY area`, ...baseArgs).map((r) => r.area),
      links: sql.all(`SELECT DISTINCT ref_type FROM files WHERE ${base} AND ref_type IS NOT NULL ORDER BY ref_type`, ...baseArgs).map((r) => r.ref_type) });
  }
  if (m === "POST" && !id) { // "request a document": a dated task for whoever has to get it
    kit.canWrite();
    const what = String(body.what || "").trim().slice(0, 200) || kit.fail(400, "Say which document is needed");
    const from = String(body.from || "").trim().slice(0, 200);
    if (body.due && !kit.isDate(body.due)) kit.fail(400, "Due must be a date (YYYY-MM-DD)");
    const task = kit.create("tasks", { entity: kit.entityOf(body.entity), title: `Get document: ${what}${from ? ` · ${from}` : ""}`, due: body.due || kit.addDays(kit.today, 7), owner_id: body.owner_id ? +body.owner_id : kit.user.id,
      ref_type: body.ref_type ? String(body.ref_type).slice(0, 40) : "document-request", ref_id: body.ref_id ? +body.ref_id : null, notes: String(body.notes || "").slice(0, 2000) || null });
    return kit.ok({ task }, 201);
  }
  kit.fail(405, "Not supported");
}

/** Owners only: who can open the vault, what each of them can see, and who looked at what. */
function access(kit, req) {
  if (req.m !== "GET") kit.fail(405, "Not supported");
  if (kit.user.role !== "owner") kit.fail(403, "Only an owner can see who has access");
  const sql = kit.sql, all = sql.all(`SELECT * FROM vault_items WHERE entity IN (${kit.marks})`, ...kit.mine), title = Object.fromEntries(all.map((i) => [i.id, i.title]));
  const people = sql.all("SELECT id, name, role, department, entities, areas, active, agent_key, token_hash FROM users WHERE active = 1 AND agent_key IS NULL ORDER BY name").filter(hasVault)
    .map((u) => ({ id: u.id, name: u.name, role: u.role, department: u.department, entities: u.entities.split(","), outside_agent: u.role === "agent",
      sees: all.filter((i) => u.entities.split(",").includes(i.entity) && sees(u, i)).length, why: u.role === "owner" ? "Owner: sees every item" : "Has the Vault area: sees shared items" }));
  const active = new Set(sql.all("SELECT id FROM users WHERE active = 1").map((u) => u.id));
  const reveals = sql.all(`SELECT id, at, actor, actor_id, record_id, entity, after FROM events WHERE resource = 'vault-items' AND action = 'reveal' AND entity IN (${kit.marks}) ORDER BY id DESC LIMIT ?`, ...kit.mine, Math.min(+req.q.limit || 100, 500))
    .map((e) => ({ id: e.id, at: e.at, actor: e.actor, actor_id: e.actor_id, item_id: e.record_id, item: title[e.record_id] || "(removed item)", entity: e.entity, how: kit.parse(e.after)?.how || "shown" }));
  return kit.ok({ key_ready: keyReady(kit), items: all.length, people, reveals,
    unowned: all.filter((i) => !i.owner_id || !active.has(i.owner_id)).map((i) => ({ id: i.id, title: i.title, entity: i.entity, kind: i.kind })),
    shared_all: all.filter((i) => i.shared_with === "all").length });
}

const SAMPLE = "sample-only-not-real";
export default {
  id: "vault", label: "Vault", area: "vault",
  // starts and ends with ";" so it stays valid whatever the module before or after it leaves at its edges (the kernel joins schemas with a newline)
  schema: `;CREATE TABLE IF NOT EXISTS vault_items (id INTEGER PRIMARY KEY AUTOINCREMENT, entity TEXT NOT NULL, kind TEXT NOT NULL DEFAULT 'login', title TEXT NOT NULL, url TEXT, username TEXT,
    secret TEXT, notes TEXT, otp_note TEXT, client_id INTEGER, client_name TEXT, owner_id INTEGER, shared_with TEXT NOT NULL DEFAULT '', rotate_days INTEGER NOT NULL DEFAULT 90, changed_at TEXT,
    weak INTEGER NOT NULL DEFAULT 0, created_by INTEGER, created_at TEXT, updated_at TEXT);
  CREATE INDEX IF NOT EXISTS vault_items_entity ON vault_items (entity, title);
  CREATE TABLE IF NOT EXISTS vault_factors (id INTEGER PRIMARY KEY AUTOINCREMENT, item_id INTEGER NOT NULL, entity TEXT NOT NULL, kind TEXT NOT NULL, label TEXT, detail TEXT,
    holder_id INTEGER, secret TEXT, position INTEGER NOT NULL DEFAULT 0, created_by INTEGER, created_at TEXT, updated_at TEXT);
  CREATE INDEX IF NOT EXISTS vault_factors_item ON vault_factors (item_id, position);`,
  columns: { vault_items: { login_type: "TEXT", provider: "TEXT" } }, // 8 Dec: added to databases made before it
  /** Logins that only carried a client's name are linked to that client on the register (exact legal or trade name). */
  backfill(sql) {
    let rows; try { rows = sql.all("SELECT v.id, v.entity, v.client_name FROM vault_items v WHERE v.client_id IS NULL AND v.client_name IS NOT NULL"); } catch { return; }
    const n = (x) => String(x || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
    for (const r of rows) { let hits = []; try { hits = sql.all("SELECT id, name, trade_name FROM clients WHERE entity = ?", r.entity).filter((c) => n(c.name) === n(r.client_name) || (c.trade_name && n(c.trade_name) === n(r.client_name))); } catch { return; }
      if (hits.length === 1) sql.run("UPDATE vault_items SET client_id = ? WHERE id = ?", hits[0].id, r.id); }
    for (const r of sql.all("SELECT id, url FROM vault_items WHERE provider IS NULL AND url IS NOT NULL")) { const pv = providerOf(r.url); if (pv) sql.run("UPDATE vault_items SET provider = ? WHERE id = ?", pv, r.id); }
    for (const r of sql.all("SELECT id, title, provider FROM vault_items WHERE url IS NULL AND kind IN ('login', 'portal')")) { const k = knownProvider(r.provider) || knownProvider(r.title);
      if (k) sql.run("UPDATE vault_items SET url = ?, provider = COALESCE(provider, ?) WHERE id = ?", k.url, k.name, r.id); }
  },
  // records made through these addresses get a name and a link in Ask the Desk's step cards
  links: { "vault-items": { table: "vault_items", go: (r) => `#/vault/Passwords?id=${r.id}`, name: (r) => r.title },
    "vault-factors": { table: "vault_factors", go: (r) => `#/vault/Passwords?id=${r.item_id}`, name: (r) => FACTORS[r.kind]?.label || r.kind } },
  routes: { "vault-items": items, "vault-factors": factors, "vault-documents": documents, "vault-access": access },
  agents: [{ id: "vault-keeper", name: "Vault keeper", about: "Raises a task when a password is past its change date, when vault items have nobody looking after them, and when weak passwords are stored. It never reads a secret.",
    run(kit) {
      const out = [], sql = kit.sql, active = new Set(sql.all("SELECT id FROM users WHERE active = 1 AND agent_key IS NULL").map((u) => u.id));
      const all = sql.all("SELECT id, entity, kind, owner_id, rotate_days, changed_at, weak, secret IS NOT NULL AS secret FROM vault_items ORDER BY id");
      for (const it of all) { // item numbers only: tasks are open to everyone, the names of vault items are not
        const due = dueOn(it); if (!due || due > kit.today) continue;
        if (sql.all("SELECT 1 FROM tasks WHERE ref_type = 'vault-item' AND ref_id = ? AND status = 'open'", it.id).length) continue;
        out.push({ entity: it.entity, kind: "task.create", title: `Change the password of vault item #${it.id}`, body: `It was last changed on ${it.changed_at} and is set to be changed every ${it.rotate_days} days.`,
          payload: { title: `Change the password of vault item #${it.id} (due since ${due})`, due: kit.addDays(kit.today, 7), owner_id: active.has(it.owner_id) ? it.owner_id : null, ref_type: "vault-item", ref_id: it.id },
          dedupe: `vault-rotate:${it.id}:${it.changed_at}`, quiet_days: 30 });
      }
      const gone = sql.all("SELECT f.item_id, f.entity, f.kind FROM vault_factors f LEFT JOIN users u ON u.id = f.holder_id WHERE f.holder_id IS NOT NULL AND (u.id IS NULL OR u.active = 0)");
      for (const g of gone) out.push({ entity: g.entity, kind: "task.create", title: `Vault item #${g.item_id}: a sign-in step depends on someone who has left`,
        body: `${FACTORS[g.kind]?.label || g.kind} goes to a person who is switched off. Move it to someone else's email, phone or device, and change the password.`,
        payload: { title: `Move the ${(FACTORS[g.kind]?.label || g.kind).toLowerCase()} of vault item #${g.item_id} to someone still here`, due: kit.addDays(kit.today, 3), ref_type: "vault-item", ref_id: g.item_id },
        dedupe: `vault-holder:${g.item_id}:${g.kind}`, quiet_days: 30 });
      for (const entity of kit.ENTITIES) {
        const mine = all.filter((i) => i.entity === entity), lost = mine.filter((i) => !i.owner_id || !active.has(i.owner_id)), weak = mine.filter((i) => i.weak && i.secret);
        if (lost.length) out.push({ entity, kind: "task.create", title: `${lost.length} vault item(s) have nobody looking after them`, body: `Items: ${lost.map((i) => `#${i.id}`).join(", ")}. Open Vault, Access to hand them to someone.`,
          payload: { title: `Give ${lost.length} vault item(s) someone to look after them (${lost.slice(0, 20).map((i) => `#${i.id}`).join(", ")})`, due: kit.addDays(kit.today, 7), ref_type: "vault-check" },
          dedupe: `vault-unowned:${entity}:${lost.map((i) => i.id).join(".")}`.slice(0, 300), quiet_days: 30 });
        if (weak.length) out.push({ entity, kind: "task.create", title: `${weak.length} weak password(s) in the vault`, body: `Items: ${weak.map((i) => `#${i.id}`).join(", ")}. Each was short or simple when it was saved.`,
          payload: { title: `Replace ${weak.length} weak vault password(s) (${weak.slice(0, 20).map((i) => `#${i.id}`).join(", ")})`, due: kit.addDays(kit.today, 14), ref_type: "vault-check" },
          dedupe: `vault-weak:${entity}:${weak.map((i) => i.id).join(".")}`.slice(0, 300), quiet_days: 30 });
      }
      return out;
    } }],
  tiles(kit) {
    const v = vis(kit), sm = kit.scope.map(() => "?").join(",");
    const rows = kit.sql.all(`SELECT * FROM vault_items WHERE ${v.where} AND entity IN (${sm})`, ...v.args, ...kit.scope), due = rows.filter((i) => { const d = dueOn(i); return d && d <= kit.today; }).length;
    const docs = kit.sql.all(`SELECT COUNT(*) AS n FROM files WHERE entity IN (${sm}) AND area IN (${kit.areas.map(() => "?").join(",")}) AND expires IS NOT NULL AND expires <= ?`, ...kit.scope, ...kit.areas, kit.addDays(kit.today, 30))[0].n;
    return [{ label: "Vault items", value: rows.length, hint: "logins, portals, keys and notes you can open", go: "#/vault/Passwords" },
      { label: "Passwords to change", value: due, hint: "past their change date", go: "#/vault/Passwords?due=1", tone: due ? "red" : "" },
      { label: "Documents expiring", value: docs, hint: "stored documents, next 30 days or already past", go: "#/vault/Documents?expiring=1", tone: docs ? "gold" : "" }];
  },
  search(kit, term, like) { // names only; a secret is never searched or returned
    const v = vis(kit);
    return kit.sql.all(`SELECT id, title, kind, client_name, entity FROM vault_items WHERE ${v.where} AND (title LIKE ? OR client_name LIKE ?) ORDER BY title LIMIT 8`, ...v.args, like, like)
      .map((i) => ({ type: `Vault ${KIND_LABEL[i.kind].toLowerCase()}`, title: i.title, sub: i.client_name, entity: i.entity, go: `#/vault/Passwords?id=${i.id}` }));
  },
  seed(kit) { // invented items; if the vault key is not set up the samples are stored without any secret
    const ready = keyReady(kit), req = (body) => items(kit, { m: "POST", body: ready ? body : { ...body, secret: undefined }, q: {} }).data.item;
    const old = kit.addDays(kit.today, -200);
    const a = req({ entity: "shortlist", kind: "portal", title: "Sample free zone portal", url: "https://portal.example.com", username: "sample-office", secret: SAMPLE, client_name: "Sample Client FZ-LLC",
      otp_note: "Codes go to the office phone (sample).", notes: "Sample record. Not a real account.", shared_with: "all", rotate_days: 90 });
    if (ready) kit.sql.run("UPDATE vault_items SET changed_at = ? WHERE id = ?", old, a.id); // so the change reminder can be seen
    req({ entity: "shortlist", kind: "portal", title: "Sample government services portal", url: "https://gov-portal.example.com", username: "sample-pro", secret: `${SAMPLE}-Gov-2`, notes: "Sample record. Not a real account.", shared_with: "all", rotate_days: 180 });
    const bank = req({ entity: "shortlist", kind: "login", login_type: "bank", title: "Sample bank portal (view only)", url: "https://bank.example.com", username: "sample-viewer", secret: `${SAMPLE}-Bank-3`, notes: "Sample record. Not a real account." });
    const step = (b) => factors(kit, { m: "POST", body: ready ? { item_id: bank.id, ...b } : { item_id: bank.id, ...b, secret: undefined }, q: {} });
    step({ kind: "memorable", detail: "Memorable word", secret: "sample-word" }); step({ kind: "otp_sms", detail: "+971 50 000 0000 (sample)", holder_id: kit.user.id });
    req({ entity: "shortlist", kind: "note", title: "Sample office alarm note", secret: "Sample secure note. Nothing real is written here.", notes: "Sample record." });
    req({ entity: "atc", kind: "api_key", title: "Sample registry lookup key", url: "https://api.example.com", username: "sample-app", secret: `${SAMPLE}-Key-4`, notes: "Sample record. Not a real key.", shared_with: "all", rotate_days: 365 });
    req({ entity: "atc", kind: "login", title: "Sample trade directory login", url: "https://directory.example.com", username: "sample-desk", secret: `${SAMPLE}-Dir-5`, notes: "Sample record. Not a real account.", shared_with: "all" });
  },
  exportTables: ["vault_items", "vault_factors"], // the owner's backup keeps the items; the secret column is sealed text that only the Worker's VAULT_KEY can open
};
