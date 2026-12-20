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
    assert "published: " in md and 'reel: "T-321"' in md and 'src: "/guides/difc-foundation-guide/gate-building-difc.webp"' in md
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


def test_credit_note_decides_and_bare_commons_is_refused(tmp_path):
    gen = tmp_path / "gen"
    gen.mkdir()
    for n in ("a.jpg", "b.jpg"):
        Image.new("RGB", (800, 600)).save(gen / n)
    (gen / "a.jpg.credit.json").write_text(json.dumps({"img": "https://upload.wikimedia.org/x/A.jpg",
        "credit": "Jane Roe · CC BY-SA 4.0 · Wikimedia Commons", "page": "https://commons.wikimedia.org/wiki/File:A.jpg"}))
    edl = {"shots": [{"type": "photo", "src": "gen/a.jpg", "source": "Wikimedia Commons", "start": 0, "end": 1},
                     {"type": "photo", "src": "gen/b.jpg", "source": "Wikimedia Commons", "start": 1, "end": 2}]}
    c = A.candidates(edl, [], gen)
    assert len(c) == 1 and c[0]["credit"].startswith("Jane Roe · CC BY-SA") and c[0]["page"].endswith("File:A.jpg")
    fig = A.figure({**c[0], "alt": "A", "caption": "Cap", "size": [800, 600]}, "/x.webp")
    assert '<span>Cap · <a href="https://commons.wikimedia.org/wiki/File:A.jpg" rel="noopener">Photo: Jane Roe · CC BY-SA 4.0 · Wikimedia Commons</a></span>' in fig


def test_reel_saves_full_commons_credit(tmp_path, monkeypatch):
    from pipeline import real_assets as R

    class Resp:
        def json(self):
            return {"query": {"pages": {"1": {"imageinfo": [{"descriptionurl": "https://commons.wikimedia.org/wiki/File:Marina.jpg",
                    "extmetadata": {"LicenseShortName": {"value": "CC BY-SA 4.0"}, "Artist": {"value": "<a href='x'>Ali Khan</a>"}}}]}}}}
    asked = []
    monkeypatch.setattr(R, "_get", lambda url, **k: asked.append(k["params"]["titles"]) or Resp())
    pic = tmp_path / "beat2.jpg"
    pic.write_bytes(b"x")
    R.credit_note(pic, "https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/Marina.jpg/800px-Marina.jpg", "Wikimedia Commons")
    note = json.loads((tmp_path / "beat2.jpg.credit.json").read_text())
    assert asked == ["File:Marina.jpg"]
    assert note["credit"] == "Ali Khan · CC BY-SA 4.0 · Wikimedia Commons" and note["page"].endswith("File:Marina.jpg")
    R.credit_note(pic, "https://openverse.example/p.jpg", "Sam · CC BY 4.0")  # already credited: no lookup
    assert json.loads((tmp_path / "beat2.jpg.credit.json").read_text())["credit"] == "Sam · CC BY 4.0" and len(asked) == 1


def test_same_reel_again_replaces_the_old_page(tmp_path, monkeypatch):
    site = tmp_path / "site"
    (site / "src/content/guides").mkdir(parents=True)
    (site / "public/guides/old-slug").mkdir(parents=True)
    (site / "src/content/guides/old-slug.md").write_text('---\ntitle: old\nupdated: 2026-12-15\npublished: 2026-12-10\nreel: "T-5"\n---\nx')
    (site / "public/guides/old-slug/a.webp").write_bytes(b"x")
    (site / "src/content/guides/other.md").write_text('---\ntitle: other\nreel: "T-50"\n---\nx')
    monkeypatch.setattr(A, "ROOT", tmp_path)
    (tmp_path / "profile.json").write_text('{\n  "caption": {\n    "site_links": {\n      "pages": [\n        {"path": "/guides/old-slug/", "words": ["x"]},\n        {"path": "/a/", "words": ["a"]}\n      ]\n    }\n  }\n}\n')
    monkeypatch.setattr(A.profile, "load", lambda *a, **k: {"dir": str(tmp_path), "article": {"enabled": True, "site_dir": "site"}})
    A.apply({"slug": "new-slug", "topic_id": 5, "markdown": "---\ntitle: new\nupdated: 2026-12-20\npublished: 2026-12-20\n---\nbody", "images": []}, tmp_path)
    assert "published: 2026-12-10" in (site / "src/content/guides/new-slug.md").read_text()  # the first date is kept
    names = sorted(f.name for f in (site / "src/content/guides").glob("*.md"))
    assert names == ["new-slug.md", "other.md"] and not (site / "public/guides/old-slug/a.webp").exists()
    assert [x["path"] for x in json.loads((tmp_path / "profile.json").read_text())["caption"]["site_links"]["pages"]] == ["/a/"]


def test_internal_links_must_exist():
    body = "See [fees](/structuring/difc-adgm/), [x](/nope/), [web](https://u.ae/) and [me](/guides/s/#a)."
    assert A.fix_links(body, {"/structuring/difc-adgm/"}, "s") == "See [fees](/structuring/difc-adgm/), x, [web](https://u.ae/) and [me](/guides/s/#a)."


def test_svg_logo_and_unreadable_picture_are_left_out(tmp_path, monkeypatch):
    gen = tmp_path / "gen"
    gen.mkdir()
    (gen / "logo.svg").write_text("<svg/>")
    (gen / "bad.png").write_bytes(b"not an image")
    Image.new("RGB", (900, 600)).save(gen / "ok.png")
    edl = {"shots": [{"type": "logo", "src": "gen/logo.svg", "start": 0, "end": 1},
                     {"type": "image", "src": "gen/bad.png", "start": 1, "end": 2},
                     {"type": "logo", "src": "gen/ok.png", "start": 2, "end": 3}]}
    c = A.candidates(edl, [], gen)
    assert [x["file"].split("/")[-1] for x in c] == ["bad.png", "ok.png"]
    monkeypatch.setattr(A, "WORK", tmp_path / "out")
    a = {**_article(), "pictures": [{"id": "p1", "role": "lead", "alt": "x", "filename": "bad"},
                                    {"id": "p2", "role": "inline", "alt": "Logo", "filename": "ok logo", "after_heading": "Costs"}]}
    art = A.finish(a, c, {"topic_id": 1}, "9")
    assert [p["out"] for p in art["pictures"]] == ["ok-logo.webp"]


def test_topic_is_a_short_label():
    assert A.topic_label("setup_nuances", "DIFC Innovation Licence for tech start-ups") == "DIFC and ADGM"
    assert A.topic_label("Wills", "") == "Wills"
    assert A.topic_label("A long sentence about Emirates NBD payment passkeys", "bank") == "Banking"
    assert A.topic_label("", "Jafza customs-bonded zone") == "Business setup"


def test_mark_reviewed(tmp_path, monkeypatch):
    site = tmp_path / "site" / "src/content/guides"
    site.mkdir(parents=True)
    (site / "g.md").write_text("---\ntitle: t\nupdated: 2026-12-16\npublished: 2026-12-16\nreel: \"T-1\"\n---\nbody")
    monkeypatch.setattr(A, "ROOT", tmp_path)
    monkeypatch.setattr(A, "cfg", lambda p=None: {"enabled": True, "site_dir": "site", "reviewer": "sara"})
    A.mark_reviewed("g", "sara", "2026-12-20")
    A.mark_reviewed("g", "sara", "2026-12-21")  # again: refreshed, not doubled
    t = (site / "g.md").read_text()
    assert t.count("reviewed_by: sara") == 1 and "reviewed: 2026-12-21" in t and t.index("published:") < t.index("reviewed_by:")


def test_articles_are_english_whatever_the_reel_language():
    """Owner, 20 Dec: reels in any language become English articles only (a Roman Urdu lesson reached the site)."""
    from pipeline import article as A
    assert A.not_english({"lesson": "Dubai mein mainland licence milte hi company member ban jati hai", "title": "Dubai Chamber"}) == ["lesson"]
    assert A.not_english({"lesson": "A mainland licence makes a company a Dubai Chamber member.", "body": "Free zone firms may join."}) == []
    assert A.not_english({"title": "دبئی چیمبر"}) == ["title"]
