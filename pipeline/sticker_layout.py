"""Where each sticker goes (1080x1920 frame) so it never oddly covers text the viewer still needs.

Rules (owner decision #43):
- Captions, series badge, source tag and the platform's own UI area are always off-limits.
- Text in the shot (hook, stat, names, screenshot/website page text + highlight, text baked into images found by Claude)
  is never covered - not even after it has been read (owner: frame review flagged half-covered titles; decision #62).
- Faces and the key subject are avoided (softer).
- placement "on" = covering is the point (a FAKE stamp on a headline): text/subject may be covered from frame one,
  and the sticker is pulled onto the target.
- No space -> the sticker gets smaller; still no space -> it is dropped (never slapped over fresh text).
- A spoken list (2-3 stickers in one beat) lands in a row, left to right, and stays until the beat ends.
"""
from __future__ import annotations

W, H = 1080, 1920
SAFE_TOP, SAFE_BOTTOM = 230, 1600  # progress bar / badges above, platform caption + buttons below
WEIGHT = {"captions": 40, "ui": 40, "face": 12, "text": 15, "text_read": 15, "subject": 3, "platform": 8, "sticker": 30}
ROT = [8, -9, 5, -6, 7, -4]
READ_WPS, READ_LEAD = 4.5, 0.5


def _box(x0, y0, x1, y1, kind, words=0):
    return {"b": (x0, y0, x1, y1), "kind": kind, "words": words}


def _hl_box(hl: dict, top=260, height=800, left=40, width=1000):
    return (left + hl["x"] / 100 * width, top + hl["y"] / 100 * height,
            left + (hl["x"] + hl["w"]) / 100 * width, top + (hl["y"] + hl["h"]) / 100 * height)


def zones_for(shot: dict, edl: dict, vision: list[dict] | None = None) -> list[dict]:
    """Protected areas of one shot in frame pixels."""
    t = shot.get("type")
    z = [_box(950, 900, W, 1700, "platform")]  # like/comment/share buttons
    if not shot.get("hideCaptions"):
        z.append(_box(40, 1230, 1040, 1600, "captions"))
    if edl.get("series"):
        z.append(_box(620, 40, 1050, 140, "ui"))
    if shot.get("source"):
        z.append(_box(40, 130, 720, 215, "ui"))
    if t == "stat":
        z.append(_box(60, 400, 1020, 860, "text", 3 + len(str(shot.get("label", "")).split())))
    elif t == "logo":
        z += [_box(240, 170, 840, 1060, "subject"), _box(140, 1040, 940, 1200, "text", 2)]
    elif t == "logovs":
        z += [_box(40, 360, 1040, 960, "subject"), _box(40, 950, 1040, 1180, "text", 3)]
    elif t == "cutout":
        z += [_box(300, 170, 780, 640, "face"), _box(200, 170, 880, 1060, "subject"), _box(140, 1040, 940, 1220, "text", 3)]
    elif t == "vs":
        z += [_box(40, 260, 1040, 720, "face"), _box(40, 1060, 1040, 1230, "text", 4)]
    elif t in ("screenshot", "website"):
        z.append(_box(40, 230, 1040, 1080, "text", 40))  # the page itself is text: never covered
        z.append(_box(40, 230, 1040, 430, "text", 8))  # its headline: never covered before it's read
        if shot.get("highlight"):
            z.append(_box(*_hl_box(shot["highlight"]), "text", 10))
    elif t == "photo":
        z.append(_box(140, 260, 940, 1150, "subject"))
    elif t == "collage":
        z.append(_box(80, 230, 1000, 1180, "subject"))
    elif t == "hook":
        z.append(_box(60, 500, 1020, 1200, "text", len(str(shot.get("text", "")).split())))
    for v in vision or []:  # full-frame image/video: what Claude found baked into the picture
        kind = v["kind"] if v["kind"] in ("text", "face", "subject") else "subject"
        z.append(_box(v["x"] * W, v["y"] * H, (v["x"] + v["w"]) * W, (v["y"] + v["h"]) * H, kind, 6 if kind == "text" else 0))
    return z


def _overlap(a, b) -> float:
    w = min(a[2], b[2]) - max(a[0], b[0])
    h = min(a[3], b[3]) - max(a[1], b[1])
    return max(0.0, w) * max(0.0, h)


def _score(box, zones, at, start, on: bool, others) -> float:
    area = (box[2] - box[0]) * (box[3] - box[1])
    s = 0.0
    for z in zones:
        o = _overlap(box, z["b"]) / area
        if not o:
            continue
        k = z["kind"]
        if k == "text":
            read = at >= start + READ_LEAD + z["words"] / READ_WPS
            w = 0 if on else WEIGHT["text_read" if read else "text"]
        elif k in ("face", "subject"):
            w = 0 if on else WEIGHT[k]
        else:
            w = WEIGHT[k]
        s += w * o
    for ob in others:
        s += WEIGHT["sticker"] * _overlap(box, ob) / area
    return s


def _target(zones):
    for kind in ("text", "face", "subject"):
        c = [z for z in zones if z["kind"] == kind]
        if c:
            return max(c, key=lambda z: (z["b"][2] - z["b"][0]) * (z["b"][3] - z["b"][1]))["b"]
    return None


def _candidates(size):
    half = size / 2
    xs = range(int(40 + half), int(1040 - half) + 1, 30)
    ys = range(int(SAFE_TOP + half), int(SAFE_BOTTOM - half) + 1, 30)
    return [(x, y) for y in ys for x in xs]


def _place_one(size, zones, at, start, on, others, prev=None):
    best = None
    tgt = _target(zones) if on else None
    for cx, cy in _candidates(size):
        box = (cx - size / 2, cy - size / 2, cx + size / 2, cy + size / 2)
        s = _score(box, zones, at, start, on, others)
        s += 0.25 * abs(cy - 700) / 700  # mild preference for the upper-middle, clear of captions
        if tgt:  # "on": pull the sticker onto its target
            tc = ((tgt[0] + tgt[2]) / 2, (tgt[1] + tgt[3]) / 2)
            s += 2.0 * (abs(cx - tc[0]) + abs(cy - tc[1])) / 1000
        if prev:  # list: same row, left to right
            s += 1.5 * abs(cy - prev[1]) / 300 + (3 if cx <= prev[0] + size * 0.6 else 0)
        if best is None or s < best[0]:
            best = (s, cx, cy, box)
    return best


SINGLE_SIZES = [520, 430, 350, 280]
GROUP_SIZES = [360, 300, 250, 210]
OK, DROP = 1.0, 4.0  # score <= OK: fine; > DROP even at the smallest size: drop the sticker


def layout(edl: dict, stickers: list[dict], vision: dict[int, list[dict]] | None = None) -> list[dict]:
    """stickers: [{at, beat, placement?, src, ...}] -> same dicts with x, y, size, r, dur (dropped ones removed)."""
    vision = vision or {}
    shots = edl["shots"]
    placed: list[dict] = []
    groups: dict[int, list[dict]] = {}
    for st in sorted(stickers, key=lambda s: s["at"]):
        groups.setdefault(st["beat"], []).append(st)
    for beat, items in groups.items():
        si = next((k for k, sh in enumerate(shots) if sh["start"] <= items[0]["at"] < sh["end"]), None)
        if si is None or shots[si]["type"] in ("cover", "takeaway", "outro") or beat == 0:
            print(f"stickers on beat {beat}: not allowed on this shot -> dropped")
            continue
        shot = shots[si]
        zones = zones_for(shot, edl, vision.get(si))
        group = len(items) > 1
        for st in items:
            st["dur"] = (round(max(1.2, min(4.5, shot["end"] - st["at"] + 0.1)), 3) if group
                         else round(max(0.9, min(1.6, shot["end"] - st["at"] + 0.3)), 3))
        result = None
        for size in (GROUP_SIZES if group else SINGLE_SIZES):
            res, prev, total = [], None, 0.0
            for st in items:
                live = [p["box"] for p in placed + res if p["at"] < st["at"] + st["dur"] and st["at"] < p["at"] + p["dur"]]
                s, cx, cy, box = _place_one(size, zones, st["at"], shot["start"], st.get("placement") == "on", live, prev)
                res.append({**st, "x": cx, "y": cy, "size": size, "box": box, "score": s})
                prev, total = (cx, cy), max(total, s)
            result = res
            if total <= OK:
                break
        for i, r in enumerate(result or []):
            if r["score"] > DROP:
                print(f"sticker '{r.get('query')}' dropped: no free space (score {r['score']:.1f})")
                continue
            r["r"] = ROT[(len(placed) + i) % len(ROT)]
            placed.append(r)
    out = []
    for p in placed:
        p = {k: v for k, v in p.items() if k not in ("box", "score")}
        p["x"], p["y"] = int(p["x"]), int(p["y"])
        out.append(p)
    return sorted(out, key=lambda s: s["at"])
