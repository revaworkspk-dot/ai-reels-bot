"""AI pictures into the Desk Library (decision 245): Marketing > Library > "AI pictures (generated)".

Every new AI picture is already uploaded to R2 (library/shared/image/<id>.<ext>) and indexed with its prompt and line by
shared_library.add (decision 119). This files the same picture on the Desk under the channel's entity, marked as an AI
picture - never as a real photo (the Desk keeps it out of the bot's photo sync). Only channels with a `desk` url in their
profile take part; anything that fails is printed and never stops a reel.

  python pipeline/generated.py backfill     # file every AI picture already in data/library.json (once; repeats are ignored)
"""
from __future__ import annotations

import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
MEDIA = "https://media.reva-works.com"
_DESK: dict[str, bool] = {}


def channel_on_desk(channel: str) -> bool:
    if channel not in _DESK:
        try:
            from pipeline import profile
            _DESK[channel] = bool((profile.load(channel).get("desk") or {}).get("url"))
        except Exception:  # noqa: BLE001 - an unknown or old channel name
            _DESK[channel] = False
    return _DESK[channel]


def file(rec: dict) -> str:
    """Send one shared-library image record to the Desk. Returns a short note."""
    if rec.get("kind") != "image" or not rec.get("path") or not channel_on_desk(rec.get("channel", "")):
        return "skipped"
    from pipeline import library_sync as LS
    try:
        ans = LS.desk("generated", channel=rec["channel"], media_url=f"{MEDIA}/{rec['path']}", text=rec.get("text", ""),
                      run=str(rec.get("run") or ""))
    except Exception as e:  # noqa: BLE001
        return f"not filed ({str(e)[:100]})"
    if isinstance(ans, dict) and ans.get("id"):
        return f"filed as {ans['id']}" + (" (already there)" if ans.get("again") else "")
    return f"not filed ({(ans or {}).get('error') or (ans or {}).get('ignored') or 'no answer'})"


def backfill() -> int:
    from pipeline import shared_library as SL
    recs = [a for a in SL.load() if a.get("kind") == "image"]
    done = 0
    for r in recs:
        note = file(r)
        done += note.startswith("filed")
        print(f"{r['id']} ({r.get('channel')}): {note}")
    print(f"{done} of {len(recs)} AI pictures on the Desk")
    return 0


if __name__ == "__main__":
    if sys.argv[1:2] == ["backfill"]:
        sys.exit(backfill())
    print(__doc__)
    sys.exit(1)
