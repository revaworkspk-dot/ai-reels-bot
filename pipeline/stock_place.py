"""Real-place footage from Pixabay for reels - ONLY on channels whose profile has "stock_video": "pixabay"
(Brick & Mortar Global, owner 20 Dec 2026, decision 255). Decision 178 (no stock in reels) stays for every other
channel; tests/test_photo_check.py checks that this module refuses without the profile flag."""
from __future__ import annotations

import os
import re
from pathlib import Path

import requests

from pipeline import profile
from pipeline import real_assets as R

PLACE_STOP = {"aerial", "view", "city", "skyline", "street", "traffic", "night", "day", "drone", "footage", "video", "road",
              "the", "of", "and", "in", "at", "with", "over", "people", "market", "beach", "port", "sea", "time", "lapse", "timelapse"}


_PIXABAY_USED: set[str] = set()  # clips already in this reel (one reel per run)


def place_video(query: str, out: Path, line: str = "", long_form: bool = False, allow: bool = False) -> dict | None:
    """Real-place footage from Pixabay, for channels with profile "stock_video": "pixabay" only (Brick & Mortar Global,
    owner 20 Dec, decision 255 - decision 178 stays for every other channel). A clip is used only when its Pixabay tags
    name the place the query names (Karachi footage must be tagged Karachi) and Claude's photo check passes its preview;
    never the same clip twice in a reel. Pixabay Content License; credited in the caption sources."""
    key = os.environ.get("PIXABAY_API_KEY", "").strip()
    # long_form=True: long-form videos only (owner, 22 Dec, decision 270: "use pixa for long form only"); reels unchanged
    # allow=True: the skyline behind an interview reel (owner, 23 Dec 2026: stock for that format only)
    if not key or (profile.load().get("stock_video") != "pixabay" and not long_form and not allow):
        return None
    words = [w for w in re.findall(r"[a-z]+", query.lower()) if len(w) > 2 and w not in PLACE_STOP]
    place = words[:1]  # the query starts with the place ("Karachi skyline at night")
    if not place:
        return None
    for q in (query, " ".join(words[:2]), place[0]):
        try:
            r = requests.get("https://pixabay.com/api/videos/", timeout=30, params={
                "key": key, "q": q[:100], "per_page": 20, "safesearch": "true", "order": "popular"})
            hits = r.json().get("hits", []) if r.ok else []
            if not r.ok:
                print(f"  pixabay '{q}': search answered {r.status_code}")
        except Exception as e:  # noqa: BLE001
            print(f"  pixabay '{q}': failed ({type(e).__name__})")
            return None
        for h in hits:
            vid = f"pixabay-{h.get('id')}"
            tags = str(h.get("tags", "")).lower()
            if vid in _PIXABAY_USED or place[0] not in tags or float(h.get("duration") or 0) < 4:
                continue
            files = h.get("videos") or {}
            if long_form:  # 16:9 full frame: a landscape file at least 1920 px wide, never an upright clip blown up
                v = next((files[k] for k in ("large", "medium") if (files.get(k) or {}).get("url")
                          and int(files[k].get("width") or 0) >= 1920 and int(files[k].get("width") or 0) > int(files[k].get("height") or 0)
                          and (files[k].get("size") or 0) < 120_000_000), None)
            else:
                v = next((files[k] for k in ("large", "medium") if (files.get(k) or {}).get("url")
                          and (files[k].get("size") or 0) < 60_000_000), None)
            if not v:
                continue
            thumb = R._get(v.get("thumbnail") or "", headers=R.UA, timeout=30)
            if thumb and thumb.content and not R._photo_ok(thumb.content, out, query, line):
                continue
            raw = R._get(v["url"], headers=R.UA, timeout=120)
            if not raw or len(raw.content) < 100_000:
                print(f"  pixabay {h.get('id')}: download failed ({'no answer' if not raw else len(raw.content)})")
                continue
            p = out.with_suffix(".mp4")
            p.write_bytes(raw.content)
            _PIXABAY_USED.add(vid)
            print(f"  video '{query[:60]}': Pixabay {h.get('id')} ({tags[:60]})")
            return {"src": p.name, "landscape": int(v.get("width") or 16) > int(v.get("height") or 9),
                    "source": f"Pixabay · {h.get('user', '')} · {h.get('pageURL', '')}"}
    print(f"  pixabay '{query}': no clip tagged '{place[0]}' passed the check ({len(hits)} found for the last search)")
    return None
