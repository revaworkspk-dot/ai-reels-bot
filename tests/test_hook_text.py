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
