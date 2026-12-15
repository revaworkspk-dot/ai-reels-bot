"""Reels become articles (pipeline/article.py, decisions 218 and 222)."""
import json

from PIL import Image

from pipeline import article as A


def _gen(tmp_path):
    gen = tmp_path / "gen"
    gen.mkdir()
    for n in ("p1.jpg", "lib-42.jpg", "news.jpg", "ai1.png", "ai2.png", "logo.png", "shot.png", "cut.png"):
        Image.new("RGB", (2400, 1600), (120, 60, 30)).save(gen / n)
    edl = {"shots": [
        {"type": "photo", "src": "gen/p1.jpg", "source": "Photo: Jane Doe · CC BY-SA 4.0", "start": 0, "end": 3},
        {"type": "photo", "src": "gen/lib-42.jpg", "source": "", "start": 3, "end": 6},
        {"type": "photo", "src": "gen/news.jpg", "source": "gulfnews.com", "start": 6, "end": 9},
        {"type": "image", "src": "gen/ai1.png", "start": 9, "end": 12},
        {"type": "image", "src": "gen/ai2.png", "start": 12, "end": 15},
        {"type": "logo", "src": "gen/logo.png", "name": "DIFC", "start": 15, "end": 18},
        {"type": "website", "src": "gen/shot.png", "url": "https://x", "start": 18, "end": 21},
        {"type": "photo", "src": "gen/cut.png", "cut": True, "source": "CC0", "start": 21, "end": 24},
        {"type": "photo", "src": "gen/p1.jpg", "source": "Photo: Jane Doe · CC BY-SA 4.0", "start": 24, "end": 27},
    ]}
    words = [{"text": "Foundations", "start": 0.2, "end": 0.8}, {"text": "hold", "start": 1.0, "end": 1.2}, {"text": "assets", "start": 16, "end": 16.5}]
    return gen, edl, words


def test_only_web_safe_pictures_are_offered(tmp_path):
    gen, edl, words = _gen(tmp_path)
    c = A.candidates(edl, words, gen)
    assert [(x["kind"], x["file"].split("/")[-1]) for x in c] == [
        ("photo", "p1.jpg"), ("photo", "lib-42.jpg"), ("ai", "ai1.png"), ("ai", "ai2.png"), ("logo", "logo.png")]
    assert c[0]["said"] == "Foundations hold" and c[4]["said"] == "assets"


def test_figures_sit_after_the_first_paragraph_of_their_section():
    body = "Intro.\n\n## Who can use it\n\nFirst para\nstill first.\n\nSecond para.\n\n## Costs\n\nText."
    out = A.insert_figures(body, [("Who can use it", "<FIG1>"), ("Nowhere", "<FIG2>"), ("Costs", "<LOGO>", True)])
    assert out == "Intro.\n\n## Who can use it\n\nFirst para\nstill first.\n\n<FIG1>\n\nSecond para.\n\n## Costs\n\n<LOGO>\n\nText.\n\n<FIG2>"


def _article():
    return {"slug": "difc-foundation-guide", "title": "DIFC foundations: a guide", "description": "What a DIFC foundation is.",
            "topic": "Structuring", "lesson": "A foundation holds assets.", "takeaways": ["One", "Two"],
            "faqs": [{"q": "What is it?", "a": "An entity."}], "body": "Intro.\n\n## What it is\n\nPara.\n\n## Costs\n\nFees.",
            "sources": [{"title": "DIFC", "url": "https://www.difc.com/"}], "link_words": ["difc foundation", "family foundation"],
            "pictures": [{"id": "p1", "role": "lead", "alt": "The Gate building, DIFC", "filename": "Gate Building DIFC", "caption": "DIFC, Dubai"},
                         {"id": "p3", "role": "lead", "alt": "Abstract idea", "filename": "idea", "after_heading": "What it is"},
                         {"id": "p4", "role": "inline", "alt": "Second AI", "filename": "idea two"},
                         {"id": "p5", "role": "lead", "alt": "DIFC logo", "filename": "difc logo", "after_heading": "Costs"},
                         {"id": "zz", "role": "inline", "alt": "unknown", "filename": "x"}]}


def test_finish_writes_named_webp_and_the_page(tmp_path, monkeypatch):
    gen, edl, words = _gen(tmp_path)
    monkeypatch.setattr(A, "WORK", tmp_path / "out")
    art = A.finish(_article(), A.candidates(edl, words, gen), {"topic_id": 321, "title": "Reel"}, "999")
    roles = [(p["role"], p["kind"], p["out"]) for p in art["pictures"]]
    # second "lead" becomes inline; only one AI picture; a logo is never the lead; unknown ids dropped
    assert roles == [("lead", "photo", "gate-building-difc.webp"), ("inline", "ai", "idea.webp"), ("inline", "logo", "difc-logo.webp")]
    img = Image.open(tmp_path / "out" / "img" / "gate-building-difc.webp")
    assert img.format == "WEBP" and max(img.size) == 1600
    assert max(Image.open(tmp_path / "out" / "img" / "difc-logo.webp").size) == 480
    md = (tmp_path / "out" / "difc-foundation-guide.md").read_text()
    assert 'reel: "T-321"' in md and 'src: "/guides/difc-foundation-guide/gate-building-difc.webp"' in md
    assert 'credit: "Photo: Jane Doe · CC BY-SA 4.0"' in md
    assert '<figure class="photo badge"><img src="/guides/difc-foundation-guide/difc-logo.webp"' in md
    assert "Illustration" in md and "## Sources\n\n- [DIFC](https://www.difc.com/)" in md


def test_apply_writes_into_the_site_and_link_words(tmp_path, monkeypatch):
    site = tmp_path / "site"
    (site / "src/content/guides").mkdir(parents=True)
    ch = tmp_path / "channels" / "demo"
    ch.mkdir(parents=True)
    (ch / "profile.json").write_text('{\n  "caption": {\n    "site_links": {\n      "pages": [\n        {"path": "/a/", "words": ["a"]}\n      ]\n    }\n  }\n}\n')
    monkeypatch.setattr(A, "ROOT", tmp_path)
    monkeypatch.setattr(A.profile, "load", lambda *a, **k: {"dir": str(ch), "article": {"enabled": True, "site_dir": "site"}})
    imgs = tmp_path / "img"
    imgs.mkdir()
    (imgs / "x.webp").write_bytes(b"WEBP")
    art = {"slug": "s", "markdown": "---\ntitle: t\n---\nbody", "images": ["x.webp"], "link_words": ["difc foundation", "x"]}
    changed = A.apply(art, imgs)
    assert (site / "src/content/guides/s.md").read_text().startswith("---")
    assert (site / "public/guides/s/x.webp").read_bytes() == b"WEBP"
    prof = json.loads((ch / "profile.json").read_text())
    assert prof["caption"]["site_links"]["pages"][0] == {"path": "/guides/s/", "words": ["difc foundation"]}
    assert "channels/demo/profile.json" in changed
    assert A.apply(art, imgs)[-1] != "channels/demo/profile.json"  # a second approval does not add the page twice


def test_off_when_not_switched_on():
    assert A.cfg({"article": {"enabled": False}}) == {} and A.cfg({}) == {}
    assert A.cfg({"article": {"enabled": True, "site_dir": "s"}})["site_dir"] == "s"
