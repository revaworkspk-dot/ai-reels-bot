"""Scout -> Writer -> Critic. Three Claude calls per reel."""
from __future__ import annotations

import json
import re
from pathlib import Path

from pipeline.claude_cli import run_agent
from pipeline import schemas

COVERED = Path(__file__).resolve().parent.parent / "data" / "covered.json"
TAG = re.compile(r"\[[^\]]+\]")


def covered_titles() -> list[str]:
    if COVERED.exists():
        return [c["title"] for c in json.loads(COVERED.read_text())][-200:]
    return []


def scout(focus: str = "") -> list[dict]:
    from pipeline import trends
    signals = trends.collect()
    task = (
        "Find today's 5 best reel topics.\n"
        + ("\nLIVE TREND SIGNALS (fetched minutes ago - use these popularity numbers to judge what's hot; you may pick "
           "from them or from your own search, but verify facts with sources):\n" + signals + "\n\n" if signals else "")
        + (f"Focus area requested by the creator: {focus}\n" if focus else "")
        + "Already covered (do not repeat):\n- " + "\n- ".join(covered_titles() or ["(nothing yet)"])
    )
    out = run_agent("scout", task, schemas.SCOUT)
    return sorted(out["candidates"], key=lambda c: c.get("score", 0), reverse=True)


def write(topic: dict | str) -> dict:
    t = topic if isinstance(topic, str) else json.dumps(topic, indent=2)
    return run_agent("writer", f"Write the reel for this topic:\n{t}", schemas.SCRIPT)


FEEDBACK = {
    "hook": "The hook is weak. Write a much stronger first line: a shocking, specific claim under 10 words.",
    "long": "It's too long / drags. Cut to 80-90 spoken words, remove the weakest beat, tighten every sentence.",
    "facts": "Re-verify every claim against the sources; remove anything not explicitly supported.",
    "visuals": "Choose stronger, more varied shots: more real screenshots/people, more striking image prompts.",
    "polish": "Polish it: punchier hook and twist, more energy, remove ANY hedges or disclaimers from the narration "
              "('according to', 'reportedly', 'not peer reviewed', 'the report doesn't say'...). Keep every fact.",
}


def revise(script: dict, feedback: str) -> dict:
    note = FEEDBACK.get(feedback, feedback)
    return run_agent("writer", f"Revise this reel script. Creator feedback: {note}\n\nCurrent script:\n"
                     + json.dumps(script, indent=2), schemas.SCRIPT)


def critique(script: dict) -> tuple[dict, dict]:
    out = run_agent("critic", "Check and fix this draft reel script:\n" + json.dumps(script, indent=2), schemas.CRITIC)
    final = out.get("script") if out["verdict"] == "revised" and out.get("script") else script
    return final, out


def spoken_words(text: str) -> list[str]:
    return TAG.sub(" ", text).split()


def validate(script: dict) -> list[str]:
    """Cheap structural checks done in code (free) after the Critic."""
    problems = []
    joined = " ".join(b["text"] for b in script["beats"])
    if spoken_words(joined) != spoken_words(script["narration"]):
        problems.append("beats do not join to the narration")
    n = len(spoken_words(script["narration"]))
    if not 70 <= n <= 105:
        problems.append(f"narration has {n} spoken words (target 80-100, max 105) - cut it down")
    REAL = {"screenshot", "website", "logo", "logo_vs", "person", "versus", "photo", "broll", "collage", "stat"}
    real = sum(b["shot"] in REAL for b in script["beats"])
    if real * 2 < len(script["beats"]):
        problems.append(f"only {real}/{len(script['beats'])} real-world shots (need at least half)")
    if sum(b["shot"] == "stat" for b in script["beats"]) > 1:
        problems.append("more than one stat beat")
    if sum(b["shot"] == "ai_video" for b in script["beats"]) > 1:
        problems.append("more than one ai_video beat")
    return problems
