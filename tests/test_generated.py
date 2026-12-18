"""Decision 245: AI pictures go to the Desk Library as AI pictures (channels with a Desk only); the sync never treats
them as real photos."""
from __future__ import annotations

from pipeline import generated as G
from pipeline import library_sync as LS


def test_files_only_images_of_desk_channels(monkeypatch):
    sent = []
    monkeypatch.setattr(LS, "desk", lambda op, **b: sent.append((op, b)) or {"ok": True, "id": 7})
    G._DESK.clear()
    rec = {"kind": "image", "path": "library/shared/image/0123456789ab.jpg", "channel": "shortlist", "text": "p | for: l", "run": 9}
    assert G.file(rec) == "filed as 7"
    assert sent == [("generated", {"channel": "shortlist", "media_url": "https://media.reva-works.com/library/shared/image/0123456789ab.jpg",
                                   "text": "p | for: l", "run": "9"})]
    assert G.file({**rec, "channel": "ai"}) == "skipped"  # the AI channel has no Desk entity
    assert G.file({**rec, "kind": "photo"}) == "skipped"
    assert len(sent) == 1


def test_desk_failure_never_raises(monkeypatch):
    def boom(op, **b):
        raise RuntimeError("the Desk answered 500 to generated")
    monkeypatch.setattr(LS, "desk", boom)
    rec = {"kind": "image", "path": "library/shared/image/0123456789ab.jpg", "channel": "shortlist"}
    assert G.file(rec).startswith("not filed")


def test_sync_keeps_generated_out_of_the_library():
    changes = {"put": [], "drop": []}
    rep = LS.handle({"id": 5, "rev": 1, "kind": "photo", "generated": True, "usable": True, "media_url": "u"}, changes)
    assert rep["in_library"] is False and changes == {"put": [], "drop": []}
