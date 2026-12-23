"""Interview reels (owner, 23 Dec 2026): 'Interview: <question>' on a channel with a profile cast makes the host ask and
the guest answer - two voices joined into one take, and the EDL's spoken shots become interview beats for the two
portrait cards. Run in a subprocess per channel, because the pipeline modules read the channel profile at import."""
import json
import os
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def _run(code: str, channel: str = "shortlist") -> dict:
    r = subprocess.run([sys.executable, "-c", code], cwd=ROOT, capture_output=True, text=True,
                       env={**os.environ, "CHANNEL": channel})
    assert r.returncode == 0, r.stderr[-2000:]
    return json.loads(r.stdout.strip().splitlines()[-1])


def test_the_prefix_is_the_switch_and_rotation_never_picks_interview():
    out = _run("""
import json, sys; sys.path.insert(0, '.')
from pipeline import script_engine as se
opts = set()
for p in ('setup_nuances', 'personal_family', 'gulf_magnet'):
    for _ in range(20):
        opts |= set(se.pick_style(p)['format_options'])
print(json.dumps({'on': se.interview_topic({'title': 'Interview: Employed in Dubai, can I sell online?'}),
                  'off': se.interview_topic({'title': 'Employed in Dubai, can I sell online?'}),
                  'rotation': sorted(opts), 'brief': se.interview_brief()}))
""")
    assert out["on"] and not out["off"]
    assert "interview" not in out["rotation"]
    assert "Fahad Mehmood" in out["brief"] and "Sara Fahad" in out["brief"] and "From our desk" in out["brief"]


def test_the_ai_channel_has_no_interview():
    out = _run("""
import json, sys; sys.path.insert(0, '.')
from pipeline import script_engine as se, schemas
print(json.dumps({'on': se.interview_topic({'title': 'Interview: anything'}), 'speaker': 'speaker' in schemas.BEAT['properties']}))
""", channel="ai")
    assert out == {"on": False, "speaker": False}


def test_two_voices_are_joined_with_timings_running_on():
    out = _run("""
import json, sys, subprocess; sys.path.insert(0, '.')
from pathlib import Path
from pipeline import make_reel as MR
from pipeline.elevenlabs_client import TimedWord
MR.GEN = Path('work/test_interview'); MR.GEN.mkdir(parents=True, exist_ok=True)
calls = []
class FakeEL:
    def tts_with_timestamps(self, text, voice_id, **kw):
        calls.append(voice_id)
        n = len(text.split())
        p = MR.GEN / 'tone.mp3'
        subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-f', 'lavfi', '-i', f'sine=d={n * 0.4}', str(p)], check=True)
        return p.read_bytes(), [TimedWord(w, k * 0.4, k * 0.4 + 0.3) for k, w in enumerate(text.split())]
script = {'format': 'interview', 'beats': [
    {'speaker': 'host', 'text': 'Employed in Dubai, own online store?'},
    {'speaker': 'guest', 'text': 'Yes. The law does not stop you.'},
    {'speaker': 'guest', 'text': 'Your contract decides how.'},
    {'speaker': 'host', 'text': 'And the NOC?'},
    {'speaker': 'guest', 'text': 'Not on a free zone licence.'}]}
audio, words, chars = MR.speak_cast(FakeEL(), script, MR.VOICE_STYLES['default'])
print(json.dumps({'calls': calls, 'n': len(words), 'first_guest': words[6].start, 'mono': all(a.start <= b.start for a, b in zip(words, words[1:])), 'bytes': len(audio)}))
""")
    cast = json.loads((ROOT / "channels/shortlist/profile.json").read_text())["cast"]
    h, g = cast["host"]["voice_id"], cast["guest"]["voice_id"]
    assert out["calls"] == [h, g, h, g]  # runs of the same speaker share one take
    assert out["n"] == 26 and out["mono"] and out["bytes"] > 1000
    assert out["first_guest"] >= 6 * 0.4 + 0.3  # after the host's take and the pause


def test_spoken_shots_become_interview_beats():
    out = _run("""
import json, sys; sys.path.insert(0, '.')
from pipeline import make_reel as MR
from pipeline.elevenlabs_client import TimedWord
MR.interview_backdrop = lambda: 'gen/interview_bg.mp4'
texts = ['And my contract?', 'It still binds you after you leave.']
script = {'format': 'interview', 'beats': [
    {'speaker': 'host', 'text': texts[0], 'shot': 'hook'},
    {'speaker': 'guest', 'text': texts[1], 'shot': 'screenshot', 'fact': 'Non-compete: up to 2 years'}]}
words = [TimedWord(w, k * 0.5, k * 0.5 + 0.4) for k, w in enumerate(' '.join(texts).split())]
edl = {'speaker': {'photo': 'x'}, 'shots': [
    {'type': 'cover', 'start': 0, 'end': 1.4},
    {'type': 'hook', 'start': 1.4, 'end': 1.5},
    {'type': 'screenshot', 'src': 'gen/beat1.png', 'start': 1.5, 'end': 4.5},
    {'type': 'takeaway', 'start': 4.5, 'end': 7}]}
MR.apply_interview(edl, script, words)
print(json.dumps(edl))
""")
    kinds = [s["type"] for s in out["shots"]]
    assert kinds == ["cover", "interview", "interview", "takeaway"]
    host, guest = out["shots"][1], out["shots"][2]
    assert host["turn"] == "host" and host["question"] == "And my contract?"
    assert guest["turn"] == "guest" and guest["src"] == "gen/beat1.png" and guest["fact"] == "Non-compete: up to 2 years"
    assert out["interview"]["guest"]["name"] == "Sara Fahad" and out["interview"]["bg"] == "gen/interview_bg.mp4"
    assert "speaker" not in out


def test_discussion_scripts_are_well_formed_and_never_name_the_person():
    import re
    for f in (ROOT / "discussions").rglob("*.json"):
        d = json.loads(f.read_text())
        assert d["turns"][0]["speaker"] == "host" and d["turns"][-1]["speaker"] == "guest", f
        assert all(t["speaker"] in ("host", "guest") and t["text"].strip() for t in d["turns"]), f
        assert 2 <= int(d.get("tone_turns", 4)) < len(d["turns"]), f
        assert d.get("sources"), f
        text = " ".join(t["text"] for t in d["turns"])
        assert not re.search(r"\b(according to|reportedly)\b", text, re.I), f
