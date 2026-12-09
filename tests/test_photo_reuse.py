"""Owner, 9 Dec 2026: suitable photos can and should be used as often as needed.
Across reels the library prefers proven (most-used) photos; inside a reel a photo may come back, not on consecutive shots."""
from __future__ import annotations

import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
from pipeline import real_assets as R  # noqa: E402
from pipeline import shared_library as SL  # noqa: E402


def test_library_prefers_the_most_used_match(monkeypatch, tmp_path):
    monkeypatch.setattr(SL, "INDEX", tmp_path / "library.json")
    monkeypatch.setattr(SL, "NEW", tmp_path / "new.json")
    monkeypatch.setattr(SL, "channel_look", lambda: ("shortlist", "light"))
    assets = [{"id": "new", "kind": "photo", "text": "DIFC Gate building", "used_in": ["1"], "path": "x"},
              {"id": "proven", "kind": "photo", "text": "DIFC Gate building", "used_in": ["1", "2", "3", "4"], "path": "x"}]
    (tmp_path / "library.json").write_text(json.dumps({"assets": assets}))
    assert [a["id"] for a in SL.find("photo", "DIFC Gate building")] == ["proven", "new"]


def test_a_photo_returns_later_in_a_reel_but_never_on_the_next_shot():
    used = R.ReelPhotos()
    used.start_shot(0)
    used.update({"https://x/gate.jpg", 12345})  # placed on shot 0
    used.add("https://x/wrong-place.jpg")       # rejected by the photo check
    used.start_shot(1)
    assert "https://x/gate.jpg" in used and R.same_photo(12345, {u for u in used if isinstance(u, int)})
    used.start_shot(2)
    assert "https://x/gate.jpg" not in used and 12345 not in used  # free again two shots later
    assert "https://x/wrong-place.jpg" in used                      # a rejected photo stays out of the whole reel
