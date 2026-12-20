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


def _jpeg(seed: int, size=(64, 48)) -> bytes:
    import io
    from PIL import Image
    im = Image.new("RGB", size)
    im.putdata([((x * seed) % 256, (y * 7 + seed) % 256, (x * y) % 256) for y in range(size[1]) for x in range(size[0])])
    b = io.BytesIO()
    im.save(b, "JPEG", quality=95)
    return b.getvalue()


def test_banned_picture_is_never_used_again(lib, monkeypatch):
    """Decision 203: a ban matches the picture's bytes, a resized copy and its address, and leaves the index search."""
    import hashlib
    import io
    from PIL import Image
    monkeypatch.setenv("GITHUB_RUN_ID", "888")
    bad, good = _jpeg(3), _jpeg(11)
    idx = json.loads((lib / "library.json").read_text())
    idx["assets"].append({"id": hashlib.sha1(bad).hexdigest()[:12], "kind": "photo", "text": "ADGM Square Al Maryah",
                          "path": "y", "img": "https://example.org/galleria.jpg"})
    (lib / "library.json").write_text(json.dumps(idx))
    assert SL.find("photo", "ADGM Square Al Maryah")
    SL.ban(bad, "ADGM", "shows a mall", "https://example.org/galleria.jpg")
    assert SL.find("photo", "ADGM Square Al Maryah") == []                     # out of the library search
    assert SL.is_banned(bad)                                                    # same bytes
    big = io.BytesIO()
    Image.open(io.BytesIO(bad)).resize((128, 96)).save(big, "JPEG", quality=80)
    assert SL.is_banned(big.getvalue())                                         # a resized copy from another site
    assert SL.is_banned(img="https://example.org/galleria.jpg")                 # its address
    assert not SL.is_banned(good)
    assert SL.merge() == 1
    assert json.loads((lib / "library.json").read_text())["banned"][0]["why"] == "shows a mall"


def test_generic_words_never_pull_another_place(tmp_path, monkeypatch):
    """20 Dec: Mumtaz City promos and a Sofia Sapphire price list matched 'Parliament House Islamabad building' and
    'Karachi new high-rise construction towers' on generic words and used up the photo checks."""
    import json
    from pipeline import shared_library as SL
    assets = [
        {"id": "mz", "kind": "photo", "text": "Mumtaz City road with buildings under construction | mumtaz city islamabad pakistan "
         "housing society real estate construction site tower crane high-rise building", "path": "x"},
        {"id": "pl", "kind": "photo", "text": "Sofia Sapphire Mumtaz City price list | price list real estate apartments islamabad", "path": "x"},
        {"id": "ph", "kind": "photo", "text": "Parliament House Islamabad", "path": "x"},
        {"id": "kc", "kind": "photo", "text": "Karachi Clifton high-rise buildings skyline", "path": "x"}]
    (tmp_path / "library.json").write_text(json.dumps({"assets": assets}))
    monkeypatch.setattr(SL, "INDEX", tmp_path / "library.json")
    monkeypatch.setattr(SL, "NEW", tmp_path / "new.json")
    ids = lambda q: [a["id"] for a in SL.find("photo", q)]
    assert ids("Parliament House Islamabad building") == ["ph"]
    assert ids("Karachi new high-rise construction towers") == ["kc"] or ids("Karachi new high-rise construction towers") == []
    assert "mz" not in ids("Karachi new high-rise construction towers") and "pl" not in ids("Islamabad apartments real estate")
    assert ids("Sofia Sapphire price list") == ["pl"]
