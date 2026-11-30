"""Read-only: the account's recent ElevenLabs speech history for one voice - model + exact settings used per take.
Used to copy the settings of a take that sounded right (e.g. from another bot on the same account). Free.

  python pipeline/voice_history.py [--voice <id>] [--limit 40]
"""
from __future__ import annotations

import argparse
import os
import sys
from collections import Counter
from datetime import datetime, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from pipeline.elevenlabs_client import ElevenLabs  # noqa: E402


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--voice", default=os.environ.get("ELEVENLABS_VOICE_ID", ""))
    ap.add_argument("--limit", type=int, default=40)
    a = ap.parse_args()
    el = ElevenLabs()
    params = {"page_size": min(100, a.limit)}
    if a.voice:
        params["voice_id"] = a.voice
    head = []
    if a.voice:
        try:
            d = el._req("GET", f"v1/voices/{a.voice}/settings").json()
            head = [f"## Saved default settings of voice {a.voice}", "", f"`{d}`", "",
                    "(Used whenever a bot sends no settings of its own.)", ""]
        except Exception as e:  # noqa: BLE001
            head = [f"Could not read voice default settings: {e}", ""]
        print("\n".join(head))
    try:
        items = el._req("GET", "v1/history", params=params).json().get("history", [])
    except Exception as e:  # noqa: BLE001
        msg = "\n".join(head + [f"History not readable with this key: {str(e)[:300]}",
                                 "Fix: ElevenLabs > Developers > API keys > edit the bot's key > turn on Speech history: Read."])
        print(msg)
        if os.environ.get("GITHUB_STEP_SUMMARY"):
            Path(os.environ["GITHUB_STEP_SUMMARY"]).write_text(msg + "\n")
        return 0
    rows, combos = [], Counter()
    for it in items:
        s = it.get("settings") or {}
        when = datetime.fromtimestamp(it.get("date_unix", 0), timezone.utc).strftime("%Y-%m-%d %H:%M")
        key = (it.get("model_id"), s.get("stability"), s.get("similarity_boost"), s.get("style"), s.get("speed"),
               s.get("use_speaker_boost"))
        combos[key] += 1
        text = (it.get("text") or "").replace("\n", " ")[:70]
        rows.append(f"| {when} | {it.get('model_id')} | {s.get('stability')} | {s.get('similarity_boost')} | {s.get('style')} | "
                    f"{s.get('speed')} | {s.get('use_speaker_boost')} | {it.get('source', '')} | {text} |")
    md = head + [f"## ElevenLabs history - voice {a.voice or 'all'} ({len(items)} takes)", "",
          "| When (UTC) | Model | Stability | Similarity | Style | Speed | Speaker boost | Source | Text |",
          "|---|---|---|---|---|---|---|---|---|", *rows, "", "### Settings used, most common first", ""]
    md += [f"- {n}x model={k[0]} stability={k[1]} similarity={k[2]} style={k[3]} speed={k[4]} speaker_boost={k[5]}"
           for k, n in combos.most_common()]
    out = "\n".join(md) + "\n"
    print(out)
    if os.environ.get("GITHUB_STEP_SUMMARY"):
        Path(os.environ["GITHUB_STEP_SUMMARY"]).write_text(out)
    return 0


if __name__ == "__main__":
    sys.exit(main())
