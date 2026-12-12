"""Light-look headlines keep proper names when an ALL CAPS headline becomes sentence case (Kublai Khan reel, 11 Dec)."""
from __future__ import annotations

import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
from pipeline import build_edl as B  # noqa: E402


def test_names_keep_capitals(monkeypatch):
    monkeypatch.setattr(B, "_LOOK", {"theme": {"mode": "light"}})
    script = {"beats": [{"text": "Marco Polo saw it."}, {"text": "In 1260, Kublai Khan printed money in Stockholm's style."}]}
    names = B.proper_names(script)
    assert {"kublai", "khan", "polo", "stockholm"} <= names
    assert B.hook_text("KUBLAI KHAN'S *PAPER* MONEY", names) == "Kublai Khan's *paper* money"
    assert B.hook_text("SETUP IN THE UAE", names) == "Setup in the UAE"
    assert B.hook_text("Already mixed Case", names) == "Already mixed Case"


def test_dark_look_unchanged(monkeypatch):
    monkeypatch.setattr(B, "_LOOK", {"theme": {}})
    assert B.hook_text("Kublai Khan's paper money", {"khan"}) == "KUBLAI KHAN'S PAPER MONEY"


def test_series_after_the_fact(tmp_path, monkeypatch):
    import json
    from pipeline import reedit
    monkeypatch.setattr(reedit, "GEN", tmp_path)
    monkeypatch.setattr(reedit, "WORK", tmp_path)
    monkeypatch.setattr(reedit.mr, "PROFILE", {"formats": {"series": {"MONEY, A HISTORY": {}}}})
    (tmp_path / "cover-a.json").write_text("{}")
    edl, script = {"shots": [{"type": "hook", "cover": {"text": "x"}}]}, {}
    assert reedit.set_series(edl, script, "Money, a history") == "series badge: MONEY, A HISTORY"
    assert edl["series"] == script["series"] == edl["shots"][0]["cover"]["series"] == "MONEY, A HISTORY"
    assert json.loads((tmp_path / "cover-a.json").read_text())["series"] == "MONEY, A HISTORY"
    assert "not one of" in reedit.set_series(edl, script, "Made up")


def test_refused_model_falls_back_to_opus(monkeypatch):
    from pipeline import claude_cli as C
    seen = []

    def fake(role, *a):
        seen.append(C.os.environ.get("CLAUDE_MODEL"))
        if len(seen) == 1:
            raise C.ClaudeError("writer: There's an issue with the selected model (claude-fable-5-2). It may not exist or you may not have access to it.")
        return {"ok": True}
    monkeypatch.setattr(C, "_run", fake)
    monkeypatch.setattr(C.profile, "load", lambda: {"claude_models": {"writer": "claude-fable-5-2"}})
    monkeypatch.delenv("CLAUDE_MODEL", raising=False)
    assert C.run_agent("writer", "t", {}, system="s") == {"ok": True}
    assert seen == [None, "opus"] and "CLAUDE_MODEL" not in C.os.environ


def test_opening_card_survives_a_new_picture(monkeypatch):
    from pipeline import reedit
    monkeypatch.setattr(B, "_LOOK", {"theme": {"mode": "light"}})
    edl = {"shots": [{"type": "image", "src": "gen/beat0_fix.png", "beat": 0, "start": 0, "end": 3}]}
    script = {"beats": [{"shot": "hook", "headline": "EUROPE'S FIRST *BANKNOTES*", "text": "Europe's first banknotes."}]}
    assert reedit.keep_opening(edl, script)
    sh = edl["shots"][0]
    assert sh["type"] == "hook" and sh["src"] == "gen/beat0_fix.png" and sh["text"] == "Europe's first *banknotes*"
