// Marketing > Studio: the reels bot's cards (topics, script, voice, storyboard, video, publishing) with the same buttons as
// Discord. Each button starts the bot's run; owners and managers act at once, anyone else's tap waits in Approvals.
// New cards arrive when the bot's run ends (a few minutes to a quarter of an hour).
import { $, api, state, scoped, head, table, list, row, facts, section, tag, etag, btn, ask, act, writer, can, note, when, label, toast, setParams, entityField, upload, shrink, imageType, ENTITY } from "/ui.js";

const MEDIA = "https://media.reva-works.com/";
export const clean = (t) => String(t ?? "").replace(/\p{Extended_Pictographic}️?/gu, "").replace(/\*\*|__|`/g, "").replace(/[ \t]{2,}/g, " ").trim();
const file = (base, f) => (typeof f === "string" && /^[\w-]+(?:\/[\w-]+)*\.(?:mp3|mp4|png|jpg)$/.test(f) && String(base).startsWith(MEDIA) ? `${base}/${f}` : "");
const STAGE = { script: ["Script", "gold"], voice: ["Voice preview", "gold"], storyboard: ["Pictures", "gold"], reel: ["Video ready", "navy"], error: ["Failed", "late"], backlink: ["Backlink drafts", "gold"], guide: ["Guide to publish", "gold"] };
const STATUS = { published: ["Published", "green"], killed: ["Stopped", "late"], error: ["Failed", "late"], done: ["All handled", "green"] };
export const stageTag = (r) => (STATUS[r.status] ? tag(...STATUS[r.status]) : tag(...(STAGE[r.stage] || [label(r.stage || ""), ""])));
const fail = (e) => toast(e.message, "bad");
let poll = null, watch = null;
/** A trail back: Reels studio > this reel. */
export const crumbs = (...parts) => $("nav", { className: "mk-crumbs", ariaLabel: "Breadcrumb" }, ...parts.flatMap((p, i) => [i ? $("span", { className: "sep", ariaHidden: "true", textContent: "›" }) : null,
  p.go ? $("a", { href: p.go, textContent: p.text }) : $("span", { ariaCurrent: "page", textContent: p.text })]).filter(Boolean));
/** New cards show up by themselves: every 30 seconds the page asks again and re-draws only if something changed (so reading is not disturbed). */
function watchFor(path, sign, node) {
  clearTimeout(watch);
  const tick = async () => { if (!node.isConnected) return;
    try { if (sign(await api("GET", path)) !== node.dataset.sign) return state.refresh(); } catch { /* try again next time */ }
    watch = setTimeout(tick, 30000); };
  watch = setTimeout(tick, 30000);
}
const signList = (s) => JSON.stringify([s.reels.map((r) => [r.id, r.updated_at]), s.topics.map((t) => [t.id, t.acted.length]), (s.working || []).map((w) => [w.id, w.status]), s.writing || []]);
const signReel = (r) => JSON.stringify([r.cards.map((c) => [c.id, c.state, c.acted.length]), r.reel.status, (r.working || []).map((w) => [w.id, w.status])]);
export const pillar = (k) => label(String(k || "").replace(/_/g, " "));
const mins = (t) => { const m = Math.max(0, Math.round((Date.now() - new Date(t).getTime()) / 60000)); return m < 1 ? "just now" : `${m} min so far`; };
/** What the bot is doing for us right now; the page checks again every 20 seconds while anything is running. */
export function workingNow(items) {
  if (!items.length) return null;
  const box = section("Working now", ...items.map((w) => $("p", { className: w.status === "failed" ? "mk-flag" : "mk-busy", role: "status" },
      w.status !== "failed" && $("span", { className: "mk-spin", ariaHidden: "true" }),
      $("span", { textContent: w.status === "failed" ? `${w.label}: the bot could not be started (${w.error || "unknown error"}).`
        : `${w.label}: ${w.status === "queued" ? "starting the bot" : "the bot is running"} (${mins(w.at)}). The next card appears here when its run ends; most take 3 to 15 minutes.` }),
      w.reel_id && !location.hash.includes(`id=${w.reel_id}`) && btn("Open", () => setParams({ id: w.reel_id }), "ghost small"))),
    $("p", { className: "note" }, "You can watch the runs on ", $("a", { href: "https://github.com/revaworkspk-dot/ai-reels-bot/actions/workflows/make-reel.yml", target: "_blank", rel: "noopener", textContent: "GitHub" }), "."));
  if (items.some((w) => w.status !== "failed")) { clearTimeout(poll); poll = setTimeout(() => box.isConnected && state.refresh(), 20000); }
  return box;
}

/** Press a card's button. */
export async function press(card_id, action, args = {}) {
  try {
    const r = await api("POST", "marketing-studio", { card_id, action, args });
    toast(r.waiting ? "Waiting in Automation, Approvals for an owner or a manager." : !r.done.outbox ? `${r.done.label}.` : `${r.done.label}. ${r.done.note ? r.done.note + " " : ""}The bot has been asked; the next card arrives when its run ends.`);
    await state.refresh();
  } catch (e) { fail(e); }
}
const b = (text, card, action, args, cls = "ghost small") => writer() && btn(text, () => press(card.id, action, args), cls);
const done = (c) => c.acted.length > 0 && $("p", { className: "mk-acted" }, c.acted.map((a) => `${a.label || label(a.what)} (${when(a.at)})`).join(" · "));

function scriptCard(c) {
  const d = c.data, open = c.state === "open";
  const badge = { confirmed: ["Confirmed by several sources", "green"], single_source: ["Single source: consider another topic", "gold"], disputed: ["Disputed: sources contradict it", "late"] }[d.verification] || [label(d.verification || "unchecked"), ""];
  const edit = () => ask("Edit the script (exact words)", [{ key: "narration", label: "Narration: change anything. Keep voice tags like [curious] or [warm] where you want them.", type: "textarea", rows: 12, value: d.narration || "", required: true }],
    async (v) => press(c.id, "edit", { narration: v.narration }), { save: "Use these words", wide: true });
  return [facts([["Check", tag(...badge)], ["Lesson", d.lesson], ["My take", d.my_take || "No my-take line"], ["Style", clean(d.style)], ["Location tag", d.location ? [d.location.city, d.location.region || d.location.country].filter(Boolean).join(", ") : "None"],
      ["Words", d.words ? `${d.words} (about ${Math.round(d.words / 2)} seconds)` : null], ["Critic", d.verdict], ["Shots", (d.shots || []).join(" > ")]]),
    d.verification_note && d.verification !== "confirmed" && note(d.verification_note),
    (d.hook_options || []).length > 0 && [$("h3", { textContent: "Hook options" }), note("The one in the script now is marked. Use another: a new script card with that opening, word for word (no credits)."), // decision 239
      ...d.hook_options.map((h, i) => $("p", {}, `${h.trim() === String(d.hook || "").trim() ? "▶ " : `${i + 1}. `}${h}`, " ", open && i > 0 && i <= 4 ? b(`Use hook ${i + 1}`, c, "hook", { i }) : ""))],
    d.poll?.question && [$("h3", { textContent: "Poll (add the Instagram sticker by hand)" }), $("p", { textContent: d.poll.question }), $("p", { textContent: (d.poll.options || []).map((o) => `▫ ${o}`).join("   ") })],
    d.part_total && $("p", { textContent: [`Part ${d.part || 1} of ${d.part_total}`, ...(d.next_parts || []).slice(0, 4).map((n) => `next: ${n}`)].join(" · ") }),
    d.outro && facts([["Outro", d.outro]]),
    $("h3", { textContent: "Narration" }), $("pre", { textContent: d.narration || "" }), $("h3", { textContent: "Caption" }), $("pre", { textContent: d.caption || "" }),
    (d.sources || []).length > 0 && [$("h3", { textContent: "Sources" }), ...d.sources.map((s) => $("p", {}, /^https:\/\//.test(s.url || "") ? $("a", { href: s.url, target: "_blank", rel: "noopener", textContent: s.title || s.url }) : s.title))],
    (d.problems || []).length > 0 && $("p", { className: "mk-flag", textContent: d.problems.join("; ") }),
    open && $("div", { className: "a" }, b("Approve: record the voice", c, "approve", {}, "gold"), b("Weak hook", c, "revise", { why: "hook" }), b("Too long", c, "revise", { why: "long" }),
      b("Check facts", c, "revise", { why: "facts" }), b("Polish", c, "revise", { why: "polish" }), writer() && btn("Edit words", edit, "ghost small"), b("Stop this reel", c, "kill", {}, "no small")),
    open && note("Approving records the voice preview with its music: about 800 ElevenLabs voice credits.")];
}
function voiceCard(c) {
  const d = c.data, open = c.state === "open", src = file(c.base, d.audio);
  return [src ? $("audio", { controls: true, preload: "none", src, className: "mk-audio" }) : note("The recording is not available."),
    facts([["Length", d.duration ? `${Math.round(d.duration)} seconds` : null], ["Style", clean(d.style)], ["Music", clean(d.music)], ["Credits", d.credits ? d.credits.toLocaleString("en-GB") : null]]),
    open && $("div", { className: "a" }, b(d.storyboard ? "Voice good: make the pictures" : "Voice good: make the video", c, "voice-ok", {}, "gold"), b("More energy", c, "retake", { style: "energy", music: "keep" }),
      b("Calmer", c, "retake", { style: "calm", music: "keep" }), b("Redo voice", c, "retake", { style: "same", music: "keep" }), b("Redo voice and music", c, "retake", { style: "same", music: "new" }),
      b("Polish script", c, "revise", { why: "polish" }), d.prev && b("Use the previous take", c, "voice-ok", { prev: true }), b("Stop this reel", c, "kill", {}, "no small")),
    open && note(d.storyboard ? "Voice good gathers the pictures; each one comes back here to keep or change before the video is made." : "Voice good makes the pictures and the video (AI pictures use image credits). A new take costs about 600 credits, with new music about 1,100.")];
}
/** "Upload my photo" (15 Dec): a JPG, PNG or WebP from the phone or computer goes up to the Desk, then the bot puts it in
 *  the reel and the Library keeps it. Tap to choose, or drop the photo on the picture. */
const PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp"];
async function sendPhoto(f, then) {
  const type = imageType(f);
  if (!PHOTO_TYPES.includes(type)) return toast(`${f.name}: use a JPG, PNG or WebP photo.`, "bad");
  try { toast(`Sending ${f.name}...`); const blob = await upload(await shrink(type === f.type ? f : new File([f], f.name, { type }), 3000)); await then(blob.id); }
  catch (e) { fail(e); }
}
const choosePhoto = (then) => { const input = $("input", { type: "file", accept: PHOTO_TYPES.join(",") + ",.webp", hidden: true, onchange: () => input.files[0] && sendPhoto(input.files[0], then) }); input.click(); };
/** "Upload photo or video" (16 Dec): a video (MP4, MOV or WebM up to 95 MB) goes straight to the Desk's video store, like
 *  Library > Add (decision 165); the bot fits it to the shot, muted, and the Library keeps it. Photos go as before. */
const VIDEO_TYPES = { mp4: "video/mp4", mov: "video/quicktime", webm: "video/webm" }, MAX_VIDEO = 95 * 1024 * 1024;
const videoType = (f) => Object.values(VIDEO_TYPES).includes(f.type) ? f.type : VIDEO_TYPES[(f.name.split(".").pop() || "").toLowerCase()] || "";
async function sendVideo(f, then) {
  const type = videoType(f);
  if (f.size > MAX_VIDEO) return toast(`${f.name} is ${Math.round(f.size / 1048576)} MB: videos can be up to 95 MB. Shorten or compress it first.`, "bad");
  try {
    toast(`Sending ${f.name} (${Math.max(1, Math.round(f.size / 1048576))} MB)...`);
    state.busy++;
    const r = await fetch("/api/library-video", { method: "POST", headers: { "content-type": type, "x-file-name": encodeURIComponent(f.name) }, body: f }).finally(() => state.busy--);
    const d = await r.json().catch(() => ({ error: "The upload failed." }));
    if (!r.ok) throw new Error(d.error || "The upload failed.");
    await then(d.video_key);
  } catch (e) { fail(e); }
}
/** One picker for a shot: a photo goes to sendPhoto, a video to sendVideo. */
const sendMedia = (f, photo, video) => (videoType(f) ? sendVideo(f, video) : sendPhoto(f, photo));
const chooseMedia = (photo, video) => { const input = $("input", { type: "file", accept: [...PHOTO_TYPES, ".webp", ...Object.values(VIDEO_TYPES), ".mp4", ".mov", ".webm"].join(","), hidden: true,
  onchange: () => input.files[0] && sendMedia(input.files[0], photo, video) }); input.click(); };
/** Lets a photo (or, with `video`, a video) be dropped on a picture (its figure). */
function dropPhoto(el, then, video) {
  el.ondragover = (e) => { if ([...(e.dataTransfer?.items || [])].some((x) => x.kind === "file")) { e.preventDefault(); el.classList.add("over"); } };
  el.ondragleave = () => el.classList.remove("over");
  el.ondrop = (e) => { e.preventDefault(); el.classList.remove("over"); const f = e.dataTransfer?.files?.[0];
    if (f) video ? sendMedia(f, then, video) : videoType(f) ? toast("The cover takes a photo, not a video.", "bad") : sendPhoto(f, then); };
  return el;
}
function boardView(bd, reelOpen) {
  const open = bd.state === "open" && reelOpen, cardId = bd.card_id;
  const say = (i, n, kind) => ask({ photo: `Shot ${n}: real photo of...`, ban: `Shot ${n}: ban this picture for good` }[kind] || `Shot ${n}: what should change?`, [{ key: "text", label: { photo: "Search words, e.g. Al Maryah Island Abu Dhabi", ban: "Which picture, and why? e.g. ADGM - it shows the Galleria mall, not ADGM" }[kind] || "e.g. make it a document graphic: Financial Services Permission, stamp Granted", type: kind === "photo" ? "text" : "textarea", rows: 3, required: true }],
    async (v) => press(cardId, "shot", { i, n, do: kind, text: v.text }), { save: "Send to the bot" });
  /** "Record a website" (decision 232): the bot opens the page on a phone and records it scrolling like a person, for this shot's length. */
  const record = (i, n) => ask(`Shot ${n}: record a website`, [
    { key: "url", label: "Link of the page, e.g. https://www.difc.ae/business", type: "text", required: true },
    { key: "focus", label: "Focus words (optional): the line it should stop on, e.g. Innovation Licence", type: "text" },
    { key: "tap", label: "Tap (optional): the link or button it should press, e.g. Apply now. A public next page opens; forms are never sent.", type: "text" }],
    async (v) => press(cardId, "shot", { i, n, do: "record", url: v.url, focus: v.focus || "", tap: v.tap || "" }), { save: "Record it" });
  return section(`Pictures (${bd.shots.length} shots)`, note(open ? "Keep, redo or describe the change for each picture, then render the video. Each change takes a few minutes and comes back here." : "The video was made from these pictures."),
    ...bd.messages.map((m) => $("p", { className: "mk-flag", textContent: clean(m) })),
    $("div", { className: "mk-shots" }, ...bd.shots.map((s) => { const mine = (id) => press(cardId, "shot", { i: s.i, n: s.n, do: "upload", blob_id: id, line: s.line || "" });
      const mineVideo = s.cover ? null : (key) => press(cardId, "shot", { i: s.i, n: s.n, do: "upload", video_key: key, line: s.line || "" }); // covers stay photos
      const still = s.still && s.still.startsWith(MEDIA) ? s.still : "";
      const fig = $("figure", { className: "mk-shot" + (s.note ? " flagged" : "") },
      s.clip && s.clip.startsWith(MEDIA) ? $("video", { src: s.clip, poster: still, muted: true, loop: true, playsInline: true, controls: true, preload: "metadata", className: "mk-clip", title: `Shot ${s.n} (video)` })
        : still ? $("img", { src: still, alt: `Shot ${s.n}`, loading: "lazy" }) : $("div", { className: "mk-noimg", textContent: "No still" }),
      $("figcaption", {}, $("b", { textContent: `Shot ${s.n} · ${s.start ?? 0}s` }), $("span", { textContent: clean(s.source) }), s.line && $("q", { textContent: s.line }),
        s.note ? $("span", { className: "mk-bad", textContent: `Checker: ${clean(s.note)}` }) : $("span", { className: "mk-ok", textContent: "Checker: looks fine" }), s.changed && $("span", { textContent: `Changed: ${clean(s.changed)}` }),
        s.sheet && s.sheet.startsWith(MEDIA) && (s.alts || []).length && $("div", { className: "mk-alts" }, $("span", { textContent: "Other real pictures found:" }), // decision 272
          $("img", { src: s.sheet, alt: `Shot ${s.n}: other real pictures`, loading: "lazy" }),
          open && writer() && $("div", { className: "a" }, ...(s.alts || []).map((a) => Object.assign(btn(`Use ${a.k}`, () => press(cardId, "shot", { i: s.i, n: s.n, do: "pick", k: a.k }), "ghost small"), { title: `${a.type === "website" ? "Page on " : "Photo from "}${clean(a.source || "")}` })))),
        open && writer() && $("div", { className: "a" }, btn("Keep", () => press(cardId, "keep", { i: s.i, n: s.n }), "ghost small"), btn(s.cover ? "New cut-out" : "Redo", () => press(cardId, "shot", { i: s.i, n: s.n, do: "redo" }), "ghost small"),
          btn("Change", () => say(s.i, s.n, "comment"), "ghost small"), s.cover ? btn("No cut-out", () => press(cardId, "shot", { i: s.i, n: s.n, do: "nohero" }), "ghost small") : btn("Real photo", () => say(s.i, s.n, "photo"), "ghost small"),
          !s.cover && btn("Ban picture", () => say(s.i, s.n, "ban"), "ghost small")),
        open && writer() && $("div", { className: "a mk-mine" }, s.cover ? btn("Upload my photo", () => choosePhoto(mine), "ghost small") : btn("Upload photo or video", () => chooseMedia(mine, mineVideo), "ghost small"),
          !s.cover && btn("Record a website", () => record(s.i, s.n), "ghost small"),
          s.changed && btn("Undo", () => press(cardId, "shot", { i: s.i, n: s.n, do: "undo" }), "ghost small"))));
      return open && writer() ? dropPhoto(fig, mine, mineVideo) : fig; })),
    open && writer() && $("div", { className: "a" }, btn("Render the video", () => press(cardId, "render"), "gold")));
}
/** Share to WhatsApp Status (decision 150): WhatsApp has no Status API, so the phone's share sheet does it. The first tap
 *  fetches the video through the Desk (same address, so the browser may hand the file on) and copies the caption; the share
 *  opens straight away when the phone allows, else a second tap opens it. Computers get the video to download instead. */
let shareFile = null;
async function waShare(src, caption) {
  try { await navigator.clipboard.writeText(caption || ""); } catch { /* the caption can be copied from the Caption card */ }
  const open = () => { window.open(src, "_blank", "noopener"); toast("Caption copied. WhatsApp Status is posted from a phone: open this reel in the Desk on your phone, or send the video to it."); };
  if (!navigator.canShare) return open();
  try {
    if (shareFile?.src !== src) {
      toast("Getting the video ready...");
      const r = await fetch(`/api/reel-video?u=${encodeURIComponent(src)}`);
      if (!r.ok) throw new Error(`the video could not be fetched (${r.status})`);
      shareFile = { src, file: new File([await r.blob()], "reel.mp4", { type: "video/mp4" }) };
    }
    if (!navigator.canShare({ files: [shareFile.file] })) return open();
    await navigator.share({ files: [shareFile.file], text: caption || "" });
    toast("Shared. In WhatsApp choose My status; paste the caption if you want it. Then tick the task off.");
  } catch (e) {
    if (e.name === "AbortError") return;
    if (e.name === "NotAllowedError") return toast("The video is ready: tap Share to WhatsApp Status once more.");
    toast(`Could not share: ${e.message}`, "bad");
  }
}
const waBtn = (src, caption) => src && btn("Share to WhatsApp Status", () => waShare(src, caption), "ghost");

/** Pick a time (decision 210): any day up to 365 days ahead, any time, in Dubai or Pakistan time (both fixed: UTC+4 / UTC+5). */
const pickTime = (c, text = "Pick a time") => writer() && btn(text, () => {
  const off = { dubai: 4, pk: 5 }, today = new Date(Date.now() + 4 * 3600e3).toISOString().slice(0, 10), last = new Date(Date.now() + 365 * 86400e3 + 4 * 3600e3).toISOString().slice(0, 10);
  const dlgFields = [{ key: "day", label: "Day", type: "date", value: today, required: true, hint: `Up to 365 days ahead (until ${last}).` },
    { key: "time", label: "Time", type: "time", value: "20:00", required: true },
    { key: "clock", label: "Clock", options: [{ value: "dubai", label: "Dubai time" }, { value: "pk", label: "Pakistan time (1 hour ahead of Dubai)" }], value: "dubai" }];
  ask(text === "Move" ? "Move to another time" : "Publish at a time you choose", dlgFields, async (v) => {
    const [y, m, dd] = String(v.day).split("-").map(Number), [h, mi] = String(v.time).split(":").map(Number);
    if (!y || !(h >= 0) || !(mi >= 0)) throw new Error("Choose a day and a time.");
    const ts = Math.round(Date.UTC(y, m - 1, dd, h - off[v.clock], mi) / 1000);
    await press(c.id, "publish", { when: `at:${ts}` });
  }, { save: "Book this time" });
}, "ghost small");
function reelCard(c, reel) {
  const d = c.data, src = file(c.base, d.video), live = reel.status !== "killed";
  const toCalendar = async () => { try { const cap = (reel._caption || "");
    const { record } = await api("POST", "posts", { entity: reel.entity, title: reel.title || "Reel", kind: "reel", reel_id: c.run_id, caption: cap, channels: ["instagram", "facebook", "youtube"], status: "draft" });
    toast("On the calendar as a draft, linked to this reel."); location.hash = `#/marketing/Studio?post=${record.id}`; } catch (e) { fail(e); } };
  return [src ? $("video", { controls: true, preload: "metadata", src, className: "mk-video", playsInline: true }) : note("The video is not available."),
    facts([["Length", d.duration ? `${Math.round(d.duration)} seconds` : null], ["Credits", d.credits ? d.credits.toLocaleString("en-GB") : null], ["Location tag", d.location ? [d.location.city, d.location.region || d.location.country].filter(Boolean).join(", ") : null]]),
    (d.qa || []).length > 0 && section("Check before publishing", ...d.qa.map((q) => $("p", { textContent: clean(q) }))),
    (d.covers || []).length > 0 && $("div", { className: "mk-covers" }, ...d.covers.map((k) => $("figure", { className: "mk-shot" }, file(c.base, `cover-${k}.png`) && $("img", { src: file(c.base, `cover-${k}.png`), alt: `Cover ${k.toUpperCase()}`, loading: "lazy" }),
      $("figcaption", {}, $("b", { textContent: `Cover ${k.toUpperCase()}` }), live && b(`Use cover ${k.toUpperCase()}`, c, "cover", { c: k })))) ),
    (d.covers || []).length > 0 && live && c.state === "open" && writer() && $("div", { className: "a mk-mine" },
      btn("Upload my photo for the covers", () => choosePhoto((id) => press(c.id, "cover-photo", { blob_id: id })), "ghost small"),
      d.cover_upload && b("Undo my cover photo", c, "cover-undo")),
    live && $("div", { className: "a" }, b("Publish now", c, "publish", { when: "now" }, "gold"), ...Object.entries(d.slots || {}).map(([k, l]) => b(`Publish: ${clean(l)}`, c, "publish", { when: k })), pickTime(c),
      c.state === "open" && b("New pictures", c, "redo"), writer() && btn("Put on the calendar", toCalendar, "ghost small"), src && waBtn(src, reel._caption), c.state === "open" && b("Stop this reel", c, "kill", {}, "no small")),
    live && note("Publishing posts the reel to the accounts the bot is connected to (Instagram, Facebook, YouTube). New pictures keep the voice and music and use image credits.")];
}
/** Backlink draft (decision 260): a fresh public question or journalist request with a drafted answer. The bot never posts it:
 *  copy, change and post by hand from your own account, then mark it. */
function backlinkCard(c) {
  const d = c.data, journo = d.kind === "journo", url = /^https:\/\//.test(d.url || "") ? d.url : "";
  const copy = async () => { try { await navigator.clipboard.writeText(d.draft || ""); toast("Copied."); } catch { toast("Select the text and copy it by hand.", "bad"); } };
  return [facts([[journo ? "Request" : "They asked", clean(d.question)], ["Where", url ? $("a", { href: url, target: "_blank", rel: "noopener", textContent: `${clean(d.platform)}${d.date ? ` · ${d.date}` : ""}` }) : clean(d.platform)],
      journo ? ["Deadline", clean(d.deadline) || "not stated"] : null, journo && d.outlet ? ["Outlet", clean(d.outlet)] : null, d.guide ? ["Guide linked", d.guide] : null].filter(Boolean)),
    $("pre", { textContent: d.draft || "" }),
    $("div", { className: "a" }, btn("Copy text", copy, "gold small"), url && btn("Open post", () => window.open(url, "_blank", "noopener"), "ghost small"),
      c.state === "open" && b("Posted", c, "posted"), c.state === "open" && b("Skip", c, "skip", {}, "no small")),
    note(journo ? "Reply by hand before the deadline, from Sara's own account. Check every fact first." : "Post by hand from your own account and change anything you like. Never paste the same text twice.")];
}
/** LinkedIn pack (decision 262): the reel as native video on LinkedIn, posted by hand from Sara's profile, then reshared by the page. */
function linkedinCard(c) {
  const d = c.data, video = /^https:\/\/media\.reva-works\.com\/.+\.mp4$/.test(d.video || "") ? d.video : "";
  const copy = (t) => async () => { try { await navigator.clipboard.writeText(t || ""); toast("Copied."); } catch { toast("Select the text and copy it by hand.", "bad"); } };
  return [$("pre", { textContent: d.post || "" }),
    $("div", { className: "a" }, btn("Copy post", copy(d.post), "gold small"), video && btn("Download video", () => window.open(video, "_blank", "noopener"), "ghost small")),
    d.comment && facts([["First comment", d.comment]]),
    d.comment && $("div", { className: "a" }, btn("Copy comment", copy(d.comment), "ghost small"), c.state === "open" && b("Posted", c, "posted")),
    !d.comment && c.state === "open" && $("div", { className: "a" }, b("Posted", c, "posted")),
    note("Sara posts from her own LinkedIn profile: upload the video, paste the post, add the first comment, then reshare from the Shortlist page. Never post the Instagram link.")];
}
/** Question guides bank (decision 314): a guide and its reel script written ahead; nothing goes live or spends credits without a tap. */
function guideCard(c) {
  const d = c.data, open = c.state === "open", done = ["published", "skipped"].includes(d.status), md = /^https:\/\/media\.reva-works\.com\//.test(String(d.md || "")) ? d.md : "";
  const change = () => ask(`Guide #${d.n}: what should change?`, [{ key: "text", label: "Your change (the rest is kept), e.g. add the Abu Dhabi rule; a fees table; shorter intro", type: "textarea", rows: 4, required: true }],
    async (v) => press(c.id, "guide-change", { text: v.text }), { save: "Write it again" });
  return [d.q && $("p", {}, $("b", { textContent: clean(d.q) }), d.who ? ` · ${clean(d.who)}` : ""),
    d.description && $("p", { textContent: clean(d.description) }),
    facts([["Subject", clean(d.hub)], ["Words", d.words ? String(d.words) : null], ["Sources", d.sources ? String(d.sources) : null], ["Critic", clean(d.verdict)],
      ["Review", d.specialist ? `Specialist topic: goes live only after ${clean(d.reviewer)} has read it` : "Your approval is enough"],
      ["Status", d.status === "published" ? (/^https:\/\//.test(d.live || "") ? $("a", { href: d.live, target: "_blank", rel: "noopener", textContent: d.live }) : "Published") : d.status === "skipped" ? "Skipped" : null]].filter((x) => x[1])),
    ...(d.flags || []).map((f) => $("p", { className: "mk-flag", textContent: clean(f) })),
    (d.notes || []).length > 0 && [$("h3", { textContent: "Critic's notes" }), ...d.notes.map((n) => $("p", { textContent: clean(n) }))],
    md && $("div", { className: "a" }, $("a", { href: md, target: "_blank", rel: "noopener", textContent: "Read the guide" })),
    d.narration && [$("h3", { textContent: "Reel script" }), $("pre", { textContent: d.narration })],
    open && $("div", { className: "a" }, !done && (d.specialist ? b(`Reviewed by ${clean(d.reviewer)}: publish`, c, "guide-reviewed", {}, "gold") : b("Publish the guide", c, "guide-publish", {}, "gold")),
      d.script_url && b("Make the reel", c, "guide-reel"), !done && writer() && btn("Change", change, "ghost small"), !done && b("Skip", c, "guide-skip", {}, "no small")),
    open && d.script_url && note("Make the reel records the voice preview with its music: about 800 ElevenLabs voice credits. Nothing else here spends credits.")];
}
function cardBody(c, reel) {
  const d = c.data;
  if (c.stage === "script") return scriptCard(c);
  if (c.stage === "voice") return voiceCard(c);
  if (c.stage === "storyboard") return [note(d.kind === "post" ? `${(d.shots || []).length} pictures gathered.` : `${(d.shots || []).length} picture(s) changed.`)];
  if (c.stage === "reel") return reelCard(c, reel);
  if (c.stage === "caption") return [$("pre", { textContent: d.text || "" }), writer() && $("div", { className: "a" }, btn("Copy the caption", async () => { try { await navigator.clipboard.writeText(d.text || ""); toast("Copied."); } catch { toast("Select the text and copy it by hand.", "bad"); } }, "ghost small"))];
  if (c.stage === "backlink") return backlinkCard(c);
  if (c.stage === "linkedin") return linkedinCard(c);
  if (c.stage === "guide") return guideCard(c);
  if (c.stage === "article") return [d.description && $("p", { textContent: clean(d.description) }), note(`${+d.words || 0} words${d.slug ? ` · /${clean(d.slug)}/` : ""}`),
    /^https:\/\/media\.reva-works\.com\//.test(String(d.md || "")) && $("div", { className: "a" }, $("a", { href: d.md, target: "_blank", rel: "noopener", textContent: "Read the page" }))];
  if (c.stage === "error") return [$("p", { className: "mk-flag", textContent: `${clean(d.what)}: ${clean(d.message)}` }), c.state === "open" && $("div", { className: "a" }, b("Retry on the latest code", c, "retry", {}, "gold"))];
  if (c.stage === "published") { const failed = (d.results || []).some((r) => r.error);
    return [list(d.results || [], (r) => row(r.platform, [r.url ? $("a", { href: r.url, target: "_blank", rel: "noopener", textContent: r.url }) : r.skipped ? `Not posted: ${r.skipped}` : tag(`Failed: ${clean(r.error)}`, "late"), r.earlier ? "posted earlier" : ""]), "No results."),
      failed && $("div", { className: "a" }, b("Try again (failed ones only)", c, "publish", { when: "now" }, "gold"))]; }
  if (c.stage === "scheduled") return d.cancelled ? [note("Taken off the schedule. Nothing was posted.")]
    : [note(d.at_label ? `Goes out ${clean(d.at_label)}.` : `Goes out at the next ${clean(d.slot_label || d.slot)} slot.`),
      c.state === "open" && $("div", { className: "a" }, pickTime(c, "Move"), b("Cancel", c, "unschedule", {}, "no small"))];
  return [];
}
const TITLE = { guide: "Guide bank", article: "Guide on the website", linkedin: "LinkedIn pack", backlink: "Backlink draft", script: "Script", voice: "Voice preview", storyboard: "Pictures", reel: "The video", caption: "Caption", error: "Something failed", published: "Publishing", scheduled: "Scheduled" };

async function reelPage(id) {
  const r = await api("GET", `marketing-studio/${id}`), reel = r.reel;
  reel._caption = [...r.cards].reverse().find((c) => c.stage === "caption")?.data.text || "";
  const vid = [...r.cards].reverse().find((c) => c.stage === "reel" && c.data?.video), video = vid ? file(vid.base, vid.data.video) : "";
  const cards = [...r.cards].reverse(); // newest first
  const trail = crumbs({ text: "Studio", go: "#/marketing/Studio" }, { text: clean(reel.title) || "Reel" });
  trail.dataset.sign = signReel(r); watchFor(`marketing-studio/${id}`, signReel, trail);
  return [trail, head(clean(reel.title) || "Reel", btn("Back to Studio", () => setParams({ id: "" }), "ghost"), btn("Refresh", () => state.refresh(), "ghost"),
      reel.status === "published" && waBtn(video, reel._caption)), workingNow(r.working || []),
    facts([["Entity", ENTITY[reel.entity]], ["Where it is", stageTag(reel)], ["Updated", when(reel.updated_at)]]),
    r.board && boardView(r.board, reel.status !== "killed"),
    ...cards.map((c) => section(`${TITLE[c.stage] || label(c.stage)} · ${when(c.created_at)}${c.state === "done" && ["script", "voice"].includes(c.stage) ? " · earlier" : ""}`, ...cardBody(c, reel).flat().filter(Boolean), done(c)))];
}

/** One reel's page (Studio?id=); the Studio home with Create and the one list lives in marketing.js (decision 169). */
export const studioReel = (id) => reelPage(id);
/** What the Studio home needs from the reels bot side: reels, the latest topic ideas, runs in progress, posts the AI is writing. */
export async function studioData() {
  const s = await api("GET", scoped("marketing-studio"));
  return { ...s, watch: (node) => { node.dataset.sign = signList(s); watchFor(scoped("marketing-studio"), signList, node); } };
}
/** Find reel topics with the bot (no credits), optionally steered. */
export async function findTopics(entity, focus) {
  const r = await api("POST", "marketing-studio", { action: "scout", entity, focus });
  toast(r.waiting ? "Waiting in Approvals for an owner or a manager." : "The reels bot is looking for topics; they arrive under Ideas in a few minutes.");
}
