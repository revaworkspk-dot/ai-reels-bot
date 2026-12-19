// Marketing > Library: one photo library for Shortlist and ATC (decision 138). Upload, paste a link, or Find (Wikimedia Commons
// and Openverse, ad-safe licences only). One tap says whose photo it is (the light rights rule); the bot tags each photo,
// counts faces, makes cut-outs on request and shares usable photos with the reels and the static ads.
import { $, api, state, scoped, head, facts, section, tag, etag, btn, dialog, closeDialog, act, writer, can, note, when, label, toast, setParams, upload, shrink, ENTITY } from "/ui.js";

const RIGHTS = { own: "My own photo", bought: "Bought (licence attached)", free: "Free licence", unknown: "Source unknown" };
const RIGHTS_TAG = { own: "green", bought: "green", free: "navy", unknown: "late" };
const fail = (e) => toast(e.message, "bad");
const boss = () => can("owner", "manager");
const img = (src, alt = "") => (src ? $("img", { src, alt, loading: "lazy", referrerPolicy: "no-referrer", decoding: "async" }) : $("div", { className: "mk-noimg", textContent: "No preview" }));
const select = (name, opts, value) => $("select", { name }, ...Object.entries(opts).map(([v, t]) => $("option", { value: v, textContent: t, selected: v === (value ?? "") })));
const field = (text, input, hint) => $("label", {}, text, input, hint && $("small", { textContent: hint }));
const state_ = (p) => (p.generated ? tag("AI picture: not a real photo", "navy") : p.status === "failed" ? tag("Bot could not use it", "late") : p.kind === "video" ? (p.usable && p.status === "ready" ? tag("Ready for reels", "green") : p.usable ? tag("Being prepared", "gold") : p.people == null ? tag("Waiting for the bot", "gold") : tag("Not usable yet", "gold")) : p.ads_ok ? tag("Ready for ads and reels", "green") : p.usable ? tag("Reels and posts only", "navy") : p.status === "new" && p.people == null ? tag("Waiting for the bot", "gold") : tag("Not for ads yet", "gold"));

/** The rights questions, shared by Add and Change. Returns { nodes, read() }. */
function rightsForm(p = {}) {
  const rights = select("rights", RIGHTS, p.rights || "own"), licence = $("input", { name: "licence", value: p.licence || "", placeholder: "e.g. CC BY-SA 4.0, or Shutterstock standard licence #123" });
  const credit = $("input", { name: "credit", value: p.credit || "", placeholder: "Photographer or owner" }), page = $("input", { name: "page_url", type: "url", value: p.page_url || "", placeholder: "https://..." });
  const file = $("input", { type: "file", accept: "application/pdf,image/*" }), cut = $("input", { type: "checkbox", checked: !!p.cutout });
  const sentLicence = {}, hint = $("small"), say = () => { hint.textContent = { own: "You took it, or your company owns it. Used in ads and reels.", bought: "Name the seller and licence, or attach the licence. Used in ads and reels.",
    free: "Only Public domain, CC0, CC BY or CC BY-SA (they allow ads and edits). Give the photographer for the credit.", unknown: "Kept here for drafts and mock-ups. Never used in ads or reels, never uploaded to the public media store." }[rights.value]; };
  rights.onchange = say; say();
  return { nodes: [$("label", {}, "Whose photo is it?", rights, hint), field("Licence", licence), field("Credit", credit), field("Where it comes from (page)", page, "Optional: the page you found it on"),
      field("Licence file", file, p.licence_file ? "A licence file is attached. Choose another to replace it." : "Optional: the receipt or licence, PDF or picture"),
      $("label", { className: "check" }, cut, "Make a cut-out (the subject without its background)")],
    async read() {
      const out = { rights: rights.value, licence: licence.value, credit: credit.value, page_url: page.value || null, cutout: cut.checked };
      const f = file.files[0]; // sent once, even if Add is pressed again after a problem
      if (f) { if (sentLicence.file !== f) Object.assign(sentLicence, { file: f, id: (await upload(await shrink(f))).id }); out.licence_blob_id = sentLicence.id; }
      return out;
    } };
}

function entityPick() { return state.me.entities.length > 1 ? select("entity", Object.fromEntries(state.me.entities.map((e) => [e, ENTITY[e]])), state.entity || state.me.entities[0]) : null; }

/** A video goes straight to the Desk's video store (decision 165), then into the library like a photo. */
const VIDEO_TYPES = ["video/mp4", "video/quicktime", "video/webm"], MAX_VIDEO = 95 * 1024 * 1024;
async function sendVideo(f, base) {
  if (!VIDEO_TYPES.includes(f.type)) throw new Error(`${f.name}: videos must be MP4, MOV or WebM`);
  if (f.size > MAX_VIDEO) throw new Error(`${f.name} is ${Math.round(f.size / 1048576)} MB: videos can be up to 95 MB. Shorten or compress it first.`);
  const r = await fetch("/api/library-video", { method: "POST", headers: { "content-type": f.type, "x-file-name": encodeURIComponent(f.name) }, body: f });
  const d = await r.json().catch(() => ({ error: "The upload failed." }));
  if (!r.ok) throw new Error(d.error || "The upload failed.");
  await api("POST", "marketing-library", { ...base, cutout: false, video_key: d.video_key });
}
function addPhotos() {
  const files = $("input", { type: "file", multiple: true, accept: "image/jpeg,image/png,image/webp,video/mp4,video/quicktime,video/webm" }), link = $("input", { type: "url", placeholder: "https://... a direct link to the photo" });
  const title = $("input", { placeholder: "Optional: the AI names it otherwise" }), tags = $("input", { placeholder: "e.g. difc, gate, skyline (the AI adds more)" }), ent = entityPick(), r = rightsForm(), sent = new Set();
  // owner, 19 Dec: 26 photos looked like "nothing happening" - show each file as it goes, and never run two rounds at once
  const progress = $("p", { className: "note", role: "status", ariaLive: "polite" }); let busy = false;
  dialog("Upload photos or videos", [field("Photos or videos from your phone or computer", files, "Photos: JPG, PNG or WebP (large ones are shrunk before sending). Videos: MP4, MOV or WebM up to 95 MB, used in reels."), field("Or a link to a photo", link),
    ent && field("Added for", ent, "One library for both companies: this only says who added it"), field("Title", title), field("Search words", tags), ...r.nodes,
    note("The bot then names and tags each photo, checks for people and logos, and makes the cut-out. It takes a few minutes."), progress],
  async () => {
    if (busy) throw new Error("Still sending - wait for it to finish (the line above counts the files).");
    const base = { ...(await r.read()), title: title.value || undefined, tags: tags.value || undefined, entity: ent?.value || state.entity || undefined };
    if (!files.files.length && !link.value) throw new Error("Choose photos, or paste a link");
    busy = true;
    const all = [...files.files], bad = [];
    try {
      // Photos already added stay added: pressing Add again after a problem sends only the rest (no doubles).
      for (const [i, f] of all.entries()) { if (sent.has(f)) continue;
        progress.textContent = `Sending ${i + 1} of ${all.length}: ${f.name} (keep this window open)`;
        try {
          if (f.type.startsWith("video/")) await sendVideo(f, base);
          else { const blob = await upload(await shrink(f, 3000)); await api("POST", "marketing-library", { ...base, blob_id: blob.id }); }
          sent.add(f);
        } catch (e) { bad.push(`${f.name}: ${e.message}`); }
      }
      if (link.value && !sent.has(link.value.trim())) { await api("POST", "marketing-library", { ...base, file_url: link.value.trim() }); sent.add(link.value.trim()); }
    } finally { busy = false; }
    if (bad.length) { progress.textContent = `${sent.size} added, ${bad.length} not added. Press Add again to retry only those.`; throw new Error(bad.slice(0, 5).join(" · ")); }
    toast(`${sent.size} added. The bot tags them in a few minutes.`);
  }, { save: "Add", wide: true });
}

function findPhotos(initial = "") {
  const q = $("input", { type: "search", value: initial, placeholder: "e.g. DIFC Gate, Dubai Marina at night, Lagos port" }), out = $("div", { className: "lib-grid" }), msg = $("p", { className: "note" });
  const ent = entityPick(), shape = select("shape", { "": "Any shape", vertical: "Vertical", landscape: "Landscape" }, "");
  shape.ariaLabel = "Shape"; shape.onchange = () => go();
  const go = async () => {
    msg.textContent = "Searching Wikimedia Commons and Openverse..."; out.replaceChildren();
    try {
      const r = await api("GET", `marketing-library/find?q=${encodeURIComponent(q.value)}`);
      const fits = (x) => !shape.value || !x.width || (shape.value === "vertical" ? x.height > x.width : x.width > x.height); // owner, 11 Dec
      r.results = r.results.filter(fits);
      msg.textContent = r.results.length ? `${r.results.length} photo(s) whose licence allows ads and edits.${r.error ? ` (${r.error})` : ""}` : r.error || "Nothing found with a licence that allows ads. Try other words.";
      out.replaceChildren(...r.results.map((x) => { const b = btn(x.have ? "In the library" : "Add", act(async () => {
        await api("POST", "marketing-library", { file_url: x.file_url, page_url: x.page_url || null, title: x.title, rights: "free", licence: x.licence, credit: x.credit, source: x.source.slice(0, 60), width: x.width, height: x.height, entity: ent?.value || state.entity || undefined });
        b.textContent = "Added"; b.disabled = true; }), "ghost small"); if (x.have) b.disabled = true;
        return $("figure", { className: "mk-shot lib-card" }, img(x.thumb, x.title), $("figcaption", {}, $("b", { textContent: x.title }), $("span", { textContent: `${x.licence} · ${x.credit}` }),
          $("span", { className: "m", textContent: `${x.source}${x.width ? ` · ${x.width}×${x.height}` : ""}` }), $("div", { className: "a" }, b, x.page_url && $("a", { href: x.page_url, target: "_blank", rel: "noopener", textContent: "Source" })))); }));
    } catch (e) { msg.textContent = e.message; }
  };
  q.onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); go(); } };
  dialog("Free photos: Wikimedia Commons and Openverse", [$("div", { className: "lib-find" }, q, shape, btn("Search", go)), ent && field("Added for", ent), msg, out,
    note("Only photos whose licence allows ads and edits (Public domain, CC0, CC BY, CC BY-SA). Credit and licence fill in by themselves. Check each photo shows what you need: the bot checks for people and logos.")], null, { wide: true });
  if (initial) go();
}

/** A cut-out the checks turned down: show it, and let a person use it anyway or use the whole photo (owner, 10 Dec). */
function cutCall(p) {
  if (!p.cutout || p.cut_url || !(p.error || p.cut_try_url)) return p.cut_url && p.cut_choice === "anyway" ? note("This cut-out is used because someone chose \"Use it anyway\".") : null;
  const call = (choice) => act(async () => { await api("POST", `marketing-library/${p.id}/cut`, { choice }); closeDialog(); toast(choice === "anyway" ? "The bot uses this cut-out on its next run." : "The whole photo is used. No cut-out."); });
  if (p.cut_choice === "anyway") return note("You chose to use the tried cut-out. The bot puts it in on its next run (a few minutes).");
  return $("div", { className: "lib-try" }, $("b", { textContent: "The cut-out was not clean" }),
    p.cut_try_url ? $("div", { className: "lib-try-img" }, img(p.cut_try_url, "Tried cut-out")) : note("The tried cut-out was not kept (photos checked before 10 Dec). Press \"Show me the cut-out\" and the bot makes it again for you to look at."),
    writer() ? $("div", { className: "a lib-acts" }, p.cut_try_url ? btn("Use this cut-out anyway", call("anyway"), "gold small")
      : btn("Show me the cut-out", act(async () => { await api("POST", `marketing-library/${p.id}/retry`, {}); closeDialog(); toast("The bot makes the cut-out again in a few minutes. Open the photo then."); }), "gold small"),
      btn("Use the whole photo instead", call("whole"), "ghost small")) : null);
}

async function openPhoto(id) {
  const { photo: p, events } = await api("GET", `marketing-library/${id}`);
  const change = () => { const r = rightsForm(p), title = $("input", { value: p.title || "" }), tags = $("input", { value: (p.tags || []).join(", ") }), notes = $("textarea", { rows: 3, value: p.notes || "" });
    const about = $("textarea", { rows: 3, value: p.about || "", maxLength: 400, placeholder: "e.g. The Federal Tax Authority's front desk in Dubai, daytime" });
    dialog(`Change: ${p.title || (p.kind === "video" ? "video" : "photo")}`, [field("Title", title), field("Description", about, "What it shows. Reels and ads find it by these words too; the AI fills it in if you leave it empty"),
      field("Search words", tags, "Comma between words. Reels and ads find it by these"), field("Notes", notes), ...r.nodes],
      async () => { await api("PATCH", `marketing-library/${p.id}`, { ...(await r.read()), title: title.value, about: about.value, tags: tags.value, notes: notes.value }); }, { wide: true }); };
  const clear = () => { const ok = $("input", { type: "checkbox" });
    dialog("Confirm this photo may be used", [note(p.people > 0 ? `The AI sees ${p.people} identifiable ${p.people === 1 ? "person" : "people"}. In the UAE, publishing a recognisable person without consent can be a criminal privacy offence.` : ""),
      note(p.logo ? "A logo is the main subject. Reels and posts may already use it (editorial). In an ad or a boosted post it can read as an endorsement or partnership." : ""),
      $("label", { className: "check" }, ok, p.people > 0 ? "I have their consent, or no one is recognisable at the size we use it" : "We may show this logo in ads: it is not an endorsement claim")],
    async () => { if (!ok.checked) throw new Error("Tick the box to confirm"); await api("POST", `marketing-library/${p.id}/clear`, { confirm: true }); }, { save: "Confirm" }); };
  dialog(p.title || (p.kind === "video" ? "Video" : "Photo"), [$("div", { className: "lib-big" }, p.video ? $("video", { src: p.video, poster: p.view || "", controls: true, muted: true, playsInline: true, preload: "metadata", style: "max-width:100%;max-height:60vh" }) : img(p.view, p.title || "")),
    state_(p), cutCall(p), p.blockers.length ? $("ul", { className: "lib-why" }, ...p.blockers.map((b) => $("li", { textContent: b }))) : null, p.error && note(`The bot: ${p.error}`),
    facts([["Whose", tag(RIGHTS[p.rights] || p.rights, RIGHTS_TAG[p.rights])], ["Licence", p.licence], ["Credit", p.credit], ["Added for", ENTITY[p.entity]], ["Description", p.about],
      ["Search words", (p.tags || []).join(", ")], ["Notes", p.notes], ["People", p.people == null ? "not checked yet" : String(p.people)], ["Logo as the subject", p.logo ? "yes" : null],
      ["Confirmed by", p.cleared ? "an owner or manager" : null], ["Kind", p.kind === "video" ? `Video${p.duration ? `, ${p.duration} seconds` : ""}: used in reels, not in ads` : null], ["Size", p.width ? `${p.width} × ${p.height}` : null], ["Found via", label(p.source || "")], ["Added", `${when(p.created_at)}${p.added_by_name ? ` by ${p.added_by_name}` : ""}`],
      ["Last bot check", p.synced_at ? when(p.synced_at) : "not yet"]]),
    $("div", { className: "a lib-acts" }, p.page_url && $("a", { href: p.page_url, target: "_blank", rel: "noopener", textContent: "Source page" }),
      p.media_url && $("a", { href: p.media_url, target: "_blank", rel: "noopener", textContent: "Full photo" }), p.cut_url && $("a", { href: p.cut_url, target: "_blank", rel: "noopener", textContent: "Cut-out" }),
      p.licence_file && $("a", { href: `/api/marketing-library/${p.id}/licence`, target: "_blank", rel: "noopener", textContent: "Licence file" })),
    $("div", { className: "a lib-acts" }, writer() && btn("Change", () => { closeDialog(); change(); }, "ghost small"),
      boss() && (p.people > 0 || !!p.logo) && !p.cleared && btn("Confirm it may be used", () => { closeDialog(); clear(); }, "gold small"),
      writer() && !p.cutout && p.kind !== "video" && p.status !== "removed" && btn("Make a cut-out", act(async () => { await api("PATCH", `marketing-library/${p.id}`, { cutout: true }); closeDialog(); toast("The bot makes the cut-out in a few minutes."); }), "ghost small"),
      writer() && p.status === "failed" && btn("Try again", act(async () => { await api("POST", `marketing-library/${p.id}/retry`, {}); closeDialog(); }), "ghost small"),
      (boss() || p.added_by === state.me.user.id) && btn("Remove", act(async () => { if (confirm("Remove this photo? It leaves ads and reels on the next sync; reels already published keep it.")) { await api("DELETE", `marketing-library/${p.id}`); closeDialog(); } }), "no small")),
    events.length ? $("details", {}, $("summary", { textContent: "History" }), $("ul", {}, ...events.map((e) => $("li", { textContent: `${when(e.at)} · ${e.actor} · ${e.action}` })))) : null], null, { wide: true });
}

/** Photos to download (decision 142): ask for a photo; the bot finds Envato Elements photos, Claude picks those that fit. */
function askPhotos() {
  const subject = $("input", { placeholder: "e.g. DIFC Gate building in daylight" }), purpose = $("input", { placeholder: "Optional: e.g. the DIFC Foundations ad, room for a headline on top" }), ent = entityPick();
  const kind = select("kind", { photo: "Photos", video: "Videos", both: "Photos and videos" }, "photo"), shape = select("shape", { "": "Any shape", vertical: "Vertical (for reels)", landscape: "Landscape" }, "");
  dialog("Envato: the AI picks photos or videos for you to download", [field("What should it show?", subject), field("Photos or videos", kind, "Videos are used in reels, never in ads"), field("Shape", shape),
    field("What is it for?", purpose, "Helps the AI pick: the ad or reel, the mood, space for text"), ent && field("For", ent),
    note("The bot searches Envato Elements (your company plan) and the AI picks up to 5 that fit. It takes a few minutes. You open a pick, press Download on Envato, and the Desk Library extension sends it here.")],
  async () => { await api("POST", "marketing-library", { op: "want", subject: subject.value, kind: kind.value, shape: shape.value || undefined, purpose: purpose.value || undefined, entity: ent?.value || state.entity || undefined }); toast("Asked. The picks appear here in a few minutes."); }, { save: "Ask" });
}
function wantCard(w) {
  const done = act(async () => { await api("POST", "marketing-library", { op: "want-done", id: w.id }); location.reload(); });
  const again = act(async () => { await api("POST", "marketing-library", { op: "want-again", id: w.id }); location.reload(); });
  const got = w.picks.filter((x) => x.have).length;
  return $("section", { className: "lib-want" },
    $("div", { className: "lib-want-head" }, $("b", { textContent: w.subject }), " ",
      w.status === "searching" ? tag("Searching", "gold") : w.status === "failed" ? tag("Nothing found", "late") : tag(`${w.picks.length} pick${w.picks.length === 1 ? "" : "s"}${got ? `, ${got} in the library` : ""}`, "green"),
      (w.kind && w.kind !== "photo") || w.shape ? $("small", { textContent: ` ${{ video: "Videos", both: "Photos and videos" }[w.kind] || "Photos"}${w.shape ? `, ${w.shape}` : ""}` }) : null,
      w.purpose ? $("small", { textContent: ` For: ${w.purpose}` }) : null),
    w.status === "failed" ? note(w.error || "No fitting Envato photo found.") : null,
    w.picks.length ? $("div", { className: "lib-grid" }, ...w.picks.map((x) => $("figure", { className: "mk-shot lib-card" }, img(x.thumb, x.title || ""),
      $("figcaption", {}, $("b", { textContent: `${x.kind === "video" ? "▶ Video: " : ""}${x.title || "Envato photo"}` }), x.why ? $("span", { textContent: x.why }) : null,
        $("div", { className: "a" }, x.have ? tag("In the library", "green") : $("a", { href: x.page, target: "_blank", rel: "noopener", textContent: "Open on Envato" })))))) : null,
    writer() ? $("div", { className: "a lib-acts" }, w.status !== "searching" && btn("Search again", again, "ghost small"), btn("Done with this", done, "ghost small")) : null);
}

export async function libraryTab({ params }) {
  const qs = new URLSearchParams(Object.entries({ q: params.q, show: params.show, rights: params.rights, kind: params.kind, shape: params.shape, origin: params.origin }).filter(([, v]) => v)).toString();
  const r = await api("GET", scoped("marketing-library" + (qs ? "?" + qs : "")));
  const search = $("input", { type: "search", placeholder: "Words, place, credit", value: params.q || "", onchange: (e) => setParams({ q: e.target.value }) });
  const kind = select("kind", { "": "Photos and videos", photo: "Photos", video: "Videos" }, params.kind || ""); kind.ariaLabel = "Photos or videos"; kind.onchange = () => setParams({ kind: kind.value });
  // decision 245: real photos and videos by default; the AI pictures the reels bot made are a separate view
  const origin = select("origin", { "": "Real photos and videos", generated: "AI pictures (generated)", all: "Real and AI" }, params.origin || ""); origin.ariaLabel = "Real or AI"; origin.onchange = () => setParams({ origin: origin.value });
  const shape = select("shape", { "": "Any shape", vertical: "Vertical", landscape: "Landscape" }, params.shape || ""); shape.ariaLabel = "Shape"; shape.onchange = () => setParams({ shape: shape.value });
  const show = select("show", { "": "Any state", ads: "Ready for ads", usable: "Ready for reels and posts", blocked: "Not usable yet" }, params.show || ""); show.ariaLabel = "Show"; show.onchange = () => setParams({ show: show.value });
  const rights = select("rights", { "": "Any rights", ...RIGHTS }, params.rights || ""); rights.ariaLabel = "Rights"; rights.onchange = () => setParams({ rights: rights.value });
  if (params.id) setTimeout(() => openPhoto(params.id).catch(fail));
  return [head("Library", $("span", { className: "inline" }, search), origin, kind, shape, show, rights, writer() && btn("Envato: AI picks", askPhotos, "ghost"), writer() && btn("Free photos", () => findPhotos(params.q || ""), "ghost"), writer() && btn("Upload photos or videos", addPhotos, "gold")),
    note("One library for Shortlist and ATC. Usable photos go to the reels and the static ads by themselves, as often as they fit. Only \"Source unknown\" photos and photos with recognisable people (until someone confirms) stay out. A logo as the main subject is fine in reels and posts, and stays out of ads until someone confirms."),
    r.wants?.length ? $("div", { className: "lib-wants" }, $("h3", { textContent: "Envato: the AI's picks, to download" }),
      note("Open a pick, press Download on Envato (register it to your project), and the Desk Library extension sends it to this library. No extension? Download it and use Upload photos or videos, rights Bought."),
      ...r.wants.map(wantCard)) : null,
    r.waiting ? note(`${r.waiting} photo(s) waiting for the bot (tagging, cut-outs, sharing). It takes a few minutes; open the page again to see them.`) : null,
    r.photos.length ? $("div", { className: "lib-grid" }, ...r.photos.map((p) => { const card = $("button", { type: "button", className: "mk-shot lib-card", onclick: () => openPhoto(p.id).catch(fail) },
      p.kind === "video" && !p.view ? $("div", { className: "mk-noimg", textContent: "Video" }) : img(p.view, p.title || ""), $("span", { className: "lib-cap" }, $("b", { textContent: `${p.kind === "video" ? "▶ " : ""}${p.title || "Untitled"}` }), $("span", {}, p.generated ? null : tag(RIGHTS[p.rights] || p.rights, RIGHTS_TAG[p.rights]), " ", state_(p), state.me.entities.length > 1 && !state.entity ? [" ", etag(p.entity)] : null),
        p.cut_url ? $("small", { textContent: "Cut-out ready" }) : p.cutout && p.cut_choice === "anyway" ? $("small", { textContent: "Cut-out: used anyway, on the next run" }) : p.cutout && p.error && p.status === "ready" ? $("small", { className: "lib-bad", textContent: "Cut-out not clean: open to use it anyway" }) : p.cutout ? $("small", { textContent: "Cut-out asked for" }) : null)); return card; }))
      : note(qs ? "Nothing matches." : "Nothing here yet. Upload photos or videos, ask Envato: AI picks, or search Free photos (licences that allow ads).")];
}
