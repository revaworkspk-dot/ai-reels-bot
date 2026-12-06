"""Shared asset library: photos + music shared by all channels, AI pictures only inside their channel and look."""
from __future__ import annotations

import json
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
from pipeline import shared_library as SL  # noqa: E402


@pytest.fixture
def lib(monkeypatch, tmp_path):
    monkeypatch.setattr(SL, "INDEX", tmp_path / "library.json")
    monkeypatch.setattr(SL, "NEW", tmp_path / "new.json")
    monkeypatch.setattr(SL, "channel_look", lambda: ("shortlist", "light"))
    assets = [
        {"id": "p1", "kind": "photo", "text": "Almas Tower", "channel": "ai", "look": "dark", "path": "x"},
        {"id": "i1", "kind": "image", "text": "Dubai office lobby with founders | line", "channel": "ai", "look": "dark", "path": "x"},
        {"id": "i2", "kind": "image", "text": "Dubai office lobby with founders | line", "channel": "shortlist", "look": "light", "path": "x"},
        {"id": "m1", "kind": "music", "text": "tense dark synth", "channel": "ai", "look": "dark", "energy": "tense", "path": "x", "secs": 45},
    ]
    (tmp_path / "library.json").write_text(json.dumps({"assets": assets}))
    return tmp_path


def test_photos_and_music_shared_images_stay_in_channel(lib):
    assert [a["id"] for a in SL.find("photo", "Almas Tower Dubai")] == ["p1"]
    assert [a["id"] for a in SL.find("image", "founders in a Dubai office lobby")] == ["i2"]
    assert [a["id"] for a in SL.find("music", "tense dark synth", energy="tense")] == ["m1"]
    assert SL.find("music", "tense dark synth", energy="hype") == []
    assert SL.find("photo", "Burj Khalifa") == []


def test_merge_adds_and_counts_uses(lib, monkeypatch):
    monkeypatch.setenv("GITHUB_RUN_ID", "777")
    SL.mark_used({"id": "p1"})
    (lib / "new.json").write_text(json.dumps({**json.loads((lib / "new.json").read_text()),
                                              "add": [{"id": "n1", "kind": "photo", "text": "DIFC Gate", "path": "y"}]}))
    assert SL.merge() == 2
    idx = {a["id"]: a for a in json.loads((lib / "library.json").read_text())["assets"]}
    assert "n1" in idx and "777" in idx["p1"]["used_in"]


def test_add_needs_r2(lib, monkeypatch, tmp_path):
    for k in ("R2_ACCOUNT_ID", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY"):
        monkeypatch.delenv(k, raising=False)
    f = tmp_path / "a.jpg"
    f.write_bytes(b"x")
    assert SL.add("photo", f, "x") is None and not (lib / "new.json").exists()
