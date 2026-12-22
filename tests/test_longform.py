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
