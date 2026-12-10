"""Shared asset library for every channel's reels: reuse before paying (or searching) again.

Owner, 2026-12-06: "can we share assets where applicable between channels" - quiz: real photos + composed music are
shared by ALL channels; AI pictures are reused only inside the channel (and look) they were made for. Stickers and
cover textures were already shared (library/stickers, library/textures).

Index: data/library.json in the repo (a run commits its new items at the end, like data/covered.json).
Files:  R2 library/shared/<kind>/<id>.<ext> (public at media.reva-works.com).
Every reuse of a photo or AI picture is checked by Claude against the line first (Max subscription, ~4s, no credits).

  python pipeline/shared_library.py find photo almas tower      # what would be reused
  python pipeline/shared_library.py merge                      # fold this run's new items into data/library.json
"""
from __future__ import annotations

import hashlib
import json
import os
import re
import subprocess
import sys
import time
import threading
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))
INDEX = ROOT / "data" / "library.json"
NEW = ROOT / "work" / "library_new.json"  # this run's additions + uses, merged into INDEX by the workflow
MEDIA = os.environ.get("R2_PUBLIC_BASE", "https://media.reva-works.com")
SHARED_KINDS = {"photo", "music", "video"}  # video: people's own clips from the Desk Library (decision 165)  # any channel may reuse these; "image" (AI) stays in its own channel + look

STOP = set("a an the of in on at to for and or with without from by into over under is are was were be this that "
           "it its as your you our their his her them they we photo image picture realistic editorial vertical "
           "cinematic shot close up closeup daytime view style detail".split())


def words(text: str) -> set[str]:
    return {w for w in re.findall(r"[a-z0-9]+", (text or "").lower()) if len(w) > 2 and w not in STOP}


def load() -> list[dict]:
    try:
        items = json.loads(INDEX.read_text()).get("assets", [])
    except (FileNotFoundError, json.JSONDecodeError):
        items = []
    try:  # items added earlier in this same run are usable straight away
        items += json.loads(NEW.read_text()).get("add", [])
    except (FileNotFoundError, json.JSONDecodeError):
        pass
    return items


def channel_look() -> tuple[str, str]:
    from pipeline import profile
    p = profile.load()
    return p["id"], ((p.get("look") or {}).get("theme") or {}).get("mode", "dark")


def find(kind: str, text: str, limit: int = 5, **meta) -> list[dict]:
    """Best matches by shared words (at least half the search words, and 2 - or all if the search is shorter); on a tie
    the most-used first (owner, 9 Dec: suitable photos can and should be used as often as needed - a proven photo is
    no reason to look for another). AI pictures: only this channel's, in its current look. meta: exact matches."""
    q = words(text)
    if not q:
        return []
    ch, look = channel_look()
    hits = []
    for a in load():
        if a.get("kind") != kind:
            continue
        if kind not in SHARED_KINDS and (a.get("channel") != ch or a.get("look") != look):
            continue
        if any(a.get(k) != v for k, v in meta.items()):
            continue
        n = len(q & words(a.get("text", "")))
        if n >= min(2, len(q)) and n / len(q) >= 0.5:
            hits.append((n / len(q), len(a.get("used_in", [])), a))
    hits.sort(key=lambda h: (h[0], h[1]), reverse=True)
    return [a for *_, a in hits[:limit]]


def fetch(asset: dict, out: Path) -> Path | None:
    import requests
    try:
        r = requests.get(f"{MEDIA}/{asset['path']}", timeout=60)
    except requests.RequestException as e:
        print(f"library fetch failed {asset['path']}: {e}")
        return None
    if r.status_code != 200:
        print(f"library fetch {r.status_code}: {asset['path']}")
        return None
    p = out.with_suffix(Path(asset["path"]).suffix)
    p.write_bytes(r.content)
    return p


def _pending() -> dict:
    try:
        return json.loads(NEW.read_text())
    except (FileNotFoundError, json.JSONDecodeError):
        return {"add": [], "used": []}


def _save_pending(d: dict) -> None:
    NEW.parent.mkdir(parents=True, exist_ok=True)
    NEW.write_text(json.dumps(d, indent=2))


def run_id() -> str:
    return os.environ.get("GITHUB_RUN_ID", "local")


_LOCK = threading.Lock()  # carousel slides make several pictures at once (pipeline/post_slides.py)


def mark_used(asset: dict) -> None:
    with _LOCK:
        d = _pending()
        d["used"].append({"id": asset["id"], "run": run_id()})
        _save_pending(d)


def add(kind: str, src: Path, text: str, **meta) -> dict | None:
    """Upload a new asset to R2 and queue its index entry. Never breaks a reel: failures are only printed."""
    if not all(os.environ.get(k) for k in ("R2_ACCOUNT_ID", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY")):
        return None  # no R2 here (local runs, tests): nothing to share
    try:
        data = Path(src).read_bytes()
        aid = hashlib.sha1(data).hexdigest()[:12]
        if any(a.get("id") == aid for a in load()):
            return None
        ch, look = channel_look()
        folder = ROOT / "work" / "library_upload" / kind
        folder.mkdir(parents=True, exist_ok=True)
        f = folder / f"{aid}{Path(src).suffix or '.bin'}"
        f.write_bytes(data)
        up = subprocess.run(["scripts/publish-to-r2.sh", f"library/shared/{kind}", str(f)], cwd=ROOT, check=False,
                            env={**os.environ, "R2_NO_STAMP": "1", "GITHUB_STEP_SUMMARY": "/dev/null"},
                            capture_output=True, text=True)
        if up.returncode != 0 or f"library/shared/{kind}/{f.name}" not in up.stdout:
            print(f"library: upload of {kind} {aid} failed - not indexed")
            return None
        rec = {"id": aid, "kind": kind, "path": f"library/shared/{kind}/{f.name}", "text": text[:900], "channel": ch,
               "look": look, "added": time.strftime("%Y-%m-%d"), "run": run_id(), "used_in": [run_id()], **meta}
        with _LOCK:
            d = _pending()
            d["add"].append(rec)
            _save_pending(d)
        print(f"library: added {kind} {aid} ({text[:60]})")
        return rec
    except Exception as e:  # noqa: BLE001
        print(f"library: could not add {kind}: {str(e)[:160]}")
        return None


def merge() -> int:
    """Fold work/library_new.json into data/library.json (run by the workflow before it commits)."""
    d = _pending()
    if not d["add"] and not d["used"]:
        return 0
    try:
        idx = json.loads(INDEX.read_text())
    except (FileNotFoundError, json.JSONDecodeError):
        idx = {"about": "Shared reel assets - see pipeline/shared_library.py", "assets": []}
    have = {a["id"] for a in idx["assets"]}
    idx["assets"] += [a for a in d["add"] if a["id"] not in have]
    by_id = {a["id"]: a for a in idx["assets"]}
    for u in d["used"]:
        a = by_id.get(u["id"])
        if a is not None and u["run"] not in a.setdefault("used_in", []):
            a["used_in"].append(u["run"])
    INDEX.parent.mkdir(parents=True, exist_ok=True)
    INDEX.write_text(json.dumps(idx, indent=1, ensure_ascii=False) + "\n")
    return len(d["add"]) + len(d["used"])


if __name__ == "__main__":
    if sys.argv[1:2] == ["merge"]:
        print(f"library: {merge()} change(s)")
    elif sys.argv[1:2] == ["find"]:
        for a in find(sys.argv[2], " ".join(sys.argv[3:]), limit=10):
            print(a["id"], a["kind"], a["channel"], a["path"], "-", a["text"][:80])
    else:
        print(__doc__)
