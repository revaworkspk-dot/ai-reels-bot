"""Record a website (decision 232): the link check, the human-like scroll plan, the browser bar and the shot change."""
import json

import pytest

from pipeline import reedit, webrec as W
from tests.test_redo import _board


def test_only_public_web_addresses_are_recorded():
    assert W.safe_url("www.difc.ae/business") == "https://www.difc.ae/business"
    assert W.safe_url(" https://shortlist.ae ") == "https://shortlist.ae"
    for bad in ("", "not a link", "http://localhost:8080/", "http://127.0.0.1/admin", "http://10.0.0.5/", "http://192.168.1.1",
                "ftp://difc.ae/x", "file:///etc/passwd", "http://printer.local/", "https://difc .ae"):
        with pytest.raises(ValueError):
            W.safe_url(bad)
    assert W.host_of("https://www.difc.ae/x?y=1") == "difc.ae"


def test_focus_words_split_into_at_most_three_phrases():
    assert W.focus_list("Innovation Licence") == ["Innovation Licence"]
    assert W.focus_list(" fees, visas ;\nbank account, extra ") == ["fees", "visas", "bank account"]
    assert W.focus_list("") == []


def test_the_flick_eases_in_and_out_without_jumps():
    assert W.ease(0) == 0 and W.ease(1) == 1 and abs(W.ease(0.3) - 0.3) < 1e-9
    xs = [W.ease(k / 100) for k in range(101)]
    assert all(b >= a for a, b in zip(xs, xs[1:]))
    steps = [b - a for a, b in zip(xs, xs[1:])]
    assert max(steps) < 0.025  # no single frame jumps (peak speed is twice the average)
    assert steps[0] < steps[30] and steps[-1] < steps[30]  # slow start, fast middle, soft stop


def _check(segs, seconds, max_scroll):
    assert segs[0][0] == 0 and abs(segs[-1][1] - seconds) < 1e-9
    for a, b in zip(segs, segs[1:]):
        assert abs(a[1] - b[0]) < 1e-9 and abs(a[3] - b[2]) < 1e-6  # continuous in time and place
    ys = [W.position(segs, k / 30) for k in range(int(seconds * 30) + 1)]
    assert all(0 <= y <= max_scroll + 1e-6 for y in ys)
    return ys


def test_the_plan_pauses_on_headings_and_fills_the_shot_exactly():
    stops = [{"y": y, "focus": False} for y in (900, 1700, 2600, 3400, 5200, 7000)]
    segs = W.plan(8.0, 6000, stops, seed="x")
    ys = _check(segs, 8.0, 6000)
    holds = [s for s in segs if s[2] == s[3]]
    assert len(holds) >= 3  # a look at the top + pauses on headings
    assert ys[0] == 0 and segs[0][1] > 0.5  # starts on the top of the page and reads it first
    assert max(abs(b - a) for a, b in zip(ys, ys[1:])) < 160  # no teleporting between frames (css px at 30 fps)


def test_the_plan_ends_on_the_focus_words_even_far_down():
    stops = [{"y": y, "focus": False} for y in (900, 1700, 2600)] + [{"y": 5400, "focus": True}]
    segs = W.plan(5.0, 8000, stops, seed="y")
    _check(segs, 5.0, 8000)
    target = 5400 - W.VIEW_H * 0.26
    assert segs[-1][2] == segs[-1][3] == pytest.approx(target)  # holds on the focus line to the end
    assert segs[-1][1] - segs[-1][0] > 0.5


def test_a_page_that_fits_is_held_and_a_page_without_headings_glides():
    assert W.plan(4, 10, []) == [(0.0, 4.0, 0.0, 0.0)]
    segs = W.plan(6, 3000, [])
    ys = _check(segs, 6, 3000)
    assert ys[-1] > 200 and any(s[2] == s[3] and s[0] > 0 for s in segs)  # moves down, with one reading pause


def test_the_same_link_always_gets_the_same_scroll():
    stops = [{"y": y, "focus": False} for y in (900, 1700, 2600)]
    assert W.plan(7, 4000, stops, seed="a") == W.plan(7, 4000, stops, seed="a")


def test_the_browser_bar_shows_only_the_site_name(tmp_path):
    from PIL import Image
    p = W.bar_png("difc.ae", tmp_path / "bar.png", light=True)
    im = Image.open(p)
    assert im.size == (W.OUT_W, W.BAR_H)
    assert W.VIEW_H == 639  # 1080x1920 clip = 150 px bar + 390 css px wide page at 3x


def test_record_puts_the_recording_on_the_shot_and_undo_brings_the_picture_back(tmp_path, monkeypatch):
    edl = _board(tmp_path, monkeypatch)
    asked, filed = [], []

    def fake_record(url, focus, seconds, out, light=True, browser=None, tap=""):
        asked.append((url, focus, round(seconds, 2)))
        out.write_bytes(b"mp4")
        out.with_suffix(".jpg").write_bytes(b"jpg")
        return {"src": out.name, "url": url, "host": "difc.ae", "seconds": seconds, "focus_found": True, "stops": 3, "poster": out.with_suffix(".jpg").name}
    monkeypatch.setattr(W, "record", fake_record)
    monkeypatch.setattr(W, "to_library", lambda clip, info, channel, line="": filed.append((clip.name, info["url"], channel)) or "library: saved")
    out = reedit.apply_shot(edl, {}, "shot:1:record", json.dumps({"record_url": "www.difc.ae/business", "focus": "Innovation Licence"}))
    assert out == {"1": "recording of difc.ae"}
    assert asked == [("https://www.difc.ae/business", "Innovation Licence", 5.3)]  # twin cut + 0.2 s lent by the next shot + spare
    assert edl["shots"][2]["end"] == 7.2 and edl["shots"][3]["start"] == 7.2  # the next shot lent what it could (keeps 1.8 s)
    sh = edl["shots"][1]
    assert sh["type"] == "video" and sh["src"] == "gen/beat1_fixrec1.mp4" and sh["url"] == "https://www.difc.ae/business"
    assert sh["source"] == "website: difc.ae" and edl["shots"][2]["clipFrom"] == 2.6
    assert filed and filed[0][0] == "beat1_fixrec1.mp4"
    assert not (tmp_path / "gen" / "beat1_fixrec1.jpg").exists()  # only the Library needed the still
    assert json.loads((tmp_path / "work" / "attempt.json").read_text())["1"]["text"] == "record: difc.ae · focus: Innovation Licence"
    assert reedit.apply_shot(edl, {}, "shot:1:undo", "") == {"1": "back to the previous picture"}
    assert edl["shots"][1]["type"] == "image" and edl["shots"][1]["src"] == "gen/beat2.png" and "url" not in edl["shots"][1]
    assert edl["shots"][2]["end"] == 7 and edl["shots"][3]["start"] == 7  # Undo gives the time back


def test_a_sign_in_or_robot_check_is_never_recorded_and_the_owner_is_told(tmp_path, monkeypatch):
    edl = _board(tmp_path, monkeypatch)

    def blocked(*a, **k):
        raise W.Blocked("asks for a sign-in")
    monkeypatch.setattr(W, "record", blocked)
    monkeypatch.setattr(W, "to_library", lambda *a, **k: (_ for _ in ()).throw(AssertionError("nothing to file")))
    out = reedit.apply_shot(edl, {}, "shot:1:record", json.dumps({"record_url": "https://www.linkedin.com/feed/"}))
    assert set(out) == {"_note"} and "linkedin.com asks for a sign-in" in out["_note"] and "nothing changed" in out["_note"]
    assert edl["shots"][1]["src"] == "gen/beat2.png"
    assert set(reedit.apply_shot(edl, {}, "shot:1:undo", "")) == {"_note"}  # nothing changed, so nothing to undo
    out = reedit.apply_shot(edl, {}, "shot:1:record", json.dumps({"record_url": "http://127.0.0.1/admin"}))
    assert "not a public website" in out["_note"]
    out = reedit.apply_shot(edl, {}, "shot:0:record", json.dumps({"record_url": "https://difc.ae"}))
    assert "cover" in out["_note"]


def test_the_library_sync_fetches_a_recording_from_its_r2_copy():
    from pipeline import library_sync as LS
    web = f"{LS.MEDIA}/{LS.VPREFIX}/web-0123456789abcdef.mp4"
    assert LS.recorded_web({"media_url": web, "has_video": False}) == web
    assert LS.recorded_web({"media_url": web, "has_video": True}) == ""  # a person's own upload comes from desk-media
    assert LS.recorded_web({"media_url": f"{LS.MEDIA}/{LS.VPREFIX}/lib-5.mp4"}) == ""  # already prepared


def test_a_focus_phrase_also_in_the_intro_is_taken_further_down_or_read_in_a_longer_opening_look():
    found = {"focus": [[{"y": 210, "text": "free zone"}, {"y": 2400, "text": "free zone"}]], "lines": [{"y": 1200}]}
    stops, got, early = W.pick_stops(found)
    assert got and not early and {"y": 2400, "focus": True} in stops
    stops, got, early = W.pick_stops({"focus": [[{"y": 210, "text": "free zone"}]], "lines": []})
    assert got and early and stops == []
    segs = W.plan(6, 1082, stops, long_look=True)
    assert segs[0][1] == pytest.approx(1.5) and segs[-1][3] > 200  # reads the top, then still moves (never a frozen clip)


def _shots(*spans, types=None):
    out, t = [], 0.0
    for k, d in enumerate(spans):
        out.append({"type": (types or {}).get(k, "image"), "src": f"gen/b{k}.png", "start": round(t, 3), "end": round(t + d, 3)})
        t += d
    return {"shots": out}


def test_a_short_website_shot_borrows_time_from_its_neighbours_and_undo_gives_it_back():
    edl = _shots(2.4, 4, 2.5, 4, types={0: "cover"})
    before = json.loads(json.dumps(edl))
    room = W.make_room(edl, 2)
    s = edl["shots"]
    assert s[2]["end"] - s[2]["start"] == pytest.approx(5.5)
    assert s[3]["end"] - s[3]["start"] == pytest.approx(1.8) and s[1]["end"] - s[1]["start"] == pytest.approx(3.2)  # next first, then the one before
    assert s[0] == before["shots"][0]  # the cover never moves
    assert s[-1]["end"] == before["shots"][-1]["end"]  # the voice keeps its timing: the reel is as long as before
    W.put_back(edl, json.loads(json.dumps(room)))  # as saved in undo.json (string keys)
    assert edl == before
    assert W.make_room(_shots(3, 6, 3), 1) == {}  # long enough already


def test_a_very_short_shot_carries_into_the_next_one():
    edl = _shots(2.4, 1.5, 2.0, 3, types={0: "cover", 3: "outro"})
    room = W.make_room(edl, 1)
    assert 2 in room["absorbed"] and edl["shots"][3]["type"] == "outro"
    W.put_back(edl, room)
    assert edl == _shots(2.4, 1.5, 2.0, 3, types={0: "cover", 3: "outro"})


def test_a_recording_that_takes_over_the_next_shot_plays_on_in_it_and_undo_restores_both(tmp_path, monkeypatch):
    edl = _board(tmp_path, monkeypatch)
    edl["shots"] = [edl["shots"][0], {"type": "image", "src": "gen/beat2.png", "start": 2.4, "end": 4.0, "beat": 1},
                    {"type": "image", "src": "gen/beat5.png", "start": 4.0, "end": 6.0, "beat": 2},
                    {"type": "image", "src": "gen/beat2.png", "start": 6.0, "end": 9.0, "beat": 3}]
    before = json.loads(json.dumps(edl))

    def fake_record(url, focus, seconds, out, light=True, browser=None, tap=""):
        out.write_bytes(b"mp4")
        return {"src": out.name, "url": url, "host": "mof.gov.ae", "seconds": seconds, "focus_found": True, "stops": 3, "poster": ""}
    monkeypatch.setattr(W, "record", fake_record)
    monkeypatch.setattr(W, "to_library", lambda *a, **k: "library: skipped")
    assert reedit.apply_shot(edl, {}, "shot:1:record", '{"record_url": "https://mof.gov.ae/x"}') == {"1": "recording of mof.gov.ae"}
    s = edl["shots"]
    assert s[2]["src"] == s[1]["src"] == "gen/beat1_fixrec1.mp4" and s[2]["clipFrom"] == pytest.approx(1.8)  # carries on
    assert s[3]["src"] == "gen/beat2.png" and s[3]["start"] == 6.0
    reedit.apply_shot(edl, {}, "shot:1:undo", "")
    assert [(x["type"], x.get("src"), x["start"], x["end"]) for x in edl["shots"]] == \
           [(x["type"], x.get("src"), x["start"], x["end"]) for x in before["shots"]]


def test_writer_marked_clips_become_recordings_and_a_blocked_page_keeps_its_still(tmp_path, monkeypatch):
    import sys
    import types
    fake = types.SimpleNamespace(chromium=types.SimpleNamespace(launch=lambda: types.SimpleNamespace(close=lambda: None)), stop=lambda: None)
    api = types.ModuleType("playwright.sync_api")  # a stand-in: the test needs no real browser (or Playwright installed)
    api.sync_playwright = lambda: types.SimpleNamespace(start=lambda: fake)
    monkeypatch.setitem(sys.modules, "playwright", types.ModuleType("playwright"))
    monkeypatch.setitem(sys.modules, "playwright.sync_api", api)
    asked = []

    def fake_record(url, focus, seconds, out, light=True, browser=None, tap=""):
        asked.append((url, focus, round(seconds, 2)))
        if "blocked" in url:
            raise W.Blocked("asks for a sign-in")
        out.write_bytes(b"mp4")
        return {"src": out.name, "url": url, "host": "mof.gov.ae", "seconds": seconds, "focus_found": True, "stops": 3, "poster": ""}
    monkeypatch.setattr(W, "record", fake_record)
    edl = {"shots": [{"type": "cover", "start": 0, "end": 2.6},
                     {"type": "website", "src": "gen/beat1.png", "url": "https://mof.gov.ae/asps", "start": 2.6, "end": 5.0, "highlight": {"x": 1}},
                     {"type": "website", "src": "gen/beat1.png", "url": "https://mof.gov.ae/asps", "start": 5.0, "end": 8.6},
                     {"type": "screenshot", "src": "gen/beat2.png", "start": 8.6, "end": 13.0},
                     {"type": "photo", "src": "gen/beat3.jpg", "start": 13.0, "end": 16.0}]}
    script = {"beats": [{}, {"url": "https://mof.gov.ae/asps", "clip": True, "focus": "Accredited Service Providers"},
                        {"url": "https://blocked.example/x", "clip": True, "highlight_text": "apply here"}, {}]}
    notes = W.auto_clips(edl, script, tmp_path)
    s = edl["shots"]
    assert asked == [("https://mof.gov.ae/asps", "Accredited Service Providers", 6.5), ("https://blocked.example/x", "apply here", 6.0)]  # it borrowed 1.1 s first, then gave it back
    assert s[1]["type"] == s[2]["type"] == "video" and s[1]["src"] == s[2]["src"] == "gen/beat1_clip.mp4" and s[1]["beat"] == 1
    assert "highlight" not in s[1] and s[2]["clipFrom"] == 2.4 and s[1]["source"] == "website: mof.gov.ae"
    assert s[3] == {"type": "screenshot", "src": "gen/beat2.png", "start": 8.6, "end": 13.0}  # blocked: the still stays, timing too
    assert len(notes) == 2 and "still stays" in notes[1]
    assert W.auto_clips(edl, {"beats": [{}, {}, {}]}, tmp_path) == []  # nothing marked: nothing recorded


def test_the_tap_words_reach_the_recorder_and_the_card_says_what_happened(tmp_path, monkeypatch):
    edl = _board(tmp_path, monkeypatch)
    seen = []

    def fake_record(url, focus, seconds, out, light=True, browser=None, tap=""):
        seen.append(tap)
        out.write_bytes(b"mp4")
        return {"src": out.name, "url": url, "host": "u.ae", "seconds": seconds, "focus_found": True, "poster": "",
                "tap": {"asked": tap, "found": True, "opened": "u.ae", "note": ""}}
    monkeypatch.setattr(W, "record", fake_record)
    monkeypatch.setattr(W, "to_library", lambda *a, **k: "skipped")
    out = reedit.apply_shot(edl, {}, "shot:1:record", json.dumps({"record_url": "https://u.ae/x", "tap": "Apply now"}))
    assert seen == ["Apply now"] and out == {"1": 'recording of u.ae - taps "Apply now" and opens u.ae'}
