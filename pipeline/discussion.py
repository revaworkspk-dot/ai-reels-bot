"""Shortlist Discussions (owner, 23 Dec 2026): Fahad brings a real (anonymised) query, Sara explains it, Fahad asks
follow-ups until it is fully answered. Its own engine and its own rules - none of the reel rules (no 6-word opening, no
word cap, names and greetings welcome); the facts rules stay. Rules: docs/channels/shortlist-discussions.md.

Scripts live in discussions/<channel>/<name>.json (turns: speaker host|guest, text, fact). Steps, each after the owner's yes:
  card  <spec>   post the whole conversation to Discord for reading (no credits)
  tone  <spec>   voice only the first `tone_turns` turns (intro + one follow-up) so the owner can set the tone by ear
  full  <spec>   voice the whole conversation (after the tone is approved); the vertical video comes next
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
    ap.add_argument("cmd", choices=["card", "tone", "full"])
    ap.add_argument("spec")
    a = ap.parse_args()
    if not PROFILE.get("cast"):
        raise SystemExit(f"channel {os.environ.get('CHANNEL', 'ai')} has no cast")
    {"card": card, "tone": tone, "full": full}[a.cmd](a.spec)


if __name__ == "__main__":
    main()
