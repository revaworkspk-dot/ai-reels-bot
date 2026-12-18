"""Tell the Desk (desk.shortlist.ae, Marketing > Studio) what this run produced, so the owners can work the reel there
as well as in Discord.

During the run every Discord card is also noted here (`note`), as plain data, into work/desk_events.jsonl. The last step
of the workflow sends them (`python pipeline/desk.py send`), after the files are on R2, so the Desk never shows a link
that is not there yet. Sending is signed with GitHub's own OIDC identity token (the workflow needs `id-token: write`):
no shared secret; the Desk checks the token was issued to this repository for the Desk's own address.

Only channels whose profile has `"desk": {"url": "https://<desk>/hooks/reels"}` take part. Nothing here can fail a run.
"""
from __future__ import annotations

import json
import os
import sys
import time
from pathlib import Path
from urllib.parse import urlparse

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from pipeline import profile  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "work" / "desk_events.jsonl"
MEDIA = os.environ.get("R2_PUBLIC_BASE", "https://media.reva-works.com")


def target() -> str:
    try:
        url = str((profile.load().get("desk") or {}).get("url") or "")
    except Exception:  # noqa: BLE001
        return ""
    return url if url.startswith("https://") else ""


def run_id() -> str:
    return os.environ.get("GITHUB_RUN_ID", "local")


def base(run: str | None = None) -> str:
    """Public folder of a run's files on R2 (…/reels/<run> for the AI channel, …/reels/<channel>/<run> for the others)."""
    return f"{MEDIA}/{profile.reels_prefix(profile.load())}/{run or run_id()}"


def note(stage: str, **data) -> None:
    """Record one card (topics, script, voice, storyboard, reel, caption, error, published, scheduled). Never raises."""
    if not target():
        return
    try:
        OUT.parent.mkdir(parents=True, exist_ok=True)
        ev = {"stage": stage, "run_id": run_id(), "at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()), "base": base(), **data}
        with OUT.open("a") as f:
            f.write(json.dumps(ev, default=str) + "\n")
    except Exception as e:  # noqa: BLE001
        print(f"[desk] note skipped: {str(e)[:200]}")


def _inputs() -> dict:
    p = ROOT / "work" / "inputs.json"
    try:
        # Booleans as "true"/"false": GitHub refuses "True"/"False" for boolean inputs (Desk Retry got 422).
        return {k: (str(v).lower() if isinstance(v, bool) else str(v)) for k, v in json.loads(p.read_text()).items()
                if v not in ("", None)} if p.exists() else {}
    except Exception:  # noqa: BLE001
        return {}


def _oidc(audience: str) -> str:
    import requests
    url, tok = os.environ.get("ACTIONS_ID_TOKEN_REQUEST_URL"), os.environ.get("ACTIONS_ID_TOKEN_REQUEST_TOKEN")
    if not url or not tok:
        raise RuntimeError("no identity token (the workflow needs permissions: id-token: write)")
    r = requests.get(url, params={"audience": audience}, headers={"Authorization": f"Bearer {tok}"}, timeout=20)
    r.raise_for_status()
    return r.json()["value"]


def send() -> int:
    url = target()
    if not url or not OUT.exists():
        print("[desk] nothing to send")
        return 0
    try:
        import requests
        events = [json.loads(line) for line in OUT.read_text().splitlines() if line.strip()]
        body = {"channel": profile.load().get("id"), "run_id": run_id(), "inputs": _inputs(),
                "workflow": os.environ.get("GITHUB_WORKFLOW", ""), "events": events[-40:]}
        token = _oidc(urlparse(url).hostname or "")
        r = requests.post(url, json=body, headers={"Authorization": f"Bearer {token}"}, timeout=30)
        print(f"[desk] sent {len(events)} card(s): HTTP {r.status_code}")  # never the body: run logs are public
    except Exception as e:  # noqa: BLE001
        print(f"[desk] not sent: {str(e)[:200]}")
    return 0


def replay() -> int:
    """Send an older run's script card to the Studio (owner, 18 Dec: a reel written before its channel was on the Desk).
    Run inside that run's files (work/script.json, critic.json, inputs.json) with GITHUB_RUN_ID set to that run.
    Nothing is posted to Discord."""
    from pipeline import discord, script_engine as se
    s = json.loads((ROOT / "work" / "script.json").read_text())
    try:
        critic = json.loads((ROOT / "work" / "critic.json").read_text())
    except (FileNotFoundError, json.JSONDecodeError):
        critic = {}
    OUT.unlink(missing_ok=True)
    note("script", **discord.desk_script(s, critic, se.validate(s)))
    return send()


if __name__ == "__main__":
    cmd = sys.argv[1:2]
    sys.exit(send() if cmd == ["send"] else replay() if cmd == ["replay"] else 0)
