"""Palette mock-ups: the same frames of one reel rendered in several colour palettes, side by side, before re-rendering.

  python pipeline/palette_preview.py [--edl render/public/gen/edl.json] [--post]
Palettes: channels/<id>/palettes.json -> {"name": {theme fields}} ("current" is always added first).
Output: work/palettes.png (+ posted to the channel's Discord with --post, uploaded to R2 by the workflow).
No ElevenLabs credits; ~2 min on a runner.
"""
from __future__ import annotations

import argparse
import json
import os
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
from pipeline import profile  # noqa: E402

FPS = 30
PICK = [("cover", 0.35), ("collage", 0.6), ("logovs", 0.6), ("logo", 0.6), ("stat", 0.7), ("website", 0.85),
        ("screenshot", 0.85), ("photo", 0.6), ("image", 0.5), ("outro", 0.92)]


def frames(edl: dict, n: int = 5) -> list[tuple[str, int]]:
    """One representative moment per shot type (cover, logo/collage, stat, website, picture, end slate), max n."""
    found = []
    for kind, at in PICK:
        s = next((s for s in edl["shots"] if s["type"] == kind), None)
        if s and not any(k == kind for _, k, _ in found):
            found.append((s["start"], kind, int((s["start"] + (s["end"] - s["start"]) * at) * FPS)))
    outro = [x for x in found if x[1] == "outro"]
    rest = sorted(x for x in found if x[1] != "outro")[: n - len(outro)]
    return [(k, f) for _, k, f in sorted(rest) + outro]


def sheet(paths: dict[str, list[Path]], out: Path) -> Path:
    from PIL import Image, ImageDraw, ImageFont
    rows = list(paths.items())
    w, h = Image.open(rows[0][1][0]).size
    cols = max(len(v) for _, v in rows)
    label_w, gap = 230, 8
    img = Image.new("RGB", (label_w + cols * (w + gap), len(rows) * (h + gap)), (18, 18, 22))
    d = ImageDraw.Draw(img)
    try:
        font = ImageFont.truetype(str(ROOT / "render/public/fonts/inter-latin-800-normal.woff2"), 26)
    except Exception:  # noqa: BLE001
        font = ImageFont.load_default(size=26)
    for r, (name, files) in enumerate(rows):
        y = r * (h + gap)
        d.text((16, y + h // 2 - 40), f"{r + 1}.", fill=(230, 200, 140), font=font)
        d.multiline_text((16, y + h // 2 - 6), name.replace("_", "\n"), fill=(240, 240, 240), font=font, spacing=4)
        for c, f in enumerate(files):
            img.paste(Image.open(f).convert("RGB"), (label_w + c * (w + gap), y))
    img.save(out, optimize=True)
    return out


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--edl", default=str(ROOT / "render/public/gen/edl.json"))
    ap.add_argument("--post", action="store_true", help="only post the sheet (already rendered + uploaded, SHEET_URL)")
    ap.add_argument("--scale", type=float, default=0.3)
    a = ap.parse_args()
    p = profile.load()
    if a.post:
        return post(p)
    edl = json.loads(Path(a.edl).read_text())
    base = {**(edl.get("theme") or {}), **p["look"]["theme"]}  # the channel's CURRENT look (what a re-render would use)
    f = Path(p["dir"]) / "palettes.json"
    options = {"current": {}, **(json.loads(f.read_text()) if f.exists() else {})}
    options.pop("notes", None)
    only = [x.strip() for x in os.environ.get("PALETTES", "").split(",") if x.strip()]
    if only:  # a subset (current always stays first, as the reference)
        options = {k: v for k, v in options.items() if k == "current" or k in only}
    (ROOT / "work").mkdir(exist_ok=True)
    (ROOT / "work" / "palette_names.json").write_text(json.dumps(list(options)))
    picks = frames(edl)
    out_dir = ROOT / "work" / "palettes"
    out_dir.mkdir(parents=True, exist_ok=True)
    jobs, files = [], {}
    for name, over in options.items():
        props = {**edl, "theme": {**base, **over}, "stickers": edl.get("stickers", [])}
        for kind, fr in picks:
            o = out_dir / f"{name}_{fr}.png"
            jobs.append({"props": props, "frame": fr, "out": str(o), "scale": a.scale})
            files.setdefault(name, []).append(o)
    (out_dir / "jobs.json").write_text(json.dumps(jobs))
    subprocess.run(["node", "scripts/stills.mjs", str(out_dir / "jobs.json")], cwd=ROOT / "render", check=True)
    out = sheet(files, ROOT / "work" / "palettes.png")
    print(f"palette sheet: {out} ({len(options)} palettes x {len(picks)} frames: {[k for k, _ in picks]})")
    return 0


def post(p: dict) -> int:
    from pipeline import discord
    names = json.loads((ROOT / "work" / "palette_names.json").read_text())
    lines = "\n".join(f"**{i + 1}.** {n.replace('_', ' ')}" for i, n in enumerate(names))
    discord.post(content=f"🎨 **Palette mock-ups** - the same frames of this reel in {len(names)} palettes (one per row). "
                         f"Tell Claude the number you like; nothing is re-rendered until then.\n{lines}",
                 embeds=[{"title": "Palettes", "image": {"url": os.environ["SHEET_URL"]}, "color": discord.GREEN}])
    return 0


if __name__ == "__main__":
    sys.exit(main())
