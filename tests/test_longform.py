"""Long-form explainer (pipeline/longform.py, decisions 269-272, 276-277)."""
import inspect
import json
from pathlib import Path

from pipeline import longform as L

ROOT = Path(__file__).resolve().parent.parent
PILOT = ROOT / "longform" / "shortlist" / "pilot.json"
KINDS = {"photo", "video", "page", "article", "card"}


def test_pilot_spec_is_complete():
    spec = L.load(PILOT)
    assert "2027 Guide" in spec["youtube_title"]
    for ch in spec["chapters"]:
        assert len(L.chapter_text(ch)) < 4800  # one voice request per chapter
        for b in ch["beats"]:
            assert b["text"].strip() and b["shots"]
            for s in b["shots"]:
                assert KINDS & set(s), s
                for o in s.get("or") or []:
                    assert KINDS & set(o), o
                if s.get("map"):
                    assert "photo" in s and all(p["place"] and p["label"] for p in s["map"]["pins"])
    text = " ".join(L.chapter_text(c) for c in spec["chapters"])
    assert "nau hazaar se zyada" in text and "9,138" not in text  # decision 274
    assert "halal" not in text


def test_estimate_counts_voice_and_music():
    e = L.estimate(L.load(PILOT))
    assert 6000 < e["chars"] < 9000 and 7 < e["minutes"] < 12
    assert 10000 < e["credits"] < 16000


def test_beat_spans_follow_the_word_timings():
    ch = {"beats": [{"text": "one two"}, {"text": "three"}, {"text": "four five six"}]}
    words = [{"text": t, "start": i * 1.0, "end": i * 1.0 + 0.8} for i, t in enumerate("one two three four five six".split())]
    spans = L.beat_spans(ch, words, 10.0, 17.0)
    assert spans == [(10.0, 12.0), (12.0, 13.0), (13.0, 17.0)]
    # counts that don't match share by characters, still covering the whole chapter
    spans = L.beat_spans(ch, words[:4], 10.0, 17.0)
    assert spans[0][0] == 10.0 and spans[-1][1] == 17.0 and len(spans) == 3


def test_split_span_gives_cards_more_time():
    out = L.split_span(0, 9, 2, [True, False])
    assert out[0][1] - out[0][0] > out[1][1] - out[1][0] and out[-1][1] == 9


def test_description_has_youtube_chapters_and_sources(monkeypatch):
    monkeypatch.setenv("CHANNEL", "shortlist")
    spec = L.load(PILOT)
    starts = [0, 40, 130, 300, 420, 520]
    d = L.description(spec, starts, ["Pixabay · someone · https://pixabay.com/x"])
    assert "0:00 Shuru karne se pehle" in d and "2:10 Free zone ya mainland?" in d
    assert "+971 50 566 3645" in d and "https://www.mediaoffice.ae" in d and "Pixabay" in d
    assert spec["disclaimer"] in d
    assert L.timestamp(3725) == "1:02:05"


def test_pixabay_long_form_only_flag():
    from pipeline import stock_place as SP
    assert "long_form" in inspect.signature(SP.place_video).parameters
    assert inspect.signature(SP.place_video).parameters["long_form"].default is False  # reels stay stock-free


def test_render_and_map_compositions_registered():
    assert 'id="Long"' in (ROOT / "render/src/Root.tsx").read_text()
    assert 'id="LongThumb"' in (ROOT / "render/src/Root.tsx").read_text()
    assert 'id="MapShotWide"' in (ROOT / "mapshot/src/Root.tsx").read_text()
    src = (ROOT / "pipeline/mapshot.py").read_text()
    assert 'props.pop("composition", "MapShot")' in src
    wf = (ROOT / ".github/workflows/longform.yml").read_text()
    assert "remotion render Long" in wf and "publish" not in wf.split("Post to Discord")[1].lower().replace("publish-to-r2", "")


def test_shortlist_rules_in_the_bible():
    bible = (ROOT / "channels/shortlist/bible.md").read_text()
    assert "Round counts down" in bible and "Pakistan lines show Pakistan" in bible and "Map fly-ins for named places" in bible
    prof = json.loads((ROOT / "channels/shortlist/profile.json").read_text())
    assert prof["map_shots"] is True and prof["map_style"] == "satellite"


def test_long_form_photos_must_fill_16_9_without_blowing_up(tmp_path):
    from PIL import Image
    for name, size, ok in (("wide.jpg", (2000, 1300), True), ("small.jpg", (1200, 700), False),
                           ("upright.jpg", (2000, 2600), False), ("square.jpg", (2000, 1800), False)):
        f = tmp_path / name
        Image.new("RGB", size, "white").save(f)
        assert L.big_enough(f)[0] is ok, name


def test_pixabay_long_form_takes_only_wide_landscape_files(tmp_path, monkeypatch):
    from pipeline import stock_place as SP
    from pipeline import real_assets as R
    monkeypatch.setenv("PIXABAY_API_KEY", "x")
    hit = {"id": 1, "tags": "dubai, skyline", "duration": 10, "user": "u", "pageURL": "p", "videos": {
        "large": {"url": "L", "width": 1080, "height": 1920, "size": 1000, "thumbnail": ""},
        "medium": {"url": "M", "width": 1280, "height": 720, "size": 1000, "thumbnail": ""}}}

    class Resp:
        ok = True
        def json(self):
            return {"hits": [hit]}
    monkeypatch.setattr(SP.requests, "get", lambda *a, **k: Resp())
    got = []
    monkeypatch.setattr(R, "_get", lambda url, **k: got.append(url) or None)
    SP._PIXABAY_USED.clear()
    assert SP.place_video("Dubai skyline", tmp_path / "v", long_form=True) is None
    assert "L" not in got and "M" not in got  # upright 'large' and 1280-wide 'medium' both refused


def test_chapter_clips_and_chapter_wording():
    spec = L.load(PILOT)
    cuts = L.chapter_cuts(spec, {"chapter_starts": [0, 40, 130, 300, 420, 500], "seconds": 515})
    assert cuts[0] == ("00-intro-shuru-karne-se-pehle.mp4", 0, 40) and cuts[-1][2] == 515 and len(cuts) == 6
    src = (ROOT / "render/src/Long.tsx").read_text()
    assert "Hissa" not in src and "Chapter ${n} of ${total}" in src  # owner: "called chapters, not hissa"
    assert "guilloche-red-on-white.svg" in src and (ROOT / "render/public/brand/shortlist/guilloche-red-on-white.svg").exists()
    assert "pipeline.longform chapters" in (ROOT / ".github/workflows/longform.yml").read_text()


def test_long_form_rules_never_reach_reels():
    """Decision 280: the reel pipeline never imports the long-form builder or its picture limits."""
    for f in ("pipeline/make_reel.py", "pipeline/build_edl.py", "pipeline/storyboard.py", "pipeline/reedit.py", "render/src/Reel.tsx"):
        src = (ROOT / f).read_text()
        assert "longform" not in src and "Long.tsx" not in src and "MapShotWide" not in src, f
    assert "long_form=True" not in (ROOT / "pipeline/make_reel.py").read_text()
    assert "Reels and long videos: which rule applies" in (ROOT / "channels/shortlist/bible.md").read_text()


def test_shortlist_reels_use_the_money_print():
    look = json.loads((ROOT / "channels/shortlist/look.json").read_text())["theme"]
    assert look["paperPattern"] == "brand/shortlist/guilloche-red-on-white.svg"
    assert "paperPattern" in (ROOT / "render/src/components/Background.tsx").read_text()


def test_flags_rule():
    from pipeline import flags as FL
    assert "ae" in FL.CODES and "pk" in FL.CODES and "af" not in FL.CODES and len(FL.CODES) == 19
    assert FL.clean(["PK", "ae", "pk", "xx", "sa"]) == ["pk", "ae"]
    assert FL.fits("Pakistan se UAE company") and not FL.fits("Pakistan aur India ki jang")
    edl = {"shots": [{"type": "image", "beat": 0}, {"type": "image", "beat": 0}, {"type": "screenshot", "beat": 1},
                     {"type": "image", "beat": 2}, {"type": "image", "beat": 3}]}
    script = {"beats": [{"text": "UAE company Pakistan se", "flags": ["ae", "pk"]}, {"text": "x", "flags": ["pk"]},
                        {"text": "Pakistan rule", "flags": ["pk"]}, {"text": "Saudi rule", "flags": ["sa"]}]}
    FL.apply(edl, script)
    assert edl["shots"][0]["flags"] == {"codes": ["ae", "pk"]} and edl["shots"][1]["flags"]["still"]
    assert "flags" not in edl["shots"][2] and "flags" in edl["shots"][3] and "flags" not in edl["shots"][4]  # page: none; max 2
    shots = [{"type": "photo", "start": i, "flags": ["pk"], "line": "x"} for i in range(6)] + [{"type": "card", "start": 9, "flags": ["pk"]}]
    FL.long_shots(shots)
    assert sum(1 for s in shots if s.get("flags")) == 4
    spec = L.load(PILOT)
    assert spec["thumbnail"]["flags"] == ["ae", "pk"] and spec["chapters"][0]["beats"][0]["shots"][0]["flags"] == ["ae", "pk"]
    for ch in ("shortlist", "brickandmortarglobal"):
        assert json.loads((ROOT / f"channels/{ch}/profile.json").read_text())["flags"] is True
    assert "flags" not in json.loads((ROOT / "channels/ai/profile.json").read_text())


def test_photo_size_checks_and_dead_hosts(tmp_path, monkeypatch):
    """real_photo's size checks really read the size (PIL imported), and a failing site is skipped after 2 failures."""
    import io as _io
    import requests
    from PIL import Image
    from pipeline import real_assets as R
    R.DEAD.clear()
    for _ in range(2):
        R._failed("https://pid.gov.pk/a.jpg", requests.ConnectionError("cert"))
    assert R.dead("https://www.pid.gov.pk/b.jpg") and R._get("https://pid.gov.pk/c.jpg") is None
    R.DEAD.clear()
    import inspect
    src = inspect.getsource(R.real_photo)
    assert "from PIL import Image" in src and "wide[0]" in src


def test_map_only_shot_dropped_when_map_fails():
    shots = [{"type": "photo", "start": 0, "end": 5}, {"type": "maponly", "start": 5, "end": 12, "drop": True},
             {"type": "card", "start": 12, "end": 15}]
    L.drop_empty(shots)
    assert [s["type"] for s in shots] == ["photo", "card"] and shots[0]["end"] == 12
