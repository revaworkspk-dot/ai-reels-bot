"""End-to-end: scout -> write -> critic -> voice -> visuals -> EDL. Rendering + upload happen in the workflow.
The channel (identity, prompts, look, voice, storage paths) comes from env CHANNEL -> channels/<id>/ (default: ai).

Usage:
  python pipeline/make_reel.py --mode script          # Claude only, no ElevenLabs credits
  python pipeline/make_reel.py --mode full [--topic "..."] [--focus "..."] [--no-ai-video]
"""
from __future__ import annotations

import argparse
import json
import os
import re
import shutil
import sys
import subprocess
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
from pipeline.claude_cli import ClaudeError  # noqa: E402
from pipeline import script_engine as se  # noqa: E402
from pipeline import assets as A  # noqa: E402
from pipeline import real_assets as R  # noqa: E402
from pipeline.build_edl import build, no_tags  # noqa: E402
from pipeline.elevenlabs_client import IMAGE_CREDITS, ElevenLabs, clean_for_tts  # noqa: E402
from pipeline import shared_library as SL  # noqa: E402
from pipeline import discord  # noqa: E402
from pipeline import sound  # noqa: E402
from pipeline import topics as T  # noqa: E402
from pipeline import location as LOC  # noqa: E402
from pipeline import dials, profile  # noqa: E402
import requests  # noqa: E402

PROFILE = profile.load()
# Light looks (Shortlist): a place photo is shown large in a frame, never as a small cut-out on an empty page (decision 198)
LIGHT = ((PROFILE.get("look") or {}).get("theme") or {}).get("mode") == "light"
GEN = ROOT / "render" / "public" / "gen"
WORK = ROOT / "work"


def summary(md: str) -> None:
    print(md)
    if os.environ.get("GITHUB_STEP_SUMMARY"):
        with open(os.environ["GITHUB_STEP_SUMMARY"], "a") as f:
            f.write(md + "\n")


def save(name: str, obj) -> None:
    (WORK / name).write_text(json.dumps(obj, indent=2, ensure_ascii=False))


def full_caption(script: dict) -> str:
    """Platform caption: hook line + hashtags + a Sources line (attribution lives here, not in the narration)."""
    from urllib.parse import urlparse
    names = []
    for src in script.get("sources", []):
        title = src.get("title", "")
        name = title.split(":")[0].strip() if ":" in title else urlparse(src.get("url", "")).netloc.removeprefix("www.")
        if name and name not in names:
            names.append(name)
    tk = "\n".join(f"✅ {t}" for t in script.get("takeaways", []))
    cap = PROFILE.get("caption") or {}  # optional per channel: rotating CTAs, a footer line, a note per pillar
    rotation = cap.get("cta_rotation") or []
    # /dial cta wins; otherwise the channel's CTAs rotate (stable per reel: picked by the title)
    cta = (profile.load().get("dials") or {}).get("cta", "") or (
        rotation[sum(map(ord, script.get("title", ""))) % len(rotation)] if rotation else "")
    note = (cap.get("pillar_notes") or {}).get(script.get("pillar"), "")
    first = ""
    if cap.get("poll_first_line") and (script.get("poll") or {}).get("question"):  # decision 239: the poll question is the line seen before "more"
        part, total = script.get("part") or 1, script.get("part_total") or 1
        first = (f"Part {part}/{total} · " if total > 1 else "") + script["poll"]["question"]
        if cap.get("series_cta") and part < total and not (profile.load().get("dials") or {}).get("cta"):
            cta = cap["series_cta"].format(next=part + 1)
    parts = [first, script["caption"], (f"🔖 Save this:\n{tk}" if tk else ""), script.get("share_line", ""),
             (f"💬 {script['comment_prompt']}" if script.get("comment_prompt") else ""), cta, cap.get("footer", ""),
             cap.get("ai_disclosure", ""), " ".join(script["hashtags"]), f"Sources: {', '.join(names[:5])}", note]
    return "\n\n".join(p for p in parts if p).strip()


SUGGESTED_URL = f"{discord.STATE}/suggested.json"


def scout_stage(focus: str, count: int = 5) -> list[dict]:
    """Scout fresh topics, excluding everything suggested in the last 3 days (remembered in R2)."""
    now = datetime.now(timezone.utc)
    try:
        hist = requests.get(SUGGESTED_URL, timeout=15).json()
    except Exception:  # noqa: BLE001
        hist = []
    hist = [h for h in hist if (now - datetime.fromisoformat(h["at"])).days < 3]
    cands = se.scout(focus, recent=[h["title"] for h in hist], count=count)
    hist += [{"title": c["title"], "at": now.isoformat()} for c in cands]
    save("suggested.json", hist[-300:])
    T.assign(cands, discord.run_id())
    save("scout.json", cands)
    rows = "\n".join(f"| {c['score']} | {c['pillar']} | {c['title']} | {c['hook']} |" for c in cands)
    summary(f"## 🔭 Scout\n\n| Score | Pillar | Topic | Hook |\n|---|---|---|---|\n{rows}\n")
    return cands


def script_stage(topic, focus: str, revise: dict | None = None, feedback: str = "") -> dict:
    if revise:
        chosen = None
    elif isinstance(topic, dict):
        chosen = topic
    elif topic:
        # the owner's own subject (Desk Studio > Create, decision 169): research it and cover exactly what it asks for
        chosen = {"title": topic, "angle": "creator-chosen topic: the owner's own brief. Cover exactly what it asks for "
                  "(if it asks for three examples, give three real, sourced ones)."}
    else:
        cands = scout_stage(focus)
        chosen = cands[0]
        summary(f"**Picked:** {chosen['title']}\n")
    draft = se.revise(revise, feedback) if revise else se.write(chosen)
    draft["topic_id"] = (revise or {}).get("topic_id") or (chosen or {}).get("id")
    save("draft.json", draft)
    final, critic = se.critique(draft)
    save("critic.json", critic)
    problems = se.validate(final)
    if problems:  # one more Critic pass with the concrete problems
        try:
            final, critic2 = se.critique({**final, "_structural_problems": problems})
            final.pop("_structural_problems", None)
            critic["notes"] += critic2.get("notes", [])
        except ClaudeError as e:  # e.g. the 5-hour limit: keep the checked script, show the open problems (decision 217)
            final.pop("_structural_problems", None)
            critic["notes"] += [f"Second critic pass did not run ({str(e)[:120]}); the problems below are still open."]
        problems = se.validate(final)
    final["topic_id"] = draft.get("topic_id")
    final["verification"] = critic.get("verification", "confirmed")
    final["verification_note"] = critic.get("verification_note", "")
    LOC.fix(final, PROFILE)  # channel default location tag (Shortlist: always the UAE, decision 293)
    final["caption_full"] = full_caption(final)
    if dials.active(profile.load()):
        final["dials"] = dials.active(profile.load())  # record what steered this script (shown on the card)
    save("script.json", final)
    beats = "\n".join(f"| {i+1} | `{b['shot']}` | {b['text']} |" for i, b in enumerate(final["beats"]))
    srcs = "\n".join(f"- [{s['title']}]({s['url']})" for s in final["sources"])
    notes = "\n".join(f"- {n}" for n in critic.get("notes", []))
    summary(
        f"## 📝 Script: {final['title']}  \n`{final['pillar']}` · {len(se.spoken_words(final['narration']))} words · "
        f"critic: **{critic['verdict']}**\n\n> {final['narration']}\n"
        + (f"\n{fmt.strip()}\n\n**Full caption:**\n```\n{final['caption_full']}\n```\n" if (fmt := discord.format_lines(final)) else "")  # hook options / poll / part (decision 239)
        + f"\n| # | Shot | Line |\n|---|---|---|\n{beats}\n\n"
        + f"**Caption:** {final['caption']} {' '.join(final['hashtags'])}\n\n**Sources**\n{srcs}\n\n"
        f"<details><summary>Critic notes</summary>\n\n{notes}\n</details>\n"
        + (f"\n⚠️ Remaining structural issues: {problems}\n" if problems else "")
    )
    discord.script(final, critic, problems)
    T.set_status(final.get("topic_id"), "scripted", discord.run_id())
    return final


def edit_stage(script: dict, spec: dict) -> dict:
    """Owner's exact wording (pasted here in the Claude session): apply it in code, post the script card."""
    final, notes = se.apply_edits(script, spec)
    LOC.fix(final, PROFILE)  # channel default location tag (Shortlist: always the UAE, decision 293)
    final["caption_full"] = full_caption(final)
    save("script.json", final)
    summary("## ✍️ Owner edit\n\n" + "\n".join(f"- {n}" for n in notes) + f"\n\n> {final['narration']}\n")
    discord.script(final, {"verdict": "owner edit (exact words)", "notes": notes,
                           "verification": script.get("verification", "confirmed"),
                           "verification_note": script.get("verification_note", "")}, se.validate(final))
    return final


def replan_stage(script: dict, music_run: str = "") -> dict:
    """Same script, new pictures: the critic re-plans the shots under today's rules (narration locked), then the usual
    script card. Approve records a new voice over the kept music (music_run) - see voice_stage."""
    final, critic = se.replan(script)
    if music_run:
        final["_music_run"] = music_run
    LOC.fix(final, PROFILE)  # channel default location tag (Shortlist: always the UAE, decision 293)
    final["caption_full"] = full_caption(final)
    save("script.json", final)
    beats = "\n".join(f"| {i+1} | `{b['shot']}` | {b['text']} |" for i, b in enumerate(final["beats"]))
    summary(f"## 🔁 Re-planned visuals: {final['title']}\n\n| # | Shot | Line |\n|---|---|---|\n{beats}\n")
    discord.script(final, {**critic, "verification": script.get("verification", "confirmed"),
                           "verification_note": script.get("verification_note", "")}, se.validate(final))
    return final


VOICE_STYLES = {  # eleven_v3 stability: 0.0 Creative (most expressive), 0.5 Natural, 1.0 Robust (steadiest)
    "default": dict(stability=0.5, similarity=0.8, style=0.0, speed=1.0),  # your pick from the voice test
    # Creative (0.0) made takes random/whispery, not energetic: energy now comes from the tags (energize) on Natural.
    "energy": dict(stability=0.5, similarity=0.8, style=0.0, speed=1.08),
    "calm": dict(stability=0.5, similarity=0.85, style=0.0, speed=0.94),  # audit 20 Dec: was speed 1.0 = the same take as Redo
    "same": dict(stability=0.5, similarity=0.8, style=0.0, speed=1.0),
    "calm_robust": dict(stability=1.0, similarity=0.85, style=0.0, speed=1.0),
}
# A channel can set its own voice settings (profile.json -> voice_settings), e.g. a faster pace for a calmer voice.
if PROFILE.get("voice_settings"):
    _vs = {**VOICE_STYLES["default"], **PROFILE["voice_settings"]}
    VOICE_STYLES.update(default=_vs, same=dict(_vs), calm=dict(_vs, speed=max(0.9, _vs["speed"] - 0.05)),
                        energy=dict(_vs, speed=min(1.2, _vs["speed"] + 0.08)))


CALM_TAGS = {"whispers": "urgent", "whispering": "urgent", "whisper": "urgent", "mysterious": "excited", "calm": "excited",
             "calmly": "excited", "softly": "emphatic", "slowly": "emphatic", "sighs": "emphatic", "sad": "emphatic",
             "thoughtful": "emphatic", "curious": "excited", "quietly": "urgent", "hesitant": "emphatic"}


SOFT_TAGS = {"excited": "warm", "urgent": "serious", "shouting": "serious", "emphatic": "serious", "shocked": "serious",
             "laughs": "warm", "hype": "warm"}  # 😌 Calmer: energetic delivery tags become calm ones (audit 20 Dec)


def calm_down(text: str) -> str:
    """The calmer take: energetic tags softened (the speed comes from VOICE_STYLES["calm"])."""
    return re.sub(r"\[([a-z ]+)\]", lambda m: f"[{SOFT_TAGS.get(m.group(1).strip().lower(), m.group(1))}]", text, flags=re.I)


def energize(text: str) -> str:
    """'More energy' on eleven_v3 = energetic voice directions in the text (settings alone don't add energy)."""
    text = re.sub(r"\[([a-z ]+)\]", lambda m: f"[{CALM_TAGS.get(m.group(1).strip().lower(), m.group(1))}]", text, flags=re.I)
    return text if text.lstrip().startswith("[") else "[excited] " + text


MUSIC_REFIT_S = 4.0  # a retake this much longer/shorter than the take the music was composed for -> re-compose


def reuse_music(music_run: str, new_len: float) -> tuple[bool, str]:
    """Copy music.mp3 from an earlier voice run if it still fits the new take. Returns (reused, note)."""
    base = f"{discord.REELS}/{music_run}"
    try:
        old = requests.get(f"{base}/words.json", timeout=30).json()
        m = requests.get(f"{base}/music.mp3", timeout=60)
    except (requests.RequestException, ValueError) as e:
        return False, f"previous music unavailable ({e}) - composed new music"
    if m.status_code != 200 or len(m.content) < 10000 or not old:
        return False, "previous music not found - composed new music"
    diff = new_len - old[-1]["end"]
    if abs(diff) > MUSIC_REFIT_S:
        return False, f"take is {abs(diff):.0f}s {'longer' if diff > 0 else 'shorter'} - music re-composed to fit"
    (GEN / "music.mp3").write_bytes(m.content)
    return True, "same music kept"


def shared_music(script: dict, need: float) -> tuple[Path | None, str]:
    """A track any channel already composed for the same emotion + genre and about this length (owner: share composed
    music between channels). Fallback only, when composing fails (decision 182); its drop isn't timed to this reel's twist."""
    energy, genre = sound.profile_for(script), (script.get("audio") or {}).get("genre", "")
    for rec in SL.find("music", f"{energy} {genre}", limit=5, energy=energy):
        if not need or not (need * 0.9 <= float(rec.get("secs") or 0) <= need * 1.6):
            continue
        p = SL.fetch(rec, GEN / "music_lib")
        if p:
            p.replace(GEN / "music.mp3")
            sound.even_out(GEN / "music.mp3")
            SL.mark_used(rec)
            return GEN / "music.mp3", f"composing failed - used a {energy} {genre} track from the shared library (first made for a {rec['channel']} reel)"
    return None, ""


def speak(el: ElevenLabs, text: str, narration: str, style: dict) -> tuple[bytes, list]:
    """The voiceover with word timings. A channel with "tts_language": "ur" writes Roman Urdu: the voice gets Urdu-script
    text word for word (pipeline/urdu_voice.py, decision 241) and the timings come back as the Roman words."""
    if PROFILE.get("tts_language") != "ur":
        return el.tts_with_timestamps(text, os.environ["ELEVENLABS_VOICE_ID"], **style)
    from pipeline import urdu_voice as UV
    shown = narration.replace("*", "").split()  # the script's own capitals ("CDA") for the captions
    toks = text.split()
    extra = len(toks) - len(shown)  # energize() may put one tag in front
    display = toks[:extra] + shown if 0 <= extra <= 1 else None
    audio, words, sent = UV.speak(el, text, os.environ["ELEVENLABS_VOICE_ID"], style, PROFILE.get("pronunciation_ur"),
                                  language="ur", display=display)
    (GEN / "voice_text_ur.txt").write_text(sent)
    print(f"voice text (Urdu script): {sent}")
    return audio, words


def speak_cast(el: ElevenLabs, script: dict, style: dict, tweak=lambda t: t) -> tuple[bytes, list, int]:
    """Interview reels (owner, 23 Dec 2026): each speaker's lines in their own voice (profile cast), joined with a short
    pause (pipeline/two_voice.py). Returns (mp3 bytes, words, characters sent)."""
    from pipeline import two_voice
    out, words, chars, _ = two_voice.voice(el, script["beats"], PROFILE["cast"], style, GEN, tweak)
    return out.read_bytes(), words, chars


def voice_stage(script: dict, style: str = "default", music_run: str = "", prev_run: str = "") -> int:
    """Generate only the voiceover + word timings, post it to Discord for approval. Returns credits spent.
    music_run: keep the music of that earlier voice run (Redo voice / More energy / Calmer) unless the take no longer fits."""
    el = ElevenLabs()
    GEN.mkdir(parents=True, exist_ok=True)
    text = clean_for_tts(script["narration"])
    tweak = energize if style == "energy" else calm_down if style == "calm" else (lambda t: t)
    if se.is_interview(script):  # two voices: the host's and the guest's (owner, 23 Dec 2026)
        audio, words, chars = speak_cast(el, script, VOICE_STYLES.get(style, VOICE_STYLES["default"]), tweak)
    else:
        text = tweak(text)
        audio, words = speak(el, text, script["narration"], VOICE_STYLES.get(style, VOICE_STYLES["default"]))
        chars = len(text)
    (GEN / "voice.mp3").write_bytes(audio)
    (GEN / "words.json").write_text(json.dumps([w.__dict__ for w in words]))
    # ElevenLabs' usage counter lags; TTS is billed per character, so report the characters sent.
    spent = chars  # TTS bills per character; the shared balance double-counts parallel runs
    music_run = music_run or script.get("_music_run", "")  # a re-planned script keeps its reel's music
    kept, note = reuse_music(music_run, words[-1].end if words else 0) if music_run else (False, "")
    if kept:
        music = GEN / "music.mp3"
    else:
        # every reel gets its own music, composed to its emotion and timed to its twist (decisions 29, 182: reels
        # sounded alike when a library track was taken first). The library is only the fallback if composing fails.
        music, mcost = sound.make_music(el, script, words, GEN / "music.mp3")
        spent += mcost
        note2 = ""
        if music:
            energy, genre = sound.profile_for(script), (script.get("audio") or {}).get("genre", "")
            SL.add("music", music, f"{energy} {genre} | {script.get('title', '')}", energy=energy, genre=genre,
                   secs=round(mcost / sound.COST["music_per_s"], 1))
        else:
            music, note2 = shared_music(script, words[-1].end if words else 0)
        note = note or note2
    if note:
        print(f"music: {note}")
    preview = sound.preview_mix(GEN / "voice.mp3", music, GEN / "voice_mix.mp3") if music else GEN / "voice.mp3"
    dur = words[-1].end if words else 0
    summary(f"## 🎙️ Voice preview ({style})\n\n{dur:.1f}s · **credits: {spent:,}**\n")
    save("voice.json", {"style": style, "credits": spent, "duration": dur})
    genre = (script.get("audio") or {}).get("genre", "") if music else ""
    discord.voice(script["title"], preview, dur, spent, style + (f" · 🎵 {genre}" if genre else ""), note=note, prev=prev_run)
    T.set_status(script.get("topic_id"), "voiced", discord.run_id())
    return spent


def load_voice(voice_run: str) -> list:
    from pipeline.elevenlabs_client import TimedWord
    base = f"{discord.REELS}/{voice_run}"
    GEN.mkdir(parents=True, exist_ok=True)
    (GEN / "voice.mp3").write_bytes(requests.get(f"{base}/voice.mp3", timeout=60).content)
    m = requests.get(f"{base}/music.mp3", timeout=60)
    if m.status_code == 200 and len(m.content) > 10000:
        (GEN / "music.mp3").write_bytes(m.content)
        sound.even_out(GEN / "music.mp3")  # also fixes tracks composed before the loudness fix
    r = requests.get(f"{base}/words.json", timeout=30)
    if r.status_code != 200:  # interview reels (two voices) keep their word times only in the EDL (27 Dec)
        r = requests.get(f"{base}/edl.json", timeout=30)
        r.raise_for_status()
        return [TimedWord(text=w["text"], start=w["start"], end=w["end"]) for w in r.json().get("words") or []]
    return [TimedWord(**w) for w in r.json()]


# Per-item ElevenLabs credit costs (measured): reading the shared balance double-counts when reels run in parallel.
COST = {"image": IMAGE_CREDITS, "video6s": 3636}  # image: the channel's image model (profile image_credits)


def page_shot(b: dict, i: int, out: Path, browser, script: dict, used_photos: set) -> dict | None:
    """A web-page shot Claude has looked at (readable, no ads/garble, highlight states the line with the same numbers).
    Not fit -> another official page -> a designed graphic (free) -> a real photo -> None (the usual AI picture)."""
    from pipeline import pages
    from pipeline.build_edl import GRAPHICS
    line = se.TAG.sub("", b.get("text", ""))
    was = b["shot"]
    shot, info = pages.best_page(b["url"], b.get("highlight_text", ""), out, browser, line)
    if shot:
        if shot.get("url") and shot["url"] != b["url"]:
            b["_fallback"] = f"the page {b['url']} was not fit to show - used {shot['url']} instead"
            b["url"], b["highlight_text"] = shot["url"], shot.pop("highlight_text", b.get("highlight_text", ""))
        return shot
    beats = script["beats"]
    near = [beats[j].get("shot") for j in (i - 1, i + 1) if 0 <= j < len(beats)]
    if i > 0 and not any(n in GRAPHICS or n == "stat" for n in near):  # never two graphics in a row, never the hook
        g = pages.graphic_for(line)
        if g and any(x.get("shot") == g.get("shot") for x in beats if x is not b):
            g = None  # each graphic type once per reel (decision 197): no second compare card through the back door
        if g:
            b.update(g)
            b["_fallback"] = f"{was}: no page fit to show - a {g['shot']} graphic instead"
            print(f"beat {i}: {b['_fallback']}")
            return {}
    if LIGHT and str(b.get("highlight_text") or "").strip():
        # the page's key line as a large statement card, not an unrelated photo (owner, 11 Dec, decision 198). No
        # quotation marks and no site name on it: the page could not be shown, so the line stands as the reel's own.
        b["_fallback"] = f"{was}: no page fit to show - the line as a statement card instead"
        print(f"beat {i}: {b['_fallback']}")
        return {"statement": str(b["highlight_text"]).strip()[:220]}
    if info.get("photo_query"):
        r = R.real_photo(info["photo_query"], "", out, used=used_photos, line=line, cut=not LIGHT, tall=LIGHT)
        if r and r.get("src"):
            b["shot"], b["query"] = "photo", info["photo_query"]
            b["_fallback"] = f"{was}: no page fit to show - a real photo of '{info['photo_query']}' instead"
            return r
    return None


def long_beats(script: dict, words: list) -> set[int]:
    """Beats (after the first) whose picture will be cut in two by build_edl.split_long_shots: they get a second,
    different picture instead of the same one with a new camera move (owner, 11 Dec, decision 182)."""
    from pipeline import build_edl
    max_s = {**PROFILE["look"], **build_edl.edit_style(script)}.get("max_shot_seconds")
    if not max_s or not words:
        return set()
    starts = sound._beat_starts(script, sound.strip_tags(words))
    ends = starts[1:] + [words[-1].end]
    return {i for i, (s, e) in enumerate(zip(starts, ends)) if i > 0 and e - s > max_s + 1.2}


ALT_VIEW = (" A clearly different picture of the same story moment than a wide establishing view: a closer detail or "
            "another angle, same place and the same people.")


def literal_prompt(b: dict) -> str:
    """The AI picture for a shot whose real photo or page was not found and that has no `visual_prompt` of its own.
    Was "cinematic visual metaphor for: <line>" (6 words): it drew four men at a cafe for "signed a memorandum with
    DIFC" and a man with a tripod for "tech exports grew" (Central Asia storyboard, 12 Dec 2026, decision 214). Now a
    full literal brief (bible: at least 70 words) of the place or thing the shot was meant to show, today."""
    line = se.TAG.sub("", b.get("text", "")).strip()
    subject = (b.get("label") or b.get("query") or "").strip()
    subject = re.sub(r"\b(daytime|skyline|aerial|photo|image)\b", "", subject, flags=re.I).strip(" ,") or line
    return (f"Realistic editorial photograph of {subject}, exactly as this real place or thing looks today, shown "
            f"literally for the narrated line \"{line}\". The real place is the whole subject: its actual buildings, "
            "materials, streets and surroundings in their true proportions, with at most one or two small passers-by "
            "far away and no posed group, meeting, cafe table or symbolic prop. Vertical frame, the subject filling the "
            "upper two thirds, calm open sky or paving in the lower third for the captions. Bright clear daylight, "
            "35mm lens, deep focus, true-to-life restrained colour, fine architectural detail; signs and screens too "
            "far away to read.")


def second_picture(b: dict, i: int, res: dict, el, used_photos, reel_refs, dark: bool) -> tuple[dict | None, int]:
    """(picture, credits) for the second half of a long shot: another real photo for a photo shot, a new AI picture
    for an AI shot. None = nothing better found (the cut then shows the first picture with another camera move)."""
    out, line = GEN / f"beat{i}_alt", se.TAG.sub("", b.get("text", ""))
    if b["shot"] == "photo" and not res.get("cut"):
        r = R.real_photo(b.get("query") or line, b.get("domain", ""), out, cut=False, used=used_photos, line=line, tall=LIGHT)
        return ({"src": f"gen/{r['src']}", "source": r.get("source")}, 0) if r and r.get("src") else (None, 0)
    if b["shot"] == "image" and str(res.get("src", "")).endswith((".png", ".jpg", ".jpeg", ".webp")):
        prompt = (b.get("visual_prompt") or literal_prompt(b)) + ALT_VIEW
        rf, more = reel_refs.for_shot(prompt, line, GEN) if PROFILE.get("image_refs") else ([], "")
        r = A.ai_image(el, prompt + more, out, dark=dark, line=line, reuse=False, refs=rf)
        cost = r.pop("credits", COST["image"])
        return ({"src": f"gen/{r['src']}"}, cost) if r.get("src") else (None, cost)
    return None, 0


def media_stage(script: dict, ai_video: bool, voice_run: str = "") -> dict:
    el = ElevenLabs()
    GEN.mkdir(parents=True, exist_ok=True)
    spent = 0

    if voice_run:  # reuse the approved voiceover - no new voice credits
        words = load_voice(voice_run)
    else:
        if se.is_interview(script):
            audio, words, chars = speak_cast(el, script, VOICE_STYLES["default"])
        else:
            text = clean_for_tts(script["narration"])
            audio, words = speak(el, text, script["narration"], VOICE_STYLES["default"])
            chars = len(text)
        (GEN / "voice.mp3").write_bytes(audio)
        spent += chars

    assets: dict[int, dict] = {}
    used_photos = R.ReelPhotos()  # photos in this reel: never the same one twice (decision 183)
    long = long_beats(script, words)
    from pipeline import refs as RF
    reel_refs = RF.Reel()  # decision 172: one person all reel, real places from the Library, documents as photos
    from pipeline import photo_hunt as PH
    alts: dict[int, list] = {}  # decision 272: other real pictures per beat, shown on the storyboard as a contact sheet
    from playwright.sync_api import sync_playwright
    with sync_playwright() as pw:
        browser = pw.chromium.launch()
        for i, b in enumerate(script["beats"]):
            out = GEN / f"beat{i}"
            kind, res = b["shot"], None
            used_photos.start_shot(i)
            try:
                if kind == "ai_video" and ai_video and b.get("visual_prompt"):
                    res = A.ai_video(el, b["visual_prompt"], out, dark=sound.profile_for(script) in sound.DARK)
                    spent += COST["video6s"]
                elif kind == "screenshot" and b.get("url"):
                    # same protected capture as websites: bot walls detected -> Internet Archive -> skip
                    res = page_shot(b, i, out, browser, script, used_photos)
                elif kind == "person" and b.get("person_name"):
                    res = A.person_photo(b["person_name"], out, role=b.get("role", ""), line=se.TAG.sub("", b.get("text", "")))
                    if res and not R.single_subject(GEN / res["src"], max_ratio=1.8):  # their own portrait (decision 209)
                        res = None
                elif kind == "versus" and b.get("person_name") and b.get("person_name_b"):
                    ra = A.person_photo(b["person_name"], GEN / f"beat{i}a", role=b.get("label_a", ""))
                    rb = A.person_photo(b["person_name_b"], GEN / f"beat{i}b", role=b.get("label_b", ""))
                    if ra and rb:
                        res = {"src": ra["src"], "srcB": rb["src"]}
                elif kind == "logo" and b.get("brand"):
                    res = R.logo(b["brand"], out, b.get("domain", ""))
                    if res:
                        res["name"] = b["brand"]
                elif kind == "logo_vs" and b.get("brand") and b.get("brand_b"):
                    la, lb = R.logo(b["brand"], GEN / f"beat{i}a"), R.logo(b["brand_b"], GEN / f"beat{i}b")
                    if la and lb:
                        res = {"src": la["src"], "srcB": lb["src"]}
                elif kind == "website" and b.get("url"):
                    res = page_shot(b, i, out, browser, script, used_photos)
                elif kind in ("photo", "broll") and (vid := R.library_video(b.get("query") or se.TAG.sub("", b.get("text", "")), out, used_photos,
                                                                           line=se.TAG.sub("", b.get("text", "")))):
                    res, b["shot"] = vid, "broll"  # the team's own clip first (decision 165)
                elif kind == "photo" and R.COMMONS_FILE.match(str(b.get("url") or "")) and \
                        (cf := R.commons_file(b["url"], out, b.get("label") or b.get("query") or "",
                                              se.TAG.sub("", b.get("text", "")), cut=not LIGHT, used=used_photos)):
                    res = cf  # the exact Commons file the script named, not a word search (decision 214)
                elif kind == "photo" and (b.get("query") or b.get("text")):
                    res = R.real_photo(b.get("query") or se.TAG.sub("", b["text"]), b.get("domain", ""), out, used=used_photos,
                                       line=se.TAG.sub("", b.get("text", "")), cut=not LIGHT, tall=LIGHT)
                elif kind == "broll" and b.get("query"):
                    res = R.broll(b["query"], out, used_photos, line=se.TAG.sub("", b.get("text", "")))  # NASA for space; Pixabay places only where a channel allows it (decision 255)
                elif kind == "collage" and b.get("elements"):
                    els = []
                    for j, e in enumerate(b["elements"][:4]):
                        o = GEN / f"beat{i}_{j}"
                        r = (A.person_photo(e["name"], o) if e["kind"] == "person" else
                             R.logo(e["name"], o, e.get("domain", "")) if e["kind"] == "logo" else
                             R.real_photo(e.get("query") or e["name"], e.get("domain", ""), o, used=used_photos,
                                          line=se.TAG.sub("", b.get("text", "")), cut=not LIGHT))
                        if r:
                            els.append({"src": f"gen/{r['src']}", "cut": r.get("cut", e["kind"] == "person"), "kind": e["kind"],
                                        "label": e.get("label") or (e["name"] if e["kind"] != "logo" else "")})
                    if len(els) >= 2:
                        res = {"elements": els}
                elif kind == "document" and PROFILE.get("document_photo") and (dp := RF.document_photo(el, RF.shot_from_beat(b), out)):
                    spent += dp.pop("credits", COST["image"])  # our drawn paper, photographed on a desk (decision 172)
                    res, b["shot"] = {"src": dp["src"]}, "image"
                elif kind in ("stat", "checklist", "steps", "compare", "document"):
                    res = {}  # drawn by the renderer - no picture needed
                if res is None and kind in ("logo", "logo_vs"):
                    res = logo_fallback(b, i, out)  # real photos of the brands; else their names, joined as the line says
                elif res is None and kind in ("photo", "person", "broll") and PH.on() and \
                        (pp := PH.press_page(PH.beat_query(b) or se.TAG.sub("", b.get("text", "")), se.TAG.sub("", b.get("text", "")),
                                             out, browser, used_photos)):
                    res, b["shot"], b["url"] = pp, "website", pp["url"]  # the real article in the bot's browser (decision 272)
                    b["_fallback"] = f"{kind} not available - the real article page on {pp['source']} instead"
                    print(f"beat {i}: {b['_fallback']}")
                elif res is None and kind not in ("stat", "checklist", "steps", "compare", "document", "hook") and \
                        (vid := R.library_video(b.get("query") or se.TAG.sub("", b.get("text", "")), out, used_photos, line=se.TAG.sub("", b.get("text", "")))):
                    res, b["shot"] = vid, "broll"  # before an AI picture (decision 165)
                    b["_fallback"] = f"{kind} not available - used the team's own video"
                elif res is None and kind not in ("stat", "checklist", "steps", "compare", "document"):
                    prompt = b.get("visual_prompt") or literal_prompt(b)
                    if kind in ("person", "versus"):  # a real person with no real photo is never drawn by AI (27 Dec: an AI
                        # 'FTA Director-General'): the place the line is about, no face, and no name label
                        prompt = (f"The setting of this line, shown without any identifiable person: {se.TAG.sub('', b.get('text', ''))}. "
                                  "An office, building, desk or documents that fit it; people only from behind or out of focus, no portrait.")
                        for k in ("person_name", "person_name_b", "role", "label_a", "label_b"):
                            b.pop(k, None)
                    if kind != "hook" or b.get("visual_prompt") or kind in ("person", "versus"):
                        line = se.TAG.sub("", b["text"])
                        rf, more = reel_refs.for_shot(prompt, line, GEN) if PROFILE.get("image_refs") else ([], "")
                        res = A.ai_image(el, prompt + more, out, dark=sound.profile_for(script) in sound.DARK, line=line, refs=rf)
                        if res.get("src"):
                            reel_refs.made(prompt, GEN / res["src"])
                        spent += res.pop("credits", COST["image"])
                        if kind in ("screenshot", "person", "versus", "ai_video", "website", "photo", "broll", "collage"):
                            b["shot"] = "image"  # fell back
                            b["_fallback"] = f"{kind} not available - used an AI image instead"
            except Exception as e:  # noqa: BLE001 - never let one asset kill the reel
                print(f"beat {i} asset failed: {e}")
                res = None
            if PH.on() and kind in PH.ALT_KINDS:
                try:
                    alts[i] = PH.alternatives(i, b, se.TAG.sub("", b.get("text", "")), browser, used_photos)
                except Exception as e:  # noqa: BLE001 - choices are a bonus, never a failure
                    print(f"beat {i} other pictures failed: {e}")
            if res and i in long:
                try:
                    alt, cost = second_picture(b, i, res, el, used_photos, reel_refs, sound.profile_for(script) in sound.DARK)
                    spent += cost
                    if alt:
                        res["alt"] = alt
                        print(f"beat {i}: long shot - a second picture for its second half ({alt['src']})")
                except Exception as e:  # noqa: BLE001 - the reel still works with one picture
                    print(f"beat {i} second picture failed: {e}")
            if res:
                for k in ("src", "srcB"):
                    if res.get(k):
                        res[k] = f"gen/{res[k]}"
                assets[i] = res
        browser.close()
    if PH.on():
        PH.save(alts)

    cover = cover_assets(script, used_photos, beats=[assets[k]["src"] for k in sorted(assets) if (assets[k] or {}).get("src")][:2])
    if cover:
        spent += cover.pop("_credits", 0)
    if not (GEN / "music.mp3").exists():
        m, mcost = sound.make_music(el, script, words, GEN / "music.mp3")
        spent += mcost
    lib_music, lib_sfx = pick_library_audio(script.get("pillar", se.DEFAULT_PILLAR), dark=sound.profile_for(script) in sound.DARK)
    music = "gen/music.mp3" if (GEN / "music.mp3").exists() else lib_music
    reel_sfx, stingers, scost = sound.make_sfx(el, script, words, GEN)
    spent += scost
    # Visual punchlines: verified cut-outs (sticker library -> AI -> checked search) popping on their words
    stickers = []
    wanted = sound.sticker_times(script, words)[:10] if PROFILE["look"].get("stickers", True) else []  # look.json "stickers": false = none (decision 184)
    for j, (bi, st, at) in enumerate(wanted):  # lists (up to 4 a beat) + metaphors
        try:
            r = R.sticker(st["query"], GEN / f"sticker{j}", el=el)
            spent += (r or {}).get("credits", 0)
            if r and r.get("src"):
                stickers.append({"at": round(at - 0.05, 3), "beat": bi, "src": f"gen/{r['src']}", "cut": True,
                                 "placement": st.get("placement") or "free", "query": st["query"], "sfx": st.get("sfx")})
        except Exception as e:  # noqa: BLE001
            print(f"sticker {st.get('query')} failed: {e}")
    sfx_files = {**lib_sfx, **reel_sfx}
    edl = build(script, words, assets, "gen/voice.mp3", music)
    look = PROFILE["look"]
    edl["theme"] = look["theme"]  # the channel's colours travel with the EDL - the renderer has no per-channel code
    apply_speaker(edl, look)
    apply_interview(edl, script, words)
    styles = look.get("cutout_styles") or {}
    edl["cutoutStyle"] = styles.get(script.get("pillar"), styles.get("default", "neon"))
    edl["captionStyle"] = script.get("caption_style") or "block"
    if script.get("takeaways") and look.get("takeaway_card", True):  # closing "SAVE THIS" card (saves + rewatch)
        end = edl["durationSec"]
        ask = no_tags(script.get("comment_prompt", "")) if look.get("takeaway_comment") else ""
        card = 3.8 if ask else 2.8  # a second more to read the comment question (owner, 21 Dec)
        edl["shots"].append({"type": "takeaway", "start": end, "end": round(end + card, 3), "hideCaptions": True,
                             "takeaways": [no_tags(t) for t in script["takeaways"][:4]], "text": no_tags(script.get("lesson", "")),
                             **({"follow": look["follow_line"]} if look.get("follow_line") else {}),
                             **({"ask": ask[:160]} if ask else {})})
        edl["durationSec"] = round(end + card, 3)
    if look.get("outro"):  # brand end slate: blurred last picture + logo animation + call to action + sonic logo
        add_outro(edl, script, look["outro"], el)
    if script.get("series"):
        edl["series"] = script["series"]
    if cover:
        # covers A/B for Instagram/Facebook + the video's first beat uses the same design (TikTok/YouTube frame)
        for lay in ("a", "b"):
            c_lay = {k: v for k, v in cover.items() if k != "texture_b"}
            if lay == "b" and cover.get("texture_b"):
                c_lay["texture"] = cover["texture_b"]
            (GEN / f"cover-{lay}.json").write_text(json.dumps({**c_lay, "layout": "left" if lay == "a" else "center",
                                                               "theme": look["theme"]}))
        if cover.get("person") or cover.get("logo"):
            first = edl["shots"][0]
            edl["shots"][0] = {k: first[k] for k in ("start", "end")} | {"type": "cover", "hideCaptions": True,
                                                                          "cover": {**{k: v for k, v in cover.items() if k != "texture_b"}, "layout": "left"},
                                                                          # kept so a long opening can cut to it (split_long_shots)
                                                                          **({"beatShot": first} if first.get("src") and look.get("hook_seconds") else {})}
    if PROFILE.get("website_clips") and any(b.get("clip") for b in script.get("beats") or []) and not se.is_interview(script):  # interview layout: a clip there left an empty frame (26 Dec)
        from pipeline import webrec
        for note in webrec.auto_clips(edl, script, GEN, light=LIGHT):
            print(note)
            summary(f"- {note}\n")
    if PROFILE.get("map_shots") and any(isinstance(b.get("map"), dict) for b in script.get("beats") or []) and not se.is_interview(script):  # interview layout: a clip there left an empty frame (26 Dec)
        from pipeline import mapshot
        for note in mapshot.auto_maps(edl, script, GEN, look["theme"], country=PROFILE.get("map_country", "")):
            print(note)
            summary(f"- {note}\n")
    ser = ((PROFILE.get("formats") or {}).get("series") or {}).get(edl.get("series") or "") or {}
    if ser.get("needs_map") and not any(str(s_.get("source", "")).startswith("map:") for s_ in edl["shots"]):
        print(f"series badge '{edl['series']}' dropped: no map shot made it into this reel")  # it promised a map (20 Dec)
        edl.pop("series", None)
    if PROFILE.get("flags") and any(b.get("flags") for b in script.get("beats") or []):  # decision 281
        from pipeline import flags as FL
        for note in FL.apply(edl, script):
            print(note)
    if PROFILE.get("logo_overlays") and any(b.get("logo_overlay") for b in script.get("beats") or []):  # decision 236
        from pipeline import logo_overlay
        for note in logo_overlay.apply(edl, script, GEN):
            print(note)
            summary(f"- {note}\n")
    real = sum(1 for s_ in edl["shots"] if s_["type"] in ("screenshot", "website", "logo", "logovs", "cutout", "vs", "photo", "collage", "stat")
               or (s_["type"] == "video" and s_.get("source")))
    summary(f"Real-world shots: **{real}/{len(edl['shots'])}**\n")
    if sfx_files:
        edl["sfxFiles"] = sfx_files
    stickers, sticker_cues, scost = place_stickers(edl, stickers, el, dark=sound.profile_for(script) in sound.DARK)
    spent += scost
    edl["sfx"] = edl.get("sfx", []) + stingers + sticker_cues
    if stickers:
        edl["stickers"] = stickers
    if music.startswith("http") or music.startswith("gen/"):
        edl["music"].update(volume=0.3, duckVolume=0.18)  # audible under the voice, not buried
    (GEN / "edl.json").write_text(json.dumps(edl, indent=2))
    summary(f"## 🎬 Media\n\n{len(assets)} visuals · {edl['durationSec']}s · **ElevenLabs credits spent: {spent:,}**\n")
    # "made" (with the video link) is set by make-reel.yml after the render (`topics.py made`): storyboard reels render later
    from pipeline import qa
    notes = qa.check(script, edl)  # free pre-publish checks; shown on the video card
    if notes:
        summary("## 🔍 QA\n\n" + "\n".join(f"- {n}" for n in notes) + "\n")
    save("media.json", {"credits": spent, "duration": edl["durationSec"], "title": script["title"],
                        "location": script.get("location"), "caption": script.get("caption_full") or script.get("caption"),
                        **({"qa": notes} if notes else {})})
    return edl


def place_stickers(edl: dict, stickers: list[dict], el: ElevenLabs, dark: bool) -> tuple[list[dict], list[dict], int]:
    """Smart placement (no covering of unread text/captions/faces) + one matching sound per placed sticker."""
    from pipeline import sticker_layout, vision
    if not stickers:
        return [], [], 0
    zones: dict[int, list[dict]] = {}
    for si, sh in enumerate(edl["shots"]):  # what's baked into full-frame pictures that carry a sticker
        if sh["type"] not in ("image", "video", "hook") or not str(sh.get("src", "")).startswith("gen/"):
            continue
        if not any(sh["start"] <= st["at"] < sh["end"] for st in stickers):
            continue
        src = ROOT / "render" / "public" / sh["src"]
        if sh["type"] == "video":
            frame = GEN / f"frame{si}.png"
            subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-ss", "1", "-i", str(src), "-frames:v", "1", str(frame)],
                           check=False)
            src = frame
        if src.exists():
            zones[si] = vision.zones(src)
            print(f"shot {si} zones: {[(z['kind'], z['label']) for z in zones[si]]}")
    placed = sticker_layout.layout(edl, stickers, zones)
    beats = [st["beat"] for st in placed]
    cues, spent = [], 0
    for j, st in enumerate(placed):
        listed = beats.count(st["beat"]) > 1
        prompt = st.get("sfx") or st["query"]
        if dark and "eerie" not in prompt and "ominous" not in prompt:
            prompt = f"distant, tonal, slightly eerie {prompt}"
        try:
            (GEN / f"sticker{j}.mp3").write_bytes(el.sound_effect(prompt[:120], 0.8 if listed else 1.2, prompt_influence=0.7))
            cues.append({"at": round(st["at"] + 0.05, 3), "type": "stinger", "src": f"gen/sticker{j}.mp3",
                         "volume": 0.5 if listed else 0.6})
            spent += sound.COST["sfx"]
        except Exception as e:  # noqa: BLE001
            print(f"sticker sound '{prompt}' failed: {str(e)[:120]}")
        print(f"sticker '{st['query']}' at {st['at']:.1f}s -> ({st['x']},{st['y']}) size {st['size']}"
              f"{' [list]' if listed else ''}{' [on]' if st.get('placement') == 'on' else ''}")
    return [{k: st[k] for k in ("at", "dur", "src", "cut", "x", "y", "size", "r")} for st in placed], cues, spent


def apply_speaker(edl: dict, look: dict) -> None:
    """look.json -> speaker: the channel's own person in the top-left corner for the whole reel (still photo, name,
    title, live voice bars; decision 282). Off when the block is missing, `enabled` is false or there is no photo."""
    sp = look.get("speaker") or {}
    if sp.get("enabled", True) and sp.get("photo"):
        edl["speaker"] = {k: sp[k] for k in ("photo", "name", "title", "company", "label", "focus") if sp.get(k)}
    else:
        edl.pop("speaker", None)


PICTURE_SHOTS = ("image", "photo", "screenshot", "website", "cutout")


def interview_backdrop() -> str:
    """The skyline behind an interview reel: one Pixabay clip (stock allowed for this format only, owner 23 Dec 2026),
    cached for the run. "" = none found (the cards then sit on the channel's paper background)."""
    p = GEN / "interview_bg.mp4"
    if p.exists():
        return f"gen/{p.name}"
    from pipeline import stock_place
    r = stock_place.place_video((PROFILE.get("cast") or {}).get("bg_query") or "Dubai skyline", GEN / "interview_bg",
                                line="city skyline behind an interview", allow=True)
    return f"gen/{r['src']}" if r and r.get("src") else ""


def apply_interview(edl: dict, script: dict, words: list) -> None:
    """Interview reels (owner, 23 Dec 2026): every spoken shot becomes an interview beat - the host's turn shows his
    question at the top, the guest's turn shows the line's picture (or its fact card) in the middle - with the two
    portrait cards over the skyline (render/src/components/Interview.tsx). The speaker badge is off. The cover, the
    SAVE THIS card and the end slate stay as they are."""
    if not se.is_interview(script):
        return
    cast = PROFILE["cast"]
    beats = script["beats"]
    ws = sound.strip_tags(words)
    if not ws:
        return
    starts = sound._beat_starts(script, ws)
    ends = starts[1:] + [ws[-1].end + 1.0]
    for i, sh in enumerate(edl["shots"]):
        if sh["type"] in ("cover", "takeaway", "outro"):
            continue
        mid = (sh["start"] + sh["end"]) / 2
        bi = next((j for j in range(len(beats)) if starts[j] <= mid < ends[j]), len(beats) - 1)
        b = beats[bi]
        turn = b.get("speaker") if b.get("speaker") in ("host", "guest") else "guest"
        new = {"type": "interview", "start": sh["start"], "end": sh["end"], "turn": turn, "transitionIn": "none"}
        if turn == "host":
            new["question"] = no_tags(b.get("text", "")).strip()[:110]
        else:
            if b.get("fact"):
                new["fact"] = no_tags(b["fact"]).strip()[:90]
            if sh["type"] in PICTURE_SHOTS and str(sh.get("src", "")).endswith((".png", ".jpg", ".jpeg", ".webp")):
                new["src"] = sh["src"]
                if sh["type"] in ("image", "photo", "cutout", "hook"):  # pictures fill the frame around their middle
                    new["fit"] = "center"
        edl["shots"][i] = new
    keys = ("photo", "name", "label", "title", "focus")
    edl["interview"] = {"host": {k: cast["host"][k] for k in keys if cast["host"].get(k)},
                        "guest": {k: cast["guest"][k] for k in keys if cast["guest"].get(k)},
                        "middle": cast.get("middle") or "picture"}
    bg = interview_backdrop()
    if bg:
        edl["interview"]["bg"] = bg
    edl.pop("speaker", None)


def add_outro(edl: dict, script: dict, cfg: dict, el) -> None:
    """Append the channel's end slate. Background = the reel's last real picture (blurred by the template)."""
    end = edl["durationSec"]
    dur = float(cfg.get("duration", 3.8))
    last = next((s for s in reversed(edl["shots"]) if s.get("src") and s["type"] not in ("outro", "takeaway")), None)
    bg = {}
    if last:
        bg = {"bgVideo": last["src"]} if last["type"] == "video" else {"bg": last["src"]}
    outro = {"icon": cfg["icon"], "wordmark": cfg["wordmark"], "action": cfg["action"], "url": cfg.get("url", ""),
             **({"contact": cfg["contact"]} if cfg.get("contact") else {}),
             **({"keepColour": True} if cfg.get("keep_colour") else {}),
             "cta": no_tags(script.get("cta_hook") or cfg.get("cta", "")), **bg}
    shot = {"type": "outro", "start": end, "end": round(end + dur, 3), "hideCaptions": True, "outro": outro}
    sting = brand_sting(el, cfg)
    if sting:
        shot["sound"] = sting
    edl["shots"].append(shot)
    edl["durationSec"] = round(end + dur, 3)


def brand_sting(el, cfg: dict) -> str | None:
    """The channel's sonic logo: generated once (one sound effect, ~100 credits) and cached in the R2 library."""
    if not cfg.get("sting"):
        return None
    rel = f"library/brand/{PROFILE['id']}/sting.mp3"
    try:
        r = requests.get(f"{discord.MEDIA}/{rel}", timeout=20)
    except Exception:  # noqa: BLE001
        r = None
    if r is not None and r.status_code == 200 and len(r.content) > 5000:
        (GEN / "sting.mp3").write_bytes(r.content)
        return "gen/sting.mp3"
    if el is None:
        return None
    try:
        (GEN / "sting.mp3").write_bytes(el.sound_effect(cfg["sting"][:400], float(cfg.get("sting_seconds", 4)), prompt_influence=0.8))
        lib = GEN / "brand"
        lib.mkdir(exist_ok=True)
        (lib / "sting.mp3").write_bytes((GEN / "sting.mp3").read_bytes())
        subprocess.run(["scripts/publish-to-r2.sh", f"library/brand/{PROFILE['id']}", str(lib / "sting.mp3")], check=False,
                       env={**os.environ, "R2_NO_STAMP": "1", "GITHUB_STEP_SUMMARY": "/dev/null"}, stdout=subprocess.DEVNULL)
        print("brand sting generated and cached in the library")
        return "gen/sting.mp3"
    except Exception as e:  # noqa: BLE001
        print(f"brand sting skipped: {str(e)[:160]}")
        return None


VS_WORDS = re.compile(r"\b(vs\.?|versus|against|rivals?|battle|fight|war|beats?|beat)\b", re.I)


def logo_fallback(b: dict, i: int, out: Path) -> dict | None:
    """A logo could not be found. Prefer real photos of the brand(s) (a building, a product) over a text slide, and never
    put words on screen the narrator does not say ("DIFC VS ADGM" while the line says "DIFC and ADGM")."""
    names = [n for n in (b.get("brand"), b.get("brand_b")) if n]
    line = se.TAG.sub("", b.get("text", "")).strip()
    try:
        if len(names) == 1:
            # the organisation itself, then its building (government bodies rarely have a findable logo - 15 Dec)
            for q, dom in ((names[0], b.get("domain", "")), (f"{names[0]} headquarters building", "")):
                r = R.real_photo(q, dom, out, line=line, cut=not LIGHT, tall=LIGHT)
                if r and r.get("src"):
                    b["shot"], b["_fallback"] = "photo", f"no {names[0]} logo found - used a real photo instead"
                    return r
        else:
            els = []
            for j, n in enumerate(names):
                r = R.logo(n, GEN / f"beat{i}_{j}") or R.real_photo(n, "", GEN / f"beat{i}_{j}")
                if r:
                    els.append({"src": f"gen/{r['src']}", "cut": r.get("cut", False), "kind": "photo", "label": n})
            if len(els) == 2:
                b["shot"], b["_fallback"] = "collage", f"no {' / '.join(names)} logos found - used real photos instead"
                return {"elements": els}
    except Exception as e:  # noqa: BLE001
        print(f"beat {i} logo fallback failed: {e}")
    if LIGHT and len(names) == 1 and line:
        # not the bare name on empty paper ("nothing to look at for 4 seconds", owner 15 Dec): the spoken line, which
        # names the organisation, as a large statement card - the same fallback as an unshowable page (decision 198)
        b["shot"] = "website"
        b["_fallback"] = f"no {names[0]} logo or photo found - the line as a statement card instead"
        return {"statement": line[:220]}
    joiner = " VS " if VS_WORDS.search(se.TAG.sub("", b.get("text", ""))) else " & "
    b["shot"] = "hook"  # last resort: the names as a big headline
    b["headline"] = joiner.join(names).upper()
    b["_fallback"] = f"no {' / '.join(names)} logo or photo found - shows the name{'s' if len(names) > 1 else ''} as text"
    return None


def cover_assets(script: dict, used: set | None = None, beats: list | None = None) -> dict | None:
    c = script.get("cover") or {}
    if not c.get("text"):
        return None
    out = {"text": no_tags(c["text"])}
    try:
        if c.get("person"):  # globally famous figure who IS the story
            r = A.person_photo(c["person"], GEN / "cover_person")
            if r and R.single_subject(GEN / Path(r["src"]).name):
                out["person"] = f"gen/{r['src']}"
        if c.get("object") and re.search(r"\b(paper|sheet|document|letter|deed|certificate|contract|form)s?\b", c["object"], re.I):
            print(f"cover hero '{c['object']}' skipped: a sheet of paper looks empty on a cover - words on the backdrop")
            c = {**c, "object": ""}
        if c.get("object") and PROFILE["look"].get("cover_cutout") is False:  # Shortlist: words on the backdrop (decision 204)
            print(f"cover hero '{c['object']}' not made: this channel's covers carry no cut-out unless the owner asks on the cover card")
            c = {**c, "object": ""}
        if not out.get("person") and c.get("object"):  # default hero: the thing the story is about
            r = R.sticker(c["object"], GEN / "cover_object", el=ElevenLabs())
            if r:
                out["_credits"] = r.get("credits", 0)
            if r and r.get("src"):
                out["person"] = f"gen/{r['src']}"
        if c.get("brand"):
            r = R.logo(c["brand"], GEN / "cover_logo")
            if r:
                out["logo"] = f"gen/{r['src']}"
        r = None
        from pipeline.reedit import past_story
        if PROFILE["look"].get("cover_style") == "photo":  # bright real photo of the story's place behind the words
            loc = script.get("location") or {}
            from pipeline.reedit import past_story
            if past_story(script):  # a story from history never gets a modern skyline behind it (Kublai Khan had DIFC)
                q = c.get("place") or (script.get("cover") or {}).get("object", "")
            else:
                q = c.get("place") or (f"{loc.get('city')} skyline daytime" if loc.get("city")
                                       else PROFILE["look"].get("cover_photo_default", "Dubai skyline daytime"))
            r = R.real_photo(q, "", GEN / "cover_photo", cut=False, used=used) if q else None  # not a photo this reel also shows (decision 183)
            r = r if r and r.get("src") else None
            if r:  # cover B gets its own photo of the same place (owner, 20 Dec: "covers A and B have no difference")
                rb = R.real_photo(q, "", GEN / "cover_photo_b", cut=False, used=used)
                if rb and rb.get("src") and rb["src"] != r["src"]:
                    out["texture_b"] = f"gen/{rb['src']}"
        tried = locals().get("q")
        past = PROFILE["look"].get("cover_style") == "photo" and past_story(script)
        if not r and PROFILE["look"].get("cover_style") == "photo" and beats:
            # the reel's own opening picture, AI or real: it matches the first beat (owner, 30 Dec: the AI key handover
            # was "great and relevant"; a pen on paper or a random skyline is not)
            out["texture"] = beats[0] if beats[0].startswith("gen/") else f"gen/{beats[0]}"
            if len(beats) > 1:
                out["texture_b"] = beats[1] if beats[1].startswith("gen/") else f"gen/{beats[1]}"
            print("cover photo: the reel's opening picture")
            r = {"src": out["texture"][4:]}
        if not r and PROFILE["look"].get("cover_style") == "photo" and not past:  # never the old AI texture (owner, 30 Dec)
            for q in [x for x in (PROFILE["look"].get("cover_photo_default") or "Dubai skyline daytime", "Dubai skyline",
                                  "Dubai Marina daytime") if x != tried]:
                r = R.real_photo(q, "", GEN / "cover_photo", cut=False, used=used)
                r = r if r and r.get("src") else None
                if r:
                    print(f"cover photo: '{c.get('place')}' not found, used '{q}'")
                    break
        if not r and PROFILE["look"].get("cover_style") == "photo":
            print("::warning::no real cover photo found - the cover keeps words on plain paper, no AI texture")
        r = r or (None if PROFILE["look"].get("cover_style") == "photo" else
                  R.texture(c.get("texture", PROFILE["look"].get("default_texture", "servers")), GEN / "cover_texture", el=ElevenLabs()))
        if r:
            out["texture"] = f"gen/{r['src']}"
    except Exception as e:  # noqa: BLE001
        print(f"cover assets failed: {e}")
    if script.get("series"):
        out["series"] = script["series"]
    return out


def pick_library_audio(pillar: str, dark: bool = False) -> tuple[str, dict]:
    """Music matched to the pillar + one random variant per SFX type, from the R2 library (fallback: bundled)."""
    import random
    try:
        man = requests.get(f"{discord.MEDIA}/library/manifest.json", timeout=20).json()
        pool = [] if dark else [t for cat in PROFILE.get("music_pool") or [] for t in man["music"].get(cat, [])]
        dark_tracks = [t for cat in (PROFILE.get("audio") or {}).get("dark_library_categories") or [] for t in man["music"].get(cat, [])]
        tracks = pool or (dark_tracks if dark else []) or man["music"].get(pillar) or [t for ts in man["music"].values() for t in ts]
        music = f"{discord.MEDIA}/{random.choice(tracks)}"
        sfx = {k: f"{discord.MEDIA}/{random.choice(v)}" for k, v in man.get("sfx", {}).items() if v}
        return music, sfx
    except Exception as e:  # noqa: BLE001
        print(f"audio library unavailable, using bundled placeholders: {e}")
        return "sample/sfx/music.wav", {}


def remember(script: dict) -> None:
    f = profile.covered_file(PROFILE)
    f.parent.mkdir(parents=True, exist_ok=True)
    data = json.loads(f.read_text()) if f.exists() else []
    data.append({"title": script["title"], "pillar": script["pillar"], "date": datetime.now(timezone.utc).date().isoformat(),
                 "format": script.get("format"), "hook_style": script.get("hook_style"),
                 "caption_style": script.get("caption_style"), "series": script.get("series")})
    f.write_text(json.dumps(data, indent=2, ensure_ascii=False))


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--mode", choices=["scout", "script", "voice", "full"], default="script")
    ap.add_argument("--voice-style", default="default", choices=list(VOICE_STYLES))
    ap.add_argument("--voice-run", default="", help="reuse the approved voice from this run id")
    ap.add_argument("--music-run", default="", help="voice mode: keep the music from this earlier voice run")
    ap.add_argument("--prev-voice-run", default="", help="voice mode: the take this one replaces (button to go back to it)")
    ap.add_argument("--scout-url", default="", help="pick a topic from a previous scout.json")
    ap.add_argument("--pick", type=int, default=0)
    ap.add_argument("--revise-url", default="", help="revise a previous script.json using --feedback")
    ap.add_argument("--feedback", default="")
    ap.add_argument("--topic", default="")
    ap.add_argument("--focus", default="")
    ap.add_argument("--count", type=int, default=5)
    ap.add_argument("--script-file", default="", help="reuse an approved script.json instead of writing a new one")
    ap.add_argument("--edits", default="", help="with --script-file: JSON of the owner's exact edits (replace pairs or a whole narration)")
    ap.add_argument("--replan", action="store_true", help="with --script-file: same narration, new shot plan (current rules)")
    ap.add_argument("--no-ai-video", action="store_true")
    ap.add_argument("--remember", action="store_true", help="only record the covered topic (run after a successful render)")
    a = ap.parse_args()
    WORK.mkdir(exist_ok=True)
    if a.remember and not a.script_file and (WORK / "script.json").exists():
        remember(json.loads((WORK / "script.json").read_text()))
        return 0
    if a.mode == "scout":
        discord.topics(scout_stage(a.focus.strip(), max(3, min(10, a.count))))
        return 0
    if a.script_file:
        script = json.loads(Path(a.script_file).read_text())
        save("script.json", script)
        if a.replan:
            replan_stage(script, music_run=a.music_run)
            return 0
        if a.edits:
            edit_stage(script, json.loads(a.edits))
            return 0
    elif a.revise_url:
        script = script_stage(None, "", revise=requests.get(a.revise_url, timeout=30).json(), feedback=a.feedback)
    elif a.scout_url:
        cands = requests.get(a.scout_url, timeout=30).json()
        script = script_stage(cands[min(a.pick, len(cands) - 1)], "")
    else:
        script = script_stage(a.topic.strip(), a.focus.strip())
    if a.mode in ("voice", "full") and PROFILE.get("voice_ready") is False:  # decision 239: no paid voice before phase 2
        summary(f"## ⛔ No voice yet\n\n{PROFILE['name']} has no voice set up yet (profile voice_ready = false), so nothing was "
                "recorded and no ElevenLabs credits were spent. The script is kept as it is.\n")
        discord.error("voice", f"{PROFILE['name']}: the voice is not set up yet (phase 2) - nothing recorded, no credits spent.")
        return 1
    if a.mode == "voice":
        if GEN.exists():
            shutil.rmtree(GEN)
        voice_stage(script, a.voice_style, music_run=a.music_run, prev_run=a.prev_voice_run)
    if a.mode == "full":
        if GEN.exists():
            shutil.rmtree(GEN)
        media_stage(script, ai_video=not a.no_ai_video, voice_run=a.voice_run)
    if a.remember:
        remember(script)
    return 0


if __name__ == "__main__":
    sys.exit(main())
