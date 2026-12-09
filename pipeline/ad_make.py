"""Make one static ad from a spec in channels/<id>/ads/<ad>.json, in the channel's chosen layout (decision 136: print).

  python pipeline/ad_make.py <ad id>          # real photos: licensed Wikimedia Commons files (free, no credits)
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


def commons(query: str, n: int = 12) -> list[dict]:
    r = requests.get(API, headers=UA, timeout=30, params={
        "action": "query", "format": "json", "generator": "search", "gsrnamespace": 6, "gsrsearch": f"{query} filetype:bitmap",
        "gsrlimit": n, "prop": "imageinfo", "iiprop": "url|size|extmetadata", "iiurlwidth": 2000})
    out = []
    for p in sorted((r.json().get("query") or {}).get("pages", {}).values(), key=lambda x: x.get("index", 99)):
        ii = (p.get("imageinfo") or [{}])[0]
        m = ii.get("extmetadata") or {}
        lic = (m.get("LicenseShortName") or {}).get("value", "").strip()
        artist = re.sub(r"<[^>]+>", "", (m.get("Artist") or {}).get("value", "")).strip() or "Unknown"
        if not OK_LICENCE.match(lic) or ii.get("width", 0) < 1600:
            continue
        out.append({"title": p["title"], "url": ii.get("thumburl") or ii["url"], "page": ii.get("descriptionurl", ""),
                    "licence": lic, "artist": artist[:60]})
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
    for q in s["photos"].get("commons", []):
        try:
            found = commons(q)
        except Exception as e:  # noqa: BLE001
            print(f"[ad] commons '{q}' failed: {type(e).__name__}")
            continue
        print(f"[ad] commons '{q}': {len(found)} usable files")
        for c in found:
            if c["title"] in seen or len(made) >= MAX_ADS:
                continue
            seen.add(c["title"])
            r = requests.get(c["url"], headers=UA, timeout=60)
            if r.status_code != 200:
                continue
            raw = out / f"photo{len(made) + 1}.jpg"
            Image.open(io.BytesIO(r.content)).convert("RGB").save(raw, quality=95)
            credit = f"Photo: {c['artist']} · {c['licence']} · Wikimedia Commons"
            idea = {**s, "credit": credit}
            f = L.compose(raw, idea, s.get("layout", "print"), out / f"{ad}-{len(made) + 1}.jpg")
            if f:
                made.append({"file": f.name, **c})
    (out / "made.json").write_text(json.dumps(made, indent=1))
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
    print(f"[ad] {ad}: {len(made)} ads made")
    return 0 if made else 1


def post(s: dict, out: Path) -> int:
    from pipeline import discord
    made = json.loads((out / "made.json").read_text())
    base = os.environ["ADS_BASE"]
    lines = "\n".join(f"**{k + 1}.** {base}/{m['file']}  (photo: <{m['page']}>, {m['licence']})" for k, m in enumerate(made))
    discord.post(content=(f"🖼️ **Ad: {s['id']}** - print layout, real licensed photos (no credits). "
                          f"Tell Claude the number you like.\n{lines}"),
                 embeds=[{"title": re.sub(r"\*", "", s["headline"]), "image": {"url": f"{base}/sheet.jpg"}, "color": discord.GREEN}])
    return 0


if __name__ == "__main__":
    sys.exit(main())
