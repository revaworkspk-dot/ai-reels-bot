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


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("cmd", choices=["card", "tone", "full", "video"])
    ap.add_argument("spec")
    a = ap.parse_args()
    if not PROFILE.get("cast"):
        raise SystemExit(f"channel {os.environ.get('CHANNEL', 'ai')} has no cast")
    {"card": card, "tone": tone, "full": full, "video": video}[a.cmd](a.spec)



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


def pages(d: dict) -> dict[int, str]:
    """Real page captures for the turns that name one (the official page, the authority's own site)."""
    want = {i: t["page"] for i, t in enumerate(d["turns"]) if t.get("page")}
    if not want:
        return {}
    from playwright.sync_api import sync_playwright
    from pipeline import real_assets as R
    out: dict[int, str] = {}
    with sync_playwright() as pw:
        browser = pw.chromium.launch()
        for i, pg in want.items():
            try:
                r = R.website(pg["url"], pg.get("phrase", ""), GEN / f"disc_page{i}", browser)
            except Exception as e:  # noqa: BLE001 - a page that will not load keeps its fact card
                print(f"page {i}: {e}")
                r = None
            if r and r.get("src"):
                out[i] = f"gen/{r['src']}"
                print(f"page {i}: {pg['url']} ({r.get('via')})")
            else:
                print(f"page {i}: not captured - fact card instead")
        browser.close()
    return out


def video(spec: str) -> None:
    """Shot list for the renderer from the voiced discussion (work/discussion/words.json + discussion_voice.mp3):
    one interview beat per turn, the two portrait cards over a Dubai skyline, Fahad's question strip, Sara's page or
    fact card, captions, composed music, SAVE THIS card and the end slate."""
    import shutil
    from pipeline import make_reel as MR, sound, stock_place
    from pipeline.elevenlabs_client import ElevenLabs, TimedWord
    d = load(spec)
    data = json.loads((WORK / "words.json").read_text())
    words, spans = data["words"], data["spans"]
    GEN.mkdir(parents=True, exist_ok=True)
    shutil.copy(WORK / "discussion_voice.mp3", GEN / "voice.mp3")
    starts = turn_times(d, words, spans)
    end_voice = spans[-1]["end"]
    shots_src = pages(d)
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
            if i in shots_src:
                sh["src"] = shots_src[i]
        shots.append(sh)
    look = json.loads((ROOT / "channels" / PROFILE["id"] / "look.json").read_text())
    cast = PROFILE["cast"]
    keys = ("photo", "name", "label", "title", "focus")
    edl = {"title": d["title"], "durationSec": round(end_voice + 0.6, 3), "words": words, "shots": shots,
           "voiceover": {"src": "gen/voice.mp3", "volume": 1}, "theme": look["theme"], "captionStyle": "lower",
           "autoSfx": False,
           "interview": {"host": {k: cast["host"][k] for k in keys if cast["host"].get(k)},
                         "guest": {k: cast["guest"][k] for k in keys if cast["guest"].get(k)},
                         "middle": "picture"}}
    sky = stock_place.place_video(cast.get("bg_query") or "Dubai skyline", GEN / "interview_bg",
                                  line="city skyline behind a conversation", allow=True)
    if sky and sky.get("src"):
        edl["interview"]["bg"] = f"gen/{sky['src']}"
    el = ElevenLabs()
    script = {"title": d["title"], "beats": d["turns"], "narration": " ".join(t["text"] for t in d["turns"]),
              "takeaways": d.get("takeaways") or [], "audio": {"energy": "curious", "styles": ["light", "warm", "unobtrusive"]}}
    tw = [TimedWord(**w) for w in words]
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
    print(f"shots: {len(shots)} turns, {len(shots_src)} pages, skyline {'yes' if 'bg' in edl['interview'] else 'no'}, "
          f"music {'composed' if music else 'none'} ({credits} credits), {edl['durationSec']:.0f}s")


if __name__ == "__main__":
    main()
