"""Photo library sync (decision 138, docs/channels/library-plan.md): the Desk's Marketing > Library, made usable by the reels
and the static ads.

  python pipeline/library_sync.py          # one round: every photo the Desk has waiting (workflow library-sync.yml)
  python pipeline/library_sync.py apply    # fold this round's changes into data/library.json (the workflow commits it)

For each waiting photo: download it (the Desk's own copy through /hooks/library, or the link), let Claude name and tag it
(Max subscription, no credits), count recognisable faces (YuNet), and send that to the Desk, which answers whether the
light rights rule lets the photo into ads and reels. Usable photos go to R2 library/shared/photo/lib-<id>.jpg (a cut-out
lib-<id>-cut.png when asked, checked by Claude: the subject alone, whole, clean edges) and into data/library.json as kind "photo", where the reels find them by their words
(shared_library.find) and ads/ad_make.py finds them too. A photo that is removed or no longer usable leaves the index
and R2. "Source unknown" photos never leave the Desk. Calls to the Desk carry GitHub's signed identity token, like
pipeline/desk.py. Run logs are public: only ids and short states are printed, never photo links of private uploads.
"""
from __future__ import annotations

import io
import json
import os
import subprocess
import sys
import time
from pathlib import Path
from urllib.parse import urlparse

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

HOOK = os.environ.get("DESK_LIBRARY_URL", "https://desk.shortlist.ae/hooks/library")
MEDIA = os.environ.get("R2_PUBLIC_BASE", "https://media.reva-works.com")
INDEX = ROOT / "data" / "library.json"
CHANGES = Path(os.environ.get("LIB_CHANGES") or ROOT / "work" / "library_desk.json")
WORK = ROOT / "work" / "library_sync"
PREFIX = "library/shared/photo"
UA = {"User-Agent": "ai-reels-bot/0.2 (https://github.com/revaworkspk-dot/ai-reels-bot; photo library) python-requests"}
MAX_SIDE = 3000

TAG_SCHEMA = {
    "type": "object",
    "properties": {
        "title": {"type": "string", "description": "a short plain title, max 8 words, naming the place or thing if it is recognisable"},
        "tags": {"type": "array", "items": {"type": "string"}, "maxItems": 15,
                 "description": "search words a video editor would type: place, landmark, city, country, objects, setting, time of day"},
        "about": {"type": "string", "description": "one sentence: what is visible, including any readable name"},
        "people": {"type": "integer", "description": "how many people are recognisable (face clearly visible at a size someone could identify them)"},
        "logo": {"type": "boolean", "description": "true if a company's, authority's or government's logo or emblem is the main subject"},
    },
    "required": ["title", "tags", "about", "people", "logo"],
}


# ---------------------------------------------------------------- talking to the Desk
_token: dict = {}


def _oidc() -> str:
    import requests
    aud = urlparse(HOOK).hostname or ""
    if _token.get(aud) and _token["at"] > time.time() - 240:
        return _token[aud]
    url, tok = os.environ.get("ACTIONS_ID_TOKEN_REQUEST_URL"), os.environ.get("ACTIONS_ID_TOKEN_REQUEST_TOKEN")
    if not url or not tok:
        raise RuntimeError("no identity token (the workflow needs permissions: id-token: write)")
    r = requests.get(url, params={"audience": aud}, headers={"Authorization": f"Bearer {tok}"}, timeout=20)
    r.raise_for_status()
    _token.update({aud: r.json()["value"], "at": time.time()})
    return _token[aud]


def desk(op: str, **body):
    """POST /hooks/library. JSON answers come back as dicts, a file as bytes."""
    import requests
    r = requests.post(HOOK, json={"op": op, **body}, headers={"Authorization": f"Bearer {_oidc()}"}, timeout=120)
    if r.status_code != 200:
        raise RuntimeError(f"the Desk answered {r.status_code} to {op}")
    if (r.headers.get("content-type") or "").startswith("application/json"):
        return r.json()
    return r.content


# ---------------------------------------------------------------- the photo
def to_jpeg(data: bytes) -> tuple[bytes, int, int]:
    """A clean RGB JPEG, longest side at most MAX_SIDE (EXIF turned upright, metadata - GPS included - dropped)."""
    from PIL import Image, ImageOps
    im = ImageOps.exif_transpose(Image.open(io.BytesIO(data)))
    im = im.convert("RGB")
    if max(im.size) > MAX_SIDE:
        k = MAX_SIDE / max(im.size)
        im = im.resize((round(im.width * k), round(im.height * k)), Image.LANCZOS)
    buf = io.BytesIO()
    im.save(buf, "JPEG", quality=90, optimize=True)
    return buf.getvalue(), im.width, im.height


def faces(path: Path) -> int:
    """Faces big enough to recognise someone (at least 3% of the photo's width, and 40 pixels)."""
    try:
        from PIL import Image
        from pipeline.ad_layouts import detect_faces
        im = Image.open(path)
        return sum(1 for _, _, w, _ in detect_faces(im) if w / 1.6 >= max(40, im.width * 0.03))
    except Exception as e:  # noqa: BLE001
        print(f"  face count unavailable ({type(e).__name__})")
        return 0


def look(path: Path, p: dict) -> dict:
    """Claude's title, tags, description, people and logo. Never invents a place: words the person gave are hints only."""
    from pipeline.claude_cli import run_agent
    from pipeline.vision import SYSTEM
    hint = ", ".join(x for x in [p.get("title") or "", " ".join(p.get("tags") or []), p.get("notes") or ""] if x)
    task = (f"Image file: {path.resolve()}\n\nThis photo goes into a photo library that short videos and ads search by words. "
            + (f"The person who added it said: \"{hint[:300]}\". Use it only where the photo agrees. " if hint else "")
            + "Name what is visible. Name a landmark, building or city only if it is clearly recognisable or readable. "
            "Tags: 6-15 lowercase search words. Count people only if their face is clearly visible and recognisable.")
    out = run_agent("checker", task, TAG_SCHEMA, tools="Read", timeout=240, system=SYSTEM, add_dirs=(str(path.parent),), max_turns=4)
    return {"title": str(out.get("title", ""))[:160], "tags": [str(t)[:40] for t in out.get("tags", [])][:15],
            "about": str(out.get("about", ""))[:400], "people": int(out.get("people") or 0), "logo": bool(out.get("logo"))}


def credit_line(p: dict) -> str:
    """What a caption says under the photo (reels put it in the caption, ads in small print)."""
    if p["rights"] == "own":
        return ""
    who, lic = (p.get("credit") or "").strip(), (p.get("licence") or "").strip()
    return " · ".join(x for x in [f"Photo: {who}" if who else "", lic if p["rights"] == "free" else ""] if x)


def entry(p: dict, cut: str | None) -> dict:
    words = " ".join(p.get("tags") or [])
    return {"id": f"lib-{p['id']}", "kind": "photo", "path": f"{PREFIX}/lib-{p['id']}.jpg",
            "text": " | ".join(x for x in [p.get("title") or "", words, p.get("about") or ""] if x)[:300],
            "channel": "desk", "look": "any", "added": time.strftime("%Y-%m-%d"), "run": os.environ.get("GITHUB_RUN_ID", "local"),
            "used_in": [], "source": credit_line(p), "rights": p["rights"], "licence": p.get("licence") or "",
            "page": p.get("page_url") or "", "desk_id": p["id"], "entity": p.get("entity") or "",
            "ads_ok": bool(p.get("ads_ok")),  # a logo as the main subject: reels and posts yes, ads only once confirmed
            **({"cut": cut} if cut else {})}


def cut_ok(cut: Path, subject: str) -> tuple[bool, str]:
    try:
        from pipeline import vision
        return vision.check_cutout(cut, subject)
    except Exception as e:  # noqa: BLE001 - no checker: the pixel test already passed
        return True, f"AI check unavailable ({type(e).__name__})"


# ---------------------------------------------------------------- R2
def _r2() -> bool:
    return all(os.environ.get(k) for k in ("R2_ACCOUNT_ID", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY"))


def r2_put(f: Path) -> str | None:
    if not _r2():
        return None
    up = subprocess.run(["scripts/publish-to-r2.sh", PREFIX, str(f)], cwd=ROOT, check=False, capture_output=True, text=True,
                        env={**os.environ, "R2_NO_STAMP": "1", "GITHUB_STEP_SUMMARY": "/dev/null"})
    url = f"{MEDIA}/{PREFIX}/{f.name}"
    return url if up.returncode == 0 and url in up.stdout else None


def r2_rm(names: list[str]) -> None:
    if not _r2():
        return
    env = {**os.environ, "AWS_ACCESS_KEY_ID": os.environ["R2_ACCESS_KEY_ID"], "AWS_SECRET_ACCESS_KEY": os.environ["R2_SECRET_ACCESS_KEY"],
           "AWS_DEFAULT_REGION": "auto", "AWS_REQUEST_CHECKSUM_CALCULATION": "when_required"}
    for n in names:
        subprocess.run(["aws", "s3", "rm", f"s3://{os.environ.get('R2_BUCKET', 'ai-reels-media')}/{PREFIX}/{n}", "--only-show-errors",
                        "--endpoint-url", f"https://{os.environ['R2_ACCOUNT_ID']}.r2.cloudflarestorage.com"], env=env, check=False)


# ---------------------------------------------------------------- one photo
def fetch(p: dict) -> bytes:
    if p.get("has_file"):
        data = desk("file", id=p["id"])
        if isinstance(data, dict):
            raise RuntimeError(data.get("error") or "the Desk sent no file")
        return data
    import requests
    url = p.get("file_url") or ""
    if not url.startswith("https://"):
        raise RuntimeError("no https link")
    r = requests.get(url, headers=UA, timeout=60)
    if r.status_code != 200:
        raise RuntimeError(f"the link answered {r.status_code}")
    if len(r.content) > 30_000_000:
        raise RuntimeError("the photo is larger than 30 MB")
    if not (r.headers.get("content-type") or "").lower().startswith("image/"):
        raise RuntimeError("That link opens a web page, not a photo. Download the photo and upload it, or copy the address of the image itself.")
    return r.content


def handle(p: dict, changes: dict) -> dict:
    """Returns the 'done' report for the Desk."""
    pid, name = p["id"], f"lib-{p['id']}"
    report = {"media_url": p.get("media_url"), "cut_url": p.get("cut_url"), "in_library": False}
    if p.get("removed"):
        changes["drop"].append(name)
        r2_rm([f"{name}.jpg", f"{name}-cut.png"])
        return {**report, "media_url": None, "cut_url": None}
    usable = bool(p.get("usable"))
    need = not p.get("tagged") or (usable and (not p.get("media_url") or (p.get("cutout") and not p.get("cut_url"))))
    path = None
    if need:
        try:
            jpg, w, h = to_jpeg(fetch(p))
        except OSError as e:  # PIL: not a picture it can open (a web page, a damaged or unusual file)
            if "identify" in str(e) or "truncated" in str(e):
                raise RuntimeError("The bot could not open this as a photo. Upload the photo file itself (JPG, PNG or WebP), or copy the address of the image, not of its page.") from None
            raise
        WORK.mkdir(parents=True, exist_ok=True)
        path = WORK / f"{name}.jpg"
        path.write_bytes(jpg)
        if not p.get("tagged"):
            try:
                seen = look(path, p)
            except Exception as e:  # noqa: BLE001 - no Claude: still count faces, the Desk keeps the photo waiting for a person
                print(f"  photo {pid}: AI look unavailable ({type(e).__name__})")
                seen = {"title": "", "tags": [], "about": "", "people": 0, "logo": False}
            seen["people"] = max(seen["people"], faces(path))
            ans = desk("tagged", id=pid, width=w, height=h, **seen)
            usable, p = bool(ans.get("usable")), {**p, **(ans.get("photo") or {})}
            print(f"  photo {pid}: tagged, {seen['people']} person(s), logo {seen['logo']}, usable {usable}")
    if not usable:  # out of ads and reels (and never on the public bucket)
        if p.get("in_library") or p.get("media_url"):
            changes["drop"].append(name)
            r2_rm([f"{name}.jpg", f"{name}-cut.png"])
        return {**report, "media_url": None, "cut_url": None}
    if path is not None and not p.get("media_url"):
        report["media_url"] = r2_put(path)
        if not report["media_url"]:
            raise RuntimeError("upload to the media store failed")
    note = None
    if not p.get("cutout") and p.get("cut_try_url"):  # "use the whole photo": the tried cut-out goes
        r2_rm([f"{name}-cut-try.png"])
        report["cut_try_url"] = None
    if p.get("cutout") and not p.get("cut_url") and path is not None:
        from pipeline.real_assets import cutout
        cut, clean = cutout(path.read_bytes(), WORK / f"{name}-cut")
        tried = cut if clean else WORK / f"{name}-cut_try.png"
        anyway = bool(p.get("cut_anyway")) and tried.exists()  # a person looked at the tried cut-out and chose it (decision 141)
        if clean and not anyway:  # Claude looks at the finished cut-out: the subject alone, whole, clean edges
            clean, what = cut_ok(cut, p.get("title") or p.get("about") or "the main subject")
            print(f"  photo {pid}: cut-out {'passed' if clean else 'rejected'} by the AI check")
            if not clean:
                note = f"The cut-out did not pass the AI check ({what}). Use it anyway, use the whole photo, or try a photo where the subject stands clear."
        if anyway:
            print(f"  photo {pid}: cut-out used as it is (a person chose it)")
            report["cut_url"] = r2_put(tried.rename(WORK / f"{name}-cut.png"))
            report["cut_try_url"] = None
            r2_rm([f"{name}-cut-try.png"])
        elif clean:
            report["cut_url"] = r2_put(cut.rename(WORK / f"{name}-cut.png"))
            if p.get("cut_try_url"):
                r2_rm([f"{name}-cut-try.png"])
                report["cut_try_url"] = None
        else:
            note = note or "The cut-out was not clean (the subject does not stand out from its background). Use it anyway, use the whole photo, or try a photo with a plainer background."
            if tried.exists():  # kept for a person to look at; never in data/library.json
                report["cut_try_url"] = r2_put(tried.rename(WORK / f"{name}-cut-try.png"))
    changes["put"].append(entry(p, f"{PREFIX}/{name}-cut.png" if report["cut_url"] else None))
    return {**report, "in_library": True, **({"error": note} if note else {})}


def wants(items: list[dict]) -> None:
    """Photos to download (decision 142): Envato Elements photos for each request, picked by Claude, back to the Desk."""
    from pipeline import envato_find
    for w in items:
        try:
            picks = envato_find.pick(w["subject"], w.get("purpose") or "", WORK / "envato" / str(w["id"]))
            print(f"  request {w['id']}: {len(picks)} Envato pick(s)")
            desk("picks", id=w["id"], picks=[{k: x.get(k) for k in ("id", "page", "title", "thumb", "why")} for x in picks])
        except Exception as e:  # noqa: BLE001
            print(f"  request {w['id']}: failed ({str(e)[:120]})")
            try:
                desk("picks", id=w["id"], picks=[], error="The search did not work this time. Press Search again.")
            except Exception:  # noqa: BLE001
                pass


def main() -> int:
    got = desk("pending")
    if got.get("wants"):
        wants(got["wants"])
    pending = got.get("photos", [])
    print(f"library: {len(pending)} photo(s) waiting")
    changes = {"put": [], "drop": []}
    failed = 0
    for p in pending:
        try:
            rep = handle(p, changes)
            desk("done", id=p["id"], rev=p["rev"], ok=True, **rep)
        except Exception as e:  # noqa: BLE001
            failed += 1
            print(f"  photo {p['id']}: failed ({str(e)[:120]})")
            try:
                desk("done", id=p["id"], rev=p["rev"], ok=False, error=str(e)[:200])
            except Exception as e2:  # noqa: BLE001
                print(f"  photo {p['id']}: the Desk did not take the report ({str(e2)[:80]})")
    CHANGES.parent.mkdir(parents=True, exist_ok=True)
    CHANGES.write_text(json.dumps(changes, indent=1))
    print(f"library: {len(changes['put'])} in the shared library, {len(changes['drop'])} taken out, {failed} failed")
    return 0


def apply() -> int:
    """data/library.json: replace or drop this round's lib-<id> entries; reels' use counts stay."""
    try:
        ch = json.loads(CHANGES.read_text())
    except (FileNotFoundError, json.JSONDecodeError):
        return 0
    try:
        idx = json.loads(INDEX.read_text())
    except (FileNotFoundError, json.JSONDecodeError):
        idx = {"about": "Shared reel assets - see pipeline/shared_library.py", "assets": []}
    gone = set(ch.get("drop", [])) | {e["id"] for e in ch.get("put", [])}
    old = {a["id"]: a for a in idx["assets"] if a.get("id") in gone}
    idx["assets"] = [a for a in idx["assets"] if a.get("id") not in gone]
    for e in ch.get("put", []):
        prev = old.get(e["id"]) or {}
        idx["assets"].append({**e, "added": prev.get("added", e["added"]), "used_in": prev.get("used_in", [])})
    INDEX.write_text(json.dumps(idx, indent=1, ensure_ascii=False) + "\n")
    return len(ch.get("put", [])) + len(ch.get("drop", []))


if __name__ == "__main__":
    if sys.argv[1:2] == ["apply"]:
        print(f"library index: {apply()} change(s)")
        sys.exit(0)
    sys.exit(main())
