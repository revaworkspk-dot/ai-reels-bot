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


def test_logo_sources_in_order(monkeypatch, tmp_path):
    from pipeline import real_assets as R
    calls = []
    monkeypatch.setattr(R, "logo_exact", lambda n, out: calls.append(("exact", n)))
    monkeypatch.setattr(R, "wikidata_logo", lambda n, out: (calls.append(("wikidata", n)), (None, "gcaa.gov.ae"))[1])
    monkeypatch.setattr(R, "site_logo", lambda n, d, out: calls.append(("site", d)))
    monkeypatch.setattr(R, "search_logo", lambda n, out, d="": (calls.append(("search", d)), {"src": "x.png"})[1])
    monkeypatch.setattr(R, "expand_aliases", lambda t: t)
    assert R.logo("General Civil Aviation Authority", tmp_path / "l") == {"src": "x.png"}
    assert [c[0] for c in calls] == ["exact", "wikidata", "site", "search"] and calls[2][1] == "gcaa.gov.ae"


def test_logo_check_is_not_the_sticker_check(monkeypatch, tmp_path):
    """The sticker check rejects logos by design - logo candidates must go through vision.check_logo."""
    from pipeline import real_assets as R, vision
    monkeypatch.setattr(vision, "check_logo", lambda p, b: (True, "the logo"))
    monkeypatch.setattr(vision, "check_sticker", lambda p, q: (False, "a logo"))
    assert R._logo_ok(tmp_path / "x.png", "RTA") is True


def test_commons_logo_must_name_every_word():
    from pipeline import real_assets as R
    assert not R._names_all("File:Civil Aviation Authority logo.svg", "General Civil Aviation Authority")
    assert R._names_all("File:Emirates NBD Logo.jpg", "Emirates NBD")
    assert R._names_all("File:Ministry of Finance UAE logo.png", "Ministry of Finance UAE")
