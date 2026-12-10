// Marketing > Studio: the reels bot's cards (topics, script, voice, storyboard, video, publishing) with the same buttons as
// Discord. Each button starts the bot's run; owners and managers act at once, anyone else's tap waits in Approvals.
// New cards arrive when the bot's run ends (a few minutes to a quarter of an hour).
import { $, api, state, scoped, head, table, list, row, facts, section, tag, etag, btn, ask, act, writer, can, note, when, label, toast, setParams, entityField, ENTITY } from "/ui.js";

const MEDIA = "https://media.reva-works.com/";
const clean = (t) => String(t ?? "").replace(/\p{Extended_Pictographic}️?/gu, "").replace(/\*\*|__|`/g, "").replace(/[ \t]{2,}/g, " ").trim();
const file = (base, f) => (typeof f === "string" && /^[\w-]+(?:\/[\w-]+)*\.(?:mp3|mp4|png|jpg)$/.test(f) && String(base).startsWith(MEDIA) ? `${base}/${f}` : "");
const STAGE = { script: ["Script", "gold"], voice: ["Voice preview", "gold"], storyboard: ["Pictures", "gold"], reel: ["Video ready", "navy"], error: ["Failed", "late"] };
const STATUS = { published: ["Published", "green"], killed: ["Stopped", "late"], error: ["Failed", "late"] };
const stageTag = (r) => (STATUS[r.status] ? tag(...STATUS[r.status]) : tag(...(STAGE[r.stage] || [label(r.stage || ""), ""])));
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
const signList = (s) => JSON.stringify([s.reels.map((r) => [r.id, r.updated_at]), s.topics.map((t) => [t.id, t.acted.length]), (s.working || []).map((w) => [w.id, w.status])]);
const signReel = (r) => JSON.stringify([r.cards.map((c) => [c.id, c.state, c.acted.length]), r.reel.status, (r.working || []).map((w) => [w.id, w.status])]);
const pillar = (k) => label(String(k || "").replace(/_/g, " "));
const mins = (t) => { const m = Math.max(0, Math.round((Date.now() - new Date(t).getTime()) / 60000)); return m < 1 ? "just now" : `${m} min so far`; };
/** What the bot is doing for us right now; the page checks again every 20 seconds while anything is running. */
function workingNow(items) {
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
async function press(card_id, action, args = {}) {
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
function boardView(bd, reelOpen) {
  const open = bd.state === "open" && reelOpen, cardId = bd.card_id;
  const say = (i, n, kind) => ask(kind === "photo" ? `Shot ${n}: real photo of...` : `Shot ${n}: what should change?`, [{ key: "text", label: kind === "photo" ? "Search words, e.g. Al Maryah Island Abu Dhabi" : "e.g. make it a document graphic: Financial Services Permission, stamp Granted", type: kind === "photo" ? "text" : "textarea", rows: 3, required: true }],
    async (v) => press(cardId, "shot", { i, n, do: kind, text: v.text }), { save: "Send to the bot" });
  return section(`Pictures (${bd.shots.length} shots)`, note(open ? "Keep, redo or describe the change for each picture, then render the video. Each change takes a few minutes and comes back here." : "The video was made from these pictures."),
    ...bd.messages.map((m) => $("p", { className: "mk-flag", textContent: clean(m) })),
    $("div", { className: "mk-shots" }, ...bd.shots.map((s) => $("figure", { className: "mk-shot" + (s.note ? " flagged" : "") },
      s.still && s.still.startsWith(MEDIA) ? $("img", { src: s.still, alt: `Shot ${s.n}`, loading: "lazy" }) : $("div", { className: "mk-noimg", textContent: "No still" }),
      $("figcaption", {}, $("b", { textContent: `Shot ${s.n} · ${s.start ?? 0}s` }), $("span", { textContent: clean(s.source) }), s.line && $("q", { textContent: s.line }),
        s.note ? $("span", { className: "mk-bad", textContent: `Checker: ${clean(s.note)}` }) : $("span", { className: "mk-ok", textContent: "Checker: looks fine" }), s.changed && $("span", { textContent: `Changed: ${clean(s.changed)}` }),
        open && writer() && $("div", { className: "a" }, btn("Keep", () => press(cardId, "keep", { i: s.i, n: s.n }), "ghost small"), btn(s.cover ? "New cut-out" : "Redo", () => press(cardId, "shot", { i: s.i, n: s.n, do: "redo" }), "ghost small"),
          btn("Change", () => say(s.i, s.n, "comment"), "ghost small"), s.cover ? btn("No cut-out", () => press(cardId, "shot", { i: s.i, n: s.n, do: "nohero" }), "ghost small") : btn("Real photo", () => say(s.i, s.n, "photo"), "ghost small")))))),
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
    live && $("div", { className: "a" }, b("Publish now", c, "publish", { when: "now" }, "gold"), ...Object.entries(d.slots || {}).map(([k, l]) => b(`Publish: ${clean(l)}`, c, "publish", { when: k })),
      c.state === "open" && b("New pictures", c, "redo"), writer() && btn("Put on the calendar", toCalendar, "ghost small"), src && waBtn(src, reel._caption), c.state === "open" && b("Stop this reel", c, "kill", {}, "no small")),
    live && note("Publishing posts the reel to the accounts the bot is connected to (Instagram, Facebook, YouTube). New pictures keep the voice and music and use image credits.")];
}
function cardBody(c, reel) {
  const d = c.data;
  if (c.stage === "script") return scriptCard(c);
  if (c.stage === "voice") return voiceCard(c);
  if (c.stage === "storyboard") return [note(d.kind === "post" ? `${(d.shots || []).length} pictures gathered.` : `${(d.shots || []).length} picture(s) changed.`)];
  if (c.stage === "reel") return reelCard(c, reel);
  if (c.stage === "caption") return [$("pre", { textContent: d.text || "" }), writer() && $("div", { className: "a" }, btn("Copy the caption", async () => { try { await navigator.clipboard.writeText(d.text || ""); toast("Copied."); } catch { toast("Select the text and copy it by hand.", "bad"); } }, "ghost small"))];
  if (c.stage === "error") return [$("p", { className: "mk-flag", textContent: `${clean(d.what)}: ${clean(d.message)}` }), c.state === "open" && $("div", { className: "a" }, b("Retry on the latest code", c, "retry", {}, "gold"))];
  if (c.stage === "published") { const failed = (d.results || []).some((r) => r.error);
    return [list(d.results || [], (r) => row(r.platform, [r.url ? $("a", { href: r.url, target: "_blank", rel: "noopener", textContent: r.url }) : r.skipped ? `Not posted: ${r.skipped}` : tag(`Failed: ${clean(r.error)}`, "late"), r.earlier ? "posted earlier" : ""]), "No results."),
      failed && $("div", { className: "a" }, b("Try again (failed ones only)", c, "publish", { when: "now" }, "gold"))]; }
  if (c.stage === "scheduled") return [note(`Goes out at the next ${clean(d.slot_label || d.slot)} slot.`)];
  return [];
}
const TITLE = { script: "Script", voice: "Voice preview", storyboard: "Pictures", reel: "The video", caption: "Caption", error: "Something failed", published: "Publishing", scheduled: "Scheduled" };

async function reelPage(id) {
  const r = await api("GET", `marketing-studio/${id}`), reel = r.reel;
  reel._caption = [...r.cards].reverse().find((c) => c.stage === "caption")?.data.text || "";
  const vid = [...r.cards].reverse().find((c) => c.stage === "reel" && c.data?.video), video = vid ? file(vid.base, vid.data.video) : "";
  const cards = [...r.cards].reverse(); // newest first
  const trail = crumbs({ text: "Reels studio", go: "#/marketing/Studio" }, { text: clean(reel.title) || "Reel" });
  trail.dataset.sign = signReel(r); watchFor(`marketing-studio/${id}`, signReel, trail);
  return [trail, head(clean(reel.title) || "Reel", btn("Back to all reels", () => setParams({ id: "" }), "ghost"), btn("Refresh", () => state.refresh(), "ghost"),
      reel.status === "published" && waBtn(video, reel._caption)), workingNow(r.working || []),
    facts([["Entity", ENTITY[reel.entity]], ["Where it is", stageTag(reel)], ["Updated", when(reel.updated_at)]]),
    r.board && boardView(r.board, reel.status !== "killed"),
    ...cards.map((c) => section(`${TITLE[c.stage] || label(c.stage)} · ${when(c.created_at)}${c.state === "done" && ["script", "voice"].includes(c.stage) ? " · earlier" : ""}`, ...cardBody(c, reel).flat().filter(Boolean), done(c)))];
}

export async function studioTab({ params }) {
  if (params.id) return reelPage(params.id);
  const s = await api("GET", scoped("marketing-studio")), t = s.topics[0], unset = s.channels.filter((c) => !c.reel_channel);
  const scout = () => ask("Find new topics", [...entityField(s.channels.find((c) => c.reel_channel)?.entity), { key: "focus", label: "Steer it (optional)", placeholder: "e.g. golden visa changes" }],
    async (v) => { const r = await api("POST", "marketing-studio", { action: "scout", entity: v.entity || s.channels.find((c) => c.reel_channel)?.entity, focus: v.focus });
      toast(r.waiting ? "Waiting in Approvals." : "The bot is looking for topics; they arrive here in a few minutes."); }, { save: "Find topics" });
  const picked = (i) => (t?.acted || []).find((a) => a.what === `pick:${i}`), dropped = (i) => (t?.acted || []).some((a) => a.what === `drop:${i}`);
  const left = t ? (t.data.topics || []).map((x, i) => ({ ...x, i })).filter((x) => !dropped(x.i)) : [];
  const top = head("Studio", writer() && btn("Find topics", scout, "gold"), btn("Refresh", () => state.refresh(), "ghost"));
  top.dataset.sign = signList(s); watchFor(scoped("marketing-studio"), signList, top);
  return [top,
    note("The reels bot's cards, with the same buttons as in Discord: pick a topic, approve the script, listen to the voice, check the pictures, publish. Each button starts the bot; the next card appears here by itself when its run ends."),
    workingNow(s.working || []),
    unset.length > 0 && note(`No reels bot is linked to ${unset.map((c) => ENTITY[c.entity]).join(" and ")} yet (Marketing, Settings).`),
    t && section(`Topic ideas · ${when(t.created_at)}`, list(left, (x) => row(clean(x.title), [x.pillar && tag(pillar(x.pillar)), " ", [x.score != null && `Score ${x.score}`, x.hook && `Hook: ${clean(x.hook)}`, x.why_now && clean(x.why_now)].filter(Boolean).join(" · ")],
      picked(x.i) ? tag("Picked", "green") : writer() && $("span", { className: "a" }, btn("Make this one", () => press(t.id, "pick", { i: x.i }), "gold small"),
        btn("Remove", () => press(t.id, "drop", { i: x.i }), "no small"))), "No topics left in this batch. Find topics again, with a steer if you like."),
      note("Picking writes and fact-checks the script (no voice credits yet). Remove takes an idea off this list; it starts nothing.")),
    !t && note("No topic ideas yet. The bot sends its daily topics here, or ask now with Find topics."),
    section("Reels", table([{ label: "Reel", get: (r) => clean(r.title) || "Untitled" }, { label: "Entity", get: (r) => etag(r.entity) }, { label: "Where it is", get: stageTag }, { label: "Updated", get: (r) => when(r.updated_at) }],
      s.reels, { onRow: (r) => setParams({ id: r.id }), empty: "No reels yet. Pick a topic above; each reel's script, voice, pictures and video appear here." }))];
}
