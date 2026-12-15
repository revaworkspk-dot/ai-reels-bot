"""Publishing reports failures honestly: ❌ / ⚠️ titles, plain reasons, a retry that skips platforms already live."""
from __future__ import annotations

import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
import pipeline.publish as pub  # noqa: E402


class _Resp:
    def __init__(self, code, data):
        self.status_code, self._d = code, data

    def json(self):
        return self._d


@pytest.fixture
def world(monkeypatch, tmp_path):
    posts, uploads = [], []
    monkeypatch.chdir(tmp_path)
    monkeypatch.setattr(pub, "OUT", tmp_path / "publish-out")
    monkeypatch.setattr(pub, "PROFILE", {**pub.PROFILE, "publish": {"platforms": ["youtube", "instagram", "facebook"]}})
    monkeypatch.setattr(pub, "reel_meta", lambda run: {"title": "T", "topic_id": None})
    monkeypatch.setattr(pub.discord, "post", lambda **kw: posts.append(kw))
    monkeypatch.setattr(pub.subprocess, "run", lambda *a, **k: uploads.append(a[0]))
    monkeypatch.setattr(pub.T, "set_status", lambda *a, **k: None)
    state = {"prev": None}
    monkeypatch.setattr(pub.requests, "get", lambda url, **k: _Resp(200, state["prev"]) if state["prev"] else _Resp(404, {}))
    return posts, uploads, state


def _platforms(monkeypatch, yt=None, ig=None, fb=None):
    def mk(name, v):
        def fn(meta):
            if isinstance(v, Exception):
                raise v
            return v and {"platform": name, "id": "1", "url": f"https://{name}/1"}
        return fn
    monkeypatch.setattr(pub, "youtube", mk("YouTube Shorts", yt))
    monkeypatch.setattr(pub, "instagram", mk("Instagram Reels", ig))
    monkeypatch.setattr(pub, "facebook", mk("Facebook Reels", fb))


def test_all_failed_is_red_with_retry(world, monkeypatch):
    posts, _, _ = world
    _platforms(monkeypatch, yt=None, ig=pub.PublishError('Meta x 400: {"error": {"code": 190}}'), fb=pub.PublishError("Facebook upload 500: boom"))
    res = pub.publish_now("9")
    e = posts[-1]["embeds"][0]
    assert e["title"].startswith("❌ Not published") and e["color"] == pub.discord.RED
    assert "key was refused" in e["description"] and "➖ YouTube Shorts" in e["description"]
    assert posts[-1]["buttons"][0]["custom_id"] == "publish|9|now"
    assert any(r.get("error") for r in res)


def test_partial_is_amber_and_saved(world, monkeypatch):
    posts, uploads, _ = world
    _platforms(monkeypatch, yt=None, ig=True, fb=pub.PublishError("Facebook upload 500: boom"))
    pub.publish_now("9")
    assert posts[-1]["embeds"][0]["title"].startswith("⚠️ Partly published")
    assert uploads and uploads[-1][1].endswith("/9")


def test_retry_skips_platforms_already_live(world, monkeypatch):
    posts, _, state = world
    state["prev"] = {"results": [{"platform": "Instagram Reels", "url": "https://ig/1"}, {"platform": "Facebook Reels", "error": "x"}]}
    _platforms(monkeypatch, yt=None, ig=AssertionError("must not post twice"), fb=True)
    pub.publish_now("9")
    e = posts[-1]["embeds"][0]
    assert e["title"].startswith("🚀 Published") and "already posted earlier" in e["description"]
    assert "buttons" not in posts[-1] or not posts[-1]["buttons"]


def test_exit_code_red_on_failure(world, monkeypatch):
    _platforms(monkeypatch, ig=pub.PublishError("Instagram processing error: ERROR"))
    monkeypatch.setattr(sys, "argv", ["x", "--run", "9", "--when", "now"])
    assert pub.main() == 1


def test_enquiry_line_per_platform(monkeypatch):
    meta = {"caption": "Hook\n\n📱 Call us\n\n#tag", "topic_id": 123, "pillar": "setup_nuances"}
    monkeypatch.setattr(pub, "PROFILE", {"caption": {}})
    assert pub.caption_for(meta, "facebook") == meta["caption"]  # channels without the setting: unchanged
    monkeypatch.setattr(pub, "PROFILE", {"caption": {"footer": "📱 Call us", "enquiry": {
        "url": "https://f.example/1", "link_platforms": ["facebook"], "link_line": "Form: {link}", "bio_line": "Form: link in bio"}}})
    assert pub.caption_for(meta, "facebook") == (
        "Hook\n\nForm: https://f.example/1?utm_source=facebook&reel_id=T-123&pillar=setup_nuances\n\n📱 Call us\n\n#tag")
    assert pub.caption_for(meta, "instagram") == "Hook\n\nForm: link in bio\n\n📱 Call us\n\n#tag"
    assert pub.caption_for({"caption": "Hook"}, "facebook") == "Hook\n\nForm: https://f.example/1?utm_source=facebook"


def test_cancel_removes_queued_posts(world, monkeypatch):
    posts, _, _ = world
    saved = []
    monkeypatch.setattr(pub, "load_queue", lambda: [{"run": "1", "slot": list(pub.SLOTS)[0]}, {"run": "2", "slot": list(pub.SLOTS)[0]}])
    monkeypatch.setattr(pub, "save_queue", lambda q: saved.append(q))
    monkeypatch.setattr(sys, "argv", ["x", "--cancel", "1"])
    assert pub.main() == 0 and saved[-1] == [{"run": "2", "slot": list(pub.SLOTS)[0]}]
    monkeypatch.setattr(sys, "argv", ["x", "--cancel", "all"])
    assert pub.main() == 0 and saved[-1] == [] and "2 queued" in posts[-1]["content"]


def test_site_link_above_footer(monkeypatch):
    meta = {"caption": "Register for corporate tax in 3 months\n\n📱 Call us\n\n#tag", "topic_id": 5, "title": "Corporate tax registration"}
    monkeypatch.setattr(pub, "PROFILE", {"caption": {"footer": "📱 Call us", "site_links": {
        "base": "https://s.example", "default": "/guides/", "line": "Guide: {link}", "link_platforms": ["facebook"],
        "pages": [{"path": "/guides/ct/", "words": ["corporate tax"]}]}}})
    assert pub.caption_for(meta, "instagram") == "Register for corporate tax in 3 months\n\nGuide: s.example/guides/ct/\n\n📱 Call us\n\n#tag"
    assert "Guide: https://s.example/guides/ct/?utm_source=facebook&utm_medium=social&utm_campaign=T-5" in pub.caption_for(meta, "facebook")
