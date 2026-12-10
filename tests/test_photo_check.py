"""Real photos are looked at by Claude before use: a wrong-place photo is skipped, a checker outage never blocks."""
from __future__ import annotations

import io
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
from pipeline import real_assets as R, shared_library as SL, vision  # noqa: E402
import pytest  # noqa: E402


@pytest.fixture(autouse=True)
def _empty_library(monkeypatch, tmp_path):
    monkeypatch.setattr(SL, "INDEX", tmp_path / "library.json")
    monkeypatch.setattr(SL, "NEW", tmp_path / "library_new.json")


def _jpg(color):
    from PIL import Image
    b = io.BytesIO()
    Image.new("RGB", (800, 600), color).save(b, "JPEG")
    return b.getvalue()


class _R:
    def __init__(self, data):
        self.status_code, self.content = 200, data


def _setup(monkeypatch, verdicts):
    imgs = {"https://a/1.jpg": _jpg((200, 0, 0)), "https://b/2.jpg": _jpg((0, 0, 200))}
    monkeypatch.setattr(R, "brave_images", lambda q, count=20: [])
    monkeypatch.setattr(R, "openverse_images", lambda q: [{"img": u, "credit": "Openverse"} for u in imgs])
    monkeypatch.setattr(R, "pexels_photos", lambda q: [])
    monkeypatch.setattr(R.requests, "get", lambda url, **k: _R(imgs[url]))
    monkeypatch.setattr(R, "dhash", lambda data: hash(data) & 0xFFFF_FFFF_FFFF_FFFF)
    seen = []

    def check(path, query, line=""):
        seen.append((Path(path).exists(), query, line))
        v = verdicts.pop(0)
        if isinstance(v, Exception):
            raise v
        return v, "something"
    monkeypatch.setattr(vision, "check_photo", check)
    return seen


def test_wrong_place_is_skipped(monkeypatch, tmp_path):
    seen = _setup(monkeypatch, [False, True])
    used = set()
    r = R.real_photo("Jafza", "", tmp_path / "beat1", cut=False, used=used, line="Jafza is a free zone")
    assert r and r["img"] == "https://b/2.jpg" and "https://a/1.jpg" in used
    assert seen[0] == (True, "Jafza", "Jafza is a free zone") and len(seen) == 2


def test_checker_outage_accepts(monkeypatch, tmp_path):
    _setup(monkeypatch, [RuntimeError("claude down")])
    assert R.real_photo("Jafza", "", tmp_path / "beat1", cut=False)["img"] == "https://a/1.jpg"


def test_all_rejected_gives_none(monkeypatch, tmp_path):
    _setup(monkeypatch, [False, False])
    assert R.real_photo("Jafza", "", tmp_path / "beat1", cut=False) is None


def test_wikimedia_thumbnail_becomes_full_size():
    t = "https://thumb.wikimedia.org/wikipedia/commons/thumb/e/eb/Almas_Tower.png/60px-Almas_Tower.png?utm_source=x"
    assert R.full_size(t) == "https://upload.wikimedia.org/wikipedia/commons/e/eb/Almas_Tower.png"
    assert R.full_size("https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/L.svg/120px-L.svg.png").endswith("/1280px-L.svg.png")
    assert R.full_size("https://example.com/a.jpg") == "https://example.com/a.jpg"


def test_page_redo_never_returns_the_same_page(monkeypatch):
    from pipeline import claude_cli, reedit
    monkeypatch.setattr(claude_cli, "run_agent", lambda *a, **k: {"ok": True, "url": "https://dmcc.ae/spv/?x=1#top",
                                                                    "highlight_text": "x", "photo_query": "Almas Tower"})
    out = reedit.other_page("line", "https://dmcc.ae/spv")
    assert out["ok"] is False and out["photo_query"] == "Almas Tower"


def test_hubspot_previews_become_full_size():
    u = "https://dmcc.ae/hs-fs/hubfs/Almas%20Tower.jpg?length=800&name=Almas%20Tower.jpg"
    assert R.full_size(u) == "https://dmcc.ae/hs-fs/hubfs/Almas%20Tower.jpg?name=Almas%20Tower.jpg"
    assert R.full_size("https://f.hubspotusercontent00.net/hub/1/hubfs/2009.jpg?width=547").endswith("2009.jpg")


def test_sticker_tries_free_search_before_paid_ai(monkeypatch, tmp_path):
    class EL:
        def image(self, prompt):
            raise AssertionError("paid generation used although a free cut-out was found")
    monkeypatch.setattr(R, "_get", lambda *a, **k: None)  # not in the library
    monkeypatch.setattr(R, "openverse_images", lambda q: [{"img": "https://a/1.png", "credit": "Openverse"}])
    monkeypatch.setattr(R, "brave_images", lambda q, count=20: [])
    monkeypatch.setattr(R.requests, "get", lambda url, **k: _R(_jpg((10, 200, 10))))
    def fake_cut(data, out):
        p = out.with_suffix(".png"); p.write_bytes(data); return p, True
    monkeypatch.setattr(R, "cutout", fake_cut)
    monkeypatch.setattr(R, "blank_box", lambda p: False)
    monkeypatch.setattr(R, "_verified", lambda p, q, strict: True)
    cached = []
    monkeypatch.setattr(R, "_cache_sticker", lambda p, slug: cached.append(slug))
    r = R.sticker("piggy bank", tmp_path / "s0", el=EL())
    assert r["credits"] == 0 and r["source"] == "Openverse" and cached == ["piggy_bank"]


def test_redo_changes_collages_graphics_and_ai_pictures(monkeypatch, tmp_path):
    """Owner, 11 Dec: "the redo never really does anything". Collages get new photos (people and logos stay), a drawn
    graphic becomes a real photo of the line, and an AI picture is asked for a different take."""
    from pipeline import assets as A, reedit
    monkeypatch.setattr(reedit, "PUB", tmp_path)
    monkeypatch.setattr(reedit, "GEN", tmp_path / "gen")
    asked = []
    monkeypatch.setattr(R, "real_photo", lambda q, d, out, **k: (asked.append(q), {"src": out.name + ".jpg", "cut": False, "source": "Commons"})[1])
    words = [{"text": "Headline", "start": 5.2, "end": 5.6}, {"text": "rates", "start": 5.6, "end": 6.0}]
    edl = {"words": words, "shots": [
        {"type": "collage", "start": 5.1, "end": 11.0, "elements": [{"src": "gen/beat3_0.png", "kind": "photo", "label": "DUBAI 9%"},
                                                                     {"src": "gen/beat3_1.png", "kind": "logo", "label": ""}]},
        {"type": "stat", "start": 11.0, "end": 16.0, "value": 9, "suffix": "%", "label": "UAE above 375,000 dirhams"}]}
    script = {"beats": [{}, {}, {}, {"elements": [{"kind": "photo", "query": "Dubai skyline dusk"}, {"kind": "logo", "name": "MoF"}]}]}
    out = reedit.apply_shot(edl, script, "shot:0:redo", "")
    assert "1 new photo" in out["0"] and edl["shots"][0]["elements"][0]["src"] == "gen/beat0_redo_0.jpg"
    assert edl["shots"][0]["elements"][1]["src"] == "gen/beat3_1.png" and asked == ["Dubai skyline dusk"]
    out = reedit.apply_shot(edl, script, "shot:1:redo", "")
    assert "real photo" in out["1"] and edl["shots"][1]["type"] == "photo" and "value" not in edl["shots"][1]
    prompts = []
    monkeypatch.setattr(A, "ai_image", lambda el, prompt, out, **k: (prompts.append(prompt), {"src": out.name + ".png"})[1])
    monkeypatch.setattr(reedit.mr, "ElevenLabs", lambda: None)
    edl["shots"].append({"type": "image", "start": 16.0, "end": 18.0, "src": "gen/beat2.png"})
    script["beats"][2] = {"visual_prompt": "Dubai skyline from Business Bay"}
    reedit.apply_shot(edl, script, "shot:2:redo", "")
    assert prompts[0].startswith("Dubai skyline from Business Bay. A clearly different take") 


def test_redo_on_a_flagged_shot_lets_claude_fix_the_checkers_issue(monkeypatch, tmp_path):
    """Owner, 11 Dec: Redo addresses exactly what the checker found, free to recreate or redesign the shot."""
    import json
    from pipeline import claude_cli, reedit
    monkeypatch.setattr(reedit, "PUB", tmp_path)
    monkeypatch.setattr(reedit, "GEN", tmp_path / "gen")
    monkeypatch.setattr(reedit, "WORK", tmp_path)
    (tmp_path / "board_prev.json").write_text(json.dumps({"notes": {"0": "Dubai photo covers the Hong Kong label"}}))
    tasks = []
    monkeypatch.setattr(claude_cli, "run_agent", lambda role, task, schema, **k: (tasks.append(task), {"action": "photo", "text": "Hong Kong Central skyline", "note": "one clean photo"})[1])
    monkeypatch.setattr(R, "real_photo", lambda q, d, out, **k: {"src": out.name + ".jpg", "cut": False, "source": "Commons", "q": q})
    edl = {"words": [], "shots": [{"type": "collage", "start": 5.1, "end": 11.0, "elements": [{"src": "gen/beat3_0.png", "kind": "photo"}]}]}
    out = reedit.apply_shot(edl, {"beats": []}, "shot:0:redo", "")
    assert "Dubai photo covers the Hong Kong label" in tasks[0] and "redesign" in tasks[0]
    assert out["0"].startswith("fixing the checker") and edl["shots"][0]["type"] == "photo"
    (tmp_path / "board_prev.json").write_text(json.dumps({"notes": {}}))  # no issue: the plain redo, no Claude call
    reedit.apply_shot(edl, {"beats": []}, "shot:0:redo", "")
    assert len(tasks) == 1
