"""Topic log: permanent topic numbers (#T-101, #T-102...) and status across every scout, alert and reel.

Stored in R2 at state/topics.json (state/<channel>/topics.json for newer channels); each job loads it, updates it and writes work/topics.json, which the workflow
publishes back with `python pipeline/topics.py upload` (re-reads R2 and merges first). Statuses: suggested -> scripted -> voiced -> made -> published.

Audit 21 Dec: a job keeps working on its own work/topics.json (several reels in one slot batch all keep their status),
the upload merges with what other jobs saved meanwhile (no lost entries, no reused #T numbers), and a failed read
never leads to a save (a hiccup must not wipe the log).
"""
from __future__ import annotations

import json
import os
import subprocess
import sys
import time
from pathlib import Path

import requests

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from pipeline import profile  # noqa: E402

MEDIA = os.environ.get("R2_PUBLIC_BASE", "https://media.reva-works.com")
URL = f"{MEDIA}/{profile.state_prefix()}/topics.json"
WORK = Path(__file__).resolve().parent.parent / "work"
ORDER = ["suggested", "scripted", "voiced", "made", "published"]
KEEP = 1500


class ReadError(RuntimeError):
    """The topic log could not be read (not a plain 'there is no log yet')."""


def _state() -> str:
    return profile.state_prefix()


def fetch() -> dict | None:
    """The log as saved in R2, None when there is none yet (404). Raises ReadError on anything else."""
    err = ""
    for k in range(3):
        try:
            r = requests.get(URL, timeout=15, params={"t": int(time.time())})
            if r.status_code == 404:
                return None
            if r.status_code == 200:
                reg = r.json()
                if isinstance(reg, dict) and isinstance(reg.get("topics"), list):
                    return reg
                err = "not a topic log"
            else:
                err = f"HTTP {r.status_code}"
        except Exception as e:  # noqa: BLE001
            err = str(e)[:200]
        if k < 2:
            time.sleep(2 * (k + 1))
    raise ReadError(f"topic log unreadable: {err}")


def _local() -> dict | None:
    """This job's own copy (work/topics.json), when it belongs to this channel."""
    f = WORK / "topics.json"
    if not f.exists():
        return None
    try:
        reg = json.loads(f.read_text())
    except ValueError:
        return None
    if isinstance(reg, dict) and isinstance(reg.get("topics"), list) and reg.get("state", _state()) == _state():
        return reg
    return None


def load() -> dict:
    """This job's copy if it has one, else the saved log. Raises ReadError when the saved log can't be read."""
    return _local() or fetch() or {"next": 101, "topics": []}


def save(reg: dict) -> None:
    reg["topics"] = reg["topics"][-KEEP:]
    reg["state"] = _state()
    WORK.mkdir(exist_ok=True)
    (WORK / "topics.json").write_text(json.dumps(reg, indent=1, ensure_ascii=False))


def _rank(t: dict) -> int:
    s = t.get("status", "suggested")
    return ORDER.index(s) if s in ORDER else 0


def _same(a: dict, b: dict) -> bool:
    return a.get("title") == b.get("title") or (a.get("scout_run"), a.get("idx")) == (b.get("scout_run"), b.get("idx"))


def merge(mine: dict, saved: dict | None) -> dict:
    """mine (this job) + saved (what other jobs wrote since): every topic kept, the furthest status wins, runs merged.
    Two jobs that gave the same number to different topics: the saved one keeps it, this job's gets a new number."""
    if not saved:
        return mine
    by_id = {t["id"]: dict(t) for t in saved.get("topics", []) if isinstance(t, dict) and "id" in t}
    nxt = max(int(mine.get("next", 101)), int(saved.get("next", 101)),
              max([t["id"] for t in mine.get("topics", [])] + list(by_id) + [100]) + 1)
    for t in mine.get("topics", []):
        o = by_id.get(t["id"])
        if o is None:
            by_id[t["id"]] = dict(t)
        elif _same(o, t):
            hi, lo = (t, o) if _rank(t) >= _rank(o) else (o, t)
            by_id[t["id"]] = {**lo, **hi, "runs": {**(lo.get("runs") or {}), **(hi.get("runs") or {})}}
        else:
            print(f"topic log: #T-{t['id']} was given to two topics at once; '{t.get('title')}' is now #T-{nxt}")
            by_id[nxt] = {**t, "id": nxt}
            nxt += 1
    return {**saved, **{k: v for k, v in mine.items() if k not in ("topics", "next")},
            "next": nxt, "topics": sorted(by_id.values(), key=lambda t: t["id"])[-KEEP:]}


def upload() -> int:
    """Re-read R2, merge this job's work/topics.json into it and save it back. Nothing is saved if R2 can't be read."""
    mine = _local()
    if mine is None:
        print("no topic log changes in this job")
        return 0
    try:
        saved = fetch()
    except ReadError as e:
        print(f"::warning::{e} - not saved, so nothing is overwritten")
        return 1
    reg = merge(mine, saved)
    save(reg)
    r = subprocess.run(["scripts/publish-to-r2.sh", _state(), str(WORK / "topics.json")], check=False,
                       stdout=subprocess.DEVNULL, env={**os.environ, "R2_NO_STAMP": "1", "GITHUB_STEP_SUMMARY": "/dev/null"},
                       cwd=WORK.parent)
    return r.returncode


def assign(cands: list[dict], scout_run: str) -> list[dict]:
    """Give each new candidate a permanent number and record it as suggested. The numbers are saved to R2 straight
    away (merged), so a job starting a minute later does not hand out the same ones. When the log can't be read, the
    candidates get no number this time (never a reused one)."""
    try:
        reg = load()
    except ReadError as e:
        print(f"::warning::{e} - these topics get no #T number")
        return cands
    for i, c in enumerate(cands):
        c["id"] = reg["next"]
        reg["next"] += 1
        reg["topics"].append({"id": c["id"], "title": c["title"], "pillar": c.get("pillar"), "hook": c.get("hook"),
                              "signal": c.get("signal", ""), "scout_run": scout_run, "idx": i, "status": "suggested",
                              "runs": {}, "at": int(time.time())})
    save(reg)
    if os.environ.get("R2_ACCESS_KEY_ID"):
        upload()
        reg = _local() or reg  # a clash with another job's numbers renumbered ours: the cards show the saved numbers
        ids = {(t.get("scout_run"), t.get("idx")): t["id"] for t in reg["topics"]}
        for i, c in enumerate(cands):
            c["id"] = ids.get((scout_run, i), c["id"])
    return cands


def set_status(topic_id, status: str, run_id: str, **extra) -> None:
    if not topic_id:
        return
    try:
        reg = load()
    except ReadError as e:
        print(f"::warning::{e} - #T-{topic_id} not marked {status}")
        return
    for t in reg["topics"]:
        if t["id"] == int(topic_id):
            if ORDER.index(status) >= _rank(t):
                t["status"] = status
            t.setdefault("runs", {})[status] = run_id
            t.update(extra)
            break
    save(reg)


def label(c: dict) -> str:
    return f"#T-{c['id']}" if c.get("id") else ""


def mark_made() -> None:
    """After a render: the topic's made run and reel link point at THIS run's video (storyboard reels render in a
    later run than the one that made the pictures; a /fix makes a newer video)."""
    from pipeline import discord
    s = json.loads((WORK / "script.json").read_text()) if (WORK / "script.json").exists() else {}
    set_status(s.get("topic_id"), "made", discord.run_id(), reel=discord.media_url("reel.mp4"))


if __name__ == "__main__":
    cmd = sys.argv[1] if len(sys.argv) > 1 else ""
    if cmd == "upload":
        sys.exit(upload())
    if cmd == "made":
        mark_made()
        sys.exit(0)
    sys.exit("usage: python pipeline/topics.py upload | made")
