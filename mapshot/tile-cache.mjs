// Local tile cache for satellite map shots (owner, 21 Dec: "good clip" - now make it fast).
// Every Remotion worker runs its own map; without this each one downloaded the same EOX satellite and terrain tiles
// from free servers that slow down bursts, and a 9-second clip took over 30 minutes. This server fetches each tile once,
// keeps it on disk (mapshot/.tilecache, also reused between runs when the workflow caches it), limits requests to the
// free servers to a few at a time and retries politely.
//   node tile-cache.mjs            (port from TILE_PORT, default 8735)
//   GET /sat/{z}/{y}/{x}.jpg  -> EOxCloudless 2016 (CC BY 4.0)
//   GET /dem/{z}/{x}/{y}.png  -> Terrarium elevation (AWS open data)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const PORT = Number(process.env.TILE_PORT || 8735);
const DIR = process.env.TILE_CACHE_DIR || path.join(path.dirname(new URL(import.meta.url).pathname), '.tilecache');
const UPSTREAM = {
  sat: (z, a, b) => `https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless_3857/default/g/${z}/${a}/${b}.jpg`,  // a=y, b=x
  dem: (z, a, b) => `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${z}/${a}/${b}.png`,          // a=x, b=y
};
const TYPE = {sat: 'image/jpeg', dem: 'image/png'};
const MAX_PARALLEL = {sat: 6, dem: 8};  // polite to the free servers
const active = {sat: 0, dem: 0};
const queue = {sat: [], dem: []};
const pending = new Map();  // the same tile asked by several workers at once: fetched once
let hits = 0, fetched = 0, failed = 0;

const slot = (kind) => new Promise((ok) => {
  const go = () => { active[kind]++; ok(() => { active[kind]--; const n = queue[kind].shift(); if (n) n(); }); };
  active[kind] < MAX_PARALLEL[kind] ? go() : queue[kind].push(go);
});

async function upstream(kind, z, a, b) {
  const release = await slot(kind);
  try {
    for (let i = 0; i < 5; i++) {
      try {
        const r = await fetch(UPSTREAM[kind](z, a, b), {headers: {'User-Agent': 'reels-mapshot/1.0 (tile cache)'}});
        if (r.ok) return Buffer.from(await r.arrayBuffer());
        if (r.status === 404) return null;  // no tile there (open sea at high zoom)
      } catch { /* network blip: try again */ }
      await new Promise((w) => setTimeout(w, 500 * 2 ** i));
    }
    return null;
  } finally { release(); }
}

async function tile(kind, z, a, b) {
  const file = path.join(DIR, kind, String(z), String(a), `${b}`);
  if (fs.existsSync(file)) { hits++; return fs.readFileSync(file); }
  const key = `${kind}/${z}/${a}/${b}`;
  if (!pending.has(key)) {
    pending.set(key, upstream(kind, z, a, b).then((buf) => {
      pending.delete(key);
      if (buf) { fs.mkdirSync(path.dirname(file), {recursive: true}); fs.writeFileSync(file, buf); fetched++; } else failed++;
      return buf;
    }));
  }
  return pending.get(key);
}

// OpenFreeMap (street names, roads): passed through and cached too, its TileJSON pointed back at this server
async function ofm(rest, base) {
  const file = path.join(DIR, 'ofm', rest.replace(/[^\w./-]/g, '_'));
  if (fs.existsSync(file)) { hits++; return fs.readFileSync(file); }
  if (!pending.has(file)) {
    pending.set(file, (async () => {
      for (let i = 0; i < 4; i++) {
        try {
          const r = await fetch(`https://tiles.openfreemap.org/${rest}`);
          if (r.ok) { const b = Buffer.from(await r.arrayBuffer()); fs.mkdirSync(path.dirname(file), {recursive: true}); fs.writeFileSync(file, b); fetched++; return b; }
          if (r.status === 404) break;
        } catch { /* retry */ }
        await new Promise((w) => setTimeout(w, 400 * 2 ** i));
      }
      failed++; return null;
    })().finally(() => pending.delete(file)));
  }
  return pending.get(file);
}

http.createServer(async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  const o = req.url.match(/^\/ofm\/(.+)$/);
  if (o) {
    let buf = await ofm(o[1].split('?')[0], '');
    if (!buf) { res.statusCode = 404; res.end(); return; }
    if (o[1].startsWith('planet') && !o[1].endsWith('.pbf')) {  // the TileJSON: its tile addresses come back here
      buf = Buffer.from(buf.toString().replaceAll('https://tiles.openfreemap.org/', `http://${req.headers.host}/ofm/`));
      res.setHeader('Content-Type', 'application/json');
    } else if (o[1].endsWith('.pbf')) res.setHeader('Content-Type', 'application/x-protobuf');
    res.end(buf); return;
  }
  const m = req.url.match(/^\/(sat|dem)\/(\d{1,2})\/(\d+)\/(\d+)\.(?:jpg|png)/);
  if (req.url === '/stats') { res.end(JSON.stringify({hits, fetched, failed})); return; }
  if (!m) { res.statusCode = 404; res.end(); return; }
  const [, kind, z, a, b] = m;
  const buf = await tile(kind, z, a, b);
  if (!buf) { res.statusCode = 404; res.end(); return; }
  res.setHeader('Content-Type', TYPE[kind]);
  res.setHeader('Cache-Control', 'public, max-age=31536000');
  res.end(buf);
}).listen(PORT, '127.0.0.1', () => console.log(`tile cache on :${PORT} (${DIR})`));

process.on('SIGTERM', () => { console.log(`tile cache: ${hits} from disk, ${fetched} fetched, ${failed} missing`); process.exit(0); });
