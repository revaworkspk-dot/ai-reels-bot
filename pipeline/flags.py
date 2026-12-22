"""National flags as an overlay (owner, 2026-12-22, decision 281: "be liberal in using flags once or twice, for example the
video's first image could have UAE and Pakistan both flags, but the rule needs to be thought through").

When: a line names one or two COUNTRIES as the subject - two countries linked (moving from Pakistan to the UAE, a treaty,
flights, money sent home), or a country's own rule or number. The opening picture of a video about two countries carries
both. Reels: at most 2 beats. Long videos: at most 4 shots plus the thumbnail.
Never: next to war, conflict, protest, sanctions, crime, religion or criticism of a government or ruler; for a city or an
emirate (no emirate flags, no emblems - decision 236); on a website capture, map, chart, card, cover or end slate; drawn by
the image model (AI pictures never contain flags - the real file is laid on top).
How (UAE Federal Law on the flag, Pakistan flag rules): only the official files in render/public/flags (Wikimedia Commons,
public domain, checked by eye) - the whole flag in its true colours and proportions, never cropped, stretched, waved, cut out
or recoloured, nothing written on it, two flags the same height side by side in the order the line names them.
"""
from __future__ import annotations

import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CODES = sorted(p.stem for p in (ROOT / "render/public/flags").glob("*.svg"))
NAMES = {"ae": "UAE", "au": "Australia", "bd": "Bangladesh", "bh": "Bahrain", "ca": "Canada", "cn": "China", "de": "Germany",
         "eg": "Egypt", "gb": "United Kingdom", "in": "India", "kw": "Kuwait", "my": "Malaysia", "om": "Oman", "pk": "Pakistan",
         "qa": "Qatar", "sa": "Saudi Arabia", "sg": "Singapore", "tr": "Turkey", "us": "United States"}
REEL_MOST, LONG_MOST = 2, 4
REEL_TYPES = ("image", "hook", "video", "cutout", "photo", "collage")   # never on a page capture, map, chart, cover or end slate
LONG_TYPES = ("photo", "video", "map")
SENSITIVE = re.compile(r"\b(war|wars|conflict|attack|army|military|missile|strike|terror\w*|protest\w*|riot\w*|sanction\w*|"
                       r"crime|criminal|arrest\w*|jail|prison|fraud|scam|corrupt\w*|religio\w*|islam\w*|hindu\w*|church|mosque|"
                       r"masjid|mandir|blasphem\w*|regime|dictator\w*|coup|ruler|royal|sheikh|king|emir|election\w*|"
                       r"jang|fauj|hamla|ehtejaj|giraftar|dhoka)\b", re.I)


def clean(codes) -> list[str]:
    """Valid, unique, at most two codes, in the given order."""
    out = []
    for c in codes or []:
        c = str(c).strip().lower()
        if c in CODES and c not in out:
            out.append(c)
    return out[:2]


def fits(line: str) -> bool:
    """A flag never sits next to war, crime, protest, religion or politics."""
    return not SENSITIVE.search(line or "")


def apply(edl: dict, script: dict, most: int = REEL_MOST) -> list[str]:
    """Reels: put a beat's `flags` on its first eligible shot (and on a twin cut of it, without a second entrance)."""
    from pipeline.build_edl import beat_index
    beats, notes, used = script.get("beats") or [], [], []
    for i, sh in enumerate(edl["shots"]):
        n = beat_index(sh)
        if n is None or not 0 <= n < len(beats):
            continue
        b = beats[n]
        codes = clean(b.get("flags"))
        if not codes or sh.get("type") not in REEL_TYPES or (sh.get("type") == "video" and sh.get("url")):
            continue
        if not fits(b.get("text") or b.get("line") or ""):
            notes.append(f"shot {i}: flags left out (the line touches a sensitive subject)")
            continue
        if n in used:
            if edl["shots"][i - 1].get("flags") and beat_index(edl["shots"][i - 1]) == n:
                sh["flags"] = {"codes": codes, "still": True}
            continue
        if len(used) >= most:
            continue
        sh["flags"] = {"codes": codes}
        used.append(n)
        notes.append(f"shot {i}: flags {' + '.join(NAMES.get(c, c) for c in codes)}")
    return notes


def long_shots(shots: list[dict], most: int = LONG_MOST) -> list[str]:
    """Long videos: keep `flags` on at most `most` photo/video/map shots, never on a sensitive line; strip the rest."""
    notes, n = [], 0
    for s in shots:
        if "flags" not in s:
            continue
        codes = clean(s.pop("flags"))
        if not codes or s.get("type") not in LONG_TYPES or not fits(s.get("line", "")) or n >= most:
            continue
        s["flags"], n = codes, n + 1
        notes.append(f"{s['start']:.0f}s: flags {' + '.join(NAMES.get(c, c) for c in codes)}")
    return notes
