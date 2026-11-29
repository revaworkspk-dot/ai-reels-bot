"""Breaking-news watcher: every few hours, alert Discord when a story in the channel's niche spikes. No Claude, no credits.

Alerts reuse the topic-pick flow: candidates are saved as scout.json for this run, so the "Make reel" buttons
start a script exactly like a normal topic pick. Already-alerted URLs are remembered in R2 (state/breaking_seen.json).
"""
from __future__ import annotations

import json
import os
import sys
from pathlib import Path

import requests

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from pipeline import discord, trends  # noqa: E402
from pipeline import topics as T  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
STATE_URL = f"{discord.STATE}/breaking_seen.json"
_CFG = discord.PROFILE["scout"].get("breaking") or {}
MAX_ALERTS = _CFG.get("max_alerts", 3)
PILLAR = _CFG.get("pillar") or discord.PROFILE.get("default_pillar") or next(iter(discord.PROFILE["pillars"]))
LABEL = {"hn": "Hacker News", "paper": "Viral research paper", "github": "Exploding GitHub repo", "model": "Trending model",
         "rss": "Breaking news"}


def main() -> int:
    try:
        seen = set(requests.get(STATE_URL, timeout=15).json())
    except Exception:  # noqa: BLE001
        seen = set()
    hot = [it for it in trends.spikes() if it["url"] not in seen]
    hot.sort(key=lambda it: (it["src"] != "hn", -it["value"]))
    hot = hot[:MAX_ALERTS]
    print(f"breaking: {len(hot)} new spikes")
    if not hot:
        return 0
    cands = [{
        "title": it["title"][:120],
        "pillar": PILLAR,
        "hook": it["title"][:100],
        "why_now": f"Breaking: {LABEL.get(it['src'], it['src'])}",
        "angle": "Breaking story - move fast, verify with mainstream/primary sources before stating anything as fact.",
        "signal": it["line"].split(":")[0],
        "sources": [{"title": LABEL.get(it["src"], it["src"]), "url": it["url"]}],
        "score": 0,
    } for it in hot]
    T.assign(cands, discord.run_id())
    work = ROOT / "work"
    work.mkdir(exist_ok=True)
    (work / "scout.json").write_text(json.dumps(cands, indent=2))
    (work / "breaking_seen.json").write_text(json.dumps(sorted(seen | {it["url"] for it in hot})[-500:]))
    discord.breaking(cands)
    return 0


if __name__ == "__main__":
    sys.exit(main())
