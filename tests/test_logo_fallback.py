"""No logo and no photo of an organisation: light channels show the spoken line as a statement card, not the bare
name on empty paper (owner, 15 Dec: GCAA slide in the air-taxi storyboard)."""
from pathlib import Path

from pipeline import make_reel as M


def test_light_channel_gets_statement_card(monkeypatch):
    tried = []
    monkeypatch.setattr(M.R, "real_photo", lambda q, *a, **k: tried.append(q))
    monkeypatch.setattr(M, "LIGHT", True)
    b = {"shot": "logo", "brand": "General Civil Aviation Authority",
         "text": "[serious] Passenger flights start only after final approvals from the General Civil Aviation Authority."}
    res = M.logo_fallback(b, 6, Path("/tmp/x"))
    assert tried == ["General Civil Aviation Authority", "General Civil Aviation Authority headquarters building"]
    assert b["shot"] == "website" and res == {"statement": "Passenger flights start only after final approvals from the General Civil Aviation Authority."}


def test_dark_channel_keeps_name_headline(monkeypatch):
    monkeypatch.setattr(M.R, "real_photo", lambda *a, **k: None)
    monkeypatch.setattr(M, "LIGHT", False)
    b = {"shot": "logo", "brand": "Acme", "text": "Acme did a thing."}
    assert M.logo_fallback(b, 3, Path("/tmp/x")) is None and b["shot"] == "hook" and b["headline"] == "ACME"
