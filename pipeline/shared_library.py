"""Shared asset library for every channel's reels: reuse before paying (or searching) again.

Owner, 2026-12-06: "can we share assets where applicable between channels" - quiz: real photos + composed music are
shared by ALL channels; AI pictures are reused only inside the channel (and look) they were made for. Stickers and
cover textures were already shared (library/stickers, library/textures).

Index: data/library.json in the repo (a run commits its new items at the end, like data/covered.json).
Files:  R2 library/shared/<kind>/<id>.<ext> (public at media.reva-works.com).
Every reuse of a photo or AI picture is checked by Claude against the line first (Max subscription, ~4s, no credits).

  python pipeline/shared_library.py find photo almas tower      # what would be reused
  python pipeline/shared_library.py merge                      # fold this run's new items into data/library.json
  python pipeline/shared_library.py ban <id> <why>             # never use this library picture again

Banned pictures (owner, 11 Dec, decision 203): data/library.json "banned" - each entry has the picture's id (sha1 of its
bytes, the same as a library id) and its perceptual fingerprint (dhash), so the picture is never used again, whichever
site, Library upload or resized copy it comes back from. A storyboard "Ban picture" adds one (pipeline/reedit.py).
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
SHARED_KINDS = {"photo", "music", "video", "logo"}  # video: people's own clips from the Desk Library (decision 165)  # any channel may reuse these; "image" (AI) stays in its own channel + look

STOP = set("a an the of in on at to for and or with without from by into over under is are was were be this that "
           "it its as your you our their his her them they we photo image picture realistic editorial vertical "
           "cinematic shot close up closeup daytime view style detail".split())


CITIES = {"karachi", "lahore", "islamabad", "rawalpindi", "peshawar", "quetta", "multan", "faisalabad", "sialkot",
          "gujranwala", "hyderabad", "dubai", "sharjah", "ajman", "fujairah", "riyadh", "jeddah", "doha", "muscat", "london"}
COUNTRIES = {"pakistan", "uae", "emirates", "saudi", "arabia", "qatar", "oman", "india", "abu", "dhabi"}


def words(text: str) -> set[str]:
    return {w for w in re.findall(r"[a-z0-9]+", (text or "").lower()) if len(w) > 2 and w not in STOP}


def load() -> list[dict]:
    """Every asset that may be used: banned pictures are left out (decision 203)."""
    try:
        items = json.loads(INDEX.read_text()).get("assets", [])
    except (FileNotFoundError, json.JSONDecodeError):
        items = []
    try:  # items added earlier in this same run are usable straight away
        items += json.loads(NEW.read_text()).get("add", [])
    except (FileNotFoundError, json.JSONDecodeError):
        pass
    bad = banned()
    ids = {b.get("id") for b in bad}
    return [a for a in items if a.get("id") not in ids and not (a.get("img") and is_banned(img=a["img"], bans=bad))]


def banned() -> list[dict]:
    """The banned pictures: the index's list plus bans made earlier in this run."""
    out = []
    for f, key in ((INDEX, "banned"), (NEW, "ban")):
        try:
            out += json.loads(f.read_text()).get(key, [])
        except (FileNotFoundError, json.JSONDecodeError):
            pass
    return out


def _dhash(data: bytes) -> int | None:
    from pipeline.real_assets import dhash
    return dhash(data)


def is_banned(data: bytes | None = None, img: str = "", bans: list[dict] | None = None) -> dict | None:
    """The ban entry that matches a picture (its bytes, its fingerprint or its source address), else None."""
    bans = banned() if bans is None else bans
    if not bans:
        return None
    aid = hashlib.sha1(data).hexdigest()[:12] if data else ""
    h = _dhash(data) if data else None
    for b in bans:
        if aid and b.get("id") == aid:
            return b
        if img and img in (b.get("img"), b.get("path")) and img:
            return b
        if h is not None and b.get("dhash") is not None and bin(h ^ int(b["dhash"])).count("1") <= 6:
            return b
    return None


def ban(data: bytes, what: str = "", why: str = "", img: str = "") -> dict:
    """Ban one picture from every future reel, carousel and ad (decision 203). Kept in this run's pending file; the
    workflow's merge step writes it into data/library.json."""
    aid = hashlib.sha1(data).hexdigest()[:12]
    rec = {"id": aid, "dhash": _dhash(data), "img": img, "what": what[:120], "why": why[:300],
           "added": time.strftime("%Y-%m-%d"), "run": run_id()}
    with _LOCK:
        d = _pending()
        if not any(b.get("id") == aid for b in d.setdefault("ban", [])):
            d["ban"].append(rec)
            _save_pending(d)
    print(f"library: banned picture {aid} ({what[:60]})")
    return rec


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
    # every proper noun of the search (Karachi, Clifton, Parliament) must be in the asset's words (20 Dec: Mumtaz City
    # promos and Sofia Sapphire price lists - long tag lists - matched "Parliament House Islamabad building" and
    # "Karachi high-rise towers" on generic words, used up the photo checks and pushed real photos out)
    names = {w.lower() for w in re.findall(r"\b[A-Z][A-Za-z0-9-]+", text or "")} - {"the", "and", "new", "old"}
    names = {w for w in names if len(w) > 2 and w not in STOP} & q
    q_cities = names & CITIES
    names -= CITIES | COUNTRIES  # a city must not contradict (below); a country is never required
    ch, look = channel_look()
    hits = []
    for a in load():
        if a.get("kind") != kind:
            continue
        if kind not in SHARED_KINDS and (a.get("channel") != ch or a.get("look") != look):
            continue
        if any(a.get(k) != v for k, v in meta.items()):
            continue
        aw = words(a.get("text", ""))
        if not names <= aw:
            continue
        a_cities = aw & CITIES
        if q_cities and a_cities and not (q_cities & a_cities):
            continue  # a Karachi search never takes an Islamabad photo
        if re.search(r"\b(price list|advert|flyer|poster)\b", a.get("text", ""), re.I) and not names:
            continue  # an advert / price list only when the search names its project, never for a city in general
        n = len(q & aw)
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
        return {"add": [], "used": [], "ban": []}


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
        if any(a.get("id") == aid for a in load()) or is_banned(data, meta.get("img", "")):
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
        if kind == "image":  # decision 245: also on the Desk, Marketing > Library > AI pictures (channels with a Desk)
            from pipeline import generated
            note = generated.file(rec)
            if note != "skipped":
                print(f"desk library: AI picture {aid} {note}")
        return rec
    except Exception as e:  # noqa: BLE001
        print(f"library: could not add {kind}: {str(e)[:160]}")
        return None


def merge() -> int:
    """Fold work/library_new.json into data/library.json (run by the workflow before it commits)."""
    d = _pending()
    d.setdefault("ban", [])
    if not d["add"] and not d["used"] and not d["ban"]:
        return 0
    try:
        idx = json.loads(INDEX.read_text())
    except (FileNotFoundError, json.JSONDecodeError):
        idx = {"about": "Shared reel assets - see pipeline/shared_library.py", "assets": []}
    have = {a["id"] for a in idx["assets"]}
    idx["assets"] += [a for a in d["add"] if a["id"] not in have]
    gone = {b["id"] for b in idx.setdefault("banned", [])}
    idx["banned"] += [b for b in d["ban"] if b["id"] not in gone]
    by_id = {a["id"]: a for a in idx["assets"]}
    for u in d["used"]:
        a = by_id.get(u["id"])
        if a is not None and u["run"] not in a.setdefault("used_in", []):
            a["used_in"].append(u["run"])
    INDEX.parent.mkdir(parents=True, exist_ok=True)
    INDEX.write_text(json.dumps(idx, indent=1, ensure_ascii=False) + "\n")
    return len(d["add"]) + len(d["used"]) + len(d["ban"])


if __name__ == "__main__":
    if sys.argv[1:2] == ["merge"]:
        print(f"library: {merge()} change(s)")
    elif sys.argv[1:2] == ["ban"]:  # ban <library id> <why>: a picture already in the index
        a = next((x for x in json.loads(INDEX.read_text())["assets"] if x["id"] == sys.argv[2]), None)
        if not a:
            sys.exit(f"no library asset {sys.argv[2]}")
        import requests
        data = requests.get(f"{MEDIA}/{a['path']}", timeout=60).content
        rec = {"id": a["id"], "dhash": _dhash(data), "img": a.get("img", ""), "path": a["path"], "what": a.get("text", "")[:120],
               "why": " ".join(sys.argv[3:])[:300], "added": time.strftime("%Y-%m-%d"), "run": "by hand"}
        idx = json.loads(INDEX.read_text())
        idx.setdefault("banned", []).append(rec)
        INDEX.write_text(json.dumps(idx, indent=1, ensure_ascii=False) + "\n")
        print(f"banned {a['id']}")
    elif sys.argv[1:2] == ["find"]:
        for a in find(sys.argv[2], " ".join(sys.argv[3:]), limit=10):
            print(a["id"], a["kind"], a["channel"], a["path"], "-", a["text"][:80])
    else:
        print(__doc__)
