"""Decision 242: map shots - camera framing, props from a beat's `map`, and the swap into the edit (no network)."""
from __future__ import annotations

from pathlib import Path

import pytest

from pipeline import mapshot as M

PLACES = {"Zero Point, Islamabad": (73.0654, 33.6943), "Islamabad International Airport": (72.834, 33.5565),
          "Mumtaz City, Islamabad": (72.8562, 33.5886)}
RING = [[72.82, 33.70], [73.37, 33.80], [73.30, 33.48], [72.95, 33.50], [72.82, 33.70]]


@pytest.fixture(autouse=True)
def offline(monkeypatch):
    monkeypatch.setattr(M, "geocode", lambda p, country="": PLACES.get(p))
    monkeypatch.setattr(M, "area", lambda n, country="": RING if n == "Islamabad Capital Territory" else None)
    monkeypatch.setattr(M, "route", lambda a, b: ([list(a), [72.95, 33.62], list(b)], 31.2, 25.7))


def test_fit_keeps_points_in_the_safe_band():
    cam = M.fit([(72.82, 33.48), (73.37, 33.80)])
    assert 9 < cam["zoom"] < 11
    assert cam["lat"] < 33.64  # centre moved down so the area sits between the title and the captions


def test_outline_with_pins_and_stat():
    props, notes = M.build({"kind": "outline", "area": "Islamabad Capital Territory", "stat": "906 km²", "title": "Greater Islamabad?",
                            "pins": [{"place": "Mumtaz City, Islamabad", "label": "Mumtaz City"}, {"place": "Nowhere", "label": "X"}]},
                           6.0, {"primary": "#E2552F", "bgBottom": "#141312"})
    assert props["outline"]["coords"] == RING and "title" not in props  # no title strip on maps (20 Dec)
    assert [p["label"] for p in props["pins"]] == ["MUMTAZ CITY"] and notes == ["place not found: 'Nowhere'"]
    assert props["badges"][0]["text"] == "906 km²" and props["seconds"] == 6.0
    assert props["from"]["zoom"] < props["to"]["zoom"] and props["brand"]["accent"] == "#E2552F"


def test_route_adds_distance_card():
    props, _ = M.build({"kind": "route", "from": "Zero Point, Islamabad", "to": "Islamabad International Airport"}, 2.0, {})
    assert len(props["path"]["coords"]) == 3 and props["badges"][0]["text"] == "31 km · ~26 min"
    assert props["seconds"] == M.MIN_SECONDS  # never shorter than a map can read


def test_nothing_found_raises():
    with pytest.raises(M.MapError):
        M.build({"kind": "outline", "area": "Atlantis", "pins": [{"place": "Nowhere", "label": "X"}]}, 5, {})


def edl3():
    return {"shots": [{"type": "hook", "start": 0, "end": 2.4, "src": "gen/beat0.jpg"},
                      {"type": "photo", "start": 2.4, "end": 7.0, "src": "gen/beat1.jpg", "beat": 1},
                      {"type": "photo", "start": 7.0, "end": 10.0, "src": "gen/beat2.jpg", "beat": 2}]}


def script3(spec):
    return {"beats": [{"text": "a", "shot": "hook"}, {"text": "b", "shot": "photo", "map": spec}, {"text": "c", "shot": "photo"}]}


def test_auto_maps_swaps_the_photo_for_the_clip(monkeypatch, tmp_path: Path):
    seen = []
    monkeypatch.setattr(M, "render", lambda jobs, timeout=1500: seen.extend(jobs) or {})
    edl = edl3()
    notes = M.auto_maps(edl, script3({"kind": "route", "from": "Zero Point, Islamabad", "to": "Islamabad International Airport"}),
                        tmp_path, {"primary": "#E2552F"})
    sh = edl["shots"][1]
    assert sh["type"] == "video" and sh["src"] == "gen/beat1_map.mp4" and sh["start"] == 2.4 and sh["end"] == 7.0
    assert "OpenStreetMap" in sh["source"] and edl["shots"][2]["src"] == "gen/beat2.jpg"
    assert seen[0][0]["seconds"] == 5.0 and any("map clip" in n for n in notes)


def test_auto_maps_keeps_the_photo_when_render_fails(monkeypatch, tmp_path: Path):
    monkeypatch.setattr(M, "render", lambda jobs, timeout=1500: {out: "boom" for _, out in jobs})
    edl = edl3()
    notes = M.auto_maps(edl, script3({"kind": "pins", "pins": [{"place": "Mumtaz City, Islamabad", "label": "MC"}]}),
                        tmp_path, {})
    assert edl["shots"][1]["src"] == "gen/beat1.jpg" and any("photo stays" in n for n in notes)


def test_satellite_look_flies_in_and_rings_the_place():
    """Decision 261: the Earth Studio look - from high up straight down, tilted landing, slow orbit, a ring round the one
    pinned place, half-resolution flat render (speed)."""
    first = next(iter(PLACES))
    props, _ = M.build({"kind": "pins", "pins": [{"place": first, "label": "X"}]}, 6, {"primary": "#E2552F"}, satellite=True)
    assert props["satellite"] and props["pixelRatio"] == 0.5 and props["orbit"] > 0
    assert props["from"]["zoom"] <= props["to"]["zoom"] - 7 and props["to"]["pitch"] == 55
    assert props["ring"]["lng"] == props["pins"][0]["lng"] and 0.4 <= props["ring"]["km"] <= 6
    plain, _ = M.build({"kind": "pins", "pins": [{"place": first, "label": "X"}]}, 6, {"primary": "#E2552F"})
    assert "satellite" not in plain and "ring" not in plain


def test_toy_look_for_close_shots_satellite_for_wide_ones(monkeypatch):
    """Decision 303: map_style "toy" - one place or a small area lands close in clay 3D with toy trees and the channel's
    colour; a wide area (no buildings at that zoom) and a route fly in by satellite instead."""
    first = next(iter(PLACES))
    props, _ = M.build({"kind": "pins", "pins": [{"place": first, "label": "X"}]}, 6, {"primary": "#C8001E"}, style="toy")
    assert props["toy"] and props["trees"] and not props.get("satellite") and props["to"]["zoom"] >= M.TOY_MIN_ZOOM
    assert props["brand"]["accent"] == "#C8001E" and props["brand"]["label"] == "#1c1c1c" and props["orbit"] > 0
    small = [[73.06, 33.69], [73.066, 33.69], [73.066, 33.695], [73.06, 33.695], [73.06, 33.69]]
    monkeypatch.setattr(M, "area", lambda n, country="": small)
    area, _ = M.build({"kind": "outline", "area": "Blue Area"}, 6, {"primary": "#C8001E"}, style="toy")
    assert area["toy"] and area["outline"]["wall"] > 0
    monkeypatch.setattr(M, "area", lambda n, country="": RING)
    wide, _ = M.build({"kind": "outline", "area": "Islamabad Capital Territory"}, 6, {"primary": "#E2552F"}, style="toy")
    assert wide.get("satellite") and not wide.get("toy")
    rt, _ = M.build({"kind": "route", "from": "Zero Point, Islamabad", "to": "Islamabad International Airport"}, 6,
                    {"primary": "#E2552F"}, style="toy")
    assert rt.get("satellite") and not rt.get("toy")


def test_toy_pin_gets_the_districts_own_boundary(monkeypatch):
    small = [[73.06, 33.69], [73.066, 33.69], [73.066, 33.695], [73.06, 33.695], [73.06, 33.69]]
    monkeypatch.setattr(M, "area", lambda n, country="": small if n == "Zero Point, Islamabad" else None)
    props, _ = M.build({"kind": "pins", "pins": [{"place": "Zero Point, Islamabad", "label": "X"}]}, 6, {"primary": "#C8001E"}, style="toy")
    assert props["toy"] and props["outline"]["coords"] == small and props["outline"]["wall"] > 0
    flat, _ = M.build({"kind": "pins", "pins": [{"place": "Zero Point, Islamabad", "label": "X"}]}, 6, {"primary": "#C8001E"})
    assert "outline" not in flat
