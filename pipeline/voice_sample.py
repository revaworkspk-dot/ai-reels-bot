"""Re-voices an EDL with the cloned ElevenLabs voice and re-times everything to the real audio.

1. Joins the EDL words into narration text and sends it to TTS-with-timestamps.
2. Replaces word timings with the real ones (emphasis flags kept).
3. Time-warps shots and SFX cues so cuts stay locked to the same words.
4. Optionally swaps placeholder visuals/SFX/music for ElevenLabs generations.

Writes a new EDL JSON + assets under render/public/gen/.
"""
from __future__ import annotations

import argparse
import bisect
import json
import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from pipeline.elevenlabs_client import ElevenLabs, clean_for_tts  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
PUBLIC = ROOT / "render" / "public"


def warp_fn(old: list[float], new: list[float]):
    """Piecewise-linear monotonic map from old timeline to new timeline."""
    def f(t: float) -> float:
        i = bisect.bisect_right(old, t) - 1
        if i < 0:
            return new[0] * (t / old[0]) if old[0] else new[0]
        if i >= len(old) - 1:
            return new[-1] + (t - old[-1])
        span = old[i + 1] - old[i]
        r = (t - old[i]) / span if span else 0
        return new[i] + r * (new[i + 1] - new[i])
    return f


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--edl", default=str(ROOT / "render/src/sample/sample-edl.json"))
    ap.add_argument("--out", default=str(ROOT / "render/public/gen/edl.json"))
    ap.add_argument("--images", action="store_true", help="generate visuals for shots that have a 'prompt'")
    ap.add_argument("--video", action="store_true", help="generate video clips for shots with a 'videoPrompt'")
    ap.add_argument("--audio-fx", action="store_true", help="generate SFX + music bed with ElevenLabs")
    ap.add_argument("--model", default=os.environ.get("ELEVENLABS_TTS_MODEL") or "eleven_multilingual_v2")
    a = ap.parse_args()

    voice_id = os.environ["ELEVENLABS_VOICE_ID"]
    el = ElevenLabs()
    edl = json.loads(Path(a.edl).read_text())
    gen = PUBLIC / "gen"
    gen.mkdir(parents=True, exist_ok=True)

    old_words = edl["words"]
    text = clean_for_tts(" ".join(w["text"] for w in old_words))
    vs = {k: float(os.environ[f"VOICE_{k.upper()}"]) for k in ("stability", "similarity", "style", "speed") if os.environ.get(f"VOICE_{k.upper()}")}
    audio, new_words = el.tts_with_timestamps(text, voice_id, model_id=a.model, **vs)
    (gen / "voice.mp3").write_bytes(audio)
    if len(new_words) != len(old_words):
        print(f"warning: word count changed {len(old_words)} -> {len(new_words)}; aligning by position", file=sys.stderr)

    n = min(len(old_words), len(new_words))
    words = []
    for i in range(len(new_words)):
        w = {"text": new_words[i].text, "start": round(new_words[i].start, 3), "end": round(new_words[i].end, 3)}
        if i < n and old_words[i].get("emphasis"):
            w["emphasis"] = True
        words.append(w)

    tail = 0.6
    new_dur = round(words[-1]["end"] + tail, 2)
    old_anchor = [0.0] + [w["start"] for w in old_words[:n]] + [edl["durationSec"]]
    new_anchor = [0.0] + [w["start"] for w in words[:n]] + [new_dur]
    warp = warp_fn(old_anchor, new_anchor)

    for s in edl["shots"]:
        s["start"], s["end"] = round(warp(s["start"]), 3), round(warp(s["end"]), 3)
    edl["shots"][-1]["end"] = new_dur
    for c in edl.get("sfx", []):
        c["at"] = round(warp(c["at"]), 3)

    if a.images:
        for i, s in enumerate(edl["shots"]):
            if s.get("prompt"):
                data, _ = el.image(s["prompt"])
                (gen / f"shot{i}.png").write_bytes(data)
                s["src"] = f"gen/shot{i}.png"
                print(f"image for shot {i} ok")
    if a.video:
        for i, s in enumerate(edl["shots"]):
            if s.get("videoPrompt"):
                dur = max(4, min(8, round(s["end"] - s["start"] + 0.5)))
                data, _ = el.video(s["videoPrompt"], duration_secs=dur)
                (gen / f"shot{i}.mp4").write_bytes(data)
                s["type"], s["src"] = "video", f"gen/shot{i}.mp4"
                print(f"video for shot {i} ok")
    if a.audio_fx:
        sfx_prompts = {
            "whoosh": ("fast cinematic whoosh transition", 0.7),
            "hit": ("deep cinematic impact hit, boom", 1.0),
            "riser": ("tense rising synth riser building up", 2.2),
            "bass": ("massive sub bass drop with reverb tail", 2.2),
            "glitch": ("short digital glitch stutter sound", 0.5),
        }
        edl["sfxFiles"] = {}
        for k, (p, d) in sfx_prompts.items():
            (gen / f"sfx-{k}.mp3").write_bytes(el.sound_effect(p, d))
            edl["sfxFiles"][k] = f"gen/sfx-{k}.mp3"
        (gen / "music.mp3").write_bytes(
            el.music("dark driving cyberpunk synthwave beat, tense, mysterious, 120 bpm, no vocals", int(new_dur * 1000) + 2000)
        )
        edl["music"] = {"src": "gen/music.mp3", "volume": 0.3, "duckVolume": 0.1}

    edl["words"] = words
    edl["durationSec"] = new_dur
    edl["voiceover"] = {"src": "gen/voice.mp3", "volume": 1}
    edl.setdefault("music", {})["duckVolume"] = 0.1
    Path(a.out).parent.mkdir(parents=True, exist_ok=True)
    Path(a.out).write_text(json.dumps(edl, indent=2))
    print(f"wrote {a.out}: {len(words)} words, {new_dur}s")
    return 0


if __name__ == "__main__":
    sys.exit(main())
