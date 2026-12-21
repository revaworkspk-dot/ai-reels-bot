// Backups: snapshot -> encrypt -> store -> open -> restore gives the same database back; wrong keys, changed files and
// retention. Sample data only.
import { test } from "node:test";
import assert from "node:assert/strict";
import { world } from "./helper.mjs";
import { snapshot, makeBackup, readBackup, restoreRows, listBackups, prune, toPrune, checkCounts, tablesOf, keyId, backupKeys, sealPart, openPart, logBackup, lastLog } from "../src/backup.js";

/** A stand-in for an R2 bucket. */
function fakeBucket() {
  const m = new Map();
  return { m,
    async put(k, v) { m.set(k, typeof v === "string" ? new TextEncoder().encode(v) : new Uint8Array(v)); },
    async get(k) { const b = m.get(k); return b ? { arrayBuffer: async () => b.slice().buffer, text: async () => new TextDecoder().decode(b) } : null; },
    async delete(k) { m.delete(k); },
    async list({ prefix, cursor }) { const all = [...m.keys()].filter((k) => k.startsWith(prefix)).sort(), at = +(cursor || 0), page = all.slice(at, at + 3);
      return { objects: page.map((key) => ({ key })), truncated: at + 3 < all.length, cursor: String(at + 3) }; } };
}
const KEY = "Sample-backup-key-0123456789abcdefghijklmnop";
const dump = (sql) => Object.fromEntries(tablesOf(sql).map((t) => [t, sql.all(`SELECT * FROM ${t} ORDER BY rowid`).map((r) => JSON.stringify(r, (k, v) => (v instanceof Uint8Array ? [...v] : v)))]));

function filled() {
  const w = world();
  w.call(w.owner, "POST", "seed", {});
  w.call(w.owner, "POST", "companies", { entity: "shortlist", name: "Sample Trading LLC — ünïcode 'quotes' \"too\"" });
  // a stored file (binary pieces) must come back byte for byte
  const bytes = new Uint8Array(3 * 1024 * 1024 + 17).map((_, i) => (i * 31) % 256);
  w.raw(w.owner, "POST", "upload", undefined, {}, { bytes, mime: "application/pdf", filename: "Sample.pdf" });
  return w;
}

test("a backup opens and restores into an empty Desk exactly", async () => {
  const a = filled(), bucket = fakeBucket();
  const m = await makeBackup({ sql: a.sql, bucket, keys: [KEY], now: new Date("2026-12-08T03:17:00Z") });
  assert.match(m.id, /^20261208T031700Z-[0-9a-f]{6}$/); // the time plus random characters (two backups in one second never collide)
  assert.ok(m.rows > 20 && m.tables.blob_chunks === 4);
  // nothing readable in the stored parts: no names, no file bytes
  for (const [k, v] of bucket.m) if (k.endsWith(".bin")) assert.ok(!new TextDecoder().decode(v).includes("Sample Trading"));
  assert.ok(!new TextDecoder().decode(bucket.m.get(`desk/live/${m.id}/manifest.json`)).includes("Sample Trading"));

  const b = world(); b.call(b.owner, "POST", "companies", { entity: "atc", name: "Sample row that must disappear" });
  const { manifest, texts } = await readBackup(bucket, "live", m.id, [KEY]);
  const r = restoreRows(b.sql, manifest, texts);
  assert.deepEqual(r.skipped, []);
  assert.deepEqual(dump(b.sql), dump(a.sql));
  assert.ok(checkCounts(manifest, r.counts).ok);
  // the restored Desk still works: new ids continue after the old ones
  const c = b.call(b.owner, "POST", "companies", { entity: "shortlist", name: "Sample after restore" }).record;
  assert.ok(c.id > Math.max(...a.sql.all("SELECT id FROM companies").map((x) => x.id)));
});

test("wrong key, changed file or swapped part is refused", async () => {
  const a = filled(), bucket = fakeBucket();
  const m = await makeBackup({ sql: a.sql, bucket, keys: [KEY], now: new Date("2026-12-08T03:17:00Z") });
  await assert.rejects(readBackup(bucket, "live", m.id, ["x".repeat(40)]), /another key/);
  // an old key still opens it (key list, newest first)
  assert.equal((await readBackup(bucket, "live", m.id, ["n".repeat(40), KEY])).manifest.id, m.id);
  const part = `desk/live/${m.id}/part-0001.bin`, b = bucket.m.get(part);
  b[b.length - 1] ^= 1;
  await assert.rejects(readBackup(bucket, "live", m.id, [KEY]), /checksum/);
  // a part sealed for another backup or position does not open
  const sealed = await sealPart("hello", KEY, "20261208T031700Z", 1);
  assert.equal(await openPart(sealed, KEY, "20261208T031700Z", 1), "hello");
  await assert.rejects(openPart(sealed, KEY, "20261208T031700Z", 2), /could not be opened/);
  await assert.rejects(openPart(sealed, KEY, "20261209T031700Z", 1), /could not be opened/);
});

test("big databases split into several parts", async () => {
  const a = world();
  const big = new Uint8Array(1024 * 1024).fill(7);
  for (let i = 0; i < 8; i++) a.raw(a.owner, "POST", "upload", undefined, {}, { bytes: big, mime: "application/pdf", filename: `Sample-${i}.pdf` });
  const bucket = fakeBucket(), m = await makeBackup({ sql: a.sql, bucket, keys: [KEY] });
  assert.ok(m.parts.length >= 2);
  const b = world(), { manifest, texts } = await readBackup(bucket, "live", m.id, [KEY]);
  restoreRows(b.sql, manifest, texts);
  assert.deepEqual(dump(b.sql), dump(a.sql));
});

test("an older backup restores into a newer schema (missing tables and columns are left out)", () => {
  const b = world(), s = snapshot(b.sql);
  s.columns.companies = [...s.columns.companies, "gone_column"];
  s.columns.old_table = ["id"];
  const text = [JSON.stringify(["companies", s.columns.companies.map((c) => (c === "id" ? 5 : c === "entity" ? "shortlist" : c === "name" ? "Sample Old" : c === "gone_column" ? "x" : null))]), JSON.stringify(["old_table", [1]])].join("\n");
  const r = restoreRows(b.sql, { columns: s.columns }, [text]);
  assert.deepEqual(r.skipped, ["old_table"]);
  assert.equal(b.sql.all("SELECT name FROM companies WHERE id = 5")[0].name, "Sample Old");
});

test("retention keeps 7 newest, 35 days, one per month for a year, safety copies 90 days", () => {
  const now = new Date("2026-12-08T12:00:00Z"), ids = [];
  for (let d = 0; d < 500; d++) ids.push(new Date(now - d * 864e5).toISOString().slice(0, 10).replace(/-/g, "") + "T031700Z");
  const kinds = { [ids[60]]: "before-restore", [ids[100]]: "before-restore" };
  const gone = new Set(toPrune(ids, kinds, now)), kept = ids.filter((id) => !gone.has(id));
  for (let d = 0; d < 35; d++) assert.ok(kept.includes(ids[d]));
  assert.ok(kept.includes(ids[60]) && !kept.includes(ids[100]));
  const months = new Set(kept.map((id) => id.slice(0, 6)));
  assert.ok(months.size >= 12 && kept.length < 36 + 14);
  assert.ok(!kept.some((id) => id < "20251201"));
});

test("prune deletes whole folders and listing pages through the bucket", async () => {
  const a = world(), bucket = fakeBucket();
  for (const d of ["2025-01-05", "2025-01-06", "2026-11-01", "2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04", "2026-12-05", "2026-12-06", "2026-12-07", "2026-12-08"])
    await makeBackup({ sql: a.sql, bucket, keys: [KEY], now: new Date(d + "T03:17:00Z") });
  assert.equal((await listBackups(bucket)).length, 11);
  const gone = await prune(bucket, "live", new Date("2026-12-08T12:00:00Z"));
  assert.deepEqual(gone.map((id) => id.slice(0, 16)).sort(), ["20250105T031700Z", "20250106T031700Z"]);
  assert.ok(![...bucket.m.keys()].some((k) => k.includes("2025010")));
});

test("keys: at least 32 characters, owners' key first, fingerprint stable", async () => {
  assert.deepEqual(backupKeys({ BACKUP_KEY: "short", BACKUP_KEY_DESK: "d".repeat(40), BACKUP_KEY_OLD: " " + "o".repeat(40) + ",x" }), ["d".repeat(40), "o".repeat(40)]);
  assert.equal(backupKeys({ BACKUP_KEY: "a".repeat(32), BACKUP_KEY_DESK: "d".repeat(40) })[0], "a".repeat(32));
  assert.equal(await keyId(KEY), await keyId(KEY));
  assert.notEqual(await keyId(KEY), await keyId(KEY + "x"));
  await assert.rejects(makeBackup({ sql: world().sql, bucket: fakeBucket(), keys: [] }), /No backup key/);
  await assert.rejects(makeBackup({ sql: world().sql, bucket: null, keys: [KEY] }), /No backup bucket/);
});

test("the backup log is kept apart and survives a restore", async () => {
  const a = world(), bucket = fakeBucket();
  logBackup(a.sql, { kind: "backup", ok: true, ref: "x" });
  const m = await makeBackup({ sql: a.sql, bucket, keys: [KEY] });
  assert.equal(m.tables.backup_log, undefined);
  const { manifest, texts } = await readBackup(bucket, "live", m.id, [KEY]);
  restoreRows(a.sql, manifest, texts);
  assert.equal(lastLog(a.sql, "backup").ref, "x");
});

test("scripts/backup-open.mjs turns a downloaded backup into a complete SQLite file", async () => {
  const { mkdtempSync, writeFileSync } = await import("node:fs"), { tmpdir } = await import("node:os"), { join } = await import("node:path");
  const { execFileSync } = await import("node:child_process"), { DatabaseSync } = await import("node:sqlite");
  const a = filled(), bucket = fakeBucket(), m = await makeBackup({ sql: a.sql, bucket, keys: [KEY] });
  const dir = mkdtempSync(join(tmpdir(), "desk-bk-"));
  for (const [k, v] of bucket.m) writeFileSync(join(dir, k.split("/").pop()), v);
  const out = join(dir, "desk.sqlite");
  const said = execFileSync(process.execPath, ["scripts/backup-open.mjs", dir, out], { env: { ...process.env, BACKUP_KEY: KEY }, encoding: "utf8" });
  assert.match(said, /Every table's row count matches/);
  assert.ok(!said.includes("Sample Trading"));
  const db = new DatabaseSync(out), sql = { all: (q, ...p) => db.prepare(q).all(...p) };
  assert.deepEqual(dump(sql), dump(a.sql));
  assert.equal(m.rows, Object.values(dump(sql)).reduce((n, rows) => n + rows.length, 0));
  assert.throws(() => execFileSync(process.execPath, ["scripts/backup-open.mjs", dir, join(dir, "x.sqlite")], { env: { ...process.env, BACKUP_KEY: "w".repeat(40) }, stdio: "pipe" }));
});
