"""Weekly digest of recurring problems: reads the channel's lessons log (state/<ch>/lessons.jsonl - every reel's QA +
frame-review notes), asks Claude to group the last 7 days into the top recurring issues with a suggested permanent fix,
and posts it to the channel's Discord. Claude subscription only, no ElevenLabs credits.

  CHANNEL=<id> python pipeline/lessons_digest.py [--days 7]
"""
from __future__ import annotations

import argparse
import json
import sys
import time
from pathlib import Path

import requests

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from pipeline import discord, profile  # noqa: E402

SYSTEM = ("You review quality notes from an automated short-video pipeline. Group notes that describe the same kind of "
          "problem, count them, and propose one concrete permanent fix per group (a rule, a check or a template change). "
          "Plain language for a non-technical owner. Be specific; skip one-off notes unless serious.")
SCHEMA = {"type": "object", "properties": {"items": {"type": "array", "maxItems": 5, "items": {"type": "object", "properties": {
    "issue": {"type": "string", "description": "the recurring problem, max 15 words"},
    "count": {"type": "integer"}, "reels": {"type": "integer", "description": "how many different reels"},
    "fix": {"type": "string", "description": "suggested permanent fix, max 25 words"}},
    "required": ["issue", "count", "fix"]}}, "summary": {"type": "string", "description": "one sentence overall"}},
    "required": ["items", "summary"]}


def load(days: int) -> list[dict]:
    try:
        r = requests.get(f"{discord.STATE}/lessons.jsonl", timeout=20, params={"t": int(time.time())})
        rows = [json.loads(l) for l in r.text.splitlines() if l.strip()] if r.status_code == 200 else []
    except Exception as e:  # noqa: BLE001
        print(f"lessons log unavailable: {e}")
        rows = []
    since = time.time() - days * 86400
    return [x for x in rows if x.get("at", 0) >= since]


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--days", type=int, default=7)
    a = ap.parse_args()
    p = profile.load()
    rows = load(a.days)
    if not rows:
        print(f"{p['id']}: no notes in the last {a.days} days - nothing to post")
        return 0
    from pipeline.claude_cli import run_agent
    notes = "\n".join(f"- [{r.get('title', '')[:60]}] {n}" for r in rows for n in r.get("notes", []))
    out = run_agent("checker", f"Channel: {p['name']}. Notes from {len(rows)} reels in the last {a.days} days:\n{notes}",
                    SCHEMA, tools="Read", system=SYSTEM, max_turns=3)
    lines = [f"**{i + 1}. {x['issue']}** - {x['count']}x" + (f" in {x['reels']} reels" if x.get("reels") else "")
             + f"\n> Fix: {x['fix']}" for i, x in enumerate(out.get("items") or [])]
    body = (out.get("summary", "") + "\n\n" + "\n".join(lines)).strip()
    print(body)
    discord.post(embeds=[{"title": f"🧭 Weekly quality digest · {p['name']} · {len(rows)} reels", "description": body[:4000],
                          "color": discord.GREEN, "footer": {"text": "Tell Claude which fixes to make permanent."}}])
    return 0


if __name__ == "__main__":
    sys.exit(main())
