"""LooseGravel360 phase 1 (decision 239): the channel's own script format - hook options, body + outro word caps,
spoken poll, parts, sources rule - checked in code, the hook picked on the card, the caption's poll line and the
script card. Runs the pipeline as that channel in a subprocess (profiles are read once per process).
AI and Shortlist have no script_rules: test_channels.test_ai_channel_unchanged guards that nothing changed for them."""
from __future__ import annotations

import json
import os
import subprocess
import sys
import textwrap
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent

GOOD = {
    "title": "KKH band at Attabad", "pillar": "news",
    "hook_options": ["Karakoram Highway Attabad ke paas teen din se band hai.",
                     "Attabad mein landslide ne KKH teen din se band kar di.",
                     "Hunza aur Gojal ka raasta teen din se band hai."],
    "hook": "Karakoram Highway Attabad ke paas teen din se band hai.",
    "narration": "[serious] Karakoram Highway Attabad ke paas teen din se band hai. Pahar se patthar girne ke baad NHA ki "
                 "machines raasta saaf kar rahi hain. Gojal ke log aur tourist dono phanse hue hain. [warm] Meri salah: "
                 "nikalne se pehle GBDMA ka update zaroor dekhein. Aise hi apne north ki khabrein, follow karein. "
                 "Aap is season Hunza jayenge? Neeche vote karein.",
    "beats": [
        {"text": "[serious] Karakoram Highway Attabad ke paas teen din se band hai.", "shot": "hook", "headline": "KKH *BAND*", "visual_prompt": "road"},
        {"text": "Pahar se patthar girne ke baad NHA ki machines raasta saaf kar rahi hain.", "shot": "photo", "query": "Attabad landslide", "real": True},
        {"text": "Gojal ke log aur tourist dono phanse hue hain.", "shot": "screenshot", "url": "https://www.dawn.com/news/1", "highlight_text": "stranded", "real": True},
        {"text": "[warm] Meri salah: nikalne se pehle GBDMA ka update zaroor dekhein.", "shot": "website", "url": "https://gbdma.gov.pk", "real": True, "my_take": True},
        {"text": "Aise hi apne north ki khabrein, follow karein.", "shot": "photo", "query": "Karakoram Highway Hunza", "real": True},
        {"text": "Aap is season Hunza jayenge? Neeche vote karein.", "shot": "image", "visual_prompt": "a rider looking at Hunza valley"},
    ],
    "outro": "Aise hi apne north ki khabrein, follow karein. Aap is season Hunza jayenge? Neeche vote karein.",
    "poll": {"question": "Aap is season Hunza jayenge?", "options": ["Haan, zaroor", "Nahi, agle saal", "Pehle road khulne do"]},
    "part": 1, "part_total": 1, "next_parts": [],
    "emphasis_words": ["band"], "lesson": "KKH at Attabad is closed after a landslide", "takeaways": ["KKH Attabad ke paas band", "GBDMA update dekhein"],
    "caption": "Attabad ke paas KKH band - nikalne se pehle update dekhein.",
    "hashtags": ["#northernpakistan", "#gilgitbaltistan", "#karakoram", "#hunza"],
    "sources": [{"title": "Dawn: KKH blocked", "url": "https://www.dawn.com/news/1"}, {"title": "Pamir Times: Attabad slide", "url": "https://pamirtimes.net/x"}],
}

RUN = """
import json, sys
from pipeline import script_engine as se, make_reel as mr, discord, schemas
GOOD = json.loads(sys.stdin.read())
out = {"good": se.validate(GOOD), "required": schemas.SCRIPT["required"], "fields": sorted(schemas.SCRIPT["properties"])}
bad = json.loads(json.dumps(GOOD))
bad["hook_options"] = ["Kya aap jaante hain KKH band hai?", "x"]
bad["poll"] = {"question": "Aap ke khayal mein yeh highway kab tak dobara khul jayegi bhai?", "options": ["Is hafte ke andar andar khul jayegi", "x", "y", "z", "w"]}
bad["part"], bad["part_total"] = 3, 2
bad["sources"] = [{"title": "W", "url": "https://en.wikipedia.org/wiki/KKH"}, {"title": "W2", "url": "https://en.wikipedia.org/wiki/Attabad"}]
bad["hashtags"] = ["#a", "#b", "#c", "#d", "#e", "#f"]
bad["share_line"] = "Share karein apne doston ke saath"
out["bad"] = se.validate(bad)
long = json.loads(json.dumps(GOOD))
filler = " Yeh raasta China tak jata hai aur har saal hazaron log isi se guzarte hain." * 6
long["beats"][1]["text"] += filler
long["narration"] = " ".join(b["text"] for b in long["beats"])
out["long"] = se.validate(long)
picked, notes = se.apply_edits(GOOD, {"hook": 2})
out["picked"] = {"b0": picked["beats"][0]["text"], "hook": picked["hook"], "opts": picked["hook_options"],
                 "starts": picked["narration"].startswith("[serious] Hunza aur Gojal"), "notes": notes, "valid": se.validate(picked)}
try:
    se.apply_edits(GOOD, {"hook": 7})
    out["bad_pick"] = "no error"
except ValueError as e:
    out["bad_pick"] = str(e)
out["caption"] = mr.full_caption(GOOD)
series = {**GOOD, "part": 1, "part_total": 3}
out["caption_series"] = mr.full_caption(series)
out["card"] = discord.format_lines(GOOD)
print(json.dumps(out))
"""


def _run(env_channel: str) -> dict:
    p = subprocess.run([sys.executable, "-c", textwrap.dedent(RUN)], input=json.dumps(GOOD), capture_output=True, text=True,
                       cwd=ROOT, env={**os.environ, "CHANNEL": env_channel, "DISCORD_BOT_TOKEN": "", "GITHUB_STEP_SUMMARY": ""})
    assert p.returncode == 0, p.stderr[-3000:]
    return json.loads(p.stdout.strip().splitlines()[-1])


def test_loosegravel360_format_rules_and_card():
    o = _run("loosegravel360")
    assert o["good"] == [], o["good"]
    for k in ("hook_options", "hook", "outro", "poll", "part", "part_total"):
        assert k in o["required"] and k in o["fields"]
    bad = " | ".join(o["bad"])
    for want in ("2 hook options", "asks instead of stating", "poll question has", "poll option", "5 poll options",
                 "part / part_total", "2 Wikipedia sources", "Wikipedia is the only source", "6 hashtags", "engagement bait",
                 "hook` is not hook_options[0]", "the poll question is not spoken"):
        assert want in bad, (want, o["bad"])
    assert any("hook + body has" in p and "max 80" in p for p in o["long"]), o["long"]
    # the owner's hook pick: word for word, tags kept, nothing else rewritten, still valid
    pk = o["picked"]
    assert pk["b0"] == "[serious] Hunza aur Gojal ka raasta teen din se band hai." and pk["starts"]
    assert pk["hook"] == pk["opts"][0] == "Hunza aur Gojal ka raasta teen din se band hai." and len(pk["opts"]) == 3
    assert pk["valid"] == [], pk["valid"]
    assert "no hook option 8" in o["bad_pick"]
    # caption: the poll question is the first line, the AI disclosure is there, no bait lines
    cap = o["caption"].split("\n\n")
    assert cap[0] == "Aap is season Hunza jayenge?" and "Visuals: AI illustration · Voice: AI" in cap
    assert o["caption_series"].startswith("Part 1/3 · Aap is season Hunza jayenge?")
    assert "Part 2 jald aa raha hai - follow @loosegravel360 taake miss na ho" in o["caption_series"]
    # the script card shows hook options (current one marked), the poll with its options, part and outro
    card = o["card"]
    assert "▶️ Karakoram Highway Attabad" in card and "2. Attabad mein landslide" in card
    assert "🗳️ **Poll**" in card and "▫️ Pehle road khulne do" in card and "Part 1/1" in card and "🔚 **Outro:**" in card


def test_other_channels_have_no_format_lines():
    o = _run("shortlist")
    assert o["card"] == "" or "Hook options" in o["card"]  # fields only appear when a script carries them
    assert "hook_options" not in o["required"]
    assert not any("hook option" in p for p in o["good"])  # no LooseGravel360 rules on Shortlist


def test_no_voice_before_phase_2(tmp_path):
    """Approve on a LooseGravel360 script card must not spend ElevenLabs credits until the voice is built (voice_ready)."""
    f = tmp_path / "script.json"
    f.write_text(json.dumps(GOOD))
    code = ("import sys, pipeline.elevenlabs_client as el\n"
            "el.ElevenLabs.__init__ = lambda *a, **k: (_ for _ in ()).throw(SystemExit('paid call attempted'))\n"
            "import pipeline.make_reel as mr\n"
            f"sys.argv = ['make_reel', '--mode', 'voice', '--script-file', {str(f)!r}]\n"
            "print('RC', mr.main())\n")
    p = subprocess.run([sys.executable, "-c", code], capture_output=True, text=True, cwd=ROOT,
                       env={**os.environ, "CHANNEL": "loosegravel360", "DISCORD_BOT_TOKEN": "", "GITHUB_STEP_SUMMARY": ""})
    assert "RC 1" in p.stdout and "No voice yet" in p.stdout and "paid call attempted" not in p.stdout + p.stderr, p.stdout + p.stderr[-2000:]
