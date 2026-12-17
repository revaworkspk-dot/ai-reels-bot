// Map shot proof of concept (decision 240). Renders three 1080x1920 test flights frame by frame with MapLibre + satellite
// imagery in headless Chromium, then encodes MP4s with ffmpeg. Usage: node scripts/map_poc/render.mjs [out_dir] [shot ids...]
import { createRequire } from "node:module";
import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import url from "node:url";

const { chromium } = createRequire(import.meta.url)("playwright"); // global install in CI images and Claude sandboxes
const here = path.dirname(url.fileURLToPath(import.meta.url));
const root = path.resolve(here, "../..");
const out = path.resolve(process.argv[2] || path.join(here, "out"));
const only = process.argv.slice(3);
const FPS = 30;
const route = JSON.parse(fs.readFileSync(path.join(here, "route_mumtaz_airport.json"), "utf8"));
const mumtaz = [72.85618, 33.58864], airport = [72.8256, 33.55153];
const bbox = route.coords.reduce((b, [x, y]) => [Math.min(b[0], x), Math.min(b[1], y), Math.max(b[2], x), Math.max(b[3], y)], [999, 999, -999, -999]);

const SHOTS = [
  { id: "zoom_in", seconds: 7, pts: { mumtaz },
    keys: [{ t: 0, center: [69.6, 30.2], zoom: 4.4 }, { t: 0.42, center: [73.02, 33.64], zoom: 9.6, bearing: 0 },
           { t: 0.86, center: mumtaz, zoom: 15.2, pitch: 50, bearing: -22 }, { t: 1, center: mumtaz, zoom: 15.45, pitch: 52, bearing: -30 }] },
  { id: "route", seconds: 6.5, pts: { mumtaz, airport }, route,
    fit: { bounds: [[bbox[0], bbox[1]], [bbox[2], bbox[3]]], padding: { top: 380, bottom: 520, left: 120, right: 120 }, pitch: 40, bearing: -15 },
    keys: [{ t: 0, fit: true, dz: 0.5, pitch: 40, bearing: -5 }, { t: 1, fit: true, dz: 0, pitch: 42, bearing: -20 }] },
  { id: "dubai", seconds: 7, pts: { marina: [55.1388, 25.0805], palm: [55.1385, 25.1175], burj: [55.27413, 25.19703] },
    keys: [{ t: 0, center: [55.1388, 25.0805], zoom: 15.6, pitch: 58, bearing: 40 }, { t: 0.4, center: [55.15, 25.10], zoom: 12.8, pitch: 40, bearing: 20 },
           { t: 1, center: [55.205, 25.14], zoom: 11.55, pitch: 30, bearing: 0 }] },
].filter((s) => !only.length || only.includes(s.id));

// Serve the page and the brand fonts from one local origin.
const site = path.join(out, "_site");
fs.mkdirSync(path.join(site, "fonts"), { recursive: true });
fs.copyFileSync(path.join(here, "map.html"), path.join(site, "map.html"));
for (const f of ["montserrat-latin-800-normal.woff2", "montserrat-latin-900-normal.woff2", "inter-latin-700-normal.woff2"])
  fs.copyFileSync(path.join(root, "render/public/fonts", f), path.join(site, "fonts", f));
const server = spawn("python3", ["-m", "http.server", "8765", "--bind", "127.0.0.1"], { cwd: site, stdio: "ignore" });
await new Promise((r) => setTimeout(r, 800));

const browser = await chromium.launch({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
try {
  for (const shot of SHOTS) {
    const page = await browser.newPage({ viewport: { width: 1080, height: 1920 }, deviceScaleFactor: 1 });
    page.on("console", (m) => m.type() === "error" && console.log("[page]", m.text()));
    await page.goto("http://127.0.0.1:8765/map.html");
    await page.evaluate((s) => window.setup(s), shot);
    const dir = path.join(out, shot.id); fs.rmSync(dir, { recursive: true, force: true }); fs.mkdirSync(dir, { recursive: true });
    const n = Math.round(shot.seconds * FPS), t0 = Date.now();
    for (let i = 0; i < n; i++) {
      await page.evaluate(([t, time]) => window.frame(t, time), [i / (n - 1), i / FPS]);
      await page.screenshot({ path: path.join(dir, `f${String(i).padStart(4, "0")}.jpg`), type: "jpeg", quality: 92 });
      if (i % 30 === 0) console.log(`${shot.id}: frame ${i}/${n} (${((Date.now() - t0) / 1000).toFixed(0)} s)`);
    }
    const mp4 = path.join(out, `map_${shot.id}.mp4`);
    execFileSync("ffmpeg", ["-v", "error", "-y", "-framerate", String(FPS), "-i", path.join(dir, "f%04d.jpg"),
      "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "18", "-preset", "medium", "-movflags", "+faststart", mp4]);
    console.log(`${shot.id}: ${mp4} in ${((Date.now() - t0) / 1000).toFixed(0)} s`);
    await page.close();
  }
} finally { await browser.close(); server.kill(); }
