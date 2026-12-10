"""Pictures for brand mock-ups (owner, 10 Dec 2026: "use ai images we have ... or make new ai images if needed").

1. Optionally makes new AI pictures (PAID, marketing spend approved, decision 153) through assets.ai_image, so each is
   checked by Claude and kept in the shared library with a full description (decision 158).
2. Copies every Shortlist AI picture from the shared library (R2) as a 720 px JPEG into mockups/ai/ with index.json,
   which the workflow pushes to the branch `mockup-assets` (Claude's sandbox cannot reach media.reva-works.com).
  python pipeline/mockup_assets.py "scene one" "scene two" ...
"""
from __future__ import annotations

import io
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
import requests  # noqa: E402
from PIL import Image  # noqa: E402

from pipeline import shared_library as SL  # noqa: E402

OUT = ROOT / "mockups" / "ai"
WORK = ROOT / "work" / "mockup"


def make(scenes: list[str]) -> None:
    from pipeline.assets import ai_image
    from pipeline.elevenlabs_client import ElevenLabs
    el = ElevenLabs()
    WORK.mkdir(parents=True, exist_ok=True)
    for k, s in enumerate(scenes):
        try:
            got = ai_image(el, s, WORK / f"new-{k}", line=f"Brand mock-up picture: {s[:160]}", reuse=False)
            print(f"new picture {k + 1}: {got.get('credits')} credits")
        except Exception as e:  # noqa: BLE001 - paid: never retried
            print(f"new picture {k + 1}: failed ({type(e).__name__})")


def copy_all() -> int:
    OUT.mkdir(parents=True, exist_ok=True)
    pend = SL._pending()["add"]
    items = [a for a in SL.load() + pend if a.get("kind") == "image" and a.get("channel") == "shortlist"]
    index, seen = [], set()
    for a in items:
        if a["id"] in seen:
            continue
        seen.add(a["id"])
        r = requests.get(f"{SL.MEDIA}/{a['path']}", timeout=60)
        if r.status_code != 200:
            print(f"{a['id']}: fetch {r.status_code}")
            continue
        im = Image.open(io.BytesIO(r.content)).convert("RGB")
        im.thumbnail((720, 720))
        im.save(OUT / f"{a['id']}.jpg", "JPEG", quality=74)
        index.append({"id": a["id"], "text": a.get("text", ""), "size": im.size})
    (OUT / "index.json").write_text(json.dumps(index, indent=1))
    print(f"{len(index)} pictures copied")
    return 0


if __name__ == "__main__":
    if sys.argv[1:]:
        make(sys.argv[1:])
    sys.exit(copy_all())
