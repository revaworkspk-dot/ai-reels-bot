// ERP core: every change goes through handle() and is written to the event log.
// Pure logic over a tiny SQL interface ({ all(sql, ...params) -> rows, run(sql, ...params) }), so the same code runs
// inside the Cloudflare Durable Object (worker.js) and in the tests (node:sqlite). No addresses, keys or real data here.

export const ENTITIES = ["shortlist", "atc"];
export const ROLES = ["owner", "manager", "staff", "readonly", "agent"];
const WRITE_ROLES = ["owner", "manager", "staff"];

export const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (id INTEGER PRIMARY KEY AUTOINCREMENT, email TEXT UNIQUE, name TEXT NOT NULL, role TEXT NOT NULL,
  department TEXT, entities TEXT NOT NULL DEFAULT 'shortlist,atc', active INTEGER NOT NULL DEFAULT 1, token_hash TEXT, created_at TEXT, updated_at TEXT);
CREATE TABLE IF NOT EXISTS companies (id INTEGER PRIMARY KEY AUTOINCREMENT, entity TEXT NOT NULL, name TEXT NOT NULL, country TEXT, sector TEXT,
  website TEXT, notes TEXT, created_at TEXT, updated_at TEXT);
CREATE TABLE IF NOT EXISTS contacts (id INTEGER PRIMARY KEY AUTOINCREMENT, entity TEXT NOT NULL, name TEXT NOT NULL, company_id INTEGER, role TEXT,
  email TEXT, phone TEXT, country TEXT, source TEXT, consent INTEGER NOT NULL DEFAULT 0, notes TEXT, created_at TEXT, updated_at TEXT);
CREATE TABLE IF NOT EXISTS tasks (id INTEGER PRIMARY KEY AUTOINCREMENT, entity TEXT NOT NULL, title TEXT NOT NULL, due TEXT, owner_id INTEGER,
  status TEXT NOT NULL DEFAULT 'open', ref_type TEXT, ref_id INTEGER, notes TEXT, created_at TEXT, updated_at TEXT);
CREATE TABLE IF NOT EXISTS dated_items (id INTEGER PRIMARY KEY AUTOINCREMENT, entity TEXT NOT NULL, kind TEXT NOT NULL, title TEXT NOT NULL,
  expires TEXT NOT NULL, authority TEXT, reference TEXT, ref_type TEXT, ref_id INTEGER, status TEXT NOT NULL DEFAULT 'active', notes TEXT, created_at TEXT, updated_at TEXT);
CREATE TABLE IF NOT EXISTS templates (id INTEGER PRIMARY KEY AUTOINCREMENT, entity TEXT NOT NULL, channel TEXT NOT NULL, name TEXT NOT NULL,
  subject TEXT, body TEXT NOT NULL, created_at TEXT, updated_at TEXT);
CREATE TABLE IF NOT EXISTS files (id INTEGER PRIMARY KEY AUTOINCREMENT, entity TEXT NOT NULL, name TEXT NOT NULL, kind TEXT, location TEXT NOT NULL,
  ref_type TEXT, ref_id INTEGER, notes TEXT, created_at TEXT, updated_at TEXT);
CREATE TABLE IF NOT EXISTS proposals (id INTEGER PRIMARY KEY AUTOINCREMENT, entity TEXT NOT NULL, kind TEXT NOT NULL, title TEXT NOT NULL, body TEXT,
  payload TEXT, status TEXT NOT NULL DEFAULT 'pending', proposed_by INTEGER NOT NULL, decided_by INTEGER, decided_at TEXT, decision_note TEXT,
  result TEXT, created_at TEXT, updated_at TEXT);
CREATE TABLE IF NOT EXISTS events (id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL, actor_id INTEGER, actor TEXT, action TEXT NOT NULL,
  resource TEXT NOT NULL, record_id INTEGER, entity TEXT, before TEXT, after TEXT);
CREATE INDEX IF NOT EXISTS events_record ON events (resource, record_id, id);
CREATE INDEX IF NOT EXISTS tasks_due ON tasks (status, due);
CREATE INDEX IF NOT EXISTS dated_expires ON dated_items (status, expires);
`;

// Resources with plain create / read / update / delete. `fields` are the only columns a caller may set.
const RESOURCES = {
  companies: { fields: ["entity", "name", "country", "sector", "website", "notes"], required: ["name"], order: "name" },
  contacts: { fields: ["entity", "name", "company_id", "role", "email", "phone", "country", "source", "consent", "notes"], required: ["name"], order: "name" },
  tasks: { fields: ["entity", "title", "due", "owner_id", "status", "ref_type", "ref_id", "notes"], required: ["title"], order: "status DESC, due IS NULL, due",
    check: (r) => !["open", "done", "dropped"].includes(r.status ?? "open") && "Task status must be open, done or dropped" },
  "dated-items": { table: "dated_items", fields: ["entity", "kind", "title", "expires", "authority", "reference", "ref_type", "ref_id", "status", "notes"],
    required: ["kind", "title", "expires"], order: "expires",
    check: (r) => (r.expires !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(r.expires) && "Expiry date must be YYYY-MM-DD") ||
      (!["active", "renewed", "lapsed", "closed"].includes(r.status ?? "active") && "Unknown status") },
  templates: { fields: ["entity", "channel", "name", "subject", "body"], required: ["channel", "name", "body"], order: "name", write: ["owner", "manager"] },
  files: { fields: ["entity", "name", "kind", "location", "ref_type", "ref_id", "notes"], required: ["name", "location"], order: "name" },
};

// What an approved proposal may do by itself. Anything else is approved for a person to carry out (e.g. send a message).
const EXECUTABLE = { "task.create": "tasks", "dated-item.create": "dated-items", "contact.create": "contacts", "company.create": "companies" };

export class HttpError extends Error { constructor(status, message) { super(message); this.status = status; } }
const fail = (status, message) => { throw new HttpError(status, message); };
const nowIso = () => new Date().toISOString();

export function migrate(sql) { for (const s of SCHEMA.split(";").map((x) => x.trim()).filter(Boolean)) sql.run(s); }

export async function hashToken(token) {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** The signed-in person: must be a named, active user. `owners` (from a deploy secret) are created on first sign-in. */
export function userForEmail(sql, email, owners = []) {
  email = String(email || "").trim().toLowerCase();
  if (!email) return null;
  let u = sql.all("SELECT * FROM users WHERE email = ?", email)[0];
  if (!u && owners.map((o) => o.trim().toLowerCase()).includes(email)) {
    const t = nowIso();
    sql.run("INSERT INTO users (email, name, role, created_at, updated_at) VALUES (?,?,?,?,?)", email, email.split("@")[0], "owner", t, t);
    u = sql.all("SELECT * FROM users WHERE email = ?", email)[0];
    logEvent(sql, u, "create", "users", u.id, null, null, publicUser(u));
  }
  return u && u.active ? u : null;
}
export function userForTokenHash(sql, hash) {
  const u = hash && sql.all("SELECT * FROM users WHERE token_hash = ? AND role = 'agent'", hash)[0];
  return u && u.active ? u : null;
}
const publicUser = (u) => ({ id: u.id, email: u.email, name: u.name, role: u.role, department: u.department, entities: u.entities.split(","), active: !!u.active, has_token: !!u.token_hash });

function logEvent(sql, user, action, resource, id, entity, before, after) {
  sql.run("INSERT INTO events (at, actor_id, actor, action, resource, record_id, entity, before, after) VALUES (?,?,?,?,?,?,?,?,?)",
    nowIso(), user?.id ?? null, user ? `${user.name} (${user.role})` : "system", action, resource, id, entity,
    before ? JSON.stringify(before) : null, after ? JSON.stringify(after) : null);
}
const entitiesOf = (user) => user.entities.split(",").filter((e) => ENTITIES.includes(e));
function entityOf(user, value) {
  const e = value || entitiesOf(user)[0];
  if (!ENTITIES.includes(e)) fail(400, "Entity must be shortlist or atc");
  if (!entitiesOf(user).includes(e)) fail(403, "You do not work on that entity");
  return e;
}

function createRecord(sql, user, name, body) {
  const r = RESOURCES[name], table = r.table || name;
  const row = Object.fromEntries(r.fields.filter((f) => body[f] !== undefined && body[f] !== "").map((f) => [f, body[f]]));
  row.entity = entityOf(user, row.entity);
  for (const f of r.required) if (!String(row[f] ?? "").trim()) fail(400, `${f} is needed`);
  const bad = r.check?.(row); if (bad) fail(400, bad);
  const t = nowIso(), cols = [...Object.keys(row), "created_at", "updated_at"];
  sql.run(`INSERT INTO ${table} (${cols.join(",")}) VALUES (${cols.map(() => "?").join(",")})`, ...Object.values(row), t, t);
  const rec = sql.all(`SELECT * FROM ${table} WHERE id = last_insert_rowid()`)[0];
  logEvent(sql, user, "create", name, rec.id, rec.entity, null, rec);
  return rec;
}

/** One API call. `req` = { method, path: "/api/...", query: {}, body: {} }. Returns { status, data }. */
export function handle(sql, user, req) {
  const [, , name, id, sub] = req.path.split("/"), m = req.method, body = req.body || {}, q = req.query || {};
  const mine = entitiesOf(user), marks = mine.map(() => "?").join(",");
  const canWrite = (roles = WRITE_ROLES) => roles.includes(user.role) || fail(403, "Your role cannot change this");

  if (name === "me") return ok({ user: publicUser(user), entities: mine, roles: ROLES });

  if (name === "users") {
    if (m === "GET") return ok({ users: sql.all("SELECT * FROM users ORDER BY name").map(publicUser) });
    canWrite(["owner"]);
    if (m === "POST" && !id) {
      const role = body.role || "staff";
      if (!ROLES.includes(role)) fail(400, "Unknown role");
      if (!String(body.name || "").trim()) fail(400, "name is needed");
      const email = role === "agent" ? null : String(body.email || "").trim().toLowerCase();
      if (role !== "agent" && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) fail(400, "A valid email is needed");
      const ents = (body.entities || ENTITIES).filter((e) => ENTITIES.includes(e));
      if (!ents.length) fail(400, "At least one entity is needed");
      if (email && sql.all("SELECT 1 FROM users WHERE email = ?", email).length) fail(409, "That email already has a login");
      const t = nowIso();
      sql.run("INSERT INTO users (email, name, role, department, entities, token_hash, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?)",
        email, body.name.trim(), role, body.department || null, ents.join(","), role === "agent" ? body.token_hash || null : null, t, t);
      const u = sql.all("SELECT * FROM users WHERE id = last_insert_rowid()")[0];
      logEvent(sql, user, "create", "users", u.id, null, null, publicUser(u));
      return ok({ user: publicUser(u) }, 201);
    }
    if (m === "PATCH" && id) {
      const before = sql.all("SELECT * FROM users WHERE id = ?", +id)[0] || fail(404, "No such person");
      const set = {};
      if (body.name !== undefined) set.name = String(body.name).trim() || fail(400, "name is needed");
      if (body.department !== undefined) set.department = body.department;
      if (body.role !== undefined) { if (!ROLES.includes(body.role) || (before.role === "agent") !== (body.role === "agent")) fail(400, "That role change is not allowed"); set.role = body.role; }
      if (body.entities !== undefined) { const e = body.entities.filter((x) => ENTITIES.includes(x)); if (!e.length) fail(400, "At least one entity is needed"); set.entities = e.join(","); }
      if (body.active !== undefined) set.active = body.active ? 1 : 0;
      if (body.token_hash !== undefined && before.role === "agent") set.token_hash = body.token_hash;
      const after = { ...before, ...set };
      if (before.role === "owner" && (after.role !== "owner" || !after.active) &&
          sql.all("SELECT COUNT(*) AS n FROM users WHERE role = 'owner' AND active = 1")[0].n <= 1) fail(400, "There must always be one active owner");
      if (Object.keys(set).length) sql.run(`UPDATE users SET ${Object.keys(set).map((k) => `${k} = ?`).join(", ")}, updated_at = ? WHERE id = ?`, ...Object.values(set), nowIso(), +id);
      const u = sql.all("SELECT * FROM users WHERE id = ?", +id)[0];
      logEvent(sql, user, "update", "users", u.id, null, publicUser(before), publicUser(u));
      return ok({ user: publicUser(u) });
    }
    fail(405, "Not supported");
  }

  if (name === "events" && m === "GET") {
    const where = ["(entity IS NULL OR entity IN (" + marks + "))"], args = [...mine];
    if (q.resource) { where.push("resource = ?"); args.push(q.resource); }
    if (q.record_id) { where.push("record_id = ?"); args.push(+q.record_id); }
    const rows = sql.all(`SELECT * FROM events WHERE ${where.join(" AND ")} ORDER BY id DESC LIMIT ?`, ...args, Math.min(+q.limit || 100, 500));
    return ok({ events: rows.map((e) => ({ ...e, before: e.before && JSON.parse(e.before), after: e.after && JSON.parse(e.after) })) });
  }

  if (name === "export" && m === "GET") {
    if (user.role !== "owner") fail(403, "Only an owner can export");
    const out = { exported_at: nowIso() };
    for (const t of ["users", "companies", "contacts", "tasks", "dated_items", "templates", "files", "proposals", "events"]) out[t] = sql.all(`SELECT * FROM ${t}`);
    out.users = out.users.map(({ token_hash, ...u }) => u);
    logEvent(sql, user, "export", "all", null, null, null, null);
    return ok(out);
  }

  if (name === "due" && m === "GET") { // tasks overdue or due soon, and items expiring within `days`
    const days = Math.min(+q.days || 90, 366), today = nowIso().slice(0, 10), until = new Date(Date.now() + days * 864e5).toISOString().slice(0, 10);
    return ok({ today,
      tasks: sql.all(`SELECT * FROM tasks WHERE status = 'open' AND due IS NOT NULL AND due <= ? AND entity IN (${marks}) ORDER BY due`, until, ...mine),
      dated_items: sql.all(`SELECT * FROM dated_items WHERE status = 'active' AND expires <= ? AND entity IN (${marks}) ORDER BY expires`, until, ...mine) });
  }

  if (name === "proposals") {
    const get = () => { const p = sql.all("SELECT * FROM proposals WHERE id = ?", +id)[0]; if (!p || !mine.includes(p.entity)) fail(404, "No such proposal"); return p; };
    const shape = (p) => ({ ...p, payload: p.payload && JSON.parse(p.payload), result: p.result && JSON.parse(p.result) });
    if (m === "GET" && !id) {
      const status = q.status || "pending";
      return ok({ proposals: sql.all(`SELECT p.*, u.name AS proposed_by_name, u.role AS proposed_by_role FROM proposals p JOIN users u ON u.id = p.proposed_by
        WHERE p.status = ? AND p.entity IN (${marks}) ORDER BY p.id DESC LIMIT 200`, status, ...mine).map(shape) });
    }
    if (m === "GET") return ok({ proposal: shape(get()) });
    if (m === "POST" && !id) { // agents and staff propose; nothing happens until a person decides
      if (user.role === "readonly") fail(403, "Your role cannot propose");
      const entity = entityOf(user, body.entity);
      if (!String(body.kind || "").trim() || !String(body.title || "").trim()) fail(400, "kind and title are needed");
      const t = nowIso();
      sql.run("INSERT INTO proposals (entity, kind, title, body, payload, proposed_by, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?)",
        entity, body.kind, body.title, body.body || null, body.payload ? JSON.stringify(body.payload) : null, user.id, t, t);
      const p = sql.all("SELECT * FROM proposals WHERE id = last_insert_rowid()")[0];
      logEvent(sql, user, "propose", "proposals", p.id, entity, null, shape(p));
      return ok({ proposal: shape(p) }, 201);
    }
    if (m === "POST" && (sub === "approve" || sub === "reject")) {
      canWrite(["owner", "manager"]);
      const p = get();
      if (p.status !== "pending") fail(409, "This proposal was already decided");
      if (p.proposed_by === user.id) fail(403, "You cannot decide your own proposal");
      let status = sub === "approve" ? "approved" : "rejected", result = null;
      if (sub === "approve" && EXECUTABLE[p.kind]) { // run it as the approver; the proposer stays on record
        const payload = { ...(body.payload || (p.payload && JSON.parse(p.payload)) || {}), entity: p.entity };
        const rec = createRecord(sql, user, EXECUTABLE[p.kind], payload);
        result = { resource: EXECUTABLE[p.kind], id: rec.id }; status = "executed";
      }
      const t = nowIso();
      sql.run("UPDATE proposals SET status = ?, decided_by = ?, decided_at = ?, decision_note = ?, result = ?, updated_at = ? WHERE id = ?",
        status, user.id, t, body.note || null, result && JSON.stringify(result), t, p.id);
      const after = sql.all("SELECT * FROM proposals WHERE id = ?", p.id)[0];
      logEvent(sql, user, sub, "proposals", p.id, p.entity, { status: p.status }, { status, result, note: body.note || null });
      return ok({ proposal: shape(after) });
    }
    fail(405, "Not supported");
  }

  const r = RESOURCES[name];
  if (!r) fail(404, "Unknown address");
  const table = r.table || name;
  const one = () => { const rec = sql.all(`SELECT * FROM ${table} WHERE id = ?`, +id)[0]; if (!rec || !mine.includes(rec.entity)) fail(404, "Not found"); return rec; };
  if (m === "GET" && !id) {
    const where = [`entity IN (${marks})`], args = [...mine];
    if (q.entity) { where.push("entity = ?"); args.push(q.entity); }
    if (q.status && r.fields.includes("status")) { where.push("status = ?"); args.push(q.status); }
    if (q.q) { where.push(`${r.fields.includes("title") ? "title" : "name"} LIKE ?`); args.push(`%${q.q}%`); }
    return ok({ [name]: sql.all(`SELECT * FROM ${table} WHERE ${where.join(" AND ")} ORDER BY ${r.order} LIMIT 500`, ...args) });
  }
  if (m === "GET") return ok({ record: one(), events: sql.all("SELECT id, at, actor, action FROM events WHERE resource = ? AND record_id = ? ORDER BY id DESC LIMIT 50", name, +id) });
  canWrite(r.write);
  if (m === "POST" && !id) return ok({ record: createRecord(sql, user, name, body) }, 201);
  if (m === "PATCH" && id) {
    const before = one();
    const set = Object.fromEntries(r.fields.filter((f) => f !== "entity" && body[f] !== undefined).map((f) => [f, body[f] === "" ? null : body[f]]));
    for (const f of r.required) if (f in set && !String(set[f] ?? "").trim()) fail(400, `${f} is needed`);
    const bad = r.check?.({ ...before, ...set }); if (bad) fail(400, bad);
    if (Object.keys(set).length) sql.run(`UPDATE ${table} SET ${Object.keys(set).map((k) => `${k} = ?`).join(", ")}, updated_at = ? WHERE id = ?`, ...Object.values(set), nowIso(), +id);
    const after = one();
    logEvent(sql, user, "update", name, after.id, after.entity, before, after);
    return ok({ record: after });
  }
  if (m === "DELETE" && id) {
    canWrite(["owner", "manager"]);
    const before = one();
    sql.run(`DELETE FROM ${table} WHERE id = ?`, +id);
    logEvent(sql, user, "delete", name, before.id, before.entity, before, null);
    return ok({ deleted: true });
  }
  fail(405, "Not supported");
}
const ok = (data, status = 200) => ({ status, data });
