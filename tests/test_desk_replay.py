"""Owner, 18 Dec: an older run's script card can be replayed into the Studio without posting to Discord."""
from __future__ import annotations

import json

from pipeline import desk, discord


def test_desk_script_matches_the_live_card_fields():
    s = {"title": "T", "narration": "[warm] Islamabad ka naya plan.", "caption": "c", "lesson": "l",
         "beats": [{"text": "[warm] Islamabad ka naya plan.", "shot": "hook", "my_take": True}],
         "sources": [{"title": "Dawn", "url": "https://dawn.com/x"}]}
    d = discord.desk_script(s, {"verdict": "pass", "verification": "confirmed"}, [])
    assert d["narration"] == s["narration"] and d["my_take"] == "Islamabad ka naya plan." and d["words"] == 4
    assert d["shots"] == ["hook"] and d["verdict"] == "pass" and d["sources"][0]["title"] == "Dawn"


def test_replay_notes_one_script_card_and_sends(monkeypatch, tmp_path):
    work = tmp_path / "work"
    work.mkdir()
    s = {"title": "T", "narration": "Islamabad ka naya plan.", "caption": "c",
         "beats": [{"text": "Islamabad ka naya plan.", "shot": "hook"}], "sources": []}
    (work / "script.json").write_text(json.dumps(s))
    monkeypatch.setattr(desk, "ROOT", tmp_path)
    monkeypatch.setattr(desk, "OUT", work / "desk_events.jsonl")
    monkeypatch.setattr(desk, "target", lambda: "https://desk.example/hooks/reels")
    sent = []
    monkeypatch.setattr(desk, "send", lambda: sent.append([json.loads(x) for x in (work / "desk_events.jsonl").read_text().splitlines()]) or 0)
    monkeypatch.setenv("GITHUB_RUN_ID", "50244917346")
    assert desk.replay() == 0
    ev = sent[0]
    assert len(ev) == 1 and ev[0]["stage"] == "script" and ev[0]["run_id"] == "50244917346" and ev[0]["title"] == "T"
