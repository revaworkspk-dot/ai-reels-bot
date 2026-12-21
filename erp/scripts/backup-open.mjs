// Open a Desk backup outside the Desk, on any computer with Node 22+.
//   1. Download the backup's folder from Cloudflare (R2 -> bucket desk-backups -> desk/live/<id>/: manifest.json and every part-*.bin).
//   2. BACKUP_KEY='<the owners' backup key>' node scripts/backup-open.mjs <that folder> desk.sqlite
//      (or BACKUP_KEY_DESK='<the key the deploy made>' for backups made with that one; BACKUP_KEY_OLD for retired keys, comma separated)
// It checks every part's checksum, decrypts them and writes a complete Desk database (all tables, stored files included)
// to desk.sqlite, which any SQLite tool opens. Nothing is sent anywhere and nothing is printed except counts.
// Keep the output file as carefully as the Desk itself: it is all the data, unencrypted.
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { migrate } from "../src/core.js";
import { readBackup, restoreRows, checkCounts, tablesOf, backupKeys } from "../src/backup.js";

const [dir, out] = process.argv.slice(2);
if (!dir || !out) { console.error("Usage: BACKUP_KEY=... node scripts/backup-open.mjs <backup folder> <out.sqlite>"); process.exit(2); }
if (existsSync(out)) { console.error(`${out} already exists: pick a new file name.`); process.exit(2); }
const keys = backupKeys(process.env); // BACKUP_KEY, BACKUP_KEY_DESK, BACKUP_KEY_OLD: the one that made the backup is picked by its fingerprint
if (!keys.length) { console.error("Set BACKUP_KEY or BACKUP_KEY_DESK (at least 32 characters)."); process.exit(2); }

const manifest = JSON.parse(readFileSync(join(dir, "manifest.json"), "utf8"));
const files = new Set(readdirSync(dir));
const bucket = { // the folder on disk, read like the bucket
  async get(key) {
    const name = key.split("/").pop();
    if (!files.has(name)) return null;
    const b = readFileSync(join(dir, name));
    return { text: async () => b.toString("utf8"), arrayBuffer: async () => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) };
  },
};
const { texts } = await readBackup(bucket, manifest.db, manifest.id, keys);
const db = new DatabaseSync(out);
const sql = { all: (q, ...p) => db.prepare(q).all(...p), run: (q, ...p) => { db.prepare(q).run(...p); } };
migrate(sql);
db.exec("BEGIN");
const { counts, skipped } = restoreRows(sql, manifest, texts);
db.exec("COMMIT");
const check = checkCounts(manifest, Object.fromEntries(tablesOf(sql).map((t) => [t, counts[t] ?? 0])));
db.close();
console.log(`Backup ${manifest.id} (${manifest.kind}) opened: ${manifest.rows} rows in ${Object.keys(manifest.tables).length} tables -> ${out}`);
if (skipped.length) console.log(`Tables this version of the Desk no longer has (left out): ${skipped.join(", ")}`);
console.log(check.ok ? "Every table's row count matches the backup." : `Counts differ: ${[...check.wrong, ...check.missing].join("; ")}`);
process.exit(check.ok ? 0 : 1);
