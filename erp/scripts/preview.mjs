// Local preview of the Desk's screens: serves public/ and answers /api from the in-memory test world (test/helper.mjs),
// signed in as the owner, with the sample records loaded. No network, no AI. Run: npm run build && node scripts/preview.mjs [port]
import { createServer } from "node:http";
import { readFileSync, existsSync, statSync } from "node:fs";
import { extname, join, normalize } from "node:path";
import { world } from "../test/helper.mjs";
import { HttpError } from "../src/core.js";

const root = new URL("../public/", import.meta.url).pathname, port = +process.argv[2] || 8787;
const w = world(); w.call(w.owner, "POST", "seed", {});
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".woff2": "font/woff2", ".svg": "image/svg+xml", ".txt": "text/plain" };
createServer(async (req, res) => {
  const u = new URL(req.url, "http://x");
  if (u.pathname.startsWith("/api/")) {
    let body = ""; for await (const c of req) body += c;
    let out;
    try { out = w.raw(w.owner, req.method, u.pathname.slice(5), body ? JSON.parse(body) : undefined, Object.fromEntries(u.searchParams)); }
    catch (e) { out = e instanceof HttpError ? { status: e.status, data: { error: e.message } } : { status: 500, data: { error: e.message } }; }
    const data = out.data;
    if (typeof data === "string") { res.writeHead(out.status || 200, { "content-type": out.type || "text/plain" }); return res.end(data); }
    res.writeHead(out.status || 200, { "content-type": "application/json" }); return res.end(JSON.stringify(data));
  }
  let p = normalize(join(root, decodeURIComponent(u.pathname)));
  if (!p.startsWith(root)) { res.writeHead(403); return res.end(); }
  if (existsSync(p) && statSync(p).isDirectory()) p = join(p, "index.html");
  if (!existsSync(p)) { res.writeHead(404); return res.end("not found"); }
  res.writeHead(200, { "content-type": TYPES[extname(p)] || "application/octet-stream" }); res.end(readFileSync(p));
}).listen(port, () => console.log(`Desk preview on http://localhost:${port}`));
