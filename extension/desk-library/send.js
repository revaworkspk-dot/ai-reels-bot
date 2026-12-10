// The send window: after an image download (any site), from the right-click menu, or by hand. Fills what it can
// (Envato: Bought; Wikimedia Commons: licence and author from Commons itself) and sends the photo to the Desk.
import { settings, itemPage, niceTitle, hostOf, sourceOf, commonsTitle, commonsInfo, licenceOk, VIDEO_TYPES, MAX_VIDEO } from "./common.js";
import { me, uploadFile, uploadVideo, addPhoto, prepare, NotSignedIn } from "./desk.js";
import { isZip, zipImages } from "./zip.js";

const $ = (id) => document.getElementById(id);
const say = (text, cls = "") => { const m = $("msg"); m.hidden = false; m.className = "msg " + cls; m.replaceChildren(); m.append(text); return m; };
const q = new URLSearchParams(location.search), id = +q.get("d");
let files = [], fetchUrl = "", origin = "";
const HINT = { bought: "Used in ads and reels. The code is optional: Envato keeps it.", free: "Used in ads and reels when the licence allows ads and edits; the credit goes in the caption.",
  own: "You took it, or your company owns it. Used in ads and reels.", unknown: "Kept for drafts and mock-ups. Never used in ads or reels." };
const showRights = () => { const r = $("rights").value; $("boughtBox").hidden = r !== "bought"; $("freeBox").hidden = r !== "free"; $("rightsHint").textContent = HINT[r]; };
$("rights").onchange = showRights;

async function toFiles(blob, name) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  if (isZip(bytes)) return zipImages(bytes);
  const ext = name.split(".").pop().toLowerCase();
  const type = blob.type && blob.type !== "application/octet-stream" ? blob.type : { jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", gif: "image/gif", svg: "image/svg+xml", ...VIDEO_TYPES }[ext] || "";
  if (type.startsWith("video/") && !Object.values(VIDEO_TYPES).includes(type)) return [];
  if (type.startsWith("video/") && bytes.length > MAX_VIDEO) throw new Error(`This video is ${Math.round(bytes.length / 1048576)} MB: the Desk takes videos up to 95 MB. Shorten or compress it, then add it in the Desk.`);
  return type.startsWith("image/") || type.startsWith("video/") ? [new File([bytes], name, { type })] : [];
}
function show(list) {
  files = list;
  $("preview").replaceChildren(...list.map((f) => f.type.startsWith("video/") ? Object.assign(document.createElement("video"), { src: URL.createObjectURL(f), muted: true, controls: true, style: "max-width:100%" })
    : Object.assign(document.createElement("img"), { src: URL.createObjectURL(f), alt: f.name })));
  $("send").disabled = !list.length;
  if (!list.length) say("No photo or video the Desk takes in this download (photos, or MP4, MOV and WebM videos).", "bad");
}
async function readRemote(allowed, name) {
  if (!(await allowed)) throw new Error("no permission");
  const r = await fetch(fetchUrl, { credentials: "include" });
  if (!r.ok) throw new Error(`answered ${r.status}`);
  return toFiles(await r.blob(), name);
}

async function start() {
  const s = await settings();
  let name = "", referrer = "";
  if (id) {
    const [item] = await chrome.downloads.search({ id });
    if (!item) { $("manual").hidden = false; return; }
    fetchUrl = item.finalUrl || item.url; referrer = item.referrer || ""; name = item.filename.split(/[\\/]/).pop();
  } else if (q.get("src")) { fetchUrl = q.get("src"); referrer = q.get("page") || ""; name = decodeURIComponent(new URL(fetchUrl).pathname.split("/").pop() || "image"); }
  else { $("file").textContent = "Choose the photo(s) to send."; $("manual").hidden = false; $("rights").value = "own"; showRights(); }
  if (fetchUrl) {
    origin = new URL(fetchUrl).origin + "/*";
    const source = sourceOf(fetchUrl, referrer);
    $("src").textContent = source === "envato" ? "Envato" : source === "commons" ? "Wikimedia Commons" : hostOf(referrer || fetchUrl);
    $("file").textContent = name;
    $("title").value = niceTitle(itemPage(referrer) || itemPage(fetchUrl), name);
    $("page").value = itemPage(referrer) || itemPage(fetchUrl) || (/^https:\/\//.test(referrer) ? referrer : "");
    $("rights").value = source === "envato" ? "bought" : source === "commons" ? "free" : "unknown";
    if (source === "envato") $("seller").value = "Envato Elements subscription licence";
    showRights();
    $("send").disabled = false;
    if (source === "commons") {
      try {
        const c = await commonsInfo(commonsTitle(referrer, fetchUrl));
        Object.assign(window, { commons: c });
        $("licence").value = c.licence; $("credit").value = c.credit; $("page").value = c.page || $("page").value; $("title").value = c.title || $("title").value;
        if (!licenceOk(c.licence)) { $("rights").value = "unknown"; showRights(); say(`Its licence (${c.licence || "none given"}) does not allow ads and edits, so it can only be kept for drafts (Source unknown).`, "bad"); }
      } catch (e) { say(`Could not read the licence from Commons (${e.message}). Fill it in below.`, "bad"); }
    }
  }
  try {
    const who = await me(s.desk);
    if (who.entities?.length > 1) {
      $("entity").replaceChildren(...who.entities.map((e) => Object.assign(document.createElement("option"), { value: e, textContent: e === "atc" ? "Africa Trade Connect" : e === "shortlist" ? "Shortlist" : e, selected: e === s.entity })));
      $("entWrap").hidden = false;
    }
  } catch (e) {
    const m = say(e.message + " ", "bad");
    if (e instanceof NotSignedIn) m.append(Object.assign(document.createElement("a"), { href: s.desk, target: "_blank", textContent: "Open the Desk" }));
  }
}

$("pick").onchange = async () => { const out = []; for (const f of $("pick").files) out.push(...await toFiles(f, f.name)); show(out); };
$("skip").onclick = () => window.close();
$("send").onclick = async () => {
  // Asked first, while the click still counts: Chrome asks once per site and then remembers.
  const allowed = !files.length && fetchUrl ? chrome.permissions.request({ origins: [origin] }).catch(() => false) : null;
  const b = $("send"); b.disabled = true;
  const s = await settings();
  try {
    if (!files.length && fetchUrl) {
      say("Reading the image...");
      try { show(await readRemote(allowed, $("file").textContent)); } catch { $("manual").hidden = false; say("The image could not be read again. Choose the file from Downloads › Desk Library below, then press Send.", "bad"); b.disabled = false; return; }
      if (!files.length) { b.disabled = false; return; }
    }
    const rights = $("rights").value, page = $("page").value.trim();
    const body = { rights, source: ($("src").textContent || "Extension").slice(0, 60), page_url: /^https:\/\/[^\s/]+\.[^\s/]+\/\S*$/.test(page) ? page : null,
      tags: $("tags").value || undefined, cutout: $("cutout").checked, entity: $("entWrap").hidden ? undefined : $("entity").value };
    if (rights === "bought") {
      const code = $("code").value.trim(), project = $("project").value.trim(), seller = $("seller").value.trim() || "Bought stock photo licence";
      body.licence = `${seller}${code ? " " + code : seller.startsWith("Envato") ? " (code in Envato's download history)" : ""}${project ? `, project: ${project}` : ""}`.slice(0, 200);
      body.credit = seller.startsWith("Envato") ? "Envato Elements" : undefined;
    }
    if (rights === "free") {
      body.licence = $("licence").value.trim(); body.credit = $("credit").value.trim();
      if (!licenceOk(body.licence)) throw new Error("That licence does not allow ads and edits (only Public domain, CC0, CC BY, CC BY-SA). Choose Source unknown to keep it for drafts.");
      if (!body.credit && !/^(public domain|pd|cc0)/i.test(body.licence)) throw new Error("Give the author for the credit.");
    }
    if (body.entity) chrome.storage.local.set({ entity: body.entity });
    let n = 0;
    for (const f of files) {
      say(`Sending ${n + 1} of ${files.length}...`);
      const title = (files.length > 1 ? `${$("title").value} ${n + 1}` : $("title").value).trim() || undefined;
      if (f.type.startsWith("video/")) await addPhoto(s.desk, { ...body, cutout: false, video_key: await uploadVideo(s.desk, f), title }); // decision 165
      else await addPhoto(s.desk, { ...body, blob_id: (await uploadFile(s.desk, await prepare(f))).id, title });
      n++;
    }
    const sent = [{ at: Date.now(), title: $("title").value || files[0].name, n, page }, ...s.sent].slice(0, 15);
    await chrome.storage.local.set({ sent });
    say(`Sent ${n} file${n > 1 ? "s" : ""} to the Desk Library. The bot tags ${n > 1 ? "them" : "it"} in a few minutes.`, "ok");
    b.textContent = "Done"; $("skip").textContent = "Close";
    setTimeout(() => window.close(), 2500);
  } catch (e) {
    const m = say(e.message + " ", "bad");
    if (e instanceof NotSignedIn) m.append(Object.assign(document.createElement("a"), { href: s.desk, target: "_blank", textContent: "Open the Desk" }));
    b.disabled = false;
  }
};
start();
