"""Decision 236: real logos on AI pictures as an overlay card - never painted in, never a state or emirate emblem."""
import pytest

from pipeline import logo_overlay as L


@pytest.mark.parametrize("name", ["DIFC", "Abu Dhabi Global Market", "Federal Tax Authority", "Emirates", "Dubai Chamber of Commerce",
                                  "Government of Dubai", "Ministry of Finance (United Arab Emirates)", "UAE Government",
                                  "Dubai Land Department"])  # authority logos, falcon included (decision 304)
def test_organisations_are_allowed(name):
    assert L.allowed(name)


@pytest.mark.parametrize("name", ["UAE federal emblem", "Emblem of Dubai",
                                  "Abu Dhabi Crown Prince Court", "Ruler's Court", "Sheikh Mohammed", "Royal Diwan",
                                  "Coat of arms of Sharjah", "Flag of the UAE", ""])
def test_state_emirate_and_royal_marks_are_refused(name):
    assert not L.allowed(name)


def _edl():
    return {"shots": [{"type": "cover", "start": 0, "end": 2.6},
                      {"type": "image", "src": "gen/beat1.jpg", "start": 2.6, "end": 5.0},
                      {"type": "image", "src": "gen/beat1.jpg", "start": 5.0, "end": 8.0},  # twin cut
                      {"type": "photo", "src": "gen/beat2.jpg", "start": 8.0, "end": 11.0},  # became a real photo: no card
                      {"type": "image", "src": "gen/beat3.jpg", "start": 11.0, "end": 14.0}]}


def test_marked_ai_beats_get_the_real_logo_card_once_per_beat(tmp_path, monkeypatch):
    asked = []
    script = {"beats": [{}, {"shot": "image", "logo_overlay": "DIFC"}, {"shot": "photo", "logo_overlay": "ADGM"},
                        {"shot": "image", "logo_overlay": "Emblem of Dubai"}]}
    monkeypatch.setattr(L, "badge_for", lambda name, gen, domain="": (asked.append(name) or {"src": f"gen/logo_{L.slug(name)}.png", "name": name})
                        if L.allowed(name) else None)
    edl = _edl()
    notes = L.apply(edl, script, tmp_path)
    s = edl["shots"]
    assert asked == ["DIFC"]  # the emblem is refused before any search
    assert s[1]["badge"]["name"] == "DIFC" and s[2]["badge"].get("still") is True  # the twin cut keeps it, no new entrance
    assert "badge" not in s[3] and "badge" not in s[4] and "badge" not in s[0]
    assert notes == ["shot 1: real DIFC logo as an overlay"]


def test_at_most_three_logos_per_reel(tmp_path, monkeypatch):
    monkeypatch.setattr(L, "badge_for", lambda name, gen, domain="": {"src": f"gen/{name}.png", "name": name})
    edl = {"shots": [{"type": "image", "src": f"gen/beat{k}.jpg", "start": k, "end": k + 1} for k in range(5)]}
    script = {"beats": [{"shot": "image", "logo_overlay": f"Org{k}"} for k in range(5)]}
    L.apply(edl, script, tmp_path)
    assert sum(1 for x in edl["shots"] if x.get("badge")) == 3


def test_a_found_logo_is_kept_in_the_shared_library_and_reused(tmp_path, monkeypatch):
    from pipeline import shared_library as SL
    added = []
    monkeypatch.setattr(L, "_from_library", lambda name, gen: None)
    monkeypatch.setattr(L.R, "logo", lambda name, out, domain="": (out.with_suffix(".png").write_bytes(b"png" * 50), {"src": out.with_suffix(".png").name})[1])
    monkeypatch.setattr(SL, "add", lambda kind, f, text, **meta: added.append((kind, f.name, meta)))
    b = L.badge_for("Dubai Chamber of Commerce", tmp_path)
    assert b == {"src": "gen/logo_dubai-chamber-of-commerce.png", "name": "Dubai Chamber of Commerce", "symbol": False}
    assert added == [("logo", "logo_dubai-chamber-of-commerce.png", {"name": "dubai-chamber-of-commerce"})]
    assert L.badge_for("Emblem of Abu Dhabi", tmp_path) is None


def test_a_storyboard_change_drops_the_card_with_the_old_picture():
    from pipeline import reedit
    edl = {"shots": [{"type": "image", "src": "gen/beat1.jpg", "start": 0, "end": 3, "badge": {"src": "gen/logo_difc.png"}}]}
    reedit._set_picture(edl, 0, {"type": "photo", "src": "gen/new.jpg"})
    assert "badge" not in edl["shots"][0]
