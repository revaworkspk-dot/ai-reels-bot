"""Long-form explainer video (YouTube, 16:9) from a reviewed script file - decisions 269-272, 276-277.

The owner reviews and approves the script (longform/<channel>/<id>.json) first; this only turns it into a video:
  1. voice, chapter by chapter, in the channel's voice (Roman Urdu -> Urdu-script voice text, pipeline/urdu_voice.py)
  2. music composed per chapter (the story's mood, low under the voice) + one soft page-turn on each chapter card
  3. real pictures for every shot: photos (photo hunt, decision 272), real pages and news articles from the bot's own
     browser, Pixabay place footage (long form only, decision 270), satellite map fly-ins with a ring (decision 276);
     each shot falls back through its `or` list, then gives its time to the shot next to it. Abstract lines (no real
     thing to photograph) may ask for an AI editorial picture with `image` (decision 285; never a real person; real logos are laid on top with `logo`, never drawn)
  3b. the edit (decision 285): every shot starts on the word its `at` names; cards build line by line as the voice says
     each line, with real pictures beside them; `words` (big kinetic words) and `split` (two pictures side by side)
     break the pattern; pictures found once are kept with the voice so a re-run reuses them
  4. the props for the Remotion `Long` composition, the thumbnail props and the YouTube description

  python -m pipeline.longform build longform/shortlist/pilot.json [--reuse-voice <public base URL of an earlier run>]

Nothing is uploaded to YouTube: the owner watches the MP4 and uploads it by hand in YouTube Studio (decision 269).
"""
from __future__ import annotations

import argparse
import json
import os
import re
import shutil
import subprocess
import sys
import time
from pathlib import Path
from urllib.parse import urlparse

import requests

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from pipeline import profile  # noqa: E402

PUBLIC = ROOT / "render" / "public"
GEN = PUBLIC / "gen" / "long"
WORK = ROOT / "work" / "longform"
CARD_GAP = 3.4      # seconds of chapter card (music + page turn) before a chapter's voice
PAUSE = 0.7         # breath after each chapter
LEAD = 0.5          # silence before the first word
END_SLATE = 7.0
MAP_SECONDS = 6.5   # a map fly-in, then the photo, when the shot is long enough
SECOND_PHOTO = 11.0  # a photo shot longer than this gets a second picture (decision 182)
MOVES = ["in", "right", "out", "left", "up"]
CHAR_COST = 1.0     # ElevenLabs bills the voice per character
MUSIC_PER_S = 7.5


# ---------------------------------------------------------------- spec helpers (pure, tested)
def load(path: str | Path) -> dict:
    return json.loads(Path(path).read_text())


def chapter_text(ch: dict) -> str:
    return " ".join(b["text"].strip() for b in ch["beats"])


def estimate(spec: dict) -> dict:
    """Credits before anything is spent: voice characters + music seconds (at ~130 spoken words a minute)."""
    chars = sum(len(chapter_text(c)) for c in spec["chapters"])
    words = sum(len(chapter_text(c).split()) for c in spec["chapters"])
    secs = words / 130 * 60 + CARD_GAP * (len(spec["chapters"]) - 1) + END_SLATE
    return {"chars": chars, "words": words, "minutes": round(secs / 60, 1),
            "credits": int(chars * CHAR_COST + secs * MUSIC_PER_S + 100)}


def beat_spans(ch: dict, words: list[dict], t0: float, t_end: float) -> list[tuple[float, float]]:
    """Start/end of each beat on the video's clock, from the voice's word timings (one timed word per Roman token).
    Falls back to sharing by characters when the counts do not match."""
    counts = [len(b["text"].split()) for b in ch["beats"]]
    starts = []
    if len(words) == sum(counts):
        k = 0
        for c in counts:
            starts.append(t0 + (words[k]["start"] if k < len(words) else 0))
            k += c
    else:
        total = sum(len(b["text"]) for b in ch["beats"]) or 1
        dur, acc = (words[-1]["end"] if words else t_end - t0), 0
        for b in ch["beats"]:
            starts.append(t0 + dur * acc / total)
            acc += len(b["text"])
    starts[0] = min(starts[0], t0)
    return [(s, starts[i + 1] if i + 1 < len(starts) else t_end) for i, s in enumerate(starts)]


def split_span(a: float, b: float, n: int, cards: list[bool] | None = None) -> list[tuple[float, float]]:
    """n shots across a beat; a card gets a little more time than a picture (it has words to read)."""
    w = [1.25 if (cards and cards[i]) else 1.0 for i in range(n)]
    tot, out, t = sum(w), [], a
    for x in w:
        d = (b - a) * x / tot
        out.append((round(t, 3), round(t + d, 3)))
        t += d
    out[-1] = (out[-1][0], round(b, 3))
    return out


def timestamp(sec: float) -> str:
    sec = int(round(sec))
    return f"{sec // 3600}:{sec % 3600 // 60:02d}:{sec % 60:02d}" if sec >= 3600 else f"{sec // 60}:{sec % 60:02d}"


def description(spec: dict, chapter_starts: list[float], credits: list[str]) -> str:
    p = profile.load()
    site = (p.get("caption") or {}).get("footer") or "📱 WhatsApp / Call: +971 50 566 3645"
    lines = [spec.get("youtube_title") or spec["title"], "", spec.get("summary") or "", "", "Chapters:"]
    for i, (ch, t) in enumerate(zip(spec["chapters"], chapter_starts)):
        lines.append(f"{timestamp(0 if i == 0 else t)} {ch['title']}")
    lines += ["", "Free consultation with Shortlist:", site, "https://shortlist.ae", ""]
    if spec.get("guides"):
        lines += ["Full guides:"] + spec["guides"] + [""]
    lines += ["Sources:"] + [f"- {s}" for s in spec.get("sources") or []] + [""]
    if credits:
        lines += ["Pictures and footage:"] + [f"- {c}" for c in sorted(set(credits))] + [""]
    if spec.get("disclaimer"):
        lines += [spec["disclaimer"]]
    return "\n".join(x for x in lines if x is not None).replace("\n\n\n", "\n\n").strip() + "\n"


# ---------------------------------------------------------------- audio
def ffprobe_seconds(path: Path) -> float:
    r = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(path)],
                       capture_output=True, text=True)
    try:
        return float(r.stdout.strip())
    except ValueError:
        return 0.0


def voice_chapters(spec: dict, reuse: str = "") -> list[dict]:
    """[{mp3, words, seconds}] per chapter. reuse = public URL folder of an earlier run's ch<N>.mp3 / ch<N>.json."""
    WORK.mkdir(parents=True, exist_ok=True)
    out = []
    el = style = None
    for n, ch in enumerate(spec["chapters"]):
        mp3, wj = WORK / f"ch{n}.mp3", WORK / f"ch{n}.json"
        if reuse and not mp3.exists():
            a, w = requests.get(f"{reuse}/ch{n}.mp3", timeout=60), requests.get(f"{reuse}/ch{n}.json", timeout=60)
            if a.ok and w.ok and len(a.content) > 10000:
                mp3.write_bytes(a.content)
                wj.write_text(w.text)
                print(f"chapter {n}: voice reused from {reuse}")
        if not mp3.exists():
            if el is None:
                from pipeline.elevenlabs_client import ElevenLabs
                from pipeline import make_reel as MR
                el, style = ElevenLabs(), MR.VOICE_STYLES["default"]
            from pipeline import urdu_voice as UV
            text = chapter_text(ch)
            # a script file may carry its own voice (decision 293: the Roman Urdu pilot keeps the Urdu voice while
            # Shortlist reels are English again): "voice": {"voice_id": "...", "tts_language": "ur"}
            vo = spec.get("voice") or {}
            vid = vo.get("voice_id") or os.environ["ELEVENLABS_VOICE_ID"]
            if (vo.get("tts_language") or profile.load().get("tts_language")) == "ur":
                audio, words, sent = UV.speak(el, text, vid, style,
                                              profile.load().get("pronunciation_ur"), language="ur", display=text.split())
                (WORK / f"ch{n}_ur.txt").write_text(sent)
            else:
                audio, words = el.tts_with_timestamps(text, vid, **style)
            mp3.write_bytes(audio)
            wj.write_text(json.dumps([w.__dict__ for w in words], ensure_ascii=False))
            print(f"chapter {n}: voiced {len(text)} characters, {len(words)} words")
        words = json.loads(wj.read_text())
        out.append({"mp3": mp3, "words": words, "seconds": ffprobe_seconds(mp3) or (words[-1]["end"] if words else 0)})
    return out


def music_prompt(spec: dict, ch: dict, n: int) -> str:
    m = spec.get("music") or {}
    styles = ", ".join(m.get("styles") or ["warm piano", "soft strings"])
    mood = ch.get("mood") or m.get("mood") or "curious"
    return (f"Instrumental underscore for a calm, serious business explainer documentary (part {n + 1}). {mood} mood, "
            f"{m.get('genre', 'cinematic ambient')}, {styles}. Steady and understated, sits under a narrator, no vocals, "
            f"no big drops, no drums solo, gentle start and soft ending.")


def compose_music(spec: dict, spans: list[tuple[float, float]], total: float, reuse: str = "") -> tuple[Path | None, int]:
    """One composed piece per chapter, laid on the timeline with soft fades. Returns (music bed, credits)."""
    from pipeline.elevenlabs_client import ElevenLabs
    el, parts, spent = ElevenLabs(), [], 0
    for n, (a, b) in enumerate(spans):
        if n == len(spans) - 1:
            b = total  # the last piece plays under the end slate too
        secs = max(10.0, min(300.0, b - a + 1.5))
        out = WORK / f"music{n}.mp3"
        if reuse and not out.exists():  # the same voice keeps the same timeline, so its music still fits
            r = requests.get(f"{reuse}/music{n}.mp3", timeout=60)
            if r.ok and len(r.content) > 10000:
                out.write_bytes(r.content)
                print(f"music part {n}: reused")
        if not out.exists():
            try:
                out.write_bytes(el.music(music_prompt(spec, spec["chapters"][n], n), length_ms=int(secs * 1000)))
                spent += int(secs * MUSIC_PER_S)
                print(f"music part {n}: composed {secs:.0f}s")
            except Exception as e:  # noqa: BLE001
                print(f"music part {n}: composing failed ({e}) - this part has no music")
                continue
        parts.append((out, a, secs))
    if not parts:
        return None, spent
    bed = WORK / "music_bed.mp3"
    inputs, chains = [], []
    for k, (p, a, secs) in enumerate(parts):
        inputs += ["-i", str(p)]
        chains.append(f"[{k}:a]afade=t=in:d=1.2,afade=t=out:st={max(0.5, secs - 2.0):.2f}:d=2.0,"
                      f"adelay={int(a * 1000)}|{int(a * 1000)}[m{k}]")
    mix = "".join(f"[m{k}]" for k in range(len(parts))) + f"amix=inputs={len(parts)}:normalize=0,apad,atrim=0:{total:.2f}[o]"
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", *inputs, "-filter_complex", ";".join(chains + [mix]),
                    "-map", "[o]", "-ar", "44100", "-b:a", "192k", str(bed)], check=True)
    return bed, spent


def page_turn() -> tuple[Path | None, int]:
    out = WORK / "turn.mp3"
    if out.exists():
        return out, 0
    try:
        from pipeline.elevenlabs_client import ElevenLabs
        out.write_bytes(ElevenLabs().sound_effect("a single soft paper page turn, clean, subtle, close", 1.2))
        return out, 100
    except Exception as e:  # noqa: BLE001
        print(f"page-turn sound skipped: {e}")
        return None, 0


def mix_audio(chapters: list[dict], starts: list[float], music: Path | None, cues: list[tuple[Path, float, float]],
              total: float, out: Path) -> None:
    """Voice on the timeline, music ducked under it, sound cues (page turns, whooshes, pops) at their times, loudness for
    YouTube (-14 LUFS). A cue is (file, seconds, volume)."""
    inputs, chains, labels = [], [], []
    for k, (c, a) in enumerate(zip(chapters, starts)):
        inputs += ["-i", str(c["mp3"])]
        chains.append(f"[{k}:a]aresample=44100,adelay={int(a * 1000)}|{int(a * 1000)}[v{k}]")
        labels.append(f"[v{k}]")
    n = len(chapters)
    chains.append("".join(labels) + f"amix=inputs={n}:normalize=0,apad,atrim=0:{total:.2f},asplit=2[voice][key]")
    last = "[voice]"
    idx = n
    if music:
        inputs += ["-i", str(music)]
        chains.append(f"[{idx}:a]aresample=44100,volume=0.30[mb]")
        chains.append("[mb][key]sidechaincompress=threshold=0.05:ratio=4:attack=40:release=600[md]")
        chains.append(f"{last}[md]amix=inputs=2:normalize=0[vm]")
        last, idx = "[vm]", idx + 1
    else:
        chains.append("[key]anullsink")
    files = sorted({str(f) for f, _, _ in cues})
    parts = []
    for fi, f in enumerate(files):
        mine = [(at, vol) for g, at, vol in cues if str(g) == f]
        inputs += ["-i", f]
        sp = "".join(f"[c{fi}_{j}]" for j in range(len(mine)))
        chains.append(f"[{idx}:a]aresample=44100,asplit={len(mine)}{sp}" if len(mine) > 1 else f"[{idx}:a]aresample=44100,anull{sp}")
        for j, (at, vol) in enumerate(mine):
            chains.append(f"[c{fi}_{j}]volume={vol:.2f},adelay={int(at * 1000)}|{int(at * 1000)}[e{fi}_{j}]")
            parts.append(f"[e{fi}_{j}]")
        idx += 1
    if parts:
        chains.append(last + "".join(parts) + f"amix=inputs={len(parts) + 1}:normalize=0[vt]")
        last = "[vt]"
    chains.append(f"{last}atrim=0:{total:.2f},loudnorm=I=-14:TP=-1.5:LRA=11[o]")
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", *inputs, "-filter_complex", ";".join(chains), "-map", "[o]",
                    "-ar", "44100", "-b:a", "192k", str(out)], check=True)


SFX = {"glitch": ("a short digital glitch stutter transition, crisp data burst, modern, no music", 0.5),
       "whoosh": ("a soft, short air whoosh transition, subtle, clean, no music", 0.7),
       "pop": ("a soft, clean pop, like a small card appearing, subtle, no music", 0.5),
       "tick": ("a single soft, short UI tick, like one line being checked off, dry, subtle, no music", 0.5),
       "hit": ("a short deep cinematic impact hit with a quick tail, punchy, modern documentary, no music", 0.9)}


def sound_set(reuse: str = "") -> tuple[dict[str, Path], int]:
    """The video's whoosh and pop (made once, kept with the voice so a re-run reuses them)."""
    out, spent = {}, 0
    for name, (prompt, secs) in SFX.items():
        f = WORK / f"sfx-{name}.mp3"
        if reuse and not f.exists():
            r = requests.get(f"{reuse}/sfx-{name}.mp3", timeout=60)
            if r.ok and len(r.content) > 1000:
                f.write_bytes(r.content)
        if not f.exists():
            try:
                from pipeline.elevenlabs_client import ElevenLabs
                f.write_bytes(ElevenLabs().sound_effect(prompt, secs, prompt_influence=0.6))
                spent += 100
            except Exception as e:  # noqa: BLE001
                print(f"sound '{name}' skipped: {e}")
                continue
        out[name] = f
    return out, spent


def sound_cues(shots: list[dict], pops: list[dict], turn: Path | None, sfx: dict[str, Path],
               turn_at: list[float]) -> list[tuple[Path, float, float]]:
    """Page turns on chapter pages; a quiet whoosh into maps and on every third picture cut; a pop under each sticker or
    callout (house rule: effects stay under the voice)."""
    cues = [(turn, a, 0.5) for a in turn_at] if turn else []
    if "glitch" in sfx:
        cues += [(sfx["glitch"], s["start"], 0.35) for s in shots if s.get("cut") == "glitch"]
    if "whoosh" in sfx:
        n = 0
        for i, s in enumerate(shots[1:], 1):
            if s.get("cut") == "glitch":
                continue
            if s["type"] == "map" or (s["type"] in ("photo", "video") and shots[i - 1]["type"] in ("photo", "video", "map")
                                      and (n := n + 1) % 3 == 0):
                cues.append((sfx["whoosh"], max(0.0, s["start"] - 0.15), 0.22))
    if "pop" in sfx:
        cues += [(sfx["pop"], q["at"], 0.4) for q in pops]
    if "tick" in sfx:  # one quiet tick as each line of a card lands
        cues += [(sfx["tick"], t, 0.22) for s in shots if s["type"] == "card" for t in (s.get("reveal") or [])]
    if "hit" in sfx:   # the big-words shots land with a hit
        cues += [(sfx["hit"], s["start"], 0.3) for s in shots if s["type"] == "words"]
    return cues


GLITCH_EVERY = 4


def mark_cuts(shots: list[dict]) -> int:
    """Glitch cuts (owner, 22 Dec: "flashy glitch transition"): into every chapter page and on every 4th cut between two
    pictures (never into a card, page, map or the end); the rest stay hard cuts, maps keep their push-in."""
    n = glitches = 0
    for i, s in enumerate(shots[1:], 1):
        prev = shots[i - 1]["type"]
        if s["type"] == "chapter":
            s["cut"] = "glitch"
        elif s["type"] in ("photo", "video") and prev in ("photo", "video", "map", "card", "words", "split"):
            n += 1
            if n % GLITCH_EVERY == 0:
                s["cut"] = "glitch"
        glitches += s.get("cut") == "glitch"
    return glitches


def word_time(words: list[dict], a: float, z: float, at: str) -> float | None:
    """When the beat (a..z) first says `at` (a word or the start of a phrase)."""
    want = [re.sub(r"[^a-z0-9]", "", w.lower()) for w in str(at).split()]
    if not want or not want[0]:
        return None
    inside = [w for w in words if a - 0.05 <= w["start"] < z]
    for i, w in enumerate(inside):
        got = [re.sub(r"[^a-z0-9]", "", x["text"].lower()) for x in inside[i:i + len(want)]]
        if len(got) == len(want) and all(g.startswith(h) for g, h in zip(got, want)):
            return w["start"]
    return None


def norm(w: str) -> str:
    return re.sub(r"[^a-z0-9]", "", str(w).lower())


def anchor_spans(a: float, z: float, ats: list[str | None], words: list[dict], min_len: float = 1.6) -> list[tuple[float, float]]:
    """Decision 285 (owner: "speech does not match what's playing"): a shot starts when its `at` word is spoken. Shots
    with no `at` (or a word that is not heard, or one that would leave under a second) share the time between the
    anchored ones evenly."""
    n = len(ats)
    t: list[float | None] = [None] * n
    if n:
        t[0] = a
    last = a
    for i in range(1, n):
        got = word_time(words, last, z, ats[i]) if ats[i] else None
        if got is not None and got - last >= min_len and z - got >= min_len:
            t[i] = last = got
    i = 0
    while i < n:  # fill the gaps evenly
        if t[i] is None:
            j = i
            while j < n and t[j] is None:
                j += 1
            lo, hi = t[i - 1], (t[j] if j < n else z)
            for k in range(i, j):
                t[k] = lo + (hi - lo) * (k - i + 1) / (j - i + 1)
            i = j
        else:
            i += 1
    return [(round(t[i], 3), round(t[i + 1] if i + 1 < n else z, 3)) for i in range(n)]


def card_items(card: dict) -> list[str]:
    if card.get("type") == "compare":
        return [" ".join(r) for r in card.get("rows") or []]
    return list(card.get("items") or [])


STOPWORDS = {"aur", "ke", "ka", "ki", "se", "mein", "par", "ko", "hai", "hain", "ya", "to", "yeh", "har", "ek", "the", "of"}


def card_reveals(card: dict, words: list[dict], a: float, z: float) -> list[float]:
    """When each line of a card appears: on the word the card's `on` list names for it, else on the first of the line's
    own words the voice says (in order), else spread evenly. Never before 0.3 s into the shot, never in its last 0.8 s."""
    items = card_items(card)
    n = len(items)
    if not n:
        return []
    on = list(card.get("on") or [])
    t: list[float | None] = []
    last = a
    for i, it in enumerate(items):
        got = None
        if i < len(on) and on[i]:
            got = word_time(words, last, z, on[i])
        elif not on:
            for w in str(it).split():
                if len(norm(w)) > 3 and norm(w) not in STOPWORDS:
                    got = word_time(words, last, z, w)
                    if got is not None:
                        break
        if got is not None and got < z - 0.8:
            last = got
            t.append(max(a + 0.3, got - 0.12))
        else:
            t.append(None)
    i = 0
    while i < n:  # lines nobody says: evenly between their neighbours
        if t[i] is not None:
            i += 1
            continue
        j = i
        while j < n and t[j] is None:
            j += 1
        lo = t[i - 1] if i else a + 0.3
        hi = t[j] if j < n else max(lo, z - max(1.0, (z - a) * 0.25))
        first, steps = (1 if i else 0), (j - i) + (1 if i else 0) + (1 if j < n else 0) - 1
        for k in range(i, j):
            t[k] = lo + (hi - lo) * (k - i + first) / max(1, steps)
        i = j
    out, prev = [], a
    for x in t:
        x = min(max(x, prev + (0.25 if out else 0.0)), z - 0.3)
        out.append(round(x, 3))
        prev = x
    return out


def word_reveals(lines: list[str], words: list[dict], a: float, z: float) -> list[float]:
    """Kinetic words: each on-screen word lands when the voice says it (same word), else evenly over the first 60%."""
    toks = [w for ln in lines for w in ln.split()]
    n, out, last = len(toks), [], a
    for k, w in enumerate(toks):
        got = word_time(words, last, z, w.replace("*", "")) if len(norm(w)) > 1 else None
        if got is not None and got < z - 0.4:
            last = got
            out.append(round(max(a, got - 0.08), 3))
        else:
            out.append(None)
    for k in range(n):
        if out[k] is None:
            prev = out[k - 1] if k else a
            nxt = next((x for x in out[k + 1:] if x is not None), None)
            out[k] = round(prev + (min(0.3, (nxt - prev) / 2) if nxt is not None else min(0.3, (z - a) * 0.6 / n)) if k else a, 3)
    if out and out[0] > a + 0.3:  # the shot opened before its first word is said (a picture before it was not found): no empty screen
        out[0] = round(a + 0.1, 3)
    return out


def dress(shot: dict, words: list[dict]) -> None:
    """The moments inside a shot when something new appears (`reveal`), all on the video's clock."""
    a, z = shot["start"], shot["end"]
    if shot["type"] == "card":
        rv = card_reveals(shot["card"], words, a, z)
        if rv:
            shot["reveal"] = rv
        side = shot.get("side") or []
        for i, pic in enumerate(side):
            if len(side) == len(rv):
                pic["at"] = a if i == 0 else rv[i]
            else:
                pic["at"] = round(a + (z - a) * i / len(side), 3)
    elif shot["type"] == "words":
        shot["wordAt"] = word_reveals(shot["lines"], words, a, z)
        shot["reveal"] = sorted(set(shot["wordAt"]))[1:]
    elif shot["type"] == "split":
        second = word_time(words, a, z, shot["halves"][1].get("at") or "") if len(shot.get("halves") or []) > 1 else None
        if second is None or second - a < 0.6 or z - second < 0.6:
            second = a + min(2.0, (z - a) * 0.45)
        shot["halves"][1]["at"] = round(second, 3)
        shot["halves"][0]["at"] = a
        shot["reveal"] = [round(second, 3)]
    elif shot["type"] == "page" and shot.get("highlight"):
        shot["reveal"] = [round(min(a + 1.1, z - 0.5), 3)]


def pace(shots: list[dict], finder) -> list[str]:
    """No still holds longer than MAX_PHOTO and no clip longer than MAX_VIDEO (decision 283). A long photo is split: the
    next parts get other real photos of the same subject (up to EXTRA_PHOTOS a video), else a close-up into another part
    of the same photo. A long clip continues further into the same footage (never loops), then a photo of its subject."""
    import math
    out, extra, budget = [], [], [EXTRA_PHOTOS]
    for s in shots:
        dur = s["end"] - s["start"]
        if s["type"] == "photo" and dur > MAX_PHOTO + 0.4:
            k = math.ceil(dur / MAX_PHOTO)
            step = dur / k
            s["end"] = round(s["start"] + step, 3)
            for j in range(1, k):
                part = {k2: v for k2, v in s.items() if k2 not in ("flags", "label", "title", "map")}
                part.update({"start": round(s["start"] + j * step, 3), "end": round(s["start"] + (j + 1) * step, 3)})
                got = finder.one({"photo": s["query"]}, s.get("line", "")) if s.get("query") and budget[0] > 0 else None
                if got:
                    budget[0] -= 1
                    part.update(got)
                    part["move"] = MOVES[(MOVES.index(s.get("move", "in")) + j) % len(MOVES)] if s.get("move") in MOVES else "in"
                else:
                    part.update({"move": "detail", "focusX": (30, 70)[j % 2]})
                extra.append(part)
        elif s["type"] == "video" and dur > MAX_VIDEO + 0.4:
            k = math.ceil(dur / MAX_VIDEO)
            step = dur / k
            clip, rate = s.get("videoSeconds") or 0, s.get("rate", 1)
            s["end"] = round(s["start"] + step, 3)
            for j in range(1, k):
                part = {k2: v for k2, v in s.items() if k2 not in ("flags", "label", "title")}
                part.update({"start": round(s["start"] + j * step, 3), "end": round(s["start"] + (j + 1) * step, 3)})
                offset = j * step * rate
                if j % 2:
                    part["punch"] = 1.22  # a jump-cut closer: the same footage reads as a new shot
                if clip and offset + step * rate <= clip - 0.2:
                    part["from"] = round(offset, 2)
                else:
                    got = finder.one({"photo": s.get("vquery", "")}, s.get("line", "")) if s.get("vquery") and budget[0] > 0 else None
                    if got:
                        budget[0] -= 1
                        part = {**{k2: v for k2, v in part.items() if k2 not in ("from", "rate", "videoSeconds", "punch")}, **got, "move": "in"}
                    else:
                        part["from"] = round((offset % max(0.1, clip - step * rate)) if clip > step * rate else 0, 2)
                extra.append(part)
    shots.extend(extra)
    shots.sort(key=lambda x: x["start"])
    pics = [s["end"] - s["start"] for s in shots if s["type"] in ("photo", "video")]
    out.append(f"pace: {len(shots)} shots, pictures average {sum(pics) / max(1, len(pics)):.1f}s, "
               f"{EXTRA_PHOTOS - budget[0]} extra photos")
    return out


def make_pops(plan: list[tuple[float, dict]], shots: list[dict]) -> tuple[list[dict], list[str], int]:
    """Stickers (verified cut-outs: library first, then free search, then one AI picture - real_assets.sticker) and number
    callouts, on photo, video or map shots only, never over a card, page or chapter page, never two at once."""
    from pipeline import real_assets as R
    pops, notes, spent, side = [], [], 0, 0
    el = None
    for at, pop in sorted(plan, key=lambda x: x[0]):
        on = next((s for s in shots if s["start"] <= at < s["end"]), None)
        what = pop.get("sticker") or pop.get("callout")
        if not on or on["type"] not in ("photo", "video", "map"):
            notes.append(f"pop '{what}' at {at:.0f}s left out (on a {on['type'] if on else 'gap'})")
            continue
        if pops and at < pops[-1]["at"] + pops[-1]["dur"] + 0.3:
            notes.append(f"pop '{what}' at {at:.0f}s left out (too close to the last one)")
            continue
        # a pop is an overlay: it carries on over the next pictures (photo, clip or map), stopping only at a card, page
        # or chapter page (the fast pace means a cut often comes within a second of the word)
        until = on["end"]
        for s in sorted(shots, key=lambda x: x["start"]):
            if s["start"] >= until - 0.01 and s["start"] < at + POP_SECONDS:
                if s["type"] not in ("photo", "video", "map"):
                    break
                until = s["end"]
        dur = round(min(POP_SECONDS, until - at), 2)
        if dur < 1.2:
            notes.append(f"pop '{what}' at {at:.0f}s left out (a card or page comes next)")
            continue
        q = {"at": round(at, 3), "dur": dur, "side": ("right", "left")[side % 2]}
        if pop.get("sticker"):
            if el is None:
                try:
                    from pipeline.elevenlabs_client import ElevenLabs
                    el = ElevenLabs()
                except Exception:  # noqa: BLE001
                    el = False
            got = R.sticker(pop["sticker"], GEN / f"sticker{len(pops):02d}", el or None)
            spent += (got or {}).get("credits", 0)
            if not got or not got.get("src"):
                notes.append(f"sticker '{pop['sticker']}': no clean cut-out - left out")
                continue
            q["src"] = f"gen/long/{got['src']}"
        else:
            q.update({"text": str(pop["callout"])[:14], **({"label": str(pop["label"])[:60]} if pop.get("label") else {})})
        pops.append(q)
        side += 1
        notes.append(f"pop '{what}' at {at:.1f}s on a {on['type']} ({q['side']})")
    return pops, notes, spent


# ---------------------------------------------------------------- pictures
MIN_W, MIN_RATIO, PHOTO_TRIES = 1600, 1.3, 4
IMAGE_FLOOR = 20000  # never spend the account's last credits on pictures: the reels need them for voice
IMAGE_STYLE = (" Photographed as documentary editorial photography for a financial newspaper: natural light, true-to-life colour, "
               "calm and restrained, shallow depth of field, the subject in sharp focus. A wide horizontal 16:9 frame. Every paper, "
               "screen and sign in the picture is blank, closed or turned away from the camera: no readable writing, no drawn logos (a real logo is laid on top by the edit), no "
               "flags or emblems. People are shown as the shot needs - faces, side views or backs, never all the same way: "
               "invented, ordinary-looking people (never a real or famous person), South Asian or Dubai's mixed residents, dressed "
               "for the scene and going about it naturally rather than posing for the camera.")
# retention (owner, 22 Dec: "the clips are a drag ... can not look like a boring presentation", decision 283)
MAX_PHOTO, MAX_VIDEO, VIDEO_RATE, EXTRA_PHOTOS = 5.5, 5.0, 1.2, 45
POP_SECONDS = 2.6


def big_enough(path: Path) -> tuple[bool, str]:
    """Long form shows every photo full-bleed at 1920x1080 (decision 271), so it must be landscape and wide enough not
    to be blown up: at least 1600 px wide and 1.3:1 (owner, 22 Dec: "why are the landscape images blown up")."""
    try:
        from PIL import Image
        w, h = Image.open(path).size
    except Exception as e:  # noqa: BLE001
        return False, f"unreadable: {e}"
    if w < MIN_W:
        return False, f"{w}x{h}, under {MIN_W} px wide"
    if w / max(1, h) < MIN_RATIO:
        return False, f"{w}x{h}, upright or square"
    return True, f"{w}x{h}"


class Finder:
    """Real pictures for the shots. Every file lands in render/public/gen/long/ and is named in the shot as gen/long/<f>."""

    def __init__(self, reuse: str = ""):
        from playwright.sync_api import sync_playwright
        self._pw = sync_playwright().start()
        exe = os.environ.get("PW_CHROMIUM")
        self.browser = self._pw.chromium.launch(**({"executable_path": exe} if exe else {}))
        self.used: set = set()
        self.credits: list[str] = []
        self.n = 0
        self.spent = 0
        self.el = None
        self.left = None
        self.hashes: set[str] = set()
        self.asked: dict[str, int] = {}
        self.logos: dict[str, dict | None] = {}
        # pictures found by an earlier run are kept with its voice (pics.json + pic-<key>.<ext>): a re-run of the same
        # script reuses them - no new search, no new AI picture (owner, 22 Dec: "use what we already have generated")
        self.reuse, self.old, self.index = reuse.rstrip("/"), {}, {}
        if self.reuse:
            try:
                r = requests.get(f"{self.reuse}/pics.json", timeout=30)
                self.old = r.json() if r.ok else {}
            except Exception:  # noqa: BLE001
                self.old = {}
            print(f"pictures kept by the earlier run: {len(self.old)}")

    @staticmethod
    def key(kind: str, query: str) -> str:
        import hashlib
        return hashlib.sha1(f"{kind}|{query.strip().lower()}".encode()).hexdigest()[:12]

    def nth(self, query: str) -> str:
        """The same search asked again in one video (a long shot's second photo) is its own entry: 'query #2'."""
        self.asked[query] = self.asked.get(query, 0) + 1
        return query if self.asked[query] == 1 else f"{query} #{self.asked[query]}"

    def _cached(self, kind: str, query: str) -> dict | None:
        rec = self.old.get(self.key(kind, query))
        if not rec:
            return None
        try:
            r = requests.get(f"{self.reuse}/{rec['file']}", timeout=60)
        except requests.RequestException:
            return None
        if not r.ok or len(r.content) < 5000:
            return None
        out = self._out(kind).with_suffix(Path(rec["file"]).suffix)
        out.write_bytes(r.content)
        if not self._fresh(out):
            return None
        if rec.get("source"):
            self.credits.append(rec["source"])
        self.used.update(rec.get("used") or [])
        self._remember(kind, query, out, rec.get("source", ""), rec.get("used") or [], bool(rec.get("ai")))
        print(f"  = kept from the earlier run: {query[:60]}")
        return {"type": "photo", "src": f"gen/long/{out.name}", **({"ai": True} if rec.get("ai") else {})}

    def _fresh(self, f: Path) -> bool:
        """Never the same picture twice in a video (two searches can end on the same file)."""
        import hashlib
        h = hashlib.md5(f.read_bytes()).hexdigest()
        if h in self.hashes:
            return False
        self.hashes.add(h)
        return True

    def _remember(self, kind: str, query: str, f: Path, source: str, used: list, ai: bool = False) -> None:
        name = f"pic-{self.key(kind, query)}{f.suffix}"
        shutil.copyfile(f, WORK / name)
        self.index[self.key(kind, query)] = {"file": name, "source": source, "used": [u for u in used if isinstance(u, str)][:6],
                                             "query": query[:120], **({"ai": True} if ai else {})}
        (WORK / "pics.json").write_text(json.dumps(self.index, ensure_ascii=False, indent=1))

    def _make(self, prompt: str) -> tuple[bytes, str]:
        """One AI picture. A busy image service (a time-out or a 5xx answer - run 51098566669 lost 19 pictures that way) is
        waited out and asked again, twice; a refused or failed picture is not asked again."""
        for go in (1, 2, 3):
            try:
                return self.el.image(prompt + IMAGE_STYLE, aspect_ratio="16:9")
            except Exception as e:  # noqa: BLE001
                busy = "timed out" in str(e) or "-> 5" in str(e)
                if not busy or go == 3:
                    raise
                print(f"  image service busy ({str(e)[:70]}) - waiting {60 * go}s, attempt {go + 1} of 3")
                time.sleep(60 * go)

    def image(self, prompt: str, line: str) -> dict | None:
        """An AI editorial picture for an abstract line (decision 285): 16:9, invented people only (faces allowed, never a real person), no readable writing; Claude
        looks at it and one faulty picture is made again."""
        from pipeline.elevenlabs_client import ElevenLabs, IMAGE_CREDITS
        from pipeline import images
        if self.el is None:
            self.el = ElevenLabs()
            try:  # a paid picture only while the account can afford the whole set (a guard, not thrift)
                sub = self.el.subscription()
                self.left = int(sub.get("character_limit", 0)) - int(sub.get("character_count", 0))
                print(f"  ElevenLabs credits left before AI pictures: {self.left:,}")
            except Exception:  # noqa: BLE001
                self.left = None
        if self.left is not None and self.left - self.spent < IMAGE_FLOOR:
            print(f"  AI picture left out: under {IMAGE_FLOOR:,} credits would remain")
            return None
        out = None
        for attempt in (1, 2):
            data, mime = self._make(prompt)
            self.spent += IMAGE_CREDITS
            out = images.write(data, self._out("image").with_suffix(".png" if "png" in mime else ".jpg"))
            try:
                from PIL import Image
                w, h = Image.open(out).size
                if w / max(1, h) < 1.5:  # not wide: cut the middle 16:9
                    nh = int(w * 9 / 16)
                    Image.open(out).crop((0, (h - nh) // 2, w, (h - nh) // 2 + nh)).save(out)
            except Exception:  # noqa: BLE001
                pass
            if attempt == 2 or os.environ.get("IMAGE_CHECK", "1") == "0":
                break
            try:
                from pipeline import vision
                ok, what = vision.check_ai_image(out, prompt, line)
            except Exception as e:  # noqa: BLE001
                print(f"  AI picture check unavailable ({str(e)[:100]}) - kept")
                break
            print(f"  AI picture check: {'OK' if ok else 'FAULTY - one new attempt'} - {what}")
            if ok:
                break
        return {"type": "photo", "src": f"gen/long/{out.name}", "ai": True} if out else None

    def close(self):
        try:
            self.browser.close()
            self._pw.stop()
        except Exception:  # noqa: BLE001
            pass

    def _out(self, kind: str) -> Path:
        self.n += 1
        return GEN / f"{kind}{self.n:03d}"

    def _keep(self, res: dict | None, out: Path) -> str | None:
        if not res or not res.get("src"):
            return None
        f = out.parent / res["src"]
        if not f.exists():
            return None
        if res.get("source"):
            self.credits.append(str(res["source"])[:160])
        return f"gen/long/{f.name}"

    def one(self, s: dict, line: str) -> dict | None:
        from pipeline import real_assets as R
        from pipeline import stock_place as SP
        from pipeline import photo_hunt as PH
        try:
            if "image" in s:
                got = self._cached("image", s["image"]) or self.image(s["image"], line)
                if got and not self.key("image", s["image"]) in self.index:
                    self._remember("image", s["image"], GEN / Path(got["src"]).name, "", [], True)
                return got
            if "photo" in s:
                name = self.nth(s["photo"])
                got = self._cached("photo", name)
                if got:
                    return got
                for _ in range(PHOTO_TRIES):  # a photo too small or upright for a full 16:9 frame: the next one
                    out, had, before = self._out("photo"), len(self.credits), set(self.used)
                    src = self._keep(R.real_photo(s["photo"], s.get("domain", ""), out, cut=False, used=self.used, line=line,
                                                     wide=(MIN_W, MIN_RATIO)), out)
                    if not src:
                        return None
                    ok, why = big_enough(GEN / Path(src).name)
                    if ok and not self._fresh(GEN / Path(src).name):
                        ok, why = False, "already in this video"
                    if ok:
                        self._remember("photo", name, GEN / Path(src).name, self.credits[-1] if len(self.credits) > had else "",
                                       sorted(str(u) for u in self.used - before))
                        return {"type": "photo", "src": src}
                    print(f"  photo not usable ({why}) - looking for another")
                    del self.credits[had:]
                return None
            if "video" in s or "stock" in s:
                # `video` = footage of a named place; `stock` = footage of a subject or action ("handshake business deal",
                # "container ship cranes": the first word must be among the clip's tags, Claude checks it against the line) -
                # owner, 22 Dec: "we are relying a lot on stock that is skylines ... prompt in other kind of more relevant stock"
                q = s.get("video") or s["stock"]
                out = self._out("video")
                res = SP.place_video(q, out, line, long_form=True)
                src = self._keep(res, out)
                return ({"type": "video", "src": src, "videoSeconds": ffprobe_seconds(GEN / Path(src).name), "rate": VIDEO_RATE,
                         "vquery": q} if src else None)
            if "page" in s:
                out = self._out("page")
                res = R.website(s["page"], s.get("highlight") or "", out, self.browser)
                src = self._keep(res, out)
                return {"type": "page", "src": src, "highlight": (res or {}).get("highlight"),
                        "host": urlparse(s["page"]).netloc.replace("www.", "")} if src else None
            if "article" in s:
                out = self._out("article")
                res = PH.press_page(s["article"], line, out, self.browser, self.used)
                src = self._keep(res, out)
                return {"type": "page", "src": src, "host": urlparse((res or {}).get("url", "")).netloc.replace("www.", "")} if src else None
        except Exception as e:  # noqa: BLE001
            print(f"  shot failed ({type(e).__name__}: {e})")
        return None

    def find(self, s: dict, line: str) -> dict | None:
        """The shot's picture, plus the real logo of the body it names (`logo`, owner 22 Dec: "we should use them without
        hesitation") as a card laid over the shot - found by the reels' logo finder, never drawn by the image model."""
        got = self._find(s, line)
        if got and s.get("logo") and got["type"] != "page":
            names = [str(n) for n in (s["logo"] if isinstance(s["logo"], list) else [s["logo"]])]  # a list = other names to try
            name = names[0]
            if name not in self.logos:
                self.logos[name] = None
                from pipeline import logo_overlay
                kept = [f for n in names for f in sorted((ROOT / "brand" / profile.load()["id"] / "logos").glob(logo_overlay.slug(n) + ".*"))
                        if f.suffix.lower() in (".svg", ".png")]
                if kept:  # a mark kept in the repo (the finder cannot get it, or its full logo carries a state emblem)
                    shutil.copyfile(kept[0], GEN / f"logo_{kept[0].name}")
                    self.logos[name] = {"src": f"gen/long/logo_{kept[0].name}", "name": name}
                for n in ([] if kept else names):
                    try:
                        from pipeline import logo_overlay
                        b = logo_overlay.badge_for(n, GEN, s.get("domain", ""))
                    except Exception as e:  # noqa: BLE001 - a logo never stops the build
                        print(f"  logo {n}: {type(e).__name__}: {str(e)[:120]}")
                        b = None
                    if b and (GEN / Path(b["src"]).name).exists():
                        self.logos[name] = {"src": f"gen/long/{Path(b['src']).name}", "name": name}  # GEN is public/gen/long
                        break
                print(f"  {'✓' if self.logos[name] else '✗'} logo: {name}")
                if not self.logos[name] and s.get("plate"):  # no usable logo (an emblem, a walled site): its name as a plate
                    self.logos[name] = {"name": name, "plate": str(s["plate"])[:48]}
            if self.logos[name]:
                got["logo"] = dict(self.logos[name])
        return got

    def _find(self, s: dict, line: str) -> dict | None:
        if "card" in s:
            got = {"type": "card", "card": {k: v for k, v in s["card"].items() if k != "side"}}
            side = [x for x in (self.find(q, line) for q in s["card"].get("side") or []) if x and x["type"] == "photo"]
            if side:
                got["side"] = [{"src": x["src"], **({"ai": True} if x.get("ai") else {})} for x in side]
            return got
        if "words" in s:
            return {"type": "words", "lines": list(s["words"]), "bg": s.get("bg", "ink"), **({"kicker": s["kicker"]} if s.get("kicker") else {})}
        if "split" in s:
            halves = []
            for h in s["split"]:
                x = self.find({k: v for k, v in h.items() if k not in ("label", "at")}, line)
                if x and x["type"] in ("photo", "video"):
                    halves.append({**{k: x[k] for k in ("type", "src", "videoSeconds", "rate") if k in x},
                                   "label": h.get("label", ""), **({"at": h["at"]} if h.get("at") else {})})
            if len(halves) == 2:
                return {"type": "split", "halves": halves}
            return ({"type": halves[0]["type"], "src": halves[0]["src"], "label": halves[0]["label"]} if halves else None)
        for n, cand in enumerate([s] + list(s.get("or") or [])):
            got = self.one(cand, line)
            if got:
                if n:  # a fallback is another subject: it never wears the first choice's name strip (only its own, if any)
                    got["label"] = cand.get("label", "")
                what = next((cand[k] for k in ("photo", "video", "stock", "page", "article", "image") if k in cand), "")
                print(f"  ✓ {got['type']}: {str(what)[:70]}")
                return got
        print(f"  ✗ nothing found for {json.dumps({k: v for k, v in s.items() if k != 'or'})[:100]}")
        return None


# ---------------------------------------------------------------- build
def build(spec_path: str, reuse: str = "") -> dict:
    spec = load(spec_path)
    GEN.mkdir(parents=True, exist_ok=True)
    WORK.mkdir(parents=True, exist_ok=True)
    est = estimate(spec)
    print(f"estimate: {est}")
    if not reuse:
        try:
            from pipeline.elevenlabs_client import ElevenLabs
            sub = ElevenLabs().subscription()
            left = int(sub.get("character_limit", 0)) - int(sub.get("character_count", 0))
            print(f"ElevenLabs credits left: {left:,}")
            if left and left < est["credits"] * 1.2:
                raise SystemExit(f"not enough ElevenLabs credits: {left:,} left, about {est['credits']:,} needed")
        except SystemExit:
            raise
        except Exception as e:  # noqa: BLE001
            print(f"credit check skipped: {e}")

    # 1. voice + timeline
    chapters = voice_chapters(spec, reuse)
    starts, ch_spans, t = [], [], LEAD
    for n, c in enumerate(chapters):
        card_at = t
        if n:
            t += CARD_GAP
        starts.append(t)
        end = t + c["seconds"] + PAUSE
        ch_spans.append((card_at if n else 0.0, end))
        t = end
    voice_end = t
    total = round(voice_end + END_SLATE, 2)

    # 2. shots
    shots: list[dict] = []
    pop_plan: list[tuple[float, dict]] = []
    words_all: list[dict] = []
    finder = Finder(reuse)
    move = 0
    try:
        for n, (ch, c) in enumerate(zip(spec["chapters"], chapters)):
            print(f"== chapter {n}: {ch['title']}")
            if n:
                shots.append({"start": ch_spans[n][0], "end": starts[n], "type": "chapter", "chapter": {"n": n, "title": ch["title"]}})
            words_all += [{"text": w["text"], "start": round(w["start"] + starts[n], 3), "end": round(w["end"] + starts[n], 3)}
                          for w in c["words"]]
            for bi, (b, (a, z)) in enumerate(zip(ch["beats"], beat_spans(ch, c["words"], starts[n], ch_spans[n][1]))):
                if n == 0 and bi == 0:
                    a = 0.0
                for pop in b.get("pops") or []:
                    at = word_time(words_all, a, z, pop.get("at", ""))
                    if at is None:
                        print(f"  pop {pop}: word '{pop.get('at')}' not heard in this beat - left out")
                    else:
                        pop_plan.append((at, pop))
                found = []
                for s in b["shots"]:
                    got = finder.find(s, b["text"])
                    if not got and s.get("map"):  # no picture, but the place can still be shown: the map fills the shot
                        got = {"type": "maponly", "map": s["map"], "line": b["text"]}
                        print(f"  no picture for {s.get('photo') or s.get('video')}: the map fills the shot")
                    if got:
                        got.update({k: s[k] for k in ("label", "title", "flags") if s.get(k) and k not in got})
                        if not got.get("label"):
                            got.pop("label", None)
                        got.setdefault("line", b["text"])
                        got["_at"] = s.get("at")
                        if got["type"] == "photo":
                            got["move"], move = MOVES[move % len(MOVES)], move + 1
                            if s.get("map"):
                                got["map"] = s["map"]
                            got["query"], got["line"] = s.get("photo") or (s.get("or") or [{}])[0].get("photo"), b["text"]
                        found.append(got)
                if not found:
                    if shots:
                        shots[-1]["end"] = z
                    continue
                for got, (sa, sz) in zip(found, anchor_spans(a, z, [g.pop("_at", None) for g in found], words_all)):
                    shots.append({**got, "start": sa, "end": sz})
                    dress(shots[-1], words_all)
        # 3. maps (satellite fly-in with a ring, 16:9), then the picture; then the pace: no picture holds longer than
        #    MAX_PHOTO / MAX_VIDEO seconds (decision 283)
        maps_notes = map_shots(shots)
        pace_notes = pace(shots, finder)
    finally:
        finder.close()
    from pipeline import flags as FL
    flag_notes = FL.long_shots(shots)  # decision 281
    print('\n'.join(flag_notes + pace_notes))
    pops, pop_notes, pspent = make_pops(pop_plan, shots)
    print('\n'.join(pop_notes))

    # 4. audio
    music, mspent = compose_music(spec, ch_spans, total, reuse)
    turn, tspent = page_turn()
    glitches = mark_cuts(shots)
    pace_notes.append(f"{glitches} glitch cuts")
    sfx, sspent = sound_set(reuse)
    cues = sound_cues(shots, pops, turn, sfx, [a for a, _ in ch_spans[1:]])
    mix = GEN / "mix.mp3"
    mix_audio(chapters, starts, music, cues, total, mix)

    # 5. props, thumbnail, description
    for s in shots:
        for k in ("query", "line", "map", "vquery", "_at"):
            s.pop(k, None)
    end = {"start": voice_end, "lines": ["Free consultation", "WhatsApp / Call: +971 50 566 3645", "shortlist.ae"]}
    # chapter pages: "Chapter n of N", the row of all chapters, and a real photo from that chapter
    titles = [c["title"] for c in spec["chapters"][1:]]
    for s in shots:
        if s["type"] == "chapter":
            pic = next((x["src"] for x in shots if x["type"] == "photo" and x["start"] >= s["end"] - 0.01 and x.get("src")), None)
            s["chapter"].update({"total": len(titles), "all": titles, **({"photo": pic} if pic else {})})
    for i, s in enumerate(shots):  # big words never sit on a bare dark screen: the nearest picture lies dimmed under them
        if s["type"] == "words" and s.get("bg", "ink") != "paper":
            near = sorted((x for x in shots if x["type"] == "photo" and x.get("src")),
                          key=lambda x: min(abs(x["end"] - s["start"]), abs(x["start"] - s["end"])))
            if near:
                s["under"] = near[0]["src"]
    props = {"durationSec": total, "audio": "gen/long/mix.mp3", "words": words_all, "shots": shots, "end": end, "pops": pops,
             "chapters": [{"start": round(a0, 2), "title": c["title"]} for (a0, _), c in zip(ch_spans, spec["chapters"])]}
    (GEN / "long.json").write_text(json.dumps(props, ensure_ascii=False))
    thumb = {"words": (spec.get("thumbnail") or {}).get("words") or [spec["title"]]}
    if (spec.get("thumbnail") or {}).get("flags"):
        thumb["flags"] = FL.clean(spec["thumbnail"]["flags"])
    tp = (spec.get("thumbnail") or {}).get("photo")
    if tp:
        from pipeline import real_assets as R
        out = GEN / "thumb_photo"
        res = R.real_photo(tp, "", out, cut=False, line=spec["title"])
        if res:
            thumb["photo"] = f"gen/long/{res['src']}"
    (GEN / "thumb.json").write_text(json.dumps(thumb, ensure_ascii=False))
    credits = finder.credits + (["Satellite imagery: EOX Sentinel-2 cloudless 2016 (CC BY 4.0); map data © OpenStreetMap contributors"]
                                if any(s["type"] == "map" for s in shots) else [])
    desc = description(spec, [a for a, _ in ch_spans], credits)
    (WORK / "description.txt").write_text(desc)
    spent = (0 if reuse else sum(len(chapter_text(c)) for c in spec["chapters"])) + mspent + tspent + sspent + pspent + finder.spent
    from pipeline import longform_review as LR
    review, problems = LR.stats(props), LR.check(props)
    print("\n".join(LR.table(props)))
    print("\n".join(f"REVIEW: {x}" for x in problems) or "review: every rule holds")
    kinds = {}
    for s in shots:
        kinds[s["type"]] = kinds.get(s["type"], 0) + 1
    report = {"seconds": total, "minutes": round(total / 60, 1), "shots": kinds, "credits": spent, "maps": maps_notes, "flags": flag_notes,
              "pace": pace_notes, "pops": pop_notes, "longest_picture": round(max((s["end"] - s["start"] for s in shots
                                                                             if s["type"] in ("photo", "video")), default=0), 1),
              "chapter_starts": [round(a, 1) for a, _ in ch_spans], "review": review, "problems": problems,
              "ai_pictures": sum(1 for s in shots if s.get("ai"))}
    (WORK / "report.json").write_text(json.dumps(report, indent=2))
    print(json.dumps(report, indent=2))
    return report


def map_shots(shots: list[dict]) -> list[str]:
    """Photo shots with a `map` become a 16:9 satellite fly-in (then the photo when there is time). A failed map keeps
    the photo."""
    from pipeline import mapshot as M
    theme = (json.loads((ROOT / "channels" / profile.load()["id"] / "look.json").read_text()).get("theme") or {})
    jobs, plan, notes = [], [], []
    for i, s in enumerate(shots):
        if not s.get("map"):
            continue
        dur = s["end"] - s["start"]
        secs = dur if s["type"] == "maponly" or dur < MAP_SECONDS + 2.5 else MAP_SECONDS
        try:
            props, why = M.build(s["map"], secs + 0.3, theme, satellite=M.satellite_on())
        except M.MapError as e:
            notes.append(f"map left out ({e})")
            s["drop"] = s["type"] == "maponly"
            continue
        props["composition"] = "MapShotWide"
        out = GEN / f"map{i:03d}.mp4"
        jobs.append((props, out))
        plan.append((s, out, secs))
        notes += why
    if not jobs:
        drop_empty(shots)
        return notes
    print(f"rendering {len(jobs)} map fly-ins")
    errors = M.render(jobs, timeout=3600)
    new = []
    for s, out, secs in plan:
        if out in errors:
            notes.append(f"map failed, photo kept: {errors[out][:120]}")
            s["drop"] = s["type"] == "maponly"
            continue
        m = {"type": "map", "src": f"gen/long/{out.name}", "start": s["start"], "end": round(s["start"] + secs, 3)}
        if s.get("flags"):  # the flags come in with the first picture of the beat, here the map
            m["flags"], m["line"] = s.pop("flags"), s.get("line", "")
        if m["end"] >= s["end"] - 0.05:
            s.clear()
            s.update(m)
        else:
            new.append(m)
            s["start"] = m["end"]
    shots.extend(new)
    shots.sort(key=lambda x: x["start"])
    drop_empty(shots)
    return notes


def drop_empty(shots: list[dict]) -> None:
    """A map-only shot whose map failed has no picture at all: the shot before it runs on over its time."""
    for i in range(len(shots) - 1, -1, -1):
        s = shots[i]
        if s.get("drop") or s.get("type") == "maponly":
            if i > 0:
                shots[i - 1]["end"] = s["end"]
            del shots[i]


def slug(s: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", s.lower()).strip("-")[:50]


def chapter_cuts(spec: dict, report: dict) -> list[tuple[str, float, float]]:
    """(file name, start, end) per chapter: each clip opens on its chapter page; the last one keeps the end slate."""
    starts, total = report["chapter_starts"], report["seconds"]
    out = []
    for i, ch in enumerate(spec["chapters"]):
        a, b = starts[i], (starts[i + 1] if i + 1 < len(starts) else total)
        name = f"{i:02d}-{'intro' if i == 0 else 'chapter-' + str(i)}-{slug(ch['title'])}.mp4"
        out.append((name, a, b))
    return out


def cut_chapters(spec_path: str, video: str, out_dir: str) -> list[Path]:
    """Each chapter as its own MP4 too (owner, 22 Dec: "chapters as separate clips"), e.g. to post one on its own.
    YouTube's own chapters come from the timestamps in description.txt."""
    spec, report = load(spec_path), json.loads((WORK / "report.json").read_text())
    od = Path(out_dir)
    od.mkdir(parents=True, exist_ok=True)
    files = []
    for name, a, b in chapter_cuts(spec, report):
        f = od / name
        subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-ss", f"{a:.3f}", "-i", video, "-t", f"{b - a:.3f}",
                        "-c:v", "libx264", "-preset", "veryfast", "-crf", "18", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "192k",
                        "-movflags", "+faststart", str(f)], check=True)
        files.append(f)
        print(f"chapter clip {f.name}: {b - a:.0f}s")
    return files


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("cmd", choices=["build", "estimate", "chapters"])
    ap.add_argument("spec")
    ap.add_argument("--reuse-voice", default="")
    ap.add_argument("--video", default="render/out/long.mp4")
    ap.add_argument("--out", default="render/out/chapters")
    a = ap.parse_args()
    if a.cmd == "chapters":
        cut_chapters(a.spec, a.video, a.out)
    elif a.cmd == "estimate":
        print(json.dumps(estimate(load(a.spec)), indent=2))
    else:
        build(a.spec, a.reuse_voice)


if __name__ == "__main__":
    main()
