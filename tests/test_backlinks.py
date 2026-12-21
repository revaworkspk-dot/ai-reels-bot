"""Backlink finder (decision 260): freshness, seen list, relevance, the one-link rule, cards, and that nothing posts on a
dry run."""
import json
import os
from datetime import datetime, timedelta, timezone

import pytest

from pipeline import backlinks as bl
from pipeline import profile

NOW = datetime(2026, 12, 21, 5, 0, tzinfo=timezone.utc)


@pytest.fixture
def conf(monkeypatch):
    monkeypatch.setenv("CHANNEL", "shortlist")
    return bl.cfg(profile.load("shortlist"))


def cand(url, title, text="", days=1, kind="question", platform=None, via="brave"):
    return {"kind": kind, "url": url, "platform": platform or bl.platform_of(url), "title": title, "text": text,
            "date": NOW - timedelta(days=days), "via": via}


def test_profile_settings(conf):
    p = profile.load("shortlist")
    assert conf["enabled"] in (True, False) and conf["schedule_on"] in (True, False)
    assert conf["daily_cap"] <= 5 and conf["max_age_days"] <= 7
    assert p["claude_models"]["backlinks"] and p["claude_effort"]["backlinks"]
    assert all("linkedin" not in q or q.startswith("site:linkedin.com/posts") for q in conf["question_queries"])
    assert set(conf["reddit"]) == {"dubai", "UAE", "expats", "pakistan"}
    assert profile.role_prompt("backlinks", p).startswith("# Role: Backlink drafter")


def test_ages_and_urls():
    assert bl.parse_age("2026-12-19T08:00:00", None, NOW).day == 19
    assert (NOW - bl.parse_age(None, "3 days ago", NOW)).days == 3
    assert bl.parse_age(None, "December 18, 2026", NOW).day == 18
    assert bl.parse_age(None, None, NOW) is None
    assert bl.norm_url("https://www.linkedin.com/posts/abc_123/?utm_source=x#c") == "https://linkedin.com/posts/abc_123"
    assert bl.norm_url("https://ae.linkedin.com/posts/abc") == "https://linkedin.com/posts/abc"
    assert bl.norm_url("https://old.reddit.com/r/dubai/comments/1/x/") == "https://reddit.com/r/dubai/comments/1/x"
    assert bl.platform_of("https://www.quora.com/How") == "Quora"
    assert bl.platform_of("https://www.reddit.com/r/dubai/comments/1/x/") == "Reddit r/dubai"


def test_candidates_fresh_relevant_unseen(conf):
    raw = [
        cand("https://www.linkedin.com/posts/a", "Free zone or mainland for a Dubai trading company?"),
        cand("https://www.linkedin.com/posts/old", "Free zone or mainland for a Dubai company?", days=12),
        cand("https://www.linkedin.com/posts/seen", "How do I register for UAE corporate tax?"),
        cand("https://www.linkedin.com/posts/a?x=1", "Free zone or mainland for a Dubai trading company?"),  # same post
        cand("https://www.quora.com/cats", "Why do cats purr?"),
        cand("https://www.reddit.com/r/expats/comments/1/x", "Company setup advice for Portugal?", platform="Reddit r/expats", via="reddit"),
        cand("https://www.reddit.com/r/dubai/comments/2/x", "Golden visa as an investor - how long did it take?", platform="Reddit r/dubai", via="reddit"),
        cand("https://shortlist.ae/guides/x/", "Free zone or mainland in Dubai?"),
    ]
    got = [c["key"] for c in bl.candidates(raw, conf, {"https://linkedin.com/posts/seen": "2026-12-20"}, NOW)]
    assert got[0] == "https://linkedin.com/posts/a" and len(got) == 2
    assert "https://reddit.com/r/dubai/comments/2/x" in got  # r/dubai is about the UAE even without a place word


def test_journo_needs_a_request(conf):
    raw = [cand("https://x.com/j/status/1", "#journorequest Looking for a UAE expert on family succession and DIFC wills, deadline Friday", kind="journo"),
           cand("https://x.com/j/status/2", "Our UAE corporate tax webinar is on Friday", kind="journo")]
    got = bl.candidates(raw, conf, {}, NOW)
    assert [c["url"] for c in got] == ["https://x.com/j/status/1"]


def test_finish_one_link_no_invented_links():
    pages = [{"path": "/guides/mainland-or-free-zone/", "title": "Mainland or free zone", "description": ""}]
    cands = [dict(cand("https://www.linkedin.com/posts/a", "Free zone or mainland?"), key="k0"),
             dict(cand("https://www.reddit.com/r/dubai/comments/2/x", "Free zone?", platform="Reddit r/dubai"), key="k1"),
             dict(cand("https://www.quora.com/q", "Mainland?"), key="k2")]
    words = "It depends on who your customers are and where you will trade from day one in the UAE. " * 3
    items = [{"id": 0, "use": True, "why": "open question", "draft": words + " See https://evil.example.com/x and shortlist.ae/a",
              "guide": "/guides/mainland-or-free-zone/"},
             {"id": 1, "use": True, "why": "r/dubai", "draft": words, "guide": "/guides/mainland-or-free-zone/"},
             {"id": 2, "use": True, "why": "made-up page", "draft": words, "guide": "/guides/not-a-page/"},
             {"id": 2, "use": True, "why": "twice", "draft": words},
             {"id": 9, "use": True, "why": "no such id", "draft": words}]
    out = bl.finish(items, cands, pages, "question", 5, "https://shortlist.ae", {"name": "Sara Fahad", "role": "Director"})
    assert len(out) == 3
    assert "evil.example.com" not in out[0]["draft"] and out[0]["draft"].count("http") == 1
    assert out[0]["draft"].endswith("More detail: https://shortlist.ae/guides/mainland-or-free-zone/")
    assert "http" not in out[1]["draft"] and out[1]["guide"] == ""  # Reddit: no link
    assert out[2]["guide"] == ""  # a page that does not exist is never linked
    assert len(bl.finish(items, cands, pages, "question", 1, "https://shortlist.ae", {"name": "S", "role": "D"})) == 1


def test_journo_quote_signed_by_sara():
    cands = [dict(cand("https://x.com/j/status/1", "#journorequest UAE succession", kind="journo"), key="k")]
    words = "Families in the UAE often leave succession too late, and a registered will is the simplest first step. " * 2
    out = bl.finish([{"id": 0, "use": True, "why": "fits", "draft": words, "deadline": "Friday 5pm UK", "guide": ""}], cands, [],
                    "journo", 2, "https://shortlist.ae", {"name": "Sara Fahad", "role": "Director"})
    assert out[0]["draft"].endswith("Sara Fahad, Director, Shortlist Consultancy (Dubai) - shortlist.ae")
    e = bl.card_embed(out[0])
    assert e["title"].startswith("📰") and any(f["name"] == "Deadline" and "Friday" in f["value"] for f in e["fields"])
    assert "before the deadline" in e["footer"]["text"]


def test_card_buttons(monkeypatch):
    monkeypatch.setenv("CHANNEL", "shortlist")
    d = {"url": "https://www.linkedin.com/posts/a", "kind": "question"}
    b = bl.buttons(d)
    assert [x.get("custom_id") for x in b] == ["blcopy", None, "blok", "blskip"]
    assert b[1]["style"] == 5 and b[1]["url"] == d["url"]


def test_site_pages_skip_when_halted(monkeypatch):
    monkeypatch.setenv("CHANNEL", "shortlist")
    p = profile.load("shortlist")
    pages = bl.site_pages(p)
    assert any(g["path"].startswith("/guides/") for g in pages) and all(g["path"].endswith("/") for g in pages)
    assert bl.site_pages({**p, "site_halted": True}) == []


def test_dry_run_posts_nothing_and_keeps_seen(monkeypatch, tmp_path):
    monkeypatch.setenv("CHANNEL", "shortlist")
    monkeypatch.chdir(tmp_path)
    seen = tmp_path / "seen.json"
    monkeypatch.setattr(bl, "seen_file", lambda p=None: seen)
    real_cfg = bl.cfg
    monkeypatch.setattr(bl, "cfg", lambda p=None: {**real_cfg(p), "enabled": True})  # parked since decision 262; the code still works
    monkeypatch.setattr(bl, "from_brave", lambda qs, kind, now: [cand("https://www.linkedin.com/posts/a", "Free zone or mainland for a Dubai company?", kind=kind)] if kind == "question" else [])
    monkeypatch.setattr(bl, "from_reddit", lambda subs, now: [])
    monkeypatch.setattr(bl, "from_bluesky", lambda qs, kind, now, age=7: [])
    monkeypatch.setattr(bl, "draft", lambda cands, pages, kind, cap, p, *a: [] if kind == "journo" else [
        {"kind": "question", "url": c["url"], "key": c["key"], "platform": "LinkedIn", "title": c["title"], "date": "2026-12-20",
         "question": c["title"], "why": "x", "draft": "answer", "guide": "", "deadline": "", "outlet": ""} for c in cands])
    posted = []
    monkeypatch.setattr(bl, "post_cards", lambda drafts, counts: posted.append(drafts))
    assert bl.run(dry=True) == 0
    assert posted == [] and not seen.exists()
    assert json.loads((tmp_path / "work" / "backlinks.json").read_text())[0]["url"] == "https://www.linkedin.com/posts/a"
    assert bl.run(dry=False) == 0
    assert len(posted) == 1 and "https://linkedin.com/posts/a" in json.loads(seen.read_text())


def test_seen_file_path_and_pruning(tmp_path):
    assert bl.seen_file({"id": "shortlist"}).as_posix().endswith("data/shortlist/backlinks_seen.json")
    f = tmp_path / "s.json"
    bl.save_seen(f, {"https://a": "2026-01-01", "https://b": "2026-12-20"}, NOW)
    assert json.loads(f.read_text()) == {"https://b": "2026-12-20"}
    assert os.path.exists(f)


def test_posts_claude_finds_are_checked(monkeypatch):
    monkeypatch.setenv("CHANNEL", "shortlist")
    from pipeline import claude_cli
    words = "Register on EmaraTax within the deadline your licence date sets, then keep the TRN on every invoice. " * 2
    asked = {}

    def fake(role, task, schema, **kw):
        asked["task"] = task
        return {"items": [], "extra": [
            {"url": "https://www.reddit.com/r/UAE/comments/9/ct/", "posted": "2026-12-19", "title": "Corporate tax registration?", "question": "q", "draft": words},
            {"url": "https://www.quora.com/old", "posted": "2026-11-01", "question": "q", "draft": words},       # too old
            {"url": "https://www.quora.com/nodate", "posted": "", "question": "q", "draft": words},              # no date
            {"url": "https://www.linkedin.com/posts/seen/", "posted": "2026-12-20", "question": "q", "draft": words},  # seen
            {"url": "https://shortlist.ae/guides/x/", "posted": "2026-12-20", "question": "q", "draft": words}]}
    monkeypatch.setattr(claude_cli, "run_agent", fake)
    out = bl.draft([], [], "question", 5, profile.load("shortlist"), {"https://linkedin.com/posts/seen": "2026-12-01"}, NOW)
    assert [d["url"] for d in out] == ["https://www.reddit.com/r/UAE/comments/9/ct/"]
    assert out[0]["platform"] == "Reddit r/UAE" and "http" not in out[0]["draft"]
    assert "FINDING MORE" in asked["task"] and "never open linkedin.com" in asked["task"]


def test_reddit_rss_fallback(monkeypatch):
    atom = b"""<?xml version="1.0"?><feed xmlns="http://www.w3.org/2005/Atom"><entry><title>Free zone or mainland?</title>
    <link href="https://www.reddit.com/r/dubai/comments/1/fz/"/><published>2026-12-20T10:00:00+00:00</published>
    <content>Starting a small trading company in Dubai</content></entry></feed>"""

    class R:
        def __init__(self, code, content=b""):
            self.status_code, self.content = code, content
    monkeypatch.setattr(bl.requests, "get", lambda url, **kw: R(403) if url.endswith("new.json") else R(200, atom))
    monkeypatch.setattr(bl.time, "sleep", lambda s: None)
    got = bl.from_reddit(["dubai"], NOW)
    assert got[0]["url"] == "https://www.reddit.com/r/dubai/comments/1/fz/" and got[0]["date"].day == 20


def test_bluesky_posts(monkeypatch):
    body = {"posts": [{"uri": "at://did:plc:x/app.bsky.feed.post/3abc", "author": {"handle": "jo.bsky.social"},
                       "record": {"text": "#journorequest Looking for UAE experts on family succession, deadline Tuesday", "createdAt": "2026-12-20T09:00:00Z"}}]}

    class R:
        status_code = 200

        def json(self):
            return body
    seen = {}
    monkeypatch.setattr(bl.requests, "get", lambda url, params=None, **kw: (seen.update(params), R())[1])
    monkeypatch.setattr(bl.time, "sleep", lambda s: None)
    got = bl.from_bluesky(["#journorequest"], "journo", NOW)
    assert got[0]["url"] == "https://bsky.app/profile/jo.bsky.social/post/3abc" and got[0]["platform"] == "Bluesky"
    assert seen["since"] == "2026-12-14T05:00:00Z" and seen["sort"] == "latest"
    assert bl.candidates(got, bl.cfg(profile.load("shortlist")), {}, NOW)[0]["kind"] == "journo"


def test_reddit_keys_optional(monkeypatch):
    monkeypatch.delenv("REDDIT_CLIENT_ID", raising=False)
    assert bl.reddit_token() == ""
