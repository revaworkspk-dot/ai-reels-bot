"""Generate a single image or video clip from a prompt with ElevenLabs (for quick tests)."""
from __future__ import annotations

import argparse
import base64
import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from pipeline.elevenlabs_client import ElevenLabs  # noqa: E402


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--kind", choices=["video", "image"], default="video")
    ap.add_argument("--prompt", required=True)
    ap.add_argument("--model", default="")
    ap.add_argument("--duration", type=int, default=6)
    ap.add_argument("--resolution", default="720p")
    ap.add_argument("--audio", action="store_true", help="let the video model generate its own sound")
    ap.add_argument("--start-frame", default="", help="video only: repo path of an image to use as the first frame")
    ap.add_argument("--out", default="clip-output")
    a = ap.parse_args()

    el = ElevenLabs()
    before = el.subscription().get("character_count", 0)
    out = Path(a.out)
    out.mkdir(exist_ok=True)
    if a.kind == "video":
        extra = {}
        if a.start_frame:
            sf = Path(a.start_frame)
            mime_in = {".png": "image/png", ".webp": "image/webp"}.get(sf.suffix.lower(), "image/jpeg")
            extra["start_frame"] = {"type": "inline_base64", "mime_type": mime_in,
                                    "content_base64": base64.b64encode(sf.read_bytes()).decode()}
        data, mime = el.video(
            a.prompt,
            model_id=a.model or "veo-3.1-fast-generate-001",
            duration_secs=a.duration,
            resolution=a.resolution,
            generate_audio=a.audio,
            **extra,
        )
        path = out / "clip.mp4"
        path.write_bytes(data)
    else:
        data, mime = el.image(a.prompt, model_id=a.model or "gemini-3.1-flash-image")
        from pipeline import images
        path = images.write(data, out / ("clip.png" if "png" in mime else "clip.jpg"))  # a WebP becomes .jpg / .png
    spent = el.subscription().get("character_count", 0) - before
    msg = f"## Generated {a.kind}\n\n**Prompt:** {a.prompt}\n\n" + (f"**Start frame:** `{a.start_frame}`\n\n" if a.start_frame else "") + f"**File:** `{path.name}` ({len(data) // 1024} KB, {mime})\n\n**Credits spent:** {spent:,}\n"
    print(msg)
    if os.environ.get("GITHUB_STEP_SUMMARY"):
        Path(os.environ["GITHUB_STEP_SUMMARY"]).write_text(msg)
    return 0


if __name__ == "__main__":
    sys.exit(main())
