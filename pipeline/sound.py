"""Per-reel sound design: composed music timed to the voice + a custom SFX set + story stingers.

Music sections follow the edit: hook (instant impact) -> groove under the narration -> drop on the twist -> outro that
resolves into the opening groove (seamless loop). Falls back to the R2 library if a generation fails.
"""
from __future__ import annotations

import json
import re
import subprocess
from pathlib import Path

from pipeline.build_edl import TWIST, spoken_count, strip_tags
from pipeline.elevenlabs_client import ElevenLabs, ElevenLabsError, TimedWord

COST = {"music_per_s": 7.5, "sfx": 100}
NEG = ["vocals", "singing", "lyrics", "spoken word", "choir", "acoustic guitar", "cheesy", "slow fade-in intro",
       "silence", "ambient intro", "long breakdown", "quiet sections"]
SFX_SET = {  # type -> (prompt template, seconds)
    "whoosh": ("{style} whoosh swish transition, fast, clean", 0.8),
    "hit": ("{style} deep impact hit, punchy", 1.2),
    "riser": ("{style} tension riser building up, ends abruptly", 2.5),
    "bass": ("{style} massive sub bass drop with short tail", 2.0),
    "glitch": ("{style} short digital glitch stutter", 0.6),
}


def _beat_starts(script: dict, words: list[TimedWord]) -> list[float]:
    idx, starts = 0, []
    for b in script["beats"]:
        starts.append(words[min(idx, len(words) - 1)].start)
        idx += spoken_count(b["text"])
    return starts


def plan(script: dict, words: list[TimedWord]) -> dict:
    words = strip_tags(words)
    total = words[-1].end + 0.6
    starts = _beat_starts(script, words)
    twist = next((starts[i] for i, b in enumerate(script["beats"]) if i > 0 and TWIST.search(b["text"])), total * 0.6)
    a = script.get("audio") or {}
    genre, mood = a.get("genre", "deep house"), a.get("mood", "tense, sleek, modern")
    # section boundaries (seconds), every section >= 3s (API minimum-friendly)
    hook_end = max(3.0, starts[1] if len(starts) > 1 else 3.0)
    drop = max(hook_end + 3.0, twist)
    outro = max(drop + 3.0, total - 3.0)
    bounds = [("Hook", 0, hook_end, ["full beat and bass from the very first second", "no intro, no fade-in, no silence",
                                     "instant impact"]),
              ("Groove", hook_end, drop, ["steady full groove with drums and bass, clearly audible throughout",
                                          "uncluttered arrangement, no lead melody so a narrator sits on top",
                                          "consistent energy, subtle build at the end"]),
              ("Drop", drop, outro, ["big drop on the downbeat", "full energy", "heavy bass", "driving drums"]),
              ("Outro loop", outro, total + 0.4, ["resolves back into the opening groove", "seamless loop", "no ending, no fade-out"])]
    sections = []
    for name, s0, s1, local in bounds:
        dur = int(round((s1 - s0) * 1000))
        if dur < 3000 and sections:  # merge a short section into the previous one
            sections[-1]["duration_ms"] += dur
            continue
        sections.append({"section_name": name, "positive_local_styles": local, "negative_local_styles": [],
                         "duration_ms": max(3000, dur), "lines": []})
    return {"positive_global_styles": [genre, mood, "instrumental", "modern punchy production", *a.get("styles", [])][:9],
            "negative_global_styles": NEG, "sections": sections}


def make_music(el: ElevenLabs, script: dict, words: list[TimedWord], out: Path) -> tuple[Path | None, int]:
    p = plan(script, words)
    secs = sum(s["duration_ms"] for s in p["sections"]) / 1000
    try:
        data = el.music_plan(p)
        out.write_bytes(data)
        even_out(out)
        (out.with_suffix(".plan.json")).write_text(json.dumps(p, indent=2))
        print(f"music: composed {secs:.0f}s ({p['positive_global_styles'][0]}), sections {[s['section_name'] for s in p['sections']]}")
        return out, int(secs * COST["music_per_s"])
    except ElevenLabsError as e:
        print(f"music composition failed, library fallback: {str(e)[:200]}")
        return None, 0


def make_sfx(el: ElevenLabs, script: dict, words: list[TimedWord], gen: Path) -> tuple[dict, list[dict], int]:
    """Per-reel transition set in the script's sfx_style + 0-2 stingers on key beats. Returns (sfxFiles, cues, credits)."""
    a = script.get("audio") or {}
    style = a.get("sfx_style") or "digital cyber"
    files, spent = {}, 0
    for typ, (tmpl, dur) in SFX_SET.items():
        try:
            (gen / f"sfx-{typ}.mp3").write_bytes(el.sound_effect(tmpl.format(style=style), dur, prompt_influence=0.6))
            files[typ] = f"gen/sfx-{typ}.mp3"
            spent += COST["sfx"]
        except ElevenLabsError as e:
            print(f"sfx {typ} failed (library used): {str(e)[:120]}")
    cues = []
    starts = _beat_starts(script, strip_tags(words))
    for j, st in enumerate((a.get("stingers") or [])[:2]):
        b = st.get("beat", -1)
        if not (0 <= b < len(starts)) or not st.get("prompt"):
            continue
        try:
            (gen / f"stinger-{j}.mp3").write_bytes(el.sound_effect(re.sub(r"\s+", " ", st["prompt"])[:120], 1.5, prompt_influence=0.7))
            cues.append({"at": round(starts[b] + 0.05, 3), "type": "stinger", "src": f"gen/stinger-{j}.mp3", "volume": 0.7})
            spent += COST["sfx"]
        except ElevenLabsError as e:
            print(f"stinger failed: {str(e)[:120]}")
    return files, cues, spent


def preview_mix(voice: Path, music: Path, out: Path) -> Path:
    """Voice + music bed (ducked under the voice) for the Discord voice preview. Falls back to voice-only."""
    import shutil
    if not shutil.which("ffmpeg"):
        print("ffmpeg missing - preview without music")
        return voice
    try:
        _mix(voice, music, out)
        return out
    except subprocess.CalledProcessError as e:
        print(f"preview mix failed, voice-only preview: {e}")
        return voice


def _mix(voice: Path, music: Path, out: Path) -> None:
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", str(voice), "-i", str(music), "-filter_complex",
                    "[1:a]volume=0.45[m];[m][0:a]sidechaincompress=threshold=0.08:ratio=3:attack=30:release=400[d];"
                    "[0:a][d]amix=inputs=2:duration=first:normalize=0[o]", "-map", "[o]", "-b:a", "160k", str(out)], check=True)


def even_out(path: Path) -> None:
    """Even the music's loudness over time (lifts quiet sections) and normalise it; logs loudness per 5 s."""
    import shutil
    if not shutil.which("ffmpeg") or not path.exists():
        return
    tmp = path.with_name(path.stem + ".even.mp3")
    try:
        subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", str(path), "-af",
                        "dynaudnorm=f=250:g=15:p=0.9:m=8,loudnorm=I=-16:TP=-1.5:LRA=7", "-ar", "44100", "-b:a", "192k", str(tmp)],
                       check=True)
        tmp.replace(path)
        r = subprocess.run(["ffmpeg", "-i", str(path), "-af", "asetnsamples=220500,astats=metadata=1:reset=1,"
                            "ametadata=print:key=lavfi.astats.Overall.RMS_level", "-f", "null", "-"],
                           capture_output=True, text=True)
        levels = [round(float(x)) for x in re.findall(r"RMS_level=(-?[\d.]+)", r.stderr) if x not in ("-inf",)]
        print(f"music loudness per 5s (dB RMS): {levels}")
    except Exception as e:  # noqa: BLE001
        print(f"music even-out skipped: {e}")
