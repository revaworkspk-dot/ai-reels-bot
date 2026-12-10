// The window that opens after an Envato download: shows the photo(s), asks only optional questions, sends to the Desk.
import { settings, itemPage, niceTitle, hostOf } from "./common.js";
import { me, uploadFile, addPhoto, shrink, NotSignedIn } from "./desk.js";
import { isZip, zipImages } from "./zip.js";

const $ = (id) => document.getElementById(id);
const say = (text, cls = "") => { const m = $("msg"); m.hidden = false; m.className = "msg " + cls; m.replaceChildren(); m.append(text); return m; };
const id = +new URLSearchParams(location.search).get("d");
let files = [], item = null, page = "", origin = "";

async function toFiles(blob, name) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  if (isZip(bytes)) return zipImages(bytes);
  const type = blob.type && blob.type !== "application/octet-stream" ? blob.type : { jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp" }[name.split(".").pop().toLowerCase()] || "";
  return type.startsWith("image/") ? [new File([bytes], name, { type })] : [];
}
function show(list) {
  files = list;
  $("preview").replaceChildren(...list.map((f) => Object.assign(document.createElement("img"), { src: URL.createObjectURL(f), alt: f.name })));
  $("send").disabled = !list.length;
  if (!list.length) say("No JPG, PNG or WebP photo in this download. Only photos go to the library.", "bad");
}

async function readDownload(allowed) {
  if (!(await allowed)) throw new Error("no permission");
  const r = await fetch(item.finalUrl || item.url, { credentials: "include" });
  if (!r.ok) throw new Error(`answered ${r.status}`);
  return toFiles(await r.blob(), item.filename.split(/[\\/]/).pop());
}

async function start() {
  const s = await settings();
  [item] = id ? await chrome.downloads.search({ id }) : [];
  if (item) {
    page = itemPage(item.referrer || "") || itemPage(item.url || "");
    $("file").textContent = `${item.filename.split(/[\\/]/).pop()}${page ? " · from " + hostOf(page) : ""}`;
    $("title").value = niceTitle(page, item.filename);
    origin = new URL(item.finalUrl || item.url).origin + "/*";
    // The file cannot be read from disk by an extension: it is fetched again from Envato's link, which needs a click (permission).
    $("send").disabled = false;
    $("send").textContent = "Send to the Desk";
  } else {
    $("file").textContent = "Choose the photo(s) to send.";
    $("manual").hidden = false;
  }
  try {
    const who = await me(s.desk);
    if (who.entities?.length > 1) {
      $("entity").replaceChildren(...who.entities.map((e) => Object.assign(document.createElement("option"), { value: e, textContent: e === "atc" ? "Africa Trade Connect" : e === "shortlist" ? "Shortlist" : e, selected: e === s.entity })));
      $("entWrap").hidden = false;
    }
  } catch (e) {
    const m = say(e instanceof NotSignedIn ? e.message + " " : e.message, "bad");
    if (e instanceof NotSignedIn) m.append(Object.assign(document.createElement("a"), { href: s.desk, target: "_blank", textContent: "Open the Desk" }));
  }
}

$("pick").onchange = async () => { const out = []; for (const f of $("pick").files) out.push(...await toFiles(f, f.name)); show(out); };
$("skip").onclick = () => window.close();
$("send").onclick = async () => {
  // Asked first, while the click still counts: Chrome asks once per download site (Envato's file server) and then remembers.
  const allowed = !files.length && item ? chrome.permissions.request({ origins: [origin] }).catch(() => false) : null;
  const b = $("send"); b.disabled = true;
  const s = await settings();
  try {
    if (!files.length && item) {
      say("Reading the download...");
      try { show(await readDownload(allowed)); } catch { $("manual").hidden = false; say("Envato's link could not be read again. Choose the file from Downloads › Desk Library below, then press Send.", "bad"); b.disabled = false; return; }
      if (!files.length) return;
    }
    const code = $("code").value.trim(), project = $("project").value.trim();
    // A bought photo needs the seller and licence named (the Desk's rights rule); the code itself is optional (owner, 10 Dec).
    const licence = `Envato Elements subscription licence${code ? " " + code : " (code in Envato's download history)"}${project ? `, project: ${project}` : ""}`.slice(0, 200);
    const entity = $("entWrap").hidden ? undefined : $("entity").value;
    if (entity) chrome.storage.local.set({ entity });
    let n = 0;
    for (const f of files) {
      say(`Sending ${n + 1} of ${files.length}...`);
      const blob = await uploadFile(s.desk, await shrink(f));
      await addPhoto(s.desk, { blob_id: blob.id, rights: "bought", licence, credit: "Envato Elements", source: "Envato Elements", page_url: page || null,
        title: (files.length > 1 ? `${$("title").value} ${n + 1}` : $("title").value).trim() || undefined, tags: $("tags").value || undefined, cutout: $("cutout").checked, entity });
      n++;
    }
    const sent = [{ at: Date.now(), title: $("title").value || files[0].name, n, page }, ...s.sent].slice(0, 15);
    await chrome.storage.local.set({ sent });
    say(`Sent ${n} photo${n > 1 ? "s" : ""} to the Desk Library. The bot tags ${n > 1 ? "them" : "it"} in a few minutes.`, "ok");
    b.textContent = "Done"; $("skip").textContent = "Close";
    setTimeout(() => window.close(), 2500);
  } catch (e) {
    const m = say(e.message + " ", "bad");
    if (e instanceof NotSignedIn) m.append(Object.assign(document.createElement("a"), { href: s.desk, target: "_blank", textContent: "Open the Desk" }));
    b.disabled = false;
  }
};
start();
