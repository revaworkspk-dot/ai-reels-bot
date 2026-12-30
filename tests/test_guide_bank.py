"""Question guides bank (pipeline/guide_bank.py, decision 314)."""
import json

import pytest

from pipeline import article as A
from pipeline import guide_bank as GB


def test_the_shortlist_bank_has_100_questions_70_on_services():
    from pipeline import profile
    p = profile.load("shortlist")
    assert GB.cfg(p)["enabled"]
    items = GB.bank(p)["items"]
    assert [x["n"] for x in items] == list(range(1, 101))
    assert sum(x["kind"] == "service" for x in items) == 70
    assert len({x["q"].lower() for x in items}) == 100, "no question twice"
    assert all(x["specialist"] for x in items if x["hub"] in ("Wills and succession", "Tax and compliance", "Visas and residence"))
    guides = {f.stem for f in (GB.ROOT / "sites/shortlist/src/content/guides").glob("*.md")}
    assert all(s in guides for x in items for s in x["near"]), "every nearby guide is a live page"


def test_the_new_roles_run_on_high_effort():
    # max effort burned the Max allowance and timed out on every question of batch 1 (owner chose high, 30 Dec)
    from pipeline import profile
    p = profile.load("shortlist")
    assert p["claude_effort"]["guide"] == p["claude_effort"]["guide_critic"] == "high"
    assert set(p["guide_bank"]["effort"].values()) == {"high"}
    assert p["claude_models"]["guide"] and p["claude_models"]["guide_critic"]
    assert (GB.ROOT / "pipeline/prompts/guide.md").exists() and (GB.ROOT / "pipeline/prompts/guide_critic.md").exists()


def test_parse_items_next_and_ranges():
    all_n = list(range(1, 11))
    st = {1: "drafted", 2: "published", 3: "failed", 4: "skipped"}
    assert GB.parse_items("next:3", st, all_n) == [3, 5, 6]
    assert GB.parse_items("", st, all_n)[:2] == [3, 5]
    assert GB.parse_items("2-4,9,4,40", {}, all_n) == [2, 3, 4, 9]
    assert len(GB.parse_items("next:99", {}, list(range(1, 101)))) == 25  # one batch is capped


def test_machine_phrases_are_caught_and_plain_text_passes():
    bad = {"title": "Navigating UAE wills", "body": "In today's fast world, it's important to note the landscape. Furthermore, x.\n\nMoreover, a \u2014 b",
           "takeaways": ["A seamless process"], "faqs": [{"q": "Q", "a": "Rest assured it works."}]}
    found = " | ".join(GB.tells(bad)).lower()
    for w in ("navigating", "in today", "important to note", "landscape", "furthermore", "moreover", "seamless", "rest assured", "em dash"):
        assert w in found, w
    good = {"title": "DIFC wills: who can register", "body": "The DIFC Courts register wills for people aged 21 or over. Muslims can register one too.",
            "takeaways": ["Register online"], "faqs": []}
    assert GB.tells(good) == []
    # "furthermore" is fine inside a sentence only when it is not the habit of starting one
    assert GB.tells({"body": "This furthermore applies."}) == []


def test_hard_faults():
    a = {"body": "## One\n\nShort.", "sources": [], "title": "t", "description": "d", "lesson": "l"}
    p = GB.problems(a)
    assert any("words" in x for x in p) and "no sources" in p and "fewer than 3 sections" in p
    long = {"body": ("## A\n\n" + "word " * 250 + "\n\n") * 3, "sources": [{"title": "u.ae", "url": "https://u.ae"}], "title": "t", "description": "d", "lesson": "l"}
    assert GB.problems(long) == []
    assert "its own Sources heading" in GB.problems({**long, "body": long["body"] + "\n## Sources\n\n- x"})


def _art(**k):
    a = {"slug": "muslim-difc-will", "title": "Can a Muslim register a DIFC will?", "description": "d" * 150, "topic": "Wills",
         "lesson": "Yes.", "takeaways": ["One"], "faqs": [{"q": "Q?", "a": "A."}], "body": "Answer.\n\n## Who\n\nText.",
         "sources": [{"title": "DIFC Courts", "url": "https://www.difccourts.ae/"}], "link_words": ["muslim will"]}
    return {**a, **k}


def test_render_marks_the_bank_item():
    md = GB.render(_art(), 1, "2026-12-30")
    assert "\npublished: 2026-12-30\nbank: 1\n" in md and "reel:" not in md and "## Sources" in md


@pytest.fixture
def site(tmp_path, monkeypatch):
    (tmp_path / "site/src/content/guides").mkdir(parents=True)
    ch = tmp_path / "channels" / "demo"
    ch.mkdir(parents=True)
    (ch / "profile.json").write_text('{\n  "caption": {\n    "site_links": {\n      "pages": [\n        {"path": "/a/", "words": ["a"]}\n      ]\n    }\n  }\n}\n')
    prof = {"dir": str(ch), "article": {"enabled": True, "site_dir": "site", "reviewer": "sara", "live_url": "https://shortlist.ae"},
            "guide_bank": {"enabled": True}, "storage": "demo/", "id": "demo"}
    monkeypatch.setattr(GB, "ROOT", tmp_path)
    monkeypatch.setattr(GB, "WORK", tmp_path / "work" / "guide-bank")
    monkeypatch.setattr(A, "ROOT", tmp_path)
    monkeypatch.setattr(A.profile, "load", lambda *a, **k: prof)
    monkeypatch.setattr(GB.profile, "state_prefix", lambda p=None: "state/demo")
    monkeypatch.setattr(A, "local_today", lambda p=None: __import__("datetime").date(2026, 12, 30))
    store = {}
    monkeypatch.setattr(GB, "status", lambda n: store.get(n, {}))
    return tmp_path, store, monkeypatch


def test_publish_specialist_needs_the_review_mark(site):
    root, store, mp = site
    art = {**_art(), "specialist": True, "markdown": GB.render(_art(), 1, "2026-12-29")}
    mp.setattr(GB, "get_json", lambda u: art)
    with pytest.raises(SystemExit, match="specialist"):
        GB.publish(1)
    out = GB.publish(1, reviewed=True)
    page = (root / "site/src/content/guides/muslim-difc-will.md").read_text()
    assert out == {"slug": "muslim-difc-will", "url": "https://shortlist.ae/guides/muslim-difc-will/"}
    assert "updated: 2026-12-30" in page and "published: 2026-12-30" in page and "reviewed_by: sara" in page and "reviewed: 2026-12-30" in page
    st = json.loads((root / "work/guide-bank/001/status.json").read_text())
    assert st["status"] == "published" and st["reviewed"] is True
    prof = json.loads((root / "channels/demo/profile.json").read_text())
    assert {"path": "/guides/muslim-difc-will/", "words": ["muslim will"]} in prof["caption"]["site_links"]["pages"]


def test_publish_never_overwrites_another_guide_and_keeps_the_first_date(site):
    root, store, mp = site
    g = root / "site/src/content/guides"
    (g / "muslim-difc-will.md").write_text("---\ntitle: other\npublished: 2026-12-01\n---\nnot ours")
    art = {**_art(), "markdown": GB.render(_art(), 2, "2026-12-29")}
    mp.setattr(GB, "get_json", lambda u: art)
    out = GB.publish(2)
    assert out["slug"] == "muslim-difc-will-2" and (g / "muslim-difc-will.md").read_text().endswith("not ours")
    # published again after a change with a new slug: the old page goes, the first date stays
    (g / "muslim-difc-will-2.md").write_text((g / "muslim-difc-will-2.md").read_text().replace("published: 2026-12-30", "published: 2026-12-20"))
    art2 = {**_art(slug="muslims-difc-wills"), "markdown": GB.render(_art(slug="muslims-difc-wills"), 2, "2026-12-30")}
    mp.setattr(GB, "get_json", lambda u: art2)
    GB.publish(2)
    assert not (g / "muslim-difc-will-2.md").exists()
    assert "published: 2026-12-20" in (g / "muslims-difc-wills.md").read_text()


def test_publish_without_a_draft_stops(site):
    root, store, mp = site
    mp.setattr(GB, "get_json", lambda u: None)
    with pytest.raises(SystemExit, match="no draft"):
        GB.publish(5)


def test_attach_puts_the_reel_on_a_live_guide_or_keeps_it_for_later(site):
    root, store, mp = site
    page = root / "site/src/content/guides/g.md"
    page.write_text(GB.render(_art(slug="g"), 3, "2026-12-30"))
    mp.setattr(GB, "get_json", lambda u: {"duration": 61})
    mp.setattr(A, "reel_video", lambda run, script, today: {"src": f"https://m/{run}/reel.mp4", "poster": "https://m/c.png", "duration": 61, "uploaded": today})
    store[3] = {"status": "drafted"}
    assert GB.attach(3, "999") == ""
    assert json.loads((root / "work/guide-bank/003/status.json").read_text())["reel_run"] == "999"
    store[3] = {"status": "published", "slug": "g"}
    assert GB.attach(3, "999") == "g"
    t = page.read_text()
    assert "bank: 3\nvideo:\n  src: \"https://m/999/reel.mp4\"" in t
    GB.attach(3, "1000")  # a newer reel replaces the old one, never two video blocks
    t = page.read_text()
    assert t.count("video:") == 1 and "1000/reel.mp4" in t


def test_off_when_not_switched_on():
    assert GB.cfg({"guide_bank": {"enabled": False}}) == {}
    assert GB.cfg({}) == {}


def test_a_critic_that_times_out_keeps_the_writers_draft(tmp_path, monkeypatch):
    from pipeline import claude_cli
    monkeypatch.setattr(GB, "WORK", tmp_path / "work/guide-bank", raising=False)
    monkeypatch.setattr(GB, "item_dir", lambda n: (tmp_path / f"d{n}").mkdir(exist_ok=True) or tmp_path / f"d{n}")
    body = "The answer is yes.\n\n" + "\n\n".join(f"## Part {i}\n\n" + "Plain words here. " * 80 for i in range(4))
    guide = {"slug": "x-guide", "title": "X guide", "description": "d", "topic": "Wills", "lesson": "l", "angle": "a",
             "takeaways": ["t"], "faqs": [], "body": body, "sources": [{"title": "u.ae", "url": "https://u.ae"}]}
    calls = []

    def fake(role, *a, **k):
        calls.append(role)
        if role == "guide_critic":
            raise claude_cli.ClaudeError("timed out after 2400 seconds")
        return dict(guide)
    monkeypatch.setattr(claude_cli, "run_agent", fake)
    a, crit = GB.write_article({"n": 1, "q": "Q?", "hub": "Wills and succession"})
    assert crit["verdict"] == "unchecked" and a["title"] == "X guide"
    assert (tmp_path / "d1" / "writer.json").exists()
