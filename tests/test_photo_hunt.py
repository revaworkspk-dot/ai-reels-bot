"""Aggressive real-picture hunt (decision 272): wider photo search, real-page screenshots, contact sheet + pick."""
import json
import os
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from pipeline import photo_hunt as PH  # noqa: E402
from pipeline import profile  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent


def test_only_opted_in_channels_hunt():
    assert PH.cfg(profile.load("ai")) == {}  # the AI channel (golden) is unchanged
    c = PH.cfg(profile.load("shortlist"))
    assert c["enabled"] and c["checks"] > 6 and c["alternatives"] >= 4
    assert c["news_domains"] and c["press_domains"]
    assert not any(s in d for d in c["news_domains"] + c["press_domains"]
                   for s in ("pixabay", "pexels", "shutterstock", "gettyimages", "linkedin"))  # no stock, no logins


def test_short_query():
    assert PH.short_query("DIFC Gate building Dubai at night") == "DIFC Gate building"
    assert PH.short_query("DIFC Gate") == ""
    assert PH.short_query("State Bank of Pakistan building Karachi") == "State Bank of Pakistan building"
    assert PH.short_query("Bank of the West branch Dubai Marina") == "Bank of the West"
    assert not PH.short_query("State Bank of Pakistan building Karachi").endswith(" of")


def test_photo_candidates_keep_only_press_hosts_and_retry_short(monkeypatch):
    from pipeline import real_assets as R
    monkeypatch.setattr(PH, "cfg", lambda p=None: {"enabled": True, "press_domains": ["mediaoffice.ae"], "commons": 2, "openverse": 1})
    calls = []

    def brave(q, count=20):
        calls.append(q)
        if "mediaoffice.ae" in q:
            return [{"img": "https://mediaoffice.ae/a.jpg", "page": "https://www.mediaoffice.ae/en/news/1"},
                    {"img": "https://blog.example.com/b.jpg", "page": "https://blog.example.com/x"}]
        if "commons" in q:
            return [{"img": "https://upload.wikimedia.org/c1.jpg", "page": ""}, {"img": "https://upload.wikimedia.org/c2.jpg", "page": ""},
                    {"img": "https://upload.wikimedia.org/c3.jpg", "page": ""}]
        return []
    monkeypatch.setattr(R, "brave_images", brave)
    monkeypatch.setattr(R, "openverse_images", lambda q: [{"img": "https://ov/1.jpg", "credit": "A · CC BY"}, {"img": "https://ov/2.jpg", "credit": "B"}])
    out = PH.photo_candidates("Dubai Economy and Tourism headquarters building", "")
    imgs = [i for i, _ in out]
    assert "https://mediaoffice.ae/a.jpg" in imgs and "https://blog.example.com/b.jpg" not in imgs
    assert dict(out)["https://mediaoffice.ae/a.jpg"] == "mediaoffice.ae"
    assert imgs.count("https://upload.wikimedia.org/c1.jpg") == 1  # deduped across the short-query retry
    assert "https://upload.wikimedia.org/c3.jpg" not in imgs  # commons capped at 2
    assert any(q.startswith("Dubai Economy and Tourism headquarters site:") for q in calls)  # thin -> the shorter query (never ends on "and")


def test_clip_box_headline_with_photo_else_centred_on_photo():
    lead = {"h1": {"x": 0, "y": 300, "w": 900, "h": 80}, "img": {"x": 0, "y": 420, "w": 1100, "h": 600}}
    box = PH.clip_box(lead, 1200, 5000)
    assert box == {"x": 0, "y": 270, "width": 1130, "height": 848}  # the article column, not the sidebar
    tall = {"h1": {"x": 0, "y": 100, "w": 900, "h": 80}, "img": {"x": 0, "y": 900, "w": 1100, "h": 700}}
    b2 = PH.clip_box(tall, 1200, 5000)
    assert b2["y"] == round(900 + 350 - 848 / 2)  # headline too far above: centred on the photo
    side = {"h1": {"x": 60, "y": 700, "w": 750, "h": 90}, "img": {"x": 60, "y": 840, "w": 750, "h": 500}}
    b3 = PH.clip_box(side, 1200, 5000)
    assert b3["x"] == 30 and b3["x"] + b3["width"] <= 840  # sidebar (ads) to the right is left out
    assert b3["y"] == 670  # headline kept: most of the photo still shows under it
    assert PH.clip_box({"img": None}, 1200, 5000) is None


def _alts(tmp_path, monkeypatch, n=3):
    from PIL import Image
    gen = tmp_path / "gen"
    (gen / "alts").mkdir(parents=True)
    rows = []
    for k in range(n):
        Image.new("RGB", (800, 600), ("red", "green", "blue", "white")[k % 4]).save(gen / "alts" / f"b2_{k + 1}.jpg")
        rows.append({"type": "website" if k == n - 1 else "photo", "src": f"gen/alts/b2_{k + 1}.jpg", "source": f"src{k + 1}",
                     **({"url": "https://gulfnews.com/a", "captured": "Dec 22, 2026"} if k == n - 1 else {})})
    (gen / "alts.json").write_text(json.dumps({"2": rows}))
    monkeypatch.setattr(PH, "GEN", gen)
    return gen


def test_pick_and_sheet(tmp_path, monkeypatch):
    _alts(tmp_path, monkeypatch)
    shot = {"type": "image", "src": "gen/beat2.jpg"}
    assert len(PH.for_shot(shot)) == 3 and PH.for_shot({"src": "gen/beat5.jpg"}) == []
    assert PH.pick(shot, "1") == {"type": "photo", "src": "gen/alts/b2_1.jpg", "cut": False, "source": "src1"}
    page = PH.pick(shot, 3)
    assert page["type"] == "website" and page["url"] == "https://gulfnews.com/a" and page["captured"]
    assert PH.pick(shot, 4) is None and PH.pick(shot, "x") is None
    out = PH.sheet(shot, tmp_path / "sheet.png")
    from PIL import Image
    assert out and Image.open(out).size[0] > 1000
    assert "tap a number" in PH.describe(shot) and "page src3" in PH.describe(shot)


def test_storyboard_card_has_use_buttons_and_sheet(tmp_path, monkeypatch):
    from pipeline import storyboard as SB
    _alts(tmp_path, monkeypatch)
    monkeypatch.setattr(SB, "STILLS", tmp_path / "board")
    edl = {"shots": [{"type": "image", "src": "gen/beat2.jpg", "start": 0, "end": 3}], "words": []}
    script = {"beats": [{}, {}, {"text": "x", "visual_prompt": "p"}]}
    text, btns = SB.card("123", 0, 1, edl, script)
    ids = [b["custom_id"] for b in btns]
    assert ids[-3:] == ["sbq|123|0|1", "sbq|123|0|2", "sbq|123|0|3"] and "Other real pictures" in text
    files = SB.attach(0, {}, edl)
    assert files and files[0].name == "alts_shot00.png"
    assert SB.alt_fields(0, edl["shots"][0])["alts"][2] == {"k": 3, "type": "website", "source": "src3"}
    cover = {"type": "cover", "src": "gen/beat2.jpg"}
    assert SB.attach(0, {}, {"shots": [cover]}) == [] and SB.alt_fields(0, cover) == {}


def test_reedit_pick_puts_the_choice_on_the_shot(tmp_path, monkeypatch):
    from pipeline import reedit
    _alts(tmp_path, monkeypatch)
    monkeypatch.setattr(reedit, "WORK", tmp_path)
    monkeypatch.setattr(reedit, "twin_cuts", lambda *a, **k: None)
    edl = {"shots": [{"type": "image", "src": "gen/beat2.jpg", "start": 0, "end": 3}]}
    out = reedit.pick_shot(edl, 0, "3")
    assert edl["shots"][0]["type"] == "website" and edl["shots"][0]["src"] == "gen/alts/b2_3.jpg" and "gulfnews" in edl["shots"][0]["url"]
    assert edl["shots"][0].get("beat") == 2 and "0" in out  # still tied to its beat: the sheet stays on the card
    assert "no longer there" in reedit.pick_shot(edl, 0, "9")["_note"]
    reedit.pick_shot(edl, 0, "1")
    assert edl["shots"][0]["type"] == "photo" and edl["shots"][0]["src"] == "gen/alts/b2_1.jpg"


def test_capture_real_page_in_browser(tmp_path, monkeypatch):
    """The bot's own browser opens a page and screenshots headline + lead photo (no network: a local page)."""
    pytest.importorskip("playwright")
    from PIL import Image
    from playwright.sync_api import sync_playwright
    from pipeline import real_assets as R
    Image.new("RGB", (1000, 560), (30, 120, 200)).save(tmp_path / "lead.png")
    html = tmp_path / "a.html"
    html.write_text("<html><body style='margin:0;font-family:sans-serif'><header style='height:120px'>Gulf Daily</header>"
                    "<article><h1 style='font-size:44px'>New DIFC rules for founders</h1>"
                    "<img src='lead.png' width='1000' height='560'><p>" + "Body text. " * 200 + "</p></article></body></html>")
    monkeypatch.setattr(R, "_blocked", lambda page: False)
    monkeypatch.setattr(R, "host", lambda u: "gulfnews.com")
    try:
        with sync_playwright() as pw:
            browser = pw.chromium.launch(executable_path=os.environ.get("PW_CHROMIUM") or None)  # a local run can point at its browser
            shot = PH.capture(html.as_uri(), tmp_path / "cap", browser)
            browser.close()
    except Exception as e:  # noqa: BLE001 - no browser in this environment
        pytest.skip(f"no browser: {e}")
    assert shot and shot["source"] == "gulfnews.com" and shot["title"].startswith("New DIFC rules")
    im = Image.open(tmp_path / shot["src"]).convert("RGB")
    assert abs(im.size[0] / im.size[1] - 4 / 3) < 0.02
    blue = sum(1 for p in im.resize((40, 30)).getdata() if p[2] > 150 and p[0] < 80)
    assert blue > 300  # the lead photo fills most of the capture


def test_worker_and_workflow_know_pick():
    assert 'case "sbq"' in (ROOT / "worker/src/index.js").read_text()
    assert "undo|pick>" in (ROOT / ".github/workflows/make-reel.yml").read_text()
    assert 'pick: "pick"' in (ROOT / "erp/src/modules/marketing-studio.js").read_text()


def test_sheet_is_only_as_wide_as_its_pictures(tmp_path, monkeypatch):
    from PIL import Image
    gen = tmp_path / "gen"
    (gen / "alts").mkdir(parents=True)
    Image.new("RGB", (800, 600), "red").save(gen / "alts" / "a.jpg")
    monkeypatch.setattr(PH, "GEN", gen)
    monkeypatch.setattr(PH, "for_shot", lambda s: [{"type": "photo", "src": "gen/missing.jpg"}, {"type": "photo", "src": "gen/alts/a.jpg"}])
    out = PH.sheet({}, tmp_path / "s.png")
    assert Image.open(out).size == (360 + 16, 270 + 16)  # one picture, one column, no blank slots
