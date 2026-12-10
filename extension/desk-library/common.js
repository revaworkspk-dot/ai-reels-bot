// Shared by the background worker, the send window and the toolbar popup.
export const DEFAULT_DESK = "https://desk.shortlist.ae";
export const FOLDER = "Desk Library"; // a subfolder of Chrome's Downloads folder (Chrome allows no other place)
const ENVATO = /(^|\.)envato\.com$|(^|\.)envatousercontent\.com$/i;
const COMMONS = /^(commons|upload)\.wikimedia\.org$/i;

export async function settings() {
  return chrome.storage.local.get({ desk: DEFAULT_DESK, entity: "", folder: true, ask: true, sent: [] });
}
export const hostOf = (u) => { try { return new URL(u).hostname; } catch { return ""; } };
/** Where a download or image comes from: "envato", "commons" or "" (anywhere else: right-click only). */
export function sourceOf(url, referrer = "") {
  const h = hostOf(url), r = hostOf(referrer);
  if (ENVATO.test(h) || ENVATO.test(r)) return "envato";
  if (COMMONS.test(h) || /^commons\.wikimedia\.org$/i.test(r)) return "commons";
  return "";
}
const IMG_EXT = /\.(jpe?g|png|webp|gif|svg|avif|bmp|tiff?|heic)$/i, VID_EXT = /\.(mp4|mov|m4v|webm|mkv|avi)$/i;
/** "image", "video" or "" from the download's type or file name. */
export function mediaKind(item) {
  const mime = String(item.mime || ""), name = String(item.filename || item.finalUrl || item.url || "").split("?")[0];
  if (mime.startsWith("image/") || IMG_EXT.test(name)) return "image";
  if (mime.startsWith("video/") || VID_EXT.test(name)) return "video";
  return "";
}
/** Every image or video download, from any site, plus Envato and Commons downloads (Envato photos can come as a zip). */
export const fromWatched = (item) => !!mediaKind(item) || !!sourceOf(item.finalUrl || item.url, item.referrer || "");
/** The send window is offered for images, videos the Desk takes (MP4, MOV, WebM; decision 165) and Envato zips (photos inside). */
export const VIDEO_TYPES = { mp4: "video/mp4", m4v: "video/mp4", mov: "video/quicktime", webm: "video/webm" };
export const MAX_VIDEO = 95 * 1024 * 1024;
const deskVideo = (item) => mediaKind(item) === "video" && /\.(mp4|m4v|mov|webm)$/i.test(String(item.filename || item.finalUrl || item.url || "").split("?")[0]);
export const offerFor = (item) => mediaKind(item) === "image" || deskVideo(item) || (sourceOf(item.finalUrl || item.url, item.referrer || "") === "envato" && mediaKind(item) !== "video");

/** The Elements item page (https://elements.envato.com/<slug>-<ID>), if the download was started from one. */
export function itemPage(u) {
  try {
    const x = new URL(u);
    if (!/^(www\.)?elements\.envato\.com$/i.test(x.hostname)) return "";
    return /-[A-Z0-9]{6,}\/?$/.test(x.pathname) ? `https://elements.envato.com${x.pathname.replace(/\/$/, "")}` : "";
  } catch { return ""; }
}
/** "File:Abu Dhabi Global Market logo.gif" from a Commons file page or an upload.wikimedia.org address (thumbs too). */
export function commonsTitle(...urls) {
  for (const u of urls) {
    try {
      const x = new URL(u);
      if (/^commons\.wikimedia\.org$/i.test(x.hostname)) {
        const t = x.pathname.startsWith("/wiki/") ? decodeURIComponent(x.pathname.slice(6)) : x.searchParams.get("title") || "";
        if (/^File:/i.test(t)) return t.replace(/_/g, " ");
      }
      if (/^upload\.wikimedia\.org$/i.test(x.hostname)) {
        const parts = x.pathname.split("/").filter(Boolean), i = parts.indexOf("thumb");
        const name = i >= 0 ? parts[i + 3] : parts[parts.length - 1];
        if (name) return "File:" + decodeURIComponent(name).replace(/_/g, " ");
      }
    } catch { /* next */ }
  }
  return "";
}
const strip = (html) => String(html || "").replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim();
/** Licence, author and page of a Commons file, from Commons' own API. */
export async function commonsInfo(title) {
  const u = new URL("https://commons.wikimedia.org/w/api.php");
  for (const [k, v] of Object.entries({ action: "query", format: "json", titles: title, prop: "imageinfo", iiprop: "url|extmetadata", origin: "*" })) u.searchParams.set(k, v);
  const r = await fetch(u);
  if (!r.ok) throw new Error(`Commons answered ${r.status}`);
  const page = Object.values((await r.json()).query?.pages || {})[0], ii = page?.imageinfo?.[0];
  if (!ii) throw new Error("Commons does not know this file");
  const m = ii.extmetadata || {};
  return { licence: strip(m.LicenseShortName?.value), credit: strip(m.Artist?.value).slice(0, 200) || "Unknown", page: ii.descriptionurl, file: ii.url,
    title: strip(m.ObjectName?.value) || title.replace(/^File:/i, "").replace(/\.\w+$/, "") };
}
/** Same rule as the Desk (erp/src/modules/marketing-library.js): licences that allow ads and edits. */
export function licenceOk(text) {
  const s = String(text || "").replace(/[_\s]+/g, " ").trim().toLowerCase()
    .replace(/^cc[ -]?by(?:[ -](sa))?\b[ -]?/, (_, sa) => (sa ? "cc by-sa " : "cc by ")).replace(/^cc[ -]?zero\b|^cc[ -]0\b/, "cc0").trim();
  return !/\b(nc|nd)\b/.test(s) && /^(public domain( mark)?( [0-9.]+)?|pd\b.*|pdm( [0-9.]+)?|cc0( [0-9.]+)?|cc by(-sa)?( [0-9.]+)?( [a-z]{2,3})?)$/.test(s);
}
/** "Aerial view of Dubai skyline" from ".../aerial-view-of-dubai-skyline-62TL4V2" or a file name. */
export function niceTitle(page, file) {
  const slug = page && itemPage(page) ? new URL(page).pathname.split("/").pop().replace(/-[A-Z0-9]{6,}$/, "") : String(file || "").split(/[\\/]/).pop().replace(/\.\w+$/, "");
  const t = slug.replace(/[-_]+/g, " ").replace(/\s+/g, " ").trim();
  return t ? t[0].toUpperCase() + t.slice(1) : "";
}
