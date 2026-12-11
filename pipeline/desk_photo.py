"""The desk photo that document shots lie on (owner, 11 Dec, decision 173). PAID: one AI picture (~330 credits), made once
and reused in every reel: render/public/desk/<name>.jpg (committed by the workflow desk-photo.yml).

The picture has NO paper on it (ElevenLabs blocks pictures of official-looking papers - decision 172); our drawn paper is
laid onto it by the renderer (render/src/components/Graphics.tsx, desk mode).
"""
from __future__ import annotations

import os
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

PROMPT = ("Top-down overhead photograph of an empty dark walnut wooden desk in a bright modern Dubai office, the whole centre of "
          "the desk clear and empty, a silver pen and a small white coffee cup near the top right edge, a green plant leaf "
          "entering at the bottom left corner, soft natural window light from the left, gentle shadows, realistic editorial "
          "photo, no paper, no documents, no text, no people")


def main() -> int:
    from PIL import Image
    from pipeline.elevenlabs_client import ElevenLabs
    name = os.environ.get("DESK_NAME", "desk-1")
    out = ROOT / "render" / "public" / "desk"
    out.mkdir(parents=True, exist_ok=True)
    data, mime = ElevenLabs().image(PROMPT, aspect_ratio="9:16")
    raw = out / f"{name}.raw"
    raw.write_bytes(data)
    im = Image.open(raw).convert("RGB")
    im.thumbnail((1440, 2560))
    im.save(out / f"{name}.jpg", "JPEG", quality=88, optimize=True)
    raw.unlink()
    print(f"desk photo: render/public/desk/{name}.jpg {im.size}")
    try:
        from pipeline import vision
        ok, what = vision.check_ai_image(out / f"{name}.jpg", PROMPT)
        print(f"check: {'OK' if ok else 'FAULT'} - {what}")
    except Exception as e:  # noqa: BLE001
        print(f"check unavailable: {str(e)[:100]}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
