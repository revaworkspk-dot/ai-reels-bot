// Find photos for the library (Marketing > Library > Find, decision 138): Wikimedia Commons and Openverse, only licences
// that allow ads and edits (public domain, CC0, CC BY, CC BY-SA). Runs in the Worker before the database is touched:
// it reads search results only, never downloads a photo (the sync bot does that once someone adds one).
import { licenceOk } from "./modules/marketing-library.js";

const UA = { "user-agent": "ShortlistDesk/1.0 (https://shortlist.ae; photo library)", accept: "application/json" };
const strip = (html) => String(html || "").replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&nbsp;/g, " ").replace(/\s+/g, " ").trim();

export async function commons(q, fetcher = fetch) {
  const u = new URL("https://commons.wikimedia.org/w/api.php");
  for (const [k, v] of Object.entries({ action: "query", format: "json", generator: "search", gsrnamespace: "6", gsrsearch: `${q} filetype:bitmap`, gsrlimit: "30",
    prop: "imageinfo", iiprop: "url|size|extmetadata", iiurlwidth: "480", origin: "*" })) u.searchParams.set(k, v);
  const r = await fetcher(u, { headers: UA });
  if (!r.ok) throw new Error(`Wikimedia Commons answered ${r.status}`);
  const pages = Object.values((await r.json()).query?.pages || {}).sort((a, b) => (a.index ?? 99) - (b.index ?? 99));
  return pages.flatMap((p) => {
    const ii = p.imageinfo?.[0], m = ii?.extmetadata || {}, licence = strip(m.LicenseShortName?.value);
    if (!ii || !licenceOk(licence) || (ii.width || 0) < 800) return [];
    return [{ source: "Wikimedia Commons", title: strip(m.ObjectName?.value) || p.title.replace(/^File:/, "").replace(/\.\w+$/, ""), thumb: ii.thumburl || ii.url, file_url: ii.url,
      page_url: ii.descriptionurl || "", licence, credit: (strip(m.Artist?.value) || "Unknown").slice(0, 120), width: ii.width, height: ii.height }];
  });
}

export async function openverse(q, fetcher = fetch) {
  const u = new URL("https://api.openverse.org/v1/images/");
  for (const [k, v] of Object.entries({ q, page_size: "30", license: "cc0,pdm,by,by-sa", mature: "false" })) u.searchParams.set(k, v);
  const r = await fetcher(u, { headers: UA });
  if (!r.ok) throw new Error(`Openverse answered ${r.status}`);
  return ((await r.json()).results || []).flatMap((x) => {
    let licence = `CC ${String(x.license || "").toUpperCase()} ${x.license_version || ""}`.trim();
    licence = { "CC CC0 1.0": "CC0", "CC PDM 1.0": "Public domain mark" }[licence] || licence;
    if (!licenceOk(licence) || (x.width && x.width < 800) || !/^https:\/\//.test(x.url || "")) return [];
    return [{ source: `Openverse (${x.source || x.provider || "web"})`, title: strip(x.title) || "Untitled", thumb: x.thumbnail || x.url, file_url: x.url, page_url: x.foreign_landing_url || "",
      licence, credit: (strip(x.creator) || "Unknown").slice(0, 120), width: x.width || null, height: x.height || null }];
  });
}

/** Both searches; a source that fails is reported, the other still answers. */
export async function findPhotos(q, fetcher = fetch) {
  const query = String(q || "").replace(/\s+/g, " ").trim().slice(0, 100);
  if (query.length < 2) return { q: query, results: [], error: "Type what the photo should show" };
  const got = await Promise.allSettled([commons(query, fetcher), openverse(query, fetcher)]);
  const errors = got.filter((g) => g.status === "rejected").map((g) => String(g.reason?.message || g.reason).slice(0, 120));
  return { q: query, results: got.flatMap((g) => (g.status === "fulfilled" ? g.value : [])), error: errors.join("; ") || null };
}
