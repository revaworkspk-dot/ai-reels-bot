"""Decision 282: the founder's still photo + live voice bars in the reel's corner, opt-in per channel (look.json)."""
import json
from pathlib import Path

from pipeline.make_reel import apply_speaker

ROOT = Path(__file__).resolve().parents[1]


def test_speaker_block_reaches_the_edl():
    edl = {}
    apply_speaker(edl, {"speaker": {"photo": "brand/x/p.jpg", "name": "A B", "title": "Managing Partner", "notes": "x"}})
    assert edl["speaker"] == {"photo": "brand/x/p.jpg", "name": "A B", "title": "Managing Partner"}


def test_no_photo_or_disabled_means_no_badge():
    for look in ({}, {"speaker": {"name": "A"}}, {"speaker": {"photo": "p.jpg", "enabled": False}}):
        edl = {"speaker": {"photo": "old.jpg"}}
        apply_speaker(edl, look)
        assert "speaker" not in edl


def test_only_shortlist_has_it_and_its_photo_is_bundled():
    for d in sorted((ROOT / "channels").iterdir()):
        look = d / "look.json"
        if not look.exists():
            continue
        sp = json.loads(look.read_text()).get("speaker") or {}
        if d.name == "shortlist":
            assert sp.get("enabled") and (ROOT / "render/public" / sp["photo"]).exists()
        else:
            assert not sp, f"{d.name} has a speaker badge - only on the owner's word"
