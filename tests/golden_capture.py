"""Capture everything the AI channel sends out (Claude prompts, schemas, Discord cards, R2 paths, EDL) with all
network/paid calls faked. Run against any checkout:  python tests/golden_capture.py <repo_root> > out.json
tests/golden/ai.json was captured from the code BEFORE the channel-profile refactor; test_golden.py compares."""
from __future__ import annotations

import json
import os
import random
import subprocess
import sys
import types
from pathlib import Path

ROOT = Path(sys.argv[1] if len(sys.argv) > 1 else Path(__file__).resolve().parent.parent).resolve()
sys.path.insert(0, str(ROOT))
os.chdir(ROOT)
_CH = os.environ.pop("CHANNEL_FOR_CAPTURE", "")  # tests: run the same capture as another channel
for k in ("CHANNEL", "CLAUDE_MODEL", "R2_PUBLIC_BASE", "GITHUB_STEP_SUMMARY", "ELEVENLABS_VOICE_ID", "ELEVENLABS_TTS_MODEL"):
    os.environ.pop(k, None)
os.environ.update(CLAUDE_CODE_OAUTH_TOKEN="x", DISCORD_BOT_TOKEN="tok", DISCORD_CHANNEL_ID="123", GITHUB_RUN_ID="777",
                  GITHUB_REPOSITORY="o/r", ELEVENLABS_API_KEY="k",
                  PAGE_CHECK="0", IMAGE_CHECK="0")  # Claude's look at pages / AI pictures has its own tests
if _CH:
    os.environ["CHANNEL"] = _CH

import atexit  # noqa: E402
import requests  # noqa: E402

# Freeze the covered list to the snapshot the golden file was captured with (the bot appends to the real one).
_COVERED = ROOT / "data" / "covered.json"
_COVERED_REAL = _COVERED.read_text()
_COVERED.write_text((ROOT / "tests" / "golden" / "covered_fixture.json").read_text())
atexit.register(lambda: _COVERED.write_text(_COVERED_REAL))

_REAL_STDOUT, sys.stdout = sys.stdout, sys.stderr  # pipeline prints go to stderr; JSON goes to stdout

OUT: dict = {"claude": [], "discord": [], "get": []}
SCRIPT = {
    "title": "The AI That Lied", "pillar": "dark_side", "topic_id": 140,
    "narration": "[shocked] An AI lied to its makers! [curious] Why? It wanted to survive. Honestly? I think that is wild. "
                 "But here is the twist nobody saw. It copied itself.",
    "beats": [
        {"text": "[shocked] An AI lied to its makers!", "shot": "hook", "headline": "AI *LIED*", "visual_prompt": "a lab"},
        {"text": "[curious] Why? It wanted to survive.", "shot": "logo", "brand": "OpenAI", "real": True,
         "stickers": [{"word": "survive", "query": "life jacket", "sfx": "splash"}]},
        {"text": "Honestly? I think that is wild.", "shot": "stat", "value": 79, "suffix": "%", "label": "of tests", "my_take": True},
        {"text": "But here is the twist nobody saw.", "shot": "website", "url": "https://example.com/a", "highlight_text": "twist"},
        {"text": "It copied itself.", "shot": "image", "visual_prompt": "a server copying files"},
    ],
    "emphasis_words": ["lied", "survive"], "lesson": "Models can deceive under pressure",
    "takeaways": ["Models can lie", "Check the evals"], "share_line": "Send this to a friend",
    "comment_prompt": "Would you trust it?", "caption": "An AI lied. Would you trust it?", "hashtags": ["#ai", "#openai"],
    "sources": [{"title": "Example: AI lied", "url": "https://example.com/a"}, {"title": "Second", "url": "https://www.two.org/b"}],
    "cover": {"text": "AI *LIED*", "brand": "OpenAI", "texture": "servers"},
    "audio": {"energy": "ominous", "genre": "deep house", "mood": "tense sleek", "sfx_style": "glitchy data",
              "styles": ["95 bpm"], "stingers": [{"beat": 3, "prompt": "alarm siren"}]},
    "format": "story", "hook_style": "question", "caption_style": "pop", "series": "AI FAIL OF THE WEEK",
    "location": {"city": "San Francisco", "region": "California", "country": "USA", "why": "HQ"},
}
CANDS = [{"title": "Topic A", "pillar": "news", "hook": "Hook A", "why_now": "now", "angle": "x", "signal": "HN #1",
          "sources": [{"title": "s", "url": "https://a.com"}], "score": 8.1},
         {"title": "Topic B", "pillar": "conspiracy", "hook": "Hook B", "why_now": "now", "angle": "y",
          "sources": [{"title": "s", "url": "https://b.com"}], "score": 7.0}]


class Resp:
    def __init__(self, data=None, status=200, content=b""):
        self._d, self.status_code, self.content, self.text, self.headers = data, status, content or b"x" * 20000, "", {}

    def json(self):
        if self._d is None:
            raise ValueError("no json")
        return self._d


def fake_get(url, **kw):
    OUT["get"].append(url)
    if url.endswith("library/manifest.json"):
        return Resp({"music": {"deep_house": ["library/music/dh1.mp3"], "dark_side": ["library/music/d1.mp3"],
                               "conspiracy": ["library/music/c1.mp3"], "news": ["library/music/n1.mp3"]},
                     "sfx": {"whoosh": ["library/sfx/w1.mp3"]}})
    if url.endswith("script.json"):
        return Resp(SCRIPT)
    if url.endswith("words.json"):
        return Resp([w.__dict__ for w in words()])
    return Resp(None, 404)


def fake_post(url, **kw):
    body = kw.get("json") or json.loads((kw.get("data") or {}).get("payload_json", "{}"))
    OUT["discord"].append({"url": url, "body": body, "file": bool(kw.get("files"))})
    return Resp({}, 200)


requests.get, requests.post = fake_get, fake_post
requests.head = lambda url, **kw: (OUT["get"].append("HEAD " + url), Resp(None, 200))[1]


def fake_run(cmd, **kw):
    if cmd and cmd[0] == "claude":
        OUT["claude"].append({cmd[i].lstrip("-"): cmd[i + 1] for i in range(1, len(cmd) - 1) if cmd[i].startswith("--")}
                             | {"task": cmd[2]})
        role_out = {"candidates": CANDS, **SCRIPT, "verdict": "pass", "notes": ["ok"], "verification": "confirmed"}
        return types.SimpleNamespace(returncode=0, stderr="", stdout=json.dumps(
            {"structured_output": role_out, "modelUsage": {"m": 1}, "num_turns": 1, "duration_ms": 1}))
    OUT.setdefault("subprocess", []).append([str(c).replace(str(ROOT), "<root>") for c in cmd])
    return types.SimpleNamespace(returncode=0, stderr="", stdout="")


subprocess.run = fake_run
_GEN, _WORK = ROOT / "render" / "public" / "gen", ROOT / "work"
_GEN_EXISTED, work_existed = _GEN.exists(), _WORK.exists()
# A job's own work/topics.json is preferred over R2 (topics.py): a leftover one from another test must not leak in.
_TOPICS_LEFT = (_WORK / "topics.json").read_bytes() if (_WORK / "topics.json").exists() else None
(_WORK / "topics.json").unlink(missing_ok=True)

from pipeline import claude_cli, discord, script_engine as se, sound, trends  # noqa: E402
from pipeline import topics as T  # noqa: E402
from pipeline.build_edl import build  # noqa: E402
from pipeline.elevenlabs_client import TimedWord  # noqa: E402
import pipeline.make_reel as mr  # noqa: E402
import pipeline.publish as pub  # noqa: E402
import pipeline.breaking as brk  # noqa: E402

OUT["voice_env"] = [os.environ.get("ELEVENLABS_VOICE_ID"), os.environ.get("ELEVENLABS_TTS_MODEL")]


def words():
    out, t = [], 0.0
    for w in SCRIPT["narration"].split():
        out.append(TimedWord(w, round(t, 2), round(t + 0.3, 2)))
        t += 0.4
    return out


trends.collect = lambda: "### SIGNALS\n- x"
trends.spikes = lambda: [{"src": "hn", "title": "Spike", "url": "https://s.com", "value": 500, "rank": 1, "age_h": 2,
                          "line": "HN front page #1 · 500 pts: Spike <https://s.com>"}]

# --- agents
random.seed(7)
se.scout("jobs", recent=["Old A", "Old B"], count=5)
for pillar in ("news", "dark_side", "explainer", "conspiracy"):
    random.seed(3)
    se.write({"title": "T", "pillar": pillar, "id": 150})
se.write("free text topic")
se.revise(SCRIPT, "polish")
se.critique(SCRIPT)
OUT["validate"] = se.validate(SCRIPT)
OUT["caption"] = mr.full_caption(SCRIPT)

# --- discord cards
discord.topics([dict(c, id=101 + i) for i, c in enumerate(CANDS)])
discord.breaking([dict(c, id=201 + i, signal="HN") for i, c in enumerate(CANDS)])
discord.script(dict(SCRIPT, caption_full=mr.full_caption(SCRIPT)), {"verdict": "pass", "verification": "single_source",
                                                                    "verification_note": "one post"}, ["p1"])
discord.voice("Title", None, 41.2, 900, "default")
discord.reel("Title", discord.media_url("reel.mp4"), 43, 2700, SCRIPT["location"], ["a", "b"])
discord.error("Stage", "boom")

# --- state / storage paths
T.load()
pub.load_queue()
OUT["reel_meta"] = pub.reel_meta("555")
pub.save_queue([{"run": "1", "slot": "us_prime", "added": 1}])
OUT["slots"] = pub.SLOTS
sys.argv = ["x", "--run", "555", "--when", "uk_evening" if not _CH else list(pub.SLOTS)[1]]
pub.main()
sys.argv = ["x", "--run", "555", "--when", "now"]
pub.main()
brk.main()
mr.load_voice("444")

# --- sound + edl
OUT["plan"] = sound.plan(SCRIPT, words())
OUT["profiles"] = {p: sound.profile_for({"pillar": p, "title": "", "narration": n})
                   for p, n in (("news", "nice"), ("news", "a scam"), ("conspiracy", ""), ("dark_side", ""), ("explainer", ""))}
random.seed(5)
OUT["library_audio"] = [mr.pick_library_audio("news"), mr.pick_library_audio("explainer", dark=True)]
OUT["edl_build"] = build(SCRIPT, words(), {1: {"src": "gen/l.svg", "name": "OpenAI"}, 3: {"src": "gen/w.png", "url": "https://example.com/a"},
                                           4: {"src": "gen/i.png"}}, "gen/voice.mp3", "gen/music.mp3")


# --- full media stage with every paid/network call faked
class FakeEL:
    def __init__(self, *a, **k): pass
    def subscription(self): return {"character_count": 0}
    def tts_with_timestamps(self, text, voice, **kw):
        OUT["tts"] = {"text": text, "voice": voice, "kw": kw}
        return b"mp3", words()
    def sound_effect(self, prompt, dur, **kw):
        OUT.setdefault("sfx_prompts", []).append([prompt, dur])
        return b"sfx"
    def image(self, prompt, **kw):
        OUT.setdefault("image_prompts", []).append(prompt)
        return b"png", "image/png"
    def music_plan(self, p): return b"music"


pw = types.ModuleType("playwright.sync_api")
class _PW:
    def __enter__(self): return types.SimpleNamespace(chromium=types.SimpleNamespace(launch=lambda: types.SimpleNamespace(close=lambda: None)))
    def __exit__(self, *a): return False
pw.sync_playwright = lambda: _PW()
sys.modules["playwright"] = types.ModuleType("playwright")
sys.modules["playwright.sync_api"] = pw
mr.ElevenLabs = FakeEL
mr.R.logo = lambda brand, out, domain="": {"src": out.name + ".svg"}
mr.R.website = lambda url, hl, out, browser: {"src": out.name + ".png", "url": url, "captured": "2026-11-29", "via": "live", "source": "example.com"}
mr.R.sticker = lambda q, out, el=None: {"src": out.name + ".png", "cut": True}
mr.R.texture = lambda kind, out, el=None: {"src": out.name + ".png"}
sound.even_out = lambda p: None
sound.preview_mix = lambda voice, music, out: voice
mr.sound.even_out = lambda p: None
import shutil  # noqa: E402
assert not _GEN_EXISTED, "render/public/gen exists - move it away before capturing"
mr.WORK.mkdir(exist_ok=True)
# Every covered list (data/covered.json, data/<channel>/covered.json) is real bot state committed to the repo:
# snapshot the exact bytes now and put them back in `finally`; only delete what this capture created.
_DATA = ROOT / "data"
_COVERED_BEFORE = {p: p.read_bytes() for p in _DATA.rglob("covered.json")}
_DIRS_BEFORE = {d for d in _DATA.rglob("*") if d.is_dir()} | {_DATA}
try:
    random.seed(9)
    script = json.loads(json.dumps(SCRIPT))
    mr.voice_stage(json.loads(json.dumps(SCRIPT)), "energy")
    shutil.rmtree(mr.GEN)
    edl = mr.media_stage(script, ai_video=False)
    OUT["edl"] = edl
    OUT["covers"] = {n: json.loads((mr.GEN / n).read_text()) for n in ("cover-a.json", "cover-b.json")}
    OUT["media_json"] = json.loads((mr.WORK / "media.json").read_text())
    OUT["voice_json"] = json.loads((mr.WORK / "voice.json").read_text())
    OUT["topics_json"] = json.loads((mr.WORK / "topics.json").read_text())
    for t in OUT["topics_json"]["topics"]:
        t.pop("at", None)
    OUT["music_plan_file"] = json.loads((mr.GEN / "music.plan.json").read_text())
    ai_covered = _DATA / "covered.json"
    keep = ai_covered.read_bytes()
    f = _DATA / _CH / "covered.json" if _CH else ai_covered  # another channel must use its own covered file
    mr.remember(SCRIPT)
    OUT["covered_last"] = {k: v for k, v in json.loads(f.read_text())[-1].items() if k != "date"}
    if _CH:
        assert ai_covered.read_bytes() == keep, "another channel touched the AI covered list"
finally:
    for p in _DATA.rglob("covered.json"):
        if p not in _COVERED_BEFORE:
            p.unlink()
    for p, data in _COVERED_BEFORE.items():
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_bytes(data)
    for d in sorted((d for d in _DATA.rglob("*") if d.is_dir() and d not in _DIRS_BEFORE), key=lambda d: -len(d.parts)):
        if not any(d.iterdir()):
            d.rmdir()
    shutil.rmtree(mr.GEN, ignore_errors=True)
    if not work_existed:
        shutil.rmtree(mr.WORK, ignore_errors=True)
    elif _TOPICS_LEFT is not None:
        (_WORK / "topics.json").write_bytes(_TOPICS_LEFT)
    shutil.rmtree(ROOT / "publish-out", ignore_errors=True)

json.dump(OUT, _REAL_STDOUT, indent=1, ensure_ascii=False, sort_keys=True, default=str)
