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
BG_LONG = 22.0  # a stretch longer than this gets a second picture
BG_KEEP = 400   # clips remembered across videos (state/<channel>/disc_bg_used.json)
BG_SCHEMA = {"type": "object", "required": ["stretches"], "properties": {"stretches": {"type": "array", "items": {
    "type": "object", "required": ["queries"], "properties": {"queries": {"type": "array", "items": {"type": "string"}}}}}}}
BG_SYSTEM = ("You choose background footage for a vertical video where two advisers talk about UAE business rules. For each "
             "stretch of the conversation give 3 short stock-footage searches (2-4 words, English) for real footage that "
             "shows what is being said: the place, the people or the thing (e.g. 'DIFC Gate building', 'family airport "
             "arrivals', 'parcels laptop online shop', 'Abu Dhabi Al Maryah Island', 'free zone office desk'). The FIRST "
             "word must be the concrete subject a footage tag would carry (a place name or a noun like family, laptop, "
             "passport, warehouse, office). Outdoor scenes name Dubai or Abu Dhabi after the subject "
             "('family Dubai Mall', 'traffic Dubai road'). No generic city skylines unless the stretch is about the city itself; no "
             "text, logos, holidays or adverts. Different stretches get different searches.")


def bg_stretches(d: dict, starts: list[float], t0: float, total: float) -> list[dict]:
    """The background changes at each question (owner, 27 Dec 2026): a stretch runs from one Fahad question to the
    next (the first from Sara's first answer), and its words are that question and the answers in it. A long stretch is
    split in two so it gets a second picture."""
    turns = d["turns"]
    cuts = [t0] + [starts[i] for i, t in enumerate(turns) if t["speaker"] == "host" and starts[i] > t0 + 0.5] + [total]
    out = []
    for a, b in zip(cuts, cuts[1:]):
        if b - a < 0.5:
            continue
        idx = [i for i in range(len(turns)) if a - 0.05 <= starts[i] < b - 0.05]
        text = " ".join(turns[i]["text"] for i in idx)
        own = [q for i in idx for q in ([turns[i]["bg"]] if isinstance(turns[i].get("bg"), str) else turns[i].get("bg") or [])]
        n = 2 if b - a > BG_LONG else 1
        for k in range(n):
            out.append({"start": round(a + k * (b - a) / n, 3), "end": round(a + (k + 1) * (b - a) / n, 3),
                        "text": text, "queries": list(own), "part": k})
    return out


def bg_words(d: dict, stretches: list[dict]) -> None:
    """Search words per stretch: a turn's own `bg` (string or list) first, else Claude reads the stretch (no credits),
    else the script's `bg_queries`. The script-wide list is always the last resort."""
    need = [s for s in stretches if not s["queries"]]
    if need:
        try:
            from pipeline import claude_cli
            task = (f"Discussion: {d['title']}\n\n" + "\n".join(f"Stretch {k + 1}: {s['text']}" for k, s in enumerate(need))
                    + f"\n\nReturn exactly {len(need)} stretches in this order.")
            got = claude_cli.run_agent("helper", task, BG_SCHEMA, tools="", timeout=300, system=BG_SYSTEM, max_turns=3)
            for s, g in zip(need, got.get("stretches") or []):
                s["queries"] = [q.strip() for q in g.get("queries") or [] if q.strip()][:3]
        except Exception as e:  # noqa: BLE001 - the script's own list is the fallback
            print(f"background words: Claude failed ({str(e)[:120]}), script list used")
    generic = d.get("bg_queries") or PROFILE["cast"].get("bg_queries") or BG_QUERIES
    for k, s in enumerate(stretches):
        if s["part"]:  # the second half of a long stretch starts with its next search
            s["queries"] = s["queries"][1:] + s["queries"][:1]
        s["queries"] = s["queries"] + [generic[k % len(generic)]]


def _used_url() -> str:
    media = os.environ.get("R2_PUBLIC_BASE", "https://media.reva-works.com")
    return f"{media}/{profile.state_prefix(PROFILE)}/disc_bg_used.json"


def used_clips() -> list[str]:
    """Pixabay clips used by earlier Discussions, so no video repeats one (owner, 27 Dec 2026)."""
    import requests
    try:
        r = requests.get(_used_url(), timeout=20)
        return list(r.json().get("ids") or []) if r.ok else []
    except Exception:  # noqa: BLE001 - first video, or R2 not reachable
        return []


def save_used(ids: list[str]) -> None:
    import subprocess
    p = WORK / "disc_bg_used.json"
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_text(json.dumps({"ids": ids[-BG_KEEP:]}))
    subprocess.run(["scripts/publish-to-r2.sh", profile.state_prefix(PROFILE), str(p)], check=False, stdout=subprocess.DEVNULL,
                   env={**os.environ, "R2_NO_STAMP": "1", "GITHUB_STEP_SUMMARY": "/dev/null"}, cwd=ROOT)


def backdrops(d: dict, starts: list[float], total: float, t0: float = 0.0) -> list[dict]:
    """One background per question (a second one for a long stretch), found with words from what is said: a Pixabay
    clip (stock is allowed for this format only, decision 296) not used in any earlier Discussion, else a slow pan over a
    real photo (Library, official sites, Commons, Openverse), else the script's general searches. Decision 306."""
    from pipeline import real_assets as R, stock_place
    stretches = bg_stretches(d, starts, t0, total)
    if not stretches:
        return []
    bg_words(d, stretches)
    before = used_clips()
    stock_place._PIXABAY_USED.update(before)
    new_ids: list[str] = []
    photos: set = set()
    out = []
    for k, s in enumerate(stretches):
        line = (f"background of a UAE business conversation about: {s['text'][:300]}. Reject footage that clearly shows "
                "another country or city (European old towns, snow, other skylines), people doing something else than "
                "the search says (sleeping, partying), Christmas or other holiday scenes, printed sale or advert text")
        pick = None
        for q in s["queries"]:  # clips first, for every search
            had = set(stock_place._PIXABAY_USED)
            r = stock_place.place_video(q, GEN / f"disc_bg{k}", line=f"{q}, {line}", allow=True)
            if r and r.get("src"):
                new_ids += sorted(stock_place._PIXABAY_USED - had)
                pick = {"src": f"gen/{r['src']}", "query": q, "kind": "clip", "source": r.get("source", "")}
                break
        if not pick:  # then one real photo, for the stretch's first search only (each photo search costs many checks)
            q = s["queries"][0]
            ph = None
            try:
                ph = R.real_photo(q, "", GEN / f"disc_bgp{k}", cut=False, used=photos, line=f"{q}, {line}", tall=True)
            except Exception as e:  # noqa: BLE001
                print(f"background photo '{q}': failed ({str(e)[:100]})")
            if ph and ph.get("src"):
                photos.add(ph.get("img"))
                pick = {"src": f"gen/{ph['src']}", "query": q, "kind": "photo", "source": ph.get("source", "")}
        if not pick:
            if out:  # nothing at all: the picture before runs on
                out[-1]["end"] = s["end"]
                print(f"background {k + 1}: nothing found, previous picture runs on")
            continue
        print(f"background {k + 1} ({s['start']:.1f}-{s['end']:.1f}s): {pick['kind']} for {pick['query']!r}")
        out.append({"src": pick["src"], "start": s["start"], "end": s["end"], "query": pick["query"],
                    "kind": pick["kind"], "source": pick["source"]})
    if out:
        out[0]["start"] = round(t0, 3)
    (GEN / "backgrounds.json").write_text(json.dumps(out, indent=1))
    if new_ids:
        save_used(before + new_ids)
    return out


def video(spec: str) -> None:
    """Shot list for the renderer from the voiced discussion (work/discussion/words.json + discussion_voice.mp3):
    one interview beat per turn, the two portrait cards over a background that changes at each question, the Shortlist tab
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
    bgs = backdrops(d, starts, edl["durationSec"], t0=starts[1] if len(starts) > 1 else 0.0)
    if bgs:
        edl["interview"]["bgs"] = [{k: b[k] for k in ("src", "start", "end")} for b in bgs]
        edl["interview"]["bgBlur"] = 6  # soft, so the cards, the question and the captions stay easy to read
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
