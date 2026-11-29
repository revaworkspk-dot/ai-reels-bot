"""Topic log: permanent topic numbers (#T-101, #T-102...) and status across every scout, alert and reel.

Stored in R2 at state/topics.json (state/<channel>/topics.json for newer channels); each job loads it, updates it and writes work/topics.json, which the workflow
publishes back. Statuses: suggested -> scripted -> voiced -> made -> published.
"""
from __future__ import annotations

import json
import os
import time
from pathlib import Path

import requests

from pipeline import profile

MEDIA = os.environ.get("R2_PUBLIC_BASE", "https://media.reva-works.com")
URL = f"{MEDIA}/{profile.state_prefix()}/topics.json"
WORK = Path(__file__).resolve().parent.parent / "work"
ORDER = ["suggested", "scripted", "voiced", "made", "published"]


def load() -> dict:
    try:
        reg = requests.get(URL, timeout=15, params={"t": int(time.time())}).json()
        if isinstance(reg, dict) and "topics" in reg:
            return reg
    except Exception:  # noqa: BLE001
        pass
    return {"next": 101, "topics": []}


def save(reg: dict) -> None:
    reg["topics"] = reg["topics"][-1500:]
    WORK.mkdir(exist_ok=True)
    (WORK / "topics.json").write_text(json.dumps(reg, indent=1, ensure_ascii=False))


def assign(cands: list[dict], scout_run: str) -> list[dict]:
    """Give each new candidate a permanent number and record it as suggested."""
    reg = load()
    for i, c in enumerate(cands):
        c["id"] = reg["next"]
        reg["next"] += 1
        reg["topics"].append({"id": c["id"], "title": c["title"], "pillar": c.get("pillar"), "hook": c.get("hook"),
                              "signal": c.get("signal", ""), "scout_run": scout_run, "idx": i, "status": "suggested",
                              "runs": {}, "at": int(time.time())})
    save(reg)
    return cands


def set_status(topic_id, status: str, run_id: str, **extra) -> None:
    if not topic_id:
        return
    reg = load()
    for t in reg["topics"]:
        if t["id"] == int(topic_id):
            if ORDER.index(status) >= ORDER.index(t.get("status", "suggested")):
                t["status"] = status
            t.setdefault("runs", {})[status] = run_id
            t.update(extra)
            break
    save(reg)


def label(c: dict) -> str:
    return f"#T-{c['id']}" if c.get("id") else ""
