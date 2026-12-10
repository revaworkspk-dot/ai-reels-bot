// Shortlist house brand (decision 159): social profile files, app icons and favicons from brand/shortlist/.
// Run: node scripts/brand_social.mjs   (uses the pre-installed Playwright Chromium; no network)
// Writes brand/shortlist/social/*.png + logo/shortlist-icon-round.svg, and the site/Desk/extension icons (decision 168).
import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

const { chromium } = createRequire(import.meta.url)("playwright"); // global install: ESM import cannot see it
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const B = path.join(ROOT, "brand/shortlist");
const OUT = path.join(B, "social");
fs.mkdirSync(OUT, { recursive: true });

const icon = fs.readFileSync(path.join(B, "logo/shortlist-icon.svg"), "utf8");
// Round variant for circle crops (Instagram, Facebook, WhatsApp, YouTube, LinkedIn, maskable app icons):
// the square inset frame becomes a circle and the S. shrinks to sit well inside it.
const frame = /<rect x="22\.67"[^>]*\/>/;
const glyph = /(<path transform="translate\(75\.41 234\.00\)"[^>]*\/>)/;
if (!frame.test(icon) || !glyph.test(icon)) throw new Error("shortlist-icon.svg changed shape: update brand_social.mjs");
const round = icon
  .replace(frame, '<circle cx="150" cy="150" r="118" fill="none" stroke="#fff" stroke-width="3.33"/>')
  .replace(glyph, '<g transform="translate(150 152) scale(0.78) translate(-150 -152)">$1</g>');
fs.writeFileSync(path.join(B, "logo/shortlist-icon-round.svg"), round);
// Flat round S. for profile pictures (owner's pick, 11 Dec: the ring and texture turn to noise at Instagram's 110 px):
// plain red, no frame, no texture, the S. 12% larger than on the square icon.
const smallSvg = fs.readFileSync(path.join(B, "logo/shortlist-icon-small.svg"), "utf8");
const g = smallSvg.match(glyph)[1];
const flat = smallSvg.replace(frame, "").replace(g, `<g transform="translate(150 150) scale(1.12) translate(-150 -158)">${g}</g>`);
fs.writeFileSync(path.join(B, "logo/shortlist-icon-round-flat.svg"), flat);
const img = (svg, n) => `<img src="data:image/svg+xml;base64,${Buffer.from(svg).toString("base64")}" width="${n}" height="${n}">`;

// Everything is inlined as data: URLs (a page made with setContent cannot open file:// URLs).
const data = (file, type) => `data:${type};base64,${fs.readFileSync(path.join(B, file)).toString("base64")}`;
const font = (f) => `url(${data("fonts/" + f, "font/woff2")})`;
const css = `
@font-face{font-family:"Source Serif 4";font-weight:600;src:${font("source-serif-4-latin-600-normal.woff2")}}
@font-face{font-family:"Source Sans 3";font-weight:400;src:${font("source-sans-3-latin-400-normal.woff2")}}
@font-face{font-family:"Source Sans 3";font-weight:700;src:${font("source-sans-3-latin-700-normal.woff2")}}
*{margin:0;padding:0;box-sizing:border-box}html,body{background:#fff;overflow:hidden}
.cv{position:relative;overflow:hidden;background:#fff;color:#121212;font-family:"Source Sans 3"}
.g{position:absolute;inset:0;background:url(${data("texture/guilloche-red-on-white.svg", "image/svg+xml")}) center/cover;opacity:.55;
  -webkit-mask-image:radial-gradient(ellipse 60% 70% at 85% 50%,#000 30%,transparent 75%)}
.tab{position:absolute;top:0;display:block}
.k{color:#C8001E;font-weight:700}.h{font-family:"Source Serif 4";font-weight:600;letter-spacing:-.01em;line-height:1.04}
.h em{font-style:normal;color:#C8001E}.m{color:#5C6470}.r{border-top:2px solid #E3E3E3}`;
const tab = data("logo/shortlist-tab.svg", "image/svg+xml");

// A white "leader page" banner: the tab hangs from the top edge over the left of the text block,
// kicker, two-line headline, hairline, url. Everything sits inside the given safe box (x, y, w, h).
function banner(W, H, safe, s) {
  const { x, y, w, h } = safe;
  return `<div class="cv" style="width:${W}px;height:${H}px"><div class="g"></div>
  <img class="tab" src="${tab}" style="left:${x}px;top:${s.tabTop ?? 0}px;height:${s.tab}px">
  <div style="position:absolute;left:${x}px;top:${y}px;width:${w}px;height:${h}px;display:flex;flex-direction:column;justify-content:${s.justify || "center"};padding-bottom:${s.pad || 0}px">
    <div class="k" style="font-size:${s.k}px;margin-bottom:${s.k * 0.6}px">UAE corporate services</div>
    <div class="h" style="font-size:${s.h}px">Set up properly.${s.oneLine ? " " : "<br>"}Then kept <em>in order.</em></div>
    ${s.url ? `<div class="r" style="margin-top:${s.k * 1.1}px;padding-top:${s.k * 0.7}px;font-size:${s.k * 0.95}px"><span class="m">Company setup, structuring, compliance and succession · </span><b>shortlist.ae</b></div>` : ""}
  </div></div>`;
}

const jobs = [
  // square profile pictures (all platforms crop them to a circle)
  { name: "profile-1080.png", W: 1080, H: 1080, html: img(flat, 1080) },
  { name: "instagram-profile-1080.png", W: 1080, H: 1080, html: img(flat, 1080) },
  { name: "whatsapp-640.png", W: 640, H: 640, html: img(flat, 640) },
  { name: "linkedin-logo-400.png", W: 400, H: 400, html: `<img src="data:image/svg+xml;base64,${Buffer.from(icon).toString("base64")}" width="400" height="400">` },
  // Facebook Page cover 1640x624: desktop shows it all; phones crop to the middle ~1190 px wide, and the round profile
  // picture covers the bottom-left on desktop - so the words sit in the middle 1100 px, clear of the bottom-left.
  { name: "facebook-cover-1640x624.png", W: 1640, H: 624, html: banner(1640, 624, { x: 300, y: 150, w: 1100, h: 400 }, { tab: 92, k: 30, h: 92, url: true }) },
  // YouTube banner 2560x1440: only the middle 1546x423 shows on every device; TVs show all of it.
  { name: "youtube-banner-2560x1440.png", W: 2560, H: 1440, html: banner(2560, 1440, { x: 507, y: 509, w: 1546, h: 423 }, { tab: 64, tabTop: 509, k: 28, h: 84, url: true, justify: "flex-end", pad: 8 }) },
  // LinkedIn company cover 1128x191: the logo covers the bottom-left, so the words go right of it.
  { name: "linkedin-cover-1128x191.png", W: 1128, H: 191, html: banner(1128, 191, { x: 300, y: 54, w: 800, h: 130 }, { tab: 42, k: 15, h: 40, oneLine: true, url: true }) },
];

// App icons and favicons (the square S. icon; its small variant without texture below 64 px).
const ICONS = path.join(B, "logo");
const iconJobs = [
  { file: path.join(ICONS, "shortlist-icon-192.png"), W: 192, svg: icon },
  { file: path.join(ICONS, "shortlist-icon-maskable-512.png"), W: 512, svg: round },
  { file: path.join(ICONS, "shortlist-icon-128.png"), W: 128, svg: icon },
];

const browser = await chromium.launch();
const page = await browser.newPage({ deviceScaleFactor: 1 });
for (const j of jobs) {
  await page.setViewportSize({ width: j.W, height: j.H });
  await page.setContent(`<!doctype html><style>${css}</style>${j.html}`, { waitUntil: "load" });
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: path.join(OUT, j.name), clip: { x: 0, y: 0, width: j.W, height: j.H } });
  console.log("social/" + j.name);
}
for (const j of iconJobs) {
  await page.setViewportSize({ width: j.W, height: j.W });
  await page.setContent(`<!doctype html><style>*{margin:0}</style><img src="data:image/svg+xml;base64,${Buffer.from(j.svg).toString("base64")}" width="${j.W}" height="${j.W}">`, { waitUntil: "load" });
  await page.screenshot({ path: j.file, clip: { x: 0, y: 0, width: j.W, height: j.W } });
  console.log(path.relative(ROOT, j.file));
}
await browser.close();

// favicon.ico with 16, 32 and 48 px inside (PIL), from the small icon PNGs already in the kit.
execFileSync("python3", ["-c", `
from PIL import Image
L='${ICONS}/shortlist-icon-'
ims=[Image.open(L+f'{s}.png').convert('RGBA') for s in (48,32,16)]
ims[0].save('${ICONS}/favicon.ico', sizes=[(48,48),(32,32),(16,16)], append_images=ims[1:])
`]);
console.log("logo/favicon.ico");
