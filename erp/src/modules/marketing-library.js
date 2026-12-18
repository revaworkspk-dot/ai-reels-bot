// Marketing > Library: one photo library for Shortlist and ATC (decision 138, docs/channels/library-plan.md).
// People add photos (upload, a link, or Find: Commons + Openverse searched by the Worker, src/photofind.js) and say whose
// they are with one tap (the light rights rule). The GitHub workflow library-sync.yml does the heavy work: it asks
// /hooks/library which photos wait, tags them with Claude, counts faces, cuts out on request, puts usable photos in the
// shared reel library (data/library.json + R2) and reports back. The rule of what may be used lives here only (`usable`).

const RIGHTS = ["own", "bought", "free", "unknown"];
export const RIGHTS_LABEL = { own: "My own photo", bought: "Bought (licence attached)", free: "Free licence", unknown: "Source unknown" };
const IMAGE = ["image/jpeg", "image/png", "image/webp"];
/** Videos (decision 165): streamed by the Worker straight into the Desk's own bucket desk-media (binding MEDIA_IN), at most 95 MB. */
export const VIDEO = { "video/mp4": "mp4", "video/quicktime": "mov", "video/webm": "webm" };
export const MAX_VIDEO = 95 * 1024 * 1024;
const clip = (v, n) => (v == null ? null : String(v).replace(/\s+/g, " ").trim().slice(0, n) || null);
const marks = (a) => a.map(() => "?").join(",") || "''";
const tagList = (v) => [...new Set((Array.isArray(v) ? v : String(v ?? "").split(/[,;\n]/)).map((t) => String(t).toLowerCase().replace(/[^\p{L}\p{N} &'-]/gu, "").trim().slice(0, 40)).filter(Boolean))].slice(0, 30);
const httpsUrl = (kit, v, what) => { const u = clip(v, 1000); if (u && !/^https:\/\/[^\s/]+\.[^\s/]+\/\S*$/.test(u)) kit.fail(400, `${what} must be a full https:// address`); return u; };

/** Licences that allow ads and edits (a cut-out is an edit): public domain, CC0, CC BY, CC BY-SA. Never NC or ND. */
export function licenceOk(text) {
  const s = String(text || "").replace(/[_\s]+/g, " ").trim().toLowerCase()
    .replace(/^cc[ -]?by(?:[ -](sa))?\b[ -]?/, (_, sa) => (sa ? "cc by-sa " : "cc by ")).replace(/^cc[ -]?zero\b|^cc[ -]0\b/, "cc0").trim();
  return !/\b(nc|nd)\b/.test(s) && /^(public domain( mark)?( [0-9.]+)?|pd\b.*|pdm( [0-9.]+)?|cc0( [0-9.]+)?|cc by(-sa)?( [0-9.]+)?( [a-z]{2,3})?)$/.test(s);
}

/** Why a photo may not be used in reels and posts yet ([] = it may). The one place the rights rule is written.
 *  A logo as the main subject is editorial use in reels and posts (owner, 10 Dec): it only keeps the photo out of ads (adBlockers). */
export function blockers(p) {
  const out = [];
  if (p.status === "removed") return ["removed"];
  if (p.rights === "unknown" || !RIGHTS.includes(p.rights)) out.push("Source unknown: kept for drafts and mock-ups only");
  if (p.rights === "bought" && !p.licence && !p.licence_blob_id) out.push("Bought: attach the licence or name the seller and licence");
  if (p.rights === "free" && !licenceOk(p.licence)) out.push("Free licence: name a licence that allows ads and edits (PD, CC0, CC BY, CC BY-SA)");
  if (p.rights === "free" && !p.credit && !/^(public domain|pd|cc0)/i.test(p.licence || "")) out.push("Free licence: the credit (photographer) is needed");
  if (p.people == null && p.status !== "ready") out.push("Waiting for the AI check");
  if (p.people > 0 && !p.cleared) out.push(`${p.people} identifiable ${p.people === 1 ? "person" : "people"}: an owner or manager confirms consent first`);
  return out;
}
export const usable = (p) => !blockers(p).length;
/** What keeps a photo out of ads (paid, boosted): everything above, plus a logo as the main subject until someone confirms. */
export function adBlockers(p) {
  const out = blockers(p);
  if (p.status !== "removed" && p.logo && !p.cleared) out.push("A logo is the main subject: fine in reels and posts; out of ads (and boosted posts) until an owner or manager confirms");
  return out;
}
export const adsOk = (p) => !adBlockers(p).length;

export const LIBRARY_SCHEMA = `
CREATE TABLE IF NOT EXISTS mkt_photos (id INTEGER PRIMARY KEY AUTOINCREMENT, entity TEXT NOT NULL, title TEXT, tags TEXT, about TEXT, notes TEXT, rights TEXT NOT NULL DEFAULT 'unknown',
  licence TEXT, credit TEXT, page_url TEXT, file_url TEXT, blob_id INTEGER, licence_blob_id INTEGER, source TEXT, cutout INTEGER NOT NULL DEFAULT 0, people INTEGER, logo INTEGER NOT NULL DEFAULT 0,
  cleared INTEGER NOT NULL DEFAULT 0, cleared_by INTEGER, width INTEGER, height INTEGER, media_url TEXT, cut_url TEXT, in_library INTEGER NOT NULL DEFAULT 0, status TEXT NOT NULL DEFAULT 'new',
  sync INTEGER NOT NULL DEFAULT 1, rev INTEGER NOT NULL DEFAULT 1, error TEXT, added_by INTEGER, synced_at TEXT, created_at TEXT, updated_at TEXT);
CREATE INDEX IF NOT EXISTS mkt_photos_sync ON mkt_photos (sync, id);
CREATE TABLE IF NOT EXISTS mkt_photo_wants (id INTEGER PRIMARY KEY AUTOINCREMENT, entity TEXT NOT NULL, subject TEXT NOT NULL, purpose TEXT, status TEXT NOT NULL DEFAULT 'searching',
  picks TEXT, error TEXT, asked_by INTEGER, asked_via TEXT, created_at TEXT, updated_at TEXT);
CREATE INDEX IF NOT EXISTS mkt_photo_wants_status ON mkt_photo_wants (status, id);
CREATE TABLE IF NOT EXISTS mkt_video_in (key TEXT PRIMARY KEY, created_by INTEGER NOT NULL, mime TEXT, size INTEGER, name TEXT, photo_id INTEGER, created_at TEXT);`;
export const LIBRARY_TABLES = ["mkt_photos", "mkt_photo_wants", "mkt_video_in"];
/** 10 Dec: a cut-out the checks turned down is kept to look at (cut_try_url); a person may say "use it anyway" (cut_choice = 'anyway'). */
export const LIBRARY_COLUMNS = { mkt_photos: { cut_try_url: "TEXT", cut_choice: "TEXT", kind: "TEXT", video_key: "TEXT", poster_url: "TEXT", duration: "REAL" },
  mkt_photo_wants: { kind: "TEXT", shape: "TEXT" } }; // an Envato ask: photo, video or both; vertical or landscape (owner, 11 Dec) // kind: photo (empty) or video (decision 165)

const raw = (kit, id) => kit.sql.all(`SELECT * FROM mkt_photos WHERE id = ? AND entity IN (${marks(kit.mine)})`, +id, ...kit.mine)[0] || kit.fail(404, "That photo is not in the library");
const isVideo = (p) => p.kind === "video";
const shape = (kit, p) => ({ ...p, kind: isVideo(p) ? "video" : "photo", video_key: undefined, tags: kit.parse(p.tags, []) || [], has_file: !!p.blob_id, blob_id: undefined, licence_file: !!p.licence_blob_id, licence_blob_id: undefined,
  blockers: isVideo(p) ? blockers(p) : adBlockers(p), usable: usable(p), ads_ok: !isVideo(p) && adsOk(p), // videos are for reels only (ads stay photos)
  generated: p.source === "generated", view: isVideo(p) ? p.poster_url || null : p.media_url || (p.blob_id ? `/api/marketing-library/${p.id}/file` : p.file_url), video: isVideo(p) ? p.media_url || null : null, added_by_name: kit.userName(p.added_by) });

/** Start the sync run, unless one is already waiting to be sent. */
function wake(kit, entity, id) {
  const waiting = kit.sql.all("SELECT 1 FROM outbox WHERE kind = 'github.dispatch' AND status = 'queued' AND ref_type = 'photo' LIMIT 1").length;
  if (!waiting) kit.outbox.add("github.dispatch", { entity, title: "Photo library: tag, cut out and share", area: "marketing", ref_type: "photo", ref_id: id, payload: { workflow: "library-sync.yml", inputs: {} } });
}
const touch = (kit, p, set, action) => {
  const cols = Object.keys(set), now = kit.now();
  kit.sql.run(`UPDATE mkt_photos SET ${cols.map((c) => `${c} = ?`).join(", ")}, sync = 1, rev = rev + 1, updated_at = ? WHERE id = ?`, ...Object.values(set), now, p.id);
  kit.log(action, "photos", p.id, p.entity, Object.fromEntries(cols.map((c) => [c, p[c]])), set, "marketing");
  wake(kit, p.entity, p.id);
};

/** A file the person uploaded themselves (never someone else's document from another part of the Desk). */
/** licence: one licence file may cover several photos (a batch from one purchase), so it may already be another photo's licence. */
function ownBlob(kit, id, mimes, { licence = false } = {}) {
  const meta = kit.blob.meta(id) || kit.fail(400, "Upload the file first");
  if (meta.created_by !== kit.user.id) kit.fail(403, "Upload the file yourself");
  const taken = kit.sql.all("SELECT 1 FROM files WHERE blob_id = ? LIMIT 1", meta.id).length || kit.sql.all("SELECT 1 FROM mkt_photos WHERE blob_id = ? LIMIT 1", meta.id).length
    || (!licence && kit.sql.all("SELECT 1 FROM mkt_photos WHERE licence_blob_id = ? LIMIT 1", meta.id).length);
  if (taken) kit.fail(409, licence ? "That licence file is already filed elsewhere" : "That photo is already in the library");
  if (!mimes.includes(meta.mime)) kit.fail(400, mimes.includes("application/pdf") ? "The licence must be a PDF or a picture" : "Photos must be JPG, PNG or WebP");
  return meta;
}

function fields(kit, b, before) {
  const row = {};
  if (b.title !== undefined) row.title = clip(b.title, 160);
  if (b.tags !== undefined) row.tags = JSON.stringify(tagList(b.tags));
  if (b.notes !== undefined) row.notes = clip(b.notes, 1000);
  if (b.about !== undefined) row.about = clip(b.about, 400); // the description reels and ads search by (owner, 11 Dec: editable)
  if (b.rights !== undefined) row.rights = RIGHTS.includes(b.rights) ? b.rights : kit.fail(400, `Say whose photo it is: ${RIGHTS.join(", ")}`);
  if (b.licence !== undefined) row.licence = clip(b.licence, 200);
  if (b.credit !== undefined) row.credit = clip(b.credit, 200);
  if (b.page_url !== undefined) row.page_url = httpsUrl(kit, b.page_url, "The page address");
  if (b.cutout !== undefined) row.cutout = b.cutout ? 1 : 0;
  if (b.licence_blob_id !== undefined) row.licence_blob_id = b.licence_blob_id ? ownBlob(kit, b.licence_blob_id, [...IMAGE, "application/pdf"], { licence: true }).id : null;
  const m = { ...before, ...row };
  if (m.rights === "free" && m.licence && !licenceOk(m.licence)) kit.fail(400, "That licence does not allow ads and edits. Use PD, CC0, CC BY or CC BY-SA, or mark the photo as Source unknown.");
  if (m.rights === "bought" && !m.licence && !m.licence_blob_id) kit.fail(400, "For a bought photo, attach the licence or name the seller and the licence");
  return row;
}

/** POST body: { entity, blob_id } (an upload) or { entity, file_url } (a link), plus rights, licence, credit, title, tags, notes, cutout, page_url. */
function add(kit, b) {
  kit.canWrite();
  const entity = kit.entityOf(b.entity), now = kit.now(), row = fields(kit, { rights: b.rights || "unknown", ...b }, null);
  let blob = null, file = null, video = null;
  if (b.video_key) { // decision 165: a video the Worker already put in desk-media for this person
    video = kit.sql.all("SELECT * FROM mkt_video_in WHERE key = ?", String(b.video_key))[0] || kit.fail(400, "Upload the video first");
    if (video.created_by !== kit.user.id) kit.fail(403, "Upload the video yourself");
    if (video.photo_id) kit.fail(409, "That video is already in the library");
    row.cutout = 0;
  } else if (b.blob_id) blob = ownBlob(kit, b.blob_id, IMAGE);
  else file = httpsUrl(kit, b.file_url, "The photo link") || kit.fail(400, "Upload a photo or a video, or paste a link to a photo");
  if (file && kit.sql.all("SELECT 1 FROM mkt_photos WHERE file_url = ? AND status != 'removed' LIMIT 1", file).length) kit.fail(409, "That photo is already in the library");
  const source = clip(b.source, 60) || (blob || video ? "upload" : "link");
  kit.sql.run(`INSERT INTO mkt_photos (entity, title, tags, notes, rights, licence, credit, page_url, file_url, blob_id, licence_blob_id, source, cutout, width, height, added_by, created_at, updated_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`, entity, row.title ?? null, row.tags ?? "[]", row.notes ?? null,
    row.rights, row.licence ?? null, row.credit ?? null, row.page_url ?? null, file, blob?.id ?? null, row.licence_blob_id ?? null, source, row.cutout ?? 0,
    Math.round(+b.width) || null, Math.round(+b.height) || null, kit.user.id, now, now);
  const id = kit.sql.all("SELECT last_insert_rowid() AS id")[0].id;
  if (video) { kit.sql.run("UPDATE mkt_photos SET kind = 'video', video_key = ? WHERE id = ?", video.key, id); kit.sql.run("UPDATE mkt_video_in SET photo_id = ? WHERE key = ?", id, video.key); }
  kit.log("create", "photos", id, entity, null, { rights: row.rights, source }, "marketing");
  wake(kit, entity, id);
  return shape(kit, kit.sql.all("SELECT * FROM mkt_photos WHERE id = ?", id)[0]);
}

// ---------- Photos to download (decision 142): a person (or a bot) says what photo is needed; the sync bot finds Envato Elements
// pages through Brave Search, Claude picks the ones that fit, and a person downloads them (the Desk Library extension sends them here).
const WANT_OPEN = ["searching", "ready", "failed"];
const shapeWant = (kit, w, have) => ({ ...w, picks: (kit.parse(w.picks, []) || []).map((x) => ({ ...x, have: have.has(x.page) })), asked_by_name: kit.userName(w.asked_by) });
function wants(kit) {
  const have = new Set(kit.sql.all("SELECT page_url FROM mkt_photos WHERE page_url IS NOT NULL AND status != 'removed'").map((r) => r.page_url));
  return kit.sql.all(`SELECT * FROM mkt_photo_wants WHERE entity IN (${marks(kit.mine)}) AND status IN (${marks(WANT_OPEN)}) ORDER BY id DESC LIMIT 30`, ...kit.mine, ...WANT_OPEN).map((w) => shapeWant(kit, w, have));
}
function want(kit, b) {
  kit.canWrite();
  const subject = clip(b.subject, 120) || kit.fail(400, "Say what the photo should show");
  if (subject.length < 3) kit.fail(400, "Say what the photo should show");
  const entity = kit.entityOf(b.entity), now = kit.now();
  const kind = ["photo", "video", "both"].includes(b.kind) ? b.kind : "photo", shape = ["vertical", "landscape"].includes(b.shape) ? b.shape : "";
  const same = kit.sql.all("SELECT id FROM mkt_photo_wants WHERE entity = ? AND lower(subject) = lower(?) AND status = 'searching' AND COALESCE(kind, 'photo') = ? AND COALESCE(shape, '') = ?", entity, subject, kind, shape)[0];
  if (same) return same.id;
  kit.sql.run("INSERT INTO mkt_photo_wants (entity, subject, purpose, asked_by, asked_via, kind, shape, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?)", entity, subject, clip(b.purpose, 300), kit.user.id, clip(b.via, 40) || "desk", kind, shape || null, now, now);
  const id = kit.sql.all("SELECT last_insert_rowid() AS id")[0].id;
  kit.log("create", "photo_wants", id, entity, null, { subject }, "marketing");
  wake(kit, entity, id);
  return id;
}

export function libraryRoute(kit, req) {
  const b = req.body || {};
  if (req.m === "POST" && !req.id && b.op === "video-in") { // the Worker stored a video in desk-media for this person (decision 165)
    kit.canWrite();
    const key = String(b.key || ""); if (!/^library-video\/[0-9a-f-]{36}\.(mp4|mov|webm)$/.test(key)) kit.fail(400, "Bad video key");
    if (!VIDEO[b.mime]) kit.fail(400, "Videos must be MP4, MOV or WebM");
    kit.sql.run("INSERT INTO mkt_video_in (key, created_by, mime, size, name, created_at) VALUES (?,?,?,?,?,?)", key, kit.user.id, b.mime, Math.round(+b.size) || null, clip(b.name, 200), kit.now());
    return kit.ok({ video_key: key }, 201);
  }
  if (req.m === "POST" && !req.id && b.op === "want") { const id = want(kit, b); return kit.ok({ wants: wants(kit), id }, 201); }
  if (req.m === "POST" && !req.id && (b.op === "want-done" || b.op === "want-again")) {
    kit.canWrite();
    const w = kit.sql.all(`SELECT * FROM mkt_photo_wants WHERE id = ? AND entity IN (${marks(kit.mine)})`, +b.id, ...kit.mine)[0] || kit.fail(404, "That request is not here");
    if (b.op === "want-done") kit.sql.run("UPDATE mkt_photo_wants SET status = 'done', updated_at = ? WHERE id = ?", kit.now(), w.id);
    else { kit.sql.run("UPDATE mkt_photo_wants SET status = 'searching', error = NULL, updated_at = ? WHERE id = ?", kit.now(), w.id); wake(kit, w.entity, w.id); }
    kit.log(b.op, "photo_wants", w.id, w.entity, { status: w.status }, null, "marketing");
    return kit.ok({ wants: wants(kit) });
  }
  if (req.m === "GET" && req.id && req.sub === "file") { // the photo itself, for the screen
    const p = raw(kit, req.id); if (!p.blob_id) kit.fail(404, "This photo is a link: open the link");
    const got = kit.blob.get(p.blob_id); return { status: 200, data: null, binary: { bytes: got.bytes, mime: got.mime, name: got.name } };
  }
  if (req.m === "GET" && req.id && req.sub === "licence") {
    const p = raw(kit, req.id); if (!p.licence_blob_id) kit.fail(404, "No licence file");
    const got = kit.blob.get(p.licence_blob_id); return { status: 200, data: null, binary: { bytes: got.bytes, mime: got.mime, name: got.name } };
  }
  if (req.m === "GET" && req.id) return kit.ok({ photo: shape(kit, raw(kit, req.id)), events: kit.sql.all("SELECT id, at, actor, action FROM events WHERE resource = 'photos' AND record_id = ? ORDER BY id DESC LIMIT 30", +req.id) });
  if (req.m === "GET") {
    const sc = req.q.entity ? [kit.entityOf(req.q.entity)] : kit.mine, where = [`entity IN (${marks(sc)})`, "status != 'removed'"], args = [...sc];
    if (req.q.q) { where.push("(title LIKE ? OR tags LIKE ? OR about LIKE ? OR notes LIKE ? OR credit LIKE ? OR file_url LIKE ?)"); const like = `%${String(req.q.q).slice(0, 60)}%`; args.push(like, like, like, like, like, like); }
    if (req.q.rights && RIGHTS.includes(req.q.rights)) { where.push("rights = ?"); args.push(req.q.rights); }
    if (req.q.kind === "video") where.push("kind = 'video'"); else if (req.q.kind === "photo") where.push("(kind IS NULL OR kind != 'video')"); // owner, 11 Dec
    if (req.q.origin === "generated") where.push("source = 'generated'"); else if (req.q.origin !== "all") where.push("(source IS NULL OR source != 'generated')"); // decision 245: real by default
    if (req.q.shape === "vertical") where.push("height > width"); else if (req.q.shape === "landscape") where.push("width > height");
    let photos = kit.sql.all(`SELECT * FROM mkt_photos WHERE ${where.join(" AND ")} ORDER BY id DESC LIMIT 300`, ...args).map((p) => shape(kit, p));
    if (req.q.show === "usable") photos = photos.filter((p) => p.usable); else if (req.q.show === "ads") photos = photos.filter((p) => p.ads_ok); else if (req.q.show === "blocked") photos = photos.filter((p) => !p.usable);
    return kit.ok({ photos, rights: RIGHTS_LABEL, wants: wants(kit), waiting: kit.sql.all(`SELECT COUNT(*) AS n FROM mkt_photos WHERE sync = 1 AND entity IN (${marks(kit.mine)})`, ...kit.mine)[0].n });
  }
  if (req.m === "POST" && !req.id && b.op === "found") { // the Worker's search results (src/photofind.js), marked when already in the library
    const have = new Set(kit.sql.all("SELECT file_url FROM mkt_photos WHERE file_url IS NOT NULL AND status != 'removed'").map((r) => r.file_url));
    return kit.ok({ q: clip(b.q, 120), results: (Array.isArray(b.results) ? b.results : []).slice(0, 60).map((r) => ({ ...r, have: have.has(r.file_url) })), error: clip(b.error, 300) });
  }
  if (req.m === "POST" && !req.id) return kit.ok({ photo: add(kit, b) }, 201);
  if (req.m === "PATCH" && req.id) {
    kit.canWrite(); const p = raw(kit, req.id); if (p.status === "removed") kit.fail(409, "That photo was removed");
    const row = fields(kit, b, p);
    if (row.cutout === 0) Object.assign(row, { cut_choice: null });
    if (row.rights && row.rights !== p.rights && p.cleared) Object.assign(row, { cleared: 0, cleared_by: null }); // a new rights answer needs a fresh confirmation
    if (Object.keys(row).length) touch(kit, p, row, "update");
    return kit.ok({ photo: shape(kit, raw(kit, p.id)) });
  }
  if (req.m === "POST" && req.id && req.sub === "clear") { // an owner or manager confirms the people (consent) or the logo
    kit.canWrite(["owner", "manager"]); const p = raw(kit, req.id);
    if (!(p.people > 0 || p.logo)) kit.fail(409, "Nothing to confirm on this photo");
    if (b.confirm !== true) kit.fail(400, "Tick the confirmation");
    touch(kit, p, { cleared: 1, cleared_by: kit.user.id }, "clear");
    return kit.ok({ photo: shape(kit, raw(kit, p.id)) });
  }
  if (req.m === "POST" && req.id && req.sub === "cut") { // a cut-out the checks turned down: use it anyway, or use the whole photo (no cut-out)
    kit.canWrite(); const p = raw(kit, req.id); if (p.status === "removed") kit.fail(409, "That photo was removed");
    if (b.choice === "anyway") {
      if (!p.cut_try_url) kit.fail(409, "There is no tried cut-out to use yet");
      touch(kit, p, { cut_choice: "anyway", error: null }, "cut-anyway");
    } else if (b.choice === "whole") touch(kit, p, { cutout: 0, cut_choice: null, error: null }, "cut-whole");
    else kit.fail(400, "Choose: anyway or whole");
    return kit.ok({ photo: shape(kit, raw(kit, p.id)) });
  }
  if (req.m === "POST" && req.id && req.sub === "retry") { kit.canWrite(); const p = raw(kit, req.id); touch(kit, p, { status: p.status === "failed" ? "new" : p.status, error: null }, "retry"); return kit.ok({ photo: shape(kit, raw(kit, p.id)) }); }
  if (req.m === "DELETE" && req.id) { // taken out of ads and reels on the next sync; reels already published keep it
    const p = raw(kit, req.id); kit.canWrite(p.added_by === kit.user.id ? undefined : ["owner", "manager"]);
    touch(kit, p, { status: "removed" }, "delete");
    return kit.ok({ removed: true });
  }
  kit.fail(405, "Not supported");
}

// ---------- the sync bot (POST /hooks/library, GitHub's signed identity) ----------
const forBot = (kit, p) => ({ id: p.id, rev: p.rev, entity: p.entity, title: p.title, tags: kit.parse(p.tags, []) || [], about: p.about, notes: p.notes, rights: p.rights, licence: p.licence,
  credit: p.credit, page_url: p.page_url, file_url: p.file_url, has_file: !!p.blob_id, cutout: !!p.cutout, tagged: p.people != null, status: p.status, removed: p.status === "removed",
  usable: usable(p), ads_ok: !isVideo(p) && adsOk(p), kind: isVideo(p) ? "video" : "photo", has_video: !!p.video_key, poster_url: p.poster_url, duration: p.duration, width: p.width, height: p.height, media_url: p.media_url, cut_url: p.cut_url, cut_try_url: p.cut_try_url, cut_anyway: p.cut_choice === "anyway", in_library: !!p.in_library, generated: p.source === "generated" });

/** "Record a website" (decision 232): the reels bot recorded a public page scrolling on a phone for a storyboard shot and put
 *  the clip on R2. It is filed here as a video, a website capture with its address (rights "own": the team's own recording
 *  of a public page, like the page captures in every reel; source "website"); the next sync tags it like any video. */
function recorded(kit, body, entityOf) {
  const entity = entityOf ? entityOf(clip(body.channel, 40)) : null;
  if (!entity) return { ignored: "No entity has this reels bot channel (Marketing > Settings)." };
  const media = clip(body.media_url, 300), poster = clip(body.poster_url, 300), url = clip(body.url, 1000);
  const okMedia = (u) => /^https:\/\/[^\s/]+\/library\/shared\/video\/web-[0-9a-f]{16}\.(mp4|jpg)$/.test(u || "");
  if (!okMedia(media) || (poster && !okMedia(poster)) || !/^https?:\/\/\S+$/.test(url || "")) return { error: "bad recording" };
  const host = clip(body.host, 120) || url.replace(/^https?:\/\/(www\.)?/, "").split("/")[0], now = kit.now(), line = clip(body.line, 300);
  kit.sql.run(`INSERT INTO mkt_photos (entity, title, tags, notes, rights, source, credit, page_url, cutout, added_by, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
    entity, clip(`Website: ${host}`, 160), JSON.stringify(tagList(["website", host])), clip(`Recorded in Studio: the page scrolling on a phone${line ? `, under the line: ${line}` : ""}`, 1000),
    "own", "website", host, url, 0, null, now, now);
  const id = kit.sql.all("SELECT last_insert_rowid() AS id")[0].id;
  kit.sql.run("UPDATE mkt_photos SET kind = 'video', media_url = ?, poster_url = ?, duration = ?, width = ?, height = ? WHERE id = ?",
    media, poster || null, Math.round((+body.duration || 0) * 10) / 10 || null, Math.round(+body.width) || null, Math.round(+body.height) || null, id);
  kit.log("create", "photos", id, entity, null, { rights: "own", source: "website", kind: "video", page_url: url }, "marketing");
  wake(kit, entity, id);
  return { ok: true, id };
}

/** AI pictures (decision 245): every picture the reels bot generated is filed here as "AI picture" (source "generated"),
 *  with the prompt and the line it was made for. Kept apart from real photos (Library: Real / AI pictures) and never handed
 *  back to the bot as a real photo: no sync, no shared-library entry. Filed once per file (the same picture again: ignored). */
function generated(kit, body, entityOf) {
  const entity = entityOf ? entityOf(clip(body.channel, 40)) : null;
  if (!entity) return { ignored: "No entity has this reels bot channel (Marketing > Settings)." };
  const media = clip(body.media_url, 300), poster = clip(body.poster_url, 300);
  const video = /^https:\/\/[^\s/]+\/library\/shared\/video\/map-[0-9a-f]{16}\.mp4$/.test(media || ""); // a map clip the bot rendered (decision 242)
  if (!video && !/^https:\/\/[^\s/]+\/library\/shared\/image\/[0-9a-f]{12}\.(jpg|jpeg|png)$/.test(media || "")) return { error: "bad picture" };
  if (poster && !/^https:\/\/[^\s/]+\/library\/shared\/video\/map-[0-9a-f]{16}\.jpg$/.test(poster)) return { error: "bad picture" };
  const have = kit.sql.all("SELECT id FROM mkt_photos WHERE file_url = ? AND entity = ?", media, entity)[0];
  if (have) return { ok: true, id: have.id, again: true };
  const text = clip(body.text, 1000) || "", part = (k) => (text.split("|").map((x) => x.trim()).find((x) => x.startsWith(k + ":")) || "").slice(k.length + 1).trim();
  const line = part("for"), shows = part("shows"), prompt = text.split("|")[0].trim(), now = kit.now();
  kit.sql.run(`INSERT INTO mkt_photos (entity, title, tags, about, notes, rights, source, file_url, media_url, cutout, status, sync, added_by, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    entity, clip(`AI picture: ${line || prompt}`, 160), JSON.stringify(tagList(["ai picture", "generated"])), clip(shows, 400) || null,
    clip(`Made by AI for a reel${body.run ? ` (run ${clip(body.run, 20)})` : ""}.${line ? ` Line: ${line}.` : ""} Prompt: ${prompt}`, 1000),
    "own", "generated", media, media, 0, "ready", 0, null, now, now);
  const id = kit.sql.all("SELECT last_insert_rowid() AS id")[0].id;
  if (video) kit.sql.run("UPDATE mkt_photos SET kind = 'video', title = ?, poster_url = ?, duration = ?, width = 1080, height = 1920, tags = ? WHERE id = ?",
    clip(`AI map: ${line || prompt}`, 160), poster || null, Math.round((+body.duration || 0) * 10) / 10 || null, JSON.stringify(tagList(["map", "ai picture", "generated"])), id);
  kit.log("create", "photos", id, entity, null, { rights: "own", source: "generated", ...(video ? { kind: "video" } : {}) }, "marketing");
  return { ok: true, id };
}

export function libraryHook(kit, body, entityOf) {
  const op = body.op;
  if (op === "pending") return { photos: kit.sql.all("SELECT * FROM mkt_photos WHERE sync = 1 ORDER BY id LIMIT 25").map((x) => forBot(kit, x)),
    wants: kit.sql.all("SELECT id, entity, subject, purpose, COALESCE(kind, 'photo') AS kind, COALESCE(shape, '') AS shape FROM mkt_photo_wants WHERE status = 'searching' ORDER BY id LIMIT 10") };
  if (op === "picks") { // the bot's Envato picks for one request: [{ id, page, title, thumb, why }]
    const w = kit.sql.all("SELECT * FROM mkt_photo_wants WHERE id = ?", +body.id)[0];
    if (!w) return { error: "unknown request" };
    const picks = (Array.isArray(body.picks) ? body.picks : []).slice(0, 8).flatMap((x) => {
      const page = clip(x.page, 300); if (!page || !/^https:\/\/elements\.envato\.com\//.test(page)) return [];
      const thumb = clip(x.thumb, 600);
      return [{ id: clip(x.id, 20), page, title: clip(x.title, 160), thumb: thumb && /^https:\/\//.test(thumb) ? thumb : null, why: clip(x.why, 200), kind: x.kind === "video" ? "video" : "photo" }];
    });
    const error = picks.length ? null : clip(body.error, 300) || "No fitting Envato photo found. Try other words.";
    kit.sql.run("UPDATE mkt_photo_wants SET status = ?, picks = ?, error = ?, updated_at = ? WHERE id = ?", picks.length ? "ready" : "failed", JSON.stringify(picks), error, kit.now(), w.id);
    return { ok: true, picks: picks.length };
  }
  if (op === "recorded") return recorded(kit, body, entityOf);
  if (op === "generated") return generated(kit, body, entityOf);
  const p = body.id != null ? kit.sql.all("SELECT * FROM mkt_photos WHERE id = ?", +body.id)[0] : null;
  if (!p) return { error: "unknown photo" };
  if (op === "video-key") return p.video_key ? { key: p.video_key } : { error: "no video" }; // the Worker streams it from desk-media
  if (op === "file") { if (!p.blob_id) return { error: "no file" }; const got = kit.blob.get(p.blob_id); return { binary: { bytes: got.bytes, mime: got.mime, name: got.name } }; }
  const now = kit.now();
  if (op === "tagged") { // Claude's look and the face count; answers whether the photo may go into the shared library
    const set = { ...(p.about ? {} : { about: clip(body.about, 400) }), people: Math.max(0, Math.min(99, Math.round(+body.people) || 0)), logo: body.logo ? 1 : 0, width: Math.round(+body.width) || p.width, height: Math.round(+body.height) || p.height };
    if (!p.title) set.title = clip(body.title, 160); // a title or description someone typed stays
    const tags = tagList([...(kit.parse(p.tags, []) || []), ...tagList(body.tags)]); set.tags = JSON.stringify(tags);
    kit.sql.run(`UPDATE mkt_photos SET ${Object.keys(set).map((c) => `${c} = ?`).join(", ")}, updated_at = ? WHERE id = ?`, ...Object.values(set), now, p.id);
    const q = kit.sql.all("SELECT * FROM mkt_photos WHERE id = ?", p.id)[0];
    return { usable: usable(q), ads_ok: adsOk(q), blockers: adBlockers(q), photo: forBot(kit, q) };
  }
  if (op === "done") {
    const ok = body.ok !== false, current = +body.rev === p.rev;
    kit.sql.run("UPDATE mkt_photos SET status = ?, error = ?, media_url = ?, cut_url = ?, cut_try_url = ?, in_library = ?, sync = ?, synced_at = ?, updated_at = ? WHERE id = ?",
      p.status === "removed" ? "removed" : ok ? "ready" : "failed", clip(body.error, 300) || (ok ? null : "The bot could not use this photo"),
      body.media_url === undefined ? p.media_url : clip(body.media_url, 300), body.cut_url === undefined ? p.cut_url : clip(body.cut_url, 300),
      body.cut_try_url === undefined ? p.cut_try_url : clip(body.cut_try_url, 300), body.in_library ? 1 : 0,
      current ? 0 : 1, now, now, p.id);
    if (body.poster_url !== undefined || body.duration !== undefined) kit.sql.run("UPDATE mkt_photos SET poster_url = ?, duration = ? WHERE id = ?",
      body.poster_url === undefined ? p.poster_url : clip(body.poster_url, 300), body.duration === undefined ? p.duration : Math.round((+body.duration || 0) * 10) / 10 || null, p.id);
    if (!current) wake(kit, p.entity, p.id); // changed while the bot worked: once more
    return { ok: true, again: !current };
  }
  return { error: "unknown op" };
}
