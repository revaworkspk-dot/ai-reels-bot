"""Map shots in reels (decision 242; proof of concept approved by the owner 17 Dec - docs/MAP_FLIGHTS.md).

A channel with "map_shots": true lets the writer give a `photo` beat a `map`:
  {"kind": "outline", "area": "Islamabad Capital Territory", "title": "...", "stat": "906 km²", "pins": [...]}
  {"kind": "route", "from": "Zero Point, Islamabad", "to": "Islamabad International Airport", "pins": [...]}
  {"kind": "pins", "pins": [{"place": "Mumtaz City, Islamabad", "label": "MUMTAZ CITY"}, ...]}
The photo is gathered as usual (it is the fallback). Once shot lengths are known, auto_maps() renders each map beat as a
clip in mapshot/ (Remotion + MapLibre, OpenStreetMap / OpenFreeMap tiles, no keys) and puts it in place of the photo,
the way website recordings are (pipeline/webrec.py). Places come from Nominatim (OpenStreetMap; one request a second,
results cached for the run), boundaries from Nominatim polygons, road routes from the public OSRM router. Anything
not found is left out; a map with nothing on it keeps the photo.
"""
from __future__ import annotations

import json
import math
import os
import subprocess
import time
from pathlib import Path

import requests

ROOT = Path(__file__).resolve().parent.parent
MAPSHOT = ROOT / "mapshot"
UA = {"User-Agent": "reels-bot-mapshot/1.0 (map shots for short videos)"}
NOMINATIM = "https://nominatim.openstreetmap.org/search"
OSRM = "https://router.project-osrm.org/route/v1/driving"
W, H = 1080, 1920
SAFE_TOP, SAFE_BOTTOM, SAFE_SIDE = 380, 560, 90  # title on top, captions at the bottom: the map's content fits between
MIN_SECONDS = 3.5
_cache: dict = {}
_last = [0.0]


class MapError(RuntimeError):
    pass


# ---------------------------------------------------------------- OpenStreetMap lookups
def _nominatim(q: str, polygon: bool = False, country: str = "") -> list[dict]:
    key = (q.lower(), polygon, country)
    if key in _cache:
        return _cache[key]
    wait = 1.1 - (time.time() - _last[0])  # Nominatim usage policy: at most one request a second
    if wait > 0:
        time.sleep(wait)
    params = {"format": "jsonv2", "limit": 3, "q": q}
    if polygon:
        params.update(polygon_geojson=1, polygon_threshold=0.001)
    if country:
        params["countrycodes"] = country
    try:
        r = requests.get(NOMINATIM, params=params, headers=UA, timeout=30)
        out = r.json() if r.ok else []
    except (requests.RequestException, ValueError):
        out = []
    _last[0] = time.time()
    _cache[key] = out
    return out


def geocode(place: str, country: str = "") -> tuple[float, float] | None:
    """Coordinates of a place. "Mumtaz City, Islamabad" is filed under Fateh Jang on OpenStreetMap: when the full name finds
    nothing, the name before the first comma is tried in the channel's country."""
    tries = [place] + ([place.split(",")[0].strip()] if "," in place and country else [])
    for q in tries:
        for r in _nominatim(q, country=country):
            try:
                return round(float(r["lon"]), 5), round(float(r["lat"]), 5)
            except (KeyError, ValueError):
                continue
    return None


def _ring_area(ring: list) -> float:
    return abs(sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(ring, ring[1:])))


def area(name: str, country: str = "", most: int = 400) -> list[list[float]] | None:
    """The outer boundary of a named area (the largest ring), at most `most` points."""
    for r in _nominatim(name, polygon=True, country=country):
        g = r.get("geojson") or {}
        rings = []
        if g.get("type") == "Polygon":
            rings = [g["coordinates"][0]]
        elif g.get("type") == "MultiPolygon":
            rings = [p[0] for p in g["coordinates"]]
        if rings:
            ring = max(rings, key=_ring_area)
            step = max(1, math.ceil(len(ring) / most))
            ring = ring[::step] + ([ring[0]] if ring[::step][-1] != ring[0] else [])
            return [[round(x, 5), round(y, 5)] for x, y in ring]
    return None


def route(a: tuple[float, float], b: tuple[float, float]) -> tuple[list[list[float]], float, float] | None:
    """Road route a -> b: (points, km, minutes)."""
    try:
        r = requests.get(f"{OSRM}/{a[0]},{a[1]};{b[0]},{b[1]}", params={"overview": "full", "geometries": "geojson"},
                         headers=UA, timeout=30).json()
        rt = r["routes"][0]
    except (requests.RequestException, ValueError, KeyError, IndexError):
        return None
    pts = rt["geometry"]["coordinates"]
    step = max(1, math.ceil(len(pts) / 500))
    pts = pts[::step] + ([pts[-1]] if pts[::step][-1] != pts[-1] else [])
    return [[round(x, 5), round(y, 5)] for x, y in pts], rt["distance"] / 1000, rt["duration"] / 60


# ---------------------------------------------------------------- camera and look
def _merc_y(lat: float) -> float:
    s = math.sin(math.radians(max(min(lat, 85), -85)))
    return 0.5 - math.log((1 + s) / (1 - s)) / (4 * math.pi)


def fit(points: list[tuple[float, float]], single_zoom: float = 13.0) -> dict:
    """Camera (center + zoom) that shows every point inside the safe area of a 1080x1920 frame (512 px tiles)."""
    xs, ys = [p[0] for p in points], [p[1] for p in points]
    cx, cy = (min(xs) + max(xs)) / 2, (min(ys) + max(ys)) / 2
    dx = (max(xs) - min(xs)) / 360
    dy = abs(_merc_y(min(ys)) - _merc_y(max(ys)))
    if dx < 1e-6 and dy < 1e-6:
        return {"lng": round(cx, 5), "lat": round(cy, 5), "zoom": single_zoom}
    fw, fh = W - 2 * SAFE_SIDE, H - SAFE_TOP - SAFE_BOTTOM
    zoom = min(math.log2(fw / (512 * dx)) if dx > 1e-6 else 18, math.log2(fh / (512 * dy)) if dy > 1e-6 else 18)
    # the content is centred in the safe band, not the frame: move the centre down by the band's offset
    off = (SAFE_TOP - SAFE_BOTTOM) / 2 / (512 * 2 ** zoom)
    lat = math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * (_merc_y(cy) - off)))))
    return {"lng": round(cx, 5), "lat": round(lat, 5), "zoom": round(min(zoom, 15.5), 2)}


def brand(theme: dict) -> dict:
    """Map colours from the channel's look.json theme (dark looks)."""
    acc = theme.get("primary") or theme.get("accent") or "#E2552F"
    bg = theme.get("bgBottom") or "#141312"
    return {"name": "channel", "bg": bg, "water": "#1d2a33", "land": theme.get("bgTop") or "#22201e", "road": "#4d4844",
            "roadMajor": _mix(acc, bg, 0.55), "building": "#2e2b28", "boundary": acc, "label": "#ffffff", "labelHalo": bg,
            "accent": acc, "glow": _mix(acc, "#ffffff", 0.7), "places": ["country", "city", "suburb"]}


def _mix(a: str, b: str, k: float) -> str:
    pa, pb = [int(a[i:i + 2], 16) for i in (1, 3, 5)], [int(b[i:i + 2], 16) for i in (1, 3, 5)]
    return "#" + "".join(f"{round(x * k + y * (1 - k)):02x}" for x, y in zip(pa, pb))


def build(spec: dict, seconds: float, theme: dict, country: str = "", satellite: bool = False,
          style: str = "") -> tuple[dict, list[str]]:
    """Props for the MapShot composition + notes (what was left out). Raises MapError when nothing was found.
    style = the channel's profile map_style ("satellite", "toy" or "" for the flat dark map); satellite=True is the old
    switch for "satellite"."""
    notes, pts, props = [], [], {"seconds": round(max(seconds, MIN_SECONDS), 2), "brand": brand(theme)}
    kind = spec.get("kind") or "pins"
    if kind == "outline" and spec.get("area"):
        ring = area(spec["area"], country)
        if ring:
            props["outline"] = {"coords": ring, "draw": [0.3, 0.7], "fill": [0.62, 0.78]}
            pts += [tuple(p) for p in ring]
        else:
            notes.append(f"no boundary found for '{spec['area']}'")
    if kind == "route" and spec.get("from") and spec.get("to"):
        a, b = geocode(spec["from"], country), geocode(spec["to"], country)
        rt = route(a, b) if a and b else None
        if rt:
            coords, km, mins = rt
            props["path"] = {"coords": coords, "draw": [0.12, 0.7]}
            pts += [tuple(p) for p in coords]
            if not spec.get("stat"):
                props["badges"] = [{"text": f"{round(km)} km · ~{round(mins)} min", "at": 0.72, "y": 330}]
        else:
            notes.append(f"no road route found from '{spec['from']}' to '{spec['to']}'")
    pins = []
    for k, p in enumerate((spec.get("pins") or [])[:4]):
        ll = geocode(p.get("place") or "", country) if p.get("place") else None
        if not ll:
            notes.append(f"place not found: '{p.get('place')}'")
            continue
        pins.append({"lng": ll[0], "lat": ll[1], "label": (p.get("label") or p["place"].split(",")[0]).upper()[:22],
                     "at": round(0.88 + 0.07 * k, 2), "below": bool(p.get("below"))})
        pts.append(ll)
    if pins:
        props["pins"] = pins
    if style == "toy" and kind == "pins" and len(pins) == 1 and not props.get("outline"):
        # toy look: one named district (DIFC, a free zone) gets its own OpenStreetMap boundary as the glowing fence
        ring = area(spec["pins"][0].get("place") or "", country)
        if ring and max(p[0] for p in ring) - min(p[0] for p in ring) < 0.04 and max(p[1] for p in ring) - min(p[1] for p in ring) < 0.04:
            props["outline"] = {"coords": ring, "draw": [0.3, 0.7], "fill": [0.62, 0.78]}
            pts += [tuple(p) for p in ring]
    if not pts:
        raise MapError("; ".join(notes) or "nothing to show on the map")
    if spec.get("stat"):
        props["badges"] = [{"text": str(spec["stat"])[:28], "at": 0.74, "y": 330}]
    # no title strip on the map (20 Dec checker: a plain Arial-like title jammed under the series badge on every map);
    # the captions and the badge card carry the words
    end = fit(pts)
    props["to"] = end
    props["from"] = {"lng": end["lng"], "lat": end["lat"], "zoom": round(max(end["zoom"] - 3.2, 3.5), 2)}  # fly in to the place
    if style == "toy" and kind != "route" and _toy_zoom(end, len(pts)) >= TOY_MIN_ZOOM:
        _toy(props, theme, len(pts))
    elif satellite or style in ("satellite", "toy"):  # toy: wide areas and routes (no buildings that far out) fly in by satellite
        _earth_studio(props, pins, kind)
    return props, notes


TOY_MIN_ZOOM = 14.0  # buildings only come in the tiles from zoom 13; under 14 the toy look is an empty beige map


def _toy_zoom(end: dict, points: int) -> float:
    """Where a toy shot lands: one place = a close street view; several places or an area = their fit plus a little."""
    return 15.6 if points == 1 else end["zoom"] + 0.4


def _toy(props: dict, theme: dict, points: int) -> None:
    """Toy 3D look (owner, 27 Dec: chose it for Shortlist + Brick & Mortar after the DIFC test): OpenStreetMap buildings
    as soft clay blocks on light paper, green parks, white streets, toy trees along the main streets, the boundary as a
    glowing see-through fence in the channel's colour, a slow drone glide that ends tilted and orbiting. OpenStreetMap
    only (decision 242), no satellite, no AI. Credit: OpenStreetMap contributors · OpenFreeMap."""
    end = props["to"]
    acc = theme.get("primary") or theme.get("accent") or "#E2552F"
    props["brand"] = {"name": "toy", "bg": "#e8e2d6", "water": "#a8cdd6", "land": "#ece6da", "road": "#fbfaf6",
                      "roadMajor": "#ffffff", "building": "#d8d2c6", "boundary": acc, "label": "#1c1c1c",
                      "labelHalo": "#ffffff", "accent": acc, "glow": _mix(acc, "#ffffff", 0.6)}
    z = round(min(_toy_zoom(end, points), 16.4), 2)
    props.update(toy=True, orbit=16, pixelRatio=0.75)
    props["to"] = {**end, "zoom": z, "pitch": 55, "bearing": 10}
    props["from"] = {"lng": end["lng"], "lat": round(end["lat"] - 0.004 * 2 ** (15.6 - z), 5), "zoom": round(max(z - 1.0, 13.6), 2),
                     "pitch": 48, "bearing": -30}
    if props.get("outline"):
        props["outline"].update(wall=40 if z >= 15 else 80, draw=[0.2, 0.62], fill=[0.55, 0.72])
    props["trees"] = z >= 14.6


def map_style() -> str:
    """The channel's profile map_style: "toy" (decision 303), "satellite" (decision 264) or "" (flat dark map)."""
    from pipeline import profile
    return str(profile.load().get("map_style") or "")


def _earth_studio(props: dict, pins: list[dict], kind: str) -> None:
    """Satellite look (owner, 21 Dec: "good clip"): from high up (8 zoom levels out, straight down) the camera flies in,
    tilts to 55 degrees and turns slowly; a glowing ring draws round the main place (one pin, or a route's end); for an
    outline the boundary itself is the highlight. Flat (no 3D terrain) and the map drawn at half resolution: about 3 min
    per clip on 4 cores instead of 30+. Imagery: EOxCloudless 2016 (CC BY 4.0), credited on the clip."""
    end = props["to"]
    props.update(satellite=True, pixelRatio=0.5, orbit=18)
    props["to"] = {**end, "zoom": round(min(end["zoom"] + 0.3, 14.2), 2), "pitch": 55, "bearing": -20}
    props["from"] = {"lng": end["lng"], "lat": end["lat"], "zoom": round(max(end["zoom"] - 8, 3.2), 2), "pitch": 0, "bearing": 0}
    focus = pins[-1] if kind == "route" and pins else (pins[0] if len(pins) == 1 else None)
    if focus:
        km = round(max(0.4, min(6.0, 40000 / (2 ** end["zoom"]) / 2.2)), 2)  # about a fifth of the frame width
        props["ring"] = {"lng": focus["lng"], "lat": focus["lat"], "km": km, "draw": [0.62, 0.8]}


def satellite_on() -> bool:
    """Channels with profile "map_style": "satellite" get the Earth Studio look (decision 264)."""
    from pipeline import profile
    return profile.load().get("map_style") in ("satellite", "toy")  # toy falls back to satellite for wide areas


TILE_PORT = 8735


def _tile_cache():
    """The local tile cache (mapshot/tile-cache.mjs): every render worker shares one download of each satellite tile."""
    import urllib.request
    try:
        urllib.request.urlopen(f"http://127.0.0.1:{TILE_PORT}/stats", timeout=2)
        return None  # already running
    except Exception:  # noqa: BLE001
        pass
    p = subprocess.Popen(["node", "tile-cache.mjs"], cwd=MAPSHOT, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True,
                         env={**os.environ, "TILE_PORT": str(TILE_PORT)})
    for _ in range(20):
        time.sleep(0.25)
        try:
            urllib.request.urlopen(f"http://127.0.0.1:{TILE_PORT}/stats", timeout=2)
            return p
        except Exception:  # noqa: BLE001
            continue
    return p


# ---------------------------------------------------------------- render
def render(jobs: list[tuple[dict, Path]], timeout: int = 1500) -> dict[Path, str]:
    """Render several map shots at once (software WebGL). Returns {out: error} for the ones that failed."""
    if not jobs:
        return {}
    if not (MAPSHOT / "node_modules").exists():
        return {out: "map renderer not installed (cd mapshot && npm ci)" for _, out in jobs}
    cache = None
    if any(props.get("satellite") for props, _ in jobs):
        cache = _tile_cache()
        for props, _ in jobs:
            if props.get("satellite"):
                props["tileBase"] = f"http://127.0.0.1:{TILE_PORT}"
    try:
        return _render(jobs, timeout)
    finally:
        if cache:
            cache.terminate()


def _render(jobs: list[tuple[dict, Path]], timeout: int) -> dict[Path, str]:
    each = max(1, (os.cpu_count() or 2) // len(jobs))
    procs = []
    for props, out in jobs:
        pf = out.with_suffix(".props.json")
        comp = props.pop("composition", "MapShot")  # "MapShotWide": 16:9 for long-form videos
        pf.write_text(json.dumps(props))
        cmd = ["npx", "remotion", "render", "src/index.ts", comp, str(out.resolve()), f"--props={pf.resolve()}",
               "--gl=swangle", f"--concurrency={each}", "--timeout=90000", "--log=error"]
        procs.append((out, subprocess.Popen(cmd, cwd=MAPSHOT, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)))
    errors, deadline = {}, time.time() + timeout
    for out, p in procs:
        try:
            log, _ = p.communicate(timeout=max(10, deadline - time.time()))
        except subprocess.TimeoutExpired:
            p.kill()
            errors[out] = "timed out"
            continue
        if p.returncode != 0 or not out.exists() or out.stat().st_size < 20000:
            errors[out] = (log or "").strip()[-300:] or f"exit {p.returncode}"
    return errors


def auto_maps(edl: dict, script: dict, gen: Path, theme: dict, country: str = "", most: int = 2) -> list[str]:
    """Beats with a `map` become map clips once shot lengths are known; the photo stays when a map fails."""
    from pipeline import webrec
    from pipeline.build_edl import beat_index
    beats, notes, jobs, done = script.get("beats") or [], [], [], set()
    for i, sh in enumerate(edl["shots"]):
        if len(jobs) >= most:
            break
        n = beat_index(sh)
        b = beats[n] if n is not None and 0 <= n < len(beats) else {}
        if n in done or not isinstance(b.get("map"), dict) or sh.get("type") in webrec.FIXED or sh.get("cover"):
            continue
        done.add(n)
        room = webrec.make_room(edl, i, MIN_SECONDS)
        g = sorted(set([j for j, s in enumerate(edl["shots"]) if beat_index(s) == n] +
                       [int(j) for j in (room.get("absorbed") or {})]))
        span = max(edl["shots"][j]["end"] for j in g) - min(edl["shots"][j]["start"] for j in g)
        try:
            props, why = build(b["map"], span + 0.4, theme, country, style=map_style())
        except MapError as e:
            webrec.put_back(edl, room)
            notes.append(f"shot {i}: no map ({e}) - the photo stays")
            continue
        notes += [f"shot {i}: map - {w}" for w in why]
        jobs.append((props, gen / f"beat{n}_map.mp4", g, room, i, span))
    errors = render([(p, out) for p, out, *_ in jobs])
    for props, out, g, room, i, span in jobs:
        if out in errors:
            webrec.put_back(edl, room)
            notes.append(f"shot {i}: map not rendered ({errors[out][:160]}) - the photo stays")
            continue
        pic = {"type": "video", "src": f"gen/{out.name}", "source": "map: Imagery EOxCloudless 2016 by EOX (contains modified Copernicus Sentinel data 2016) · © OpenStreetMap" if props.get("satellite") else "map: © OpenStreetMap contributors · OpenFreeMap",
               "landscape": False, "beat": beat_index(edl["shots"][g[0]])}
        first = min(edl["shots"][j]["start"] for j in g)
        for j in g:
            keep = {k: edl["shots"][j][k] for k in ("start", "end", "transitionIn") if k in edl["shots"][j]}
            off = round(keep["start"] - first, 3)
            edl["shots"][j] = {**pic, **keep, **({"clipFrom": off} if off > 0 else {})}
        notes.append(f"shot {i}: map clip ({span:.1f}s)")
    return notes
