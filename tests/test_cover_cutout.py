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


def test_history_cover_never_gets_a_modern_skyline():
    """Owner, 11 Dec: the Kublai Khan cover ("In 1260 ...", no cover.place) showed the DIFC Gate. A story from history
    searches its cover object or place, never "Dubai skyline daytime"; a story about today keeps the skyline default."""
    import sys
    code = ("import sys, json; sys.path.insert(0, '.'); sys.path.insert(0, 'pipeline')\n"
            "import make_reel as m\n"
            "qs = []\n"
            "m.R.sticker = lambda *a, **k: None\n"
            "m.R.real_photo = lambda q, *a, **k: qs.append(q) or None\n"
            "m.R.texture = lambda *a, **k: None\n"
            "m.ElevenLabs = lambda *a, **k: None\n"
            "m.cover_assets({'narration': 'In 1260, he created one paper currency.', 'cover': {'text': 'PAPER *MONEY*', 'object': 'Yuan dynasty banknote'}})\n"
            "m.cover_assets({'narration': 'Dubai now lets residents sponsor parents.', 'cover': {'text': 'PARENT *VISA*'}})\n"
            "print(json.dumps(qs))\n")
    r = subprocess.run([sys.executable, "-c", code], capture_output=True, text=True, cwd=ROOT,
                       env={**os.environ, "CHANNEL": "shortlist", "CLAUDE_CODE_OAUTH_TOKEN": "x", "DISCORD_BOT_TOKEN": "t", "DISCORD_CHANNEL_ID": "1"})
    assert r.returncode == 0, r.stderr[-800:]
    # a story about today that finds no photo tries other real Dubai photos, never the AI texture (owner, 30 Dec)
    assert json.loads(r.stdout.strip().splitlines()[-1]) == ["Yuan dynasty banknote", "Dubai skyline daytime", "Dubai skyline",
                                                             "Dubai Marina daytime"]


def test_past_story_reads_plain_years_but_not_amounts():
    import sys
    sys.path.insert(0, str(ROOT))
    os.environ.setdefault("CLAUDE_CODE_OAUTH_TOKEN", "x")
    from pipeline import reedit
    assert reedit.past_story({"narration": "In 1260, he created one paper currency."})
    assert reedit.past_story({"narration": "From 1661 the bank issued notes."})
    assert not reedit.past_story({"narration": "In 2024 Dubai changed the rule, in 1500 dirhams fees."})
