"""Channel default location tag (decision 293): Shortlist is always tagged in the UAE; other channels unchanged."""
from pipeline import location as LOC, profile


def test_shortlist_always_uae():
    p = profile.load("shortlist")
    s = LOC.fix({"title": "Corporate tax registration", "narration": "Register within three months."}, p)
    assert s["location"]["city"] == "Dubai" and s["location"]["country"] == "United Arab Emirates" and "lat" in s["location"]
    s = LOC.fix({"title": "ADGM foundations", "narration": "In Abu Dhabi, ADGM now lets a family foundation hold shares."}, p)
    assert s["location"]["city"] == "Abu Dhabi"
    s = LOC.fix({"title": "Karachi exporters", "narration": "x", "location": {"city": "Karachi", "country": "Pakistan", "why": "x"}}, p)
    assert s["location"]["country"] == "United Arab Emirates" and s["location"]["city"] == "Dubai"
    s = LOC.fix({"title": "t", "narration": "x", "location": {"city": "Sharjah", "country": "UAE", "why": "story"}}, p)
    assert s["location"]["city"] == "Sharjah" and s["location"]["country"] == "United Arab Emirates" and s["location"]["why"] == "story"


def test_other_channels_unchanged():
    for cid in ("ai", "brickandmortarglobal"):
        s = {"title": "t", "narration": "x"}
        assert "location" not in LOC.fix(dict(s), profile.load(cid))


def test_fixed_place_id_flows_to_publish(monkeypatch):
    import copy
    p = copy.deepcopy(profile.load("shortlist"))
    p["location_default"]["places"]["Dubai"]["fb_place_id"] = "123"
    s = LOC.fix({"title": "t", "narration": "Dubai rule"}, p)
    assert s["location"]["fb_place_id"] == "123"
    from pipeline import publish
    monkeypatch.setattr(publish, "_graph", lambda *a, **k: (_ for _ in ()).throw(AssertionError("no search")))
    assert publish.location_id(s["location"], "tok") == "123"
