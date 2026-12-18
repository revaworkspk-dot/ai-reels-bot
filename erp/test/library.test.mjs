// Marketing > Library: photos in, the light rights rule, the sync bot's hook, and the Worker's Find search.
import test from "node:test";
import assert from "node:assert/strict";
import { world } from "./helper.mjs";
import { handleHook } from "../src/core.js";
import { licenceOk, blockers } from "../src/modules/marketing-library.js";
import { findPhotos } from "../src/photofind.js";

const JPG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 0xff, 0xd9]);
const setup = () => {
  const w = world(), hook = (body) => handleHook(w.sql, "library", body, w.opts);
  const upload = (user, name = "gate.jpg", mime = "image/jpeg") => w.call(user, "POST", "upload", undefined, undefined, { bytes: JPG, mime, filename: name }).blob;
  const runs = () => w.sql.all("SELECT * FROM outbox WHERE kind = 'github.dispatch' AND ref_type = 'photo'").map((o) => ({ ...JSON.parse(o.payload), status: o.status }));
  return { ...w, hook, upload, runs };
};

test("licences that allow ads and edits only", () => {
  for (const ok of ["CC BY-SA 4.0", "CC BY 2.0", "CC0", "Public domain", "CC-BY-SA-3.0", "cc by", "Public domain mark", "PD-US"]) assert.ok(licenceOk(ok), ok);
  for (const no of ["CC BY-NC 2.0", "CC BY-ND 4.0", "CC BY-NC-SA 3.0", "All rights reserved", "", "GFDL"]) assert.ok(!licenceOk(no), no);
});

test("an upload waits for the bot, which tags it; the rights rule decides what goes to ads and reels", () => {
  const { owner, call, hook, upload, runs } = setup();
  const blob = upload(owner);
  const p = call(owner, "POST", "marketing-library", { entity: "shortlist", blob_id: blob.id, rights: "own", cutout: true }).photo;
  assert.equal(p.status, "new"); assert.equal(p.usable, false); assert.match(p.blockers.join(), /AI check/);
  assert.equal(p.view, `/api/marketing-library/${p.id}/file`);
  assert.deepEqual(runs(), [{ workflow: "library-sync.yml", inputs: {}, status: "queued" }]);
  call(owner, "POST", "marketing-library", { entity: "atc", file_url: "https://upload.wikimedia.org/a/b/Gate.jpg", rights: "free", licence: "CC BY-SA 4.0", credit: "A. Photographer" });
  assert.equal(runs().length, 1, "one waiting run is enough");

  // the bot: what waits, the file, the AI look, then done
  const pending = hook({ op: "pending" }).data.photos;
  assert.equal(pending.length, 2); assert.equal(pending[0].has_file, true); assert.equal(pending[0].cutout, true); assert.equal(pending[0].tagged, false);
  const file = hook({ op: "file", id: p.id });
  assert.deepEqual([...file.binary.bytes], [...JPG]); assert.equal(file.binary.mime, "image/jpeg");
  let t = hook({ op: "tagged", id: p.id, title: "The Gate, DIFC", tags: ["difc", "gate building"], about: "The Gate building at dusk", people: 0, logo: false, width: 3000, height: 2000 }).data;
  assert.equal(t.usable, true);
  hook({ op: "done", id: p.id, rev: pending[0].rev, media_url: "https://media.reva-works.com/library/shared/photo/lib-1.jpg", cut_url: "https://media.reva-works.com/library/shared/photo/lib-1-cut.png", in_library: true });
  let got = call(owner, "GET", `marketing-library/${p.id}`).photo;
  assert.equal(got.status, "ready"); assert.equal(got.title, "The Gate, DIFC"); assert.deepEqual(got.tags, ["difc", "gate building"]); assert.equal(got.in_library, 1);
  assert.equal(got.view, "https://media.reva-works.com/library/shared/photo/lib-1.jpg");
  assert.equal(hook({ op: "pending" }).data.photos.length, 1);

  // people in the photo: out until an owner or manager confirms
  const second = hook({ op: "pending" }).data.photos[0];
  t = hook({ op: "tagged", id: second.id, title: "ignored: a title came with it?", tags: ["street"], people: 2, logo: false }).data;
  assert.equal(t.usable, false); assert.match(t.blockers.join(), /2 identifiable people/);
  call(owner, "POST", `marketing-library/${second.id}/clear`, { confirm: true });
  assert.equal(call(owner, "GET", `marketing-library/${second.id}`).photo.usable, true);
  // changing whose photo it is asks for the confirmation again
  call(owner, "PATCH", `marketing-library/${second.id}`, { rights: "own" });
  got = call(owner, "GET", `marketing-library/${second.id}`).photo;
  assert.equal(got.cleared, 0); assert.equal(got.usable, false);

  // a change while the bot works: the bot's answer does not close it
  hook({ op: "done", id: second.id, rev: second.rev, in_library: false });
  assert.equal(call(owner, "GET", `marketing-library/${second.id}`).photo.sync, 1);

  // list filters
  assert.equal(call(owner, "GET", "marketing-library", undefined, { show: "usable" }).photos.length, 1);
  assert.equal(call(owner, "GET", "marketing-library", undefined, { q: "gate" }).photos.length, 2);
  assert.equal(call(owner, "GET", "marketing-library", undefined, { entity: "atc" }).photos.length, 1);

  // removing it sends it to the bot once more (to take it out of the shared library), and hides it
  call(owner, "DELETE", `marketing-library/${p.id}`);
  assert.equal(call(owner, "GET", "marketing-library").photos.length, 1);
  const gone = hook({ op: "pending" }).data.photos.find((x) => x.id === p.id);
  assert.equal(gone.removed, true); assert.equal(gone.usable, false);
});

test("the rights rule, and who may do what", () => {
  const { owner, call, refuses, person, upload } = setup();
  assert.deepEqual(blockers({ rights: "unknown", people: 0, status: "ready" }), ["Source unknown: kept for drafts and mock-ups only"]);
  assert.deepEqual(blockers({ rights: "free", licence: "CC0", people: 0, status: "ready" }), []);
  assert.match(blockers({ rights: "free", licence: "CC BY 4.0", people: 0, status: "ready" }).join(), /credit/);
  assert.deepEqual(blockers({ rights: "own", people: 0, logo: 1, cleared: 1, status: "ready" }), []);
  refuses(400, () => call(owner, "POST", "marketing-library", { file_url: "https://x.example/p.jpg", rights: "free", licence: "CC BY-NC 2.0" }));
  refuses(400, () => call(owner, "POST", "marketing-library", { file_url: "https://x.example/p.jpg", rights: "bought" }));
  refuses(400, () => call(owner, "POST", "marketing-library", { file_url: "http://x.example/p.jpg" }));
  refuses(400, () => call(owner, "POST", "marketing-library", {}));
  const ok = call(owner, "POST", "marketing-library", { file_url: "https://x.example/p.jpg" }).photo;
  assert.equal(ok.rights, "unknown");
  refuses(409, () => call(owner, "POST", "marketing-library", { file_url: "https://x.example/p.jpg" }));

  // someone else's file (say a passport in the vault) cannot be pulled in as a "photo"
  const sara = person("Sara", { areas: "marketing" });
  const hers = upload(owner, "passport.jpg");
  refuses(403, () => call(sara, "POST", "marketing-library", { blob_id: hers.id, rights: "own" }));
  refuses(400, () => call(owner, "POST", "marketing-library", { blob_id: upload(owner, "doc.pdf", "application/pdf").id, rights: "own" }));
  const mine = call(sara, "POST", "marketing-library", { blob_id: upload(sara).id, rights: "own" }).photo;
  refuses(409, () => call(owner, "POST", `marketing-library/${mine.id}/clear`, { confirm: true })); // nothing to confirm yet
  refuses(403, () => call(sara, "POST", `marketing-library/${ok.id}/clear`, { confirm: true }));
  refuses(403, () => call(sara, "DELETE", `marketing-library/${ok.id}`)); // only her own, or an owner or manager
  call(sara, "DELETE", `marketing-library/${mine.id}`);
});

test("Find: Commons and Openverse, ad-safe licences only, one source failing does not stop the other", async () => {
  const fake = async (url) => {
    const u = String(url);
    if (u.includes("commons.wikimedia.org")) return { ok: true, json: async () => ({ query: { pages: {
      1: { index: 1, title: "File:The Gate DIFC.jpg", imageinfo: [{ url: "https://upload.wikimedia.org/g.jpg", thumburl: "https://upload.wikimedia.org/t.jpg", descriptionurl: "https://commons.wikimedia.org/wiki/File:The_Gate_DIFC.jpg", width: 4000, height: 3000,
        extmetadata: { LicenseShortName: { value: "CC BY-SA 4.0" }, Artist: { value: '<a href="x">Jane &amp; Co</a>' } } }] },
      2: { index: 2, title: "File:NC.jpg", imageinfo: [{ url: "https://upload.wikimedia.org/n.jpg", width: 4000, height: 3000, extmetadata: { LicenseShortName: { value: "CC BY-NC 2.0" } } }] },
      3: { index: 3, title: "File:Small.jpg", imageinfo: [{ url: "https://upload.wikimedia.org/s.jpg", width: 300, height: 200, extmetadata: { LicenseShortName: { value: "CC0" } } }] } } } }) };
    return { ok: false, status: 429 };
  };
  const r = await findPhotos("  difc gate ", fake);
  assert.equal(r.q, "difc gate"); assert.equal(r.results.length, 1); assert.match(r.error, /Openverse answered 429/);
  assert.deepEqual(r.results[0], { source: "Wikimedia Commons", title: "The Gate DIFC", thumb: "https://upload.wikimedia.org/t.jpg", file_url: "https://upload.wikimedia.org/g.jpg",
    page_url: "https://commons.wikimedia.org/wiki/File:The_Gate_DIFC.jpg", licence: "CC BY-SA 4.0", credit: "Jane & Co", width: 4000, height: 3000 });
  const { owner, call } = setup();
  call(owner, "POST", "marketing-library", { file_url: "https://upload.wikimedia.org/g.jpg", rights: "free", licence: "CC BY-SA 4.0", credit: "Jane & Co", source: "Wikimedia Commons" });
  const shown = call(owner, "POST", "marketing-library", { op: "found", ...r });
  assert.equal(shown.results[0].have, true);
});

test("a logo as the main subject: reels and posts at once, ads only once an owner or manager confirms (owner, 10 Dec)", () => {
  const { owner, call, hook } = setup();
  const p = call(owner, "POST", "marketing-library", { file_url: "https://x.example/difc-sign.jpg", rights: "own" }).photo;
  const t = hook({ op: "tagged", id: p.id, title: "DIFC sign", tags: ["difc"], people: 0, logo: true }).data;
  assert.equal(t.usable, true); assert.equal(t.ads_ok, false); assert.equal(t.photo.ads_ok, false);
  assert.match(t.blockers.join(), /out of ads/);
  let got = call(owner, "GET", `marketing-library/${p.id}`).photo;
  assert.equal(got.usable, true); assert.equal(got.ads_ok, false);
  assert.equal(call(owner, "GET", "marketing-library", undefined, { show: "ads" }).photos.length, 0);
  assert.equal(call(owner, "GET", "marketing-library", undefined, { show: "usable" }).photos.length, 1);
  call(owner, "POST", `marketing-library/${p.id}/clear`, { confirm: true });
  got = call(owner, "GET", `marketing-library/${p.id}`).photo;
  assert.equal(got.ads_ok, true); assert.equal(got.sync, 1, "the bot rewrites its entry for the ads");
  // people stay blocked everywhere until confirmed
  const q = call(owner, "POST", "marketing-library", { file_url: "https://x.example/crowd.jpg", rights: "own" }).photo;
  const u = hook({ op: "tagged", id: q.id, title: "Crowd", tags: [], people: 4, logo: true }).data;
  assert.equal(u.usable, false); assert.equal(u.ads_ok, false);
});

test("one licence file covers a batch of photos from one purchase", () => {
  const { owner, call, upload } = setup();
  const licence = upload(owner, "license_certificate.pdf", "application/pdf");
  const a = call(owner, "POST", "marketing-library", { blob_id: upload(owner, "gate1.jpg").id, rights: "bought", licence: "Envato UF7BGERAVH", licence_blob_id: licence.id }).photo;
  const b = call(owner, "POST", "marketing-library", { file_url: "https://x.example/gate2.jpg", rights: "bought", licence: "Envato UF7BGERAVH", licence_blob_id: licence.id }).photo;
  assert.equal(a.licence_file, true); assert.equal(b.licence_file, true);
  const photo = upload(owner, "gate3.jpg");
  call(owner, "POST", "marketing-library", { blob_id: photo.id, rights: "own" });
  assert.throws(() => call(owner, "POST", "marketing-library", { blob_id: photo.id, rights: "own" }), /already in the library/);
  assert.throws(() => call(owner, "POST", "marketing-library", { file_url: "https://x.example/gate4.jpg", rights: "bought", licence: "x", licence_blob_id: photo.id }), /already filed/);
  assert.throws(() => call(owner, "POST", "marketing-library", { blob_id: licence.id, rights: "own" }), /Photos must be|already/);
});

test("a cut-out the checks turned down: use it anyway, or the whole photo", () => {
  const { owner, call, hook, upload } = setup();
  const p = call(owner, "POST", "marketing-library", { entity: "shortlist", blob_id: upload(owner).id, rights: "own", cutout: true }).photo;
  let q = hook({ op: "pending" }).data.photos[0];
  hook({ op: "tagged", id: p.id, title: "Gate", people: 0 });
  assert.throws(() => call(owner, "POST", `marketing-library/${p.id}/cut`, { choice: "anyway" }), /no tried cut-out/);
  hook({ op: "done", id: p.id, rev: q.rev, media_url: "https://m/lib-1.jpg", cut_try_url: "https://m/lib-1-cut-try.png", in_library: true, error: "The cut-out did not pass the AI check" });
  let got = call(owner, "GET", `marketing-library/${p.id}`).photo;
  assert.equal(got.cut_try_url, "https://m/lib-1-cut-try.png"); assert.equal(got.cut_url, null); assert.match(got.error, /AI check/);
  got = call(owner, "POST", `marketing-library/${p.id}/cut`, { choice: "anyway" }).photo;
  assert.equal(got.cut_choice, "anyway"); assert.equal(got.error, null);
  q = hook({ op: "pending" }).data.photos[0];
  assert.equal(q.cut_anyway, true); assert.equal(q.cut_try_url, "https://m/lib-1-cut-try.png");
  hook({ op: "done", id: p.id, rev: q.rev, cut_url: "https://m/lib-1-cut.png", cut_try_url: null, in_library: true });
  got = call(owner, "GET", `marketing-library/${p.id}`).photo;
  assert.equal(got.cut_url, "https://m/lib-1-cut.png"); assert.equal(got.cut_try_url, null);
  // the other way: no cut-out, the whole photo
  got = call(owner, "POST", `marketing-library/${p.id}/cut`, { choice: "whole" }).photo;
  assert.equal(got.cutout, 0); assert.equal(got.cut_choice, null);
  assert.equal(hook({ op: "pending" }).data.photos[0].cutout, false);
});

test("photos to download: asked in the Desk, picked by the bot, marked when the photo arrives", () => {
  const { owner, call, hook, upload, runs } = setup();
  assert.throws(() => call(owner, "POST", "marketing-library", { op: "want", subject: "" }), /what the photo should show/);
  let r = call(owner, "POST", "marketing-library", { op: "want", entity: "shortlist", subject: "DIFC Gate building", purpose: "DIFC Foundations ad" });
  assert.equal(r.wants[0].status, "searching"); assert.equal(runs().length, 1);
  assert.equal(call(owner, "POST", "marketing-library", { op: "want", entity: "shortlist", subject: "difc gate building" }).id, r.id, "the same open request once");
  const pend = hook({ op: "pending" }).data;
  assert.deepEqual(pend.wants.map((w) => w.subject), ["DIFC Gate building"]);
  hook({ op: "picks", id: r.id, picks: [{ id: "ABC1234", page: "https://elements.envato.com/difc-gate-ABC1234", title: "The Gate", thumb: "https://imgs.search.brave.com/x.jpg", why: "Gate front, sky on top" },
    { page: "https://evil.example/x", title: "not Envato" }] });
  let w = call(owner, "GET", "marketing-library").wants[0];
  assert.equal(w.status, "ready"); assert.equal(w.picks.length, 1); assert.equal(w.picks[0].have, false);
  assert.equal(hook({ op: "pending" }).data.wants.length, 0);
  // the extension sends the downloaded photo with its Envato page: the pick shows as in the library
  call(owner, "POST", "marketing-library", { entity: "shortlist", blob_id: upload(owner).id, rights: "bought", licence: "Envato Elements subscription licence", page_url: "https://elements.envato.com/difc-gate-ABC1234" });
  assert.equal(call(owner, "GET", "marketing-library").wants[0].picks[0].have, true);
  // nothing found, search again, done
  const r2 = call(owner, "POST", "marketing-library", { op: "want", entity: "shortlist", subject: "Lagos port cranes" });
  hook({ op: "picks", id: r2.id, picks: [] });
  w = call(owner, "GET", "marketing-library").wants.find((x) => x.id === r2.id);
  assert.equal(w.status, "failed"); assert.match(w.error, /No fitting/);
  call(owner, "POST", "marketing-library", { op: "want-again", id: r2.id });
  assert.equal(hook({ op: "pending" }).data.wants.length, 1);
  call(owner, "POST", "marketing-library", { op: "want-done", id: r.id });
  assert.ok(!call(owner, "GET", "marketing-library").wants.some((x) => x.id === r.id));
});

test("videos (decision 165): the Worker files the upload for its person; the bot gets the key; reels only, never ads", () => {
  const { owner, call, hook, person, refuses, sql } = setup();
  const key = "library-video/0f8fad5b-d9cb-469f-a165-70867728950e.mp4";
  refuses(400, () => call(owner, "POST", "marketing-library", { op: "video-in", key: "../etc/passwd", mime: "video/mp4", size: 10 }));
  refuses(400, () => call(owner, "POST", "marketing-library", { op: "video-in", key, mime: "video/avi", size: 10 }));
  refuses(403, () => call(person("Rae", { role: "readonly" }), "POST", "marketing-library", { op: "video-in", key, mime: "video/mp4", size: 10 }));
  assert.equal(call(owner, "POST", "marketing-library", { op: "video-in", key, mime: "video/mp4", size: 1000, name: "marina.mp4" }).video_key, key);
  refuses(403, () => call(person("Sam"), "POST", "marketing-library", { entity: "shortlist", video_key: key, rights: "own" })); // someone else's upload
  const v = call(owner, "POST", "marketing-library", { entity: "shortlist", video_key: key, rights: "bought", licence: "Envato Elements", cutout: true }).photo;
  assert.deepEqual([v.kind, v.cutout, v.video_key, v.ads_ok], ["video", 0, undefined, false]);
  refuses(409, () => call(owner, "POST", "marketing-library", { entity: "shortlist", video_key: key, rights: "own" })); // added once
  const pend = hook({ op: "pending" }).data.photos.find((x) => x.id === v.id);
  assert.deepEqual([pend.kind, pend.has_video, pend.has_file], ["video", true, false]);
  assert.equal(hook({ op: "video-key", id: v.id }).data.key, key);
  assert.equal(hook({ op: "tagged", id: v.id, title: "Dubai Marina at dusk", tags: ["dubai marina"], about: "Boats", people: 0, logo: true }).data.usable, true);
  hook({ op: "done", id: v.id, rev: pend.rev, media_url: "https://media.reva-works.com/library/shared/video/lib-1.mp4", poster_url: "https://media.reva-works.com/library/shared/video/lib-1.jpg", duration: 12.34, in_library: true });
  const got = call(owner, "GET", `marketing-library/${v.id}`).photo;
  assert.deepEqual([got.status, got.usable, got.ads_ok, got.duration], ["ready", true, false, 12.3]);
  assert.equal(got.video, "https://media.reva-works.com/library/shared/video/lib-1.mp4"); assert.equal(got.view, "https://media.reva-works.com/library/shared/video/lib-1.jpg");
  assert.equal(sql.all("SELECT photo_id FROM mkt_video_in WHERE key = ?", key)[0].photo_id, v.id);
});

test("Library filters (owner, 11 Dec): photos or videos, vertical or landscape", () => {
  const { owner, call, hook, sql } = setup();
  const key = "library-video/1f8fad5b-d9cb-469f-a165-70867728950e.mp4";
  call(owner, "POST", "marketing-library", { op: "video-in", key, mime: "video/mp4", size: 10 });
  const v = call(owner, "POST", "marketing-library", { entity: "shortlist", video_key: key, rights: "own" }).photo;
  const p = call(owner, "POST", "marketing-library", { entity: "shortlist", file_url: "https://upload.wikimedia.org/a/b/Tall.jpg", rights: "own" }).photo;
  hook({ op: "tagged", id: v.id, title: "Marina", tags: [], about: "", people: 0, logo: false, width: 1920, height: 1080 });
  hook({ op: "tagged", id: p.id, title: "Tower", tags: [], about: "", people: 0, logo: false, width: 1080, height: 1920 });
  const ids = (q) => call(owner, "GET", "marketing-library", undefined, Object.fromEntries(new URLSearchParams(q))).photos.map((x) => x.id);
  assert.deepEqual(ids("kind=video"), [v.id]); assert.deepEqual(ids("kind=photo"), [p.id]);
  assert.deepEqual(ids("shape=vertical"), [p.id]); assert.deepEqual(ids("shape=landscape"), [v.id]);
  assert.deepEqual(ids("kind=video&shape=vertical"), []);
});

test("Envato asks take photos/videos and a shape; a typed description stays when the bot tags (owner, 11 Dec)", () => {
  const { owner, call, hook } = setup();
  call(owner, "POST", "marketing-library", { op: "want", entity: "shortlist", subject: "Dubai Marina", kind: "video", shape: "vertical" });
  call(owner, "POST", "marketing-library", { op: "want", entity: "shortlist", subject: "Dubai Marina", kind: "photo" }); // a different ask, not a double
  const w = hook({ op: "pending" }).data.wants;
  assert.deepEqual(w.map((x) => [x.kind, x.shape]), [["video", "vertical"], ["photo", ""]]);
  hook({ op: "picks", id: w[0].id, picks: [{ id: "ABC123", page: "https://elements.envato.com/dubai-marina-ABC123", title: "Marina", kind: "video" }] });
  assert.equal(call(owner, "GET", "marketing-library").wants.find((x) => x.id === w[0].id).picks[0].kind, "video");
  const p = call(owner, "POST", "marketing-library", { entity: "shortlist", file_url: "https://upload.wikimedia.org/a/b/FTA.jpg", rights: "own" }).photo;
  call(owner, "PATCH", `marketing-library/${p.id}`, { about: "The Federal Tax Authority's front desk in Dubai" });
  hook({ op: "tagged", id: p.id, title: "Office", tags: ["office"], about: "An office lobby", people: 0, logo: false });
  assert.equal(call(owner, "GET", `marketing-library/${p.id}`).photo.about, "The Federal Tax Authority's front desk in Dubai");
});

test("Record a website (decision 232): the reels bot files its recording as a website video with its address; the sync tags it", () => {
  const { owner, call, hook, runs, sql } = setup();
  const M = "https://media.reva-works.com/library/shared/video/web-0123456789abcdef";
  const out = hook({ op: "recorded", channel: "shortlist", url: "https://www.difc.ae/business", host: "difc.ae", media_url: `${M}.mp4`, poster_url: `${M}.jpg`, duration: 6.53, width: 1080, height: 1920, line: "DIFC has an innovation licence" }).data;
  assert.ok(out.ok && out.id);
  const p = sql.all("SELECT * FROM mkt_photos WHERE id = ?", out.id)[0];
  assert.equal(p.entity, "shortlist"); assert.equal(p.kind, "video"); assert.equal(p.source, "website"); assert.equal(p.rights, "own");
  assert.equal(p.page_url, "https://www.difc.ae/business"); assert.equal(p.credit, "difc.ae"); assert.equal(p.duration, 6.5); assert.equal(p.sync, 1);
  assert.match(p.notes, /innovation licence/); assert.equal(p.title, "Website: difc.ae");
  assert.equal(runs().length, 1);
  const shown = call(owner, "GET", `marketing-library/${out.id}`).photo || call(owner, "GET", `marketing-library/${out.id}`);
  assert.equal(shown.video, `${M}.mp4`);
  // the sync bot sees it as a video waiting, with no Desk upload (it fetches the R2 copy)
  const bot = hook({ op: "pending" }).data.photos.find((x) => x.id === out.id);
  assert.equal(bot.kind, "video"); assert.equal(bot.has_video, false); assert.equal(bot.media_url, `${M}.mp4`);
  // only the bot's own R2 copies, only a known channel
  assert.equal(hook({ op: "recorded", channel: "shortlist", url: "https://difc.ae", media_url: "https://evil.example/x.mp4" }).data.error, "bad recording");
  assert.match(hook({ op: "recorded", channel: "nobody", url: "https://difc.ae", media_url: `${M}.mp4` }).data.ignored, /No entity/);
});

test("AI pictures (decision 245): filed once as 'AI picture', shown only under AI pictures, never synced as a real photo", () => {
  const { owner, call, hook, runs, sql } = setup();
  const M = "https://media.reva-works.com/library/shared/image/0123456789ab.jpg";
  const text = "a crowded Dubai metro platform at rush hour | for: The metro carries a million people a day | shows: commuters on a platform";
  const out = hook({ op: "generated", channel: "shortlist", media_url: M, text, run: "4242" }).data;
  assert.ok(out.ok && out.id);
  const p = sql.all("SELECT * FROM mkt_photos WHERE id = ?", out.id)[0];
  assert.equal(p.source, "generated"); assert.equal(p.entity, "shortlist"); assert.equal(p.sync, 0); assert.equal(p.status, "ready");
  assert.equal(p.title, "AI picture: The metro carries a million people a day"); assert.match(p.notes, /Prompt: a crowded Dubai metro/);
  assert.equal(p.about, "commuters on a platform"); assert.equal(runs().length, 0); // no sync run: nothing for the bot to do
  assert.equal(hook({ op: "generated", channel: "shortlist", media_url: M, text }).data.again, true); // the same file again: ignored
  assert.equal(sql.all("SELECT COUNT(*) AS n FROM mkt_photos WHERE source = 'generated'")[0].n, 1);
  // Library: real photos by default, AI pictures on their own view
  const real = call(owner, "POST", "marketing-library", { entity: "shortlist", file_url: "https://upload.wikimedia.org/a/b/Real.jpg", rights: "own" }).photo;
  const list = (origin) => call(owner, "GET", "marketing-library", undefined, origin ? { origin } : {}).photos;
  assert.deepEqual(list().map((x) => x.id), [real.id]);
  assert.deepEqual(list("generated").map((x) => x.id), [out.id]);
  assert.deepEqual(list("all").map((x) => x.id).sort(), [real.id, out.id].sort());
  assert.equal(list("generated")[0].generated, true); assert.equal(list("generated")[0].view, M);
  // never handed to the bot as a real photo: not pending, and flagged if it ever is
  assert.ok(!hook({ op: "pending" }).data.photos.some((x) => x.id === out.id));
  sql.run("UPDATE mkt_photos SET sync = 1 WHERE id = ?", out.id);
  assert.equal(hook({ op: "pending" }).data.photos.find((x) => x.id === out.id).generated, true);
  // only the bot's own R2 pictures, only a known channel
  assert.equal(hook({ op: "generated", channel: "shortlist", media_url: "https://evil.example/x.jpg" }).data.error, "bad picture");
  assert.match(hook({ op: "generated", channel: "nobody", media_url: M }).data.ignored, /No entity/);
  // a map clip the bot rendered: an AI video with its still
  const V = "https://media.reva-works.com/library/shared/video/map-0123456789abcdef";
  const mv = hook({ op: "generated", channel: "shortlist", media_url: `${V}.mp4`, poster_url: `${V}.jpg`, duration: 7.04, text: "Map: Islamabad to the airport | for: Brick & Mortar reel 1" }).data;
  const v = sql.all("SELECT * FROM mkt_photos WHERE id = ?", mv.id)[0];
  assert.equal(v.kind, "video"); assert.equal(v.poster_url, `${V}.jpg`); assert.equal(v.duration, 7); assert.equal(v.source, "generated");
  assert.equal(hook({ op: "generated", channel: "shortlist", media_url: `${V}.mp4`, poster_url: "https://evil.example/p.jpg" }).data.error, "bad picture");
});
