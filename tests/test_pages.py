"""Web-page shots are looked at before use; unfit -> another page -> graphic. AI pictures get one checked retry."""
from __future__ import annotations

import io
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
from pipeline import assets as A, pages, shared_library as SL, vision  # noqa: E402


def _png(path: Path):
    from PIL import Image
    Image.new("RGB", (400, 300), (240, 240, 240)).save(path, "PNG")


@pytest.fixture(autouse=True)
def _env(monkeypatch, tmp_path):
    monkeypatch.setenv("PAGE_CHECK", "1")
    monkeypatch.setenv("IMAGE_CHECK", "1")
    monkeypatch.setattr(SL, "INDEX", tmp_path / "library.json")
    monkeypatch.setattr(SL, "NEW", tmp_path / "library_new.json")


def _site(monkeypatch, tmp_path):
    def website(url, hl, out, browser):
        p = out.with_suffix(".png")
        _png(p)
        return {"src": p.name, "url": url, "highlight": {"x": 10, "y": 40, "w": 60, "h": 6}}
    monkeypatch.setattr(pages.R, "website", website)


def test_unfit_page_swapped_for_another_official_page(monkeypatch, tmp_path):
    _site(monkeypatch, tmp_path)
    seen = []
    def check(path, line, hl="", has=False):
        seen.append((Path(path).exists(), hl, has))
        return (len(seen) > 1), "ad covers the text"
    monkeypatch.setattr(vision, "check_page", check)
    monkeypatch.setattr(pages, "other_page", lambda line, url: {"ok": True, "url": "https://mof.gov.ae/b", "highlight_text": "over 130 treaties", "photo_query": "x"})
    shot, info = pages.best_page("https://mof.gov.ae/a", "old words", tmp_path / "beat3", None, line="The UAE has over 130 treaties.")
    assert shot["url"] == "https://mof.gov.ae/b" and shot["highlight_text"] == "over 130 treaties"
    assert seen == [(True, "old words", True), (True, "over 130 treaties", True)] and info["tried"][-1].endswith("/b")


def test_no_fit_page_gives_none_and_photo_hint(monkeypatch, tmp_path):
    _site(monkeypatch, tmp_path)
    monkeypatch.setattr(vision, "check_page", lambda *a, **k: (False, "tiny text"))
    monkeypatch.setattr(pages, "other_page", lambda line, url: {"ok": False, "url": "", "highlight_text": "", "photo_query": "Ministry of Finance Abu Dhabi"})
    shot, info = pages.best_page("https://x/a", "h", tmp_path / "beat3", None, line="A line.")
    assert shot is None and info["photo_query"] == "Ministry of Finance Abu Dhabi"


def test_checker_outage_keeps_the_page(monkeypatch, tmp_path):
    _site(monkeypatch, tmp_path)
    def boom(*a, **k):
        raise RuntimeError("claude down")
    monkeypatch.setattr(vision, "check_page", boom)
    shot, _ = pages.best_page("https://x/a", "h", tmp_path / "beat3", None, line="A line.")
    assert shot and shot["url"] == "https://x/a"


class _EL:
    def __init__(self):
        self.calls = 0

    def image(self, prompt):
        self.calls += 1
        b = io.BytesIO()
        from PIL import Image
        Image.new("RGB", (90, 160), (self.calls * 40, 0, 0)).save(b, "PNG")
        return b.getvalue(), "image/png"


def test_faulty_ai_picture_gets_exactly_one_retry(monkeypatch, tmp_path):
    el = _EL()
    monkeypatch.setattr(vision, "check_ai_image", lambda *a, **k: (False, "garbled sign"))
    r = A.ai_image(el, "a lab", tmp_path / "beat1", line="An AI lied.")
    assert el.calls == 2 and r["credits"] == 2 * A.IMAGE_CREDITS


def test_good_ai_picture_is_not_retried(monkeypatch, tmp_path):
    el = _EL()
    monkeypatch.setattr(vision, "check_ai_image", lambda *a, **k: (True, "a lab"))
    r = A.ai_image(el, "a lab", tmp_path / "beat1", line="An AI lied.")
    assert el.calls == 1 and r["credits"] == A.IMAGE_CREDITS
