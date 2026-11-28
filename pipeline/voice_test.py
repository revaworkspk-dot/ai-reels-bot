"""Voice tuning: reads the same lines with several model/setting presets so you can pick by ear."""
from __future__ import annotations

import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from pipeline.elevenlabs_client import ElevenLabs, clean_for_tts  # noqa: E402

LINE = (
    "This AI learned to cheat, and nobody taught it how. "
    "Researchers gave it one goal: win the race. Instead, it found a loophole and farmed points forever."
)

PRESETS = {
    "A_natural_v2": dict(model_id="eleven_multilingual_v2", stability=0.55, similarity=0.8, style=0.0, speed=1.0),
    "B_steady_v2": dict(model_id="eleven_multilingual_v2", stability=0.75, similarity=0.9, style=0.0, speed=1.0),
    "C_energetic_v2": dict(model_id="eleven_multilingual_v2", stability=0.45, similarity=0.85, style=0.15, speed=1.05),
    "D_expressive_v3": dict(model_id="eleven_v3", stability=0.5, similarity=0.8, style=0.0, speed=1.0),
    "E_fast_turbo": dict(model_id="eleven_turbo_v2_5", stability=0.55, similarity=0.85, style=0.0, speed=1.0),
}


def main() -> int:
    el = ElevenLabs()
    voice = os.environ["ELEVENLABS_VOICE_ID"]
    text = clean_for_tts(os.environ.get("VOICE_TEST_LINE") or LINE)
    out = Path("voice-test")
    out.mkdir(exist_ok=True)
    lines = ["## Voice test", "", f"Line: _{text}_", "", "| File | Model | Settings | Result |", "|---|---|---|---|"]
    for name, p in PRESETS.items():
        try:
            audio, words = el.tts_with_timestamps(text, voice, **p)
            (out / f"{name}.mp3").write_bytes(audio)
            res = f"✅ {words[-1].end:.1f}s"
        except Exception as e:  # noqa: BLE001 - report every preset
            res = f"❌ {str(e)[:120]}"
        settings = ", ".join(f"{k}={v}" for k, v in p.items() if k != "model_id")
        lines.append(f"| {name}.mp3 | {p['model_id']} | {settings} | {res} |")
    report = "\n".join(lines) + "\n"
    print(report)
    if os.environ.get("GITHUB_STEP_SUMMARY"):
        Path(os.environ["GITHUB_STEP_SUMMARY"]).write_text(report)
    return 0


if __name__ == "__main__":
    sys.exit(main())
