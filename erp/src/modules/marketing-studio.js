// Marketing > Studio: the reels bot's Discord cards, in the Desk (decision 134).
// The bot (pipeline/desk.py) sends each run's cards to /hooks/reels with GitHub's signed identity token; `take` files them
// as cards grouped into one thread per reel. Every button here starts exactly the bot run the Discord button starts
// (worker/src/index.js onButton), through the outbox (github.dispatch, needs GITHUB_DISPATCH_TOKEN on the Worker).
// Nothing is published or spent without a person: owners and managers act at once (their tap is the approval, as in
// Discord); anyone else's tap waits in Approvals as a "reel.step".

export const MEDIA = "https://media.reva-works.com/";
const STAGES = ["topics", "script", "voice", "storyboard", "reel", "caption", "error", "published", "scheduled", "backlink", "linkedin", "article", "guide"]; // guide: a drafted question of the guides bank (decision 314); backlink: drafts to post by hand (decision 260); linkedin: a reel's LinkedIn pack (decision 262); article: the guide made from a reel (decision 223)
const FOLLOW = ["published", "scheduled", "linkedin", "article"]; // cards about a finished reel: they join its thread (ev.reel) and leave its stage as it is
const SUPERSEDES = ["script", "voice", "reel", "guide"]; // a new card of these closes the thread's earlier open cards
const okBase = (b) => typeof b === "string" && /^https:\/\/media\.reva-works\.com\/reels\/(?:[a-z0-9_-]+\/)?\d{1,20}$/.test(b);
const okFile = (f) => typeof f === "string" && /^[\w-]+(?:\/[\w-]+)*\.(?:mp3|mp4|png|jpg|json)$/.test(f);
const runOf = (v) => { const m = String(v || "").match(/(?:^|\/)(\d{1,20})(?:\/[\w.-]+)?$/); return m ? m[1] : null; };
const sameBase = (base, run) => base.replace(/\d{1,20}$/, run);
const clip = (v, n) => String(v ?? "").slice(0, n);
const marks = (a) => a.map(() => "?").join(",") || "''";

export const STUDIO_SCHEMA = `
CREATE TABLE IF NOT EXISTS mkt_reels (id INTEGER PRIMARY KEY AUTOINCREMENT, entity TEXT NOT NULL, channel TEXT NOT NULL, thread TEXT NOT NULL, title TEXT, stage TEXT,
  run_id TEXT, reel_run TEXT, post_id INTEGER, status TEXT NOT NULL DEFAULT 'open', created_at TEXT, updated_at TEXT);
CREATE UNIQUE INDEX IF NOT EXISTS mkt_reels_thread ON mkt_reels (channel, thread);
CREATE TABLE IF NOT EXISTS mkt_reel_cards (id INTEGER PRIMARY KEY AUTOINCREMENT, entity TEXT NOT NULL, channel TEXT NOT NULL, thread TEXT NOT NULL, run_id TEXT NOT NULL,
  stage TEXT NOT NULL, seq INTEGER NOT NULL DEFAULT 0, title TEXT, base TEXT, data TEXT, inputs TEXT, state TEXT NOT NULL DEFAULT 'open', acted TEXT, created_at TEXT, updated_at TEXT);
CREATE UNIQUE INDEX IF NOT EXISTS mkt_reel_cards_one ON mkt_reel_cards (run_id, stage, seq);
CREATE INDEX IF NOT EXISTS mkt_reel_cards_thread ON mkt_reel_cards (channel, thread, id);`;

/** A script run for the team's own subject (Create > Reel): mode script with a topic and nothing to pick, revise or reuse. */
const fromBrief = (inputs) => inputs.mode === "script" && !!String(inputs.topic || "").trim() && !inputs.scout_url && !inputs.script_url && !inputs.revise_url && !inputs.resume_run_id;
/** "Sat 14 Mar 2027, 8:30 PM Dubai / 9:30 PM PK" (both clocks are fixed: Dubai UTC+4, Pakistan UTC+5, no summer time). */
export function atLabel(ts) {
  const at = (h) => new Date((ts + h * 3600) * 1000), t = (d) => `${d.getUTCHours() % 12 || 12}${d.getUTCMinutes() ? ":" + String(d.getUTCMinutes()).padStart(2, "0") : ""} ${d.getUTCHours() < 12 ? "AM" : "PM"}`;
  const dxb = at(4), pk = at(5), day = (d) => `${["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][d.getUTCDay()]} ${d.getUTCDate()} ${["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][d.getUTCMonth()]}`;
  return `${day(dxb)} ${dxb.getUTCFullYear()}, ${t(dxb)} Dubai / ${t(pk)} PK${day(pk) !== day(dxb) ? ` (${day(pk)})` : ""}`;
}
/** mkt_reels.brief (decision 169): the subject the team typed in Create, when the reel started from it. */
export const STUDIO_COLUMNS = { mkt_reels: { brief: "TEXT" }, mkt_reel_cards: { event_id: "TEXT" } }; // event_id (21 Dec): the bot's stable id for one card, so a resent or split batch is never lost or doubled

/** Which entity a bot channel belongs to: the entity whose Marketing setting "reels bot channel" names it. */
const entityFor = (kit, channel, conf) => kit.mine.find((e) => conf(kit, e).reel_channel === channel) || null;

function threadFor(kit, channel, run, inputs, ev) {
  const find = (r) => r && kit.sql.all("SELECT thread FROM mkt_reel_cards WHERE channel = ? AND run_id = ? AND thread NOT LIKE 'topics:%' LIMIT 1", channel, r)[0]?.thread;
  if (ev.stage === "topics") return `topics:${run}`;
  if (ev.stage === "guide") { const n = Math.round(+ev.n); return n >= 1 && n <= 999 ? `guide:${n}` : `guide:${run}`; } // one thread per question, whichever run drafted it
  if (FOLLOW.includes(ev.stage) && ev.reel) { const r = runOf(ev.reel); return find(r) || r || run; }
  if (FOLLOW.includes(ev.stage)) return find(run) || run;
  if (inputs.scout_url && inputs.pick !== undefined) return find(run) || run; // a picked topic starts a new reel
  for (const k of ["resume_run_id", "voice_run", "script_url", "revise_url", "prev_voice_run"]) { const r = runOf(inputs[k]); if (r && r !== run) return find(r) || r; }
  return find(run) || run;
}

/** POST /hooks/reels body: { channel, run_id, inputs, workflow, events: [{ stage, run_id, base, title?, ... }] } */
export function take(kit, body, conf) {
  const channel = clip(body.channel, 40), entity = /^[a-z0-9_-]{1,40}$/.test(channel) ? entityFor(kit, channel, conf) : null;
  if (!entity) return { ignored: "No entity has this reels bot channel (Marketing > Settings)." };
  const inputs = Object.fromEntries(Object.entries(body.inputs && typeof body.inputs === "object" ? body.inputs : {}).slice(0, 40).map(([k, v]) => [clip(k, 40), clip(v, 4000)]));
  const seen = {}, now = kit.now(); let n = 0;
  for (const ev of (Array.isArray(body.events) ? body.events : []).slice(0, 40)) {
    if (!ev || !STAGES.includes(ev.stage) || !/^\d{1,20}$/.test(String(ev.run_id)) || !okBase(ev.base)) continue;
    const run = String(ev.run_id), eid = typeof ev.id === "string" && /^[\w-]{1,64}$/.test(ev.id) ? ev.id : null, thread = threadFor(kit, channel, run, inputs, ev);
    if (eid && kit.sql.all("SELECT 1 FROM mkt_reel_cards WHERE run_id = ? AND event_id = ? LIMIT 1", run, eid).length) continue; // already filed (a resend, or a resumed run)
    // with an id the position is the next free one for this run and stage (batches of 40 no longer restart at 0 and drop the early cards)
    const seq = eid ? kit.sql.all("SELECT COALESCE(MAX(seq), -1) + 1 AS n FROM mkt_reel_cards WHERE run_id = ? AND stage = ?", run, ev.stage)[0].n : (seen[ev.stage] = (seen[ev.stage] ?? -1) + 1);
    const { stage, run_id, base, at, id: _id, ...data } = ev;
    if (stage === "reel" && /(?:^|;)\s*cover=upload:/.test(inputs.fix || "")) data.cover_upload = true; // its covers carry the owner's photo: Undo is offered
    const json = JSON.stringify(data);
    if (json.length > 120000) continue;
    const title = clip(ev.title || "", 300) || null;
    if (data.kind === "closed" && ["script", "voice"].includes(stage)) { // 20 Dec: the voice was approved and the picture run started - its card closes now, not when the storyboard lands
      kit.sql.run("UPDATE mkt_reel_cards SET state = 'done', updated_at = ? WHERE channel = ? AND thread = ? AND state = 'open' AND stage IN ('script', 'voice')", now, channel, thread);
      continue;
    }
    const before = kit.sql.all("SELECT id FROM mkt_reel_cards WHERE run_id = ? AND stage = ? AND seq = ?", run, stage, seq)[0];
    if (before) continue; // the same batch sent twice
    if (SUPERSEDES.includes(stage) || (stage === "storyboard" && data.kind === "post"))
      kit.sql.run("UPDATE mkt_reel_cards SET state = 'done', updated_at = ? WHERE channel = ? AND thread = ? AND state = 'open' AND stage NOT IN ('caption', 'published', 'scheduled')", now, channel, thread);
    if (["scheduled", "published"].includes(stage)) // decision 210: only the newest booking keeps Move / Cancel
      kit.sql.run("UPDATE mkt_reel_cards SET state = 'done', updated_at = ? WHERE channel = ? AND thread = ? AND state = 'open' AND stage = 'scheduled'", now, channel, thread);
    kit.sql.run("INSERT INTO mkt_reel_cards (entity, channel, thread, run_id, stage, seq, title, base, data, inputs, event_id, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)",
      entity, channel, thread, run, stage, seq, title, base, json, stage === "error" ? JSON.stringify({ workflow: clip(body.workflow, 80), inputs }) : null, eid, now, now);
    n++;
    if (stage === "topics") continue;
    const brief = fromBrief(inputs) ? clip(inputs.topic, 500) : null; // decision 169: a reel written straight from the team's own subject
    const reel = kit.sql.all("SELECT * FROM mkt_reels WHERE channel = ? AND thread = ?", channel, thread)[0];
    const status = stage === "published" && (data.results || []).some((r) => r && r.url) ? "published" : stage === "guide" && ["published", "skipped"].includes(data.status) ? "done" : stage === "error" ? "error" : reel?.status === "killed" ? "killed" : reel?.status === "published" ? "published" : "open";
    const show = ["caption", ...FOLLOW].includes(stage) && reel?.stage ? reel.stage : stage;
    if (reel) kit.sql.run("UPDATE mkt_reels SET title = COALESCE(?, title), stage = ?, run_id = ?, reel_run = COALESCE(?, reel_run), status = ?, brief = COALESCE(brief, ?), updated_at = ? WHERE id = ?",
      title, show, ["published", "scheduled"].includes(stage) ? reel.run_id : run, stage === "reel" ? run : null, status, brief, now, reel.id);
    else kit.sql.run("INSERT INTO mkt_reels (entity, channel, thread, title, stage, run_id, reel_run, status, brief, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)",
      entity, channel, thread, title || (brief ? clip(brief, 300) : null), show, run, stage === "reel" ? run : null, status, brief, now, now);
    if (stage === "published" && status === "published" && reel?.status !== "published") { // decision 150: WhatsApp Status has no API, so a person shares it from a phone
      const r = kit.sql.all("SELECT id, title FROM mkt_reels WHERE channel = ? AND thread = ?", channel, thread)[0];
      if (r) kit.act({ entity, kind: "task.create", title: `Put the reel "${r.title || "new reel"}" on WhatsApp Status`, dedupe: `wa-status:${r.id}`, quiet_days: 400,
        payload: { title: `Put the reel "${String(r.title || "new reel").slice(0, 120)}" on WhatsApp Status`, due: kit.today,
          notes: `On your phone: Marketing, Studio, open the reel (#/marketing/Studio?id=${r.id}), tap Share to WhatsApp Status, choose WhatsApp, then My status. The caption is copied for you. Then mark this task done.` } });
    }
    if (stage === "published" && status === "published") { // a calendar post linked to this reel is now posted
      const reelRun = String(runOf(data.reel) || ""), links = (data.results || []).filter((r) => r && r.url).map((r) => ({ platform: r.platform, url: r.url, done: true }));
      for (const p of kit.sql.all("SELECT * FROM mkt_posts WHERE entity = ? AND kind = 'reel' AND reel_id = ? AND status != 'posted'", entity, reelRun)) {
        kit.sql.run("UPDATE mkt_posts SET status = 'posted', posted_at = ?, delivery = ?, updated_at = ? WHERE id = ?", now, JSON.stringify(links), now, p.id);
        kit.log("posted", "posts", p.id, entity, { status: p.status }, { status: "posted", by: "reels bot" }, "marketing");
      }
    }
    if (stage === "script" && inputs.scout_url && inputs.pick !== undefined) { // tick the topic off on its card
      const t = kit.sql.all("SELECT * FROM mkt_reel_cards WHERE channel = ? AND run_id = ? AND stage = 'topics'", channel, runOf(inputs.scout_url))[0];
      if (t) { const acted = kit.parse(t.acted, []) || []; acted.push({ what: `pick:${inputs.pick}`, at: now, reel: thread }); kit.sql.run("UPDATE mkt_reel_cards SET acted = ? WHERE id = ?", JSON.stringify(acted), t.id); }
    }
  }
  return { taken: n, entity };
}

// ---------- reading ----------
const shape = (kit, c) => ({ ...c, data: kit.parse(c.data, {}) || {}, inputs: undefined, acted: kit.parse(c.acted, []) || [] });
/** What the bot was asked to do in the last two hours and has not answered yet (no newer card): shown as "working now". */
export function working(kit, entities, thread = null) {
  const since = new Date(Date.now() - 2 * 3600e3).toISOString(), out = [];
  for (const o of kit.sql.all(`SELECT * FROM outbox WHERE kind = 'github.dispatch' AND area = 'marketing' AND entity IN (${marks(entities)}) AND created_at >= ? ORDER BY id DESC LIMIT 30`, ...entities, since)) {
    const pay = kit.parse(o.payload, {}) || {}, inputs = pay.inputs || {}, wf = pay.workflow || "";
    let th = null, answered = false;
    if (o.ref_type === "reel-card") {
      const card = kit.sql.all("SELECT * FROM mkt_reel_cards WHERE id = ?", o.ref_id)[0];
      if (!card) continue;
      if (card.stage === "topics") { const hit = (kit.parse(card.acted, []) || []).find((a) => a.what === `pick:${inputs.pick}` && a.reel); th = hit?.reel || null; answered = !!hit; }
      else { th = card.thread; answered = wf === "set-cover.yml" ? o.status === "sent" : kit.sql.all("SELECT 1 FROM mkt_reel_cards WHERE channel = ? AND thread = ? AND id > ? AND created_at >= ? LIMIT 1", card.channel, card.thread, card.id, o.created_at).length > 0; }
    } else if (fromBrief(inputs)) { // Create > Reel: answered once a reel with this brief exists (its script card, or the error)
      answered = kit.sql.all("SELECT 1 FROM mkt_reels WHERE entity = ? AND brief = ? AND created_at >= ? LIMIT 1", o.entity, clip(inputs.topic, 500), o.created_at).length > 0;
    } else if (inputs.mode === "scout") answered = kit.sql.all("SELECT 1 FROM mkt_reel_cards WHERE stage = 'topics' AND entity = ? AND created_at >= ? LIMIT 1", o.entity, o.created_at).length > 0;
    else continue;
    if (answered || (thread && th !== thread)) continue;
    const reel = th && kit.sql.all("SELECT id FROM mkt_reels WHERE channel = ? AND thread = ?", inputs.channel || "", th)[0];
    out.push({ id: o.id, entity: o.entity, label: String(o.title || "").replace(/^Reels bot: /, ""), at: o.created_at, status: o.status, error: o.error || null, workflow: wf, reel_id: reel?.id || null });
  }
  return out;
}

export function listReels(kit) {
  const sc = kit.scope;
  return { working: working(kit, sc), reels: kit.sql.all(`SELECT * FROM mkt_reels WHERE entity IN (${marks(sc)}) ORDER BY updated_at DESC, id DESC LIMIT 120`, ...sc),
    topics: kit.sql.all(`SELECT * FROM mkt_reel_cards WHERE stage = 'topics' AND entity IN (${marks(sc)}) ORDER BY id DESC LIMIT 3`, ...sc).map((c) => shape(kit, c)) };
}
export function oneReel(kit, id) {
  const reel = kit.sql.all(`SELECT * FROM mkt_reels WHERE id = ? AND entity IN (${marks(kit.mine)})`, +id, ...kit.mine)[0] || kit.fail(404, "That reel is not in the studio");
  const cards = kit.sql.all("SELECT * FROM mkt_reel_cards WHERE channel = ? AND thread = ? ORDER BY id", reel.channel, reel.thread).map((c) => shape(kit, c));
  // the storyboard as it stands: the first board's shots, each replaced by its latest change (whose still is in that run's folder)
  let board = null;
  for (const c of cards.filter((x) => x.stage === "storyboard")) {
    if (c.data.kind === "post" || !board) board = { card_id: c.id, board: c.data.board || c.run_id, base: c.base, state: c.state, shots: {}, messages: [] };
    for (const s of c.data.shots || []) board.shots[s.i] = { ...board.shots[s.i], ...s, still: s.still ? `${c.base}/${s.still}` : board.shots[s.i]?.still || "",
      clip: s.clip ? `${c.base}/${s.clip}` : s.still ? "" : board.shots[s.i]?.clip || "", // a video shot's moving preview (16 Dec)
      sheet: s.sheet ? `${c.base}/${s.sheet}` : s.still ? "" : board.shots[s.i]?.sheet || "", alts: s.sheet ? s.alts || [] : s.still ? [] : board.shots[s.i]?.alts || [] }; // decision 272: other real pictures
    board.messages = c.data.message ? [c.data.message] : []; // only the latest change's answer (an old "could not" note must not linger)
  }
  if (board) board.shots = Object.values(board.shots).sort((a, b) => a.n - b.n);
  return { reel, cards, board, working: working(kit, [reel.entity], reel.thread) };
}

// ---------- acting ----------
const PHOTO_MIMES = ["image/jpeg", "image/png", "image/webp"];
/** An uploaded picture for "Upload my photo" (Studio, 15 Dec): JPG, PNG or WebP, uploaded by someone in the Desk. */
function photoBlob(kit, id) {
  const meta = kit.blob.meta(Math.round(+id)) || kit.fail(400, "Upload the photo first");
  if (!PHOTO_MIMES.includes(meta.mime)) kit.fail(400, "Photos must be JPG, PNG or WebP");
  return meta;
}
/** The uploaded photo in Marketing > Library as the uploader's own photo (rights "own", source "studio"), so the library
 *  sync tags it and later reels can find it; the same upload pressed twice is one library photo. Returns its id. */
export function libraryPhoto(kit, card, blobId, line) {
  const had = kit.sql.all("SELECT id FROM mkt_photos WHERE blob_id = ? AND status != 'removed' LIMIT 1", blobId)[0];
  if (had) return had.id;
  const meta = kit.blob.meta(blobId), now = kit.now();
  kit.sql.run(`INSERT INTO mkt_photos (entity, title, tags, notes, rights, blob_id, source, cutout, added_by, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
    card.entity, null, "[]", clip(`Uploaded in Studio for the reel "${card.title || ""}"${line ? `, under the line: ${line}` : ""}`, 1000), "own", meta.id, "studio", 0, meta.created_by ?? kit.user.id, now, now);
  const id = kit.sql.all("SELECT last_insert_rowid() AS id")[0].id;
  kit.log("create", "photos", id, card.entity, null, { rights: "own", source: "studio" }, "marketing");
  if (!kit.sql.all("SELECT 1 FROM outbox WHERE kind = 'github.dispatch' AND status = 'queued' AND ref_type = 'photo' LIMIT 1").length)
    kit.outbox.add("github.dispatch", { entity: card.entity, title: "Photo library: tag, cut out and share", area: "marketing", ref_type: "photo", ref_id: id, payload: { workflow: "library-sync.yml", inputs: {} } });
  return id;
}

/** "Upload photo or video" (16 Dec): a video the Worker already streamed into desk-media (Library's video route, decision 165)
 *  goes into Marketing > Library the same way, as the uploader's own (rights "own", source "studio"); the library sync
 *  prepares it like any library video. The same upload pressed twice is one library video. Returns its id. */
export function libraryVideo(kit, card, key, line) {
  const v = kit.sql.all("SELECT * FROM mkt_video_in WHERE key = ?", String(key || ""))[0] || kit.fail(400, "Upload the video first");
  if (v.photo_id && kit.sql.all("SELECT 1 FROM mkt_photos WHERE id = ? AND status != 'removed'", v.photo_id).length) return v.photo_id;
  const now = kit.now();
  kit.sql.run(`INSERT INTO mkt_photos (entity, title, tags, notes, rights, source, cutout, added_by, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)`,
    card.entity, null, "[]", clip(`Uploaded in Studio for the reel "${card.title || ""}"${line ? `, under the line: ${line}` : ""}`, 1000), "own", "studio", 0, v.created_by ?? kit.user.id, now, now);
  const id = kit.sql.all("SELECT last_insert_rowid() AS id")[0].id;
  kit.sql.run("UPDATE mkt_photos SET kind = 'video', video_key = ? WHERE id = ?", v.key, id);
  kit.sql.run("UPDATE mkt_video_in SET photo_id = ? WHERE key = ?", id, v.key);
  kit.log("create", "photos", id, card.entity, null, { rights: "own", source: "studio", kind: "video" }, "marketing");
  if (!kit.sql.all("SELECT 1 FROM outbox WHERE kind = 'github.dispatch' AND status = 'queued' AND ref_type = 'photo' LIMIT 1").length)
    kit.outbox.add("github.dispatch", { entity: card.entity, title: "Photo library: tag, cut out and share", area: "marketing", ref_type: "photo", ref_id: id, payload: { workflow: "library-sync.yml", inputs: {} } });
  return id;
}
/** Whether shot i of this reel's storyboard is of a type (from the board cards as they stand). */
function shotIs(kit, card, i, type) {
  let t = null;
  for (const c of kit.sql.all("SELECT data FROM mkt_reel_cards WHERE channel = ? AND thread = ? AND stage = 'storyboard' ORDER BY id", card.channel, card.thread))
    for (const s of (kit.parse(c.data, {}) || {}).shots || []) if (s.i === i) t = s.cover ? "cover" : s.type;
  return t === type;
}
const videoKey = (kit, key) => { const k = String(key || "");
  if (!/^library-video\/[0-9a-f-]{36}\.(mp4|mov|webm)$/.test(k) || !kit.sql.all("SELECT 1 FROM mkt_video_in WHERE key = ?", k).length) kit.fail(400, "Upload the video first");
  return k; };

/** "Record a website" (decision 232): a public http(s) page only; the bot checks it again before it opens it. */
export function recordUrl(kit, v) {
  let u = String(v ?? "").trim();
  if (u && !/^https?:\/\//i.test(u)) u = `https://${u}`;
  let p = null; try { p = new URL(u); } catch { /* below */ }
  const host = p ? p.hostname.toLowerCase() : "";
  if (!p || !/^https?:$/.test(p.protocol) || !host.includes(".") || u.length > 1000 || /\s/.test(u) || p.username || p.password) kit.fail(400, "Paste the full link of the page, e.g. https://www.difc.ae/business");
  if (host === "localhost" || /\.(local|internal|localhost)$/.test(host) || /^\[|^(10|127|0)\.|^192\.168\.|^169\.254\.|^172\.(1[6-9]|2\d|3[01])\./.test(host)) kit.fail(400, "That is not a public website");
  return p.href;
}
const hostOf = (u) => { try { return new URL(u).hostname.replace(/^www\./, ""); } catch { return "the page"; } };

/** What each button starts: { workflow, inputs, note? (credits), close? } or { local } for Desk-only marks. */
export function plan(kit, card, action, args, channel) {
  const d = kit.parse(card.data, {}) || {}, rid = card.run_id, media = (f) => `${card.base}/${f}`, mk = (inputs) => ({ workflow: "make-reel.yml", inputs: { ...inputs, channel } });
  const want = (stages) => stages.includes(card.stage) || kit.fail(400, "That button does not belong to this card");
  switch (action) {
    case "pick": { want(["topics"]); const i = Math.round(+args.i); if (!(i >= 0 && i < (d.topics || []).length)) kit.fail(400, "Pick one of the topics");
      return { ...mk({ mode: "script", scout_url: media("scout.json"), pick: String(i) }), label: `Picked: ${d.topics[i].title}`, mark: `pick:${i}` }; }
    case "drop": { want(["topics"]); const i = Math.round(+args.i); if (!(i >= 0 && i < (d.topics || []).length)) kit.fail(400, "Choose one of the topics");
      return { local: true, label: `Removed: ${d.topics[i].title}`, mark: `drop:${i}` }; } // decision 162: a topic idea the team does not want
    case "approve": want(["script"]); return { ...mk({ mode: "voice", script_url: media("script.json") }), label: "Script approved: voice preview", note: "Spends about 800 ElevenLabs voice credits.", close: true };
    case "revise": { want(["script", "voice"]); const why = ["hook", "long", "facts", "polish"].includes(args.why) ? args.why : kit.fail(400, "Choose what to change");
      return { ...mk({ mode: "script", revise_url: media("script.json"), feedback: why }), label: `Rewrite: ${{ hook: "weak hook", long: "too long", facts: "check facts", polish: "polish" }[why]}`, close: true }; }
    case "edit": { want(["script"]); const narration = String(args.narration || "").replace(/\s+/g, " ").trim().slice(0, 4000);
      if (narration.length < 20) kit.fail(400, "That script is empty");
      return { ...mk({ mode: "script", script_url: media("script.json"), edits: JSON.stringify({ narration }) }), label: "Exact words: new script card", close: true }; }
    case "hook": { want(["script"]); const n = Number(args.i); // decision 239: another of the card's hook options becomes the spoken opening (no credits)
      if (!Number.isInteger(n) || n < 1 || n > Math.min(4, (d.hook_options || []).length - 1)) kit.fail(400, "Pick one of this script's hook options");
      return { ...mk({ mode: "script", script_url: media("script.json"), edits: JSON.stringify({ hook: n }) }), label: `Hook ${n + 1}: new script card`, close: true }; }
    case "voice-ok": { want(["voice"]); const run = args.prev && /^\d{1,20}$/.test(String(d.prev || "")) ? String(d.prev) : rid, base = sameBase(card.base, run);
      return { ...mk({ mode: "full", script_url: `${base}/script.json`, voice_run: run, ...(d.storyboard ? { board: "make" } : {}) }),
        label: run === rid ? "Voice approved: pictures" : "Previous take chosen: pictures", note: "Makes the pictures (AI pictures use image credits).", close: true }; }
    case "retake": { want(["voice"]); const style = ["energy", "calm", "same"].includes(args.style) ? args.style : "same", keep = args.music !== "new";
      return { ...mk({ mode: "voice", script_url: media("script.json"), voice_style: style, ...(keep ? { music_run: rid } : {}), prev_voice_run: rid }),
        label: `New take: ${{ energy: "more energy", calm: "calmer", same: "fresh take" }[style]}${keep ? "" : " and new music"}`, note: keep ? "About 600 voice credits." : "About 1,100 voice credits (voice and music).", close: true }; }
    case "shot": { want(["storyboard"]); const i = Math.round(+args.i), kind = { redo: "redo", comment: "comment", photo: "photo", nohero: "nohero", ban: "ban", upload: "upload", undo: "undo", record: "record", pick: "pick" }[args.do];
      if (!(i >= 0) || !kind) kit.fail(400, "Choose a shot and a change");
      if (kind === "record") { const url = recordUrl(kit, args.url), focus = clip(String(args.focus || "").replace(/\s+/g, " ").trim(), 200) || "", tap = clip(String(args.tap || "").replace(/\s+/g, " ").trim(), 80) || ""; // decisions 232, 234
        if (shotIs(kit, card, i, "cover")) kit.fail(400, "The cover takes a photo, not a website recording");
        return { ...mk({ mode: "full", resume_run_id: String(d.board || rid), board: `shot:${i}:record`, feedback: JSON.stringify({ record_url: url, ...(focus ? { focus } : {}), ...(tap ? { tap } : {}) }) }),
          label: `Shot ${args.n || i + 1}: record ${hostOf(url)}`, note: "No credits. The bot opens the page on a phone, scrolls it like a person for the length of this shot, and saves the recording in Marketing, Library. A page behind a sign-in or a robot check is not recorded.", mark: `shot:${i}` }; }
      if (kind === "upload" && args.video_key) { const key = videoKey(kit, args.video_key); // 16 Dec: the owner's own video, fitted to the shot, kept in the Library
        if (shotIs(kit, card, i, "cover")) kit.fail(400, "The cover takes a photo, not a video");
        return { ...mk({ mode: "full", resume_run_id: String(d.board || rid), board: `shot:${i}:upload` }), upload: { video: key, line: clip(args.line, 200) },
          label: `Shot ${args.n || i + 1}: your video`, note: "No credits. The video plays muted under the voice, cut to this shot. It is also saved in Marketing, Library.", mark: `shot:${i}` }; }
      if (kind === "upload") { const blob = photoBlob(kit, args.blob_id); // 15 Dec: the owner's own photo on this one shot, kept in the Library for later reels
        return { ...mk({ mode: "full", resume_run_id: String(d.board || rid), board: `shot:${i}:upload` }), upload: { blob: blob.id, line: clip(args.line, 200) },
          label: `Shot ${args.n || i + 1}: your photo`, note: "No credits. Your photo is also saved in Marketing, Library.", mark: `shot:${i}` }; }
      if (kind === "pick") { const k = Math.round(+args.k); if (!(k >= 1 && k <= 10)) kit.fail(400, "Choose one of the pictures on the sheet"); // decision 272
        return { ...mk({ mode: "full", resume_run_id: String(d.board || rid), board: `shot:${i}:pick`, feedback: String(k) }), label: `Shot ${args.n || i + 1}: picture ${k} from the sheet`, note: "No credits.", mark: `shot:${i}` }; }
      if (kind === "undo") return { ...mk({ mode: "full", resume_run_id: String(d.board || rid), board: `shot:${i}:undo` }), label: `Shot ${args.n || i + 1}: back to the previous picture`, note: "No credits.", mark: `shot:${i}` };
      const text = String(args.text || "").replace(/\s*[\n;]+\s*/g, " ").trim().slice(0, 400);
      if (["comment", "photo", "ban"].includes(kind) && !text) kit.fail(400, { photo: "Give the search words for the real photo", ban: "Say which picture and why" }[kind] || "Say what should change");
      const board = String(d.board || rid);
      let issue = ""; // Redo fixes what the checker found (decision 167): the shot's latest checker note goes with it
      if (kind === "redo") for (const c of kit.sql.all("SELECT data FROM mkt_reel_cards WHERE channel = ? AND thread = ? AND stage = 'storyboard' ORDER BY id", card.channel, card.thread))
        for (const s of (kit.parse(c.data, {}) || {}).shots || []) if (s.i === i) issue = String(s.note || "").slice(0, 400);
      return { ...mk({ mode: "full", resume_run_id: board, board: `shot:${i}:${kind}`, ...(text ? { feedback: text } : issue ? { feedback: issue } : {}) }), label: `Shot ${args.n || i + 1}: ${{ redo: "new attempt", comment: "change", photo: "real photo", nohero: "no cut-out", ban: "picture banned" }[kind]}${text ? ` (${text})` : ""}`,
        note: kind === "ban" ? "The picture is never used again; a new one replaces it (an AI picture uses image credits)."
          : kind === "photo" || kind === "nohero" ? "" : "A new AI picture uses image credits.", mark: `shot:${i}` }; }
    case "keep": want(["storyboard"]); return { local: true, label: `Shot ${args.n || +args.i + 1}: kept`, mark: `keep:${Math.round(+args.i)}` };
    case "render": want(["storyboard"]); return { ...mk({ mode: "full", resume_run_id: String(d.board || rid), board: "render" }), label: "Render the video", close: true };
    case "cover": { want(["reel"]); const c = String(args.c || ""); if (!(d.covers || []).includes(c)) kit.fail(400, "Choose one of the covers");
      return { workflow: "set-cover.yml", inputs: { run_id: rid, choice: c, channel }, label: `Cover ${c.toUpperCase()} chosen`, mark: `cover:${c}` }; }
    case "publish": { want(["reel", "published", "scheduled"]); const run = card.stage === "reel" ? rid : String(runOf(d.reel) || ""), when = String(args.when || "now");
      if (!/^\d{1,20}$/.test(run)) kit.fail(400, "No reel to publish");
      const exact = /^at:\d{9,11}$/.test(when); // decision 210: an exact time, UTC seconds, 10 minutes to 365 days ahead
      if (exact) { const ts = +when.slice(3), now = Date.parse(kit.now()) / 1000 || Date.now() / 1000;
        if (ts < now + 600) kit.fail(400, "Choose a time at least 10 minutes from now");
        if (ts > now + 365 * 86400) kit.fail(400, "Choose a time within the next 365 days");
        return { workflow: "publish.yml", inputs: { run_id: run, when, channel }, label: `Book for ${atLabel(ts)}`, close: card.stage !== "reel" }; }
      const slots = card.stage === "reel" ? d.slots : (kit.parse(kit.sql.all("SELECT data FROM mkt_reel_cards WHERE run_id = ? AND stage = 'reel'", run)[0]?.data, {}) || {}).slots;
      if (when !== "now" && !Object.keys(slots || {}).includes(when)) kit.fail(400, "Choose now or one of the posting slots");
      return { workflow: "publish.yml", inputs: { run_id: run, when, channel }, label: when === "now" ? "Publish now" : `Publish at the ${when.replace(/_/g, " ")} slot`, close: card.stage !== "reel" }; }
    case "unschedule": { want(["scheduled"]); const run = String(runOf(d.reel) || "");
      if (!/^\d{1,20}$/.test(run) || d.cancelled) kit.fail(400, "Nothing booked to cancel");
      return { workflow: "publish.yml", inputs: { run_id: run, when: "cancel", channel }, label: "Taken off the schedule", close: true }; }
    case "cover-photo": { want(["reel"]); const blob = photoBlob(kit, args.blob_id); // 15 Dec: the owner's photo behind the words of both covers; the video is made again (no credits)
      return { ...mk({ mode: "full", resume_run_id: rid, fix: "cover=upload:PHOTO" }), upload: { blob: blob.id, line: clip(card.title || "", 200) },
        label: "Covers: your photo behind the words", note: "No credits. The video and both covers are made again (about 10 minutes). Your photo is also saved in Marketing, Library." }; }
    case "cover-undo": want(["reel"]); if (!d.cover_upload) kit.fail(400, "These covers have no photo of yours to take off");
      return { ...mk({ mode: "full", resume_run_id: rid, fix: "cover=undo:" }), label: "Covers: back to the backdrop before your photo", note: "No credits. The video and both covers are made again (about 10 minutes)." };
    case "redo": want(["reel"]); return { ...mk({ mode: "full", script_url: media("script.json"), voice_run: rid }), label: "New pictures (same voice and music)", note: "Uses image credits.", close: true };
    // ---- question guides bank (decision 314): guide-bank.yml does the site work; Make reel is the voice preview of the stored script
    case "guide-publish": case "guide-reviewed": case "guide-skip": case "guide-change": {
      want(["guide"]); const n = Math.round(+d.n); if (!(n >= 1 && n <= 999)) kit.fail(400, "This card has no question number");
      if (["published", "skipped"].includes(d.status)) kit.fail(409, d.status === "published" ? "This guide is already on the website" : "This question was skipped");
      if (action === "guide-publish" && d.specialist) kit.fail(400, `A specialist topic goes live only after ${d.reviewer || "the reviewer"} has read it: use Reviewed`);
      const gb = (inputs) => ({ workflow: "guide-bank.yml", inputs: { channel, items: String(n), ...inputs } });
      if (action === "guide-change") { const fb = String(args.text || "").replace(/\s+/g, " ").trim().slice(0, 1000); if (!fb) kit.fail(400, "Say what should change");
        return { ...gb({ mode: "change", feedback: fb }), label: `Guide #${n}: change (${clip(fb, 80)})`, note: "No credits. A new draft arrives in about 30 minutes; the reel script is kept.", close: true }; }
      if (action === "guide-skip") return { ...gb({ mode: "skip" }), label: `Guide #${n}: skipped`, close: true };
      return { ...gb({ mode: action === "guide-reviewed" ? "reviewed" : "publish" }), label: action === "guide-reviewed" ? `Guide #${n}: reviewed by ${d.reviewer || "the reviewer"}, publish` : `Guide #${n}: publish`,
        note: "The guide goes on the live website in about 5 minutes.", close: true }; }
    case "guide-reel": { want(["guide"]); const u = String(d.script_url || "");
      if (!/^https:\/\/media\.reva-works\.com\/state\/(?:[a-z0-9_-]+\/)?guide-bank\/\d{3}\/script\.json$/.test(u)) kit.fail(400, "This question has no reel script yet");
      return { ...mk({ mode: "voice", script_url: u }), label: `Guide #${Math.round(+d.n)}: make the reel`, note: "Spends about 800 ElevenLabs voice credits (the voice preview with its music). The reel then goes through the usual steps.", mark: "reel" }; }
    case "posted": want(["backlink", "linkedin"]); return { local: true, label: "Posted by hand", close: true }; // decision 260: the bot never posts these
    case "skip": want(["backlink"]); return { local: true, label: "Skipped", close: true };
    case "kill": want(["reel", "voice", "script", "storyboard"]); return { local: true, label: "Killed", kill: true, close: true };
    case "retry": { want(["error"]); const saved = kit.parse(card.inputs, {}) || {},
        // older cards saved booleans as "True"/"False", which GitHub refuses (422): send "true"/"false"
        inputs = Object.fromEntries(Object.entries(saved.inputs || {}).map(([k, v]) => [k, /^(true|false)$/i.test(String(v)) ? String(v).toLowerCase() : v]));
      if (!Object.keys(inputs).length) kit.fail(409, "This run's settings were not sent with the card. Retry it from Discord.");
      if (/publish/i.test(saved.workflow || "")) return { workflow: "publish.yml", inputs: { ...inputs, channel }, label: "Retry the publishing run", close: true };
      return { ...mk(inputs), label: "Retry on the latest code", close: true }; }
    default: kit.fail(400, "Unknown button");
  }
}

/** Do it: queue the bot run (or the Desk-only mark) and write it on the card. Returns what happened. */
export function perform(kit, cardId, action, args) {
  const card = kit.sql.all(`SELECT * FROM mkt_reel_cards WHERE id = ? AND entity IN (${marks(kit.mine)})`, +cardId, ...kit.mine)[0] || kit.fail(404, "That card is gone");
  if (card.state !== "open" && action !== "scout" && !["cover", "publish", "unschedule"].includes(action)) kit.fail(409, "This card has moved on: use the newest card of the reel");
  if (action !== "scout" && action !== "unschedule" && kit.sql.all("SELECT 1 FROM mkt_reels WHERE channel = ? AND thread = ? AND status = 'killed'", card.channel, card.thread).length)
    kit.fail(409, "This reel was killed: it cannot be published or remade from here. Start a new reel instead."); // (taking a booking off the schedule is still allowed)
  const p = plan(kit, card, action, args || {}, card.channel), now = kit.now();
  let outbox = null;
  if (p.upload?.video) p.inputs.feedback = JSON.stringify({ desk_video: libraryVideo(kit, card, p.upload.video, p.upload.line) });
  else if (p.upload) { const id = libraryPhoto(kit, card, p.upload.blob, p.upload.line);
    if (p.inputs.board) p.inputs.feedback = JSON.stringify({ desk_photo: id }); else p.inputs.fix = p.inputs.fix.replace("PHOTO", String(id)); }
  if (!p.local) outbox = kit.outbox.add("github.dispatch", { entity: card.entity, title: `Reels bot: ${p.label}`, area: "marketing", ref_type: "reel-card", ref_id: card.id, payload: { workflow: p.workflow, inputs: p.inputs } });
  const acted = kit.parse(card.acted, []) || []; acted.push({ what: p.mark || action, label: p.label, by: kit.user.id, at: now, outbox });
  kit.sql.run("UPDATE mkt_reel_cards SET acted = ?, state = ?, updated_at = ? WHERE id = ?", JSON.stringify(acted), p.close ? "done" : card.state, now, card.id);
  if (p.close && card.stage === "storyboard") kit.sql.run("UPDATE mkt_reel_cards SET state = 'done', updated_at = ? WHERE channel = ? AND thread = ? AND stage = 'storyboard'", now, card.channel, card.thread);
  if (card.stage === "backlink" && p.close && !kit.sql.all("SELECT 1 FROM mkt_reel_cards WHERE channel = ? AND thread = ? AND stage = 'backlink' AND state = 'open' LIMIT 1", card.channel, card.thread).length)
    kit.sql.run("UPDATE mkt_reels SET status = 'done', updated_at = ? WHERE channel = ? AND thread = ?", now, card.channel, card.thread); // every draft of the day handled
  if (p.kill) kit.sql.run("UPDATE mkt_reels SET status = 'killed', updated_at = ? WHERE channel = ? AND thread = ?", now, card.channel, card.thread);
  kit.log("reel-step", "reel-cards", card.id, card.entity, null, { action, label: p.label, outbox }, "marketing");
  return { card_id: card.id, label: p.label, outbox, note: p.note || null };
}

/** The approval text for someone who may not act at once. */
export function proposal(kit, cardId, action, args) {
  const card = kit.sql.all(`SELECT * FROM mkt_reel_cards WHERE id = ? AND entity IN (${marks(kit.mine)})`, +cardId, ...kit.mine)[0] || kit.fail(404, "That card is gone");
  const p = plan(kit, card, action, args || {}, card.channel);
  return { entity: card.entity, kind: "reel.step", title: `Reels bot: ${p.label}${card.title ? ` (${card.title})` : ""}`.slice(0, 300),
    body: `${p.local ? "A mark on the studio card." : `Starts the reels bot (${p.workflow}).`}${p.note ? " " + p.note : ""}`, payload: { card_id: card.id, action, args: args || {} },
    dedupe: `reel.step:${card.id}:${action}:${JSON.stringify(args || {}).slice(0, 200)}` };
}

/** Find new topics (no card): the bot's Scout for this entity's channel. */
export const scoutPlan = (channel, focus) => ({ workflow: "make-reel.yml", inputs: { mode: "scout", channel, ...(focus ? { focus: clip(focus, 120) } : {}) }, label: focus ? `Find topics: ${clip(focus, 60)}` : "Find new topics" });

/** Create > Reel (decision 169): the bot writes and fact-checks a script for exactly this subject, skipping the Scout.
 *  No voice credits: those are spent only when the script card is approved. */
export const createPlan = (channel, brief) => ({ workflow: "make-reel.yml", inputs: { mode: "script", channel, topic: clip(brief, 500) }, label: `Write a reel: ${clip(brief, 60)}` });
