"""Real logos on AI pictures, as an overlay graphic (owner, 2026-12-16, decision 236).

Channels with "logo_overlays": true let the writer put `logo_overlay: "<organisation>"` on an AI-picture beat (`image`,
`ai_video`, `hook`). The image model is never asked to draw a logo: the real file is found by the same logo finder as
logo shots (real_assets.logo) and the renderer lays it on top of the picture as a small card (render: LogoBadge) - a
clear graphic, never painted into the scene. The UAE federal emblem, emirate emblems, royal or ruler marks and
government coats of arms are refused. Each logo found is kept in the shared library (data/library.json kind "logo",
file in R2 library/shared/logo/) and reused by later reels before anything is searched again.
"""
from __future__ import annotations

import re
from pathlib import Path

from pipeline import real_assets as R

EMBLEM = re.compile(r"\b(emblem|coat of arms|crest|seal of|state seal|national seal|royal|ruler|rulers|sheikh|shaikh|"
                    r"crown prince|emir|amir|diwan|court of|presidential|president of|federal government|"
                    r"government of (the )?(uae|united arab emirates|dubai|abu dhabi|sharjah|ajman|ras al khaimah|"
                    r"fujairah|umm al quwain)|uae government|national flag|flag of|"
                    r"ministry\b.*\b(uae|united arab emirates)|(uae|united arab emirates)\b.*\bministry)\b", re.I)  # federal ministry logos carry the state emblem (27 Dec)
AI_BEATS = ("image", "ai_video", "hook")
MOST = 3  # overlay logos per reel: a recurring mark, not wallpaper


def allowed(name: str) -> bool:
    """A company's, free zone's or authority's own logo - never a state or emirate emblem, a ruler's or a royal mark."""
    n = re.sub(r"\s+", " ", str(name or "")).strip()
    return 1 < len(n) <= 80 and not EMBLEM.search(n)


def slug(name: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")[:60] or "logo"


def _from_library(name: str, gen: Path) -> Path | None:
    from pipeline import shared_library as SL
    s = slug(name)
    for a in SL.load():
        if a.get("kind") == "logo" and a.get("name") == s and a.get("path"):
            out = gen / f"logo_{s}{Path(a['path']).suffix}"
            try:
                import requests
                r = requests.get(f"{SL.MEDIA}/{a['path']}", timeout=30)
                if r.status_code == 200 and len(r.content) > 100:
                    out.write_bytes(r.content)
                    return out
            except Exception as e:  # noqa: BLE001 - search again instead
                print(f"logo overlay: library copy of {s} not fetched ({type(e).__name__})")
    return None


def badge_for(name: str, gen: Path, domain: str = "") -> dict | None:
    """{"src": "gen/<file>", "name": <name>} for the overlay, or None (refused or no logo found)."""
    name = re.sub(r"\s+", " ", str(name or "")).strip()
    if not allowed(name):
        print(f"logo overlay: '{name[:60]}' refused (state, emirate or royal emblems are never used)")
        return None
    f = _from_library(name, gen)
    if f is None:
        r = R.logo(name, gen / f"logo_{slug(name)}", domain)
        if not r or not r.get("src"):
            print(f"logo overlay: no logo found for '{name[:60]}'")
            return None
        f = gen / r["src"]
        from pipeline import shared_library as SL
        SL.add("logo", f, name, name=slug(name))
    return {"src": f"gen/{f.name}", "name": name, "symbol": f.suffix.lower() == ".svg"}


def apply(edl: dict, script: dict, gen: Path, most: int = MOST) -> list[str]:
    """Put the overlay on every shot (with its twin cuts) of a beat the writer marked. Returns notes for the log."""
    from pipeline.build_edl import beat_index
    beats, notes, done, found = script.get("beats") or [], [], set(), {}
    for i, sh in enumerate(edl["shots"]):
        n = beat_index(sh)
        b = beats[n] if n is not None and 0 <= n < len(beats) else {}
        name = str(b.get("logo_overlay") or "").strip()
        if not name or b.get("shot") not in AI_BEATS or sh.get("type") not in ("image", "hook", "video") or sh.get("url"):
            continue  # only on the AI picture itself (a beat whose picture became a real photo or page needs none)
        if name not in found:
            if len(done) >= most:
                continue
            found[name] = badge_for(name, gen, b.get("domain", ""))
        badge = found[name]
        if not badge:
            continue
        twin = i > 0 and n in done and edl["shots"][i - 1].get("badge", {}).get("name") == name
        sh["badge"] = {**badge, **({"still": True} if twin else {})}  # a twin cut keeps the card without a second entrance
        if n not in done:
            notes.append(f"shot {i}: real {name} logo as an overlay")
        done.add(n)
    return notes
