"""One-time: generate the channel's music library + SFX pack with ElevenLabs and publish to R2.

Writes library/ files + library/manifest.json (uploaded by the workflow). Stops if it would exceed --budget credits.
"""
from __future__ import annotations

import argparse
import json
import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from pipeline.elevenlabs_client import ElevenLabs, ElevenLabsError  # noqa: E402

OUT = Path("library")
BASE = "dark cyberpunk electronic, instrumental only, no vocals, punchy modern production, loop-friendly, for a short-form video"
MUSIC = {
    "news": [
        "driving synthwave pulse, 122 bpm, urgent arpeggios, tight drums, breaking-news momentum",
        "hard-hitting dark techno groove, 125 bpm, rolling bassline, crisp hats, high energy",
    ],
    "dark_side": [
        "ominous dark synth, 100 bpm, deep distorted bass, tense pulsing pads, cinematic dread",
        "menacing industrial electronic, 95 bpm, heavy hits, gritty texture, rising tension",
    ],
    "conspiracy": [
        "eerie mysterious ambient synth, 90 bpm, glitchy textures, haunting pads, suspense, secrets",
        "dark investigative thriller synth, 98 bpm, ticking percussion, uneasy minor melody",
    ],
    "explainer": [
        "curious upbeat futuristic synth, 118 bpm, bright plucks, clean beat, smart and optimistic",
        "playful techy electronic, 120 bpm, bouncy bass, light glitch accents, modern",
    ],
}
SFX = {
    "whoosh": [("fast cinematic whoosh swish transition", 0.8), ("airy digital whoosh with slight reverb", 0.8),
               ("sharp short swoosh pass-by", 0.6)],
    "hit": [("deep cinematic impact boom hit", 1.2), ("punchy trailer braam hit, short", 1.5),
            ("heavy metallic impact with sub bass", 1.2)],
    "riser": [("tense synth riser building up, cinematic, ends abruptly", 2.5),
              ("white noise sweep riser with rising pitch", 2.5)],
    "bass": [("massive sub bass drop with long reverb tail", 2.5), ("808 boom bass drop, cinematic", 2.0)],
    "glitch": [("short digital glitch stutter, data corruption", 0.6), ("electronic glitch zap burst", 0.5)],
}


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--budget", type=int, default=25000)
    ap.add_argument("--music-seconds", type=int, default=60)
    a = ap.parse_args()
    el = ElevenLabs(timeout=300)
    (OUT / "music").mkdir(parents=True, exist_ok=True)
    (OUT / "sfx").mkdir(parents=True, exist_ok=True)
    start = el.subscription().get("character_count", 0)
    manifest: dict = {"music": {}, "sfx": {}, "costs": []}
    report = ["## 🎵 Audio library", "", "| Item | Credits |", "|---|---|"]

    def spent() -> int:
        return el.subscription().get("character_count", 0) - start

    def gen(kind: str, name: str, fn) -> str | None:
        before = spent()
        if before >= a.budget:
            report.append(f"| {name} | ⏭️ skipped (budget {a.budget:,} reached) |")
            return None
        try:
            data = fn()
        except ElevenLabsError as e:
            report.append(f"| {name} | ❌ {str(e)[:120]} |")
            return None
        path = OUT / kind / f"{name}.mp3"
        path.write_bytes(data)
        cost = spent() - before
        manifest["costs"].append({"item": name, "credits": cost})
        report.append(f"| {name} | {cost:,} |")
        print(f"{name}: {cost} credits")
        return f"library/{kind}/{name}.mp3"

    # SFX first (cheap), then music
    for typ, items in SFX.items():
        for i, (prompt, dur) in enumerate(items):
            p = gen("sfx", f"{typ}-{i + 1}", lambda prompt=prompt, dur=dur: el.sound_effect(prompt, dur, prompt_influence=0.6))
            if p:
                manifest["sfx"].setdefault(typ, []).append(p)
    for pillar, prompts in MUSIC.items():
        for i, prompt in enumerate(prompts):
            p = gen("music", f"{pillar}-{i + 1}",
                    lambda prompt=prompt: el.music(f"{prompt}. {BASE}", a.music_seconds * 1000, instrumental=True))
            if p:
                manifest["music"].setdefault(pillar, []).append(p)

    total = spent()
    report += ["", f"**Total: {total:,} credits** · {sum(len(v) for v in manifest['music'].values())} tracks · "
                    f"{sum(len(v) for v in manifest['sfx'].values())} sound effects"]
    (OUT / "manifest.json").write_text(json.dumps(manifest, indent=2))
    md = "\n".join(report) + "\n"
    print(md)
    if os.environ.get("GITHUB_STEP_SUMMARY"):
        Path(os.environ["GITHUB_STEP_SUMMARY"]).write_text(md)
    return 0


if __name__ == "__main__":
    sys.exit(main())
