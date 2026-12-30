// sitemap.xml: every public page of the site, built from the same collections as the pages themselves.
import { getCollection } from "astro:content";
import { topicSlug } from "../site.js";
const FIXED = ["", "setup/", "guides/", "contact/", "find-your-structure/"];
export async function GET({ site }) {
  const base = site.href.replace(/\/$/, "");
  const pages = (await getCollection("pages")).map((p) => ({ loc: `${p.data.path}/` }));
  const guides = (await getCollection("guides")).map((g) => ({ loc: `guides/${g.id}/`, lastmod: g.data.updated.toISOString().slice(0, 10) }));
  const topics = [...new Set((await getCollection("guides")).map((g) => g.data.topic))].map((t) => ({ loc: `guides/topic/${topicSlug(t)}/` }));
  const all = [...FIXED.map((loc) => ({ loc })), ...pages, ...topics, ...guides];
  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${all
    .map((u) => `  <url><loc>${base}/${u.loc}</loc>${u.lastmod ? `<lastmod>${u.lastmod}</lastmod>` : ""}</url>`).join("\n")}\n</urlset>\n`;
  return new Response(xml, { headers: { "Content-Type": "application/xml; charset=utf-8" } });
}
