// Shared by the background worker, the send window and the toolbar popup.
export const DEFAULT_DESK = "https://desk.shortlist.ae";
export const FOLDER = "Desk Library"; // a subfolder of Chrome's Downloads folder (Chrome allows no other place)
export const ENVATO = /(^|\.)envato\.com$|(^|\.)envatousercontent\.com$/i;

export async function settings() {
  const s = await chrome.storage.local.get({ desk: DEFAULT_DESK, entity: "", folder: true, ask: true, sent: [] });
  return s;
}
export const hostOf = (u) => { try { return new URL(u).hostname; } catch { return ""; } };
/** A download that came from Envato: the file's address or the page it was started from. */
export const fromEnvato = (item) => ENVATO.test(hostOf(item.finalUrl || item.url)) || ENVATO.test(hostOf(item.referrer || ""));
/** The Elements item page (https://elements.envato.com/<slug>-<ID>), if the download was started from one. */
export function itemPage(u) {
  try {
    const x = new URL(u);
    if (!/^(www\.)?elements\.envato\.com$/i.test(x.hostname)) return "";
    return /-[A-Z0-9]{6,}\/?$/.test(x.pathname) ? `https://elements.envato.com${x.pathname.replace(/\/$/, "")}` : "";
  } catch { return ""; }
}
/** "Aerial view of Dubai skyline" from ".../aerial-view-of-dubai-skyline-62TL4V2" or a file name. */
export function niceTitle(page, file) {
  const slug = page ? new URL(page).pathname.split("/").pop().replace(/-[A-Z0-9]{6,}$/, "") : String(file || "").split(/[\\/]/).pop().replace(/\.\w+$/, "");
  const t = slug.replace(/[-_]+/g, " ").replace(/\s+/g, " ").trim();
  return t ? t[0].toUpperCase() + t.slice(1) : "";
}
