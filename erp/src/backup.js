// Daily encrypted backups of the Desk's database, kept outside it (Cloudflare R2, bucket bound as BACKUPS).
// Works the same in the Worker and in Node (tests, scripts/backup-open.mjs): WebCrypto + CompressionStream only.
//
// A backup is a folder  desk/<db>/<id>/  holding
//   manifest.json   plain, no business data: when, kind, key fingerprint, table names, columns and row counts, part checksums
//   part-0001.bin   "DESKBK1" + 12-byte IV + AES-256-GCM( gzip( one JSON line per row: ["table", [values...]] ) )
// The AES key is derived (HKDF-SHA256) from the backup key and the backup id; each part is bound to "<id>/<part>" so parts
// cannot be swapped between backups. Files stored in the Desk (blob_chunks) are inside the parts too.
import { Buffer } from "node:buffer";

export const FORMAT = "desk-backup-1";
const MAGIC = new TextEncoder().encode("DESKBK1");
const PART_CHARS = 8 * 1024 * 1024; // about 8 MB of text per part before compression
const PAGE = 200;
/** Tables never copied or wiped: the backup log itself and SQLite's / Cloudflare's own. */
export const SKIP = (t) => t === "backup_log" || t.startsWith("sqlite_") || t.startsWith("_cf_");

// ---------- keys ----------
const enc = new TextEncoder(), dec = new TextDecoder();
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
export async function keyId(secret) { return hex(await crypto.subtle.digest("SHA-256", enc.encode("desk-backup-key-id:" + secret))).slice(0, 16); }
/** The usable keys, newest first: the owners' key (BACKUP_KEY), the one the deploy made (BACKUP_KEY_DESK), retired ones (BACKUP_KEY_OLD, comma separated). */
export function backupKeys(env = {}) {
  return [env.BACKUP_KEY, env.BACKUP_KEY_DESK, ...String(env.BACKUP_KEY_OLD || "").split(",")].map((k) => String(k || "").trim()).filter((k) => k.length >= 32);
}
async function aesKey(secret, id) {
  const base = await crypto.subtle.importKey("raw", enc.encode(secret), "HKDF", false, ["deriveKey"]);
  return crypto.subtle.deriveKey({ name: "HKDF", hash: "SHA-256", salt: enc.encode("desk-backup-v1"), info: enc.encode(id) }, base, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
}
async function pipe(bytes, stream) { return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer()); }
export async function sealPart(text, secret, id, n) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const body = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: enc.encode(`${id}/${n}`) }, await aesKey(secret, id), await pipe(enc.encode(text), new CompressionStream("gzip"))));
  const out = new Uint8Array(MAGIC.length + 12 + body.length);
  out.set(MAGIC, 0); out.set(iv, MAGIC.length); out.set(body, MAGIC.length + 12);
  return out;
}
export async function openPart(bytes, secret, id, n) {
  const b = new Uint8Array(bytes);
  if (dec.decode(b.subarray(0, MAGIC.length)) !== "DESKBK1") throw new Error(`Part ${n} is not a Desk backup part`);
  let plain;
  try { plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: b.subarray(MAGIC.length, MAGIC.length + 12), additionalData: enc.encode(`${id}/${n}`) }, await aesKey(secret, id), b.subarray(MAGIC.length + 12)); }
  catch { throw new Error(`Part ${n} could not be opened: wrong key, or the file was changed`); }
  return dec.decode(await pipe(new Uint8Array(plain), new DecompressionStream("gzip")));
}

// ---------- reading and writing the database ----------
const isBin = (v) => v instanceof ArrayBuffer || ArrayBuffer.isView(v);
const toB64 = (v) => Buffer.from(v instanceof ArrayBuffer ? new Uint8Array(v) : new Uint8Array(v.buffer, v.byteOffset, v.byteLength)).toString("base64");
export function tablesOf(sql) { return sql.all("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").map((r) => r.name).filter((t) => !SKIP(t) && /^\w+$/.test(t)); }
export function columnsOf(sql, t) { return sql.all(`PRAGMA table_info(${t})`).map((c) => c.name); }

/** A consistent copy of every table, taken in one go (no waiting in between, so nothing changes half way). */
export function snapshot(sql) {
  const tables = {}, columns = {}, parts = [];
  let cur = [], size = 0;
  for (const t of tablesOf(sql)) {
    const cols = columnsOf(sql, t); columns[t] = cols; tables[t] = 0;
    for (let last = -Infinity; ;) {
      const rows = sql.all(`SELECT rowid AS __rid, * FROM ${t} WHERE rowid > ? ORDER BY rowid LIMIT ${PAGE}`, last === -Infinity ? -9e15 : last);
      for (const r of rows) {
        const line = JSON.stringify([t, cols.map((c) => (isBin(r[c]) ? { $b: toB64(r[c]) } : r[c] ?? null))]);
        cur.push(line); size += line.length + 1; tables[t]++;
        if (size >= PART_CHARS) { parts.push(cur.join("\n")); cur = []; size = 0; }
      }
      if (rows.length < PAGE) break;
      last = rows[rows.length - 1].__rid;
    }
  }
  if (cur.length || !parts.length) parts.push(cur.join("\n"));
  return { tables, columns, parts };
}

/** Replace every table's rows with the backup's (one transaction; the backup log stays). Columns the database no longer has are left out. */
export function restoreRows(sql, manifest, texts) {
  const have = new Set(tablesOf(sql)), cols = {}, counts = {}, skipped = new Set();
  const run = () => {
    for (const t of have) { sql.run(`DELETE FROM ${t}`); counts[t] = 0; cols[t] = new Set(columnsOf(sql, t)); }
    for (const text of texts) for (const line of text.split("\n")) {
      if (!line) continue;
      const [t, vals] = JSON.parse(line);
      if (!have.has(t)) { skipped.add(t); continue; }
      const names = manifest.columns[t] || [], keep = names.map((c, i) => [c, i]).filter(([c]) => cols[t].has(c));
      if (!keep.length) continue;
      sql.run(`INSERT INTO ${t} (${keep.map(([c]) => c).join(",")}) VALUES (${keep.map(() => "?").join(",")})`,
        ...keep.map(([, i]) => (vals[i] && typeof vals[i] === "object" && "$b" in vals[i] ? new Uint8Array(Buffer.from(vals[i].$b, "base64")) : vals[i])));
      counts[t]++;
    }
  };
  if (sql.atomic) sql.atomic(run); else run();
  return { counts, skipped: [...skipped] };
}

// ---------- the bucket ----------
const pad = (n) => String(n).padStart(4, "0");
export const prefixOf = (db) => `desk/${db}/`;
/** 20261208T030000Z-3fa91c: the time plus random characters, so two backups in the same second never share a folder. */
export const newId = (now = new Date()) => now.toISOString().replace(/[-:]/g, "").replace(/\.\d+Z$/, "Z") + "-" + hex(crypto.getRandomValues(new Uint8Array(3)));
/** A backup id as listed (older ones have no random part). */
export const ID_RE = /^\d{8}T\d{6}Z(?:-[0-9a-f]{6})?$/;

/** Take a backup and store it. Returns the manifest. */
export async function makeBackup({ sql, bucket, keys, db = "live", kind = "daily", now = new Date(), snap }) {
  if (!bucket) throw new Error("No backup bucket is connected");
  if (!keys?.length) throw new Error("No backup key is set");
  const id = newId(now), s = snap || snapshot(sql), base = prefixOf(db) + id + "/", parts = [];
  for (let i = 0; i < s.parts.length; i++) {
    const bytes = await sealPart(s.parts[i], keys[0], id, i + 1);
    await bucket.put(base + `part-${pad(i + 1)}.bin`, bytes);
    parts.push({ n: i + 1, bytes: bytes.length, sha256: hex(await crypto.subtle.digest("SHA-256", bytes)) });
  }
  const manifest = { format: FORMAT, id, db, kind, at: now.toISOString(), key_id: await keyId(keys[0]), parts, tables: s.tables, columns: s.columns,
    rows: Object.values(s.tables).reduce((a, b) => a + b, 0), bytes: parts.reduce((a, p) => a + p.bytes, 0) };
  await bucket.put(base + "manifest.json", JSON.stringify(manifest)); // written last: a folder without it is an unfinished backup
  return manifest;
}

export async function listBackups(bucket, db = "live") {
  const ids = new Set(); let cursor;
  do {
    const page = await bucket.list({ prefix: prefixOf(db), cursor });
    for (const o of page.objects) { const m = /\/(\d{8}T\d{6}Z(?:-[0-9a-f]{6})?)\/manifest\.json$/.exec(o.key); if (m) ids.add(m[1]); }
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);
  return [...ids].sort().reverse();
}
export async function readManifest(bucket, db, id) {
  const o = await bucket.get(prefixOf(db) + id + "/manifest.json");
  if (!o) throw new Error("That backup was not found");
  const m = JSON.parse(await o.text());
  if (m.format !== FORMAT) throw new Error("Unknown backup format");
  return m;
}
/** Open every part (checksums and key checked). Returns the manifest and the row texts. */
export async function readBackup(bucket, db, id, keys) {
  const m = await readManifest(bucket, db, id);
  let key = null;
  for (const k of keys || []) if ((await keyId(k)) === m.key_id) { key = k; break; }
  if (!key) throw new Error("None of the Desk's backup keys opens this backup (it was made with another key)");
  const texts = [];
  for (const p of m.parts) {
    const o = await bucket.get(prefixOf(db) + id + `/part-${pad(p.n)}.bin`);
    if (!o) throw new Error(`Part ${p.n} is missing`);
    const bytes = new Uint8Array(await o.arrayBuffer());
    if (hex(await crypto.subtle.digest("SHA-256", bytes)) !== p.sha256) throw new Error(`Part ${p.n} does not match its checksum`);
    texts.push(await openPart(bytes, key, id, p.n));
  }
  return { manifest: m, texts };
}

/** Which backups to keep: the newest 7, every one from the last 35 days, the newest of each of the last 12 months,
 *  any "before-restore" or "before-import" one for 90 days, and any whose kind is not known (an unreadable manifest is never pruned). ids are newest first. */
export const PRUNABLE = ["daily", "manual", "before-restore", "before-import"];
export function toPrune(ids, kinds = {}, now = new Date()) {
  const day = (id) => `${id.slice(0, 4)}-${id.slice(4, 6)}-${id.slice(6, 8)}`, age = (id) => (now - Date.parse(day(id) + "T00:00:00Z")) / 864e5;
  const months = new Set(), keep = new Set();
  ids.forEach((id, i) => {
    const mon = id.slice(0, 6);
    if (i < 7 || age(id) <= 35 || (["before-restore", "before-import"].includes(kinds[id]) && age(id) <= 90) || (kinds[id] !== undefined && !PRUNABLE.includes(kinds[id]))) keep.add(id);
    if (!months.has(mon) && age(id) <= 366) { months.add(mon); keep.add(id); }
  });
  return ids.filter((id) => !keep.has(id));
}
export async function deleteBackup(bucket, db, id) {
  const keys = []; let cursor;
  do { const page = await bucket.list({ prefix: prefixOf(db) + id + "/", cursor }); keys.push(...page.objects.map((o) => o.key)); cursor = page.truncated ? page.cursor : undefined; } while (cursor);
  // the manifest goes first, so a half-deleted folder is never listed as a backup
  keys.sort((a, b) => (b.endsWith("manifest.json") ? 1 : 0) - (a.endsWith("manifest.json") ? 1 : 0));
  for (const k of keys) await bucket.delete(k);
  return keys.length;
}
export async function prune(bucket, db = "live", now = new Date()) {
  const ids = await listBackups(bucket, db), kinds = {};
  for (const id of ids.slice(7)) { try { kinds[id] = (await readManifest(bucket, db, id)).kind; } catch { kinds[id] = "?"; } }
  const gone = toPrune(ids, kinds, now);
  for (const id of gone) await deleteBackup(bucket, db, id);
  return gone;
}

/** Restore drill: put the backup into an empty copy of the Desk and check every table's row count. */
export function checkCounts(manifest, counts) {
  const wrong = Object.entries(manifest.tables).filter(([t, n]) => counts[t] !== undefined && counts[t] !== n).map(([t, n]) => `${t}: ${counts[t]} of ${n}`);
  const missing = Object.keys(manifest.tables).filter((t) => counts[t] === undefined && manifest.tables[t] > 0);
  return { ok: !wrong.length && !missing.length, wrong, missing };
}

/** After a restore nothing old goes out by itself: emails, posts and AI jobs that were waiting in the backup are held until an owner releases them (Automation > Queue). */
export function afterRestore(sql) {
  const t = new Date().toISOString();
  try { sql.run("UPDATE outbox SET status = 'held', error = ? WHERE status IN ('queued', 'sending', 'halted')", `Held after the restore of ${t.slice(0, 10)}: release it if it should still go out`); } catch { /* no outbox */ }
  try { sql.run("UPDATE ai_jobs SET status = 'held', error = ? WHERE status IN ('queued', 'running')", `Held after the restore of ${t.slice(0, 10)}`); } catch { /* no jobs */ }
}

// ---------- the log kept beside the data (never wiped by a restore) ----------
export const LOG_SCHEMA = "CREATE TABLE IF NOT EXISTS backup_log (id INTEGER PRIMARY KEY AUTOINCREMENT, at TEXT NOT NULL, kind TEXT NOT NULL, ok INTEGER NOT NULL, ref TEXT, rows INTEGER, bytes INTEGER, by_user INTEGER, note TEXT)";
export function logBackup(sql, { kind, ok, ref = null, rows = null, bytes = null, by = null, note = null }) {
  sql.run(LOG_SCHEMA);
  sql.run("INSERT INTO backup_log (at, kind, ok, ref, rows, bytes, by_user, note) VALUES (?,?,?,?,?,?,?,?)", new Date().toISOString(), kind, ok ? 1 : 0, ref, rows, bytes, by, note ? String(note).slice(0, 500) : null);
}
export function lastLog(sql, kind, okOnly = true) {
  sql.run(LOG_SCHEMA);
  return sql.all(`SELECT * FROM backup_log WHERE kind = ?${okOnly ? " AND ok = 1" : ""} ORDER BY id DESC LIMIT 1`, kind)[0] || null;
}
