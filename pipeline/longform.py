"""Long-form explainer video (YouTube, 16:9) from a reviewed script file - decisions 269-272, 276-277.

The owner reviews and approves the script (longform/<channel>/<id>.json) first; this only turns it into a video:
  1. voice, chapter by chapter, in the channel's voice (Roman Urdu -> Urdu-script voice text, pipeline/urdu_voice.py)
  2. music composed per chapter (the story's mood, low under the voice) + one soft page-turn on each chapter card
  3. real pictures for every shot: photos (photo hunt, decision 272), real pages and news articles from the bot's own
     browser, Pixabay place footage (long form only, decision 270), satellite map fly-ins with a ring (decision 276);
     each shot falls back through its `or` list, then gives its time to the shot next to it - never an AI picture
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
            if profile.load().get("tts_language") == "ur":
                audio, words, sent = UV.speak(el, text, os.environ["ELEVENLABS_VOICE_ID"], style,
                                              profile.load().get("pronunciation_ur"), language="ur", display=text.split())
                (WORK / f"ch{n}_ur.txt").write_text(sent)
            else:
                audio, words = el.tts_with_timestamps(text, os.environ["ELEVENLABS_VOICE_ID"], **style)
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


def mix_audio(chapters: list[dict], starts: list[float], music: Path | None, turn: Path | None,
              turn_at: list[float], total: float, out: Path) -> None:
    """Voice on the timeline, music ducked under it, page turns on the chapter cards, loudness for YouTube (-14 LUFS)."""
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
    if turn and turn_at:
        inputs += ["-i", str(turn)]
        sp = "".join(f"[t{j}]" for j in range(len(turn_at)))
        chains.append(f"[{idx}:a]aresample=44100,volume=0.5,asplit={len(turn_at)}{sp}")
        for j, t in enumerate(turn_at):
            chains.append(f"[t{j}]adelay={int(t * 1000)}|{int(t * 1000)}[d{j}]")
        chains.append(last + "".join(f"[d{j}]" for j in range(len(turn_at))) + f"amix=inputs={len(turn_at) + 1}:normalize=0[vt]")
        last = "[vt]"
    chains.append(f"{last}atrim=0:{total:.2f},loudnorm=I=-14:TP=-1.5:LRA=11[o]")
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", *inputs, "-filter_complex", ";".join(chains), "-map", "[o]",
                    "-ar", "44100", "-b:a", "192k", str(out)], check=True)


# ---------------------------------------------------------------- pictures
MIN_W, MIN_RATIO, PHOTO_TRIES = 1600, 1.3, 4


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

    def __init__(self):
        from playwright.sync_api import sync_playwright
        self._pw = sync_playwright().start()
        exe = os.environ.get("PW_CHROMIUM")
        self.browser = self._pw.chromium.launch(**({"executable_path": exe} if exe else {}))
        self.used: set = set()
        self.credits: list[str] = []
        self.n = 0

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
            if "photo" in s:
                for _ in range(PHOTO_TRIES):  # a photo too small or upright for a full 16:9 frame: the next one
                    out, had = self._out("photo"), len(self.credits)
                    src = self._keep(R.real_photo(s["photo"], s.get("domain", ""), out, cut=False, used=self.used, line=line,
                                                     wide=(MIN_W, MIN_RATIO)), out)
                    if not src:
                        return None
                    ok, why = big_enough(GEN / Path(src).name)
                    if ok:
                        return {"type": "photo", "src": src}
                    print(f"  photo too small for 16:9 ({why}) - looking for another")
                    del self.credits[had:]
                return None
            if "video" in s:
                out = self._out("video")
                res = SP.place_video(s["video"], out, line, long_form=True)
                src = self._keep(res, out)
                return {"type": "video", "src": src, "videoSeconds": ffprobe_seconds(GEN / Path(src).name)} if src else None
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
        if "card" in s:
            return {"type": "card", "card": s["card"]}
        for cand in [s] + list(s.get("or") or []):
            got = self.one(cand, line)
            if got:
                what = next((cand[k] for k in ("photo", "video", "page", "article") if k in cand), "")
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
    words_all: list[dict] = []
    finder = Finder()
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
                found = []
                for s in b["shots"]:
                    got = finder.find(s, b["text"])
                    if not got and s.get("map"):  # no picture, but the place can still be shown: the map fills the shot
                        got = {"type": "maponly", "map": s["map"], "line": b["text"]}
                        print(f"  no picture for {s.get('photo') or s.get('video')}: the map fills the shot")
                    if got:
                        got.update({k: s[k] for k in ("label", "title", "flags") if s.get(k)})
                        got.setdefault("line", b["text"])
                        if got["type"] == "photo":
                            got["move"], move = MOVES[move % len(MOVES)], move + 1
                            if s.get("map"):
                                got["map"] = s["map"]
                            got["query"], got["line"] = s.get("photo"), b["text"]
                        found.append(got)
                if not found:
                    if shots:
                        shots[-1]["end"] = z
                    continue
                for got, (sa, sz) in zip(found, split_span(a, z, len(found), [g["type"] == "card" for g in found])):
                    shots.append({**got, "start": sa, "end": sz})
        # long photos get a second picture of the same subject
        extra = []
        for s in shots:
            if s["type"] == "photo" and not s.get("map") and s["end"] - s["start"] > SECOND_PHOTO and s.get("query"):
                got = finder.one({"photo": s["query"]}, s.get("line", ""))
                if got:
                    mid = round((s["start"] + s["end"]) / 2, 3)
                    extra.append({**{k: v for k, v in s.items() if k != "flags"}, **got, "start": mid, "label": None,
                                  "move": "out" if s.get("move") != "out" else "in"})
                    s["end"] = mid
        shots = sorted(shots + extra, key=lambda x: x["start"])
    finally:
        finder.close()

    # 3. maps (satellite fly-in with a ring, 16:9), then the photo
    maps_notes = map_shots(shots)
    from pipeline import flags as FL
    flag_notes = FL.long_shots(shots)  # decision 281
    print('\n'.join(flag_notes))

    # 4. audio
    music, mspent = compose_music(spec, ch_spans, total, reuse)
    turn, tspent = page_turn()
    mix = GEN / "mix.mp3"
    mix_audio(chapters, starts, music, turn, [a for a, _ in ch_spans[1:]], total, mix)

    # 5. props, thumbnail, description
    for s in shots:
        for k in ("query", "line", "map"):
            s.pop(k, None)
    end = {"start": voice_end, "lines": ["Free consultation", "WhatsApp / Call: +971 50 566 3645", "shortlist.ae"]}
    # chapter pages: "Chapter n of N", the row of all chapters, and a real photo from that chapter
    titles = [c["title"] for c in spec["chapters"][1:]]
    for s in shots:
        if s["type"] == "chapter":
            pic = next((x["src"] for x in shots if x["type"] == "photo" and x["start"] >= s["end"] - 0.01 and x.get("src")), None)
            s["chapter"].update({"total": len(titles), "all": titles, **({"photo": pic} if pic else {})})
    props = {"durationSec": total, "audio": "gen/long/mix.mp3", "words": words_all, "shots": shots, "end": end}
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
    spent = (0 if reuse else sum(len(chapter_text(c)) for c in spec["chapters"])) + mspent + tspent
    kinds = {}
    for s in shots:
        kinds[s["type"]] = kinds.get(s["type"], 0) + 1
    report = {"seconds": total, "minutes": round(total / 60, 1), "shots": kinds, "credits": spent, "maps": maps_notes, "flags": flag_notes,
              "chapter_starts": [round(a, 1) for a, _ in ch_spans]}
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
