"""Functional fixes from the 21 Dec audit: topic log, publishing queue, articles, script card, workflows."""
from __future__ import annotations

import datetime as dt
import json
import subprocess
import sys
from pathlib import Path

import pytest
import yaml

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
import pipeline.article as A  # noqa: E402
import pipeline.publish as pub  # noqa: E402
import pipeline.topics as T  # noqa: E402

WF = ROOT / ".github" / "workflows"


class _R:
    def __init__(self, code, data=None, boom=False):
        self.status_code, self._d, self._boom = code, data, boom

    def json(self):
        if self._boom:
            raise ValueError("bad json")
        return self._d


# ------------------------------------------------------------------ topic log
@pytest.fixture
def topics(monkeypatch, tmp_path):
    monkeypatch.setattr(T, "WORK", tmp_path / "work")
    monkeypatch.setattr(T.time, "sleep", lambda s: None)
    monkeypatch.delenv("R2_ACCESS_KEY_ID", raising=False)
    remote = {"resp": _R(404)}
    monkeypatch.setattr(T.requests, "get", lambda url, **k: remote["resp"])
    return remote


def test_status_changes_in_one_job_accumulate(topics):
    """A slot batch of two reels: both are marked published (the second no longer reloads R2 and drops the first)."""
    topics["resp"] = _R(200, {"next": 103, "topics": [{"id": 101, "title": "a", "status": "made"}, {"id": 102, "title": "b", "status": "made"}]})
    T.set_status(101, "published", "r1")
    topics["resp"] = _R(200, {"next": 103, "topics": [{"id": 101, "title": "a", "status": "made"}, {"id": 102, "title": "b", "status": "made"}]})
    T.set_status(102, "published", "r2")
    reg = json.loads((T.WORK / "topics.json").read_text())
    assert [t["status"] for t in reg["topics"]] == ["published", "published"]


def test_failed_read_never_saves(topics):
    topics["resp"] = _R(500)
    T.set_status(101, "published", "r1")
    assert not (T.WORK / "topics.json").exists()
    cands = [{"title": "x"}]
    assert T.assign(cands, "9") == [{"title": "x"}]  # no number rather than a reused one
    assert not (T.WORK / "topics.json").exists()
    topics["resp"] = _R(200, boom=True)
    with pytest.raises(T.ReadError):
        T.fetch()


def test_missing_log_starts_at_101(topics):
    cands = T.assign([{"title": "x"}, {"title": "y"}], "9")
    assert [c["id"] for c in cands] == [101, 102]


def test_merge_keeps_every_topic_and_the_furthest_status():
    saved = {"next": 104, "topics": [{"id": 101, "title": "a", "status": "published", "runs": {"published": "p"}},
                                     {"id": 103, "title": "c", "status": "suggested", "scout_run": "8", "idx": 0}]}
    mine = {"next": 103, "topics": [{"id": 101, "title": "a", "status": "made", "runs": {"made": "m"}, "reel": "u"},
                                    {"id": 102, "title": "b", "status": "voiced"}]}
    reg = T.merge(mine, saved)
    by = {t["id"]: t for t in reg["topics"]}
    assert by[101]["status"] == "published" and by[101]["runs"] == {"made": "m", "published": "p"} and by[101]["reel"] == "u"
    assert set(by) == {101, 102, 103} and reg["next"] == 104


def test_merge_renumbers_a_number_two_jobs_gave_out():
    saved = {"next": 102, "topics": [{"id": 101, "title": "other job", "scout_run": "1", "idx": 0}]}
    mine = {"next": 102, "topics": [{"id": 101, "title": "mine", "scout_run": "2", "idx": 0}]}
    reg = T.merge(mine, saved)
    assert {t["id"]: t["title"] for t in reg["topics"]} == {101: "other job", 102: "mine"} and reg["next"] == 103


def test_upload_merges_and_refuses_after_failed_read(topics, monkeypatch):
    runs = []
    monkeypatch.setattr(T.subprocess, "run", lambda cmd, **k: runs.append(cmd) or subprocess.CompletedProcess(cmd, 0))
    T.save({"next": 102, "topics": [{"id": 101, "title": "mine", "status": "made"}]})
    topics["resp"] = _R(503)
    assert T.upload() == 1 and runs == []
    topics["resp"] = _R(200, {"next": 103, "topics": [{"id": 102, "title": "theirs", "status": "suggested"}]})
    assert T.upload() == 0 and runs
    reg = json.loads((T.WORK / "topics.json").read_text())
    assert [t["id"] for t in reg["topics"]] == [101, 102] and reg["next"] == 103


def test_local_copy_of_another_channel_is_ignored(topics):
    T.WORK.mkdir()
    (T.WORK / "topics.json").write_text(json.dumps({"state": "state/elsewhere", "next": 500, "topics": []}))
    assert T.load()["next"] == 101


# ------------------------------------------------------------------ publishing queue
def test_queue_empty_only_on_404(monkeypatch):
    monkeypatch.setattr(pub.time, "sleep", lambda s: None)
    seen = []
    monkeypatch.setattr(pub.requests, "get", lambda url, **k: seen.append(k.get("params")) or _R(404))
    assert pub.load_queue() == [] and "t" in seen[0]
    monkeypatch.setattr(pub.requests, "get", lambda url, **k: _R(500))
    with pytest.raises(pub.QueueError):
        pub.load_queue()
    monkeypatch.setattr(pub.requests, "get", lambda url, **k: _R(200, boom=True))
    with pytest.raises(pub.QueueError):
        pub.update_queue(lambda q: [])


def test_publish_now_takes_the_reel_off_the_queue(monkeypatch):
    q = {"q": [{"run": "5", "slot": "x"}, {"run": "6", "slot": "x"}]}
    monkeypatch.setattr(pub, "load_queue", lambda: [dict(i) for i in q["q"]])
    monkeypatch.setattr(pub, "save_queue", lambda new: q.update(q=new))
    pub.unqueue_published("5", [{"platform": "YouTube Shorts", "url": "u"}])
    assert [i["run"] for i in q["q"]] == ["6"]
    pub.unqueue_published("6", [{"platform": "YouTube Shorts", "error": "boom"}])  # failed everywhere: booking kept
    assert [i["run"] for i in q["q"]] == ["6"]


# ------------------------------------------------------------------ articles
def test_free_slug():
    assert A.free_slug("a", ["b"]) == "a"
    assert A.free_slug("a", ["a", "a-2"]) == "a-3"


def test_slug_clash_never_overwrites_another_guide(tmp_path, monkeypatch):
    site = tmp_path / "site"
    (site / "src/content/guides").mkdir(parents=True)
    (site / "src/content/guides/golden-visa.md").write_text('---\ntitle: theirs\npublished: 2026-12-01\nreel: "T-7"\n---\nx')
    monkeypatch.setattr(A, "ROOT", tmp_path)
    (tmp_path / "profile.json").write_text('{\n  "caption": {\n    "site_links": {\n      "pages": [\n      ]\n    }\n  }\n}\n')
    monkeypatch.setattr(A.profile, "load", lambda *a, **k: {"dir": str(tmp_path), "article": {"enabled": True, "site_dir": "site"}})
    art = {"slug": "golden-visa", "topic_id": 9, "images": [],
           "markdown": "---\ntitle: mine\npublished: 2026-12-20\nimage:\n  src: /guides/golden-visa/a.webp\n---\nbody"}
    A.apply(art, tmp_path)
    assert "theirs" in (site / "src/content/guides/golden-visa.md").read_text()
    mine = (site / "src/content/guides/golden-visa-2.md").read_text()
    assert "published: 2026-12-20" in mine and "/guides/golden-visa-2/a.webp" in mine and art["slug"] == "golden-visa-2"


def test_guide_dates_use_the_channels_first_clock(monkeypatch):
    class _DT(dt.datetime):
        @classmethod
        def now(cls, tz=None):
            return dt.datetime(2026, 12, 20, 21, 30, tzinfo=dt.timezone.utc).astimezone(tz)  # 01:30 next day in Dubai
    monkeypatch.setattr(A.dt, "datetime", _DT)
    assert A.local_today({"clocks": [{"zone": "Asia/Dubai"}]}) == dt.date(2026, 12, 21)
    assert A.local_today({}) == dt.date(2026, 12, 21)  # Pakistan by default


# ------------------------------------------------------------------ script card
def _card(monkeypatch, s, problems):
    from pipeline import discord
    posts = []
    monkeypatch.setattr(discord, "post", lambda **kw: posts.append(kw))
    monkeypatch.setattr(discord.desk, "note", lambda *a, **k: None)
    discord.script(s, {"verdict": "pass"}, problems)
    return posts[-1]


def _script(**kw):
    return {"title": "T", "narration": "word " * 30, "beats": [{"shot": "photo", "text": "x"}], "sources": [], **kw}


def test_warning_line_survives_a_long_card(monkeypatch):
    p = _card(monkeypatch, _script(narration="long words " * 600), ["needs a second source"])
    d = p["embeds"][0]["description"]
    assert len(d) <= 4000 and d.endswith("⚠️ needs a second source")


def test_first_hook_option_can_be_picked_again(monkeypatch):
    p = _card(monkeypatch, _script(hook_options=["one", "two", "three"], hook="two"), [])
    ids = [b["custom_id"] for b in p["buttons"] if b["custom_id"].startswith("hookp|")]
    assert [i.split("|")[2] for i in ids] == ["0", "2"]


# ------------------------------------------------------------------ workflows
def test_publish_has_a_concurrency_group_per_channel_and_reel():
    d = yaml.safe_load((WF / "publish.yml").read_text())
    g = d["concurrency"]["group"]
    assert "inputs.channel" in g and "inputs.run_id" in g and "inputs.due" in g and d["concurrency"]["cancel-in-progress"] is False
    steps = {s.get("name", ""): s for s in d["jobs"]["publish"]["steps"]}
    art = next(s for n, s in steps.items() if n.startswith("Draft the website article"))
    li = next(s for n, s in steps.items() if n.startswith("LinkedIn pack"))
    assert "always()" in art["if"] and "always()" in li["if"]  # partly published reels get them too


def test_pushes_to_main_fail_loudly():
    art = (WF / "article.yml").read_text()
    assert "scripts/push-main.sh" in art and "for i in 1 2 3 4 5 6; do git fetch" not in art
    push = (ROOT / "scripts" / "push-main.sh").read_text()
    assert "git rebase --abort" in push and push.rstrip().endswith("exit 1")
    mk = (WF / "make-reel.yml").read_text()
    assert mk.count("NOT saved to main") + mk.count("NOT updated on main") == 3
    assert "work/desk_events.jsonl" in mk and "python pipeline/topics.py made" in mk


def test_topic_log_is_always_saved_through_the_merge():
    for f in WF.glob("*.yml"):
        assert "work/topics.json > /dev/null" not in f.read_text(), f"{f.name} uploads topics.json without the merge"


def test_push_main_aborts_a_failed_rebase_and_redoes_the_change(tmp_path):
    """Two jobs edit the same line of profile.json: the second's rebase fails, is aborted, the change is made again."""
    g = lambda *a, cwd: subprocess.run(["git", *a], cwd=cwd, check=True, capture_output=True, text=True)  # noqa: E731
    origin, a, b = tmp_path / "origin.git", tmp_path / "a", tmp_path / "b"
    subprocess.run(["git", "init", "-q", "--bare", "-b", "main", str(origin)], check=True)
    for d in (a, b):
        subprocess.run(["git", "clone", "-q", str(origin), str(d)], check=True, capture_output=True)
        g("config", "user.email", "t@t", cwd=d), g("config", "user.name", "t", cwd=d)
    (a / "f.txt").write_text("start\n")
    g("add", "f.txt", cwd=a), g("commit", "-qm", "init", cwd=a), g("push", "-q", "origin", "HEAD:main", cwd=a)
    g("pull", "-q", "origin", "main", cwd=b)
    (a / "f.txt").write_text("start\nA\n")
    g("commit", "-qam", "A", cwd=a), g("push", "-q", "origin", "HEAD:main", cwd=a)
    (b / "f.txt").write_text("start\nB\n")
    g("commit", "-qam", "B", cwd=b)
    r = subprocess.run([str(ROOT / "scripts" / "push-main.sh"), "B", "echo B >> f.txt", "f.txt"], cwd=b, capture_output=True, text=True)
    assert r.returncode == 0, r.stdout + r.stderr
    g("pull", "-q", "origin", "main", cwd=a)
    assert (a / "f.txt").read_text() == "start\nA\nB\n"
