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
from urllib.parse import urlparse

import requests

API = "https://api.search.brave.com/res/v1"
NOT_PHOTO = re.compile(r"stock footage|motion graphics?|footage|video|timelapse|time lapse|\b4k\b|illustrations?|illustrator|"
                       r"photoshop|template|vector|3d render|animated|after effects|premiere|mockup", re.I)  # Elements sells more than photos
ITEM = re.compile(r"^/(?:[a-z]{2}(?:-[a-z]{2})?/)?(?:photos/)?[a-z0-9-]+-([A-Z0-9]{6,})/?$")  # item pages end in an ID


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


def find(subject: str, count: int = 20) -> list[dict]:
    """Elements item pages for a subject, newest search first, one entry per item."""
    q = f"{subject} photo site:elements.envato.com"
    seen: dict[str, dict] = {}
    for kind in ("web", "images"):
        for it in _brave(kind, q, count):
            page = it.get("url") or ""
            iid = item_id(page)
            if not iid or iid in seen:
                continue
            thumb = (it.get("thumbnail") or {}).get("src") or (it.get("properties") or {}).get("url") or ""
            title = re.sub(r"\s*[-|]\s*Envato( Elements)?\s*$", "", it.get("title") or "").strip()
            if NOT_PHOTO.search(title) or NOT_PHOTO.search(page):
                continue
            seen[iid] = {"id": iid, "page": page.split("?")[0], "title": title, "thumb": thumb, "via": kind}
    return list(seen.values())


if __name__ == "__main__":
    subjects = sys.argv[1:] or ["DIFC Gate building Dubai", "Dubai skyline", "business meeting office", "Gulf office interior"]
    total = 0
    for s in subjects:
        got = find(s)
        total += len(got)
        print(f"\n=== {s}: {len(got)} Elements items")
        for g in got:
            print(f"- {g['title'][:80]}\n  {g['page']}  ({g['via']}{', thumb' if g['thumb'] else ''})")
    print(f"\nTotal: {total} items for {len(subjects)} subjects")
