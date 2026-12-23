"""Two people talking (owner, 23 Dec 2026): each speaker's lines in their own ElevenLabs voice (profile `cast`), one take
per run of lines by the same speaker, joined with a short pause; the word timings run on across the joins.
Used by interview reels (make_reel.speak_cast) and Shortlist Discussions (pipeline/discussion.py)."""
from __future__ import annotations

import random
import subprocess
from pathlib import Path

from pipeline.elevenlabs_client import TimedWord, clean_for_tts

GAP = 0.35  # seconds of air between one speaker and the next


def seconds(path: Path) -> float:
    r = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(path)],
                       capture_output=True, text=True)
    try:
        return float(r.stdout.strip())
    except ValueError:
        return 0.0


def groups(turns: list[dict]) -> list[tuple[str, list[str]]]:
    """[(speaker, [texts])]: consecutive turns by the same speaker share one take."""
    out: list[tuple[str, list[str]]] = []
    for t in turns:
        sp = t.get("speaker") if t.get("speaker") in ("host", "guest") else "guest"
        if out and out[-1][0] == sp:
            out[-1][1].append(t["text"])
        else:
            out.append((sp, [t["text"]]))
    return out


def voice(el, turns: list[dict], cast: dict, style: dict, out_dir: Path, tweak=lambda t: t,
          gap: float | tuple = GAP, tempo: float = 1.0, seed: str = "") -> tuple[Path, list[TimedWord], int, list[dict]]:
    """Voice the turns. Returns (joined mp3, words, characters sent, [{speaker, start, end}] per take).
    tempo > 1 speeds each take up afterwards, pitch kept (ffmpeg atempo): eleven_v3 largely ignores its own speed
    setting (owner, 23 Dec 2026: "the speech needs to speed up a bit").
    gap = (low, high): each pause between speakers is drawn at random in that range, the same every time for the same
    seed (owner: "variate these pauses randomly in order to make the conversation sound natural")."""
    rng = random.Random(seed or "two-voice")
    pause = (lambda: round(rng.uniform(*gap), 2)) if isinstance(gap, (tuple, list)) else (lambda: gap)
    gaps: list[float] = []
    out_dir.mkdir(parents=True, exist_ok=True)
    parts, words, spans, offset, chars = [], [], [], 0.0, 0
    for k, (sp, texts) in enumerate(groups(turns)):
        text = tweak(clean_for_tts(" ".join(texts)))
        chars += len(text)
        audio, ws = el.tts_with_timestamps(text, cast[sp]["voice_id"], **style)
        part = out_dir / f"voice_part{k}.mp3"
        part.write_bytes(audio)
        if abs(tempo - 1.0) > 0.01:
            raw = out_dir / f"voice_part{k}_raw.mp3"
            part.replace(raw)
            subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", str(raw), "-af", f"atempo={tempo}", "-b:a", "128k",
                            str(part)], check=True)
            ws = [TimedWord(w.text, w.start / tempo, w.end / tempo) for w in ws]
        dur = seconds(part) or (ws[-1].end if ws else 0.0)
        words += [TimedWord(w.text, round(w.start + offset, 3), round(w.end + offset, 3)) for w in ws]
        spans.append({"speaker": sp, "start": round(offset, 3), "end": round(offset + dur, 3)})
        parts.append(part)
        gaps.append(pause())
        offset += dur + gaps[-1]
        print(f"voice: {sp} ({cast[sp].get('name', sp)}), {len(text)} characters, {dur:.1f}s")
    out = out_dir / "voice_joined.mp3"
    ins = sum((["-i", str(p)] for p in parts), [])
    chain = "".join(f"[{k}:a]aresample=44100,apad=pad_dur={gaps[k]}[a{k}];" for k in range(len(parts)))
    chain += "".join(f"[a{k}]" for k in range(len(parts))) + f"concat=n={len(parts)}:v=0:a=1[o]"
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", *ins, "-filter_complex", chain, "-map", "[o]", "-b:a", "128k", str(out)],
                   check=True)
    return out, words, chars, spans
