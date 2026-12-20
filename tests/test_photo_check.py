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


def test_redo_on_any_kind_of_shot_asks_claude_for_a_new_visual(monkeypatch, tmp_path):
    """Decision 176 (owner, 11 Dec: "redo needs to re-engage AI, evaluate the scene and rewrite the prompt each time"):
    a collage, a drawn graphic and an AI picture each go through Claude - no fixed shortcut, no resent prompt."""
    from pipeline import assets as A, claude_cli, reedit
    monkeypatch.setattr(reedit, "PUB", tmp_path)
    monkeypatch.setattr(reedit, "GEN", tmp_path / "gen")
    monkeypatch.setattr(reedit, "WORK", tmp_path)
    monkeypatch.setattr(reedit.mr, "ElevenLabs", lambda: None)
    tasks, asked, prompts = [], [], []
    answers = [{"action": "photo", "text": "Dubai Financial Market trading floor", "note": "a real place"},
               {"action": "photo", "text": "UAE dirham coins on a scale", "note": "a real object"},
               {"action": "image", "text": "Night view of an empty tax office queue, numbered ticket machine glowing", "note": "new"}]
    monkeypatch.setattr(claude_cli, "run_agent", lambda role, task, schema, **k: (tasks.append(task), answers.pop(0))[1])
    monkeypatch.setattr(R, "real_photo", lambda q, d, out, **k: (asked.append(q), {"src": out.name + ".jpg", "cut": False, "source": "Commons"})[1])
    monkeypatch.setattr(A, "ai_image", lambda el, prompt, out, **k: (prompts.append(prompt), {"src": out.name + ".png"})[1])
    words = [{"text": "Headline", "start": 5.2, "end": 5.6}, {"text": "rates", "start": 5.6, "end": 6.0}]
    edl = {"words": words, "shots": [
        {"type": "collage", "start": 5.1, "end": 11.0, "elements": [{"src": "gen/beat3_0.png", "kind": "photo", "label": "DUBAI 9%"}]},
        {"type": "stat", "start": 11.0, "end": 16.0, "value": 9, "suffix": "%", "label": "UAE above 375,000 dirhams"},
        {"type": "image", "start": 16.0, "end": 18.0, "src": "gen/beat2.png"}]}
    script = {"beats": [{}, {}, {"visual_prompt": "Dubai skyline from Business Bay"}]}
    for k in range(3):
        assert str(k) in reedit.apply_shot(edl, script, f"shot:{k}:redo", "")
    assert len(tasks) == 3 and asked == ["Dubai Financial Market trading floor", "UAE dirham coins on a scale"]
    assert edl["shots"][1]["type"] == "photo" and "value" not in edl["shots"][1]
    assert prompts == ["Night view of an empty tax office queue, numbered ticket machine glowing"]
    assert "Dubai skyline from Business Bay" in tasks[2]  # Claude saw the prompt it had to replace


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
    assert out["0"].startswith("Redo (fixing the checker)") and edl["shots"][0]["type"] == "photo"
    (tmp_path / "board_prev.json").write_text(json.dumps({"notes": {}}))  # no issue: Claude still decides (decision 176)
    reedit.apply_shot(edl, {"beats": []}, "shot:0:redo", "")
    assert len(tasks) == 2 and "checker saw no fault" in tasks[-1]


def test_reels_never_search_stock_sites():
    """Decision 178: no Pexels / Pixabay / Unsplash in the reel pipeline, even if a key is set later."""
    from pathlib import Path
    root = Path(__file__).resolve().parent.parent
    for f in ("pipeline/real_assets.py", "pipeline/make_reel.py", "pipeline/reedit.py", "pipeline/assets.py"):
        text = (root / f).read_text().lower()
        for word in ("api.pexels.com", "pixabay.com", "pexels_api_key", "pixabay_api_key", "unsplash.com"):
            assert word not in text, f"{f}: {word}"
    reel = (root / ".github/workflows/make-reel.yml").read_text()
    assert "PEXELS_API_KEY" not in reel  # Pixabay's key is passed only for decision 255 (pipeline/stock_place.py)


def test_pixabay_place_footage_only_on_opted_in_channels(monkeypatch, tmp_path):
    """Decision 247: Pixabay real-place footage only where the profile says "stock_video": "pixabay" (Brick & Mortar);
    every other channel keeps decision 178 even with the key set."""
    from pipeline import profile, stock_place
    monkeypatch.setenv("PIXABAY_API_KEY", "x")
    calls = []
    monkeypatch.setattr(stock_place.requests, "get", lambda *a, **k: calls.append(a) or (_ for _ in ()).throw(RuntimeError()))
    monkeypatch.setattr(profile, "load", lambda *a, **k: {"id": "ai"})
    assert stock_place.place_video("Karachi skyline night", tmp_path / "x") is None and not calls
    import json
    from pathlib import Path
    root = Path(__file__).resolve().parent.parent
    on = [c.name for c in (root / "channels").iterdir() if (c / "profile.json").exists()
          and json.loads((c / "profile.json").read_text()).get("stock_video")]
    assert on == ["brickandmortarglobal"]
    assert not hasattr(R, "pexels_photos")


def test_website_capture_never_slices_a_line_at_the_top():
    from pipeline import real_assets as R
    box = {"y": 700, "height": 40}
    assert R.clean_top(300, None, 900, box, 1500, 60) == 300          # no text on the edge: unchanged
    assert R.clean_top(300, [280, 330], 900, box, 1500, 60) == 266    # a heading on the edge: start just above it
    assert R.clean_top(5, [-20, 30], 900, box, 1500, 60) == 38        # cannot go above the page: start just below it
    low = {"y": 1150, "height": 40}
    assert R.clean_top(300, [280, 330], 900, low, 1500, 60) == 338    # going up would push the phrase out: go below


def test_wide_photos_wait_for_an_upright_one_and_ai_pictures_are_never_landscape(tmp_path):
    from PIL import Image
    from pipeline import assets
    assert R.too_wide(3000, 2000) and R.too_wide(5198, 2803)        # 3:2 and a panorama: kept aside
    assert not R.too_wide(720, 960) and not R.too_wide(1200, 1000)  # upright and near-square: taken first
    p = tmp_path / "wide.png"
    Image.new("RGB", (1376, 768), "white").save(p)
    assert assets.upright(p) and Image.open(p).size == (432, 768)   # a landscape AI picture is cut to 9:16
    q = tmp_path / "tall.png"
    Image.new("RGB", (768, 1376), "white").save(q)
    assert not assets.upright(q) and Image.open(q).size == (768, 1376)
