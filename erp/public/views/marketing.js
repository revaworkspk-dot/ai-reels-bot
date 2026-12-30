// Marketing: Studio (the one place to make and publish: reels through the reels bot, text and picture posts from idea to
// approved to posted: Facebook and Instagram by the Desk, the rest by hand, decisions 148-149), the content calendar, campaigns with tracking links, reports and settings.
// Nothing here posts by itself: "Ready to post" acts at once for an owner or manager, or waits in Approvals.
import { $, api, state, scoped, head, tiles, table, list, row, board, cardBtn, bars, facts, section, split, tag, etag, btn, ask, dialog, closeDialog, act, writer, can, note, day, when,
  money, label, today, setParams, entityField, toast, ENTITY } from "/ui.js";
import { studioReel, studioData, findTopics, press, stageTag, workingNow, clean, pillar, crumbs } from "/views/marketing-studio.js";
import { adsTab } from "/views/marketing-ads.js";
import { libraryTab } from "/views/marketing-library.js";

if (!document.querySelector('link[href="/views/marketing.css"]')) document.head.append($("link", { rel: "stylesheet", href: "/views/marketing.css" }));

const STATUS = { idea: ["Idea", ""], draft: ["Draft", "gold"], approved: ["Approved", "navy"], scheduled: ["Going out", "navy"], posted: ["Posted", "green"], failed: ["Failed", "late"] };
const status = (s) => tag(...(STATUS[s] || [label(s || ""), ""]));
const PLATFORM = { instagram: "Instagram", facebook: "Facebook", linkedin: "LinkedIn", tiktok: "TikTok", youtube: "YouTube", whatsapp: "WhatsApp" };
const CAMP = { planned: ["Planned", ""], live: ["Live", "green"], ended: ["Ended", "late"] };
const fail = (e) => toast(e.message, "bad");
const boss = () => can("owner", "manager");
const chans = (p) => (p.channels || []).map((c) => PLATFORM[c] || c).join(", ");
const iso = (d) => d.toISOString().slice(0, 10);
const addDays = (date, n) => { const d = new Date(date + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return iso(d); };
const monday = (date) => addDays(date, -((new Date(date + "T00:00:00Z").getUTCDay() + 6) % 7));
const select = (opts, value) => $("select", {}, ...opts.map(([v, t]) => $("option", { value: v, textContent: t, selected: String(v) === String(value ?? "") })));
const pick = (k, opts, v, all) => { const s = select([["", all], ...opts], v); s.ariaLabel = all; s.onchange = () => setParams({ [k]: s.value, id: "" }); return s; };
async function copy(text) { try { await navigator.clipboard.writeText(text); toast("Copied."); } catch { toast("This browser would not copy it. Select the text and copy it by hand.", "bad"); } }
let conf = null; // settings, platforms and the AI switch come from the server once per visit
async function settings(fresh) { if (!conf || fresh) conf = await api("GET", "marketing-settings"); return conf; }
const pillarsOf = (c, entity) => c.settings.find((s) => s.entity === entity)?.pillars || [];
const aiNote = (r) => toast(r.ai === false ? "Queued. The AI is not connected yet, so it runs once the key is added." : "Asked. The AI is writing it; the post page shows its progress and updates by itself.");
// Slide pictures (decision 152): what each slide got last time, Envato find for a slide without a photo, AI pictures (owners and managers; credits).
const AI_CREDITS = 330; // one AI picture (channels/shortlist/profile.json image_credits); at most one paid retry if Claude finds it faulty
const noPhoto = (p) => (p.slides_report || []).filter((r) => r.source === "text" && r.n < (p.slides || []).length); // the last slide is the SAVE THIS card: type only by design
function slideGot(p, n) {
  const r = (p.slides_report || []).find((x) => x.n === n); if (!r || !pics(p).length) return "";
  if (n === (p.slides || []).length) return $("small", { textContent: " · SAVE THIS card (type only)" });
  return $("small", { textContent: r.source === "text" ? " · Made as a text slide (no fitting photo)" : r.source === "ai" ? " · AI picture" : ` · Library photo ${r.source}` });
}
function envatoFind(p, n) {
  const sl = p.slides[n - 1] || {}, subject = /^(lib-|ai:)/i.test(sl.photo || "") ? sl.headline : sl.photo || sl.headline;
  ask(`Envato find for slide ${n}`, [{ key: "subject", label: "What the photo should show", value: subject, placeholder: "e.g. Dubai Marina skyline at dusk" }],
    async (v) => { await api("POST", "marketing-library", { op: "want", subject: v.subject, purpose: `Carousel slide ${n} of "${p.title}": ${sl.headline || ""}`.slice(0, 300), via: "slides", entity: p.entity });
      toast("Asked. The bot's Envato picks show in Marketing, Library, Photos to download, in a few minutes."); }, { save: "Find" });
}
/** Make the slides: Library photos that Claude agrees fit; for an owner or manager every other slide (not the SAVE THIS card)
 *  gets an AI picture, with no credit prompt (owner, 10 Dec: "lets not cap the spend here"). Staff: Library photos only. */
function makeSlides(p) {
  const n = (p.slides || []).length - 1, ai = boss() && n >= 1;
  return api("POST", `posts/${p.id}/slides`, ai ? { ai: Array.from({ length: n }, (_, i) => i + 1), credits_ok: true } : {})
    .then(() => { toast(ai ? "The slides are being made: Library photos that fit, AI pictures for the rest. They show here in 2 to 4 minutes." : "The slides are being made from the Library photos that fit: they show here in 2 to 4 minutes."); state.refresh(); }).catch(fail);
}
function aiPictures(p) {
  const boxes = noPhoto(p).map((r) => $("label", { className: "check" }, $("input", { type: "checkbox", value: String(r.n) }), `Slide ${r.n}: ${p.slides[r.n - 1]?.headline || ""}${r.want ? ` (${r.want})` : ""}`));
  dialog("AI pictures for slides without a photo", [note(`For an idea only (a deadline, paperwork, growth): never for a real place, brand or person. Those get a real photo: use Envato find. Each picture uses ElevenLabs credits (about ${AI_CREDITS}). Claude checks each picture; the slide says "AI picture". A picture already made for this channel is reused for free when it fits.`), ...boxes],
    async () => { const ai = boxes.map((b) => b.firstChild).filter((i) => i.checked).map((i) => +i.value);
      if (!ai.length) throw new Error("Tick at least one slide");
      await api("POST", `posts/${p.id}/slides`, { ai, credits_ok: true }); toast("The slides are being made with the AI pictures: they show here in 3 to 8 minutes."); state.refresh(); }, { save: "Make them" });
}
const KIND = { "content.draft": "writing this post", "content.repurpose": "reworking this post for other channels" };
/** The AI's work on a post: a live "writing..." line that checks every few seconds and reloads the page when the AI is done. */
/** While the slides are made: a live line that checks every few seconds and reloads the page when they are ready (or failed),
 *  so the new pictures and the Make the slides again button show without a manual refresh. */
function slidesBusy(p) {
  const text = $("span"), box = $("p", { className: "mk-busy", role: "status" }, $("span", { className: "mk-spin", ariaHidden: "true" }), text), t0 = Date.now();
  const say = () => { const s = Math.round((Date.now() - t0) / 1000);
    text.textContent = `The slides are being made${s >= 5 ? `: ${s < 60 ? `${s} seconds` : `${Math.round(s / 60)} minute(s)`} so far` : ""}. This page updates by itself.` + (s > 600 ? " It is taking longer than usual; if nothing changes, tell Claude." : ""); };
  say();
  const tick = async () => { if (!box.isConnected) return;
    const now = (await api("GET", `posts/${p.id}`).catch(() => null))?.record;
    if (now && !["queued", "making"].includes(now.slides_state)) return state.refresh();
    say(); setTimeout(tick, 5000); };
  setTimeout(tick, 5000);
  return box;
}
async function aiStatus(p) {
  const { jobs, ai } = await api("GET", `marketing-jobs?post=${p.id}`).catch(() => ({ jobs: [] })), j = jobs[0];
  if (!j) return null;
  const age = (t) => Math.round((Date.now() - new Date(t).getTime()) / 1000), ago = (t) => { const a = age(t); return a < 60 ? `${a} seconds` : `${Math.round(a / 60)} minute(s)`; };
  if (["queued", "running"].includes(j.status)) {
    const text = $("span"), box = $("p", { className: "mk-busy", role: "status" }, $("span", { className: "mk-spin", ariaHidden: "true" }), text);
    const say = (job) => { text.textContent = !ai ? "Waiting: the AI is not connected yet, so this runs once the key is added."
      : `The AI is ${KIND[job.kind] || "working on this post"}${job.status === "queued" ? " (in the queue)" : ""}: ${ago(job.created_at)} so far. This page updates by itself.`
        + (age(job.created_at) > 240 ? " It is taking longer than usual; if nothing changes, see Automation, Queue, or ask again." : ""); };
    say(j);
    const tick = async () => { if (!box.isConnected) return;
      const now = (await api("GET", `marketing-jobs?post=${p.id}`).catch(() => ({ jobs: [] }))).jobs.find((x) => x.id === j.id);
      if (now && !["queued", "running"].includes(now.status)) return state.refresh();
      say(now || j); setTimeout(tick, 4000); };
    setTimeout(tick, 4000);
    return box;
  }
  if (age(j.done_at || j.created_at) > 86400) return null;
  if (j.status === "failed") return $("p", { className: "mk-flag", textContent: `The AI could not finish ${KIND[j.kind] || "its work"} (${ago(j.done_at || j.created_at)} ago): ${j.error || "unknown error"}. Ask again, or write it with Change.` });
  if (j.result?.skipped || j.result?.error) return $("p", { className: "mk-flag", textContent: `The AI's wording was not used: ${j.result.skipped || j.result.error}.` });
  if (age(j.done_at) < 600) return $("p", { className: "mk-done", textContent: j.kind === "content.repurpose" ? `The AI made ${(j.result?.post_ids || []).length} new draft(s) for other channels: see Studio, Posts.` : "The AI has written this post: check the wording below, change anything, then Approve." });
  return null;
}
/** What a reel or post button did: done now (an owner or manager) or waiting in Approvals. */
const slidesText = (sl) => (sl || []).map((x) => [x.headline, x.body, x.photo && `Photo: ${x.photo}`].filter(Boolean).join("\n")).join("\n\n");
const pics = (p) => String(p.assets || "").split(/\n/).map((a) => a.trim()).filter(Boolean);
const isPic = (u) => /^https:\/\/media\.reva-works\.com\/.+\.(jpe?g|png|webp)$/i.test(u);
const decided = (r, done) => toast(r.waiting ? "Waiting in Automation, Approvals for an owner or a manager." : done);

// ---------- one post ----------
async function editPost(p, preset = {}) {
  const c = await settings(), v = p || { entity: state.entity || state.me.entities[0], kind: "text", status: "idea", channels: [], ...preset };
  const camps = (await api("GET", scoped("campaigns"))).campaigns.filter((x) => x.status !== "ended" || x.id === v.campaign_id);
  const pillarOpts = (e) => [{ value: "", label: "No pillar" }, ...pillarsOf(c, e).map((x) => ({ value: x, label: x }))];
  const boxes = c.platforms.map((pl) => $("label", { className: "check" }, $("input", { type: "checkbox", value: pl, checked: (v.channels || []).includes(pl) }), PLATFORM[pl] || pl));
  const fields = [...(p ? [] : entityField(v.entity)), { key: "title", label: "Working title", value: v.title, required: true, hint: "For the team; not posted" },
    { key: "kind", label: "Kind", options: c.kinds.filter((k) => c.post_kinds.includes(k) || k === v.kind).map((k) => ({ value: k, label: label(k) })), value: v.kind, hint: v.kind === "reel" ? null : "Carousel: write the slides below, then Make the slides. Reels are made in Studio with the reels bot" }, { key: "pillar", label: "Pillar", options: pillarOpts(v.entity), value: v.pillar || "" },
    { key: "campaign_id", label: "Campaign", options: [{ value: "", label: "None" }, ...camps.map((x) => ({ value: String(x.id), label: `${x.name} (${ENTITY[x.entity] || x.entity})` }))], value: v.campaign_id ? String(v.campaign_id) : "" },
    { key: "planned_date", label: "Planned day", type: "date", value: v.planned_date }, { key: "planned_time", label: "Time", type: "time", value: v.planned_time, hint: "Empty: any time that day" },
    { key: "hook", label: "Hook", value: v.hook, hint: "The first line, or the first three seconds of a reel" }, { key: "caption", label: "Caption", type: "textarea", rows: 5, value: v.caption },
    { key: "hashtags", label: "Hashtags", value: v.hashtags }, { key: "script", label: "Reel script", type: "textarea", rows: 5, value: v.script, hint: "Reels only: the spoken words" },
    { key: "slides", label: "Slides (carousels)", type: "textarea", rows: 6, value: slidesText(v.slides), hint: "One block per slide, an empty line between. First line: the headline; then the text; a line \"Photo: <words or lib-id>\" picks a Library photo. The first slide is the cover, the last one SAVE THIS" },
    { key: "assets", label: "Pictures", type: "textarea", rows: 2, value: v.assets, hint: "One address per line: a photo from Marketing, Library (Instagram needs at least one). A carousel's slides land here by themselves" }, { key: "reel_id", label: "Reel run id", value: v.reel_id, hint: "From the reels bot, once the reel is made" },
    { key: "notes", label: "Notes for the team", type: "textarea", rows: 2, value: v.notes }];
  const shown = ["idea", "draft", "approved", "failed"].includes(v.status) || !p;
  if (!shown) return toast("This post is on its way out, so it can no longer change.", "bad");
  ask(p ? `Change: ${p.title}` : "New post", fields, (x) => {
    const body = { ...x, channels: boxes.map((b) => b.firstChild).filter((i) => i.checked).map((i) => i.value), campaign_id: x.campaign_id ? +x.campaign_id : null,
      planned_date: x.planned_date || null, planned_time: x.planned_time || null, reel_id: x.reel_id || null };
    return p ? api("PATCH", `posts/${p.id}`, body) : api("POST", "posts", body).then((r) => setTimeout(() => go(r.record.id)));
  }, { wide: true });
  const form = document.getElementById("form"), at = form.querySelector('[name="kind"]')?.closest("label");
  at?.after($("fieldset", { className: "mk-chans" }, $("legend", { textContent: "Channels" }), ...boxes));
  const ent = form.querySelector('[name="entity"]'), pil = form.querySelector('[name="pillar"]');
  if (ent && pil) ent.onchange = () => pil.replaceChildren(...pillarOpts(ent.value).map((o) => $("option", { value: o.value, textContent: o.label })));
}
const go = (id) => { location.hash = `#/marketing/Studio?post=${id}`; };

function results(p) {
  const keys = ["views", "likes", "comments", "shares", "saves", "leads"];
  ask(`Results: ${p.title}`, keys.map((k) => ({ key: k, label: label(k), type: "number", value: p[k] ?? "", hint: k === "leads" ? "Enquiries that came from this post" : null })),
    (v) => api("PATCH", `posts/${p.id}`, Object.fromEntries(keys.filter((k) => v[k] !== "").map((k) => [k, Math.max(0, Math.round(+v[k]))]))));
}
async function postPage(id) {
  const [{ record: p, events }, c] = await Promise.all([api("GET", `posts/${id}`), settings()]), w = writer(), open = ["idea", "draft"].includes(p.status);
  const manual = (p.delivery || []).filter((d) => d.via === "manual" && !d.done), reel = p.kind === "reel", carousel = p.kind === "carousel";
  const unmade = carousel && p.status === "approved" && !pics(p).length; // approved before its slides were made (decision 164)
  const studio = reel && p.reel_id ? (await api("GET", scoped("marketing-studio")).catch(() => ({ reels: [] }))).reels.find((r) => r.reel_run === String(p.reel_id) || r.run_id === String(p.reel_id)) : null;
  const rework = () => { const boxes = c.platforms.filter((x) => !(p.channels || []).includes(x)).map((pl) => $("label", { className: "check" }, $("input", { type: "checkbox", value: pl }), PLATFORM[pl]));
    dialog("Rework for other channels", [note("The AI writes one draft per channel, each as a new post linked to this one."), ...boxes],
      async () => aiNote(await api("POST", `posts/${p.id}/repurpose`, { channels: boxes.map((b) => b.firstChild).filter((i) => i.checked).map((i) => i.value) })), { save: "Ask the AI" }); };
  const actions = [btn("Back to Studio", () => { location.hash = "#/marketing/Studio"; }, "ghost"),
    w && ["idea", "draft", "approved", "failed"].includes(p.status) && btn("Change", () => editPost(p)),
    w && open && !reel && btn("AI: write it", () => ask("Ask the AI to write this post", [{ key: "note", label: "Anything to add", type: "textarea", rows: 3, placeholder: "e.g. mention the new free zone fees" }],
      async (v) => aiNote(await api("POST", `posts/${p.id}/draft`, v)), { save: "Ask the AI" }), "ghost"),
    w && p.status === "idea" && btn("Move to draft", act(() => api("PATCH", `posts/${p.id}`, { status: "draft" })), "ghost"),
    boss() && open && !(p.flags || []).length && btn("Approve", act(() => api("PATCH", `posts/${p.id}`, { status: "approved" })), "gold"),
    w && p.status === "approved" && btn("Back to draft", act(() => api("PATCH", `posts/${p.id}`, { status: "draft" })), "ghost"),
    w && !reel && !unmade && ["approved", "failed"].includes(p.status) && btn(p.status === "failed" ? "Try again" : "Ready to post", () => api("POST", `posts/${p.id}/publish`, {})
      .then((r) => { const bot = r.done?.bot || [], hand = r.done?.manual || [], names = (l) => l.map((m) => PLATFORM[m] || m).join(", ");
        decided(r, [bot.length && `Posting to ${names(bot)} now: it shows here in a few minutes.`, hand.length && `Copy the text, put it up by hand on ${names(hand)}, then tick it off.`].filter(Boolean).join(" ")); state.refresh(); }).catch(fail), "gold"),
    w && carousel && (open || unmade) && (p.slides || []).length >= 2 && !["queued", "making"].includes(p.slides_state) && btn(pics(p).length ? "Make the slides again" : "Make the slides",
      () => makeSlides(p), pics(p).length ? "ghost" : "gold"),
    boss() && carousel && open && noPhoto(p).length > 0 && !["queued", "making"].includes(p.slides_state) && btn("AI pictures", () => aiPictures(p), "ghost"),
    boss() && p.status === "scheduled" && manual.some((d) => ["facebook", "instagram"].includes(d.platform)) && btn("Post via the Desk", () => api("POST", `posts/${p.id}/reroute`, {})
      .then((r) => { toast(`Posting to ${r.bot.map((m) => PLATFORM[m] || m).join(" and ")} now: it shows here in a few minutes.`); state.refresh(); }).catch(fail), "gold"),
    w && manual.length && btn("Mark as posted", act(() => api("POST", `posts/${p.id}/posted`, {})), "gold"),
    btn("Copy the text", () => copy([p.hook, p.caption, p.hashtags].filter(Boolean).join("\n\n")), "ghost"),
    w && !reel && (p.caption || p.script) && btn("Rework for other channels", rework, "ghost"),
    reel && studio && btn("Open the reel in Studio", () => { location.hash = `#/marketing/Studio?id=${studio.id}`; }, "gold"),
    w && p.status === "posted" && btn("Log results", () => results(p), "gold"),
    boss() && !["scheduled", "posted"].includes(p.status) && btn("Delete", act(async () => { if (confirm(`Delete "${p.title}"?`)) { await api("DELETE", `posts/${p.id}`); setParams({ post: "" }); } }), "no")];
  const camp = p.campaign_id && (await api("GET", `campaigns/${p.campaign_id}`).then((r) => r.record).catch(() => null)), busy = await aiStatus(p);
  return [crumbs({ text: "Studio", go: "#/marketing/Studio" }, { text: p.title }), head(p.title, ...actions.filter(Boolean)), busy,
    reel && note(studio ? "This reel is made and published in Marketing, Studio. It is ticked off here when the bot reports it published." : "Reels are made and published in Marketing, Studio. Use Put on the calendar on a finished reel there to link it to a calendar day."),
    (p.flags || []).length > 0 && $("p", { className: "mk-flag", textContent: p.flags.join(". ") + ". It cannot be approved or posted until the wording changes." }),
    p.status === "failed" && p.fail_reason && $("p", { className: "mk-flag", textContent: `It did not go out: ${p.fail_reason}` }),
    unmade && $("p", { className: "mk-flag", textContent: "This carousel was approved before its slides were made, so it has no pictures yet. Make the slides: it goes back to draft, and you approve it again once you have seen the slides." }),
    split(section("The post", facts([["Entity", ENTITY[p.entity]], ["Status", status(p.status)], ["Kind", label(p.kind)], ["Channels", chans(p) || "None chosen yet"], ["Pillar", p.pillar],
        ["Planned", p.planned_date && `${day(p.planned_date)}${p.planned_time ? " at " + p.planned_time : ""}`], ["Campaign", camp?.name], ["Reel", p.reel_id], ["Made by", p.origin === "ai" ? "The AI, for a person to check" : null], ["Notes", p.notes]]),
        p.hook && $("p", { className: "mk-hook", textContent: p.hook }), p.caption && $("pre", { textContent: p.caption }), p.hashtags && $("p", { className: "mk-tags", textContent: p.hashtags }),
        p.script && [$("h3", { textContent: "Reel script" }), $("pre", { textContent: p.script })],
        carousel && (p.slides || []).length > 0 && [$("h3", { textContent: `Slides (${p.slides.length})` }), $("ol", {}, ...p.slides.map((x, i) => $("li", {}, $("b", { textContent: x.headline }), x.body ? ` ${x.body}` : "",
          x.photo ? $("small", { textContent: ` · Photo: ${/^ai:/i.test(x.photo) ? "the AI picture made for it" : x.photo}` }) : "", slideGot(p, i + 1),
          w && open && noPhoto(p).some((r) => r.n === i + 1) && btn("Envato find", () => envatoFind(p, i + 1), "ghost small"))))],
        carousel && w && open && noPhoto(p).length > 0 && !["queued", "making"].includes(p.slides_state) && note(`${noPhoto(p).length} slide(s) had no fitting Library photo and are text slides. Envato find looks for a real photo (a person downloads it into the Library, then Make the slides again)${boss() ? "; AI pictures makes one for an idea, for ElevenLabs credits" : ""}.`),
        carousel && ["queued", "making"].includes(p.slides_state) && slidesBusy(p),
        carousel && p.slides_state === "failed" && $("p", { className: "mk-flag", textContent: `The slides could not be made: ${p.slides_error || "unknown error"}` }),
        p.assets && [$("h3", { textContent: "Pictures" }), $("div", { className: "mk-covers" }, ...pics(p).map((a) => isPic(a) ? $("a", { href: a, target: "_blank", rel: "noopener" }, $("img", { src: a, alt: "", loading: "lazy", style: "width:150px;height:auto;border-radius:6px;margin:0 8px 8px 0" }))
          : $("p", {}, /^https:\/\//.test(a) ? $("a", { href: a, target: "_blank", rel: "noopener", textContent: a }) : a)))],
        !p.hook && !p.caption && !p.script && note("No wording yet. Write it with Change, or let the AI write a first draft.")),
      section("Going out", (p.delivery || []).length ? list(p.delivery, (d) => row(PLATFORM[d.platform] || d.platform, [d.via === "github.dispatch" ? "Reels bot" : d.via === "meta" ? "By the Desk" : "By hand", " ",
            d.done ? tag("Done", "green") : d.error ? tag("Failed", "late") : tag(d.via === "meta" ? "Posting" : "Waiting", "gold"), d.url ? [" ", $("a", { href: d.url, target: "_blank", rel: "noopener", textContent: "Open" })] : null],
          w && d.via === "manual" && !d.done && btn("Posted", act(() => api("POST", `posts/${p.id}/posted`, { platform: d.platform })), "ghost small")), "")
        : note(reel ? "The reels bot publishes this reel from Studio and ticks it off here." : "Once approved, Ready to post sends it to Facebook and Instagram when they are connected (Marketing, Settings). Other channels: copy the text, put it up by hand and tick it off here."),
        p.status === "posted" && facts([["Posted", when(p.posted_at)], ["Views", p.views], ["Likes", p.likes], ["Comments", p.comments], ["Shares", p.shares], ["Saves", p.saves], ["Leads", p.leads], ["Results logged", p.results_at && when(p.results_at)]]),
        $("h3", { textContent: "History" }), list(events.slice(0, 12), (e) => row(label(e.action), [when(e.at), e.actor].filter(Boolean).join(" · ")), "No changes yet.")))];
}

// ---------- tabs ----------
const postCols = [{ label: "Planned", get: (p) => (p.planned_date ? day(p.planned_date) : "") }, { label: "Title", get: (p) => [p.title, (p.flags || []).length ? $("small", { className: "mk-bad", textContent: " Wording to fix" }) : null] },
  { label: "Entity", get: (p) => etag(p.entity) }, { label: "Kind", get: (p) => label(p.kind) }, { label: "Channels", get: chans }, { label: "Status", get: (p) => status(p.status) }];

export default { id: "marketing", label: "Marketing", group: "Departments", area: "marketing", tabs: {
  Overview: async () => {
    const old = /^#\/marketing\/Posts(?:\?id=(\d+))?/.exec(location.hash); // the Posts tab moved into Studio (decision 148)
    if (old) { location.replace(old[1] ? `#/marketing/Studio?post=${old[1]}` : "#/marketing/Studio"); return []; }
    const [dash, r, c] = await Promise.all([api("GET", scoped("dashboard")).then((d) => d.sections.find((s) => s.id === "marketing") || { tiles: [] }), api("GET", scoped("marketing-report?days=30")), settings(true)]);
    const { posts } = await api("GET", scoped("posts")), soon = posts.filter((p) => p.planned_date && p.planned_date >= today() && p.planned_date <= addDays(today(), 7) && p.status !== "posted");
    const todo = posts.filter((p) => p.status === "draft" || (p.status === "scheduled" && (p.delivery || []).some((d) => d.via === "manual" && !d.done)) || (p.flags || []).length);
    return [head("Marketing", writer() && btn("Create", () => create(), "gold"), writer() && btn("Plan next week with the AI", () => planWeek(), "ghost")),
      tiles(dash.tiles),
      !c.ai && note("The AI is not connected yet: planning and drafting wait until the key is added. Everything else works."),
      split(section("Next seven days", table(postCols.slice(0, 2).concat(postCols.slice(4)), soon, { onRow: (p) => go(p.id), empty: "Nothing planned for the next week. Add a post, or ask the AI for a week of ideas." })),
        section("Needs a person", list(todo.slice(0, 12), (p) => row(p.title, [etag(p.entity), (p.flags || []).length ? tag("Wording to fix", "late") : p.status === "draft" ? tag("To approve", "gold") : tag("Post by hand", "red")], btn("Open", () => go(p.id), "ghost small")),
          "Nothing waiting. Drafts to approve and posts to put up by hand appear here."))),
      section("Last 30 days", tiles([{ label: "Posted", value: r.totals.posted }, { label: "Leads", value: r.totals.leads, tone: "green" }, { label: "Won", value: r.totals.won, hint: money(r.totals.won_value) },
        { label: "Cost per lead", value: r.totals.cost_per_lead != null ? money(r.totals.cost_per_lead) : "n/a", hint: r.totals.spent ? `${money(r.totals.spent)} spent` : "no spend logged" }]))];
  },
  Studio: async ({ params }) => {
    if (params.post) return postPage(params.post);
    if (params.id) return studioReel(params.id);
    return studioHome();
  },
  Calendar: async ({ params }) => {
    const start = monday(params.week || today()), end = addDays(start, 6), { posts } = await api("GET", scoped("posts"));
    const days = [...Array(7)].map((_, i) => addDays(start, i)), unplanned = posts.filter((p) => !p.planned_date && ["idea", "draft"].includes(p.status));
    const cols = days.map((d) => ({ title: new Date(d + "T00:00:00Z").toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }), cls: d === today() ? "mk-today" : "",
      items: posts.filter((p) => p.planned_date === d).sort((a, b) => String(a.planned_time || "").localeCompare(String(b.planned_time || ""))) }));
    const card = (p) => cardBtn(p.title, [status(p.status), " ", p.planned_time || "", " ", chans(p), state.me.entities.length > 1 && !state.entity ? [" ", etag(p.entity)] : null], () => go(p.id));
    return [head(`Week of ${day(start)}`, btn("Previous", () => setParams({ week: addDays(start, -7) }), "ghost"), btn("This week", () => setParams({ week: "" }), "ghost"), btn("Next", () => setParams({ week: addDays(start, 7) }), "ghost"),
        writer() && btn("New post", () => editPost(null, { planned_date: start === monday(today()) ? today() : start > today() ? start : null }), "gold"), writer() && btn("AI: plan this week", () => planWeek(start), "ghost")),
      note(`${posts.filter((p) => p.planned_date >= start && p.planned_date <= end).length} post(s) this week. Open a post to write, approve or post it.`),
      board(cols, card),
      unplanned.length > 0 && section("Not on a day yet", list(unplanned, (p) => row(p.title, [etag(p.entity), status(p.status)], btn("Open", () => go(p.id), "ghost small"))))];
  },
  Campaigns: async () => {
    const { campaigns } = await api("GET", scoped("campaigns")), r = await api("GET", scoped("marketing-report?days=365")), by = Object.fromEntries(r.by_campaign.map((x) => [x.id, x]));
    const edit = (x) => ask(x ? `Change: ${x.name}` : "New campaign", [...(x ? [] : entityField()), { key: "name", label: "Name", value: x?.name, required: true }, { key: "goal", label: "Goal", value: x?.goal, placeholder: "e.g. 20 enquiries for free zone setups" },
      { key: "code", label: "Tracking code", value: x?.code, hint: "Goes in the link; empty: made from the name" }, { key: "source", label: "Main source", value: x?.source, placeholder: "e.g. instagram" },
      { key: "status", label: "Status", options: Object.entries(CAMP).map(([value, [l]]) => ({ value, label: l })), value: x?.status || "planned" },
      { key: "start_date", label: "Starts", type: "date", value: x?.start_date }, { key: "end_date", label: "Ends", type: "date", value: x?.end_date },
      { key: "budget", label: "Budget", type: "number", value: x?.budget ?? "" }, { key: "spent", label: "Spent so far", type: "number", value: x?.spent ?? "" }, { key: "notes", label: "Notes", type: "textarea", rows: 3, value: x?.notes }],
      (v) => { const body = { ...v, budget: v.budget === "" ? null : +v.budget, spent: v.spent === "" ? null : +v.spent, start_date: v.start_date || null, end_date: v.end_date || null };
        return x ? api("PATCH", `campaigns/${x.id}`, body) : api("POST", "campaigns", body); });
    const open = (x) => { const t = by[x.id] || {};
      dialog(x.name, [facts([["Entity", ENTITY[x.entity]], ["Status", tag(...(CAMP[x.status] || [x.status]))], ["Goal", x.goal], ["Dates", [day(x.start_date), day(x.end_date)].filter(Boolean).join(" to ")], ["Budget", money(x.budget, x.currency)], ["Spent", money(x.spent, x.currency)],
          ["Posts", t.posts], ["Leads", t.leads], ["Won", t.won ? `${t.won} (${money(t.won_value, x.currency)})` : null], ["Cost per lead", t.cost_per_lead != null ? money(t.cost_per_lead, x.currency) + (t.cost_is_budget ? " (from the budget)" : "") : null], ["Notes", x.notes]]),
        $("h3", { textContent: "Tracking link" }), $("pre", { textContent: x.link }), note("Use this link in bios and posts for this campaign; enquiries that arrive through it are counted here."),
        $("div", { className: "a" }, btn("Copy the link", () => copy(x.link), "ghost small"), writer() && btn("Change", () => { closeDialog(); edit(x); }, "ghost small"),
          boss() && btn("Delete", act(async () => { if (confirm(`Delete ${x.name}?`)) { await api("DELETE", `campaigns/${x.id}`); closeDialog(); } }), "no small"))], null, { wide: true }); };
    return [head("Campaigns", writer() && btn("New campaign", () => edit(), "gold")),
      table([{ label: "Campaign", get: (x) => x.name }, { label: "Entity", get: (x) => etag(x.entity) }, { label: "Status", get: (x) => tag(...(CAMP[x.status] || [x.status])) }, { label: "Dates", get: (x) => [day(x.start_date), day(x.end_date)].filter(Boolean).join(" to ") },
        { label: "Posts", get: (x) => String(by[x.id]?.posts ?? 0), num: true }, { label: "Leads", get: (x) => String(by[x.id]?.leads ?? 0), num: true }, { label: "Cost per lead", get: (x) => (by[x.id]?.cost_per_lead != null ? money(by[x.id].cost_per_lead, x.currency) : ""), num: true }],
        campaigns, { onRow: open, empty: "No campaigns yet. A campaign gives its posts one tracking link, so the leads it brings are counted." })];
  },
  Ads: adsTab,
  Library: libraryTab,
  Reports: async ({ params }) => {
    const days = +params.days || 90, r = await api("GET", scoped(`marketing-report?days=${days}`)), cur = (r.by_campaign[0]?.currency) || "AED";
    return [head("Reports", pick("days", [["30", "Last 30 days"], ["365", "Last year"]], String(params.days || ""), "Last 90 days")),
      note("Leads are sales records with a source, a campaign or a reel. Record the source on every new lead so this stays true."),
      tiles([{ label: "Leads", value: r.totals.leads, tone: "green" }, { label: "Won", value: r.totals.won, hint: money(r.totals.won_value, cur) }, { label: "Posted", value: r.totals.posted },
        { label: "Cost per lead", value: r.totals.cost_per_lead != null ? money(r.totals.cost_per_lead, cur) : "n/a", hint: r.totals.spent ? `${money(r.totals.spent, cur)} spent` : "no spend logged" }]),
      section("Posts per week", table([{ label: "Week of", get: (x) => day(x.week) }, { label: "Posted", get: (x) => String(x.posted), num: true }, { label: "Planned", get: (x) => String(x.planned), num: true }], r.posts_per_week)),
      split(section("Leads by source", bars(r.by_source.map((x) => ({ label: x.source, value: x.leads, note: x.won ? `${x.won} won` : "" })))),
        section("Pillars", table([{ label: "Pillar", get: (x) => x.pillar }, { label: "Posts", get: (x) => String(x.posts), num: true }, { label: "Avg views", get: (x) => x.avg_views.toLocaleString("en-GB"), num: true }, { label: "Leads", get: (x) => String(x.leads), num: true }],
          r.pillars, { empty: "No posted results yet. Log views and leads on posted posts." }))),
      section("Campaigns", table([{ label: "Campaign", get: (x) => x.name }, { label: "Entity", get: (x) => etag(x.entity) }, { label: "Posts", get: (x) => String(x.posts), num: true }, { label: "Views", get: (x) => x.views.toLocaleString("en-GB"), num: true },
        { label: "Leads", get: (x) => String(x.leads), num: true }, { label: "Won", get: (x) => money(x.won_value, x.currency), num: true }, { label: "Per lead", get: (x) => (x.cost_per_lead != null ? money(x.cost_per_lead, x.currency) : ""), num: true }], r.by_campaign,
        { empty: "No campaigns yet." })),
      section("Leads by reel", table([{ label: "Reel", get: (x) => x.title || x.reel_id }, { label: "Leads", get: (x) => String(x.leads), num: true }, { label: "Won", get: (x) => String(x.won), num: true }, { label: "Won value", get: (x) => money(x.won_value), num: true }],
        r.by_reel, { onRow: (x) => x.post_id && go(x.post_id), empty: "No leads linked to a reel yet. Leads from the reels bots carry the reel's run id." }))];
  },
  Settings: async () => {
    const c = await settings(true), { channels } = await api("GET", scoped("channels")), b = boss();
    const edit = (s) => ask(`Settings: ${ENTITY[s.entity]}`, [{ key: "pillars", label: "Content pillars", type: "textarea", rows: 4, value: s.pillars.join("\n"), hint: "One per line" },
      { key: "voice", label: "Brand voice", type: "textarea", rows: 4, value: s.voice, hint: "How the AI should write" }, { key: "posts_per_week", label: "Posts a week", type: "number", value: s.posts_per_week, hint: "The Content planner fills the gap" },
      { key: "reel_channel", label: "Reels bot channel", value: s.reel_channel, hint: "The bot's channel folder, e.g. shortlist. Empty: no reels for this entity" },
      { key: "banned_words", label: "Words never to use", type: "textarea", rows: 2, value: s.banned_words.join(", "), hint: s.fixed_rules.length ? `Always blocked as well: ${s.fixed_rules.join(", ")}` : "Separated by commas" },
      { key: "ads_monthly_budget", label: "Monthly ad budget", type: "number", value: s.ads_monthly_budget ?? "", hint: "The Ads guard warns at 80% and 100%. Empty: no warning" },
      { key: "ads_target_cpl", label: "Target cost per result", type: "number", value: s.ads_target_cpl ?? "", hint: "Per lead or chat from an ad. The Ads guard flags ads far above it" }],
      (v) => api("POST", "marketing-settings", { ...v, entity: s.entity, posts_per_week: +v.posts_per_week || 0 }));
    const editCh = (x) => ask(x ? `Channel: ${PLATFORM[x.platform]}` : "New channel", [...(x ? [] : entityField()), ...(x ? [] : [{ key: "platform", label: "Platform", options: c.platforms.map((p) => ({ value: p, label: PLATFORM[p] || p })) }]),
      { key: "handle", label: "Account name", value: x?.handle, placeholder: "@account" }, { key: "url", label: "Page address", value: x?.url, placeholder: "https://" },
      { key: "status", label: "Posting", options: [{ value: "manual", label: "By hand (copy and post)" }, { value: "connected", label: "By the Desk (Facebook and Instagram only)" }, { value: "paused", label: "Paused" }], value: x?.status || "manual" }, { key: "notes", label: "Notes", type: "textarea", rows: 2, value: x?.notes }],
      (v) => { const body = { ...v, url: v.url || null, connector: v.status === "connected" ? c.meta_connector : null }; return x ? api("PATCH", `channels/${x.id}`, body) : api("POST", "channels", body); });
    return [head("Settings", b && btn("New channel", () => editCh(), "gold")),
      ...c.settings.filter((s) => !state.entity || s.entity === state.entity).map((s) => section(ENTITY[s.entity], facts([["Pillars", s.pillars.join(", ")], ["Brand voice", s.voice], ["Posts a week", String(s.posts_per_week)],
        ["Reels bot channel", s.reel_channel || "Not set"], ["Words never to use", [...s.fixed_rules, ...s.banned_words].join(", ") || null],
        ["Monthly ad budget", s.ads_monthly_budget != null ? money(s.ads_monthly_budget) : "Not set"], ["Target cost per result", s.ads_target_cpl != null ? money(s.ads_target_cpl) : "Not set"]]), b && $("div", { className: "a" }, btn("Change", () => edit(s), "ghost small")))),
      section("Channels", table([{ label: "Platform", get: (x) => PLATFORM[x.platform] || x.platform }, { label: "Entity", get: (x) => etag(x.entity) }, { label: "Account", get: (x) => x.handle || "" },
        { label: "Posting", get: (x) => (x.status === "connected" ? tag("By the Desk", "green") : x.status === "paused" ? tag("Paused", "late") : tag("By hand")) }],
        channels, { onRow: b ? editCh : null, empty: "No channels yet. List each account; posts are copied and put up by hand." })),
      note("Facebook and Instagram set to By the Desk are posted from Studio with the Desk's Meta key once a post is approved and Ready to post is tapped. Other channels are put up by hand and ticked off on the post. Reels are published by the reels bot from Studio."),
      can("owner") && section("Start afresh", note("Empties Marketing for testing: every post and idea, campaigns that have no leads, and the Studio's reels and topics. Waiting approvals and queued bot runs are withdrawn. Settings and channels stay. Nothing already published is touched."),
        $("div", { className: "a" }, btn("Empty Marketing", () => ask("Empty Marketing", [...entityField(state.entity), { key: "confirm", label: "Type START AFRESH to confirm", required: true }],
          async (v) => { const r = await api("POST", "marketing-reset", v); conf = null;
            toast(`Emptied: ${r.posts} post(s), ${r.reels} reel(s), ${r.cards} studio card(s), ${r.campaigns} campaign(s)${r.campaigns_kept ? ` (${r.campaigns_kept} kept: they have leads)` : ""}; ${r.approvals} approval(s) and ${r.runs} bot run(s) withdrawn.`); },
          { save: "Empty it" }), "no")))];
  },
} };

/** Studio's Create (decision 169): choose the format, type the subject, and it is written straight away. A reel goes to the
 *  reels bot (a fact-checked script card for exactly that subject, no Scout); a carousel, static image or text post is written
 *  by the AI and opens on its post page. Every approval gate after this is unchanged. */
const FORMATS = [["reel", "Reel"], ["carousel", "Carousel"], ["image", "Static image"], ["text", "Text post"]];
const FORMAT = Object.fromEntries(FORMATS);
async function create(preset = {}) {
  const c = await settings(), ents = state.me.entities, first = preset.entity || state.entity || ents[0];
  const reelOk = (e) => !!c.settings.find((x) => x.entity === e)?.reel_channel;
  let kind = preset.kind || (reelOk(first) ? "reel" : "carousel");
  const chips = $("div", { className: "mk-formats", role: "radiogroup", ariaLabel: "Format" }), say = $("p", { className: "note" });
  const subject = $("textarea", { name: "brief", rows: 3, required: true, value: preset.brief || "", placeholder: "e.g. what are SPVs, with 3 examples of their uses" });
  const ent = ents.length > 1 ? $("select", { name: "entity" }, ...ents.map((e) => $("option", { value: e, textContent: ENTITY[e], selected: e === first }))) : null;
  const pil = $("select", { name: "pillar" }), boxes = $("fieldset", { className: "mk-chans" }, $("legend", { textContent: "Channels (empty: the company's own)" }),
    ...c.platforms.map((pl) => $("label", { className: "check" }, $("input", { type: "checkbox", value: pl }), PLATFORM[pl] || pl)));
  const postOnly = $("div", {}, $("label", {}, "Pillar (optional)", pil), boxes);
  const entity = () => ent?.value || first;
  const draw = () => {
    for (const b of chips.children) { const on = b.dataset.k === kind; b.setAttribute("aria-checked", String(on)); b.classList.toggle("on", on); }
    pil.replaceChildren($("option", { value: "", textContent: "Let the AI choose" }), ...pillarsOf(c, entity()).map((x) => $("option", { value: x, textContent: x })));
    postOnly.hidden = kind === "reel";
    say.textContent = kind === "reel" ? (reelOk(entity()) ? "The reels bot researches this subject and writes a fact-checked script (no topic search). It lands in Studio as the script card in a few minutes. No voice credits until you approve the script."
      : `${ENTITY[entity()]} has no reels bot yet (Marketing, Settings). Choose another format.`)
      : `The AI writes the ${FORMAT[kind].toLowerCase()} now${kind === "carousel" ? ", slides included" : ""}; it opens on its page to check, approve${kind === "carousel" ? ", Make the slides" : ""} and Ready to post.`;
  };
  chips.append(...FORMATS.map(([k, l]) => { const b = $("button", { type: "button", role: "radio", className: "mk-format", textContent: l, onclick: () => { kind = k; draw(); } }); b.dataset.k = k; return b; }));
  if (ent) ent.onchange = draw;
  draw();
  dialog("Create", [$("label", {}, "Format"), chips, $("label", {}, "Subject or brief", subject), ent && $("label", {}, "Company", ent), postOnly, say], async () => {
    const body = { entity: entity(), kind, brief: subject.value, pillar: pil.value || undefined, channels: [...boxes.querySelectorAll("input:checked")].map((i) => i.value) };
    const r = await api("POST", "marketing-create", body);
    if (kind === "reel") return toast(r.waiting ? "Waiting in Approvals for an owner or a manager." : "The reels bot is writing the script; it appears under Needs you when ready (3 to 15 minutes).");
    toast(r.ai === false ? "Made. The AI is not connected yet, so it writes it once the key is added." : "The AI is writing it; the page updates by itself.");
    setTimeout(() => go(r.post_id));
  }, { save: "Write it" });
  setTimeout(() => subject.focus());
}
/** Get ideas: the reels bot's topic search, or the AI's post ideas; both land under Ideas, and each one starts the same flow as Create. */
function getIdeas() {
  ask("Get ideas", [...entityField(), { key: "for", label: "Ideas for", options: [{ value: "reel", label: "Reels (the reels bot looks for topics)" }, { value: "", label: "Posts, any format" },
    { value: "carousel", label: "Carousels" }, { value: "image", label: "Static images" }, { value: "text", label: "Text posts" }], value: "reel" },
    { key: "focus", label: "Steer it (optional)", type: "textarea", rows: 2, placeholder: "e.g. golden visa for founders, or costs people forget when setting up" },
    { key: "count", label: "How many post ideas", type: "number", value: "5", hint: "Posts only; the bot brings its usual number of reel topics" }],
  async (v) => {
    const entity = v.entity || state.entity || state.me.entities[0];
    if (v.for === "reel") return findTopics(entity, v.focus);
    const r = await api("POST", "marketing-plan", { entity, focus: v.focus, kind: v.for || undefined, count: +v.count || 5, ideas: true });
    toast(r.ai === false ? "Queued. The AI is not connected yet, so it runs once the key is added." : "The AI is finding ideas; they appear under Ideas in a minute or two.");
  }, { save: "Get ideas" });
}
/** Where each piece of work is, and who acts next: "need" (a person), "busy" (the bot or the AI), "done", or "idea". */
const recent = (t) => t && Date.now() - new Date(t).getTime() < 30 * 864e5;
function reelItem(r, busy) {
  const go = `#/marketing/Studio?id=${r.id}`, base = { key: `r${r.id}`, title: clean(r.title) || clean(r.brief) || "Reel", kind: r.stage === "backlink" ? "backlink" : r.stage === "guide" ? "guide" : "reel", entity: r.entity, at: r.updated_at, go };
  if (["published", "killed", "done"].includes(r.status)) return recent(r.updated_at) && { ...base, group: "done", stage: stageTag(r) };
  if (busy) return { ...base, group: "busy", stage: tag(busy, "gold") };
  const next = r.status === "error" ? ["Failed: retry or stop", "late"] : { script: ["Script to approve", "gold"], voice: ["Voice to check", "gold"], storyboard: ["Pictures to check", "gold"], reel: ["Video ready: publish", "navy"], backlink: ["Drafts to post by hand", "gold"], guide: ["Guide to publish", "gold"] }[r.stage];
  return { ...base, group: "need", stage: next ? tag(...next) : stageTag(r) };
}
function postItem(p, writing) {
  const base = { key: `p${p.id}`, title: p.title, kind: p.kind, entity: p.entity, at: p.updated_at || p.created_at, go: `#/marketing/Studio?post=${p.id}`, post: p };
  const making = ["queued", "making"].includes(p.slides_state), manual = (p.delivery || []).some((d) => d.via === "manual" && !d.done), noPics = p.kind === "carousel" && !pics(p).length;
  if (writing) return { ...base, group: "busy", stage: tag(p.status === "idea" ? "The AI is writing it" : "The AI is reworking it", "gold") };
  if (making) return { ...base, group: "busy", stage: tag("Making the slides", "gold") };
  if (p.status === "idea") return { ...base, group: "idea", stage: tag(p.planned_date ? `Idea for ${day(p.planned_date)}` : "Idea") };
  if (p.status === "posted") return recent(p.posted_at || p.updated_at) && { ...base, group: "done", stage: status("posted") };
  if (p.status === "scheduled") return manual ? { ...base, group: "need", stage: tag("Post it by hand", "red") } : { ...base, group: "busy", stage: tag("Going out", "navy") };
  if ((p.flags || []).length) return { ...base, group: "need", stage: tag("Wording to fix", "late") };
  if (p.status === "failed") return { ...base, group: "need", stage: tag("Failed: try again", "late") };
  if (p.status === "approved") return { ...base, group: "need", stage: noPics ? tag("Make the slides", "gold") : tag("Ready to post", "navy") };
  return { ...base, group: "need", stage: tag(noPics && (p.slides || []).length >= 2 ? "Draft: make the slides" : "Draft to approve", "gold") };
}
const formatTag = (k) => tag(FORMAT[k] || label(k || ""), k === "reel" ? "navy" : "");
const itemRow = (x) => row($("a", { href: x.go, className: "mk-go", textContent: x.title }), [formatTag(x.kind), " ", x.stage, " ", etag(x.entity), x.at ? $("small", { textContent: ` ${when(x.at)}` }) : null],
  x.post && x.group === "idea" ? ideaActs(x.post) : null);
async function studioHome() {
  const [s, { posts }] = await Promise.all([studioData(), api("GET", scoped("posts"))]), t = s.topics[0], unset = s.channels.filter((c) => !c.reel_channel);
  const busyReel = Object.fromEntries((s.working || []).filter((w) => w.reel_id && w.status !== "failed").map((w) => [w.reel_id, w.label]));
  const items = [...s.reels.map((r) => reelItem(r, busyReel[r.id])), ...posts.filter((p) => p.kind !== "reel").map((p) => postItem(p, (s.writing || []).includes(p.id)))].filter(Boolean)
    .sort((a, b) => String(b.at || "").localeCompare(String(a.at || "")));
  const group = (g) => items.filter((x) => x.group === g);
  const picked = (i) => (t?.acted || []).find((a) => a.what === `pick:${i}`), dropped = (i) => (t?.acted || []).some((a) => a.what === `drop:${i}`);
  const topics = t ? (t.data.topics || []).map((x, i) => ({ ...x, i })).filter((x) => !dropped(x.i) && !picked(x.i)) : [];
  const top = head("Studio", writer() && btn("Create", () => create(), "gold"), writer() && btn("Get ideas", getIdeas, "ghost"), btn("Calendar", () => { location.hash = "#/marketing/Calendar"; }, "ghost"), btn("Refresh", () => state.refresh(), "ghost"));
  s.watch(top);
  const need = group("need"), busy = group("busy"), ideas = group("idea"), done = group("done");
  return [top,
    note("Create a reel, carousel, static image or text post from your own subject, or get ideas. Everything in progress is below, by who acts next. Nothing is published without an owner's or manager's tap."),
    workingNow(s.working || []),
    unset.length > 0 && note(`No reels bot is linked to ${unset.map((c) => ENTITY[c.entity]).join(" and ")} yet (Marketing, Settings).`),
    section(`Needs you (${need.length})`, list(need, itemRow, "Nothing waiting for you. Tap Create to make something.")),
    busy.length > 0 && section(`Being made (${busy.length})`, list(busy, itemRow, ""), note("The bot or the AI is on these; each one moves to Needs you by itself.")),
    section(`Ideas (${topics.length + ideas.length})`,
      topics.length > 0 && list(topics, (x) => row(clean(x.title), [formatTag("reel"), " ", x.pillar && tag(pillar(x.pillar)), " ", [x.score != null && `Score ${x.score}`, x.hook && `Hook: ${clean(x.hook)}`, x.why_now && clean(x.why_now)].filter(Boolean).join(" · ")],
        writer() && [btn("Make this one", () => press(t.id, "pick", { i: x.i }), "gold small"), btn("Remove", () => press(t.id, "drop", { i: x.i }), "no small")]), ""),
      ideas.length > 0 && list(ideas, itemRow, ""),
      !topics.length && !ideas.length && note("No ideas waiting. Get ideas asks the reels bot for topics or the AI for post ideas."),
      (topics.length > 0 || ideas.length > 0) && note("Make this one writes a reel's fact-checked script (no voice credits yet); Write this one has the AI write the post. Remove drops an idea."),
      writer() && $("div", { className: "a" }, btn("Write a post myself", () => editPost(), "ghost small"), btn("Plan a week with the AI", () => planWeek(), "ghost small"))),
    done.length > 0 && section(`Done in the last 30 days (${done.length})`, list(done, itemRow, ""))];
}
/** An idea's own buttons in the list: the AI writes it, or it is removed. */
const ideaActs = (p) => p.status === "idea" && $("span", { className: "a", onclick: (e) => e.stopPropagation() },
  writer() && btn("Write this one", () => api("POST", `posts/${p.id}/draft`, {}).then(() => { toast("The AI is writing it; the post page updates by itself."); go(p.id); }).catch(fail), "gold small"),
  boss() && btn("Remove", () => confirm(`Remove the idea "${p.title}"?`) && api("DELETE", `posts/${p.id}`).then(() => { toast("Removed. The AI will not suggest it again."); state.refresh(); }).catch(fail), "no small"));
/** Ask the AI for a week of ideas; they land on the calendar as ideas. */
function planWeek(start) {
  const wk = start && start > today() ? start : addDays(monday(today()), 7);
  ask("Plan a week with the AI", [...entityField(), { key: "week_start", label: "Week starting", type: "date", value: wk }, { key: "count", label: "How many ideas", type: "number", value: "", hint: "Empty: the weekly target" }],
    async (v) => { const r = await api("POST", "marketing-plan", { ...v, count: +v.count || undefined }); aiNote(r); });
}
