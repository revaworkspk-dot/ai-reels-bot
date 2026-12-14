"""Regression + unit tests for channel profiles and owner dials.  Run: python -m pytest tests -q

test_ai_channel_unchanged is the guard for "the AI channel keeps working exactly as before": tests/golden/ai.json was
captured from the code before the channel-profile refactor (prompts, schemas, models, Discord cards, R2 paths, EDL).
"""
from __future__ import annotations

import json
import os
import shutil
import subprocess
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
from pipeline import dials, profile  # noqa: E402

THEME = json.loads((ROOT / "channels" / "ai" / "look.json").read_text())["theme"]


def _capture(env: dict | None = None) -> dict:
    out = subprocess.run([sys.executable, str(ROOT / "tests" / "golden_capture.py"), str(ROOT)], capture_output=True, text=True,
                         env={**os.environ, **(env or {})})
    assert out.returncode == 0, out.stderr[-2000:]
    return json.loads(out.stdout)


def test_ai_channel_unchanged():
    new, old = _capture(), json.loads((ROOT / "tests" / "golden" / "ai.json").read_text())
    # The only intended additions: the channel's colours + follow line now travel with the EDL/cover
    # (identical to the renderer's built-in defaults, so the picture is the same).
    assert new["edl"]["theme"] == THEME and all(c["theme"] == THEME for c in new["covers"].values())
    for key in old:
        assert new[key] == old[key], f"AI channel behaviour changed in '{key}'"
    assert set(new) == set(old)


def test_renderer_default_theme_matches_ai_look():
    ts = (ROOT / "render" / "src" / "types.ts").read_text()
    block = ts[ts.index("export const DEFAULT_THEME"):]
    for k, v in THEME.items():
        assert f"{k}: {v if isinstance(v, (int, float)) else repr(v)}" in block, k


def test_profiles_valid():
    assert profile.check() == []


@pytest.fixture
def chans(tmp_path, monkeypatch):
    """A scratch copy of channels/ with a second channel 'demo' next to 'ai'."""
    shutil.copytree(ROOT / "channels", tmp_path / "channels")
    shutil.copytree(tmp_path / "channels" / "ai", tmp_path / "channels" / "demo")
    f = tmp_path / "channels" / "demo" / "profile.json"
    p = json.loads(f.read_text())
    p.update(id="demo", name="Demo", discord_channel_id="999", discord_default=False)
    del p["storage_prefix"], p["secret_suffix"]  # new channels default to their id
    f.write_text(json.dumps(p))
    monkeypatch.setattr(profile, "CHANNELS", tmp_path / "channels")
    monkeypatch.setenv("CHANNEL", "ai")
    profile._load.cache_clear()
    yield tmp_path / "channels"
    profile._load.cache_clear()


def test_second_channel_is_namespaced(chans):
    demo = profile.load("demo")
    assert (profile.reels_prefix(demo), profile.state_prefix(demo), profile.secret_suffix(demo)) == ("reels/demo", "state/demo", "_DEMO")
    assert profile.covered_file(demo) == ROOT / "data" / "demo" / "covered.json"
    ai = profile.load("ai")
    assert (profile.reels_prefix(ai), profile.state_prefix(ai), profile.secret_suffix(ai)) == ("reels", "state", "")
    assert profile.covered_file(ai) == ROOT / "data" / "covered.json"
    m = profile.worker_map()
    assert m["default"] == "ai" and m["channels"]["demo"]["storage"] == "demo/" and m["channels"]["demo"]["discord_channel_id"] == "999"


def test_second_channel_end_to_end_paths(chans):
    """Run the whole faked pipeline as channel 'demo': every R2 path and Discord post must be the demo channel's."""
    out = _capture({"CHANNEL_FOR_CAPTURE": "demo", "CHANNELS_DIR": str(chans)})
    assert all("/reels/demo/" in u or "/state/demo/" in u or "/library/" in u for u in out["get"]), out["get"]
    assert all(d["url"].endswith("/channels/999/messages") for d in out["discord"])  # never the AI channel (123)
    assert all(c[1] == "state/demo" for c in out["subprocess"])
    assert not (ROOT / "data" / "demo").exists()


def test_new_channel_never_posts_to_ai_channel(chans, monkeypatch):
    f = chans / "demo" / "profile.json"
    p = json.loads(f.read_text())
    p["discord_channel_id"] = ""
    f.write_text(json.dumps(p))
    code = "from pipeline import discord; print(repr(discord.channel()), discord.enabled())"
    env = {**os.environ, "CHANNELS_DIR": str(chans), "DISCORD_CHANNEL_ID": "123", "DISCORD_BOT_TOKEN": "t"}
    run = lambda ch: subprocess.run([sys.executable, "-c", code], capture_output=True, text=True, cwd=ROOT,  # noqa: E731
                                    env={**env, "CHANNEL": ch}).stdout.strip()
    assert run("demo") == "'' False"
    assert run("ai") == "'123' True"


def test_missing_prompt_variable_is_an_error(chans):
    f = chans / "demo" / "profile.json"
    p = json.loads(f.read_text())
    del p["prompt_vars"]["critic_energy"]
    f.write_text(json.dumps(p))
    profile._load.cache_clear()
    with pytest.raises(profile.ProfileError, match="critic_energy"):
        profile.system_prompt("critic", profile.load("demo"))


def test_channel_prompt_override(chans):
    (chans / "demo" / "prompts").mkdir()
    (chans / "demo" / "prompts" / "scout.md").write_text("# Demo scout for {{name}}")
    assert "# Demo scout for Demo" in profile.system_prompt("scout", profile.load("demo"))
    assert "# Role: Scout" in profile.system_prompt("scout", profile.load("ai"))


# ---------------------------------------------------------------- dials
def test_default_dials_change_nothing(chans):
    p = profile.load("ai")
    assert p["dials"] == {} and dials.active(p) == []
    assert all(dials.prompt_block(p, r) == "" for r in ("scout", "writer", "critic"))


def test_rebalance():
    mix = {"news": 35, "dark_side": 25, "explainer": 20, "conspiracy": 20}
    out = dials.rebalance(mix, "news", 50)
    assert out["news"] == 50 and sum(out.values()) == 100 and list(out) == list(mix)
    assert dials.rebalance(mix, "conspiracy", 0)["conspiracy"] == 0 and sum(dials.rebalance(mix, "conspiracy", 0).values()) == 100
    assert dials.rebalance(mix, "news", 100) == {"news": 100, "dark_side": 0, "explainer": 0, "conspiracy": 0}
    assert sum(dials.rebalance({"a": 100, "b": 0, "c": 0}, "a", 40).values()) == 100
    with pytest.raises(dials.DialError):
        dials.rebalance(mix, "sports", 10)
    with pytest.raises(dials.DialError):
        dials.rebalance(mix, "news", 101)


def test_dial_changes_are_logged_and_steer_prompts(chans):
    say = dials.set_dial("pillar", "news", "50", "fahad")
    assert "35" in say and "news 50" in say
    dials.set_dial("tone", "calm", "", "fahad")
    dials.set_dial("sensitivity", "strict", "", "fahad")
    dials.set_dial("cta", "Follow for the daily AI briefing", "", "fahad")
    dials.set_dial("series", "off", "ai vs jobs", "fahad")
    dials.set_dial("focus", "AI and jobs", "2", "fahad")
    p = profile.load("ai")
    assert p["dials"]["pillars"]["news"] == 50 and sum(p["dials"]["pillars"].values()) == 100
    assert p["dials"]["series_off"] == ["AI vs JOBS"]
    log = (chans / "ai" / "CHANGELOG.md").read_text()
    assert log.count("\n- ") == 6 and "**fahad** · pillar news: news 35 / dark_side 25 / explainer 20 / conspiracy 20 → news 50" in log
    assert "tone: default → calm" in log and "series AI vs JOBS: on → off" in log
    writer, scout = profile.system_prompt("writer", p), profile.system_prompt("scout", p)
    assert "# Owner dials" in writer and "`news` 50%" in writer and "Tone: CALM" in writer and "STRICT" in writer
    assert "Follow for the daily AI briefing" in writer and "AI vs JOBS" in writer
    assert "`news` 50%" in scout and "Follow for the daily" not in scout
    assert len(dials.active(p)) == 6
    # card renders with every field filled
    card = dials.card(p)
    assert all(f["value"] for f in card["fields"]) and "50%" in card["fields"][0]["value"] and "default 35%" in card["fields"][0]["value"]
    # same value again: nothing logged
    assert "already" in dials.set_dial("tone", "calm", "", "fahad")
    assert (chans / "ai" / "CHANGELOG.md").read_text().count("\n- ") == 6
    # the others rescale from where they are now (rounding may drift by a point); /dial reset is the exact way back
    dials.set_dial("pillar", "news", "35", "fahad")
    assert profile.pillar_mix(profile.load("ai"))["news"] == 35 and sum(profile.pillar_mix(profile.load("ai")).values()) == 100
    assert "reset every dial" in dials.reset("fahad")
    assert profile.load("ai")["dials"] == {} and dials.prompt_block(profile.load("ai"), "writer") == ""


def test_bad_dial_values_are_refused(chans):
    for args in (("pillar", "sports", "10"), ("pillar", "news", "abc"), ("tone", "shouty", ""), ("sensitivity", "max", ""),
                 ("series", "off", "NOPE"), ("series", "maybe", "AI vs JOBS"), ("volume", "11", ""), ("cta", "x" * 151, "")):
        with pytest.raises(dials.DialError):
            dials.set_dial(*args, "fahad")
    assert profile.load("ai")["dials"] == {}


def test_focus_dial_counts_down(chans):
    dials.set_dial("focus", "AI and jobs", "2", "fahad")
    assert dials.focus_text(profile.load("ai")) == "AI and jobs"
    assert dials.tick_focus() and profile.load("ai")["dials"]["focus"]["scouts_left"] == 1
    assert dials.tick_focus() and "focus" not in profile.load("ai")["dials"]
    assert not dials.tick_focus() and dials.focus_text(profile.load("ai")) == ""
    assert "last scout used" in (chans / "ai" / "CHANGELOG.md").read_text()


def test_dials_reach_scout_task_caption_and_series(chans):
    (chans / "ai" / "dials.json").write_text(json.dumps({"cta": "DM 'AI' for the list", "series_off": ["AI vs JOBS"],
                                                        "focus": {"text": "robots", "scouts_left": 1}}))
    out = _capture({"CHANNELS_DIR": str(chans)})
    scout_task = out["claude"][0]["task"]
    assert "Focus area requested by the creator: jobs" in scout_task  # a typed focus wins over the dial
    assert "DM 'AI' for the list" in out["caption"]
    assert all("AI vs JOBS" not in c["task"] for c in out["claude"][1:6])
    assert any("🎚️ **Dials:**" in json.dumps(d["body"], ensure_ascii=False) for d in out["discord"])


# ---------------------------------------------------------------- channel #2: Shortlist Consultancy
def test_shortlist_profile():
    p = profile.load("shortlist")
    assert profile.live(p) and profile.worker_map()["channels"]["shortlist"]["live"] is True
    assert "shortlist" in profile.due("scout", "47 4 * * *") and "shortlist" not in profile.due("scout", "52 3 * * *")
    assert ("shortlist", "south_asia_evening") in profile.due_slots("7 15 * * *") and ("ai", "pk_evening") in profile.due_slots("7 15 * * *")
    assert (profile.reels_prefix(p), profile.state_prefix(p), profile.secret_suffix(p)) == ("reels/shortlist", "state/shortlist", "_SHORTLIST")
    assert {k: v["percent"] for k, v in p["pillars"].items()} == {"gulf_magnet": 35, "setup_nuances": 25, "wealth_structuring": 15, "personal_family": 15, "culture_facts": 10}
    assert p["look"]["theme"]["mode"] == "light" and p["look"]["theme"]["accent"] == "#C8001E"  # house brand red (decision 163)
    assert (p["look"]["theme"]["displayFont"], p["look"]["theme"]["bodyFont"]) == ("Source Serif 4", "Source Sans 3")
    for role in ("scout", "writer", "critic"):
        s = profile.system_prompt(role, p)
        assert "{{" not in s and "Shortlist Consultancy" in s and "UAE rulers" in s
        for leak in ("toxic", "theory vs reality", "hype Shorts narrator", "Hacker News", "dark_side"):
            assert leak not in s, f"AI-channel wording '{leak}' leaked into the Shortlist {role} prompt"
    assert "From our desk" in profile.system_prompt("writer", p) and "official portal" in profile.system_prompt("critic", p)
    series = set(p["formats"]["series"])
    assert series == {"SETUP IN 60 SECONDS", "DUBAI vs THE WORLD", "MEGA PROJECT WATCH", "TAX TRUTH", "GULF BREAKING", "FOUNDER MISTAKES", "FAMILY & ASSETS", "MONEY, A HISTORY"}
    for f in p["formats"]["formats"].values():
        assert set(f["pillars"]) <= set(p["pillars"])
    assert 5 <= len(p["voice_test"]["candidates"]) <= 9 and p["voice_id"] == "7fG9SDkQA4X1OmQsITpL"  # owner's own voice


def test_shortlist_pipeline_paths_caption_and_look():
    """The whole faked pipeline as channel 'shortlist': own storage, no Discord posts (draft), CTA + notes in captions."""
    out = _capture({"CHANNEL_FOR_CAPTURE": "shortlist"})
    ours = [u for u in out["get"] if "media.reva-works.com" in u]  # own storage only (photo searches go to photo libraries)
    assert ours and all("/reels/shortlist/" in u or "/state/shortlist/" in u or "/library/" in u for u in ours), ours
    assert out["discord"] and all(d["url"].endswith("/channels/1576571926720159924/messages") for d in out["discord"])  # own channel only
    assert "shortlist.ae" in out["caption"] and "DM" not in out["caption"]
    assert out["edl"]["theme"]["displayFont"] == "Source Serif 4" and out["edl"]["cutoutStyle"] == "neon"
    assert all(s.get("transitionIn") != "glitch" for s in out["edl"]["shots"])
    types = [s["type"] for s in out["edl"]["shots"]]
    assert "takeaway" not in types and types[-1] == "outro"  # ends on the brand end slate, not SAVE THIS
    o = out["edl"]["shots"][-1]
    assert o["outro"]["wordmark"] == "brand/shortlist/tab.png" and o["outro"]["keepColour"] is True and o["outro"]["action"] == "Talk to Shortlist"
    assert o["outro"]["bg"] == "gen/beat4.png"  # the reel's last real picture, blurred by the template
    assert o["outro"]["cta"] == "Setting up in the UAE?"  # fixture script has no cta_hook: channel default
    assert abs(o["end"] - o["start"] - 3.8) < 0.01 and out["edl"]["durationSec"] == o["end"] and o["sound"] == "gen/sting.mp3"
    assert out["tts"]["voice"] == "7fG9SDkQA4X1OmQsITpL"  # owner's own cloned voice
    assert all(c["model"] == "claude-fable-5-2" for c in out["claude"])  # Fable 5.2 trial (decision 212)


def test_shortlist_feed_filters(monkeypatch):
    """Only dated, on-brief business headlines reach the Scout; sensitive and off-topic ones never do."""
    import time
    from email.utils import formatdate
    code = (
        "import sys, json, types, time\n"
        "from email.utils import formatdate\n"
        "import requests\n"
        "now = formatdate(time.time() - 3600)\n"
        "old = formatdate(time.time() - 40 * 86400)\n"
        "titles = [('UAE Government issues Federal Decree-Law regarding financial free zones - www.wam.ae', now),"
        " ('Dubai awards $15bn in contracts for Al Maktoum International Airport - Yahoo Finance', now),"
        " ('Houthi attack on airport wounds 11 - NYT', now), ('MSF outraged over killing in Gaza - The National', now),"
        " ('How to get Kanye West tickets in Abu Dhabi - The National', now),"
        " ('Winter is coming and your joints ache - Gulf News', now),"
        " ('UAE condemns terrorist attack - www.wam.ae', now),"
        " ('Gulf News: Latest UAE news, Business, travel - Gulf News', old),"
        " ('New golden visa rules announced - Khaleej Times', old)]\n"
        "xml = '<rss><channel>' + ''.join(f'<item><title>{t.replace(chr(38), chr(38)+\"amp;\")}</title><link>https://x/{i}</link><pubDate>{d}</pubDate></item>' for i, (t, d) in enumerate(titles)) + '</channel></rss>'\n"
        "requests.get = lambda url, **kw: types.SimpleNamespace(status_code=200, content=xml.encode())\n"
        "from pipeline import trends\n"
        "print(json.dumps([it['title'] for it in trends.fetch(trends._CFG['sources'][0])]))\n"
    )
    out = subprocess.run([sys.executable, "-c", code], capture_output=True, text=True, cwd=ROOT, env={**os.environ, "CHANNEL": "shortlist"})
    assert out.returncode == 0, out.stderr[-1500:]
    got = json.loads(out.stdout.strip().splitlines()[-1])
    assert got == ["UAE Government issues Federal Decree-Law regarding financial free zones - www.wam.ae",
                   "Dubai awards $15bn in contracts for Al Maktoum International Airport - Yahoo Finance"]


def test_shortlist_pronunciation():
    """DIFC / ADGM are spelled out to the voice, captions keep the written form, word counts never move."""
    code = (
        "import json\n"
        "from pipeline import elevenlabs_client as e\n"
        "t = e.clean_for_tts('[curious] DIFC or ADGM? In the UAE, SMEs pay 9% VAT. RAKEZ charges AED 12,500.')\n"
        "s, back = e.speakable(t)\n"
        "ws = e.restore_written([e.TimedWord(x, i, i + 1) for i, x in enumerate(s.split())], back)\n"
        "print(json.dumps([s, ' '.join(w.text for w in ws), len(s.split()) == len(t.split())]))\n"
    )
    run = lambda ch: json.loads(subprocess.run([sys.executable, "-c", code], capture_output=True, text=True, cwd=ROOT,  # noqa: E731
                                               env={**os.environ, "CHANNEL": ch}).stdout.strip().splitlines()[-1])
    spoken, shown, same = run("shortlist")
    assert "D-I-F-C or A-D-G-M?" in spoken and "U-A-E" in spoken and "12,500 dirhams" in spoken and same
    assert shown.startswith("[curious] DIFC or ADGM? In the UAE, SMEs pay 9% VAT. RAKEZ")
    code2 = code.replace("[curious] DIFC or ADGM? In the UAE, SMEs pay 9% VAT. RAKEZ charges AED 12,500.", "DM US SETUP for a shortlist. Dubai vs the US.")
    out = json.loads(subprocess.run([sys.executable, "-c", code2], capture_output=True, text=True, cwd=ROOT,
                                    env={**os.environ, "CHANNEL": "shortlist"}).stdout.strip().splitlines()[-1])
    assert out[0].startswith("D-M us setup") and out[0].endswith("the US.") and out[1].startswith("DM us SETUP")
    spoken_ai, _, _ = run("ai")  # the AI channel has no rules: unchanged
    assert "D-I-F-C" not in spoken_ai


def test_qa_catches_wrong_on_screen_text_and_fallbacks():
    from pipeline import qa
    script = {"narration": "[serious] DIFC and ADGM firms can now work on the mainland. Fees start at 12,500 dirhams.",
              "beats": [{"text": "x"}, {"text": "DIFC and ADGM firms", "_fallback": "no DIFC / ADGM logos found - shows the names as text"}]}
    edl = {"shots": [{"type": "cover", "start": 0}, {"type": "hook", "start": 3.2, "text": "DIFC VS ADGM"},
                     {"type": "stat", "start": 6, "value": 15000, "prefix": "AED "},
                     {"type": "website", "start": 9}, {"type": "takeaway", "start": 12}]}
    notes = qa.check(script, edl)
    assert any("Beat 2: no DIFC / ADGM logos" in n for n in notes)
    assert any("plain text slide" in n for n in notes)
    assert not any("words the voice doesn't say" in n for n in notes)  # VS is a joiner, the names are spoken
    edl["shots"][1]["text"] = "DIFC BEATS ADGM"
    assert any("beats" in n for n in qa.check(script, edl))
    assert any("15000" in n for n in notes)  # number on screen not in the voice
    edl["shots"][2]["value"] = 12500
    assert not any("isn't said" in n for n in qa.check(script, edl))


def test_logo_fallback_uses_the_lines_connector(monkeypatch, tmp_path):
    import pipeline.make_reel as mr
    monkeypatch.setattr(mr.R, "logo", lambda n, out: None)
    monkeypatch.setattr(mr.R, "real_photo", lambda q, d, out, cut=True: None)
    monkeypatch.setattr(mr, "GEN", tmp_path)
    b = {"shot": "logo_vs", "brand": "DIFC", "brand_b": "ADGM", "text": "[serious] DIFC and ADGM firms can now work onshore."}
    assert mr.logo_fallback(b, 2, tmp_path / "beat2") is None and b["headline"] == "DIFC & ADGM" and b["shot"] == "hook"
    b = {"shot": "logo_vs", "brand": "DIFC", "brand_b": "ADGM", "text": "DIFC versus ADGM: which is cheaper?"}
    mr.logo_fallback(b, 2, tmp_path / "beat2")
    assert b["headline"] == "DIFC VS ADGM"
    monkeypatch.setattr(mr.R, "real_photo", lambda q, d, out, cut=True: {"src": f"{q}.png", "cut": False})
    b = {"shot": "logo_vs", "brand": "DIFC", "brand_b": "ADGM", "text": "DIFC and ADGM"}
    res = mr.logo_fallback(b, 2, tmp_path / "beat2")
    assert b["shot"] == "collage" and [e["label"] for e in res["elements"]] == ["DIFC", "ADGM"]


def test_frame_review_builds_one_task_for_all_frames(monkeypatch, tmp_path):
    import shutil as sh
    from pipeline import frame_review as fr
    import pipeline.claude_cli as cc
    edl = {"words": [{"text": "DIFC", "start": 3.3, "end": 3.6}, {"text": "&", "start": 3.6, "end": 3.7},
                     {"text": "ADGM", "start": 3.7, "end": 4.0}],
           "shots": [{"type": "cover", "start": 0, "end": 3.2, "cover": {"text": "MAINLAND *OPEN*"}},
                     {"type": "hook", "start": 3.2, "end": 6.0, "text": "DIFC VS ADGM"},
                     {"type": "takeaway", "start": 6.0, "end": 8.8}]}
    shots = fr.shot_lines(edl)
    assert [s["line"] for s in shots] == ["(no voice)", "DIFC & ADGM", "(closing SAVE THIS card)"]
    assert all(s["start"] < s["at"] < s["end"] for s in shots)
    monkeypatch.setattr(fr, "FRAMES", tmp_path)
    monkeypatch.setattr(fr, "grab", lambda video, sh_: [{**s, "file": str(tmp_path / f"shot{s['n']}.jpg")} for s in sh_])
    monkeypatch.setattr(sh, "which", lambda x: "/usr/bin/ffmpeg")
    calls = []

    def fake(role, task, schema, **kw):
        calls.append((role, task, kw))
        return {"verdict": "fix before publishing", "notes": [{"shot": 2, "issue": "Says VS but the voice says and."}]}
    monkeypatch.setattr(cc, "run_agent", fake)
    notes = fr.review(tmp_path / "reel.mp4", edl, {"title": "T", "lesson": "L"})
    assert len(calls) == 1 and calls[0][0] == "checker" and calls[0][2]["tools"] == "Read"
    assert "Shot 2 (hook, 3.2-6.0s)" in calls[0][1] and 'Voice during this shot: "DIFC & ADGM"' in calls[0][1]
    assert notes == ["👁️ 3s: Says VS but the voice says and."]


def test_blank_box_stickers_are_rejected(tmp_path):
    from PIL import Image, ImageDraw
    from pipeline import real_assets as R
    Image.new("RGB", (400, 300), "white").save(tmp_path / "opaque.png")  # failed cut-out: no transparency
    im = Image.new("RGBA", (400, 300), (0, 0, 0, 0)); ImageDraw.Draw(im).rectangle([20, 20, 380, 280], fill=(250, 250, 250, 255))
    im.save(tmp_path / "blank_card.png")  # a blank white card
    im = Image.new("RGBA", (400, 300), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
    d.rectangle([20, 20, 380, 280], fill=(30, 60, 140, 255)); d.rectangle([40, 200, 200, 240], fill=(230, 190, 60, 255))
    d.text((60, 60), "BANK", fill="white")
    im.save(tmp_path / "bank_card.png")  # a real card: rectangular but with detail
    im = Image.new("RGBA", (400, 300), (0, 0, 0, 0)); ImageDraw.Draw(im).ellipse([60, 40, 340, 260], fill=(180, 140, 40, 255))
    im.save(tmp_path / "coin.png")
    assert R.blank_box(tmp_path / "opaque.png") and R.blank_box(tmp_path / "blank_card.png")
    assert not R.blank_box(tmp_path / "bank_card.png") and not R.blank_box(tmp_path / "coin.png")


def test_video_card_attaches_cover_previews(tmp_path, monkeypatch):
    """Covers go to Discord as attached JPEGs (a bare link sometimes showed as an empty 'Cover A' card)."""
    from PIL import Image
    out = ROOT / "render" / "out"
    out.mkdir(parents=True, exist_ok=True)
    made = []
    for c in "ab":
        p = out / f"cover-{c}.png"
        if not p.exists():
            Image.new("RGB", (1080, 1920), (40, 60, 120)).save(p)
            made.append(p)
    import requests
    from pipeline import discord
    sent = {}
    monkeypatch.setenv("DISCORD_BOT_TOKEN", "t")
    monkeypatch.setenv("DISCORD_CHANNEL_ID", "1")
    monkeypatch.setattr(requests, "post", lambda url, **kw: sent.update(kw) or type("R", (), {"status_code": 200})())
    try:
        discord.reel("T", "https://x/reel.mp4", 40, 100, None, ["a", "b"], None)
    finally:
        for p in made + [out / "cover-a-preview.jpg", out / "cover-b-preview.jpg"]:
            p.unlink(missing_ok=True)
    body = json.loads(sent["data"]["payload_json"])
    assert [e["image"]["url"] for e in body["embeds"]] == ["attachment://cover-a-preview.jpg", "attachment://cover-b-preview.jpg"]
    assert sorted(v[0] for v in sent["files"].values()) == ["cover-a-preview.jpg", "cover-b-preview.jpg"]


def test_qa_counts_numbers_said_in_words():
    from pipeline import qa
    script = {"narration": "Six thousand six hundred fifty, by the end of September.", "beats": []}
    edl = {"shots": [{"type": "stat", "start": 26, "value": 6650, "label": "members"}]}
    assert not any("isn't said" in n for n in qa.check(script, edl))


def test_revoice_refits_the_edit_to_the_new_take(tmp_path, monkeypatch):
    """New voice, same pictures: cuts, stickers, SFX and captions move to the new word timings."""
    import pipeline.reedit as r
    from pipeline.elevenlabs_client import TimedWord
    monkeypatch.setattr(r, "GEN", tmp_path)
    monkeypatch.setenv("ELEVENLABS_VOICE_ID", "v")
    monkeypatch.setenv("ELEVENLABS_API_KEY", "k")

    class FakeEL:
        def tts_with_timestamps(self, text, voice, **kw):  # the new voice is 20% slower
            return b"mp3", [TimedWord(w, round(i * 0.6, 2), round(i * 0.6 + 0.5, 2)) for i, w in enumerate(text.split())]
    import pipeline.elevenlabs_client as ec
    monkeypatch.setattr(ec, "ElevenLabs", FakeEL)
    words = "One two three four five six seven eight nine ten".split()
    edl = {"words": [{"text": w, "start": i * 0.5, "end": i * 0.5 + 0.4, **({"emphasis": True} if i == 3 else {})} for i, w in enumerate(words)],
           "shots": [{"type": "cover", "start": 0, "end": 2.5}, {"type": "image", "start": 2.5, "end": 5.1},
                     {"type": "outro", "start": 5.1, "end": 8.9}],
           "stickers": [{"at": 3.0, "dur": 1}], "sfx": [{"at": 2.5, "type": "hit"}], "voiceover": {"src": "gen/voice.mp3"}}
    msg = r.revoice(edl, {"narration": " ".join(words)})
    assert "re-recorded" in msg and (tmp_path / "voice.mp3").read_bytes() == b"mp3"
    assert edl["shots"][1]["start"] == 3.0 and edl["stickers"][0]["at"] == 3.6 and edl["sfx"][0]["at"] == 3.0
    assert edl["words"][3]["start"] == 1.8 and edl["words"][3].get("emphasis")
    assert abs((edl["shots"][2]["end"] - edl["shots"][2]["start"]) - 3.8) < 0.01  # the end slate keeps its length
    assert edl["durationSec"] == edl["shots"][-1]["end"]


def test_signposts_flag_scaffolding_not_natural_speech():
    from pipeline import script_engine as se
    assert se.signposts("Number one is the scary one. Here's the thing: it lies.")
    assert se.signposts("First, he wired it. Second, it talked.")
    assert se.signposts("Before, cars needed keys. Now, a chatbot starts it.")
    assert not se.signposts("After the crash he rebuilt the Jeep. [excited] It starts when he buckles up.")
    assert not se.signposts("The first car he wired was a 1994 Jeep.")


def test_banned_phrases_one_list_in_prompts_and_code():
    """Writer, Critic and the code check share ONE list (pipeline/voice_rules.py) - they can't drift apart."""
    from pipeline import script_engine as se, voice_rules
    assert se.SIGNPOSTS is voice_rules.PATTERNS
    for ch in ("ai", "shortlist"):
        p = profile.load(ch)
        for role in ("writer", "critic"):
            assert voice_rules.prompt_text() in profile.role_prompt(role, p)
    for label, rx in voice_rules.PHRASES:  # every shown example is really caught by its pattern
        import re
        example = label.split('"')[1].split(" / ")[0].split(" … ")[0].rstrip(",:?")
        assert re.search(rx, example + ("?" if rx.endswith("\\?") else ","), re.I) or "Finally" in label, label


def test_question_answer_pairs_at_most_one_after_hook():
    from pipeline import script_engine as se
    hook_q = "Can you skip the passport desk? Smart Gates take residents. "
    assert not se.signposts(hook_q + "Planning a trip? Scan your passport first.")
    assert se.signposts(hook_q + "Unsure? Scan it. Setting up this winter? That's what we map.")


def test_numbers_rounded_for_the_ear():
    from pipeline import script_engine as se
    assert se.signposts("Can you skip it? Dubai expects over twelve point two million passengers.")
    assert se.signposts("Can you skip it? That's 241,000 people a day.")
    assert not se.signposts("Can you skip it? Over twelve million people fly through in 2026.")


def test_a_figure_the_sources_state_is_exact_on_purpose():
    """Owner, 11 Dec: AED 375,000 (the UAE corporate tax threshold, in the cited source) kept coming back as 'too precise'
    after every Polish, and the warning read as 'announces its structure'."""
    from pipeline import script_engine as se
    text = "Dubai taxes profits above three hundred seventy-five thousand dirhams at nine percent, and 241,000 founders came."
    beats = [{"text": text, "shot": "photo"}]
    script = {"narration": text, "beats": beats, "sources": [{"title": "UAE Ministry of Finance: Cabinet Decision 116 of 2022 - 0% up to 375,000, 9% above"}]}
    probs = [p for p in se.validate(script) if "precise" in p]
    assert len(probs) == 1 and "241,000" in probs[0] and "three hundred" not in probs[0]
    assert not any("announces its structure" in p for p in se.validate(script))
    assert not [p for p in se.validate({**script, "narration": text.replace(", and 241,000 founders came", ""), "beats": [{"text": text.replace(", and 241,000 founders came", ""), "shot": "photo"}]}) if "precise" in p]


def test_opening_is_the_plain_topic_on_every_channel():
    """Owner, 11 Dec (decision 181): no hook styles - the first line says plainly what the reel is about."""
    for ch in ("ai", "shortlist"):
        f = json.loads((ROOT / "channels" / ch / "formats.json").read_text())
        assert list(f["hook_styles"]) == ["plain_topic"] and "6 spoken words" in f["hook_styles"]["plain_topic"]
        assert "≤6 spoken words" in (ROOT / "channels" / ch / "bible.md").read_text()
    critic = (ROOT / "pipeline" / "prompts" / "critic.md").read_text()
    assert "at most 6 spoken words" in critic and "hook ≤10 words" not in critic


def test_first_beat_over_six_words_is_flagged():
    from pipeline import script_engine as se
    rest = [{"text": " ".join(["word"] * 12), "shot": "photo"} for _ in range(7)]

    def problems(first):
        beats = [{"text": first, "shot": "hook"}, *rest]
        return se.validate({"beats": beats, "narration": " ".join(b["text"] for b in beats)})
    assert not any("first beat" in p for p in problems("[serious] New York banned AI chatbot toys."))  # tags don't count
    assert any("first beat has 9 spoken words" in p for p in problems("What if your child's toy could talk back tonight?"))


def test_critic_revision_keeps_the_engine_styles(monkeypatch):
    """The Critic's schema has no caption_style: a revised script used to lose it, so every reel fell back to 'block'."""
    from pipeline import script_engine as se
    monkeypatch.setattr(se, "run_agent", lambda *a, **k: {"verdict": "revised", "script": {"title": "t", "hook_style": "other"}})
    final, _ = se.critique({"title": "t", "hook_style": "plain_topic", "caption_style": "pop"})
    assert final["caption_style"] == "pop" and final["hook_style"] == "plain_topic"


def test_ai_opening_card_is_cut_at_2_4_seconds():
    from pipeline import build_edl
    look = json.loads((ROOT / "channels" / "ai" / "look.json").read_text())
    assert look["hook_seconds"] == 2.4 and "max_shot_seconds" not in look  # only the opening changes on the AI channel
    shots = [{"type": "cover", "start": 0.0, "end": 5.0, "cover": {"text": "AI TOYS *BANNED*", "person": "gen/cover_object.png"},
              "beatShot": {"type": "hook", "src": "gen/beat0.jpg", "text": "AI TOYS BANNED", "hideCaptions": True}},
             {"type": "image", "src": "gen/beat1.jpg", "start": 5.0, "end": 12.0}]
    assert build_edl.split_long_shots(shots, [i * 0.5 for i in range(24)], look) == 1
    assert shots[0]["end"] == 2.45 and shots[1]["type"] == "image" and shots[1]["src"] == "gen/beat0.jpg" and "text" not in shots[1]
    assert shots[2]["end"] == 12.0 and len(shots) == 3  # later pictures are not split on this channel


def test_long_shot_gets_a_second_picture_not_a_reanimation():
    """Owner, 11 Dec (decision 182): 'slides that don't change just get a re-animation entry'."""
    from pipeline import build_edl
    look = {"hook_seconds": 2.6, "max_shot_seconds": 4.0}
    starts = [i * 0.5 for i in range(40)]
    shots = [{"type": "photo", "src": "gen/beat1.jpg", "cut": False, "source": "A", "start": 0.0, "end": 7.0,
              "alt": {"src": "gen/beat1_alt.jpg", "source": "B"}},
             {"type": "image", "src": "gen/beat2.png", "motion": "pan", "start": 7.0, "end": 14.0, "alt": {"src": "gen/beat2_alt.png"}},
             {"type": "image", "src": "gen/beat3.png", "motion": "pan", "start": 14.0, "end": 20.0}]
    assert build_edl.split_long_shots(shots, starts, look) == 3
    assert [s["src"] for s in shots] == ["gen/beat1.jpg", "gen/beat1_alt.jpg", "gen/beat2.png", "gen/beat2_alt.png",
                                          "gen/beat3.png", "gen/beat3.png"]  # no second picture: the old camera-move cut
    assert shots[1]["source"] == "B" and "source" not in shots[3] and "alt" not in shots[1]


def test_every_reel_composes_its_own_music(monkeypatch, tmp_path):
    """Owner, 11 Dec: 'we are repeating music' - a library track is only the fallback when composing fails."""
    from pipeline import make_reel as mr
    src = (ROOT / "pipeline" / "make_reel.py").read_text()
    body = src[src.index("def voice_stage"):src.index("def load_voice")]
    assert body.index("sound.make_music(") < body.index("shared_music(script")
    claude = (ROOT / "CLAUDE.md").read_text()
    assert "Quality before credits" in claude and "Ask before spending ElevenLabs credits" not in claude
    monkeypatch.setattr(mr, "PROFILE", {**mr.PROFILE, "look": {"max_shot_seconds": 4.0}})
    from pipeline.elevenlabs_client import TimedWord
    script = {"beats": [{"text": "one two", "shot": "hook"}, {"text": "three four five six", "shot": "image"}, {"text": "seven", "shot": "image"}]}
    t = [0.0, 0.5, 1.0, 3.0, 5.0, 6.5, 7.0]
    words = [TimedWord(text=w, start=s, end=s + 0.3) for w, s in zip("one two three four five six seven".split(), t)]
    assert mr.long_beats(script, words) == {1}  # 1.0 -> 7.0 s is over 4.0 + 1.2; the first beat is the cover's job


def test_shortlist_reel_look_is_calm_and_sticker_free():
    """Owner, 11 Dec (decision 184, quiz): no cartoon stickers, clean cuts only, one caption style on Shortlist."""
    from pipeline import build_edl
    look = json.loads((ROOT / "channels" / "shortlist" / "look.json").read_text())
    assert look["stickers"] is False and look["caption_styles"] == ["lower"]
    styles = {look["edit_styles"]["default"], *look["edit_styles"]["by_format"].values()}
    used = set(look["transitions"]) | {look["twist_transition"]} | {t for s in styles for t in build_edl.EDIT_STYLES[s]["transitions"]}
    assert used <= {"none", "zoom"}  # no whip, flash or glitch
    assert "No stickers on this channel" in (ROOT / "channels" / "shortlist" / "bible.md").read_text()
    src = (ROOT / "pipeline" / "make_reel.py").read_text()
    assert 'PROFILE["look"].get("stickers", True)' in src  # the media stage makes none even if a script still lists some
    assert "stickers" not in json.loads((ROOT / "channels" / "ai" / "look.json").read_text())  # AI channel keeps its stickers


def test_shortlist_audience_follows_the_topic_not_founders(monkeypatch):
    """Owner, 11 Dec (decision 185): a reel about wills came out with a founder angle - 'founder' was the only
    audience the channel files ever named."""
    ch = ROOT / "channels" / "shortlist"
    bible, persona = (ch / "bible.md").read_text(), (ch / "persona.md").read_text()
    assert "Who the reel is for" in bible and "Not every viewer is a founder" in bible
    assert "founder's side" not in persona and "talking to one founder" not in bible
    prof = json.loads((ch / "profile.json").read_text())
    assert "audience" in prof["script_fields"]
    assert not any("your business" in c or "zone, licence" in c for c in prof["caption"]["cta_rotation"])  # added to EVERY caption
    from pipeline import script_engine as se
    monkeypatch.setattr(se, "PROFILE", {**se.PROFILE, "audience_check": prof["audience_check"]})
    beats = [{"text": "DIFC wills cover Dubai property.", "shot": "hook"}] + [{"text": " ".join(["word"] * 11), "shot": "photo"} for _ in range(7)]
    base = {"beats": beats, "narration": " ".join(b["text"] for b in beats), "audience": "expat families and property owners"}
    assert not any("the reel is for" in p for p in se.validate(base))
    assert any("says 'founders'" in p for p in se.validate({**base, "cta_hook": "What most founders miss about wills"}))
    ok = {**base, "audience": "founders setting up a company", "cta_hook": "What most founders miss"}
    assert not any("the reel is for" in p for p in se.validate(ok))


def test_shortlist_has_a_personal_and_family_pillar():
    """Owner, 11 Dec (decision 186): personal topics (wills, family visas, owning a home) get their own pillar and
    pictures no longer default to business people."""
    ch = ROOT / "channels" / "shortlist"
    prof, fmts = json.loads((ch / "profile.json").read_text()), json.loads((ch / "formats.json").read_text())
    assert prof["pillars"]["personal_family"]["percent"] == 15 and sum(v["percent"] for v in prof["pillars"].values()) == 100
    assert any("personal_family" in v["pillars"] for v in fmts["formats"].values())
    assert "personal_family" not in fmts["series"]["FOUNDER MISTAKES"]["pillars"]
    assert fmts["series"]["FAMILY & ASSETS"]["pillars"] == ["personal_family"]  # decision 187: its own badge
    assert "personal_family" in prof["caption"]["pillar_notes"] and "`personal_family`" in (ch / "bible.md").read_text()
    look = json.loads((ch / "look.json").read_text())
    for k in ("image_style", "image_style_dark"):
        assert "business community" not in look[k] and "mixed international residents" in look[k]
    import re
    assert re.search(json.loads((ch / "scout.json").read_text())["keywords_regex"], "DIFC wills for expat families")


def test_prompts_ask_for_complete_sentences():
    """Owner, 11 Dec (decision 188): 'You must be at least twenty-one and non-Muslim.' - for what? It sounded broken."""
    for name in ("writer.md", "critic.md"):
        assert "complete on its own" in (ROOT / "pipeline" / "prompts" / name).read_text().lower()


def test_collage_pieces_are_one_kind_on_light_looks(monkeypatch):
    from pipeline import build_edl as B
    mixed = [{"src": "a", "kind": "logo"}, {"src": "b", "kind": "photo"}, {"src": "c", "kind": "logo"}]
    monkeypatch.setattr(B, "_LOOK", {"theme": {"mode": "light"}})
    assert [e["src"] for e in B.same_kind(mixed)] == ["a", "c"]          # two logos and a photo: the logos stay
    assert B.same_kind(mixed[:2]) == mixed[:2]                            # two pieces are left alone
    monkeypatch.setattr(B, "_LOOK", {})
    assert B.same_kind(mixed) == mixed                                    # dark looks unchanged


def test_sales_is_a_drafted_footage_channel(chans):
    """Decision 216: the footage channel is valid while drafted, and the Worker learns `footage: true` at go-live."""
    p = profile.load("sales")
    assert not profile.live(p) and p["footage"]["claims_file"] == "claims.json"
    assert (profile.reels_prefix(p), profile.state_prefix(p), profile.secret_suffix(p)) == ("reels/sales", "state/sales", "_SALES")
    assert "sales" not in profile.worker_map()["channels"]  # no Discord channel yet
    claims = json.loads((chans / "sales" / "claims.json").read_text())
    assert claims["allowed_numbers"] == [] and claims["allowed_claims"] == [] and "NOC" in claims["watch_words"]
    f = chans / "sales" / "profile.json"
    q = json.loads(f.read_text())
    q.update(enabled=True, discord_channel_id="4242")
    f.write_text(json.dumps(q))
    profile._load.cache_clear()
    m = profile.worker_map()["channels"]
    assert m["sales"]["footage"] is True and m["sales"]["live"] is True and m["sales"]["storage"] == "sales/"
    assert "footage" not in m["ai"] and "footage" not in m["shortlist"]
    assert "sales" not in profile.due("scout") and "sales" not in profile.due("breaking")  # footage channels never scout
