"""Make one static ad from a spec in channels/<id>/ads/<ad>.json, in the channel's chosen layout (decision 136: print).

  python pipeline/ad_make.py <ad id>          # real photos: licensed Wikimedia Commons files (free, no credits)
  PHOTO_URL=https://... python pipeline/ad_make.py <ad id>   # cut-out ads: the owner's own photo of the building first
Photos in the Desk's Marketing > Library (decision 138) are tried before any search; spec.photos.library = Library only.
Whole photos are the rule (decision 144: cut-outs dropped); the cut-out layout stays only for specs that still ask for it.
  python pipeline/ad_make.py <ad id> --post   # post the sheet to the channel's Discord (ADS_BASE set by the workflow)

Real photos: Commons search for each query in spec.photos.commons, only licences that allow commercial use with
attribution (public domain, CC0, CC BY, CC BY-SA; never NC/ND), at least 1600 px wide. One ad per photo (max 6), with
the photo credit printed under the picture as the licence asks. The face check (ad_layouts) still applies.
"""
from __future__ import annotations

import io
import json
import os
import re
import sys
from pathlib import Path

import requests

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
from pipeline import profile  # noqa: E402

UA = {"User-Agent": "ai-reels-bot/0.2 (https://github.com/revaworkspk-dot/ai-reels-bot; ad photos) python-requests"}
API = "https://commons.wikimedia.org/w/api.php"
OK_LICENCE = re.compile(r"^(public domain|pd\b|cc0|cc by(-sa)? [0-9.]+|cc by(-sa)?$)", re.I)
MAX_ADS = 6


def spec(ad: str) -> dict:
    p = profile.load()
    return json.loads((Path(p["dir"]) / "ads" / f"{ad}.json").read_text())


def _usable(pages: list[dict], min_w: int) -> list[dict]:
    out, dropped = [], 0
    for p in pages:
        ii = (p.get("imageinfo") or [{}])[0]
        m = ii.get("extmetadata") or {}
        lic = (m.get("LicenseShortName") or {}).get("value", "").strip()
        artist = re.sub(r"<[^>]+>", "", (m.get("Artist") or {}).get("value", "")).strip() or "Unknown"
        if not ii or not OK_LICENCE.match(lic) or ii.get("width", 0) < min_w:
            dropped += 1
            continue
        out.append({"title": p["title"], "url": ii.get("thumburl") or ii["url"], "page": ii.get("descriptionurl", ""),
                    "licence": lic, "artist": artist[:60]})
    if dropped:
        print(f"[ad]   {dropped} files skipped (licence not for ads, or too small)")
    return out


INFO = {"prop": "imageinfo", "iiprop": "url|size|extmetadata", "iiurlwidth": 2000, "format": "json", "action": "query"}


def commons(query: str, n: int = 12, min_w: int = 1600) -> list[dict]:
    r = requests.get(API, headers=UA, timeout=30, params={**INFO, "generator": "search", "gsrnamespace": 6,
                                                         "gsrsearch": f"{query} filetype:bitmap", "gsrlimit": n})
    pages = sorted((r.json().get("query") or {}).get("pages", {}).values(), key=lambda x: x.get("index", 99))
    return _usable(pages, min_w)


def category(cat: str, n: int = 40, min_w: int = 1000) -> list[dict]:
    """Files in a Commons category ("The Gate (Dubai)"), and one level of its sub-categories."""
    r = requests.get(API, headers=UA, timeout=30, params={**INFO, "generator": "categorymembers", "gcmtitle": f"Category:{cat}",
                                                         "gcmtype": "file", "gcmlimit": n})
    return _usable(list((r.json().get("query") or {}).get("pages", {}).values()), min_w)


def article_images(title: str, lang: str = "en", min_w: int = 1000) -> list[dict]:
    """The photos a Wikipedia article uses (its own editors picked them as that building)."""
    r = requests.get(f"https://{lang}.wikipedia.org/w/api.php", headers=UA, timeout=30, params={
        "action": "query", "format": "json", "titles": title, "prop": "images", "imlimit": 50, "redirects": 1})
    files = [i["title"] for p in (r.json().get("query") or {}).get("pages", {}).values() for i in p.get("images", [])
             if re.search(r"\.(jpe?g|png|webp|tiff?)$", i["title"], re.I)]
    if not files:
        return []
    r = requests.get(API, headers=UA, timeout=30, params={**INFO, "titles": "|".join(files[:50])})
    return _usable(list((r.json().get("query") or {}).get("pages", {}).values()), min_w)


def openverse(query: str, min_w: int = 1000) -> list[dict]:
    """Openverse (mostly Flickr): only licences that allow commercial use AND edits (a cut-out is an edit):
    CC0, public domain mark, CC BY, CC BY-SA. Never NC or ND."""
    r = requests.get("https://api.openverse.org/v1/images/", headers=UA, timeout=30,
                     params={"q": query, "page_size": 20, "license": "cc0,pdm,by,by-sa"})
    out = []
    for x in r.json().get("results", []) if r.status_code == 200 else []:
        if (x.get("width") or 0) and x["width"] < min_w:
            continue
        lic = f"CC {x.get('license', '').upper()} {x.get('license_version') or ''}".strip()
        lic = {"CC CC0 1.0": "CC0", "CC PDM 1.0": "Public domain"}.get(lic, lic)
        out.append({"title": x.get("title") or x["id"], "url": x["url"], "page": x.get("foreign_landing_url", ""),
                    "licence": lic, "artist": (x.get("creator") or "Unknown")[:60], "via": x.get("source", "openverse")})
    return out


def library(query: str) -> list[dict]:
    """Photos from the Desk's Marketing > Library (decision 138), tried before any search. Only photos the light rights
    rule lets into ads are in the index (lib-<id>); a ready cut-out comes with them. Own photos carry no credit line."""
    from pipeline import shared_library as SL
    out = []
    for a in SL.find("photo", query, limit=8):
        if not str(a.get("id", "")).startswith("lib-"):
            continue  # other shared photos were found for reels (official sites): not licensed for ads
        if a.get("ads_ok") is False:
            continue  # a logo as the main subject: reels and posts only until an owner or manager confirms
        out.append({"title": a["id"], "url": f"{SL.MEDIA}/{a['path']}", "page": a.get("page", ""), "licence": a.get("licence") or a.get("rights", ""),
                    "artist": "", "via": "library", "credit": a.get("source", ""), "cut": f"{SL.MEDIA}/{a['cut']}" if a.get("cut") else ""})
    return out


def main() -> int:
    ad = sys.argv[1]
    s = spec(ad)
    out = ROOT / "work" / "ads" / ad
    if "--post" in sys.argv:
        return post(s, out)
    from PIL import Image, ImageDraw
    from pipeline import ad_layouts as L
    out.mkdir(parents=True, exist_ok=True)
    seen, made = set(), []
    if s["photos"].get("cutout"):
        made = cutouts(s, out)
    only_library = bool(s["photos"].get("library"))  # spec.photos.library: the Desk Library's own photos only (decision 144)
    for u in ([] if s["photos"].get("cutout") else s["photos"].get("generated", [])):
        # spec.photos.generated: links to AI pictures made for this ad (ElevenLabs image models; owner, 23 Dec 2026).
        # Generic scenes only, never shown as a real named place or person, so no credit line is printed.
        if len(made) >= MAX_ADS:
            break
        r = requests.get(u, headers=UA, timeout=60)
        if r.status_code != 200:
            print(f"[ad] generated picture {u} failed: HTTP {r.status_code}")
            continue
        raw = out / f"photo{len(made) + 1}.jpg"
        Image.open(io.BytesIO(r.content)).convert("RGB").save(raw, quality=95)
        f = L.compose(raw, {**s, "credit": ""}, s.get("layout", "print"), out / f"{ad}-{len(made) + 1}.jpg")
        if f:
            made.append({"file": f.name, "title": u, "url": u, "via": "generated", "licence": "AI picture", "artist": ""})
    for q in ([] if s["photos"].get("cutout") else s["photos"].get("library") or s["photos"].get("commons", [])):
        found = library(q)
        if not only_library:
            try:
                found += commons(q)
            except Exception as e:  # noqa: BLE001
                print(f"[ad] commons '{q}' failed: {type(e).__name__}")
        print(f"[ad] '{q}': {len(found)} usable photos ({'Desk Library only' if only_library else 'library first, then Commons'})")
        for c in found:
            if c["title"] in seen or len(made) >= MAX_ADS:
                continue
            seen.add(c["title"])
            r = requests.get(c["url"], headers=UA, timeout=60)
            if r.status_code != 200:
                continue
            raw = out / f"photo{len(made) + 1}.jpg"
            Image.open(io.BytesIO(r.content)).convert("RGB").save(raw, quality=95)
            credit = c["credit"] if c.get("via") == "library" else f"Photo: {c['artist']} · {c['licence']} · Wikimedia Commons"
            idea = {**s, "credit": credit}
            f = L.compose(raw, idea, s.get("layout", "print"), out / f"{ad}-{len(made) + 1}.jpg")
            if f:
                made.append({"file": f.name, **c})
    (out / "made.json").write_text(json.dumps(made, indent=1))
    _sheet(made, out)
    print(f"[ad] {ad}: {len(made)} ads made")
    return 0 if made else 1


def cutouts(s: dict, out: Path) -> list[dict]:
    """Real photos of ONE building (spec.photos.cutout: query + commons searches): Claude checks each photo shows that
    building, the background is removed, and only clean cut-outs make an ad (max 4)."""
    from PIL import Image
    from pipeline import ad_layouts as L
    from pipeline.real_assets import cutout
    spec_c = s["photos"]["cutout"]
    seen, made, checks = set(), [], 0
    own = os.environ.get("PHOTO_URL", "").strip()  # the owner's own photo (or a bought licence): used first, no credit line
    sources = ([("owner's photo", own, lambda: [{"title": own, "url": own, "page": own, "licence": "own", "artist": "",
                                                  "via": "own"}])] if own else []) + [("library", spec_c["query"], lambda: library(spec_c["query"]))] + ([("wikipedia article", t, lambda t=t: article_images(t)) for t in spec_c.get("wikipedia", [])]
               + [("commons category", c, lambda c=c: category(c)) for c in spec_c.get("categories", [])]
               + [("commons search", q, lambda q=q: commons(q, n=15, min_w=1000)) for q in spec_c.get("commons", [])]
               + [("openverse", q, lambda q=q: openverse(q)) for q in spec_c.get("openverse", [])])
    for kind, q, fetch in sources:
        try:
            found = fetch()
        except Exception as e:  # noqa: BLE001
            print(f"[ad] {kind} '{q}' failed: {type(e).__name__}")
            continue
        print(f"[ad] {kind} '{q}': {len(found)} usable files")
        for c in found:
            if c["title"] in seen or len(made) >= 4 or checks >= 24:
                continue
            seen.add(c["title"])
            r = requests.get(c["url"], headers=UA, timeout=60)
            if r.status_code != 200:
                continue
            k = len(seen)
            raw = out / f"source{k}.jpg"
            Image.open(io.BytesIO(r.content)).convert("RGB").save(raw, quality=95)
            checks += 1
            try:
                from pipeline import vision
                ok, what = vision.check_photo(raw, spec_c["query"])
            except Exception as e:  # noqa: BLE001
                ok, what = True, f"check unavailable ({type(e).__name__})"
            print(f"[ad] photo {k}: {'OK' if ok else 'REJECTED'} - {what}")
            if not ok:
                continue
            ready = requests.get(c["cut"], headers=UA, timeout=60) if c.get("cut") else None  # the library's own cut-out
            if ready is not None and ready.status_code == 200:
                p, clean = out / f"cut{k}.png", True
                p.write_bytes(ready.content)
            else:
                p, clean = cutout(r.content, out / f"cut{k}")
            if clean and not c.get("cut"):  # the library's cut-outs were checked when they were made
                try:
                    from pipeline import vision
                    clean, what = vision.check_cutout(p, spec_c["query"])
                    print(f"[ad] photo {k}: AI cut-out check {'OK' if clean else 'REJECTED'} - {what}")
                except Exception as e:  # noqa: BLE001
                    print(f"[ad] photo {k}: AI cut-out check unavailable ({type(e).__name__})")
            print(f"[ad] photo {k}: cut-out {'clean' if clean else 'NOT clean - skipped'}")
            if not clean:
                continue
            where = "Wikimedia Commons" if "via" not in c else c["via"].capitalize()
            if c.get("via") == "library":
                credit = f"{c['credit']} · edited" if c.get("credit") else ""
            else:
                credit = "" if c.get("via") == "own" else f"Photo: {c['artist']} · {c['licence']} · {where} · edited"
            idea = {**s, "credit": credit}
            f = L.compose(p, idea, "cutout", out / f"{s['id']}-{len(made) + 1}.jpg")
            made.append({"file": f.name, "cutout": p.name, **c})
    return made


def _sheet(made: list[dict], out: Path) -> None:
    from PIL import Image, ImageDraw
    from pipeline import ad_layouts as L
    if made:  # contact sheet
        tw, th, gap = 432, 540, 14
        cols = min(3, len(made))
        rows = (len(made) + cols - 1) // cols
        sheet = Image.new("RGB", (gap + cols * (tw + gap), 60 + rows * (th + gap) + gap), (236, 232, 223))
        d = ImageDraw.Draw(sheet)
        for k, m in enumerate(made):
            x, y = gap + (k % cols) * (tw + gap), 60 + (k // cols) * (th + gap)
            sheet.paste(Image.open(out / m["file"]).resize((tw, th), Image.LANCZOS), (x, y))
            d.text((x, y - 34), str(k + 1), font=L.font("btn", 26), fill=L.NAVY)
        sheet.save(out / "sheet.jpg", quality=90)


def post(s: dict, out: Path) -> int:
    from pipeline import discord
    made = json.loads((out / "made.json").read_text())
    base = os.environ["ADS_BASE"]
    lines = "\n".join(f"**{k + 1}.** {base}/{m['file']}  (photo: <{m['page']}>, {m['licence']})" for k, m in enumerate(made))
    discord.post(content=(f"🖼️ **Ad: {s['id']}** - {'real building cut out on the page' if s['photos'].get('cutout') else 'print layout'}, real licensed photos (no credits). "
                          f"Tell Claude the number you like.\n{lines}"),
                 embeds=[{"title": re.sub(r"\*", "", s["headline"]), "image": {"url": f"{base}/sheet.jpg"}, "color": discord.GREEN}])
    return 0


if __name__ == "__main__":
    sys.exit(main())
