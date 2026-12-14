"""Footage mode guards (pipeline/footage.py): pure functions only, no network, no ffmpeg."""
from __future__ import annotations

import json
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
import pipeline.footage as F  # noqa: E402


def W(*items):
    """words from (text, start, end) tuples"""
    return [{"text": t, "start": s, "end": e} for t, s, e in items]


def clip(words, duration=None):
    return {"words": words, "duration": duration if duration is not None else (words[-1]["end"] + 1 if words else 1)}


# -------------------------------------------------------------- settings / note
def test_settings_defaults_and_overrides():
    cfg = F.settings({})
    assert cfg["max_seconds"] == 75 and cfg["pause_keep"] == 0.35 and cfg["outro"]["duration"] == 3.2
    cfg = F.settings({"footage": {"max_seconds": 40, "outro": {"name": "Ali"}}})
    assert cfg["max_seconds"] == 40 and cfg["outro"]["name"] == "Ali" and cfg["outro"]["duration"] == 3.2


def test_note_rules_title_and_length():
    cfg = F.settings({})
    r = F.note_rules("keep under 40s, title: 5 marla plots ready", cfg)
    assert r == {"title": "5 marla plots ready", "max_seconds": 40.0}
    assert F.note_rules("drop the first take", cfg) == {"title": None, "max_seconds": 75.0}
    assert F.note_rules('Title: "Let\'s talk plots"', cfg)["title"] == "Let's talk plots"


# -------------------------------------------------------------- ranges
def test_validate_keep_drops_bad_ranges():
    clips = [clip(W(("a", 0, .2), ("b", .3, .5), ("c", .6, .8))), clip(W(("d", 0, .2)))]
    keep = [{"clip": 0, "first_word": 0, "last_word": 1},
            {"clip": 0, "first_word": 1, "last_word": 2},      # overlaps
            {"clip": 2, "first_word": 0, "last_word": 0},      # no clip 2
            {"clip": 1, "first_word": 0, "last_word": 5},      # out of range
            {"clip": 0, "first_word": 2, "last_word": 2},
            {"clip": 1, "first_word": 0, "last_word": 0},
            {"clip": 0, "first_word": "x", "last_word": 0},    # not an int
            {"clip": 1, "first_word": True, "last_word": 0}]   # bool is not a word number
    ranges, notes = F.validate_keep(keep, clips)
    assert ranges == [{"clip": 0, "first": 0, "last": 1}, {"clip": 0, "first": 2, "last": 2}, {"clip": 1, "first": 0, "last": 0}]
    assert len(notes) == 5 and all(n.startswith("Edit plan: ignored") for n in notes)


def test_validate_keep_first_after_last():
    clips = [clip(W(("a", 0, .2), ("b", .3, .5)))]
    ranges, notes = F.validate_keep([{"clip": 0, "first_word": 1, "last_word": 0}], clips)
    assert ranges == [] and "first word after last" in notes[0]


def test_range_to_cut_pads_and_clamps_to_gap_midpoints():
    w = W(("a", 1.0, 1.4), ("b", 1.45, 2.0), ("c", 3.0, 3.5), ("d", 3.52, 4.0))
    # wide gaps on both sides: plain padding
    assert F.range_to_cut(w, 1, 1, 10) == pytest.approx((1.425, 2.10))  # start clamped to midpoint of a|b gap
    s, e = F.range_to_cut(w, 2, 2, 10)
    assert s == pytest.approx(2.94) and e == pytest.approx(3.51)  # end clamped to midpoint of c|d (tiny gap)
    # clip bounds
    w2 = W(("x", 0.02, 0.5), ("y", 0.6, 0.95))
    assert F.range_to_cut(w2, 0, 1, 1.0) == pytest.approx((0.0, 1.0))


def test_tighten_long_pauses_without_cutting_words():
    w = W(("a", 0, .5), ("b", .6, 1.0), ("c", 3.0, 3.4), ("d", 3.5, 3.9))
    segs = F.tighten(w, 0, 0, 3, -0.0, 4.0, 0.35)
    assert len(segs) == 2
    a, b = segs
    assert (a["first"], a["last"], b["first"], b["last"]) == (0, 1, 2, 3)
    assert a["end"] == pytest.approx(1.0 + 0.175) and b["start"] == pytest.approx(3.0 - 0.175)
    remaining_pause = (a["end"] - 1.0) + (3.0 - b["start"])
    assert remaining_pause == pytest.approx(0.35)
    # a short pause (<= 2*pause_keep) stays untouched
    assert len(F.tighten(W(("a", 0, .5), ("b", 1.1, 1.5)), 0, 0, 1, 0, 1.6, 0.35)) == 1


def test_merge_segments():
    segs = [{"clip": 0, "start": 0, "end": 1.0, "first": 0, "last": 2},
            {"clip": 0, "start": 1.05, "end": 2.0, "first": 3, "last": 5},   # same clip, gap .05 -> merge
            {"clip": 0, "start": 2.5, "end": 3.0, "first": 6, "last": 7},    # gap .5 -> separate
            {"clip": 1, "start": 3.02, "end": 4.0, "first": 0, "last": 1},   # other clip -> separate
            {"clip": 0, "start": 0.0, "end": 0.5, "first": 0, "last": 0}]    # earlier words again -> separate
    out = F.merge_segments(segs)
    assert [(s["clip"], s["start"], s["end"], s["first"], s["last"]) for s in out] == [
        (0, 0, 2.0, 0, 5), (0, 2.5, 3.0, 6, 7), (1, 3.02, 4.0, 0, 1), (0, 0.0, 0.5, 0, 0)]


def test_quantise_on_frames_and_inside_clip():
    out = F.quantise([{"clip": 0, "start": 0.012, "end": 1.049, "first": 0, "last": 0},
                      {"clip": 0, "start": 9.9, "end": 10.4, "first": 1, "last": 1}], [10.0])
    assert out[0]["start"] == 0 and out[0]["end"] == pytest.approx(31 / 30)
    assert out[1]["end"] == pytest.approx(10.0)
    for s in out:
        assert abs(s["start"] * 30 - round(s["start"] * 30)) < 1e-9


def _talk():
    """Clip 0: a false start then the full sentence. Clip 1: a closing line."""
    c0 = W(("Assalam", 0.5, 0.9), ("o", 0.92, 1.0), ("alaikum", 1.02, 1.5),
           ("Mumtaz", 2.0, 2.4), ("City", 2.45, 2.8),                                      # false start (3, 4)
           ("Mumtaz", 4.5, 4.9), ("City", 4.95, 5.3), ("mein", 5.35, 5.6), ("5", 5.7, 5.9), ("marla", 5.95, 6.4),
           ("plots", 6.45, 6.9), ("available", 8.2, 8.9), ("hain.", 8.95, 9.3))           # long pause before "available"
    c1 = W(("WhatsApp", 0.4, 0.9), ("karein.", 0.95, 1.4))
    return [clip(c0, 10.0), clip(c1, 2.0)]


def test_plan_segments_cuts_false_start_and_tightens():
    clips = _talk()
    ranges = [{"clip": 0, "first": 0, "last": 2}, {"clip": 0, "first": 5, "last": 12}, {"clip": 1, "first": 0, "last": 1}]
    segs = F.plan_segments(ranges, clips, 0.35)
    assert [s["clip"] for s in segs] == [0, 0, 0, 1]  # greeting, sentence split at the 1.3 s pause, closing line
    assert segs[1]["last"] == 10 and segs[2]["first"] == 11
    words = F.retime_words(segs, clips)
    assert [w["text"] for w in words] == ["Assalam", "o", "alaikum", "Mumtaz", "City", "mein", "5", "marla", "plots",
                                          "available", "hain.", "WhatsApp", "karein."]
    assert F.verify(segs, words) == []
    # no false-start words, and the 1.3 s pause is down to 0.35 s
    i = [w["text"] for w in words].index("available")
    assert words[i]["start"] - words[i - 1]["end"] == pytest.approx(0.35, abs=1 / 30 + 1e-6)


def test_enforce_length_drops_from_the_end_with_a_note():
    clips = _talk()
    segs = F.plan_segments([{"clip": 0, "first": 0, "last": 12}, {"clip": 1, "first": 0, "last": 1}], clips, 0.35)
    total = F.total_seconds(segs)
    out, notes = F.enforce_length(segs, clips, max_s=total - 0.8, min_s=1)
    assert F.total_seconds(out) <= total - 0.8 + 1e-6
    assert notes and notes[0].startswith("Cut to") and "karein." in notes[0]
    # under the minimum: refuse
    with pytest.raises(F.FootageError):
        F.enforce_length(segs, clips, max_s=75, min_s=60)
    # within limits: unchanged, no note
    same, notes = F.enforce_length(segs, clips, max_s=75, min_s=1)
    assert same == segs and notes == []


def test_enforce_length_prefers_a_sentence_end():
    c = W(("One", 0, .4), ("two.", .45, .9), ("Three", 1.0, 1.4), ("four", 1.45, 1.9), ("five", 1.95, 2.4))
    clips = [clip(c, 3.0)]
    segs = F.plan_segments([{"clip": 0, "first": 0, "last": 4}], clips, 0.35)
    out, notes = F.enforce_length(segs, clips, max_s=1.8, min_s=0.5)
    words = F.retime_words(out, clips)
    assert [w["text"] for w in words] == ["One", "two."]
    assert "Three four five" in notes[0]


def test_verify_catches_problems():
    segs = [{"clip": 0, "start": 0, "end": 1.0, "first": 0, "last": 0}]
    bad = [{"text": "a", "start": 0.5, "end": 0.6}, {"text": "b", "start": 0.2, "end": 1.5}]
    p = F.verify(segs, bad, video_seconds=2.0)
    assert any("out of order" in x for x in p) and any("not inside" in x for x in p) and any("talk.mp4" in x for x in p)
    assert F.verify(segs, [{"text": "a", "start": 0.1, "end": 0.9}], video_seconds=1.0 + 1 / 30) == []


def test_pick_emphasis_caps_and_spacing():
    words = [{"text": f"w{i}", "start": i, "end": i + .5, "clip": 0, "index": i} for i in range(12)]
    out = F.pick_emphasis(words, [{"clip": 0, "word": 1}, {"clip": 0, "word": 2}, {"clip": 0, "word": 7},
                                  {"clip": 0, "word": 9}, {"clip": 3, "word": 0}])
    assert [i for i, w in enumerate(out) if w.get("emphasis")] == [1, 7]  # 12 words -> max 2; 2 is too close to 1
    nums = [{"text": t, "start": i, "end": i + .5, "clip": 0, "index": i} for i, t in enumerate("plot sirf 50 lakh mein".split())]
    assert [w["text"] for w in F.pick_emphasis(nums, []) if w.get("emphasis")] == ["50"]


# -------------------------------------------------------------- claims
def _timed(text):
    return [{"text": t, "start": float(i), "end": i + .5} for i, t in enumerate(text.split())]


CLAIMS = {"allowed_numbers": ["5 marla", "10 marla"], "allowed_claims": ["RDA approved NOC 2018"],
          "watch_words": ["approved", "NOC", "possession", "guaranteed", "return", "profit", "%", "lakh", "crore", "price"]}


def test_flag_claims_with_claims_file():
    ok = F.flag_claims(_timed("Mumtaz City mein paanch marla plots hain aur RDA se NOC approved hai"), CLAIMS)
    assert ok == []  # "paanch marla" = 5 marla; NOC/approved covered by the allowed claim
    lines = F.flag_claims(_timed("plot ki price sirf 45 lakh hai aur 30% guaranteed return milega"), CLAIMS)
    assert lines and all(x.startswith("Check claim at") for x in lines)
    joined = " ".join(lines)
    assert "45 lakh" in joined and "30%" in joined and "guaranteed" in joined


def test_flag_claims_without_claims_file_lists_everything():
    lines = F.flag_claims(_timed("5 marla plot hai"), None)
    assert len(lines) == 1 and "at 0s" in lines[0] and "5 marla" in lines[0]
    assert F.flag_claims(_timed("NOC approved hai"), None)
    assert F.flag_claims(_timed("aap kaise hain"), None) == []


def test_flag_claims_urdu_script_and_cap():
    assert F.flag_claims(_timed("پانچ مرلہ پلاٹ"), None)  # "5 marla" in Urdu script
    many = " filler filler filler filler filler filler filler filler filler ".join(f"{i}0 lakh" for i in range(1, 15))
    lines = F.flag_claims(_timed(many), None, max_lines=10)
    assert len(lines) == 11 and lines[-1].startswith("…and 4 more")


def test_guard_title_never_invents_numbers():
    known = "Mumtaz City mein paanch marla plots available hain"
    assert F.guard_title("*5 marla* plots in Mumtaz City", known) == ("*5 marla* plots in Mumtaz City", [])
    t, notes = F.guard_title("10 marla plots for 45 lakh", known)
    assert "45" not in t and "10" not in t and notes and "removed" in notes[0]
    assert t == "plots for"


def test_guard_caption_drops_invented_number_lines():
    known = "5 marla plots available hain WhatsApp +92 300 1234567"
    cap = "5 marla plots available!\nSirf 45 lakh mein.\nWhatsApp karein: +92 300 1234567\n#MumtazCity #5marla #10marla #Islamabad"
    out, notes = F.guard_caption(cap, known)
    assert "45 lakh" not in out and "5 marla plots available!" in out and "+92 300 1234567" in out
    assert "#5marla" in out and "#10marla" not in out and "#MumtazCity" in out
    assert len(notes) == 2


# -------------------------------------------------------------- links / logs
def test_share_links():
    assert F.drive_id("https://drive.google.com/file/d/1AbCdEfGhIjKlMnOp/view?usp=sharing") == "1AbCdEfGhIjKlMnOp"
    assert F.drive_id("https://drive.google.com/open?id=1AbCdEfGhIjKlMnOp") == "1AbCdEfGhIjKlMnOp"
    assert F.drive_id("https://example.com/file/d/1AbCdEfGhIjKlMnOp") is None
    kind, u = F.direct_url("https://drive.google.com/file/d/1AbCdEfGhIjKlMnOp/view")
    assert kind == "drive" and u == "https://drive.usercontent.google.com/download?id=1AbCdEfGhIjKlMnOp&export=download&confirm=t"
    kind, u = F.direct_url("https://www.dropbox.com/scl/fi/abc/clip.mp4?rlkey=xyz&dl=0")
    assert kind == "dropbox" and "dl=1" in u and "rlkey=xyz" in u and "dl=0" not in u
    assert F.direct_url("https://www.dropbox.com/s/abc/clip.mp4")[1].endswith("?dl=1")
    d = "https://cdn.discordapp.com/attachments/1/2/clip.mp4?ex=1&is=2&hm=abc"
    assert F.direct_url(d) == ("direct", d)
    assert F.parse_urls(f" {d}\n<https://x.com/a.mp4>\nnot a link\n{d}") == [d, "https://x.com/a.mp4"]


def test_redact_hides_links():
    line = "404 Client Error for url: https://cdn.discordapp.com/attachments/1/2/c.mp4?ex=1&hm=SECRET and http://x.io/a"
    out = F.redact(line)
    assert "SECRET" not in out and "attachments" not in out and "http" not in out
    assert "<cdn.discordapp.com link>" in out and "<x.io link>" in out


def test_parse_stt_keeps_words_and_events():
    resp = {"language_code": "urd", "words": [
        {"text": "Salam", "start": 0.1, "end": 0.5, "type": "word"}, {"text": " ", "start": 0.5, "end": 0.6, "type": "spacing"},
        {"text": "(laughter)", "start": 0.6, "end": 1.2, "type": "audio_event"}, {"text": "ji", "start": 1.3, "end": 1.5, "type": "word"}]}
    st = F.parse_stt(resp)
    assert [w["text"] for w in st["words"]] == ["Salam", "ji"] and st["events"][0]["text"] == "(laughter)" and st["language"] == "urd"


# -------------------------------------------------------------- EDL
def test_build_edl_from_fake_transcript_and_plan():
    clips = _talk()
    plan = {"keep": [{"clip": 0, "first_word": 0, "last_word": 2}, {"clip": 0, "first_word": 5, "last_word": 12},
                     {"clip": 1, "first_word": 0, "last_word": 1}],
            "emphasis": [{"clip": 0, "word": 8}]}
    ranges, notes = F.validate_keep(plan["keep"], clips)
    assert notes == []
    segs = F.plan_segments(ranges, clips, 0.35)
    words = F.pick_emphasis(F.retime_words(segs, clips), plan["emphasis"])
    cfg = F.settings({"footage": {"outro": {"name": "Ali", "role": "Property Advisor", "cta": "Want details?",
                                            "action": "WhatsApp me", "contact": "WhatsApp +92 300 1234567", "duration": 3.2}}})
    look = {"theme": {"primary": "#123456"}, "caption_styles": ["lower", "block"]}
    edl = F.build_edl(segs, words, "*5 marla* plots", cfg, look, music="https://media.example/m.mp3")
    shots = edl["shots"]
    talk = [s for s in shots if s["type"] == "footage"]
    assert len(talk) == len(segs) == 4
    assert [s["zoom"] for s in talk] == [1, 1.12, 1, 1.12]
    assert talk[0]["title"] == "*5 marla* plots" and talk[0]["titleUntil"] == 2.6
    assert all("title" not in s for s in talk[1:])
    assert all(s["from"] == s["start"] and s["src"] == "gen/talk.mp4" for s in talk)
    for a, b in zip(talk, talk[1:]):
        assert a["end"] == pytest.approx(b["start"])
    out = shots[-1]
    assert out["type"] == "outro" and out["hideCaptions"] and out["outro"]["bg"] == "gen/last.jpg"
    assert out["outro"]["name"] == "Ali" and out["outro"]["contact"] == "WhatsApp +92 300 1234567"
    D = F.total_seconds(segs)
    assert out["start"] == pytest.approx(D, abs=1e-3) and edl["durationSec"] == pytest.approx(D + 3.2, abs=1e-3)
    assert edl["footage"] is True and edl["autoSfx"] is False and edl["captionStyle"] == "lower"
    assert edl["voiceover"] == {"src": "gen/voice.mp3", "volume": 1}
    assert edl["music"] == {"src": "https://media.example/m.mp3", "volume": 0.22, "duckVolume": 0.08, "loop": True}
    assert [w["text"] for w in edl["words"] if w.get("emphasis")] == ["5"]
    assert all(set(w) <= {"text", "start", "end", "emphasis"} for w in edl["words"])
    assert all(w["end"] <= D + 1e-6 for w in edl["words"])
    json.dumps(edl)  # serialisable
    assert "music" not in F.build_edl(segs, words, "t", cfg, look)
