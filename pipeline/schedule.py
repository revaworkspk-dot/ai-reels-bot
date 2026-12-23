"""Exact-time publishing (decision 210): a reel booked for a day and time, up to a year ahead.

Queue items in R2 state/<ch>/publish_queue.json:
  {"run": "123", "slot": "uae_evening", "added": ...}          # a posting slot (scheduler.yml, unchanged)
  {"run": "123", "at": 1773505800, "added": ..., "title": ...}  # an exact time (UTC seconds) - this module
An exact-time item may also carry "fired" (a timer run claimed it) and "reminded" (the day-before note went out).

The timer (.github/workflows/publish-timer.yml) runs every 5 minutes. GitHub starts it late, often by 5-20 minutes,
so a run also takes reels due in the next LOOKAHEAD seconds: a post goes out at most 5 minutes early, never more.

Stdlib only: `python3 pipeline/schedule.py busy` runs before any package is installed.
"""
from __future__ import annotations

import json
import os
import sys
import time
import urllib.request
from datetime import datetime, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from pipeline import profile  # noqa: E402

LOOKAHEAD = 300          # a timer run also publishes what is due in the next 5 minutes
CLAIM = 3 * 3600         # a claimed item is not fired again for 3 hours: longer than a queued "Publish reel" job can wait
                         # (GitHub queue + one job per reel) plus its 30-min / the timer's 45-min limit, so it is never posted twice
MIN_AHEAD = 300          # publish.py takes a time at least 5 minutes ahead (Discord and the Desk ask for 10)
MAX_AHEAD = 366 * 86400  # and at most a year ahead (the pickers say 365 days)
REMIND = 86400           # the day-before note, for reels booked more than a day ahead
DEFAULT_CLOCKS = [{"zone": "Asia/Karachi", "label": "PK"}]


def clocks(p: dict | None = None) -> list[dict]:
    """The clocks a channel shows, first one = the clock its pickers use (profile.json "clocks")."""
    return (p if p is not None else profile.load()).get("clocks") or DEFAULT_CLOCKS


def _hm(d: datetime) -> str:
    return d.strftime("%I:%M %p").lstrip("0").replace(":00 ", " ")


def fmt(ts: int, p: dict | None = None) -> str:
    """'Sat 14 Mar 2027, 8:30 PM Dubai · 9:30 PM PK' - the other clocks add their date when it is another day."""
    out, first = [], None
    for i, c in enumerate(clocks(p)):
        d = datetime.fromtimestamp(int(ts), ZoneInfo(c["zone"]))
        day = f"{d:%a} {d.day} {d:%b}"
        if i == 0:
            first = day
            out.append(f"{day} {d.year}, {_hm(d)} {c['label']}")
        else:
            out.append(f"{_hm(d)} {c['label']}" + (f" ({day})" if day != first else ""))
    return " · ".join(out)


def parse_when(when: str, now: float | None = None) -> int:
    """'at:<UTC seconds>' -> the time, checked: 5 minutes to a year ahead. Raises ValueError with a plain reason."""
    now = time.time() if now is None else now
    if not when.startswith("at:") or not when[3:].isdigit():
        raise ValueError(f"not an exact time: {when!r} (expected at:<UTC seconds>)")
    ts = int(when[3:])
    if ts < now + MIN_AHEAD:
        raise ValueError("that time is in the past or less than 5 minutes away")
    if ts > now + MAX_AHEAD:
        raise ValueError("that time is more than a year away")
    return ts


def is_exact(item: dict) -> bool:
    return bool(item.get("at"))


def due(q: list[dict], now: float | None = None) -> list[dict]:
    """Exact-time items to publish on this run: due within LOOKAHEAD and not claimed by a run in the last CLAIM s."""
    now = time.time() if now is None else now
    return [i for i in q if is_exact(i) and i["at"] <= now + LOOKAHEAD and now - i.get("fired", 0) > CLAIM]


def to_remind(q: list[dict], now: float | None = None) -> list[dict]:
    """Items that go out within a day, were booked well over a day ahead, and have not had their note yet."""
    now = time.time() if now is None else now
    return [i for i in q if is_exact(i) and not i.get("reminded") and now + LOOKAHEAD < i["at"] <= now + REMIND
            and i["at"] - i.get("added", 0) > REMIND + 3600]


def busy(q: list[dict], now: float | None = None) -> bool:
    return bool(due(q, now) or to_remind(q, now))


def queue_url(p: dict) -> str:
    base = os.environ.get("R2_PUBLIC_BASE", "https://media.reva-works.com")
    return f"{base}/{profile.state_prefix(p)}/publish_queue.json"


UA = {"User-Agent": "Mozilla/5.0 (compatible; reels-bot-publish-timer/1.0)"}  # media.reva-works.com (Cloudflare)
# answers Python's default "Python-urllib" agent with 403: the timer then saw every queue as empty (23 Dec, decision 294)


class QueueError(RuntimeError):
    pass


def fetch_queue(p: dict) -> list[dict]:
    """The channel's booking queue. Empty only when none exists yet (404); any other failure raises QueueError,
    so a refused read is never mistaken for "nothing due"."""
    import urllib.error
    url = f"{queue_url(p)}?t={int(time.time())}"
    err = ""
    for k in range(3):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=15) as r:
                q = json.loads(r.read().decode())
            if isinstance(q, list):
                return q
            err = "queue is not a list"
        except urllib.error.HTTPError as e:
            if e.code == 404:
                return []
            err = f"HTTP {e.code}"
        except Exception as e:  # noqa: BLE001 - timeouts, DNS, bad JSON
            err = str(e)[:150]
        time.sleep(2 * (k + 1))
    raise QueueError(f"{profile.state_prefix(p)}/publish_queue.json could not be read: {err}")


def busy_channels(now: float | None = None) -> tuple[list[str], list[str]]:
    """('channel:secret_suffix' for every live channel with something to publish or remind about now, read errors)."""
    out, errors = [], []
    for cid in profile.list_channels():
        p = profile.load(cid)
        if not profile.live(p):
            continue
        try:
            q = fetch_queue(p)
        except QueueError as e:
            errors.append(f"{cid}: {e}")
            continue
        if busy(q, now):
            out.append(f"{cid}:{profile.secret_suffix(p)}")
    return out, errors


if __name__ == "__main__":
    cmd = sys.argv[1] if len(sys.argv) > 1 else ""
    if cmd == "busy":  # prints the rows; a queue that cannot be read is an ::error:: and leaves work/queue_errors
        rows, errors = busy_channels()
        for e in errors:
            print(f"::error::publish queue not read - {e}", file=sys.stderr)
        if errors:
            Path("work").mkdir(exist_ok=True)
            Path("work/queue_errors").write_text("\n".join(errors))
        print(" ".join(rows))
    elif cmd == "fmt":  # python3 pipeline/schedule.py fmt <UTC seconds>
        print(fmt(int(sys.argv[2])))
    else:
        sys.exit("usage: schedule.py busy | fmt <UTC seconds>")
