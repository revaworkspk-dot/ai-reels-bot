// The Desk kernel: every change goes through handle() and is written to the event log.
// Pure, synchronous logic over a tiny SQL interface ({ all(sql, ...params) -> rows, run(sql, ...params), atomic?(fn) }),
// so the same code runs inside the Cloudflare Durable Object (worker.js) and in the tests (node:sqlite).
// Departments are modules (src/modules/*.js) that plug into the registries below. Anything slow or outside the
// database (Claude, posting, sending) is a queued job run by src/jobs.js. No addresses, keys or real data here.
import { createHash, randomBytes, createCipheriv, createDecipheriv } from "node:crypto";
import { MODULES } from "./modules/index.js";
import { XLSX_MIME } from "./xlsx.js";

export const ENTITIES = ["shortlist", "atc", "loosegravel360", "brickandmortarglobal"]; // loosegravel360 / brickandmortarglobal: reels channels, Studio only (decisions 239, 244)
export const ROLES = ["owner", "manager", "staff", "readonly", "agent"];
/** Areas a person can be given. Everything else ("core": contacts, tasks, expiries, inbox) is open to everyone signed in. */
export const AREAS = ["sales", "clients", "marketing", "accounts", "books", "hr", "vault"]; // books = Client books (owners' decision 124), apart from the firm's Accounts
const DEFAULT_AREAS = ["sales", "clients", "marketing"];
const WRITE_ROLES = ["owner", "manager", "staff"];
const DAY = 864e5;

export class HttpError extends Error { constructor(status, message) { super(message); this.status = status; } }
const fail = (status, message) => { throw new HttpError(status, message); };
const ok = (data, status = 200) => ({ status, data });
const nowIso = () => new Date().toISOString();
/** The Desk runs on Dubai time (UTC+4, no daylight saving; owner, 10 Dec): "today" turns over at midnight in Dubai. */
export const dubaiDate = (ms = Date.now()) => new Date(ms + 4 * 36e5).toISOString().slice(0, 10);
export const isDate = (v) => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v));
export const addDays = (date, n) => new Date(Date.parse(date + "T00:00:00Z") + n * DAY).toISOString().slice(0, 10);
export const round2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
const parse = (v, fallback = null) => { if (v == null || v === "") return fallback; try { return JSON.parse(v); } catch { return fallback; } };
const label = (f) => f.replace(/_/g, " ");
export const sha256 = (text) => createHash("sha256").update(text).digest("hex");
/** Kept async for callers written before the kernel used node:crypto. */
export async function hashToken(token) { return sha256(String(token)); }

const KERNEL_SCHEMA = `
CREATE TABLE IF NOT EXISTS users (id INTEGER PRIMARY KEY AUTOINCREMENT, email TEXT UNIQUE, name TEXT NOT NULL, role TEXT NOT NULL,
  department TEXT, entities TEXT NOT NULL DEFAULT 'shortlist,atc', areas TEXT, active INTEGER NOT NULL DEFAULT 1, token_hash TEXT, agent_key TEXT UNIQUE,
  created_at TEXT, updated_at TEXT);
CREATE TABLE IF NOT EXISTS companies (id INTEGER PRIMARY KEY AUTOINCREMENT, entity TEXT NOT NULL, name TEXT NOT NULL, country TEXT, sector TEXT,
  website TEXT, notes TEXT, created_at TEXT, updated_at TEXT);
CREATE TABLE IF NOT EXISTS contacts (id INTEGER PRIMARY KEY AUTOINCREMENT, entity TEXT NOT NULL, name TEXT NOT NULL, company_id INTEGER, role TEXT,
  email TEXT, phone TEXT, country TEXT, source TEXT, consent INTEGER NOT NULL DEFAULT 0, notes TEXT, created_at TEXT, updated_at TEXT);
CREATE TABLE IF NOT EXISTS tasks (id INTEGER PRIMARY KEY AUTOINCREMENT, entity TEXT NOT NULL, title TEXT NOT NULL, due TEXT, owner_id INTEGER,
  status TEXT NOT NULL DEFAULT 'open', ref_type TEXT, ref_id INTEGER, run_id INTEGER, position INTEGER, role TEXT, notes TEXT, created_at TEXT, updated_at TEXT);
CREATE TABLE IF NOT EXISTS dated_items (id INTEGER PRIMARY KEY AUTOINCREMENT, entity TEXT NOT NULL, kind TEXT NOT NULL, title TEXT NOT NULL,
  expires TEXT NOT NULL, authority TEXT, reference TEXT, ref_type TEXT, ref_id INTEGER, status TEXT NOT NULL DEFAULT 'active', notes TEXT, created_at TEXT, updated_at TEXT);
CREATE TABLE IF NOT EXISTS templates (id INTEGER PRIMARY KEY AUTOINCREMENT, entity TEXT NOT NULL, channel TEXT NOT NULL, name TEXT NOT NULL,
  subject TEXT, body TEXT NOT NULL, created_at TEXT, updated_at TEXT);
CREATE TABLE IF NOT EXISTS files (id INTEGER PRIMARY KEY AUTOINCREMENT, entity TEXT NOT NULL, name TEXT NOT NULL, kind TEXT, location TEXT, blob_id INTEGER,
  area TEXT NOT NULL DEFAULT 'core', status TEXT NOT NULL DEFAULT 'filed', source TEXT, ref_type TEXT, ref_id INTEGER, expires TEXT, data TEXT, summary TEXT,
  notes TEXT, created_by INTEGER, created_at TEXT, updated_at TEXT);
CREATE TABLE IF NOT EXISTS proposals (id INTEGER PRIMARY KEY AUTOINCREMENT, entity TEXT NOT NULL, kind TEXT NOT NULL, title TEXT NOT NULL, body TEXT,
  payload TEXT, status TEXT NOT NULL DEFAULT 'pending', area TEXT NOT NULL DEFAULT 'core', dedupe TEXT, flags TEXT, confidence REAL, proposed_by INTEGER NOT NULL,
  decided_by INTEGER, decided_at TEXT, decision_note TEXT, result TEXT, created_at TEXT, updated_at TEXT);
CREATE TABLE IF NOT EXISTS deals (id INTEGER PRIMARY KEY AUTOINCREMENT, entity TEXT NOT NULL, pipeline TEXT NOT NULL, ref TEXT UNIQUE, stage TEXT NOT NULL,
  title TEXT NOT NULL, company_id INTEGER, contact_id INTEGER, client_id INTEGER, owner_id INTEGER, value REAL, currency TEXT, next_action TEXT, next_date TEXT,
  source TEXT, page TEXT, reel_id TEXT, pillar TEXT, campaign_id INTEGER, lost_reason TEXT, parent_id INTEGER, data TEXT, notes TEXT, closed_at TEXT, created_at TEXT, updated_at TEXT);
CREATE TABLE IF NOT EXISTS activities (id INTEGER PRIMARY KEY AUTOINCREMENT, deal_id INTEGER NOT NULL, entity TEXT NOT NULL, kind TEXT NOT NULL, text TEXT,
  actor_id INTEGER, actor TEXT, at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS events (id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL, actor_id INTEGER, actor TEXT, action TEXT NOT NULL,
  resource TEXT NOT NULL, record_id INTEGER, entity TEXT, area TEXT, before TEXT, after TEXT);
CREATE TABLE IF NOT EXISTS settings (entity TEXT NOT NULL, key TEXT NOT NULL, value TEXT, updated_at TEXT, PRIMARY KEY (entity, key));
CREATE TABLE IF NOT EXISTS counters (key TEXT PRIMARY KEY, n INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS playbooks (id INTEGER PRIMARY KEY AUTOINCREMENT, entity TEXT NOT NULL, name TEXT NOT NULL, about TEXT, area TEXT NOT NULL DEFAULT 'core',
  trigger_pipeline TEXT, trigger_stage TEXT, steps TEXT NOT NULL DEFAULT '[]', active INTEGER NOT NULL DEFAULT 1, created_at TEXT, updated_at TEXT);
CREATE TABLE IF NOT EXISTS playbook_runs (id INTEGER PRIMARY KEY AUTOINCREMENT, playbook_id INTEGER NOT NULL, entity TEXT NOT NULL, ref_type TEXT, ref_id INTEGER,
  label TEXT, started_by INTEGER, started_at TEXT);
CREATE TABLE IF NOT EXISTS agent_settings (agent TEXT PRIMARY KEY, enabled INTEGER NOT NULL DEFAULT 1, cap INTEGER NOT NULL DEFAULT 20);
CREATE TABLE IF NOT EXISTS agent_runs (id INTEGER PRIMARY KEY AUTOINCREMENT, agent TEXT NOT NULL, at TEXT NOT NULL, proposed INTEGER NOT NULL DEFAULT 0,
  done INTEGER NOT NULL DEFAULT 0, skipped INTEGER NOT NULL DEFAULT 0, error TEXT);
CREATE TABLE IF NOT EXISTS blobs (id INTEGER PRIMARY KEY AUTOINCREMENT, sha TEXT NOT NULL, size INTEGER NOT NULL, mime TEXT NOT NULL, name TEXT, created_by INTEGER, created_at TEXT);
CREATE TABLE IF NOT EXISTS blob_chunks (blob_id INTEGER NOT NULL, seq INTEGER NOT NULL, data BLOB NOT NULL, PRIMARY KEY (blob_id, seq));
CREATE TABLE IF NOT EXISTS ai_jobs (id INTEGER PRIMARY KEY AUTOINCREMENT, kind TEXT NOT NULL, entity TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'queued', input TEXT,
  blobs TEXT, ref_type TEXT, ref_id INTEGER, result TEXT, error TEXT, attempts INTEGER NOT NULL DEFAULT 0, tokens_in INTEGER, tokens_out INTEGER,
  created_by INTEGER, created_at TEXT, done_at TEXT);
CREATE TABLE IF NOT EXISTS outbox (id INTEGER PRIMARY KEY AUTOINCREMENT, entity TEXT NOT NULL, kind TEXT NOT NULL, title TEXT, payload TEXT, status TEXT NOT NULL DEFAULT 'queued',
  area TEXT NOT NULL DEFAULT 'core', ref_type TEXT, ref_id INTEGER, result TEXT, error TEXT, attempts INTEGER NOT NULL DEFAULT 0, created_by INTEGER, created_at TEXT, sent_at TEXT);
CREATE TABLE IF NOT EXISTS links (id INTEGER PRIMARY KEY AUTOINCREMENT, token_hash TEXT UNIQUE NOT NULL, kind TEXT NOT NULL, entity TEXT NOT NULL, ref_type TEXT, ref_id INTEGER,
  label TEXT, expires TEXT NOT NULL, uses INTEGER NOT NULL DEFAULT 0, max_uses INTEGER NOT NULL DEFAULT 50, active INTEGER NOT NULL DEFAULT 1, created_by INTEGER, created_at TEXT);
CREATE TABLE IF NOT EXISTS chat_steps (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER NOT NULL, entity TEXT, title TEXT NOT NULL, summary TEXT, status TEXT NOT NULL DEFAULT 'done',
  first_event INTEGER NOT NULL, last_event INTEGER NOT NULL, result TEXT, created_at TEXT, undone_at TEXT, undone_by INTEGER);
CREATE TABLE IF NOT EXISTS mail_in (id INTEGER PRIMARY KEY AUTOINCREMENT, message_key TEXT UNIQUE NOT NULL, from_addr TEXT, subject TEXT, user_id INTEGER,
  status TEXT NOT NULL, note TEXT, reply TEXT, files INTEGER NOT NULL DEFAULT 0, steps INTEGER NOT NULL DEFAULT 0, created_at TEXT, done_at TEXT);
CREATE TABLE IF NOT EXISTS ai_usage (id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL, user_id INTEGER, via TEXT NOT NULL, model TEXT,
  input_tokens INTEGER, output_tokens INTEGER, cache_read INTEGER, cache_write INTEGER, cost REAL NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS questions (id INTEGER PRIMARY KEY AUTOINCREMENT, entity TEXT NOT NULL, area TEXT NOT NULL DEFAULT 'core', kind TEXT NOT NULL, title TEXT NOT NULL, body TEXT,
  options TEXT NOT NULL, payload TEXT, ref_type TEXT, ref_id INTEGER, dedupe TEXT, status TEXT NOT NULL DEFAULT 'open', answer TEXT, result TEXT, answered_by INTEGER, answered_at TEXT, created_at TEXT, updated_at TEXT);
CREATE INDEX IF NOT EXISTS questions_status ON questions (status, id);
CREATE INDEX IF NOT EXISTS deals_stage ON deals (pipeline, stage);
CREATE INDEX IF NOT EXISTS activities_deal ON activities (deal_id, id);
CREATE INDEX IF NOT EXISTS events_record ON events (resource, record_id, id);
CREATE INDEX IF NOT EXISTS tasks_due ON tasks (status, due);
CREATE INDEX IF NOT EXISTS tasks_ref ON tasks (ref_type, ref_id);
CREATE INDEX IF NOT EXISTS dated_expires ON dated_items (status, expires);
CREATE INDEX IF NOT EXISTS files_ref ON files (ref_type, ref_id);
CREATE INDEX IF NOT EXISTS proposals_status ON proposals (status, id);
CREATE INDEX IF NOT EXISTS jobs_status ON ai_jobs (status, id);
`;
export const SCHEMA = KERNEL_SCHEMA + MODULES.map((m) => m.schema || "").join(";\n");
export function migrate(sql) {
  for (const s of SCHEMA.split(";").map((x) => x.trim()).filter(Boolean)) sql.run(s);
  try { sql.all("SELECT via FROM chat_steps LIMIT 0"); } catch { sql.run("ALTER TABLE chat_steps ADD COLUMN via TEXT"); } // 8 Dec: steps asked for by email
  try { sql.all("SELECT phone FROM users LIMIT 0"); } catch { sql.run("ALTER TABLE users ADD COLUMN phone TEXT"); } // 8 Dec: WhatsApp number (WhatsApp to the Desk)
  try { sql.all("SELECT ask_again FROM questions LIMIT 0"); } catch { sql.run("ALTER TABLE questions ADD COLUMN ask_again TEXT"); } // 8 Dec: "ask me again in a week"
  try { sql.all("SELECT claimed_at FROM outbox LIMIT 0"); } catch { sql.run("ALTER TABLE outbox ADD COLUMN claimed_at TEXT"); } // 21 Dec: when a send started (stuck sends are swept)
  try { sql.all("SELECT started_at FROM ai_jobs LIMIT 0"); } catch { sql.run("ALTER TABLE ai_jobs ADD COLUMN started_at TEXT"); } // 21 Dec: when a job started (stuck jobs are swept)
  for (const mod of MODULES) for (const [table, cols] of Object.entries(mod.columns || {})) for (const [col, type] of Object.entries(cols)) { // a module's columns added after its table existed
    if (!/^\w+$/.test(table + col) || !/^(TEXT|INTEGER|REAL)( NOT NULL DEFAULT ('[^']*'|-?\d+(\.\d+)?))?$/.test(type)) throw new Error(`Bad column ${table}.${col}`);
    try { sql.all(`SELECT ${col} FROM ${table} LIMIT 0`); } catch { sql.run(`ALTER TABLE ${table} ADD COLUMN ${col} ${type}`); }
  }
  for (const mod of MODULES) mod.backfill?.(sql); // a module's one-off data fixes; each must do nothing when there is nothing left to fix
}

// ---------- registries (kernel entries first, then every module's) ----------
// A resource definition: { table?, fields, required?, order?, area?, write?: roles, remove?: roles, enums?: {field: [...]}, dates?: [], numbers?: [],
//   bools?: [], json?: [], filters?: [], search?: [], defaults?: {}, prepare?(kit, row, before), after?(kit, rec, before), shape?(rec, kit),
//   scope?(kit) -> { where, args }, actions?: { name: (kit, rec, body) => data }, redact?: [] (columns kept out of the history) }
const RESOURCES = {
  companies: { fields: ["entity", "name", "country", "sector", "website", "notes"], required: ["name"], order: "name" },
  contacts: { fields: ["entity", "name", "company_id", "role", "email", "phone", "country", "source", "consent", "notes"], required: ["name"], order: "name",
    filters: ["company_id"], search: ["name", "email", "phone"] },
  tasks: { fields: ["entity", "title", "due", "owner_id", "status", "ref_type", "ref_id", "role", "notes"], required: ["title"], order: "status DESC, due IS NULL, due, position",
    enums: { status: ["open", "done", "dropped"] }, dates: ["due"], filters: ["status", "owner_id", "ref_type", "ref_id", "run_id"] },
  "dated-items": { table: "dated_items", fields: ["entity", "kind", "title", "expires", "authority", "reference", "ref_type", "ref_id", "status", "notes"],
    required: ["kind", "title", "expires"], order: "expires", dates: ["expires"], enums: { status: ["active", "renewed", "lapsed", "closed"] }, filters: ["status", "kind", "ref_type", "ref_id"],
    after: (kit, rec, before) => { if (before) for (const m of MODULES) m.onDated?.(kit, rec, before); } }, // e.g. "Renewed" on a staff document writes the employee record (hr.js)
  templates: { fields: ["entity", "channel", "name", "subject", "body"], required: ["channel", "name", "body"], order: "name", write: ["owner", "manager"], filters: ["channel"] },
  files: { fields: ["entity", "name", "kind", "location", "blob_id", "area", "status", "source", "ref_type", "ref_id", "expires", "data", "summary", "notes"], required: ["name"], order: "id DESC",
    enums: { area: ["core", ...AREAS], status: ["reading", "filed", "needs-review", "failed"] }, dates: ["expires"], json: ["data"], filters: ["kind", "status", "ref_type", "ref_id", "area", "source"],
    scope: (kit) => ({ where: `area IN (${kit.areas.map(() => "?").join(",")})`, args: kit.areas }),
    prepare: (kit, row, before) => { if (!before) row.created_by = kit.user.id; if (row.area && !kit.has(row.area)) fail(403, "You do not work in that area"); } },
  playbooks: { fields: ["entity", "name", "about", "area", "trigger_pipeline", "trigger_stage", "steps", "active"], required: ["name"], order: "name", write: ["owner", "manager"],
    enums: { area: ["core", ...AREAS] }, bools: ["active"], json: ["steps"], filters: ["area", "active"],
    prepare: (kit, row) => { if (row.steps !== undefined) row.steps = JSON.stringify(cleanSteps(parse(row.steps, []))); },
    actions: { start: (kit, pb, body) => startPlaybook(kit, pb, body) } },
};
function cleanSteps(steps) {
  if (!Array.isArray(steps)) fail(400, "Steps must be a list");
  return steps.slice(0, 60).map((s) => ({ title: String(s?.title || "").trim().slice(0, 200) || fail(400, "Every step needs a title"),
    offset_days: Math.max(0, Math.min(730, Math.round(Number(s.offset_days) || 0))), role: s.role ? String(s.role).slice(0, 60) : undefined }));
}

// Pipelines. `closed` stages end a deal; `won` opens the next pipeline, if any. `area` decides who may see it.
export const PIPELINES = {
  "atc": { entity: "atc", area: "sales", name: "Africa Trade Connect", prefix: "ATC",
    stages: ["New", "Screened", "Approved for outreach", "Contacted", "Packaging", "Introduced", "Funded"], closed: ["Funded", "Declined", "Parked", "Dropped"],
    fields: ["sector", "band", "score", "track", "goods", "why", "estimated_deal", "tenor", "bank", "bank_status", "registry", "registry_ref", "adverse", "contact_source"] },
  "shortlist-sales": { entity: "shortlist", area: "sales", name: "Shortlist sales", prefix: "SL",
    stages: ["New enquiry", "Contacted", "Qualified", "Consultation done", "Proposal sent", "Engagement signed", "Paid"], closed: ["Paid", "Lost", "No reply"],
    reason_for: ["Lost"], won: "Paid", next: "shortlist-delivery",
    fields: ["service_line", "activity", "jurisdiction", "visas", "timeline", "nationality", "residence", "delivery_partner", "whatsapp_consent"] },
  "shortlist-delivery": { entity: "shortlist", area: "clients", name: "Shortlist delivery", prefix: "SLD",
    stages: ["KYC collected", "Name and activity approval", "Licence issued", "Establishment card", "Visa and Emirates ID", "Bank account", "Handover complete"],
    closed: ["Handover complete", "Stopped"], reason_for: ["Stopped"],
    fields: ["service_line", "activity", "jurisdiction", "visas", "delivery_partner"] },
};
const DEAL_FIELDS = ["title", "company_id", "contact_id", "client_id", "owner_id", "value", "currency", "next_action", "next_date", "source", "page", "reel_id", "pillar", "campaign_id", "notes"];
const allStages = (p) => [...new Set([...p.stages, ...p.closed])];
const shapeDeal = (d) => d && { ...d, data: parse(d.data, {}) };

const ROUTES = {};      // first path segment -> { fn(kit, req), area }
const EXEC = {};
const LINKS = {};      // records a module keeps behind its own routes: { table, go(row), name(row) }, for links in Ask the Desk        // proposal kind -> { run(kit, payload, proposal) -> { resource, id }, area, auto, label }
const AGENTS = [];      // house agents: { id, name, about, area, run(kit) -> [{ entity, kind, title, body, payload, dedupe, confidence }] }
const AI = {};          // ai job kind -> { build(kit, job) -> request, apply(kit, job, output) -> result, area }
const INTAKE = {};      // document type -> { label, hint, fields, area, apply(kit, { file, fields, entity, confidence, summary }) -> { summary, links } }
const PUBLIC = {};      // link kind -> { fn(kit, link, req), area }
const HOOKS = {};       // verified calls from our own bots (/hooks/<name>, checked in worker.js) -> { fn(kit, body), area }
const CONNECTORS = {};  // outbox kind -> { label, needs: [env names], about }  (the sending itself is in src/connectors.js)
const EXPORT_TABLES = ["users", "companies", "contacts", "tasks", "dated_items", "templates", "files", "deals", "activities", "proposals", "events", "settings", "chat_steps", "ai_usage", "questions",
  "playbooks", "playbook_runs", "agent_runs", "blobs", "ai_jobs", "outbox"];
for (const d of Object.values(RESOURCES)) d.area ??= "core";
for (const mod of MODULES) {
  const area = mod.area ?? "core";
  for (const [n, d] of Object.entries(mod.resources || {})) RESOURCES[n] = { area, ...d };
  for (const [n, fn] of Object.entries(mod.routes || {})) ROUTES[n] = { fn, area };
  for (const [n, p] of Object.entries(mod.pipelines || {})) PIPELINES[n] = { area, ...p };
  for (const [n, e] of Object.entries(mod.executable || {})) EXEC[n] = { area, auto: false, ...(typeof e === "function" ? { run: e } : e) };
  for (const a of mod.agents || []) AGENTS.push({ area, ...a });
  for (const [n, a] of Object.entries(mod.ai || {})) AI[n] = { area, ...a };
  for (const [n, t] of Object.entries(mod.intake || {})) INTAKE[n] = { area, ...t };
  for (const [n, l] of Object.entries(mod.links || {})) LINKS[n] = l;
  for (const [n, fn] of Object.entries(mod.questions || {})) ANSWER[n] ??= fn;
  for (const [n, fn] of Object.entries(mod.public || {})) PUBLIC[n] = { fn, area };
  for (const [n, fn] of Object.entries(mod.hooks || {})) HOOKS[n] = { fn, area };
  Object.assign(CONNECTORS, mod.connectors || {});
  EXPORT_TABLES.push(...(mod.exportTables || []));
}
export const REGISTRY = { RESOURCES, ROUTES, EXEC, AGENTS, AI, INTAKE, PUBLIC, HOOKS, CONNECTORS, MODULES, LINKS };

// ---------- people ----------
// The built-in agents (the reels hook, Desk AI...) cover every entity, including entities added after they were created (decision 239).
const entitiesOf = (user) => (user.agent_key ? [...ENTITIES] : user.entities.split(",")).filter((e) => ENTITIES.includes(e));
// Owners and the built-in agents (Desk AI...) cover every area, including areas added after they were created.
const areasOf = (user) => user.role === "owner" || user.agent_key ? [...AREAS] : (user.areas != null ? user.areas.split(",") : DEFAULT_AREAS).filter((a) => AREAS.includes(a));
/** A WhatsApp number in the form Meta sends it: country code and number, digits only ("+971 50 123 4567" -> "971501234567"). Local numbers (starting 0) are refused. */
export function normPhone(v) {
  const d = String(v ?? "").replace(/[\s().-]/g, "").replace(/^\+/, "").replace(/^00/, "");
  if (!d) return null;
  if (!/^[1-9]\d{7,14}$/.test(d)) fail(400, `"${v}" is not a full phone number: write it with the country code, e.g. +971 50 123 4567`);
  return d;
}
const publicUser = (u) => ({ id: u.id, email: u.email, name: u.name, phone: u.phone || null, role: u.role, department: u.department, entities: u.entities.split(","), areas: areasOf(u),
  active: !!u.active, has_token: !!u.token_hash, house: !!u.agent_key });

/** The signed-in person: must be a named, active user. `owners` (from a deploy secret) are created on first sign-in. */
export function userForEmail(sql, email, owners = []) {
  email = String(email || "").trim().toLowerCase();
  if (!email) return null;
  let u = sql.all("SELECT * FROM users WHERE email = ?", email)[0];
  if (!u && owners.map((o) => o.trim().toLowerCase()).includes(email)) {
    const t = nowIso();
    sql.run("INSERT INTO users (email, name, role, created_at, updated_at) VALUES (?,?,?,?,?)", email, email.split("@")[0], "owner", t, t);
    u = sql.all("SELECT * FROM users WHERE email = ?", email)[0];
    rawEvent(sql, u, "create", "users", u.id, null, null, null, publicUser(u));
  }
  return u && u.active ? u : null;
}
/** Test mode only (worker.js, TEST_KEY): a stand-in owner so the system can be tried before sign-in is set up. */
export function testUser(sql, who) {
  const email = `${who}@test.invalid`;
  const u = userForEmail(sql, email, [email]);
  const name = `${who[0].toUpperCase()}${who.slice(1)} (test)`;
  if (u && u.name !== name) { sql.run("UPDATE users SET name = ? WHERE id = ?", name, u.id); u.name = name; }
  return u;
}
export function userForTokenHash(sql, hash) {
  const u = hash && sql.all("SELECT * FROM users WHERE token_hash = ? AND role = 'agent'", hash)[0];
  return u && u.active ? u : null;
}
/** The built-in agents (the AI reader and each house agent) act as their own user, so the history shows who did what. */
export function houseUser(sql, key, name) {
  let u = sql.all("SELECT * FROM users WHERE agent_key = ?", key)[0];
  if (!u) {
    const t = nowIso();
    sql.run("INSERT INTO users (name, role, department, areas, agent_key, created_at, updated_at) VALUES (?,?,?,?,?,?,?)", name, "agent", "Desk", AREAS.join(","), key, t, t);
    u = sql.all("SELECT * FROM users WHERE agent_key = ?", key)[0];
  }
  return u;
}

/** History lines keep sensitive columns out: a resource's `redact` fields show as "[hidden]", or "[changed]" when the value changed. */
function redacted(fields, before, after) {
  if (!fields?.length) return [before, after];
  const b = before && { ...before }, a = after && { ...after };
  for (const f of fields) {
    if (b && b[f] != null) b[f] = "[hidden]";
    if (a && a[f] != null) a[f] = before && before[f] !== after[f] ? "[changed]" : "[hidden]";
  }
  return [b, a];
}
function rawEvent(sql, user, action, resource, id, entity, area, before, after) {
  sql.run("INSERT INTO events (at, actor_id, actor, action, resource, record_id, entity, area, before, after) VALUES (?,?,?,?,?,?,?,?,?,?)",
    nowIso(), user?.id ?? null, user ? `${user.name} (${user.role})` : "system", action, resource, id, entity, area,
    before ? JSON.stringify(before) : null, after ? JSON.stringify(after) : null);
}

// ---------- the kit: what every route, module, agent and job works with ----------
export function makeKit(sql, user, opts = {}) {
  const mine = entitiesOf(user), areas = ["core", ...areasOf(user)];
  const system = !!opts.system; // house agents and the AI reader file things directly, under the autonomy rules
  const kit = {
    sql, user, mine, marks: mine.map(() => "?").join(","), areas, scope: mine, test: !!opts.test, env: opts.env || {}, envNames: opts.envNames || [], system, chat: !!opts.chat, via: opts.via || null, // chat: a person asked for it in Ask the Desk (via "email" when it came by email)
    today: dubaiDate(), now: nowIso, fail, ok, isDate, addDays, round2, parse, ENTITIES, AREAS, PIPELINES, REGISTRY,
    has: (area) => areas.includes(area),
    need: (area) => areas.includes(area) || fail(403, "You do not work in that area"),
    can: (...roles) => roles.includes(user.role),
    canWrite: (roles = WRITE_ROLES) => system || roles.includes(user.role) || fail(403, "Your role cannot change this"),
    entityOf: (value) => { const e = value || mine[0]; if (!ENTITIES.includes(e)) fail(400, `Entity must be one of: ${ENTITIES.join(", ")}`); if (!mine.includes(e)) fail(403, "You do not work on that entity"); return e; },
    atomic: (fn) => (sql.atomic ? sql.atomic(fn) : fn()),
    log: (action, resource, id, entity, before, after, area) => rawEvent(sql, user, action, resource, id, entity, area ?? RESOURCES[resource]?.area ?? "core", ...redacted(RESOURCES[resource]?.redact, before, after)),
    userName: (id) => (id && sql.all("SELECT name FROM users WHERE id = ?", id)[0]?.name) || null,
    setting: (entity, key, fallback = null) => parse(sql.all("SELECT value FROM settings WHERE entity IN (?, '*') AND key = ? ORDER BY entity = '*'", entity, key)[0]?.value, fallback),
    setSetting: (entity, key, value) => sql.run("INSERT INTO settings (entity, key, value, updated_at) VALUES (?,?,?,?) ON CONFLICT (entity, key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at",
      entity, key, JSON.stringify(value), nowIso()),
    nextNumber: (key) => { sql.run("INSERT INTO counters (key, n) VALUES (?, 1) ON CONFLICT (key) DO UPDATE SET n = n + 1", key); return sql.all("SELECT n FROM counters WHERE key = ?", key)[0].n; },
  };
  kit.create = (resource, body) => createRecord(kit, resource, body);
  kit.update = (resource, id, set) => updateRecord(kit, resource, id, set);
  kit.get = (resource, id) => getRecord(kit, resource, id);
  kit.remove = (resource, id) => { const def = defOf(kit, resource), before = rawRecord(kit, resource, id); def.beforeDelete?.(kit, before); // as the Delete button does
    sql.run(`DELETE FROM ${def.table || resource} WHERE id = ?`, before.id); kit.log("delete", resource, before.id, before.entity, before, null, def.area); return before; };
  kit.createDeal = (body) => createDeal(kit, body);
  kit.moveDeal = (deal, body) => moveDeal(kit, deal, body);
  kit.addActivity = (deal, kind, text) => addActivity(kit, deal, kind, text);
  kit.startPlaybook = (pb, body) => startPlaybook(kit, pb, body);
  kit.act = (p) => act(kit, p);
  kit.blob = {
    put: (bytes, { mime, name } = {}) => putBlob(kit, bytes, mime, name),
    get: (id) => getBlob(sql, id),
    meta: (id) => sql.all("SELECT * FROM blobs WHERE id = ?", +id)[0] || null,
  };
  kit.ai = {
    on: !!opts.aiOn,
    enqueue: (kind, { entity, input, blobs, ref_type, ref_id } = {}) => {
      if (!AI[kind]) fail(400, "Unknown AI job");
      sql.run("INSERT INTO ai_jobs (kind, entity, input, blobs, ref_type, ref_id, created_by, created_at) VALUES (?,?,?,?,?,?,?,?)", kind, kit.entityOf(entity), JSON.stringify(input || {}),
        JSON.stringify(blobs || []), ref_type || null, ref_id || null, user.id, nowIso());
      kit.wake = true; // tells the worker to run the queue after this request
      return sql.all("SELECT last_insert_rowid() AS id")[0].id;
    },
  };
  kit.outbox = {
    add: (kind, { entity, title, payload, ref_type, ref_id, area } = {}) => {
      if (!CONNECTORS[kind]) fail(400, "Unknown connection");
      sql.run("INSERT INTO outbox (entity, kind, title, payload, status, area, ref_type, ref_id, created_by, created_at) VALUES (?,?,?,?,?,?,?,?,?,?)", kit.entityOf(entity), kind, title || kind,
        JSON.stringify(payload || {}), EMAIL.halt && isEmailKind(kind) ? "halted" : "queued", area || "core", ref_type || null, ref_id || null, user.id, nowIso());
      kit.wake = true;
      return sql.all("SELECT last_insert_rowid() AS id")[0].id;
    },
  };
  kit.link = {
    /** A private address for someone outside (e.g. a client upload page). The token is returned once; only its hash is kept. */
    create: (kind, { entity, ref_type, ref_id, label: text, days = 14, max_uses = 50 } = {}) => {
      if (!PUBLIC[kind]) fail(400, "Unknown link kind");
      const token = randomBytes(24).toString("base64url");
      sql.run("INSERT INTO links (token_hash, kind, entity, ref_type, ref_id, label, expires, max_uses, created_by, created_at) VALUES (?,?,?,?,?,?,?,?,?,?)", sha256(token), kind, kit.entityOf(entity),
        ref_type || null, ref_id || null, text || null, addDays(kit.today, Math.max(1, Math.min(90, +days || 14))), Math.max(1, Math.min(500, +max_uses || 50)), user.id, nowIso());
      const id = sql.all("SELECT last_insert_rowid() AS id")[0].id;
      kit.log("create", "links", id, kit.entityOf(entity), null, { kind, ref_type, ref_id, label: text });
      return { id, token, path: `/u/${token}` };
    },
  };
  // Secrets at rest (the vault): AES-256-GCM with keys that live only in the Worker's secrets. VAULT_KEY seals; VAULT_KEY_OLD
  // (comma-separated) only opens, so a key can be rotated: set the new key, keep the old one there, re-seal, then drop it.
  // v2 text names its key (first 8 hex of its hash) and binds the secret to `aad` (e.g. the row it belongs to), so a sealed
  // value copied onto another row will not open. v1 text (no key name, no binding) still opens with any configured key.
  const keyOf = (k) => createHash("sha256").update(String(k)).digest(), kidOf = (buf) => createHash("sha256").update(buf).digest("hex").slice(0, 8);
  const current = () => (opts.vaultKey && String(opts.vaultKey).length >= 32 ? keyOf(opts.vaultKey) : fail(503, "The vault key is not set up yet."));
  const all = () => [opts.vaultKey, ...String(opts.vaultKeyOld || "").split(",")].map((k) => String(k || "").trim()).filter((k) => k.length >= 32).map(keyOf);
  const bind = (aad) => Buffer.from(`desk:${aad ?? ""}`, "utf8");
  kit.seal = (text, aad) => { const k = current(), iv = randomBytes(12), c = createCipheriv("aes-256-gcm", k, iv); c.setAAD(bind(aad));
    const ct = Buffer.concat([c.update(String(text), "utf8"), c.final()]);
    return `v2.${kidOf(k)}.${iv.toString("base64url")}.${ct.toString("base64url")}.${c.getAuthTag().toString("base64url")}`; };
  kit.open = (sealed, aad) => {
    const parts = String(sealed || "").split("."), v = parts[0];
    if (v !== "v1" && v !== "v2") fail(500, "This secret cannot be read");
    const [kid, iv, ct, tag] = v === "v2" ? parts.slice(1) : [null, ...parts.slice(1)];
    const keys = all(); if (!keys.length) current();
    for (const k of v === "v2" ? keys.filter((x) => kidOf(x) === kid) : keys) {
      try { const d = createDecipheriv("aes-256-gcm", k, Buffer.from(iv, "base64url")); if (v === "v2") d.setAAD(bind(aad)); d.setAuthTag(Buffer.from(tag, "base64url"));
        return Buffer.concat([d.update(Buffer.from(ct, "base64url")), d.final()]).toString("utf8"); } catch { /* try the next key */ }
    }
    fail(500, "This secret cannot be read");
  };
  /** True when a sealed value already uses the current key and format (nothing to re-seal). */
  kit.sealedFresh = (sealed) => { try { return String(sealed || "").startsWith(`v2.${kidOf(current())}.`); } catch { return false; } };
  return kit;
}

// ---------- records ----------
function pick(def, body, creating) {
  const row = {};
  for (const f of def.fields) { const v = body[f]; if (v === undefined) continue; if (v === "" || v === null) { if (!creating) row[f] = null; continue; } row[f] = v; }
  for (const [f, list] of Object.entries(def.enums || {})) if (row[f] != null && !list.includes(row[f])) fail(400, `${label(f)} must be one of: ${list.join(", ")}`);
  for (const f of def.dates || []) if (row[f] != null && !isDate(row[f])) fail(400, `${label(f)} must be a date (YYYY-MM-DD)`);
  for (const f of def.numbers || []) if (row[f] != null) { const n = Number(row[f]); if (!Number.isFinite(n)) fail(400, `${label(f)} must be a number`); row[f] = n; }
  for (const f of def.bools || []) if (row[f] != null) row[f] = [true, 1, "1", "true", "on", "yes"].includes(row[f]) ? 1 : 0;
  for (const f of def.json || []) if (row[f] != null && typeof row[f] !== "string") row[f] = JSON.stringify(row[f]);
  for (const [f, v] of Object.entries(row)) { if (typeof v === "string") row[f] = v.slice(0, 20000); else if (typeof v === "object" && v !== null) fail(400, `${label(f)} has the wrong shape`); }
  return row;
}
const shapeRec = (kit, def, rec) => { if (!rec) return rec; const out = { ...rec }; for (const f of def.json || []) out[f] = parse(out[f]); return def.shape ? def.shape(out, kit) : out; };
function defOf(kit, name) { const def = RESOURCES[name] || fail(404, "Unknown address"); kit.need(def.area); return def; }
function rawRecord(kit, name, id) {
  const def = RESOURCES[name], sc = def.scope?.(kit);
  const rec = kit.sql.all(`SELECT * FROM ${def.table || name} WHERE id = ?${sc ? ` AND (${sc.where})` : ""}`, +id, ...(sc?.args || []))[0];
  if (!rec || !kit.mine.includes(rec.entity)) fail(404, "Not found");
  return rec;
}
function getRecord(kit, name, id) { const def = defOf(kit, name); return shapeRec(kit, def, rawRecord(kit, name, id)); }
function createRecord(kit, name, body) {
  const def = defOf(kit, name), table = def.table || name;
  const row = { ...(def.defaults || {}), ...pick(def, body || {}, true) };
  row.entity = kit.entityOf(row.entity);
  def.prepare?.(kit, row, null);
  for (const f of def.required || []) if (!String(row[f] ?? "").trim()) fail(400, `${label(f)} is needed`);
  const t = nowIso(), cols = [...Object.keys(row), "created_at", "updated_at"];
  kit.sql.run(`INSERT INTO ${table} (${cols.join(",")}) VALUES (${cols.map(() => "?").join(",")})`, ...Object.values(row), t, t);
  const rec = kit.sql.all(`SELECT * FROM ${table} WHERE id = last_insert_rowid()`)[0];
  kit.log("create", name, rec.id, rec.entity, null, rec, def.area);
  def.after?.(kit, rec, null);
  return shapeRec(kit, def, kit.sql.all(`SELECT * FROM ${table} WHERE id = ?`, rec.id)[0]);
}
function updateRecord(kit, name, id, body) {
  const def = defOf(kit, name), table = def.table || name, before = rawRecord(kit, name, id);
  const set = pick(def, body || {}, false); delete set.entity;
  def.prepare?.(kit, set, before);
  for (const f of def.required || []) if (f in set && !String(set[f] ?? "").trim()) fail(400, `${label(f)} is needed`);
  if (Object.keys(set).length) kit.sql.run(`UPDATE ${table} SET ${Object.keys(set).map((k) => `${k} = ?`).join(", ")}, updated_at = ? WHERE id = ?`, ...Object.values(set), nowIso(), +id);
  const after = kit.sql.all(`SELECT * FROM ${table} WHERE id = ?`, +id)[0];
  kit.log("update", name, after.id, after.entity, before, after, def.area);
  def.after?.(kit, after, before);
  return shapeRec(kit, def, kit.sql.all(`SELECT * FROM ${table} WHERE id = ?`, +id)[0]);
}
function listRecords(kit, name, q) {
  const def = defOf(kit, name), table = def.table || name, sc = def.scope?.(kit);
  const where = [`entity IN (${kit.marks})`], args = [...kit.mine];
  if (q.entity) { where.push("entity = ?"); args.push(q.entity); }
  for (const f of def.filters || (def.fields.includes("status") ? ["status"] : [])) if (q[f] !== undefined && q[f] !== "") { where.push(`${f} = ?`); args.push(q[f]); }
  if (q.q) { // also matches with spaces and punctuation ignored: "Riverstone" finds "River Stone FZ-LLC"
    const cols = def.search || [def.fields.includes("title") ? "title" : "name"], squeezed = String(q.q).toLowerCase().replace(/[\s.,'&()\/-]+/g, "");
    const squash = (c) => `REPLACE(REPLACE(REPLACE(REPLACE(REPLACE(lower(${c}), ' ', ''), '-', ''), '.', ''), ',', ''), '''', '')`;
    where.push(`(${cols.map((c) => `${c} LIKE ?${squeezed ? ` OR ${squash(c)} LIKE ?` : ""}`).join(" OR ")})`);
    for (const _ of cols) args.push(`%${q.q}%`, ...(squeezed ? [`%${squeezed}%`] : []));
  }
  if (sc) { where.push(`(${sc.where})`); args.push(...sc.args); }
  return kit.sql.all(`SELECT * FROM ${table} WHERE ${where.join(" AND ")} ORDER BY ${def.order || "id DESC"} LIMIT ?`, ...args, Math.min(+q.limit || 500, 2000)).map((r) => shapeRec(kit, def, r));
}

// ---------- pipelines ----------
function dealData(p, input, base = {}) {
  const out = { ...base };
  for (const [k, v] of Object.entries(input || {})) { if (!p.fields.includes(k)) continue; if (v === "" || v == null) delete out[k]; else out[k] = String(v).slice(0, 2000); }
  return out;
}
function dealRow(body, creating) {
  const row = Object.fromEntries(DEAL_FIELDS.filter((f) => body[f] !== undefined && !(creating && body[f] === "")).map((f) => [f, body[f] === "" ? null : body[f]]));
  if (row.next_date && !isDate(row.next_date)) fail(400, "Next date must be YYYY-MM-DD");
  if (row.value != null) { row.value = Number(row.value); if (!Number.isFinite(row.value)) fail(400, "Value must be a number"); }
  return row;
}
function addActivity(kit, deal, kind, text) {
  kit.sql.run("INSERT INTO activities (deal_id, entity, kind, text, actor_id, actor, at) VALUES (?,?,?,?,?,?,?)", deal.id, deal.entity, kind, text || null, kit.user.id, `${kit.user.name} (${kit.user.role})`, nowIso());
}
function pipelineFor(kit, id) { const p = PIPELINES[id] || fail(400, "Unknown pipeline"); kit.entityOf(p.entity); kit.need(p.area); return p; }
function autoPlaybooks(kit, deal) {
  for (const pb of kit.sql.all("SELECT * FROM playbooks WHERE active = 1 AND trigger_pipeline = ? AND trigger_stage = ? AND entity = ?", deal.pipeline, deal.stage, deal.entity)) {
    if (kit.sql.all("SELECT 1 FROM playbook_runs WHERE playbook_id = ? AND ref_type = 'deal' AND ref_id = ?", pb.id, deal.id).length) continue;
    startPlaybook(kit, pb, { ref_type: "deal", ref_id: deal.id, label: deal.title, owner_id: deal.owner_id });
  }
}
function createDeal(kit, body) {
  const p = pipelineFor(kit, body.pipeline), row = dealRow(body, true);
  if (!String(row.title ?? "").trim()) fail(400, "title is needed");
  const asked = body.stage || p.stages[0];
  if (!allStages(p).includes(asked)) fail(400, "Unknown stage for this pipeline");
  const stage = p.closed.includes(asked) ? p.stages[0] : asked; // a deal added as won or lost is opened, then moved, so closing does its work (closed date, delivery job, onboarding)
  const t = nowIso(), cols = [...Object.keys(row), "entity", "pipeline", "stage", "parent_id", "data", "created_at", "updated_at"];
  kit.sql.run(`INSERT INTO deals (${cols.join(",")}) VALUES (${cols.map(() => "?").join(",")})`, ...Object.values(row), p.entity, body.pipeline, stage,
    body.parent_id ?? null, JSON.stringify(dealData(p, body.data)), t, t);
  const id = kit.sql.all("SELECT last_insert_rowid() AS id")[0].id;
  kit.sql.run("UPDATE deals SET ref = ? WHERE id = ?", `${p.prefix}-${t.slice(0, 4)}-${String(id).padStart(4, "0")}`, id);
  const rec = shapeDeal(kit.sql.all("SELECT * FROM deals WHERE id = ?", id)[0]);
  kit.log("create", "deals", id, p.entity, null, rec, p.area);
  addActivity(kit, rec, "created", `Opened at "${stage}"`);
  autoPlaybooks(kit, rec);
  for (const m of MODULES) m.onDeal?.(kit, rec, null);
  if (stage !== asked) return moveDeal(kit, rec, { stage: asked, lost_reason: body.lost_reason || ((p.reason_for || []).includes(asked) ? "Recorded as closed when it was added" : "") }).deal;
  return rec;
}
function moveDeal(kit, deal, body) {
  const p = PIPELINES[deal.pipeline], stage = body.stage;
  if (!allStages(p).includes(stage)) fail(400, "Unknown stage for this pipeline");
  if (stage === deal.stage) fail(409, "The deal is already at that stage");
  const reason = String(body.lost_reason || "").trim();
  if ((p.reason_for || []).includes(stage) && !reason) fail(400, "A reason is needed");
  const t = nowIso(), closed = p.closed.includes(stage);
  kit.sql.run("UPDATE deals SET stage = ?, lost_reason = ?, closed_at = ?, updated_at = ? WHERE id = ?", stage, reason || null, closed ? t : null, t, deal.id);
  const after = shapeDeal(kit.sql.all("SELECT * FROM deals WHERE id = ?", deal.id)[0]);
  kit.log("move", "deals", deal.id, deal.entity, { stage: deal.stage }, { stage, lost_reason: reason || null }, p.area);
  addActivity(kit, deal, "stage", `${deal.stage} → ${stage}${reason ? `: ${reason}` : ""}`);
  autoPlaybooks(kit, after);
  let next = null; // a won sale opens the delivery job, once
  if (p.won === stage && p.next && !kit.sql.all("SELECT 1 FROM deals WHERE parent_id = ? AND pipeline = ?", deal.id, p.next).length) {
    const sys = makeKit(kit.sql, kit.user, { system: true, env: kit.env, test: kit.test });
    sys.areas.push(PIPELINES[p.next].area); // the hand-over is the system's doing, whoever closed the sale
    next = createDeal(sys, { pipeline: p.next, title: deal.title, company_id: deal.company_id, contact_id: deal.contact_id, client_id: deal.client_id, owner_id: deal.owner_id,
      value: deal.value, currency: deal.currency, parent_id: deal.id, data: parse(deal.data, {}) });
  }
  for (const m of MODULES) m.onDeal?.(kit, after, shapeDeal(deal));
  return { deal: after, next };
}

// ---------- playbooks: a named list of steps that becomes dated tasks ----------
function startPlaybook(kit, pb, body = {}) {
  kit.canWrite();
  const steps = typeof pb.steps === "string" ? parse(pb.steps, []) : pb.steps || [];
  if (!steps.length) fail(400, "This playbook has no steps");
  const start = body.start && isDate(body.start) ? body.start : kit.today;
  kit.sql.run("INSERT INTO playbook_runs (playbook_id, entity, ref_type, ref_id, label, started_by, started_at) VALUES (?,?,?,?,?,?,?)", pb.id, pb.entity, body.ref_type || null,
    body.ref_id ? +body.ref_id : null, body.label || null, kit.user.id, nowIso());
  const run = kit.sql.all("SELECT * FROM playbook_runs WHERE id = last_insert_rowid()")[0], t = nowIso();
  steps.forEach((s, i) => kit.sql.run("INSERT INTO tasks (entity, title, due, owner_id, ref_type, ref_id, run_id, position, role, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)", pb.entity,
    body.label ? `${s.title} · ${body.label}` : s.title, addDays(start, s.offset_days || 0), body.owner_id ? +body.owner_id : null, run.ref_type, run.ref_id, run.id, i + 1, s.role || null, t, t));
  kit.log("start", "playbooks", pb.id, pb.entity, null, { run: run.id, tasks: steps.length, ref_type: run.ref_type, ref_id: run.ref_id }, pb.area);
  return { run, tasks: kit.sql.all("SELECT * FROM tasks WHERE run_id = ? ORDER BY position", run.id) };
}

// ---------- files stored inside the Desk (1 MB pieces in the database; no outside storage service) ----------
const CHUNK = 1024 * 1024, MAX_FILE = 15 * CHUNK;
const MIMES = ["application/pdf", "image/jpeg", "image/png", "image/webp", "image/gif", "text/plain", "text/csv", XLSX_MIME]; // Excel: annual accounts (18 Dec 2026)
function putBlob(kit, bytes, mime, name) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes || []);
  mime = String(mime || "").split(";")[0].trim().toLowerCase();
  if (!b.length) fail(400, "The file is empty");
  if (b.length > MAX_FILE) fail(413, "Files can be up to 15 MB");
  if (mime === "application/octet-stream" && /\.xlsx$/i.test(String(name || ""))) mime = XLSX_MIME; // some browsers send no type for .xlsx
  if (!MIMES.includes(mime)) fail(415, /\.xls$/i.test(String(name || "")) ? "Old Excel files (.xls) cannot be read: save it as .xlsx and send it again" : "Use a PDF, a photo (JPG, PNG, WebP), an Excel file (.xlsx) or a text file");
  kit.sql.run("INSERT INTO blobs (sha, size, mime, name, created_by, created_at) VALUES (?,?,?,?,?,?)", createHash("sha256").update(b).digest("hex"), b.length, mime,
    String(name || "file").replace(/[\\/\0-\x1f]/g, "_").slice(0, 200), kit.user.id, nowIso());
  const id = kit.sql.all("SELECT last_insert_rowid() AS id")[0].id;
  for (let i = 0, seq = 0; i < b.length; i += CHUNK, seq++) kit.sql.run("INSERT INTO blob_chunks (blob_id, seq, data) VALUES (?,?,?)", id, seq, b.subarray(i, i + CHUNK));
  return kit.sql.all("SELECT * FROM blobs WHERE id = ?", id)[0];
}
export function getBlob(sql, id) {
  const meta = sql.all("SELECT * FROM blobs WHERE id = ?", +id)[0];
  if (!meta) return null;
  const out = new Uint8Array(meta.size); let at = 0;
  for (const c of sql.all("SELECT data FROM blob_chunks WHERE blob_id = ? ORDER BY seq", meta.id)) { const part = new Uint8Array(c.data); out.set(part, at); at += part.length; }
  return { ...meta, bytes: out };
}

// ---------- proposals, autonomy and the wording guard ----------
const KERNEL_EXEC = {
  "task.create": { auto: true, label: "Add a task", run: (kit, p) => ({ resource: "tasks", id: createRecord(kit, "tasks", p).id }) },
  "dated-item.create": { auto: true, label: "Track an expiry date", run: (kit, p) => ({ resource: "dated-items", id: createRecord(kit, "dated-items", p).id }) },
  "contact.create": { auto: true, label: "Add a person", run: (kit, p) => ({ resource: "contacts", id: createRecord(kit, "contacts", p).id }) },
  "company.create": { auto: true, label: "Add a company", run: (kit, p) => ({ resource: "companies", id: createRecord(kit, "companies", p).id }) },
  "deal.create": { auto: true, label: "Open a pipeline record", run: (kit, p, pr) => { if (PIPELINES[p.pipeline]?.entity !== pr.entity) fail(400, "The proposal's pipeline does not belong to its entity");
    return { resource: "deals", id: createDeal(kit, p).id }; } },
  "deal.move": { auto: false, label: "Move a pipeline record", run: (kit, p, pr) => { const d = dealFor(kit, p, pr); moveDeal(kit, d, p); return { resource: "deals", id: d.id }; } },
  "deal.note": { auto: true, label: "Add a note to a pipeline record", run: (kit, p, pr) => { const d = dealFor(kit, p, pr);
    addActivity(kit, d, "note", String(p.text || pr.body || "").slice(0, 4000) || fail(400, "A note needs text")); return { resource: "deals", id: d.id }; } },
  "record.create": { auto: false, label: "Add a record to a register (asked for in Ask the Desk)", payload: "{ resource, ...the resource's fields }",
    run: (kit, p) => { const { resource, ...fields } = p, def = chatResource(resource); kit.canWrite(def.write); return { resource, id: createRecord(kit, resource, fields).id }; } },
  "playbook.start": { auto: false, label: "Start a playbook", run: (kit, p, pr) => { const pb = kit.sql.all("SELECT * FROM playbooks WHERE id = ? AND entity = ?", +p.playbook_id, pr.entity)[0] || fail(400, "That playbook no longer exists");
    return { resource: "playbooks", id: pb.id, run: startPlaybook(kit, pb, p).run.id }; } },
};
for (const [k, e] of Object.entries(KERNEL_EXEC)) EXEC[k] ??= { area: "core", ...e };
function dealFor(kit, payload, proposal) {
  const d = kit.sql.all("SELECT * FROM deals WHERE id = ?", +payload.deal_id)[0];
  if (!d || d.entity !== proposal.entity) fail(400, "The deal in this proposal no longer exists");
  return d;
}
const areaOfKind = (kind, payload) => kind === "record.create" ? (RESOURCES[payload?.resource]?.area || "core")
  : EXEC[kind]?.area === "core" && kind.startsWith("deal.") ? (PIPELINES[payload?.pipeline]?.area || "core") : (EXEC[kind]?.area || "core");
/** Registers the chat may add to through record.create (never the vault, the document store or the house settings). */
function chatResource(name) {
  const def = RESOURCES[name];
  if (!def || def.area === "vault" || ["files", "playbooks", "templates"].includes(name)) fail(400, `Records of "${name}" cannot be added this way`);
  return def;
}
/** Email kill switch (owner, 16 Dec 2026, decision 237): EMAIL_HALT = "1" on the Worker (wrangler.toml [vars], set by erp-deploy.yml
 *  input "email"). While on, no bot drafts or sends email: agents and the chat file no email proposals, email outbox items are kept with
 *  status "halted" (never lost; back to "queued" when the switch is off), email reminders wait, and email-in requests get no reply. */
export const EMAIL = { halt: false };
export const setEmailHalt = (env) => { EMAIL.halt = String(env?.EMAIL_HALT ?? "") === "1"; return EMAIL.halt; };
export const isEmailKind = (kind) => /^(email|mail)\.|^invoice\.(send|reminder)$|^accounts\.message$/.test(String(kind || ""));
/** Whether an agent's item would draft an email: an email step, or a question whose answer would send one. */
export const draftsEmail = (p) => isEmailKind(p?.kind) || (p?.options || []).some((o) => isEmailKind(o?.do?.kind));
/** Anything a client or the public would see (messages, posts, sending an invoice, reminders). From the chat these wait for a decision unless an owner explicitly set the step to run by itself. */
export const isOutward = (kind) => !!EXEC[kind]?.outward || /^(message|post|reel)\.|\.(send|reminder|message|publish)$/.test(kind);
/** Internal record-keeping a person may ask for in the chat; it runs at once unless the owners set that step to "ask first". Modules add kinds with `chat: true`. */
const CHAT_SAFE = new Set(["task.create", "dated-item.create", "contact.create", "company.create", "deal.create", "deal.note", "record.create"]);
/** "auto" or "ask": whether a step runs at once. Owners set auto.<kind> per step; auto.chat ("internal" or "ask") covers requests made in the chat. */
export function modeFor(kit, kind) {
  const ex = EXEC[kind]; if (!ex) return "ask";
  const set = kit.setting("*", `auto.${kind}`, null), base = set || (ex.auto ? "auto" : "ask");
  if (!kit.chat) return base;
  if (kit.setting("*", "auto.chat", "internal") === "ask" || (["email", "whatsapp"].includes(kit.via) && kit.setting("*", `auto.${kit.via}`, "internal") === "ask")) return "ask";
  if (isOutward(kind)) return set === "auto" ? "auto" : "ask"; // outward: only when an owner has explicitly let that step run by itself
  return set || (CHAT_SAFE.has(kind) || ex.chat ? "auto" : base);
}
/** Public wording rules, checked before anything written by an agent is shown or sent. ATC is an introducer only. */
export function wordingFlags(entity, ...texts) {
  if (entity !== "atc") return [];
  const hit = texts.filter(Boolean).join(" ").match(/\b(financ\w*|loans?|lend\w*|capital|credit facilit\w*)\b/gi);
  return hit ? [`ATC wording: avoid "${[...new Set(hit.map((h) => h.toLowerCase()))].join('", "')}"`] : [];
}
const shapeProposal = (p) => p && { ...p, payload: parse(p.payload), result: parse(p.result), flags: parse(p.flags, []) };
function runProposal(kit, p, payload) {
  const ex = EXEC[p.kind];
  return ex.run(kit, { ...(payload || {}), entity: p.entity }, p);
}
/** How agents and the AI reader do things: file a proposal, and carry it out at once when the owners' autonomy rules allow.
 *  p = { entity, kind, title, body?, payload?, confidence? (0..1), dedupe?, text? (outward wording to check) }. Returns the proposal. */
function act(kit, p) {
  if (EMAIL.halt && isEmailKind(p.kind)) return null; // email is halted: nothing drafted
  const entity = kit.entityOf(p.entity), sql = kit.sql;
  if (p.dedupe) {
    const seen = sql.all("SELECT id, status, created_at FROM proposals WHERE dedupe = ? ORDER BY id DESC LIMIT 1", p.dedupe)[0];
    if (seen && (seen.status === "pending" || Date.parse(seen.created_at) > Date.now() - (p.quiet_days ?? 14) * DAY)) return null;
  }
  const payload = p.payload || null, area = p.area || areaOfKind(p.kind, payload), conf = p.confidence == null ? null : Math.max(0, Math.min(1, +p.confidence));
  const flags = wordingFlags(entity, p.text, p.kind.startsWith("message.") || p.kind.startsWith("post.") ? `${p.title} ${p.body || ""}` : "");
  const t = nowIso();
  sql.run("INSERT INTO proposals (entity, kind, title, body, payload, area, dedupe, flags, confidence, proposed_by, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)", entity, p.kind,
    String(p.title).slice(0, 300), p.body ? String(p.body).slice(0, 8000) : null, payload && JSON.stringify(payload), area, p.dedupe || null, flags.length ? JSON.stringify(flags) : null, conf, kit.user.id, t, t);
  let row = sql.all("SELECT * FROM proposals WHERE id = last_insert_rowid()")[0];
  kit.log("propose", "proposals", row.id, entity, null, shapeProposal(row), area);
  const ex = EXEC[p.kind], mode = modeFor(kit, p.kind);
  if (ex && mode === "auto" && !flags.length && (conf == null || conf >= kit.setting("*", "auto.threshold", 0.8))) {
    try {
      const result = kit.atomic(() => runProposal(makeKit(sql, kit.user, { system: true, env: kit.env, test: kit.test, vaultKey: kit._vaultKey, vaultKeyOld: kit._vaultKeyOld }), row, payload));
      sql.run("UPDATE proposals SET status = 'auto', result = ?, decided_at = ?, updated_at = ? WHERE id = ?", JSON.stringify(result), t, t, row.id);
      kit.log("auto", "proposals", row.id, entity, { status: "pending" }, { status: "auto", result }, area);
    } catch (e) {
      if (!(e instanceof HttpError)) throw e;
      sql.run("UPDATE proposals SET flags = ? WHERE id = ?", JSON.stringify([...flags, `Could not be done automatically: ${e.message}`]), row.id);
    }
    row = sql.all("SELECT * FROM proposals WHERE id = ?", row.id)[0];
  }
  return shapeProposal(row);
}

/** Backups (worker.js hourly): when the newest good backup is older than this, the owners get a task (one open at a time) and Admin > Backups a warning. */
export const STALE_BACKUP_HOURS = 30;
export function staleBackupAlert(sql, { hours, last } = {}) {
  if (sql.all("SELECT 1 FROM tasks WHERE ref_type = 'backup' AND status = 'open' LIMIT 1").length) return null;
  const kit = makeKit(sql, houseUser(sql, "agent:backups", "Backups"), { system: true }), owner = sql.all("SELECT id FROM users WHERE role = 'owner' AND active = 1 ORDER BY id LIMIT 1")[0]?.id;
  const age = Number.isFinite(hours) ? `${Math.round(hours)} hours old` : "missing";
  return createRecord(kit, "tasks", { entity: ENTITIES[0], title: `Backups: the newest good backup is ${age}`, due: kit.today, owner_id: owner, ref_type: "backup",
    notes: `${last ? `Last good backup ${last.ref} at ${last.at}.` : "No good backup is on record."} Open Admin > Backups: try "Back up now" and read the log for the error (often the size of stored files, or the bucket or key).` });
}

// ---------- house agents: rule-based helpers that run on a schedule and act through act() ----------
export function runAgents(sql, { only, env, test } = {}) {
  const report = [];
  for (const a of AGENTS) {
    if (only && a.id !== only) continue;
    const set = sql.all("SELECT * FROM agent_settings WHERE agent = ?", a.id)[0] || { enabled: 1, cap: 20 };
    if (!set.enabled && !only) continue;
    const kit = makeKit(sql, houseUser(sql, `agent:${a.id}`, a.name), { system: true, env, test });
    let proposed = 0, done = 0, skipped = 0, error = null;
    try {
      for (const p of a.run(kit) || []) {
        if (proposed + done >= set.cap) { skipped++; continue; }
        if (EMAIL.halt && draftsEmail(p)) { skipped++; continue; } // email is halted: no email drafts or "send it?" questions
        if (p.kind === "question") { // an agent asks the team instead of acting: not again while open, answered recently, or put off
          const last = sql.all("SELECT * FROM questions WHERE dedupe = ? ORDER BY id DESC LIMIT 1", p.dedupe)[0], today = dubaiDate();
          if (last && (last.status === "open" || (last.ask_again ? last.ask_again > today : Date.parse(last.created_at) > Date.now() - (p.quiet_days ?? 14) * DAY))) { skipped++; continue; }
          askQuestion(kit, { entity: kit.entityOf(p.entity), area: a.area, kind: "agent", title: p.title, body: p.body, dedupe: p.dedupe,
            options: (p.options || []).map((o) => ({ label: o.label, hint: { do: o.do, task: o.task, later: o.later, close_dated: o.close_dated } })) });
          proposed++; continue;
        }
        const out = act(kit, { area: a.area, ...p });
        if (!out) skipped++; else if (out.status === "auto") done++; else proposed++;
      }
    } catch (e) { error = String(e.message || e).slice(0, 500); }
    sql.run("INSERT INTO agent_runs (agent, at, proposed, done, skipped, error) VALUES (?,?,?,?,?,?)", a.id, nowIso(), proposed, done, skipped, error);
    report.push({ agent: a.id, proposed, done, skipped, error });
  }
  return report;
}

// ---------- the inbox: drop any document, the AI reads it and files it ----------
AI.intake = { area: "core",
  build(kit, job) {
    const types = Object.entries(INTAKE).map(([id, t]) => `- ${id}: ${t.label}. ${t.hint || ""}`).join("\n");
    const nullable = (t) => ({ anyOf: [{ type: "object", properties: t.fields, required: Object.keys(t.fields), additionalProperties: false }, { type: "null" }] });
    return {
      system: `You read business documents for a company-services firm in the UAE (Shortlist) and its trade-introduction desk (Africa Trade Connect) and turn each one into data.\n` +
        `Decide what the document is, then fill in the matching block under "data" and set every other block to null. Copy values exactly as printed; never invent one. ` +
        `Use null for anything not visible. Dates are YYYY-MM-DD. Amounts are plain numbers without currency signs. If nothing fits, use "other".\n\nDocument types:\n${types}\n- other: anything else.`,
      content: [...job.blobs.map((b) => ({ blob: b })), { type: "text", text: `Today is ${kit.today}. ${job.input.note ? `Note from the person who sent it: ${String(job.input.note).slice(0, 1000)}` : "No note was given."}` }],
      schema: { type: "object", additionalProperties: false, required: ["doc_type", "confidence", "title", "summary", "entity", "data"],
        properties: { doc_type: { type: "string", enum: [...Object.keys(INTAKE), "other"] }, confidence: { type: "number", description: "0 to 1: how sure you are of the type and the values" },
          title: { type: "string", description: "A short file name a person would recognise, e.g. 'Trade licence - Acme FZ-LLC - exp 2027-03-01'" }, summary: { type: "string", description: "One or two plain sentences on what this is" },
          entity: { type: "string", enum: ["shortlist", "atc", "unknown"] },
          data: { type: "object", additionalProperties: false, required: Object.keys(INTAKE), properties: Object.fromEntries(Object.entries(INTAKE).map(([id, t]) => [id, nullable(t)])) } } },
    };
  },
  apply(kit, job, out) {
    const file = kit.sql.all("SELECT * FROM files WHERE id = ?", job.ref_id)[0];
    if (!file) return { skipped: "the file was removed" };
    return fileDocument(kit, file, out, job.input.entity_fixed);
  },
};
/** Files one read document: out = { doc_type, confidence, title, summary, entity, data: { [doc_type]: fields } }. Used by the inbox reader and the chat. */
export function fileDocument(kit, file, out, entityFixed, hint) {
  const type = INTAKE[out.doc_type], fields = type && out.data?.[out.doc_type];
  const entity = entityFixed ? file.entity : ENTITIES.includes(out.entity) ? out.entity : file.entity;
  const set = { name: String(out.title || file.name).slice(0, 200), kind: out.doc_type, summary: String(out.summary || "").slice(0, 1000), data: JSON.stringify(fields || {}), area: type?.area || "core" };
  let filed = null, status = "needs-review", note = null;
  if (type && fields) {
    try { filed = kit.atomic(() => type.apply(kit, { file: { ...file, ...set, entity }, fields, entity, confidence: out.confidence, summary: out.summary, hint })) || {}; status = filed.review ? "needs-review" : "filed"; }
    catch (e) { if (!(e instanceof HttpError)) throw e; note = `Could not be filed automatically: ${e.message}`; }
  } else note = "The AI could not tell what this is. Open it and file it by hand.";
  kit.sql.run("UPDATE files SET name = ?, kind = ?, summary = ?, data = ?, area = ?, entity = ?, status = ?, notes = COALESCE(?, notes), ref_type = COALESCE(?, ref_type), ref_id = COALESCE(?, ref_id), expires = COALESCE(?, expires), updated_at = ? WHERE id = ?",
    set.name, set.kind, set.summary, set.data, set.area, entity, status, note, filed?.ref_type ?? null, filed?.ref_id ?? null, filed?.expires ?? null, nowIso(), file.id);
  kit.log("file", "files", file.id, entity, { status: file.status }, { status, kind: set.kind, name: set.name, filed: filed?.summary || null }, set.area);
  let question = null;
  if (filed?.question?.options?.length) question = askQuestion(kit, { entity, area: set.area, kind: "intake", title: filed.question.title, body: filed.summary,
    options: [...filed.question.options, { label: "Leave it, I will do it by hand", hint: { skip: true } }], payload: { file_id: file.id, doc_type: out.doc_type }, ref_type: "file", ref_id: file.id, dedupe: `intake:${file.id}` });
  return { doc_type: out.doc_type, confidence: out.confidence, status, summary: filed?.summary || note, links: filed?.links || [], question };
}


// ---------- questions for people: when the Desk is unsure, it asks, and the answer finishes the job ----------
/** q = { entity, area, kind, title, body, options: [{ label, hint }], payload, ref_type, ref_id, dedupe }. An open question with the same dedupe is replaced. */
export function askQuestion(kit, q) {
  const t = nowIso();
  if (q.dedupe) kit.sql.run("UPDATE questions SET status = 'replaced', updated_at = ? WHERE dedupe = ? AND status = 'open'", t, q.dedupe);
  kit.sql.run("INSERT INTO questions (entity, area, kind, title, body, options, payload, ref_type, ref_id, dedupe, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)", q.entity, q.area || "core", q.kind,
    String(q.title).slice(0, 300), q.body ? String(q.body).slice(0, 2000) : null, JSON.stringify(q.options.slice(0, 12).map((o) => ({ label: String(o.label).slice(0, 200), hint: o.hint ?? null }))),
    JSON.stringify(q.payload || {}), q.ref_type || null, q.ref_id ?? null, q.dedupe || null, t, t);
  const id = kit.sql.all("SELECT last_insert_rowid() AS id")[0].id;
  kit.log("ask", "questions", id, q.entity, null, { title: q.title }, q.area || "core");
  return id;
}
const shapeQuestion = (q) => q && { ...q, options: parse(q.options, []).map((o, i) => ({ i, label: o.label })), payload: parse(q.payload, {}), answer: parse(q.answer), result: parse(q.result) };
/** What answering a question of each kind does. Modules add kinds through `questions: { kind: (kit, q, hint) => ({ summary, links }) }`. */
const ANSWER = {
  agent(kit, q, hint) { // what an agent's question offered: do a step, add a task, or ask again later
    const out = [];
    if (hint?.do) {
      const ex = EXEC[hint.do.kind] || fail(400, "That step is not available any more"), payload = { ...(hint.do.payload || {}) };
      kit.need(areaOfKind(hint.do.kind, payload));
      const result = runProposal(kit, { entity: q.entity, kind: hint.do.kind, title: hint.do.title, body: hint.do.body }, payload), t = nowIso();
      kit.sql.run("INSERT INTO proposals (entity, kind, title, payload, area, status, proposed_by, decided_by, decided_at, decision_note, result, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)",
        q.entity, hint.do.kind, String(hint.do.title || ex.label).slice(0, 300), JSON.stringify(payload), areaOfKind(hint.do.kind, payload), "executed", kit.user.id, kit.user.id, t, `Answer to: ${q.title}`.slice(0, 500), JSON.stringify(result), t, t);
      out.push(`Done: ${hint.do.title || ex.label}.`);
    }
    if (hint?.task) { const task = createRecord(kit, "tasks", { ...hint.task, entity: q.entity }); out.push(`Task added: ${task.title}.`); }
    if (hint?.close_dated) kit.sql.run("UPDATE dated_items SET status = 'closed', updated_at = ? WHERE id = ? AND entity = ?", nowIso(), +hint.close_dated, q.entity);
    if (hint?.later) { const when = addDays(dubaiDate(), +hint.later || 7); kit.sql.run("UPDATE questions SET ask_again = ? WHERE id = ?", when, q.id); out.push(`The Desk asks again on ${when}.`); }
    return { summary: out.join(" ") || "Noted." };
  },
  intake(kit, q, hint) { // re-run the document's filing with the chosen person, client or invoice
    const p = parse(q.payload, {}), file = kit.sql.all("SELECT * FROM files WHERE id = ?", +p.file_id)[0] || fail(404, "The document is no longer stored");
    if (hint?.skip) { kit.sql.run("UPDATE files SET notes = 'Left to be filed by hand.', updated_at = ? WHERE id = ?", nowIso(), file.id); return { summary: "Left for you to file by hand." }; }
    const out = { doc_type: p.doc_type, confidence: 1, title: file.name, summary: file.summary, entity: file.entity, data: { [p.doc_type]: parse(file.data, {}) } };
    const r = fileDocument(kit, file, out, true, hint);
    return { summary: r.summary, links: r.links, next: r.question };
  },
};

// ---------- Ask the Desk: attached files and the work done from the chat ----------
// The assistant acts for a signed-in person. Before anything runs, the person's own fences are checked (entity, area, role);
// the step is then filed by the Desk AI through act(), so the owners' automation rules decide what runs at once and what waits.
// Every change the chat makes is kept as a step (a range of history lines) that the person can undo in one tap.
const aiKitFor = (sql, opts) => makeKit(sql, houseUser(sql, "ai", "Desk AI"), { ...opts, system: true, chat: true });
const REF_TYPE = { clients: "client", "client-people": "client_person", expenses: "expense", invoices: "invoice", quotes: "quote", payments: "payment", contacts: "contact",
  companies: "company", deals: "deal", employees: "employee", tasks: "task" };
const GO = { invoices: (r) => `#/accounts/Invoices?id=${r.id}`, quotes: (r) => `#/accounts/Quotes?id=${r.id}`, expenses: () => "#/accounts/Expenses", payments: (r) => `#/accounts/Invoices?id=${r.invoice_id}`,
  clients: (r) => `#/clients/Clients?id=${r.id}`, "client-people": (r) => `#/clients/Clients?id=${r.client_id}`, contacts: () => "#/sales/Contacts", companies: () => "#/sales/Contacts",
  tasks: () => "#/home/Tasks", employees: (r) => `#/hr/People?id=${r.id}`, "recurring-invoices": () => "#/accounts/Recurring" };
const recName = (name, r) => String(r.number || r.name || r.title || r.vendor || `${label(name)} ${r.id}`).slice(0, 80);

/** What the chat may do for this person: the steps (with how each would run now) and the document types it can file. */
export function chatCatalogue(sql, user, opts = {}) {
  const pk = makeKit(sql, user, opts), ak = aiKitFor(sql, opts);
  const actions = Object.entries(EXEC).filter(([k, e]) => k === "record.create" || pk.has(e.area)).map(([k, e]) => ({ kind: k, label: e.label || k, area: e.area, payload: e.payload, outward: isOutward(k), mode: modeFor(ak, k) }));
  const docs = Object.entries(INTAKE).filter(([, t]) => pk.has(t.area)).map(([k, t]) => ({ id: k, label: t.label, hint: t.hint, area: t.area, fields: Object.keys(t.fields) }));
  const registers = Object.entries(RESOURCES).filter(([n, d]) => pk.has(d.area) && d.area !== "vault" && !["files", "playbooks", "templates"].includes(n)).map(([n]) => n);
  return { actions, docs, registers };
}

/** The person attached files: check they uploaded them, and keep each as a document (Inbox > Documents). Returns [{ n, file_id, blob_id, name, mime }]. */
export function chatAttach(sql, user, blobIds, { entity, note } = {}, opts = {}) {
  const kit = makeKit(sql, user, opts), ids = [...new Set((Array.isArray(blobIds) ? blobIds : []).map(Number).filter(Boolean))];
  if (!ids.length) return [];
  if (ids.length > 10) fail(400, "Attach up to 10 files at a time");
  kit.canWrite();
  const ent = kit.entityOf(entity && kit.mine.includes(entity) ? entity : undefined);
  return ids.map((id, i) => {
    const meta = kit.blob.meta(id);
    if (!meta || meta.created_by !== user.id) fail(403, "One of the attached files was not uploaded by you");
    const have = sql.all("SELECT * FROM files WHERE blob_id = ? AND source = 'chat' ORDER BY id LIMIT 1", meta.id)[0];
    const file = have && kit.mine.includes(have.entity) ? have : createRecord(kit, "files", { entity: ent, name: meta.name || `Attachment ${i + 1}`, blob_id: meta.id, source: "chat", status: "filed",
      notes: note ? `Attached in Ask the Desk: ${String(note).slice(0, 300)}` : "Attached in Ask the Desk" });
    return { n: i + 1, file_id: file.id, blob_id: meta.id, name: file.name, mime: meta.mime };
  });
}

/** Runs fn() and keeps the history lines it wrote as one step the person can undo. Returns { out, step } (step = null when nothing changed). */
export function chatStep(sql, user, { title, entity, via }, fn) {
  const top = () => sql.all("SELECT COALESCE(MAX(id), 0) AS n FROM events")[0].n, from = top();
  const out = fn(), to = top();
  if (to === from) return { out, step: null };
  if (typeof title === "function") title = title(out) || "Change";
  const extra = out && typeof out === "object" ? { review: !!out.review, summary: out.summary || null } : {};
  sql.run("INSERT INTO chat_steps (user_id, entity, title, summary, first_event, last_event, result, created_at, via) VALUES (?,?,?,?,?,?,?,?,?)", user.id, entity || null,
    String(title).slice(0, 200), extra.summary ? String(extra.summary).slice(0, 1000) : null, from + 1, to, JSON.stringify(extra), nowIso(), via || "chat");
  return { out, step: stepView(sql, sql.all("SELECT * FROM chat_steps WHERE id = last_insert_rowid()")[0]) };
}

/** What a step did, for the chat: links to the records it made and whether anything waits for a decision. */
export function stepView(sql, s) {
  const evs = sql.all("SELECT * FROM events WHERE id BETWEEN ? AND ? ORDER BY id", s.first_event, s.last_event), links = [], waiting = [], seen = new Set();
  for (const e of evs) {
    if (e.resource === "proposals" && e.action === "propose") { const p = sql.all("SELECT id, title, status FROM proposals WHERE id = ?", e.record_id)[0]; if (p?.status === "pending") waiting.push(p.title); continue; }
    if (!["create", "update", "step-add", "step-change"].includes(e.action)) continue;
    const def = RESOURCES[e.resource] || LINKS[e.resource]; if (!def || (e.action !== "create" && !LINKS[e.resource])) continue;
    const r = sql.all(`SELECT * FROM ${def.table || e.resource} WHERE id = ?`, e.record_id)[0], go = r && (def.go || GO[e.resource])?.(r);
    if (go && !seen.has(go)) { seen.add(go); links.push({ label: def.name?.(r) || recName(e.resource, r), go }); }
  }
  for (const l of parse(s.result, {})?.links || []) if (!seen.has(l.go)) { seen.add(l.go); links.push(l); }
  if (waiting.length) links.push({ label: "Approvals", go: "#/automation/Approvals" });
  const review = parse(s.result, {})?.review;
  return { id: s.id, title: s.title, summary: s.summary, via: s.via || "chat", at: s.created_at, user_id: s.user_id, status: s.status === "undone" ? "undone" : waiting.length ? "waiting" : review ? "check" : "done", waiting, links, undo: s.status !== "undone" };
}

/** A step: a proposal filed by the Desk AI for the person (kind, payload as in EXEC). Returns the proposal. */
export function chatAct(sql, user, input, attachments = [], opts = {}) {
  const pk = makeKit(sql, user, opts); pk.canWrite();
  const kind = String(input.kind || ""), ex = EXEC[kind] || fail(400, `Unknown step "${kind}"`);
  let payload = typeof input.payload === "string" ? (input.payload.trim() ? parse(input.payload, null) : {}) : input.payload || {};
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) fail(400, "The payload must be a JSON object");
  const entity = pk.entityOf(input.entity);
  pk.need(areaOfKind(kind, payload));
  if (kind === "record.create") { const def = chatResource(payload.resource); pk.need(def.area); pk.canWrite(def.write); }
  const att = input.attachment ? attachments.find((a) => a.n === +input.attachment) || fail(400, "There is no attachment with that number") : null;
  if (att && payload.file_id == null) payload = { ...payload, file_id: att.file_id };
  payload = { ...payload, _asked_by: user.id }; // who asked in the chat (the step itself runs as the Desk AI); modules may use it, e.g. reminders belong to that person
  const outward = isOutward(kind), title = String(input.title || ex.label || kind).slice(0, 300);
  const body = [`Asked by ${user.name} in Ask the Desk.`, input.body].filter(Boolean).join("\n\n");
  const ak = aiKitFor(sql, opts);
  // Try the step first and throw the trial away: a step that cannot work (a wrong value, a missing record) goes back to the AI to fix,
  // instead of being filed or left in Approvals where it would fail again.
  const TRIAL = new Error("trial");
  try { ak.atomic(() => { runProposal(makeKit(sql, ak.user, { ...opts, system: true }), { entity, kind, title, body }, payload); throw TRIAL; }); }
  catch (e) { if (e !== TRIAL) { if (e instanceof HttpError) fail(400, `Nothing was filed: ${e.message}. Correct the payload and try again.`); throw e; } }
  const p = act(ak, { entity, kind, title, body, payload, confidence: input.confidence,
    text: outward ? [input.body, payload.message, payload.text, payload.body].filter(Boolean).join(" ") : undefined });
  if (att && p.status === "auto" && p.result?.resource && RESOURCES[p.result.resource]) linkAttachment(sql, ak, att, entity, p.result.resource, p.result.id);
  return p;
}

/** Files an attachment on the record a step made or changed. A role on a company points at its person, so ID papers land on the person. */
function linkAttachment(sql, kit, att, entity, res, id) {
  let type = REF_TYPE[res] || res, ref = id;
  if (res === "client-people") { const ind = sql.all("SELECT individual_id FROM client_people WHERE id = ?", +id)[0]?.individual_id; if (ind) { type = "individual"; ref = ind; } }
  if (res === "individuals") type = "individual";
  const area = RESOURCES[res].area;
  sql.run("UPDATE files SET entity = ?, area = ?, ref_type = ?, ref_id = ?, updated_at = ? WHERE id = ? AND (ref_type IS NULL OR ref_type <> 'individual')", entity, area, type, ref, nowIso(), att.file_id);
  kit.log("file", "files", att.file_id, entity, null, { ref_type: type, ref_id: ref }, area);
}
/** desk_api changes made with an attachment open: the attachment is filed on the record that was changed. */
export function chatLinkAfterApi(sql, user, att, path, data, opts = {}) {
  const [, , name, id] = path.split("/"), rec = data?.record || data?.item;
  if (!att || !RESOURCES[name] || !(rec?.id || id)) return;
  linkAttachment(sql, makeKit(sql, houseUser(sql, "ai", "Desk AI"), { ...opts, system: true }), att, rec?.entity || makeKit(sql, user, opts).mine[0], name, rec?.id || +id);
}

/** A step: file an attached document the model has read, through the same filing as the inbox (e.g. a receipt, a trade licence). */
export function chatFile(sql, user, input, attachments = [], opts = {}) {
  const pk = makeKit(sql, user, opts); pk.canWrite();
  const type = INTAKE[input.doc_type] || fail(400, `Unknown document type "${input.doc_type}"`); pk.need(type.area);
  const att = attachments.find((a) => a.n === +input.attachment) || fail(400, "There is no attachment with that number");
  const file = sql.all("SELECT * FROM files WHERE id = ?", att.file_id)[0] || fail(404, "The attached file is no longer stored");
  const got = typeof input.fields === "string" ? parse(input.fields, null) : input.fields;
  if (!got || typeof got !== "object" || Array.isArray(got)) fail(400, "fields must be a JSON object");
  const fields = Object.fromEntries(Object.keys(type.fields).map((k) => [k, got[k] === undefined || got[k] === "" ? null : got[k]]));
  const entity = pk.entityOf(ENTITIES.includes(input.entity) ? input.entity : file.entity);
  return fileDocument(aiKitFor(sql, opts), file, { doc_type: input.doc_type, confidence: input.confidence, title: input.title, summary: input.summary, entity, data: { [input.doc_type]: fields } }, true);
}

/** Take back one chat step: records it created are removed, fields it changed are put back, its proposals are withdrawn.
 *  Anything changed by someone since is left alone and listed. */
export function undoStep(kit, id) {
  const sql = kit.sql, s = sql.all("SELECT * FROM chat_steps WHERE id = ?", +id)[0];
  if (!s || (s.user_id !== kit.user.id && !kit.can("owner", "manager"))) fail(404, "No such step");
  if (s.status === "undone") fail(409, "This was already undone");
  const evs = sql.all("SELECT * FROM events WHERE id BETWEEN ? AND ? ORDER BY id DESC", s.first_event, s.last_event), lastAt = evs[0]?.at || s.created_at;
  const sys = makeKit(sql, kit.user, { system: true }), kept = [], touched = new Set();
  kit.atomic(() => {
    for (const e of evs) {
      if (e.resource === "proposals" && e.action === "propose") {
        const p = sql.all("SELECT * FROM proposals WHERE id = ?", e.record_id)[0];
        if (p && ["pending", "auto"].includes(p.status)) {
          const status = p.status === "auto" ? "undone" : "rejected";
          sql.run("UPDATE proposals SET status = ?, decided_by = ?, decided_at = COALESCE(decided_at, ?), decision_note = ?, updated_at = ? WHERE id = ?", status, kit.user.id, nowIso(), "Taken back in Ask the Desk", nowIso(), p.id);
          kit.log(status === "undone" ? "undo" : "reject", "proposals", p.id, p.entity, { status: p.status }, { status }, p.area);
        }
        continue;
      }
      if (e.resource === "files" && e.action === "file") { sql.run("UPDATE files SET ref_type = NULL, ref_id = NULL, status = 'needs-review', notes = 'What Ask the Desk filed from this was undone.', updated_at = ? WHERE id = ?", nowIso(), e.record_id); continue; }
      const def = RESOURCES[e.resource]; if (!def || !["create", "update"].includes(e.action)) continue;
      const table = def.table || e.resource, rec = sql.all(`SELECT * FROM ${table} WHERE id = ?`, e.record_id)[0];
      if (!rec) continue;
      if (!touched.has(`${table}:${rec.id}`) && rec.updated_at > lastAt) { kept.push(`${recName(e.resource, rec)} was changed since, so it was left as it is`); continue; }
      if (e.action === "create") {
        try { def.beforeDelete?.(sys, rec); } catch (err) { if (!(err instanceof HttpError)) throw err; kept.push(`${recName(e.resource, rec)}: ${err.message}`); continue; }
        sql.run(`DELETE FROM ${table} WHERE id = ?`, rec.id); kit.log("delete", e.resource, rec.id, rec.entity, rec, null, def.area);
      } else {
        const before = parse(e.before, {}) || {}, after = parse(e.after, {}) || {};
        const hidden = new Set(def.redact || []), changed = Object.keys(before).filter((k) => !["id", "created_at", "updated_at", "entity"].includes(k) && k in rec && JSON.stringify(before[k]) !== JSON.stringify(after[k]));
        const back = changed.filter((k) => !(hidden.has(k) && before[k] === "[hidden]")); // the old value of a redacted column was never written down
        if (back.length < changed.length) kept.push(`${recName(e.resource, rec)}: ${changed.filter((k) => !back.includes(k)).map(label).join(", ")} could not be put back (kept out of the history). Check it by hand.`);
        if (!back.length) continue;
        sql.run(`UPDATE ${table} SET ${back.map((k) => `${k} = ?`).join(", ")}, updated_at = ? WHERE id = ?`, ...back.map((k) => before[k] ?? null), nowIso(), rec.id); touched.add(`${table}:${rec.id}`);
        const now = sql.all(`SELECT * FROM ${table} WHERE id = ?`, rec.id)[0];
        kit.log("update", e.resource, rec.id, rec.entity, rec, now, def.area);
        try { def.after?.(sys, now, rec); } catch (err) { if (!(err instanceof HttpError)) throw err; kept.push(`${recName(e.resource, rec)}: ${err.message}`); } // its own follow-up (e.g. an invoice's paid and balance)
      }
    }
    sql.run("UPDATE chat_steps SET status = 'undone', undone_at = ?, undone_by = ? WHERE id = ?", nowIso(), kit.user.id, s.id);
  });
  return { step: stepView(sql, sql.all("SELECT * FROM chat_steps WHERE id = ?", s.id)[0]), kept };
}

INTAKE.business_card ??= { area: "core", label: "Business card or contact details", hint: "A card, email signature or screenshot with someone's contact details.",
  fields: { name: { type: ["string", "null"] }, company: { type: ["string", "null"] }, role: { type: ["string", "null"] }, email: { type: ["string", "null"] }, phone: { type: ["string", "null"] }, country: { type: ["string", "null"] } },
  apply(kit, { fields, entity, file }) {
    if (!fields.name) fail(400, "No name could be read");
    let company = fields.company && kit.sql.all("SELECT * FROM companies WHERE entity = ? AND lower(name) = lower(?)", entity, fields.company)[0];
    if (fields.company && !company) company = createRecord(kit, "companies", { entity, name: fields.company, country: fields.country });
    const person = (fields.email && kit.sql.all("SELECT * FROM contacts WHERE entity = ? AND lower(email) = lower(?)", entity, fields.email)[0]) ||
      createRecord(kit, "contacts", { entity, name: fields.name, company_id: company?.id, role: fields.role, email: fields.email, phone: fields.phone, country: fields.country, source: "Inbox", notes: `From ${file.name}` });
    return { summary: `Saved ${person.name}${company ? ` at ${company.name}` : ""} as a contact.`, ref_type: "contact", ref_id: person.id, links: [{ label: person.name, go: "#/sales/Contacts" }] };
  } };

// ---------- one API call ----------
/** `req` = { method, path: "/api/...", query: {}, body: {}, bytes?, mime?, filename? }. Returns { status, data, binary?, wake? }. */
export function handle(sql, user, req, opts = {}) {
  const [, , name, id, sub] = req.path.split("/"), m = req.method, body = req.body || {}, q = req.query || {};
  const kit = makeKit(sql, user, opts); kit._vaultKey = opts.vaultKey; kit._vaultKeyOld = opts.vaultKeyOld;
  const { mine, marks } = kit, canWrite = kit.canWrite;
  if (q.entity && mine.includes(q.entity)) kit.scope = [q.entity];
  const out = route();
  if (kit.wake) out.wake = true;
  return out;

  function route() {
    if (name === "me") return ok({ user: publicUser(user), entities: mine, roles: ROLES, areas: kit.areas, all_areas: AREAS, ai: kit.ai.on, test: kit.test || undefined,
      intake: Object.entries(INTAKE).map(([k, t]) => ({ id: k, label: t.label })), actions: Object.entries(EXEC).map(([k, e]) => ({ kind: k, label: e.label || k, area: e.area, auto: modeFor(kit, k), chat: modeFor(aiKitFor(sql, opts), k), outward: isOutward(k) })),
      chat_mode: kit.setting("*", "auto.chat", "internal"), ai_model: kit.setting("*", "ai.model", null), ai_effort: kit.setting("*", "ai.effort", "low"), email_mode: kit.setting("*", "auto.email", "internal"), whatsapp_mode: kit.setting("*", "auto.whatsapp", "internal"), whatsapp_confirm: kit.setting("*", "whatsapp.confirm", "on") });

    if (name === "users") {
      if (m === "GET") return ok({ users: sql.all("SELECT * FROM users ORDER BY agent_key IS NOT NULL, name").map(publicUser) });
      canWrite(["owner"]);
      const cleanAreas = (v) => (Array.isArray(v) ? v : String(v || "").split(",")).filter((a) => AREAS.includes(a)).join(",");
      if (m === "POST" && !id) {
        const role = body.role || "staff";
        if (!ROLES.includes(role)) fail(400, "Unknown role");
        if (!String(body.name || "").trim()) fail(400, "name is needed");
        const email = role === "agent" ? null : String(body.email || "").trim().toLowerCase();
        if (role !== "agent" && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) fail(400, "A valid email is needed");
        const ents = (body.entities || ENTITIES).filter((e) => ENTITIES.includes(e));
        if (!ents.length) fail(400, "At least one entity is needed");
        if (email && sql.all("SELECT 1 FROM users WHERE email = ?", email).length) fail(409, "That email already has a login");
        const phone = role === "agent" ? null : normPhone(body.phone);
        if (phone && sql.all("SELECT 1 FROM users WHERE phone = ?", phone).length) fail(409, "That WhatsApp number is already on another person");
        const t = nowIso();
        sql.run("INSERT INTO users (email, name, role, department, entities, areas, token_hash, phone, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)",
          email, body.name.trim(), role, body.department || null, ents.join(","), body.areas !== undefined ? cleanAreas(body.areas) : null, role === "agent" ? body.token_hash || null : null, phone, t, t);
        const u = sql.all("SELECT * FROM users WHERE id = last_insert_rowid()")[0];
        kit.log("create", "users", u.id, null, null, publicUser(u));
        return ok({ user: publicUser(u) }, 201);
      }
      if (m === "PATCH" && id) {
        const before = sql.all("SELECT * FROM users WHERE id = ?", +id)[0] || fail(404, "No such person");
        const set = {};
        if (body.name !== undefined) set.name = String(body.name).trim() || fail(400, "name is needed");
        if (body.department !== undefined) set.department = body.department;
        if (body.role !== undefined) { if (!ROLES.includes(body.role) || (before.role === "agent") !== (body.role === "agent")) fail(400, "That role change is not allowed"); set.role = body.role; }
        if (body.entities !== undefined) { const e = body.entities.filter((x) => ENTITIES.includes(x)); if (!e.length) fail(400, "At least one entity is needed"); set.entities = e.join(","); }
        if (body.areas !== undefined) set.areas = cleanAreas(body.areas);
        if (body.active !== undefined) set.active = body.active ? 1 : 0;
        if (body.phone !== undefined && before.role !== "agent") { // the person's WhatsApp number: messages from it act as them (WhatsApp to the Desk)
          set.phone = normPhone(body.phone);
          if (set.phone && sql.all("SELECT 1 FROM users WHERE phone = ? AND id <> ?", set.phone, +id).length) fail(409, "That WhatsApp number is already on another person");
        }
        if (body.token_hash !== undefined && before.role === "agent" && !before.agent_key) set.token_hash = body.token_hash;
        const after = { ...before, ...set };
        if (before.role === "owner" && (after.role !== "owner" || !after.active) &&
            sql.all("SELECT COUNT(*) AS n FROM users WHERE role = 'owner' AND active = 1")[0].n <= 1) fail(400, "There must always be one active owner");
        if (Object.keys(set).length) sql.run(`UPDATE users SET ${Object.keys(set).map((k) => `${k} = ?`).join(", ")}, updated_at = ? WHERE id = ?`, ...Object.values(set), nowIso(), +id);
        const u = sql.all("SELECT * FROM users WHERE id = ?", +id)[0];
        kit.log("update", "users", u.id, null, publicUser(before), publicUser(u));
        return ok({ user: publicUser(u) });
      }
      fail(405, "Not supported");
    }

    if (name === "events" && m === "GET") {
      const where = [`(entity IS NULL OR entity IN (${marks}))`, `(area IS NULL OR area IN (${kit.areas.map(() => "?").join(",")}))`], args = [...mine, ...kit.areas];
      if (q.resource) { where.push("resource = ?"); args.push(q.resource); }
      if (q.record_id) { where.push("record_id = ?"); args.push(+q.record_id); }
      if (q.action) { where.push("action = ?"); args.push(q.action); }
      const rows = sql.all(`SELECT * FROM events WHERE ${where.join(" AND ")} ORDER BY id DESC LIMIT ?`, ...args, Math.min(+q.limit || 100, 500));
      return ok({ events: rows.map((e) => ({ ...e, before: parse(e.before), after: parse(e.after) })) });
    }

    if (name === "export" && m === "GET") {
      if (user.role !== "owner") fail(403, "Only an owner can export");
      const data = { exported_at: nowIso() };
      for (const t of new Set(EXPORT_TABLES)) data[t] = sql.all(`SELECT * FROM ${t}`);
      data.users = data.users.map(({ token_hash, ...u }) => u);
      kit.log("export", "all", null, null, null, null);
      return ok(data);
    }

    if (name === "due" && m === "GET") { // tasks overdue or due soon, and items expiring within `days`
      const days = Math.min(+q.days || 90, 366), today = kit.today, until = addDays(today, days), sc = kit.scope, sm = sc.map(() => "?").join(",");
      const pipes = Object.entries(PIPELINES).filter(([, p]) => kit.has(p.area)).map(([k]) => k), pm = pipes.map(() => "?").join(",") || "''";
      return ok({ today,
        tasks: sql.all(`SELECT * FROM tasks WHERE status = 'open' AND due IS NOT NULL AND due <= ? AND entity IN (${sm}) ORDER BY due`, until, ...sc),
        dated_items: sql.all(`SELECT * FROM dated_items WHERE status = 'active' AND expires <= ? AND entity IN (${sm}) ORDER BY expires`, until, ...sc),
        deals: sql.all(`SELECT * FROM deals WHERE closed_at IS NULL AND next_date IS NOT NULL AND next_date <= ? AND entity IN (${sm}) AND pipeline IN (${pm}) ORDER BY next_date`, until, ...sc, ...pipes).map(shapeDeal),
        no_next_step: sql.all(`SELECT COUNT(*) AS n FROM deals WHERE closed_at IS NULL AND next_date IS NULL AND entity IN (${sm}) AND pipeline IN (${pm})`, ...sc, ...pipes)[0].n });
    }

    if (name === "dashboard" && m === "GET") {
      const sc = kit.scope, sm = sc.map(() => "?").join(","), am = kit.areas.map(() => "?").join(",");
      const n = (s, ...a) => sql.all(s, ...a)[0].n;
      const tiles = [
        { label: "Waiting for you", value: n(`SELECT COUNT(*) AS n FROM proposals WHERE status = 'pending' AND entity IN (${sm}) AND area IN (${am})`, ...sc, ...kit.areas), hint: "decisions to make", go: "#/automation/Approvals", tone: "gold" },
        { label: "Done by the Desk", value: n(`SELECT COUNT(*) AS n FROM proposals WHERE status = 'auto' AND decided_at >= ? AND entity IN (${sm}) AND area IN (${am})`, addDays(kit.today, -7), ...sc, ...kit.areas), hint: "automatic actions, 7 days", go: "#/automation/Activity" },
        { label: "Overdue tasks", value: n(`SELECT COUNT(*) AS n FROM tasks WHERE status = 'open' AND due < ? AND entity IN (${sm})`, kit.today, ...sc), hint: "past their date", go: "#/home/Tasks", tone: "red" },
        { label: "Expiring in 30 days", value: n(`SELECT COUNT(*) AS n FROM dated_items WHERE status = 'active' AND expires <= ? AND entity IN (${sm})`, addDays(kit.today, 30), ...sc), hint: "licences, visas, filings", go: "#/home/Expiries" },
        { label: "Questions for you", value: n(`SELECT COUNT(*) AS n FROM questions WHERE status = 'open' AND entity IN (${sm}) AND area IN (${am})`, ...sc, ...kit.areas), hint: "the Desk was unsure: one tap to answer", go: "#/home/Questions", tone: "gold" },
        { label: "Inbox to review", value: n(`SELECT COUNT(*) AS n FROM files WHERE status IN ('needs-review','failed') AND entity IN (${sm}) AND area IN (${am})`, ...sc, ...kit.areas), hint: "documents the AI was unsure about", go: "#/inbox/Inbox" },
      ];
      const sections = [];
      for (const mod of MODULES) { if (!mod.tiles || !kit.has(mod.area ?? "core")) continue; try { sections.push({ id: mod.id, label: mod.label, tiles: mod.tiles(kit) || [] }); } catch (e) { if (!(e instanceof HttpError)) throw e; } }
      return ok({ today: kit.today, tiles, sections,
        feed: sql.all(`SELECT p.id, p.title, p.kind, p.entity, p.status, p.decided_at, p.created_at, u.name AS by_name FROM proposals p JOIN users u ON u.id = p.proposed_by
          WHERE p.entity IN (${sm}) AND p.area IN (${am}) ORDER BY p.id DESC LIMIT 12`, ...sc, ...kit.areas) });
    }

    if (name === "search" && m === "GET") {
      const term = String(q.q || "").trim(); if (term.length < 2) return ok({ results: [] });
      const like = `%${term}%`, results = [];
      for (const c of sql.all(`SELECT id, name, email, entity FROM contacts WHERE entity IN (${marks}) AND (name LIKE ? OR email LIKE ? OR phone LIKE ?) LIMIT 8`, ...mine, like, like, like)) results.push({ type: "Person", title: c.name, sub: c.email, entity: c.entity, go: "#/sales/Contacts" });
      for (const c of sql.all(`SELECT id, name, country, entity FROM companies WHERE entity IN (${marks}) AND name LIKE ? LIMIT 8`, ...mine, like)) results.push({ type: "Company", title: c.name, sub: c.country, entity: c.entity, go: "#/sales/Contacts" });
      for (const d of sql.all(`SELECT id, title, ref, stage, pipeline, entity FROM deals WHERE entity IN (${marks}) AND (title LIKE ? OR ref LIKE ?) LIMIT 8`, ...mine, like, like)) { const p = PIPELINES[d.pipeline];
        if (p && kit.has(p.area)) results.push({ type: p.name, title: d.title, sub: `${d.ref} · ${d.stage}`, entity: d.entity, go: `#/${p.area === "clients" ? "clients/Delivery" : p.area === "hr" ? "hr/Hiring" : "sales/Pipeline"}?deal=${d.id}` }); }
      for (const f of sql.all(`SELECT id, name, kind, entity FROM files WHERE entity IN (${marks}) AND area IN (${kit.areas.map(() => "?").join(",")}) AND (name LIKE ? OR summary LIKE ?) LIMIT 8`, ...mine, ...kit.areas, like, like)) results.push({ type: "Document", title: f.name, sub: f.kind, entity: f.entity, go: `#/inbox/Documents?file=${f.id}` });
      for (const mod of MODULES) if (mod.search && kit.has(mod.area ?? "core")) results.push(...(mod.search(kit, term, like) || []));
      return ok({ results: results.slice(0, 40) });
    }

    if (name === "settings") {
      if (m === "GET") { const rows = sql.all("SELECT entity, key, value FROM settings").filter((r) => { const a = r.key.split(".")[0]; return user.role === "owner" || !AREAS.includes(a) || kit.has(a); });
        return ok({ settings: rows.map((r) => ({ ...r, value: parse(r.value) })) }); }
      if (m === "PUT" || m === "POST" || m === "PATCH") {
        canWrite(["owner"]);
        const entity = body.entity === "*" ? "*" : kit.entityOf(body.entity), key = String(body.key || "").trim();
        if (!/^[a-z][a-z0-9_.-]{1,80}$/i.test(key)) fail(400, "That setting name is not valid");
        const before = kit.setting(entity, key);
        kit.setSetting(entity, key, body.value ?? null);
        kit.log("setting", "settings", null, entity === "*" ? null : entity, { key, value: before }, { key, value: body.value ?? null });
        return ok({ entity, key, value: body.value ?? null });
      }
      fail(405, "Not supported");
    }

    if (name === "upload" && m === "POST") { // one file; the worker passes the raw bytes
      canWrite();
      const b = kit.blob.put(req.bytes, { mime: req.mime, name: req.filename });
      return ok({ blob: { id: b.id, size: b.size, mime: b.mime, name: b.name } }, 201);
    }
    if (name === "blobs" && m === "GET" && id) {
      const meta = kit.blob.meta(id) || fail(404, "Not found");
      const file = sql.all("SELECT * FROM files WHERE blob_id = ? ORDER BY id LIMIT 1", meta.id)[0];
      if (file ? !(mine.includes(file.entity) && kit.has(file.area)) : meta.created_by !== user.id && user.role !== "owner") fail(404, "Not found");
      kit.log("open", "files", file?.id ?? null, file?.entity ?? null, null, { blob: meta.id, name: meta.name }, file?.area);
      const got = getBlob(sql, meta.id);
      return { status: 200, data: null, binary: { bytes: got.bytes, mime: got.mime, name: got.name } };
    }

    if (name === "inbox") { // drop a document; the AI reads it and files it
      if (m === "GET") { const am = kit.areas.map(() => "?").join(",");
        return ok({ ai: kit.ai.on, files: sql.all(`SELECT * FROM files WHERE source IN ('inbox','upload-link') AND entity IN (${marks}) AND area IN (${am}) ORDER BY id DESC LIMIT ?`, ...mine, ...kit.areas, Math.min(+q.limit || 100, 500))
          .map((f) => shapeRec(kit, RESOURCES.files, f)), jobs: sql.all("SELECT id, status, ref_id, error, result, created_at, done_at FROM ai_jobs WHERE kind = 'intake' ORDER BY id DESC LIMIT 100").map((j) => ({ ...j, result: parse(j.result) })) }); }
      if (m === "POST" && !id) {
        canWrite();
        const meta = kit.blob.meta(body.blob_id) || fail(400, "Upload the file first");
        const entity = kit.entityOf(body.entity);
        const file = createRecord(kit, "files", { entity, name: meta.name, blob_id: meta.id, source: "inbox", status: "reading", notes: body.note, ref_type: body.ref_type, ref_id: body.ref_id });
        const job = kit.ai.enqueue("intake", { entity, input: { note: body.note, entity_fixed: !!body.entity }, blobs: [meta.id], ref_type: "file", ref_id: file.id });
        return ok({ file, job, ai: kit.ai.on }, 201);
      }
      if (m === "POST" && sub === "retry") {
        canWrite(); const file = rawRecord(kit, "files", id); if (!file.blob_id) fail(400, "This entry has no stored file");
        sql.run("UPDATE files SET status = 'reading', updated_at = ? WHERE id = ?", nowIso(), file.id);
        return ok({ job: kit.ai.enqueue("intake", { entity: file.entity, input: { note: body.note || file.notes, entity_fixed: true }, blobs: [file.blob_id], ref_type: "file", ref_id: file.id }) });
      }
      fail(405, "Not supported");
    }

    if (name === "chat-steps") { // what Ask the Desk did for this person, and taking a step back
      const mineOnly = !kit.can("owner", "manager");
      if (m === "GET" && !id) return ok({ steps: sql.all(`SELECT * FROM chat_steps${mineOnly ? " WHERE user_id = ?" : ""} ORDER BY id DESC LIMIT 50`, ...(mineOnly ? [user.id] : [])).map((s) => stepView(sql, s)) });
      if (m === "POST" && sub === "undo") { canWrite(); return ok(undoStep(kit, id)); }
      fail(405, "Not supported");
    }
    if (name === "questions") { // what the Desk asks people, and their answers
      const am = kit.areas.map(() => "?").join(","), one = () => { const q = sql.all("SELECT * FROM questions WHERE id = ?", +id)[0]; if (!q || !mine.includes(q.entity) || !kit.has(q.area)) fail(404, "No such question"); return q; };
      if (m === "GET" && !id) { const args = [q.status || "open", ...mine, ...kit.areas], where = `status = ? AND entity IN (${marks}) AND area IN (${am})`; // total: how many there are, the list shows the newest 200
        return ok({ questions: sql.all(`SELECT * FROM questions WHERE ${where} ORDER BY id DESC LIMIT 200`, ...args).map(shapeQuestion), total: sql.all(`SELECT COUNT(*) AS n FROM questions WHERE ${where}`, ...args)[0].n }); }
      if (m === "POST" && (sub === "answer" || sub === "dismiss")) {
        canWrite(); const qn = one(); if (qn.status !== "open") fail(409, "This was already answered");
        let result = { summary: "Dismissed." }, answer = null;
        if (sub === "answer") {
          const opt = parse(qn.options, [])[+body.option] || fail(400, "Choose one of the answers");
          answer = { option: +body.option, label: opt.label };
          const handler = ANSWER[qn.kind] || fail(400, "This question cannot be answered here");
          result = kit.atomic(() => handler(kit, qn, opt.hint)) || {};
        }
        const t = nowIso();
        sql.run("UPDATE questions SET status = ?, answer = ?, result = ?, answered_by = ?, answered_at = ?, updated_at = ? WHERE id = ?", sub === "answer" ? "answered" : "dismissed", answer && JSON.stringify(answer),
          JSON.stringify({ summary: result.summary, links: result.links || [] }), user.id, t, t, qn.id);
        kit.log(sub === "answer" ? "answer" : "dismiss", "questions", qn.id, qn.entity, { status: "open" }, { status: sub === "answer" ? "answered" : "dismissed", answer }, qn.area);
        return ok({ question: shapeQuestion(sql.all("SELECT * FROM questions WHERE id = ?", qn.id)[0]), next: result.next ? shapeQuestion(sql.all("SELECT * FROM questions WHERE id = ?", result.next)[0]) : null });
      }
      fail(405, "Not supported");
    }
    if (name === "mail-in" && m === "GET") { // emails sent to the Desk: what came in, from whom, and what happened
      const mineOnly = !kit.can("owner", "manager");
      return ok({ mail: sql.all(`SELECT id, from_addr, subject, user_id, status, note, files, steps, created_at, done_at FROM mail_in${mineOnly ? " WHERE user_id = ?" : ""} ORDER BY id DESC LIMIT 100`, ...(mineOnly ? [user.id] : [])) });
    }

    if (name === "ai-spend" && m === "GET") { // what the AI cost (list prices, US$): today, this month, by where it was used
      // "today" is the Dubai date but costs are stored in UTC: a Dubai day starts at 20:00 UTC the day before (11 Dec fix)
      const start = (d) => `${addDays(d, -1)}T20:00:00.000Z`, monthStart = start(kit.today.slice(0, 8) + "01");
      const since = (d) => sql.all("SELECT COALESCE(SUM(cost), 0) AS c, COUNT(*) AS n FROM ai_usage WHERE at >= ?", d)[0];
      return ok({ today: since(start(kit.today)), month: since(monthStart), model: kit.setting("*", "ai.model", null), effort: kit.setting("*", "ai.effort", "low"),
        by: sql.all("SELECT via, model, COUNT(*) AS n, ROUND(SUM(cost), 4) AS cost FROM ai_usage WHERE at >= ? GROUP BY via, model ORDER BY cost DESC", monthStart) });
    }

    if (name === "jobs" && m === "POST" && id === "release") { // after a restore: owners let held items go (all, or the ids given)
      canWrite(["owner"]);
      const pick = (list) => (Array.isArray(list) ? list.map(Number).filter(Boolean) : null), ob = pick(body.outbox), aj = pick(body.jobs);
      const where = (ids) => (ids ? ` AND id IN (${ids.map(() => "?").join(",") || "0"})` : "");
      sql.run(`UPDATE outbox SET status = 'queued', error = NULL WHERE status = 'held' AND entity IN (${marks})${where(ob)}`, ...mine, ...(ob || []));
      sql.run(`UPDATE ai_jobs SET status = 'queued', error = NULL, attempts = 0 WHERE status = 'held' AND entity IN (${marks})${where(aj)}`, ...mine, ...(aj || []));
      kit.log("release", "jobs", null, null, null, { outbox: ob || "all", jobs: aj || "all" }); kit.wake = true;
      return ok({ released: true });
    }
    if (name === "jobs" && m === "GET") {
      return ok({ ai: kit.ai.on, jobs: sql.all(`SELECT id, kind, entity, status, ref_type, ref_id, error, attempts, tokens_in, tokens_out, created_at, done_at FROM ai_jobs WHERE entity IN (${marks}) ORDER BY id DESC LIMIT 200`, ...mine),
        outbox: sql.all(`SELECT * FROM outbox WHERE entity IN (${marks}) AND area IN (${kit.areas.map(() => "?").join(",")}) ORDER BY id DESC LIMIT 200`, ...mine, ...kit.areas).map((o) => ({ ...o, payload: parse(o.payload), result: parse(o.result) })),
        connections: Object.entries(CONNECTORS).map(([k, c]) => ({ kind: k, label: c.label, about: c.about, needs: c.needs, ready: (c.needs || []).every((v) => (opts.envNames || []).includes(v)) })) });
    }

    if (name === "agents") {
      const list = () => AGENTS.filter((a) => kit.has(a.area)).map((a) => { const s = sql.all("SELECT * FROM agent_settings WHERE agent = ?", a.id)[0] || { enabled: 1, cap: 20 };
        return { id: a.id, name: a.name, about: a.about, area: a.area, enabled: !!s.enabled, cap: s.cap, last: sql.all("SELECT * FROM agent_runs WHERE agent = ? ORDER BY id DESC LIMIT 1", a.id)[0] || null }; });
      if (m === "GET") return ok({ agents: list() });
      canWrite(["owner", "manager"]);
      const a = id && id !== "run" ? AGENTS.find((x) => x.id === id) || fail(404, "No such agent") : null;
      if (m === "PATCH" && a) {
        const cur = sql.all("SELECT * FROM agent_settings WHERE agent = ?", a.id)[0] || { enabled: 1, cap: 20 };
        const en = body.enabled === undefined ? cur.enabled : body.enabled ? 1 : 0, cap = body.cap === undefined ? cur.cap : Math.max(1, Math.min(200, +body.cap || 20));
        sql.run("INSERT INTO agent_settings (agent, enabled, cap) VALUES (?,?,?) ON CONFLICT (agent) DO UPDATE SET enabled = excluded.enabled, cap = excluded.cap", a.id, en, cap);
        kit.log("setting", "agents", null, null, { agent: a.id, ...cur }, { agent: a.id, enabled: en, cap }, a.area);
        return ok({ agents: list() });
      }
      if (m === "POST" && (sub === "run" || id === "run")) { const report = runAgents(sql, { only: a?.id, env: opts.env, test: opts.test }); return ok({ report, agents: list() }); }
      fail(405, "Not supported");
    }

    if (name === "proposals") {
      const get = () => { const p = sql.all("SELECT * FROM proposals WHERE id = ?", +id)[0]; if (!p || !mine.includes(p.entity) || !kit.has(p.area)) fail(404, "No such proposal"); return p; };
      if (m === "GET" && !id) {
        const status = q.status || "pending", am = kit.areas.map(() => "?").join(",");
        return ok({ proposals: sql.all(`SELECT p.*, u.name AS proposed_by_name, u.role AS proposed_by_role FROM proposals p JOIN users u ON u.id = p.proposed_by
          WHERE p.status = ? AND p.entity IN (${marks}) AND p.area IN (${am}) ORDER BY p.id DESC LIMIT 200`, status, ...mine, ...kit.areas).map(shapeProposal),
          total: sql.all(`SELECT COUNT(*) AS n FROM proposals p WHERE p.status = ? AND p.entity IN (${marks}) AND p.area IN (${am})`, status, ...mine, ...kit.areas)[0].n }); // the list shows the newest 200
      }
      if (m === "GET") return ok({ proposal: shapeProposal(get()) });
      if (m === "POST" && !id) { // agents and staff propose; with auto: true the owners' autonomy rules decide whether it runs at once
        if (user.role === "readonly") fail(403, "Your role cannot propose");
        if (!String(body.kind || "").trim() || !String(body.title || "").trim()) fail(400, "kind and title are needed");
        if (body.auto && user.role === "agent") { const done = act(kit, { ...body, area: undefined }); return ok({ proposal: done, skipped: !done || undefined }, 201); }
        const entity = kit.entityOf(body.entity), t = nowIso(), area = areaOfKind(body.kind, body.payload);
        const flags = wordingFlags(entity, body.kind.startsWith("message.") || body.kind.startsWith("post.") ? `${body.title} ${body.body || ""}` : "");
        sql.run("INSERT INTO proposals (entity, kind, title, body, payload, area, flags, proposed_by, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)",
          entity, body.kind, body.title, body.body || null, body.payload ? JSON.stringify(body.payload) : null, area, flags.length ? JSON.stringify(flags) : null, user.id, t, t);
        const p = sql.all("SELECT * FROM proposals WHERE id = last_insert_rowid()")[0];
        kit.log("propose", "proposals", p.id, entity, null, shapeProposal(p), area);
        return ok({ proposal: shapeProposal(p) }, 201);
      }
      if (m === "POST" && (sub === "approve" || sub === "reject")) {
        canWrite(["owner", "manager"]);
        const p = get();
        if (p.status !== "pending") fail(409, "This proposal was already decided");
        if (p.proposed_by === user.id) fail(403, "You cannot decide your own proposal");
        let status = sub === "approve" ? "approved" : "rejected", result = null;
        if (sub === "approve" && EXEC[p.kind]) { // run it as the approver; the proposer stays on record
          result = runProposal(kit, p, body.payload || parse(p.payload) || {}); status = "executed";
        }
        const t = nowIso();
        sql.run("UPDATE proposals SET status = ?, decided_by = ?, decided_at = ?, decision_note = ?, result = ?, updated_at = ? WHERE id = ?",
          status, user.id, t, body.note || null, result && JSON.stringify(result), t, p.id);
        kit.log(sub, "proposals", p.id, p.entity, { status: p.status }, { status, result, note: body.note || null }, p.area);
        return ok({ proposal: shapeProposal(sql.all("SELECT * FROM proposals WHERE id = ?", p.id)[0]) });
      }
      if (m === "POST" && sub === "undo") { // take back something the Desk did by itself: removes the record it created
        canWrite(["owner", "manager"]);
        const p = get(), res = parse(p.result);
        if (p.status !== "auto" || !res?.resource || !RESOURCES[res.resource]) fail(409, "This cannot be undone here");
        const def = RESOURCES[res.resource], rec = sql.all(`SELECT * FROM ${def.table || res.resource} WHERE id = ?`, +res.id)[0];
        kit.atomic(() => { // as the Delete button: the record's own checks and clean-up run first (an undone payment puts its invoice back to unpaid)
          if (rec) { def.beforeDelete?.(makeKit(sql, user, { ...opts, system: true }), rec); sql.run(`DELETE FROM ${def.table || res.resource} WHERE id = ?`, rec.id); kit.log("delete", res.resource, rec.id, rec.entity, rec, null, def.area); }
          sql.run("UPDATE proposals SET status = 'undone', decided_by = ?, decision_note = ?, updated_at = ? WHERE id = ?", user.id, body.note || null, nowIso(), p.id);
          kit.log("undo", "proposals", p.id, p.entity, { status: "auto" }, { status: "undone" }, p.area);
        });
        return ok({ proposal: shapeProposal(sql.all("SELECT * FROM proposals WHERE id = ?", p.id)[0]) });
      }
      fail(405, "Not supported");
    }

    if (name === "pipelines" && m === "GET") {
      return ok({ pipelines: Object.entries(PIPELINES).filter(([, p]) => mine.includes(p.entity) && kit.has(p.area)).map(([pid, p]) => ({ id: pid, ...p, all_stages: allStages(p) })) });
    }

    if (name === "deals") {
      const pipes = Object.entries(PIPELINES).filter(([, p]) => kit.has(p.area)).map(([k]) => k);
      const one = () => { const d = sql.all("SELECT * FROM deals WHERE id = ?", +id)[0]; if (!d || !mine.includes(d.entity) || !pipes.includes(d.pipeline)) fail(404, "Not found"); return d; };
      if (m === "GET" && !id) {
        const where = [`entity IN (${marks})`, `pipeline IN (${pipes.map(() => "?").join(",") || "''"})`], args = [...mine, ...pipes];
        for (const f of ["pipeline", "stage", "owner_id", "client_id", "campaign_id", "contact_id", "company_id", "source", "entity"]) if (q[f] !== undefined && q[f] !== "") { where.push(`${f} = ?`); args.push(q[f]); }
        if (q.open === "1") where.push("closed_at IS NULL");
        if (q.q) { where.push("(title LIKE ? OR ref LIKE ?)"); args.push(`%${q.q}%`, `%${q.q}%`); }
        return ok({ deals: sql.all(`SELECT * FROM deals WHERE ${where.join(" AND ")} ORDER BY closed_at IS NOT NULL, next_date IS NULL, next_date, id DESC LIMIT 1000`, ...args).map(shapeDeal) });
      }
      if (m === "GET") { const d = one(); return ok({ deal: shapeDeal(d), activities: sql.all("SELECT * FROM activities WHERE deal_id = ? ORDER BY id DESC LIMIT 200", d.id),
        tasks: sql.all("SELECT * FROM tasks WHERE ref_type = 'deal' AND ref_id = ? ORDER BY status DESC, due, position", d.id), files: sql.all("SELECT id, name, kind, blob_id, expires, created_at FROM files WHERE ref_type = 'deal' AND ref_id = ? ORDER BY id DESC", d.id) }); }
      canWrite();
      if (m === "POST" && !id) return ok({ deal: createDeal(kit, body) }, 201);
      if (m === "POST" && sub === "move") return ok(moveDeal(kit, one(), body));
      if (m === "POST" && sub === "activities") {
        const d = one(), kind = body.kind || "note";
        if (!["note", "call", "message", "meeting", "email"].includes(kind)) fail(400, "Unknown kind");
        if (!String(body.text || "").trim()) fail(400, "text is needed");
        addActivity(kit, d, kind, String(body.text).slice(0, 4000));
        sql.run("UPDATE deals SET updated_at = ? WHERE id = ?", nowIso(), d.id);
        return ok({ activities: sql.all("SELECT * FROM activities WHERE deal_id = ? ORDER BY id DESC LIMIT 200", d.id) }, 201);
      }
      if (m === "PATCH" && id) {
        const before = one(), p = PIPELINES[before.pipeline], set = dealRow(body, false);
        if ("title" in set && !String(set.title ?? "").trim()) fail(400, "title is needed");
        if (body.data) set.data = JSON.stringify(dealData(p, body.data, parse(before.data, {})));
        if (Object.keys(set).length) sql.run(`UPDATE deals SET ${Object.keys(set).map((k) => `${k} = ?`).join(", ")}, updated_at = ? WHERE id = ?`, ...Object.values(set), nowIso(), +id);
        const after = one();
        kit.log("update", "deals", after.id, after.entity, shapeDeal(before), shapeDeal(after), p.area);
        return ok({ deal: shapeDeal(after) });
      }
      if (m === "DELETE" && id) {
        canWrite(["owner"]);
        const before = one();
        sql.run("DELETE FROM activities WHERE deal_id = ?", before.id); sql.run("DELETE FROM deals WHERE id = ?", before.id);
        kit.log("delete", "deals", before.id, before.entity, shapeDeal(before), null, PIPELINES[before.pipeline].area);
        return ok({ deleted: true });
      }
      fail(405, "Not supported");
    }

    if (opts.test && user.role === "owner" && m === "POST" && (name === "seed" || name === "reset")) { // test mode only: sample records in, or everything out
      if (name === "reset") { for (const t of [...new Set(EXPORT_TABLES)].filter((t) => t !== "users")) sql.run(`DELETE FROM ${t}`); for (const t of ["blob_chunks", "counters", "links", "agent_settings"]) sql.run(`DELETE FROM ${t}`); return ok({ reset: true }); }
      if (kit.setting("*", "seeded")) fail(409, "Sample records are already in");
      const sys = makeKit(sql, user, { ...opts, system: false });
      for (const mod of MODULES) mod.seed?.(sys);
      kit.setSetting("*", "seeded", kit.today);
      return ok({ seeded: true });
    }

    const custom = ROUTES[name];
    if (custom) { kit.need(custom.area); return custom.fn(kit, { m, id, sub, body, q, path: req.path, bytes: req.bytes, mime: req.mime, filename: req.filename, backup: req.backup }); } // backup: set only by the Worker (imports)

    const def = defOf(kit, name);
    if (m === "GET" && !id) return ok({ [name]: listRecords(kit, name, q) });
    if (m === "GET") return ok({ record: getRecord(kit, name, id), events: sql.all("SELECT id, at, actor, action FROM events WHERE resource = ? AND record_id = ? ORDER BY id DESC LIMIT 50", name, +id) });
    canWrite(def.write);
    if (m === "POST" && !id) return ok({ record: createRecord(kit, name, body) }, 201);
    if (m === "POST" && id && sub && def.actions?.[sub]) return ok(def.actions[sub](kit, getRecord(kit, name, id), body) ?? {});
    if (m === "PATCH" && id) return ok({ record: updateRecord(kit, name, id, body) });
    if (m === "DELETE" && id) {
      canWrite(def.remove || ["owner", "manager"]);
      const before = rawRecord(kit, name, id);
      def.beforeDelete?.(kit, before);
      sql.run(`DELETE FROM ${def.table || name} WHERE id = ?`, +id);
      kit.log("delete", name, before.id, before.entity, before, null, def.area);
      return ok({ deleted: true });
    }
    fail(405, "Not supported");
  }
}

/** A call from one of our own bots, already verified by the Worker (e.g. the reels bot's GitHub identity token). Runs as a house user. */
export function handleHook(sql, name, body, opts = {}) {
  const hook = HOOKS[name] || fail(404, "Not found");
  const kit = makeKit(sql, houseUser(sql, `hook:${name}`, name === "reels" ? "Reels bot" : `Bot (${name})`), { ...opts, system: true });
  const out = hook.fn(kit, body || {}) || {};
  if (out.binary) return { status: 200, data: null, binary: out.binary, wake: !!kit.wake }; // a file the bot asked for (/hooks/library)
  return { status: 200, data: out, wake: !!kit.wake };
}

/** A request from outside through a private link (/u/<token>): no sign-in, only what that link's kind allows. */
export function handlePublic(sql, token, req, opts = {}) {
  const link = sql.all("SELECT * FROM links WHERE token_hash = ?", sha256(String(token || "")))[0];
  if (!link || !link.active || link.expires < dubaiDate() || link.uses >= link.max_uses) fail(404, "This link is not valid any more. Please ask for a new one.");
  const pub = PUBLIC[link.kind] || fail(404, "This link is not valid any more.");
  const kit = makeKit(sql, houseUser(sql, "public", "Outside link"), { ...opts, system: true });
  const out = pub.fn(kit, link, { m: req.method, body: req.body || {}, q: req.query || {}, bytes: req.bytes, mime: req.mime, filename: req.filename });
  if (req.method !== "GET") sql.run("UPDATE links SET uses = uses + 1 WHERE id = ?", link.id);
  if (kit.wake) out.wake = true;
  return out;
}
