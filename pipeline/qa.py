"""Pre-publish QA: free, deterministic checks on a finished edit (script + EDL), run before the render.

It predicts the mistakes a viewer would notice and lists them on the video card in Discord, so they are seen before
publishing instead of after:
  - words on screen the narrator never says (a fallback headline "DIFC VS ADGM" while the line says "and")
  - plain text slides in the middle of the reel (nothing to look at)
  - visuals that fell back (logo not found -> photo or text; real shot -> AI image)
  - fewer than half real-world shots after fallbacks
  - numbers on screen that are not in the narration (a stat that disagrees with the voice)
Each check that finds a problem adds one plain-language note. No notes = nothing to look at.
"""
from __future__ import annotations

import re

STOP = {"the", "a", "an", "and", "or", "of", "to", "in", "on", "for", "is", "it", "vs", "&", "-", "at", "by", "with"}
REAL = {"screenshot", "website", "logo", "logovs", "cutout", "vs", "photo", "collage", "stat"}


def _words(text: str) -> list[str]:
    text = re.sub(r"\[[^\]]*\]", " ", text or "")
    return [w for w in re.findall(r"[a-z0-9%$.,']+", text.lower().replace("*", "")) if w.strip(".,'") not in STOP]


def _norm(w: str) -> str:
    return re.sub(r"[^a-z0-9%$]", "", w.lower())


def _num(w: str) -> str:
    return re.sub(r"[^0-9.]", "", w).rstrip(".")


UNITS = {w: i for i, w in enumerate("zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen "
                                     "fifteen sixteen seventeen eighteen nineteen".split())}
TENS = {w: 10 * i for i, w in enumerate("_ _ twenty thirty forty fifty sixty seventy eighty ninety".split()) if w != "_"}
SCALES = {"hundred": 100, "thousand": 1000, "million": 10**6, "billion": 10**9}


def spoken_numbers(text: str) -> set[str]:
    """Numbers written in words in the narration ("six thousand six hundred fifty" -> "6650")."""
    out, total, cur, active = set(), 0, 0, False
    for w in re.findall(r"[a-z]+", text.lower().replace("-", " ")) + ["."]:
        if w in UNITS or w in TENS:
            cur += UNITS.get(w, 0) + TENS.get(w, 0)
            active = True
        elif w in SCALES and active:
            if w == "hundred":
                cur *= 100
            else:
                total += cur * SCALES[w]
                cur = 0
        elif w == "and" and active:
            continue
        else:
            if active:
                out.add(str(total + cur))
            total, cur, active = 0, 0, False
    return out


def check(script: dict, edl: dict) -> list[str]:
    notes: list[str] = []
    beats = script.get("beats") or []
    spoken = {_norm(w) for w in _words(script.get("narration", ""))}
    spoken_nums = {_num(w) for w in spoken if _num(w)} | spoken_numbers(script.get("narration", ""))
    t = lambda s: f"{s.get('start', 0):.0f}s"  # noqa: E731

    for i, b in enumerate(beats):
        if b.get("_fallback"):
            notes.append(f"Beat {i + 1}: {b['_fallback']}.")

    for i, s in enumerate(edl.get("shots") or []):
        kind = s.get("type")
        if kind == "hook" and i > 0:
            if not s.get("src"):
                notes.append(f"{t(s)}: plain text slide with nothing behind it.")
            extra = [w for w in _words(s.get("text", "")) if _norm(w) and _norm(w) not in spoken]
            if extra:
                notes.append(f"{t(s)}: on-screen text \"{s.get('text', '')}\" has words the voice doesn't say: {', '.join(extra[:4])}.")
        if kind == "stat" and s.get("value") is not None:
            v = _num(str(s["value"]))
            if v and v not in spoken_nums and v.rstrip("0").rstrip(".") not in spoken_nums:
                notes.append(f"{t(s)}: the number on screen ({s.get('prefix', '')}{s['value']}{s.get('suffix', '')}) isn't said in the voiceover.")

    shots = [s for s in edl.get("shots") or [] if s.get("type") not in ("takeaway", "cover")]
    real = sum(1 for s in shots if s.get("type") in REAL or (s.get("type") == "video" and s.get("source")))
    if shots and real * 2 < len(shots):
        notes.append(f"Only {real} of {len(shots)} shots are real-world (rule: at least half).")
    return notes
