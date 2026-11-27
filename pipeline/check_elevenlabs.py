"""ElevenLabs capability check. Writes a Markdown report (and to the GitHub job summary).

Free checks (no credits): plan, credit balance, voice lookup.
Paid checks (opt-in flags, spend credits): --tts --sfx --music --image --video
"""
from __future__ import annotations

import argparse
import os
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from pipeline.elevenlabs_client import ElevenLabs, ElevenLabsError  # noqa: E402

OUT = Path("check-output")


def main() -> int:
    ap = argparse.ArgumentParser()
    for f in ("tts", "sfx", "music", "image", "video"):
        ap.add_argument(f"--{f}", action="store_true")
    a = ap.parse_args()
    OUT.mkdir(exist_ok=True)
    el = ElevenLabs()
    lines = ["# ElevenLabs capability check", ""]
    ok = True

    def row(name: str, status: str, detail: str = ""):
        lines.append(f"| {name} | {status} | {detail} |")

    sub = el.subscription()
    used, limit = sub.get("character_count", 0), sub.get("character_limit", 0)
    lines += [
        f"**Plan:** `{sub.get('tier')}` · **Credits used:** {used:,} / {limit:,} "
        f"({limit - used:,} left) · **Resets:** {time.strftime('%Y-%m-%d', time.gmtime(sub.get('next_character_count_reset_unix', 0)))}",
        "",
        "| Check | Result | Detail |",
        "|---|---|---|",
    ]

    voice_id = os.environ.get("ELEVENLABS_VOICE_ID", "").strip()
    voices = el.voices()
    cloned = [v for v in voices if v.get("category") in ("cloned", "professional", "generated")]
    match = next((v for v in voices if v["voice_id"] == voice_id), None)
    if match:
        row("Your voice", "✅", f"{match['name']} ({match.get('category')})")
    else:
        ok = False
        listing = ", ".join(f"{v['name']} = `{v['voice_id']}`" for v in cloned) or "none found"
        row("Your voice", "❌", f"ELEVENLABS_VOICE_ID not set/found. Your cloned voices: {listing}")

    def paid(name: str, fn):
        nonlocal ok
        t = time.time()
        try:
            detail = fn()
            row(name, "✅", f"{detail} · {time.time() - t:.0f}s")
        except ElevenLabsError as e:
            ok = False
            row(name, "❌", str(e)[:300].replace("|", "/"))

    if a.tts and match:
        def tts():
            audio, words = el.tts_with_timestamps("This AI learned to cheat. And nobody taught it how.", voice_id)
            (OUT / "tts.mp3").write_bytes(audio)
            return f"{len(words)} words timed, last ends at {words[-1].end:.2f}s"
        paid("Voice + word timestamps", tts)
    if a.sfx:
        def sfx():
            (OUT / "sfx.mp3").write_bytes(el.sound_effect("cinematic whoosh transition, fast, airy", 1.0))
            return "whoosh generated"
        paid("Sound effects", sfx)
    if a.music:
        def mus():
            (OUT / "music.mp3").write_bytes(el.music("dark tense cyberpunk synth beat, 120 bpm, driving, no vocals", 15000))
            return "15s music bed generated"
        paid("Music", mus)
    if a.image:
        def img():
            data, mime = el.image("glowing toxic green neural network inside a dark server room, cinematic, vertical")
            (OUT / "image.png").write_bytes(data)
            return f"9:16 image ({mime}, {len(data) // 1024} KB)"
        paid("Image (gemini-3.1-flash-image)", img)
    if a.video:
        def vid():
            data, mime = el.video("slow push-in on a glowing green AI chip on a circuit board, sparks, cinematic, dark")
            (OUT / "video.mp4").write_bytes(data)
            return f"4s 9:16 720p video ({mime}, {len(data) // 1024} KB)"
        paid("Video (veo-3.1-fast)", vid)

    sub2 = el.subscription()
    lines += ["", f"**Credits spent by this check:** {sub2.get('character_count', 0) - used:,}"]
    report = "\n".join(lines) + "\n"
    print(report)
    (OUT / "report.md").write_text(report)
    if os.environ.get("GITHUB_STEP_SUMMARY"):
        with open(os.environ["GITHUB_STEP_SUMMARY"], "a") as f:
            f.write(report)
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
