"""Find Envato Elements photos worth downloading (owner, 10 Dec 2026).

Asks Brave Search (never Envato itself: no scraping, no downloading) for Elements item pages and returns their
links, titles and preview thumbnails. A person opens the link, downloads it with the company's Elements plan and
adds it to the Desk Library with the licence code (the "Desk Library" Chrome extension makes that one step).
Usage: python pipeline/envato_find.py "DIFC Gate building" "Dubai skyline" ...
"""
from __future__ import annotations

import os
import re
import sys
from pathlib import Path
from urllib.parse import urlparse

import requests

API = "https://api.search.brave.com/res/v1"
NOT_PHOTO = re.compile(r"stock footage|motion graphics?|footage|video|timelapse|time lapse|\b4k\b|illustrations?|illustrator|"
                       r"photoshop|template|vector|3d render|animated|after effects|premiere|mockup", re.I)  # Elements sells more than photos
NOT_CLIP = re.compile(r"template|after effects|premiere|motion graphics?|mockup|vector|illustrations?|photoshop|logo reveal|"
                      r"slideshow|lower thirds?|titles? pack|transitions? pack|\bluts?\b|presets?|music|sound effects?|3d render", re.I)  # stock video only
ITEM = re.compile(r"^/(?:[a-z]{2}(?:-[a-z]{2})?/)?(?:photos/|stock-video/)?[a-z0-9-]+-([A-Z0-9]{6,})/?$")  # item pages end in an ID
SHAPE = {"vertical": "vertical (portrait, taller than wide, for 9:16 reels)", "landscape": "landscape (wider than tall)"}


def item_id(url: str) -> str | None:
    u = urlparse(url)
    if u.netloc.lower() not in ("elements.envato.com", "www.elements.envato.com"):
        return None
    m = ITEM.match(u.path)
    return m.group(1) if m else None


def _brave(kind: str, q: str, count: int) -> list[dict]:
    key = os.environ.get("BRAVE_API_KEY")
    if not key:
        raise SystemExit("BRAVE_API_KEY is not set")
    r = requests.get(f"{API}/{kind}/search", params={"q": q, "count": count, "safesearch": "strict"},
                     headers={"X-Subscription-Token": key, "Accept": "application/json"}, timeout=25)
    if r.status_code != 200:
        print(f"  brave {kind} answered {r.status_code}")
        return []
    data = r.json()
    return (data.get("web") or {}).get("results", []) if kind == "web" else data.get("results", [])


def find(subject: str, count: int = 20, kind: str = "photo", shape: str = "") -> list[dict]:
    """Elements item pages for a subject, one entry per item. kind: photo, video or both (owner, 11 Dec: Envato videos
    too, vertical or landscape); each result says its kind."""
    if kind == "both":
        a, b = find(subject, count, "photo", shape), find(subject, count, "video", shape)
        mixed = [x for pair in zip(a, b) for x in pair] + a[len(b):] + b[len(a):]
        return list({x["id"]: x for x in mixed}.values())
    words = {"vertical": " vertical", "landscape": ""}.get(shape, "")
    q = f"{subject}{words} {'stock video' if kind == 'video' else 'photo'} site:elements.envato.com"
    seen: dict[str, dict] = {}
    for via in ("web", "images"):
        for it in _brave(via, q, count):
            page = it.get("url") or ""
            iid = item_id(page)
            if not iid or iid in seen:
                continue
            thumb = (it.get("thumbnail") or {}).get("src") or (it.get("properties") or {}).get("url") or ""
            title = re.sub(r"\s*[-|]\s*Envato( Elements)?\s*$", "", it.get("title") or "").strip()
            if kind == "video":
                if NOT_CLIP.search(title) or NOT_CLIP.search(page) or not re.search(r"video|footage|clip|4k|hd|timelapse|aerial|drone|/stock-video/", f"{title} {page}", re.I):
                    continue
            elif NOT_PHOTO.search(title) or NOT_PHOTO.search(page):
                continue
            seen[iid] = {"id": iid, "page": page.split("?")[0], "title": title, "thumb": thumb, "via": via, "kind": kind}
    return list(seen.values())


PICK_SCHEMA = {
    "type": "object",
    "properties": {"picks": {"type": "array", "maxItems": 5, "items": {"type": "object", "properties": {
        "n": {"type": "integer", "description": "the number of the image file"},
        "why": {"type": "string", "description": "why it fits, max 14 words, plain (e.g. 'Gate front in daylight, clear sky on top for a headline')"}},
        "required": ["n", "why"]}}},
    "required": ["picks"],
}


def pick(subject: str, purpose: str = "", work: Path | None = None, keep: int = 5, kind: str = "photo", shape: str = "") -> list[dict]:
    """Search, then Claude looks at the preview thumbnails and keeps the ones that really fit (best first).
    No Claude (or no thumbnails): the first `keep` results, without a reason."""
    from pipeline.real_assets import UA
    found = find(subject, kind=kind if kind in ("photo", "video", "both") else "photo", shape=shape)
    if not found:
        return []
    work = Path(work or Path("work") / "envato")
    work.mkdir(parents=True, exist_ok=True)
    files = []
    for i, f in enumerate(found[:14], 1):
        try:
            r = requests.get(f["thumb"], headers=UA, timeout=20) if f["thumb"] else None
        except requests.RequestException:
            r = None
        if r is not None and r.status_code == 200 and (r.headers.get("content-type") or "").startswith("image/"):
            path = work / f"{i}.jpg"
            path.write_bytes(r.content)
            files.append((i, path))
    if not files:
        return found[:keep]
    try:
        from pipeline.claude_cli import run_agent
        from pipeline.vision import SYSTEM
        listing = "\n".join(f"{i}. {p.resolve()}  - {found[i - 1].get('kind', 'photo')}, title: {found[i - 1]['title'][:100]}" for i, p in files)
        what = {"video": "stock video clips (each thumbnail is a still from the clip)", "both": "stock photos and video clips (a clip's thumbnail is a still from it)"}.get(kind, "stock photos")
        task = (f"These are preview thumbnails of {what} on Envato Elements, found by searching '{subject}'."
                + (f" It is for: {purpose[:300]}." if purpose else "")
                + (f" It must be {SHAPE[shape]}: judge by the thumbnail's own shape and leave out every other shape." if shape in SHAPE else "")
                + f"\n\nImage files:\n{listing}\n\nOpen each file with the Read tool. Pick at most {keep} that really show "
                "what was asked, best first. Leave out: " + ("" if kind in ("video", "both") else "videos or ") + "illustrations, templates, a different place, building or landmark than "
                "named (titles can be wrong - trust what you see), collages, heavy text, tiny or blurry subjects. A specific "
                "building must be the clear main subject. Prefer photos with room for text when the purpose is an ad. "
                "No pick is better than a wrong pick.")
        out = run_agent("checker", task, PICK_SCHEMA, tools="Read", timeout=420, system=SYSTEM, add_dirs=(str(work.resolve()),), max_turns=24)
        got = []
        for x in out.get("picks", []):
            n = int(x.get("n") or 0)
            if 1 <= n <= len(found) and all(g["id"] != found[n - 1]["id"] for g in got):
                got.append({**found[n - 1], "why": str(x.get("why", ""))[:200]})
        return got[:keep]
    except Exception as e:  # noqa: BLE001 - no Claude: show the search results unranked
        print(f"  envato pick: AI unavailable ({type(e).__name__}), showing the first results")
        return found[:keep]


if __name__ == "__main__":
    if sys.argv[1:2] == ["--pick"]:  # what the Desk would show: Claude's picks with reasons
        for s in sys.argv[2:]:
            got = pick(s, "a Shortlist static ad, room for a headline", Path("work/envato") / re.sub(r"\W+", "-", s))
            print(f"\n=== {s}: {len(got)} pick(s)")
            for g in got:
                print(f"- {g['title'][:80]}\n  {g['page']}\n  why: {g.get('why', '')}")
        sys.exit(0)
    subjects = sys.argv[1:] or ["DIFC Gate building Dubai", "Dubai skyline", "business meeting office", "Gulf office interior"]
    total = 0
    for s in subjects:
        got = find(s)
        total += len(got)
        print(f"\n=== {s}: {len(got)} Elements items")
        for g in got:
            print(f"- {g['title'][:80]}\n  {g['page']}  ({g['via']}{', thumb' if g['thumb'] else ''})")
    print(f"\nTotal: {total} items for {len(subjects)} subjects")
