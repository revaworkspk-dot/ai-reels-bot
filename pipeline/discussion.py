"""Shortlist Discussions (owner, 23 Dec 2026): Fahad brings a real (anonymised) query, Sara explains it, Fahad asks
follow-ups until it is fully answered. Its own engine and its own rules - none of the reel rules (no 6-word opening, no
word cap, names and greetings welcome); the facts rules stay. Rules: docs/channels/shortlist-discussions.md.

Scripts live in discussions/<channel>/<name>.json (turns: speaker host|guest, text, fact). Steps, each after the owner's yes:
  card  <spec>   post the whole conversation to Discord for reading (no credits)
  tone  <spec>   voice only the first `tone_turns` turns (intro + one follow-up) so the owner can set the tone by ear
  full  <spec>   voice the whole conversation (after the tone is approved)
  video <spec>   the vertical video's shot list from that voice (render: Remotion `Reel` with gen/discussion.json)
"""
from __future__ import annotations

import argparse
import json
import os
from pathlib import Path

from pipeline import discord, profile, two_voice

ROOT = Path(__file__).resolve().parent.parent
WORK = ROOT / "work" / "discussion"
PROFILE = profile.load()
STYLE = {**dict(stability=0.5, similarity=0.8, style=0.0, speed=1.0), **(PROFILE.get("voice_settings") or {})}


def load(spec: str) -> dict:
    d = json.loads((ROOT / spec).read_text())
    for t in d["turns"]:
        assert t.get("speaker") in ("host", "guest") and t.get("text", "").strip(), f"bad turn: {t}"
    return d


def names() -> dict:
    cast = PROFILE["cast"]
    return {k: cast[k]["name"].split()[0] for k in ("host", "guest")}


def transcript(d: dict, upto: int | None = None) -> str:
    n = names()
    return "\n".join(f"**{n[t['speaker']]}:** {t['text']}" + (f"\n  🟥 _{t['fact']}_" if t.get("fact") else "")
                     for t in d["turns"][:upto])


def words(d: dict, upto: int | None = None) -> int:
    return sum(len(t["text"].split()) for t in d["turns"][:upto])


def card(spec: str) -> None:
    d = load(spec)
    secs = round(words(d) / 2.5)  # ~150 spoken words a minute
    head = (f"## 🎙️ Discussion script: {d['title']}\n{len(d['turns'])} turns · {words(d)} words · about "
            f"{secs // 60}:{secs % 60:02d}\n")
    body = transcript(d)
    src = "\n".join(f"- {s['title']}" for s in d.get("sources", []))
    discord.post(head)
    chunk = ""
    for line in (body + "\n\n**Sources**\n" + src).split("\n"):  # Discord: 2000 characters a message
        if len(chunk) + len(line) > 1900:
            discord.post(chunk)
            chunk = ""
        chunk += line + "\n"
    if chunk.strip():
        discord.post(chunk)
    print(head + body)


def full(spec: str) -> None:
    tone(spec, whole=True)


def tone(spec: str, whole: bool = False) -> None:
    from pipeline.elevenlabs_client import ElevenLabs
    d = load(spec)
    k = len(d["turns"]) if whole else int(d.get("tone_turns") or 4)
    turns = d["turns"][:k]
    # a conversation runs quicker than a reel (owner): sped up after voicing, as eleven_v3 ignores its speed setting
    out, _, chars, spans = two_voice.voice(ElevenLabs(), turns, PROFILE["cast"], STYLE, WORK,
                                           gap=tuple(d.get("gap") or (0.45, 0.9)), tempo=float(d.get("tempo") or 1.1),
                                           seed=spec)
    mp3 = WORK / ("discussion_voice.mp3" if whole else "tone_sample.mp3")
    (WORK / "words.json").write_text(json.dumps({"words": [w.__dict__ for w in _], "spans": spans}))
    out.replace(mp3)
    secs = spans[-1]["end"] if spans else 0
    if whole:
        msg = (f"## 🎧 Full discussion voice: {d['title']}\n{k} turns, {int(secs // 60)}:{int(secs % 60):02d}, "
               f"{chars} voice characters. Listen through; the vertical video is built only after you're happy.")
    else:
        msg = (f"## 🎧 Tone sample: {d['title']}\nThe intro and the first follow-up only ({k} turns, {secs:.0f}s, "
               f"{chars} voice characters). Listen for the tone: pace, warmth, the pauses between Fahad and Sara. "
               f"The rest is voiced only after you're happy.\n\n{transcript(d, k)}")
    discord.post(msg[:1990], file=str(mp3))
    print(msg)
    print(f"spans: {spans}")


def prep(spec: str) -> None:
    """Hand a finished discussion video to the normal publishing step (pipeline/publish.py reads
    <reels>/<run>/reel.mp4, script.json and cover.png): writes work/discussion/publish/script.json; the workflow copies
    the video and a cover still next to it. Run id = the video build's run (env VIDEO_RUN)."""
    from pipeline import location as LOC, make_reel as MR
    d = load(spec)
    secs = float(os.environ.get("VIDEO_SECONDS") or 0)
    script = {"title": d["title"], "caption": d["caption"], "takeaways": d.get("takeaways") or [],
              "share_line": d.get("share_line", ""), "comment_prompt": d.get("comment_prompt", ""),
              "hashtags": d.get("hashtags") or [], "sources": d.get("sources") or [], "pillar": d.get("pillar", ""),
              "format": "discussion", "duration": secs, "narration": " ".join(t["text"] for t in d["turns"])}
    LOC.fix(script, PROFILE)
    script["caption_full"] = MR.full_caption(script)
    out = WORK / "publish"
    out.mkdir(parents=True, exist_ok=True)
    (out / "script.json").write_text(json.dumps(script, indent=1, ensure_ascii=False))
    print(script["caption_full"])


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("cmd", choices=["card", "tone", "full", "video", "prep"])
    ap.add_argument("spec")
    a = ap.parse_args()
    if not PROFILE.get("cast"):
        raise SystemExit(f"channel {os.environ.get('CHANNEL', 'ai')} has no cast")
    {"card": card, "tone": tone, "full": full, "video": video, "prep": prep}[a.cmd](a.spec)



# ---------------------------------------------------------------- the vertical video (owner's go, 23 Dec 2026)
PUB = ROOT / "render" / "public"
GEN = PUB / "gen"


def turn_times(d: dict, words: list, spans: list) -> list[float]:
    """Start time of each turn: the words of one take (a run of same-speaker turns) are shared out by word count."""
    from pipeline.elevenlabs_client import TimedWord
    from pipeline.sound import spoken_count
    ws = [TimedWord(**w) if isinstance(w, dict) else w for w in words]
    starts, k = [], 0
    for sp, (speaker, texts) in zip(spans, two_voice.groups(d["turns"])):
        inside = [w for w in ws if sp["start"] - 0.05 <= w.start <= sp["end"] + 0.05]
        idx = 0
        for t in texts:
            starts.append(inside[min(idx, len(inside) - 1)].start if inside else sp["start"])
            idx += spoken_count(t)
        k += len(texts)
    starts[0] = 0.0
    return starts


BG_QUERIES = ["Dubai skyline", "business meeting office", "Dubai Marina", "Sheikh Zayed Road",
              "warehouse packing boxes", "Downtown Dubai night", "Burj Khalifa", "Dubai business district"]


def backdrops(total: float, every: float = 20.0, t0: float = 0.0, queries: list | None = None) -> list[dict]:
    """A different Pixabay clip about every 20 s (owner, 23 Dec 2026: "multiple videos in back ground, one video per
    20 seconds"); stock is allowed for this format only (decision 296). Same clip never twice."""
    import hashlib
    from pipeline import stock_place
    queries = queries or PROFILE["cast"].get("bg_queries") or BG_QUERIES  # a script's own `bg_queries` first
    n = max(1, round((total - t0) / every))
    clips, seen = [], set()
    for q in queries:
        if len(clips) >= n:
            break
        r = stock_place.place_video(q, GEN / f"disc_bg{len(clips)}", line=f"{q}, background of a business conversation (no Christmas or other holiday scenes, no printed sale or advert text)", allow=True)
        if not r or not r.get("src"):
            print(f"background: nothing for {q!r}")
            continue
        h = hashlib.md5((GEN / r["src"]).read_bytes()).hexdigest()
        if h in seen:
            continue
        seen.add(h)
        clips.append(f"gen/{r['src']}")
        print(f"background {len(clips)}: {q}")
    if not clips:
        return []
    step = (total - t0) / len(clips)
    return [{"src": c, "start": round(t0 + k * step, 3), "end": round(t0 + (k + 1) * step, 3)} for k, c in enumerate(clips)]


def video(spec: str) -> None:
    """Shot list for the renderer from the voiced discussion (work/discussion/words.json + discussion_voice.mp3):
    one interview beat per turn, the two portrait cards over Dubai clips that change about every 20 s, the Shortlist tab
    top-left, Fahad's question strip, Sara's fact card, captions, composed music, SAVE THIS card and the end slate.
    No web page shots (owner: unreadable at this size)."""
    import shutil
    from pipeline import make_reel as MR, sound
    from pipeline.elevenlabs_client import ElevenLabs, TimedWord
    d = load(spec)
    data = json.loads((WORK / "words.json").read_text())
    words, spans = data["words"], data["spans"]
    GEN.mkdir(parents=True, exist_ok=True)
    starts = turn_times(d, words, spans)
    # Opening card (owner, 24 Dec 2026): the question in big words lands with a boom and a punch-in, like the reels'
    # opening, before Fahad speaks; the voice and everything after it move back by the card's length.
    hook = float(d.get("hook_seconds") or 2.2) if d.get("hook") else 0.0
    if hook:
        import subprocess
        ms = int(hook * 1000)
        subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", str(WORK / "discussion_voice.mp3"), "-af",
                        f"adelay={ms}|{ms}", "-b:a", "128k", str(GEN / "voice.mp3")], check=True)
        words = [{**w, "start": round(w["start"] + hook, 3), "end": round(w["end"] + hook, 3)} for w in words]
        spans = [{**sp, "start": round(sp["start"] + hook, 3), "end": round(sp["end"] + hook, 3)} for sp in spans]
        starts = [round(x + hook, 3) for x in starts]
    else:
        shutil.copy(WORK / "discussion_voice.mp3", GEN / "voice.mp3")
    end_voice = spans[-1]["end"]
    shots = []
    for i, t in enumerate(d["turns"]):
        s0 = starts[i]
        s1 = starts[i + 1] if i + 1 < len(starts) else end_voice + 0.6
        sh = {"type": "interview", "start": round(s0, 3), "end": round(s1, 3), "turn": t["speaker"], "transitionIn": "none"}
        if t["speaker"] == "host":
            sh["question"] = t.get("q") or t["text"][:110]
        else:
            if t.get("fact"):
                sh["fact"] = t["fact"]
            if t.get("fact_label"):
                sh["factLabel"] = t["fact_label"]
            if t.get("big"):  # one big red figure or name (owner: "mix the middle")
                sh["big"] = t["big"]
        shots.append(sh)
    if hook:
        shots.insert(0, {"type": "hook", "start": 0.0, "end": hook, "text": d["hook"], "entry": "slam",
                         "transitionIn": "none", "hideCaptions": True})
    look = json.loads((ROOT / "channels" / PROFILE["id"] / "look.json").read_text())
    cast = PROFILE["cast"]
    keys = ("photo", "name", "label", "title", "focus")
    edl = {"title": d["title"], "durationSec": round(end_voice + 0.6, 3), "words": words, "shots": shots,
           "voiceover": {"src": "gen/voice.mp3", "volume": 1}, "theme": look["theme"], "captionStyle": "lower",
           "autoSfx": False,
           "interview": {"host": {k: cast["host"][k] for k in keys if cast["host"].get(k)},
                         "guest": {k: cast["guest"][k] for k in keys if cast["guest"].get(k)},
                         "middle": "picture"}}
    # Fahad's first question sits on the white paper with the watermark; the clips start when Sara starts to answer
    # (owner, 23 Dec 2026)
    bgs = backdrops(edl["durationSec"], t0=starts[1] if len(starts) > 1 else 0.0, queries=d.get("bg_queries"))
    if bgs:
        edl["interview"]["bgs"] = bgs
    el = ElevenLabs()
    if hook:  # the boom under the opening card; Reel.tsx shakes the frame on it
        edl["sfx"] = [{"at": 0.05, "type": "bass", "volume": 0.85}]
        try:
            (GEN / "boom.mp3").write_bytes(el.sound_effect(
                "one deep cinematic boom impact, sub bass hit with a short clean tail, premium news intro, no voice", 2.0,
                prompt_influence=0.7))
            edl["sfxFiles"] = {"bass": "gen/boom.mp3"}
        except Exception as e:  # noqa: BLE001 - the bundled bass hit is the fallback
            print(f"boom: generated sound failed ({str(e)[:120]}), bundled hit used")
    script = {"title": d["title"], "beats": d["turns"], "narration": " ".join(t["text"] for t in d["turns"]),
              "takeaways": d.get("takeaways") or [], "audio": {"energy": "curious", "styles": ["light", "warm", "unobtrusive"]}}
    tw = [TimedWord(**w) for w in words]
    music, credits = None, 0
    if os.environ.get("MUSIC_URL"):  # reuse the music of an earlier build (no new credits)
        import requests
        r = requests.get(os.environ["MUSIC_URL"], timeout=60)
        if r.status_code == 200 and len(r.content) > 50000:
            (GEN / "music.mp3").write_bytes(r.content)
            music = GEN / "music.mp3"
            print("music: reused " + os.environ["MUSIC_URL"])
    if not music:
        music, credits = sound.make_music(el, script, tw, GEN / "music.mp3")
    if music:
        edl["music"] = {"src": "gen/music.mp3", "volume": 0.14, "duckVolume": 0.06}  # a talk: music far under the voices
    if d.get("takeaways") and look.get("takeaway_card", True):
        e = edl["durationSec"]
        edl["shots"].append({"type": "takeaway", "start": e, "end": round(e + 3.2, 3), "hideCaptions": True,
                             "takeaways": d["takeaways"][:4], "text": d.get("lesson", ""),
                             **({"follow": look["follow_line"]} if look.get("follow_line") else {})})
        edl["durationSec"] = round(e + 3.2, 3)
    if look.get("outro"):
        MR.GEN = GEN
        MR.add_outro(edl, {"cta_hook": d.get("cta", "")}, look["outro"], el)
    (GEN / "discussion.json").write_text(json.dumps(edl, indent=1))
    print(f"shots: {len(d['turns'])} turns{' + opening card' if hook else ''}, {len(bgs)} background clips, "
          f"music {'composed' if music else 'none'} ({credits} credits), {edl['durationSec']:.0f}s")


if __name__ == "__main__":
    main()
