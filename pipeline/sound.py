"""Per-reel sound design: composed music timed to the voice + a custom SFX set + story stingers.

Music sections follow the edit: hook (instant impact) -> groove under the narration -> drop on the twist -> outro that
resolves into the opening groove (seamless loop). Falls back to the R2 library if a generation fails.
"""
from __future__ import annotations

import json
import re
import subprocess
from pathlib import Path

from pipeline import profile
from pipeline.build_edl import TWIST, spoken_count, strip_tags
from pipeline.elevenlabs_client import ElevenLabs, ElevenLabsError, TimedWord

COST = {"music_per_s": 7.5, "sfx": 100}

# Emotional profiles: the music follows the feeling of the finding, not just the pillar.
DARK = {"ominous", "tense", "melancholic", "eerie"}
PROFILES = {
    "ominous": {"genre": "dark synth", "bpm": "85-100 bpm",
                "hook": ["dark impact hit and deep drone from the very first second", "no silence"],
                "groove": ["slow menacing pulse", "dark pads", "heartbeat-like kick", "audible but restrained", "minor key"],
                "drop": ["dark swell", "distorted sub bass", "tension peaks", "no euphoric drop"],
                "outro": ["unresolved and haunting", "loops back into the opening drone"],
                "neg": ["upbeat", "happy", "euphoric", "major key", "dance party", "four-on-the-floor house beat", "bright synths"]},
    "tense": {"genre": "dark synth", "bpm": "100-115 bpm",
              "hook": ["sharp hit, ticking percussion from the first second"],
              "groove": ["nervous ticking pulse", "rising tension", "minor key", "steady and clearly audible"],
              "drop": ["tension snaps into heavy hits", "pounding drums", "urgent"],
              "outro": ["cuts back to the ticking pulse", "seamless loop"],
              "neg": ["happy", "euphoric", "major key", "relaxed", "dance party"]},
    "melancholic": {"genre": "cinematic tension", "bpm": "70-90 bpm",
                    "hook": ["soft but present piano-like synth and sub from the first second"],
                    "groove": ["sad, reflective minor chords", "slow pulse", "warm but bleak", "audible"],
                    "drop": ["emotional swell", "wide cinematic pads", "heavy low end"],
                    "outro": ["fades into the opening motif", "seamless loop"],
                    "neg": ["upbeat", "happy", "dance", "euphoric", "aggressive"]},
    "eerie": {"genre": "eerie ambient glitch", "bpm": "80-95 bpm",
              "hook": ["unsettling glitch hit and drone from the first second"],
              "groove": ["mysterious glitchy textures", "haunting minor motif", "subtle pulse", "clearly audible"],
              "drop": ["sinister reveal", "deep distorted bass", "glitch stutters"],
              "outro": ["dissolves back into the opening drone", "seamless loop"],
              "neg": ["upbeat", "happy", "euphoric", "major key", "dance party"]},
    "curious": {"genre": "tech house", "bpm": "115-122 bpm",
                "hook": ["clean groove from the first second"],
                "groove": ["curious playful plucks", "steady groove", "light and smart"],
                "drop": ["satisfying lift", "fuller groove"],
                "outro": ["resolves into the opening groove", "seamless loop"],
                "neg": ["dark", "aggressive", "sad"]},
    "hype": {"genre": "phonk", "bpm": "130-150 bpm",
             "hook": ["hard 808 hit from the first second"],
             "groove": ["aggressive driving beat", "punchy 808s", "high energy"],
             "drop": ["massive drop", "heavy 808s", "full energy"],
             "outro": ["slams back into the opening beat", "seamless loop"],
             "neg": ["sad", "slow", "ambient", "calm"]},
    "triumphant": {"genre": "deep house", "bpm": "120-124 bpm",
                   "hook": ["groove from the first second"],
                   "groove": ["uplifting warm chords", "rolling bassline", "steady groove"],
                   "drop": ["euphoric lift", "full energy"],
                   "outro": ["resolves into the opening groove", "seamless loop"],
                   "neg": ["dark", "sad", "aggressive"]},
}


_AUDIO = profile.load().get("audio") or {}
for _name, _over in (_AUDIO.get("music_profiles_override") or {}).items():  # per-channel tweaks / extra emotions
    PROFILES[_name] = {**PROFILES.get(_name, PROFILES["curious"]), **_over}


def profile_for(script: dict) -> str:
    """Emotional profile of a reel: the Writer's `audio.energy`, else the channel's pillar/keyword defaults."""
    a = script.get("audio") or {}
    if a.get("energy") in PROFILES:
        return a["energy"]
    text = (script.get("title", "") + " " + script.get("narration", "")).lower()
    by_pillar = _AUDIO.get("pillar_energy") or {}
    dark = _AUDIO.get("dark_energy", "ominous")
    if by_pillar.get(script.get("pillar")) in PROFILES and by_pillar[script["pillar"]] != dark:
        return by_pillar[script["pillar"]]
    if by_pillar.get(script.get("pillar")) == dark or any(w in text for w in _AUDIO.get("dark_keywords") or []):
        return dark
    return _AUDIO.get("default_energy", "curious")
NEG = ["vocals", "singing", "lyrics", "spoken word", "choir", "acoustic guitar", "cheesy", "slow fade-in intro",
       "silence", "long breakdown", "quiet sections"]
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
    card = (profile.load().get("look") or {}).get("takeaway_card", True)
    total = words[-1].end + 0.6 + (2.8 if script.get("takeaways") and card else 0)  # music runs under the takeaway card
    starts = _beat_starts(script, words)
    twist = next((starts[i] for i, b in enumerate(script["beats"]) if i > 0 and TWIST.search(b["text"])), total * 0.6)
    a = script.get("audio") or {}
    prof = PROFILES[profile_for(script)]
    genre = a.get("genre") or prof["genre"]
    if profile_for(script) in DARK and genre in ("deep house", "tech house", "phonk", "trap", "synthwave"):
        genre = prof["genre"]  # never a dance genre for a dark finding
    mood = a.get("mood") or profile_for(script)
    hook_end = max(3.0, starts[1] if len(starts) > 1 else 3.0)
    drop = max(hook_end + 3.0, twist)
    outro = max(drop + 3.0, total - 3.0)
    bounds = [("Hook", 0, hook_end, prof["hook"]), ("Groove", hook_end, drop, prof["groove"]),
              ("Twist", drop, outro, prof["drop"]), ("Outro loop", outro, total + 0.4, prof["outro"])]
    sections = []
    for name, s0, s1, local in bounds:
        dur = int(round((s1 - s0) * 1000))
        if dur < 3000 and sections:  # merge a short section into the previous one
            sections[-1]["duration_ms"] += dur
            continue
        sections.append({"section_name": name, "positive_local_styles": local, "negative_local_styles": [],
                         "duration_ms": max(3000, dur), "lines": []})
    return {"positive_global_styles": [genre, mood, prof["bpm"], "instrumental", "modern production", *a.get("styles", [])][:9],
            "negative_global_styles": NEG + prof["neg"], "sections": sections}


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
    style = a.get("sfx_style") or _AUDIO.get("default_sfx_style", "digital cyber")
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


def sticker_times(script: dict, words: list[TimedWord]) -> list[tuple[int, dict, float]]:
    """(beat index, sticker, start time) for every sticker, timed to its word in the real voiceover.
    Beat 0 (hook/cover) never gets stickers; list items are matched in order so each pops on its own word."""
    words = strip_tags(words)
    norm = lambda w: re.sub(r"[^a-z0-9]", "", w.lower())  # noqa: E731
    out, idx = [], 0
    for i, b in enumerate(script["beats"]):
        n = spoken_count(b["text"])
        span = words[idx: idx + n]
        pos = 0
        for st in (b.get("stickers") or [])[:3]:
            if i == 0 or not span:
                continue
            target = norm(st.get("word", ""))
            k = next((j for j in range(pos, len(span)) if target and target in norm(span[j].text)), None)
            if k is None:  # word not found after the previous item: anywhere in the beat, else the middle
                k = next((j for j, w in enumerate(span) if target and target in norm(w.text)), len(span) // 2)
            out.append((i, st, span[k].start))
            pos = k + 1
        idx += n
    return out
