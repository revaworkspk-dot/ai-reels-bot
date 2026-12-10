"""Cut-out comparison on Desk Library photos (decision 144 test): the current cut-out vs. Claude's box + SAM / BiRefNet.
One sheet per photo (original with Claude's box, then each way on a checkerboard with Claude's verdict) on R2:
library/tests/cutout-<run>/lib-<id>.jpg. Usage: python -m pipeline.cutout_compare 1 6 7
"""
from __future__ import annotations

import json
import os
import subprocess
import sys
import time
from pathlib import Path

import requests
from PIL import Image, ImageDraw

from pipeline import vision
from pipeline.real_assets import UA, cutout, cutout_from_masks, guided_masks

ROOT = Path(__file__).resolve().parent.parent
MEDIA = os.environ.get("R2_PUBLIC_BASE", "https://media.reva-works.com")
WORK = ROOT / "work" / "cutcmp"
RUN = os.environ.get("GITHUB_RUN_ID", "local")


def board(png: Path | None, size: int = 520) -> Image.Image:
    tile = Image.new("RGB", (size, size), (255, 255, 255))
    d = ImageDraw.Draw(tile)
    for y in range(0, size, 20):
        for x in range(0, size, 20):
            if (x // 20 + y // 20) % 2:
                d.rectangle([x, y, x + 19, y + 19], fill=(215, 218, 225))
    if png is None:
        d.text((20, size // 2), "no cut-out", fill=(180, 30, 30))
        return tile
    im = Image.open(png).convert("RGBA")
    im.thumbnail((size - 20, size - 20))
    tile.paste(im, ((size - im.width) // 2, (size - im.height) // 2), im)
    return tile


T0 = time.time()


def log(msg: str) -> None:
    print(f"[{time.time() - T0:6.0f}s] {msg}", flush=True)


def main(ids: list[str]) -> int:
    WORK.mkdir(parents=True, exist_ok=True)
    lib = {a["id"]: a for a in json.loads((ROOT / "data" / "library.json").read_text())["assets"]}
    urls = []
    for i in ids:
        a = lib.get(f"lib-{i}")
        if not a:
            print(f"lib-{i}: not in data/library.json")
            continue
        subject = a["text"].split("|")[0].strip()
        r = requests.get(f"{MEDIA}/{a['path']}", headers=UA, timeout=60)
        src = WORK / f"lib-{i}.jpg"
        src.write_bytes(r.content)
        log(f"=== lib-{i}: {subject}")
        box = vision.subject_box(src, subject)
        log(f"  Claude's box: {box}")
        cols = []
        log("  cutting: today's way")
        old, clean = cutout(r.content, WORK / f"lib-{i}-now")
        cols.append(("now (rembg isnet)", old if clean else WORK / f"lib-{i}-now_try.png"))
        if box:
            log("  masks: SAM and BiRefNet (each once)")
            try:
                masks = guided_masks(r.content, box)
            except Exception as e:  # noqa: BLE001
                log(f"  masks failed ({type(e).__name__}: {str(e)[:120]})")
                masks = None
            for how in ("sam", "birefnet", "sam+birefnet"):
                p = None
                if masks:
                    p, st = cutout_from_masks(masks, WORK / f"lib-{i}-{how.replace('+', '_')}", how)
                    log(f"  {how}: {st}")
                cols.append((how, p))
        tiles = []
        for name, p in cols:
            verdict = ""
            if p is not None and Path(p).exists():
                try:
                    ok, what = vision.check_cutout(Path(p), subject)
                    verdict = f"{'PASS' if ok else 'FAIL'}: {what}"
                except Exception as e:  # noqa: BLE001
                    verdict = f"check unavailable ({type(e).__name__})"
            else:
                p = None
            log(f"  {name:>16} -> {verdict or 'no cut-out'}")
            tiles.append((name, verdict, board(p)))
        orig = Image.open(src).convert("RGB")
        orig.thumbnail((520, 520))
        if box:
            ImageDraw.Draw(orig).rectangle([box["x0"] * orig.width, box["y0"] * orig.height, box["x1"] * orig.width, box["y1"] * orig.height], outline=(255, 0, 255), width=4)
        sheet = Image.new("RGB", (540 * (len(tiles) + 1) + 20, 640), (255, 255, 255))
        d = ImageDraw.Draw(sheet)
        sheet.paste(orig, (20, 40))
        d.text((20, 12), f"lib-{i}: {subject[:60]} (Claude's box in magenta)", fill=(0, 0, 0))
        for k, (name, verdict, t) in enumerate(tiles, 1):
            x = 20 + 540 * k
            sheet.paste(t, (x, 40))
            d.text((x, 12), name, fill=(0, 0, 0))
            d.text((x, 570), verdict[:80], fill=(20, 120, 60) if verdict.startswith("PASS") else (180, 30, 30))
        out = WORK / f"lib-{i}.jpg"
        sheet.save(out, quality=88)
        prefix = f"library/tests/cutout-{RUN}"
        up = subprocess.run(["scripts/publish-to-r2.sh", prefix, str(out)], cwd=ROOT, capture_output=True, text=True,
                            env={**os.environ, "R2_NO_STAMP": "1", "GITHUB_STEP_SUMMARY": "/dev/null"})
        if up.returncode == 0:
            urls.append(f"{MEDIA}/{prefix}/{out.name}")
            log(f"  sheet: {MEDIA}/{prefix}/{out.name}")
    print("\nSheets:\n" + "\n".join(urls))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:] or ["2", "6", "7", "4"]))
