"""Redo must change something (owner, 11 Dec: "redo brings the same back")."""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from pipeline import reedit  # noqa: E402


def test_redo_that_finds_nothing_asks_for_a_different_visual(monkeypatch):
    calls = []

    def fake(edl, script, spec, feedback):
        calls.append(spec)
        return {"_note": "no real photo fits"} if not spec.endswith(":comment") else {"3": "new visual"}
    monkeypatch.setattr(reedit, "_apply_shot", fake)
    assert reedit.apply_shot({}, {}, "shot:3:redo", "") == {"3": "new visual"}
    assert calls == ["shot:3:redo", "3:comment"]
    calls.clear()
    assert reedit.apply_shot({}, {}, "3:photo", "x") == {"_note": "no real photo fits"} and calls == ["3:photo"]  # only Redo falls back


def test_new_search_skips_the_shots_own_picture_and_the_cover(tmp_path, monkeypatch):
    from PIL import Image
    monkeypatch.setattr(reedit, "PUB", tmp_path)
    for name, colour in (("cover.png", "red"), ("a.png", "blue"), ("b.png", "green"), ("c.png", "white"), ("far.png", "black")):
        im = Image.new("RGB", (64, 64), colour)
        im.paste(Image.new("RGB", (32, 64), "grey"), (0, 0) if name != "a.png" else (32, 0))
        im.save(tmp_path / name)
    edl = {"shots": [{"type": "cover", "src": "cover.png"}, {"src": "far.png"}, {"src": "a.png"}, {"src": "b.png"}, {"src": "c.png"}]}
    used = reedit.used_photos(edl, but=3)
    want = {reedit.R.dhash((tmp_path / n).read_bytes()) for n in ("cover.png", "a.png", "b.png", "c.png")}
    assert want <= used
