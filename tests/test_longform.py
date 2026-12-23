"""Long-form explainer (pipeline/longform.py, decisions 269-272, 276-277)."""
import inspect
import json
from pathlib import Path

from pipeline import longform as L

ROOT = Path(__file__).resolve().parent.parent
PILOT = ROOT / "longform" / "shortlist" / "pilot.json"
KINDS = {"photo", "video", "stock", "page", "article", "card", "image", "words", "split"}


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


def test_retention_pass(tmp_path, monkeypatch):
    """Decision 283: no still over MAX_PHOTO, clips continue instead of looping, glitch cuts, pops on the spoken word."""
    words = [{"text": t, "start": i * 0.5, "end": i * 0.5 + 0.4} for i, t in enumerate("Aap ka visa teen chahiye, IT itna".split())]
    assert L.word_time(words, 0, 10, "teen chahiye") == 1.5 and L.word_time(words, 0, 10, "IT") == 2.5
    assert L.word_time(words, 0, 1.0, "teen") is None

    class F:
        def __init__(self):
            self.n = 0

        def one(self, s, line):
            self.n += 1
            return {"type": "photo", "src": f"gen/long/x{self.n}.jpg"} if self.n % 2 else None
    shots = [{"type": "photo", "start": 0, "end": 17, "src": "a", "query": "q", "move": "in", "flags": ["pk"], "label": "L"},
             {"type": "video", "start": 17, "end": 32, "src": "v", "videoSeconds": 20, "rate": 1.2, "vquery": "v"},
             {"type": "chapter", "start": 32, "end": 35}, {"type": "photo", "start": 35, "end": 38, "src": "b"}]
    L.pace(shots, F())
    pics = [s for s in shots if s["type"] in ("photo", "video")]
    assert max(s["end"] - s["start"] for s in pics) <= L.MAX_PHOTO + 0.4
    assert sum(1 for s in shots if s.get("flags")) == 1 and sum(1 for s in shots if s.get("label")) == 1
    assert any(s.get("move") == "detail" for s in shots) and any(s.get("from") for s in shots if s["type"] == "video")
    assert L.mark_cuts(shots) >= 2 and next(s for s in shots if s["type"] == "chapter")["cut"] == "glitch"
    pops, notes, _ = L.make_pops([(1.0, {"callout": "3 saal", "label": "x"}), (1.5, {"callout": "too close"}),
                                  (33, {"callout": "on chapter"})], shots)
    assert len(pops) == 1 and pops[0]["text"] == "3 saal" and len(notes) == 3


def test_mix_with_cues(tmp_path):
    import subprocess
    mk = lambda name, d, f: (subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-f", "lavfi", "-i", f"sine=f={f}:d={d}",
                                             str(tmp_path / name)], check=True), tmp_path / name)[1]
    v, m, w = mk("v.mp3", 3, 300), mk("m.mp3", 6, 500), mk("w.mp3", 0.5, 900)
    out = tmp_path / "mix.mp3"
    L.mix_audio([{"mp3": v}], [0.5], m, [(w, 1.0, 0.3), (w, 4.0, 0.3), (mk("p.mp3", 0.3, 1200), 2.0, 0.4)], 6.0, out)
    assert abs(L.ffprobe_seconds(out) - 6.0) < 0.2


def test_pop_carries_over_the_next_picture():
    shots = [{"type": "photo", "start": 0, "end": 5}, {"type": "photo", "start": 5, "end": 10}, {"type": "card", "start": 10, "end": 14}]
    pops, _, _ = L.make_pops([(4.5, {"callout": "3 saal"}), (9.5, {"callout": "x"})], shots)
    assert len(pops) == 1 and pops[0]["dur"] == L.POP_SECONDS


def _fake_words(text, step=0.5):
    return [{"text": t, "start": i * step, "end": i * step + 0.4} for i, t in enumerate(text.split())]


def test_edit_follows_the_voice():
    """Decision 285: shots start on their `at` word, card lines land on the word that says them."""
    W = _fake_words("Pehli paisa jata hai Doosri free zone Teesri kharcha hota Aur chauthi bank account")
    assert L.anchor_spans(0, 8, [None, "Doosri", None, "chauthi"], W) == [(0, 2.0), (2.0, 3.75), (3.75, 5.5), (5.5, 8)]
    assert L.anchor_spans(0, 8, [None, "paisa"], W) == [(0, 4.0), (4.0, 8)]  # an anchor that would leave under 1.6 s: shared evenly
    assert L.word_reveals(["bank account"], W, 2.0, 8)[0] == 2.1  # words never open on an empty screen
    assert L.anchor_spans(0, 8, [None, "nowhere", "hai"], W)[1][0] > 0  # a word nobody says: shared evenly, never dropped
    rv = L.card_reveals({"type": "steps", "items": ["a", "b", "c", "d"], "on": ["Pehli", "Doosri", "Teesri", "chauthi"]}, W, 0, 8)
    assert rv == sorted(rv) and abs(rv[1] - 2.0) < 0.2 and abs(rv[3] - 5.5) < 0.2
    auto = L.card_reveals({"type": "list", "items": ["Paisa qanooni", "zzz", "Kharcha zyada"]}, W, 0, 8)
    assert abs(auto[0] - 0.5) < 0.2 and auto[0] < auto[1] < auto[2] and abs(auto[2] - 4.0) < 0.2
    shot = {"type": "card", "start": 0, "end": 8, "card": {"type": "list", "items": ["a", "b"], "on": ["Pehli", "Teesri"]},
            "side": [{"src": "x"}, {"src": "y"}]}
    L.dress(shot, W)
    assert shot["side"][0]["at"] == 0 and shot["side"][1]["at"] == shot["reveal"][1]
    w = {"type": "words", "start": 2, "end": 6, "lines": ["free *zone*", "ya mainland"]}
    L.dress(w, W)
    assert w["wordAt"][0] < w["wordAt"][1] <= w["wordAt"][2] and len(w["wordAt"]) == 4
    sp = {"type": "split", "start": 0, "end": 6, "halves": [{"src": "a"}, {"src": "b", "at": "Teesri"}]}
    L.dress(sp, W)
    assert sp["halves"][1]["at"] == 3.5 and sp["reveal"] == [3.5]


def test_pilot_anchor_words_are_spoken():
    """Every `at` / `on` word of the pilot is said in its beat, in order (else the shot would drift off its line)."""
    spec = L.load(PILOT)
    for ch in spec["chapters"]:
        for beat in ch["beats"]:
            W, last = _fake_words(beat["text"], 1.0), 0.0
            z = float(len(W))
            for s in beat["shots"]:
                if s.get("at"):
                    t = L.word_time(W, last, z, s["at"])
                    assert t is not None, (s["at"], beat["text"][:40])
                    last = t
                lt = last
                for w in (s.get("card") or {}).get("on") or []:
                    lt = L.word_time(W, lt, z, w)
                    assert lt is not None, (w, beat["text"][:40])
            for p in beat.get("pops") or []:
                assert L.word_time(W, 0, z, p["at"]) is not None, p


def test_review_rules():
    from pipeline import longform_review as LR
    words = _fake_words("a b c d e f g h")
    props = {"durationSec": 30, "words": words, "pops": [], "shots": [
        {"type": "photo", "start": 0, "end": 5, "src": "p1"}, {"type": "card", "start": 5, "end": 20, "card": {"type": "list", "title": "T", "items": []},
                                                              "reveal": [8, 12, 16]},
        {"type": "photo", "start": 20, "end": 24, "src": "p2"}, {"type": "photo", "start": 24, "end": 30, "src": "p1"}]}
    bad = LR.check(props)
    assert any("again" in b for b in bad) and any("nothing new for 6.0s" in b for b in bad) and len(bad) == 2  # the card is fine: it builds
    props["shots"][1].pop("reveal")
    assert any("nothing new for 15.0s" in b for b in LR.check(props))
    assert LR.stats(props)["distinct_pictures"] == 2 and len(LR.table(props)) == 4


def test_long_form_new_shots_in_renderer_and_ai_picture_rule():
    src = (ROOT / "render/src/Long.tsx").read_text()
    for k in ("const Words", "const Split", "const Side", "const Progress", "Illustration", "reveal"):
        assert k in src, k
    py = (ROOT / "pipeline/longform.py").read_text()
    assert "never a real or famous person" in L.IMAGE_STYLE and "backs only" not in L.IMAGE_STYLE and 'aspect_ratio="16:9"' in py and "IMAGE_FLOOR" in py
    wf = (ROOT / ".github/workflows/longform.yml").read_text()
    assert "pics.json" in wf and "longform_review sheets" in wf


def test_long_form_real_logos_and_no_empty_words_screen():
    """Owner, 22 Dec: real logos are used without hesitation (a card over the shot, never drawn by the image model);
    a fallback picture never wears the first choice's name strip."""
    import json
    from pathlib import Path
    src = Path("pipeline/longform.py").read_text()
    assert "logo_overlay.badge_for" in src and "it never wears" in src
    assert "LogoCard" in Path("render/src/Long.tsx").read_text()
    spec = json.loads(Path("longform/shortlist/pilot.json").read_text())
    logos = [n for ch in spec["chapters"] for b in ch["beats"] for s in b["shots"] if s.get("logo")
             for n in (s["logo"] if isinstance(s["logo"], list) else [s["logo"]])]
    assert "gen/long/" in src  # the logo file is served from the long-form picture folder (a wrong path stopped a render)
    assert len(logos) >= 15 and "State Bank of Pakistan" in logos
    from pipeline import logo_overlay
    assert all(logo_overlay.allowed(n) for n in logos)


def test_long_form_waits_out_a_busy_image_service():
    src = (ROOT / "pipeline" / "longform.py").read_text() if "ROOT" in globals() else open("pipeline/longform.py").read()
    assert "def _make" in src and "image service busy" in src and '"timed out" in str(e)' in src


def test_long_form_words_never_on_a_bare_dark_screen_and_repo_logos():
    src = open("pipeline/longform.py").read()
    tsx = open("render/src/Long.tsx").read()
    assert 's["under"] = near[0]["src"]' in src and "s.under" in tsx and "0.32 * show(f)" in tsx
    assert '"logos").glob(' in src and '"plate"' in src and "logo.plate" in tsx
    import os
    assert os.path.exists("brand/shortlist/logos/central-bank-of-the-uae.svg")
    assert "United Arab Emirates" not in open("brand/shortlist/logos/central-bank-of-the-uae.svg").read()
