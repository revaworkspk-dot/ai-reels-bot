// Builds the UI5 Web Components bundle and copies the 72 font and English locale data into public/ui5/ (not committed).
// Run: npm run build (the deploy workflow does it before deploying).
import { build } from "esbuild";
import { mkdirSync, copyFileSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url)), out = join(here, "..", "public", "ui5"), req = createRequire(import.meta.url);
rmSync(out, { recursive: true, force: true }); mkdirSync(join(out, "fonts"), { recursive: true });
await build({ entryPoints: [join(here, "entry.js")], bundle: true, format: "esm", minify: true, target: "es2021", outfile: join(out, "ui5.js"), legalComments: "linked", logLevel: "warning" });

// The 72 font faces UI5 would load from a CDN, rewritten to the Desk's own copies.
const base = dirname(req.resolve("@ui5/webcomponents-base/package.json"));
const css = (await import(join(base, "dist/generated/css/FontFace.css.js"))).default;
const fontDir = join(dirname(req.resolve("@sap-theming/theming-base-content/package.json")), "content/Base/baseLib/baseTheme/fonts");
const used = new Set();
const local = css.replace(/url\(https:\/\/[^)]*\/fonts\/([\w-]+\.woff2)\)/g, (_, f) => { used.add(f); return `url(/ui5/fonts/${f})`; })
  .replace(/@font-face\{/g, "@font-face{font-display:swap;");
for (const f of used) copyFileSync(join(fontDir, f), join(out, "fonts", f));
writeFileSync(join(out, "fonts.css"), "/* 72 font (from @sap-theming/theming-base-content), served by the Desk */\n" + local + "\n");
copyFileSync(join(dirname(req.resolve("@ui5/webcomponents-localization/package.json")), "dist/generated/assets/cldr/en.json"), join(out, "cldr-en.json"));
console.log(`ui5 bundle built: ${used.size} font files`);
