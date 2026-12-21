"""Exact-time publishing (decision 210): booking, the 5-minute timer, claims, day-before notes, cancel."""
from __future__ import annotations

import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
import pipeline.publish as pub  # noqa: E402
import pipeline.schedule as S  # noqa: E402

DXB = {"clocks": [{"zone": "Asia/Dubai", "label": "Dubai"}, {"zone": "Asia/Karachi", "label": "PK"}]}
T0 = 1773505800  # Sat 14 Mar 2026, 16:30 UTC = 8:30 PM Dubai


def test_fmt_shows_both_clocks_and_the_other_day():
    assert S.fmt(T0, DXB) == "Sat 14 Mar 2026, 8:30 PM Dubai · 9:30 PM PK"
    late = T0 + 3 * 3600 + 30 * 60  # midnight in Dubai: the PK clock is already 1 AM
    assert S.fmt(late, DXB) == "Sun 15 Mar 2026, 12 AM Dubai · 1 AM PK"
    assert S.fmt(T0 - 3600 * 4 - 1800, DXB).endswith("4 PM Dubai · 5 PM PK")


def test_parse_when_limits():
    assert S.parse_when(f"at:{T0}", now=T0 - 3600) == T0
    for bad, now in ((f"at:{T0}", T0 - 60), (f"at:{T0}", T0 - 367 * 86400), ("at:x", 0), ("tomorrow", 0)):
        with pytest.raises(ValueError):
            S.parse_when(bad, now=now)


def test_due_takes_the_next_five_minutes_and_respects_claims():
    q = [{"run": "1", "at": T0}, {"run": "2", "at": T0 + 240}, {"run": "3", "at": T0 + 600}, {"run": "4", "slot": "uae_lunch"},
         {"run": "5", "at": T0 - 60, "fired": T0 - 300}, {"run": "6", "at": T0 - 4 * 3600, "fired": T0 - S.CLAIM - 60},
         {"run": "7", "at": T0 - 3600, "fired": T0 - 2000}]
    # 5 claimed 5 min ago; 7 claimed 33 min ago (a queued "Publish reel" job may still be waiting); 6's claim ran out (job died)
    assert [i["run"] for i in S.due(q, now=T0)] == ["1", "2", "6"]
    assert S.CLAIM > 45 * 60 + 30 * 60  # longer than the timer's limit plus a publish job's limit


def test_reminder_only_for_reels_booked_well_ahead():
    q = [{"run": "1", "at": T0 + 20 * 3600, "added": T0 - 10 * 86400}, {"run": "2", "at": T0 + 20 * 3600, "added": T0 - 3600},
         {"run": "3", "at": T0 + 20 * 3600, "added": T0 - 9 * 86400, "reminded": 1}, {"run": "4", "at": T0 + 2 * 86400, "added": 0}]
    assert [i["run"] for i in S.to_remind(q, now=T0)] == ["1"]


@pytest.fixture
def world(monkeypatch, tmp_path):
    posts, queue, published = [], {"q": []}, []
    monkeypatch.setattr(pub, "OUT", tmp_path / "publish-out")
    monkeypatch.setattr(pub, "PROFILE", {**pub.PROFILE, **DXB})
    monkeypatch.setattr(pub, "SLOTS", {"uae_lunch": "UAE lunch"})
    monkeypatch.setattr(pub.discord, "post", lambda **kw: posts.append(kw))
    monkeypatch.setattr(pub.desk, "note", lambda *a, **k: posts.append({"desk": (a, k)}))
    monkeypatch.setattr(pub, "reel_meta", lambda run: {"title": f"Reel {run}"})
    monkeypatch.setattr(pub, "load_queue", lambda: [dict(i) for i in queue["q"]])
    monkeypatch.setattr(pub, "save_queue", lambda q: queue.__setitem__("q", q))
    monkeypatch.setattr(pub, "publish_now", lambda run: published.append(run) or [{"platform": "x", "url": "u"}])
    return posts, queue, published


def test_book_exact_time_posts_both_clocks_with_move_and_cancel(world, monkeypatch):
    posts, queue, _ = world
    monkeypatch.setattr(S.time, "time", lambda: T0 - 86400)
    monkeypatch.setattr(sys, "argv", ["x", "--run", "9", "--when", f"at:{T0}"])
    assert pub.main() == 0
    assert queue["q"][0]["at"] == T0 and queue["q"][0]["title"] == "Reel 9"
    msg = [p for p in posts if "content" in p][-1]
    assert "Sat 14 Mar 2026, 8:30 PM Dubai · 9:30 PM PK" in msg["content"]
    assert [b["custom_id"] for b in msg["buttons"]] == ["sched|9", "unsched|9"]
    # moving = booking again: one entry per reel
    monkeypatch.setattr(sys, "argv", ["x", "--run", "9", "--when", f"at:{T0 + 3600}"])
    pub.main()
    assert [(i["run"], i["at"]) for i in queue["q"]] == [("9", T0 + 3600)]


def test_book_in_the_past_is_refused(world, monkeypatch):
    posts, queue, _ = world
    monkeypatch.setattr(sys, "argv", ["x", "--run", "9", "--when", "at:1000"])
    assert pub.main() == 1 and queue["q"] == [] and "Not booked" in posts[-1]["content"]


def test_tick_publishes_due_and_claims(world, monkeypatch):
    posts, queue, published = world
    queue["q"] = [{"run": "1", "at": T0 - 120, "added": 0}, {"run": "2", "at": T0 + 3600, "added": 0}, {"run": "3", "slot": "uae_lunch"}]
    monkeypatch.setattr(pub.time, "time", lambda: T0)
    monkeypatch.setattr(sys, "argv", ["x", "--tick"])
    assert pub.main() == 0 and published == ["1"]
    assert [i["run"] for i in queue["q"]] == ["2", "3"]


def test_tick_no_publish_claims_then_due_at_publishes(world, monkeypatch, capsys):
    _, queue, published = world
    queue["q"] = [{"run": "1", "at": T0 + 100, "added": 0}]
    monkeypatch.setattr(pub.time, "time", lambda: T0)
    monkeypatch.setattr(sys, "argv", ["x", "--tick", "--no-publish"])
    pub.main()
    assert capsys.readouterr().out.strip().splitlines()[-1] == "1" and queue["q"][0]["fired"] == T0 and not published
    pub.main()  # the next timer run leaves the claimed reel alone
    assert capsys.readouterr().out.strip().splitlines()[-1] == "0"
    monkeypatch.setattr(sys, "argv", ["x", "--due", "at"])
    pub.main()
    assert published == ["1"] and queue["q"] == []


def test_tick_sends_day_before_note_once(world, monkeypatch):
    posts, queue, published = world
    queue["q"] = [{"run": "1", "at": T0 + 10 * 3600, "added": T0 - 30 * 86400, "title": "Golden visa"}]
    monkeypatch.setattr(pub.time, "time", lambda: T0)
    monkeypatch.setattr(sys, "argv", ["x", "--tick"])
    pub.main()
    pub.main()
    notes = [p for p in posts if "Tomorrow" in p.get("content", "")]
    assert len(notes) == 1 and "Golden visa" in notes[0]["content"] and not published


def test_cancel_names_the_time(world, monkeypatch):
    posts, queue, _ = world
    queue["q"] = [{"run": "1", "at": T0, "title": "Golden visa"}, {"run": "2", "slot": "uae_lunch"}]
    monkeypatch.setattr(sys, "argv", ["x", "--cancel", "1"])
    pub.main()
    assert queue["q"] == [{"run": "2", "slot": "uae_lunch"}]
    msg = [p for p in posts if "content" in p][-1]["content"]
    assert "Golden visa (Sat 14 Mar 2026, 8:30 PM Dubai · 9:30 PM PK)" in msg


def test_timer_workflow_runs_every_five_minutes():
    import yaml
    d = yaml.safe_load((ROOT / ".github/workflows/publish-timer.yml").read_text())
    assert d[True]["schedule"][0]["cron"] == "*/5 * * * *"
