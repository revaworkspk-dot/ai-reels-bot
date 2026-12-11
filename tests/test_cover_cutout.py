"""Shortlist covers carry no cut-out by default (decision 204)."""
import json
import os
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def test_shortlist_cover_makes_no_cutout_unless_asked():
    """Decision 204: the Shortlist cover is words on the backdrop; the writer's `cover.object` is not made into a cut-out.
    The AI channel still makes its hero cut-out."""
    import sys
    code = ("import sys, json; sys.path.insert(0, '.'); sys.path.insert(0, 'pipeline')\n"
            "import make_reel as m\n"
            "calls = []\n"
            "m.R.sticker = lambda q, *a, **k: calls.append(q) or None\n"
            "m.R.real_photo = lambda *a, **k: None\n"
            "m.R.texture = lambda *a, **k: None\n"
            "m.R.logo = lambda *a, **k: None\n"
            "m.ElevenLabs = lambda *a, **k: None\n"
            "m.cover_assets({'cover': {'text': 'UAE *TAX* BASICS', 'object': 'office desk'}})\n"
            "print(json.dumps(calls))\n")
    def run(ch):
        r = subprocess.run([sys.executable, "-c", code], capture_output=True, text=True, cwd=ROOT,
                           env={**os.environ, "CHANNEL": ch, "CLAUDE_CODE_OAUTH_TOKEN": "x", "DISCORD_BOT_TOKEN": "t", "DISCORD_CHANNEL_ID": "1"})
        assert r.returncode == 0, r.stderr[-800:]
        return json.loads(r.stdout.strip().splitlines()[-1])
    assert run("shortlist") == []
    assert run("ai") == ["office desk"]
