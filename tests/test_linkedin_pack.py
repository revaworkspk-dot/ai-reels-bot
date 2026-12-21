"""LinkedIn pack (decision 262): business reels only, no links in the post, guide link tagged for LinkedIn, card buttons,
once per reel, and publish.py asks for a pack after a publish that did not fail."""
import json

import pytest

from pipeline import linkedin_pack as lp
from pipeline import profile


@pytest.fixture(autouse=True)
def shortlist(monkeypatch):
    monkeypatch.setenv("CHANNEL", "shortlist")


def test_profile_and_prompt():
    p = profile.load("shortlist")
    assert lp.cfg(p)["enabled"] is True
    assert p["claude_models"]["linkedin"] and p["claude_effort"]["linkedin"]
    assert profile.role_prompt("linkedin", p).startswith("# Role: LinkedIn editor")


def test_guide_link_tagged_and_none_when_halted():
    p = profile.load("shortlist")
    s = {"title": "UAE corporate tax registration deadline", "lesson": "register on emaratax", "topic_id": 150}
    u = lp.guide_url(p, s)
    assert u.startswith("https://shortlist.ae/") and "utm_source=linkedin" in u and "utm_campaign=T-150" in u
    assert lp.guide_url({**p, "site_halted": True}, s) == ""


def test_finish_strips_links_and_keeps_three_tags():
    words = "UAE companies must register for corporate tax by the date their licence sets, or face a fine. " * 4
    out = lp.finish({"fit": True, "why": "tax", "post": words + "\nSee https://instagram.com/reel/x and shortlist.ae/g #Old",
                     "hashtags": ["UAE Tax", "#CorporateTax", "uaetax", "Dubai", "Extra"]})
    assert "http" not in out["post"] and "instagram" not in out["post"] and "shortlist.ae" not in out["post"]
    assert out["post"].endswith("#UAETax #CorporateTax #Dubai")
    assert lp.finish({"fit": False, "why": "tourism", "post": words}) is None
    assert lp.finish({"fit": True, "why": "x", "post": "too short"}) is None


def test_card_buttons_and_desk(monkeypatch):
    from pipeline import desk, discord
    posted, noted = [], []
    monkeypatch.setattr(discord, "post", lambda **kw: posted.append(kw))
    monkeypatch.setattr(desk, "note", lambda stage, **kw: noted.append((stage, kw)))
    pack = {"post": "The post", "comment": lp.comment_text("https://shortlist.ae/guides/x/?utm_source=linkedin"),
            "video": "https://media.reva-works.com/reels/shortlist/7/reel.mp4", "guide": "https://shortlist.ae/guides/x/"}
    lp.card("7", "Title", pack)
    e, b = posted[0]["embeds"][0], posted[0]["buttons"]
    assert e["description"] == "The post" and e["fields"][0]["name"] == "First comment"
    assert [x.get("custom_id") for x in b] == ["blcopy", "licom", None, "blok"] and b[2]["url"].endswith("reel.mp4")
    assert noted[0][0] == "linkedin" and noted[0][1]["reel"] == "7"


def test_make_once_per_reel_and_not_fit(monkeypatch, tmp_path):
    from pipeline import claude_cli
    monkeypatch.chdir(tmp_path)
    monkeypatch.setattr(lp, "already", lambda run, p: True)
    called = []
    monkeypatch.setattr(claude_cli, "run_agent", lambda *a, **k: called.append(1) or {})
    assert lp.make("5") == 0 and called == []

    class R:
        def json(self):
            return {"title": "Dubai beaches", "topic_id": 9}
    monkeypatch.setattr(lp, "already", lambda run, p: False)
    monkeypatch.setattr(lp.requests, "get", lambda *a, **k: R())
    monkeypatch.setattr(claude_cli, "run_agent", lambda *a, **k: {"fit": False, "why": "tourism"})
    cards = []
    monkeypatch.setattr(lp, "card", lambda *a: cards.append(a))
    assert lp.make("5") == 0 and cards == []
    saved = json.loads((tmp_path / "work/linkedin/pack.json").read_text())
    assert saved["fit"] is False and saved["why"] == "tourism"  # saved, so it is not asked again


def test_workflows_wired():
    from pathlib import Path
    root = Path(__file__).resolve().parent.parent
    pub = (root / ".github/workflows/publish.yml").read_text()
    assert "linkedin-pack.yml" in pub and "linkedin_runs.txt" in pub
    assert "linkedin_runs.txt" in (root / "pipeline/publish.py").read_text()


def test_english_or_roman_urdu():
    assert lp.is_english("[serious] A US LLC with one foreign owner must file Form 5472 every year, even with zero income.")
    assert not lp.is_english("[serious] Dubai mein company banane ke liye aap ko pehle licence lena hota hai, aur yeh sirf ek din ka kaam nahi.")
    assert not lp.is_english("")
