"""Scout -> Writer -> Critic. Three Claude calls per reel."""
from __future__ import annotations

import json
import re

from pipeline.claude_cli import run_agent
from pipeline import dials, profile, schemas, voice_rules

PROFILE = profile.load()
COVERED = profile.covered_file(PROFILE)  # data/covered.json for the AI channel, data/<channel>/covered.json otherwise
TAG = re.compile(r"\[[^\]]+\]")


def covered_titles() -> list[str]:
    if COVERED.exists():
        return [c["title"] for c in json.loads(COVERED.read_text())][-200:]
    return []


def scout(focus: str = "", recent: list[str] | None = None, count: int = 5) -> list[dict]:
    from pipeline import trends
    signals = trends.collect()
    recent = recent or []
    focus = focus or dials.focus_text(profile.load())  # /dial focus steers scouts when no focus was typed
    task = (
        f"Find today's {count} best reel topics.\n"
        + ("ALREADY SUGGESTED IN THE LAST FEW DAYS - the creator has seen these; do NOT suggest them or the same story from "
           "another angle. Dig wider (other sources, regions, research, products, policy, culture) for DIFFERENT stories:\n- "
           + "\n- ".join(recent[-120:]) + "\n\n" if recent else "")
        + ("\nLIVE TREND SIGNALS (fetched minutes ago - use these popularity numbers to judge what's hot; you may pick "
           "from them or from your own search, but verify facts with sources):\n" + signals + "\n\n" if signals else "")
        + (f"Focus area requested by the creator: {focus}\n" if focus else "")
        + "Already covered (do not repeat):\n- " + "\n- ".join(covered_titles() or ["(nothing yet)"])
    )
    out = run_agent("scout", task, schemas.SCOUT)
    return sorted(out["candidates"], key=lambda c: c.get("score", 0), reverse=True)


FORMATS = PROFILE["formats"]
DEFAULT_PILLAR = PROFILE.get("default_pillar") or next(iter(PROFILE["pillars"]))


def pick_style(pillar: str) -> dict:
    """Rotate format / hook style / caption style, avoiding what the last few reels used."""
    import random
    recent = json.loads(COVERED.read_text())[-4:] if COVERED.exists() else []
    used = {k: {c.get(k) for c in recent} for k in ("format", "hook_style", "caption_style")}
    fmts = [f for f, v in FORMATS["formats"].items() if pillar in v["pillars"]] or list(FORMATS["formats"])
    # The writer picks the format that fits the story's real shape; these are only its options. Formats the last few
    # reels used come last and are marked, so rotation breaks ties without forcing a list onto a single story.
    fresh = [f for f in fmts if f not in used["format"]]
    fmt = random.choice(fresh or fmts)  # fallback if the writer returns no valid choice
    options = [fmt] + [f for f in fresh if f != fmt] + [f for f in fmts if f not in fresh and f != fmt]
    hooks = list(FORMATS["hook_styles"])
    hook = random.choice([h for h in hooks if h not in used["hook_style"]] or hooks)
    caps = PROFILE["look"]["caption_styles"]
    cap = random.choice([c for c in caps if c not in used["caption_style"]] or caps)
    off = set((profile.load().get("dials") or {}).get("series_off") or [])  # /dial series off <name>
    series = {k: v for k, v in FORMATS["series"].items() if pillar in v["pillars"] and k not in off}
    return {"format": fmt, "format_options": options, "recent_formats": used["format"] & set(fmts),
            "hook_style": hook, "caption_style": cap, "series_options": series}


def write(topic: dict | str) -> dict:
    t = topic if isinstance(topic, str) else json.dumps(topic, indent=2)
    pillar = topic.get("pillar", DEFAULT_PILLAR) if isinstance(topic, dict) else DEFAULT_PILLAR
    st = pick_style(pillar)
    series_txt = "\n".join(f'- "{k}": use when {v["when"]}' for k, v in st["series_options"].items()) or "- none"
    fmt_txt = "\n".join(f"- {f}: {FORMATS['formats'][f]['brief']}"
                         + (" (used by a recent reel - pick it only if it clearly fits best)" if f in st["recent_formats"] else "")
                         for f in st["format_options"])
    task = (f"Write the reel for this topic:\n{t}\n\n"
            f"FORMAT - research the story first, then choose the ONE format below that matches its real shape. "
            f"A single chain of events is a story: never invent a numbered list or a before/after that the facts "
            f"don't have. Set `format` to the name you chose.\n{fmt_txt}\n"
            f"OPENING ({st['hook_style']}): {FORMATS['hook_styles'][st['hook_style']]}\n"
            f"SERIES (set `series` to one of these only if it genuinely fits, else leave empty):\n{series_txt}\n"
            f"Set `hook_style` to the value above.")
    out = run_agent("writer", task, schemas.SCRIPT)
    if out.get("format") not in st["format_options"]:
        out["format"] = st["format"]
    out["hook_style"], out["caption_style"] = st["hook_style"], st["caption_style"]
    return out


FEEDBACK = {
    "hook": "The opening is weak. Rewrite the first line so it says plainly what the reel is about, with its most "
            "concrete fact, in at most 6 spoken words. No teasing.",
    "long": "It's too long / drags. Cut to 80-90 spoken words, remove the weakest beat, tighten every sentence.",
    "facts": "Re-verify every claim against the sources; remove anything not explicitly supported.",
    "visuals": "Choose stronger, more varied shots: more real screenshots/people, more striking image prompts.",
    "polish": "Polish it: plainer, shorter opening, punchier twist, more energy, remove ANY hedges or disclaimers from the narration "
              "('according to', 'reportedly', 'not peer reviewed', 'the report doesn't say'...). Keep every fact.",
}


FEEDBACK.update(PROFILE.get("feedback") or {})  # a channel can reword the revise buttons for its own tone


def revise(script: dict, feedback: str) -> dict:
    note = FEEDBACK.get(feedback, feedback)
    out = run_agent("writer", f"Revise this reel script. Creator feedback: {note}\nKeep its FORMAT ({script.get('format')}) "
                    f"and OPENING rule ({script.get('hook_style')}: {(FORMATS['hook_styles'].get(script.get('hook_style')) or next(iter(FORMATS['hook_styles'].values())))}).\n\nCurrent script:\n" + json.dumps(script, indent=2), schemas.SCRIPT)
    for k in ("format", "hook_style", "caption_style"):
        out[k] = script.get(k) or out.get(k)
    return out


def critique(script: dict) -> tuple[dict, dict]:
    out = run_agent("critic", "Check and fix this draft reel script:\n" + json.dumps(script, indent=2), schemas.CRITIC)
    final = out.get("script") if out["verdict"] == "revised" and out.get("script") else script
    for k in ("hook_style", "caption_style"):  # set by the engine, not in the Critic's schema: a revision must not drop them
        if script.get(k) and final.get(k) != script[k]:
            final = {**final, k: script[k]}
    return final, out


REPLAN = ("RE-PLAN THE VISUALS ONLY. The owner approved this narration word for word: keep `narration` and the words "
          "of every beat exactly as they are (you may move beat boundaries, but the beats must still join to the same "
          "narration, tags included). Re-plan every beat's shot, prompts, pages, highlights, stickers and graphics under "
          "the CURRENT channel rules - lists, designed graphics, real pages that state the line, literal pictures, "
          "nationalities, no fake writing. Leave title, caption, sources, lesson and takeaways as they are.\n")


def replan(script: dict) -> tuple[dict, dict]:
    """New shot plan for an approved script; the narration (and so the voice text) never changes."""
    out = run_agent("critic", REPLAN + "Script:\n" + json.dumps(script, indent=2), schemas.CRITIC)
    new = out.get("script") if out.get("script") else script
    fixed = {**script, "beats": new.get("beats", script["beats"]), "audio": script.get("audio", new.get("audio"))}
    if spoken_words(" ".join(b["text"] for b in fixed["beats"])) != spoken_words(script["narration"]):
        out.setdefault("notes", []).append("re-plan changed the words - kept the original shot plan")
        fixed["beats"] = script["beats"]
    return fixed, out


def apply_edits(script: dict, spec: dict) -> tuple[dict, list[str]]:
    """The owner's exact wording, applied in code - no agent rewrites anything.
      {"replace": [["old text", "new text"], ...]}  each old text must appear exactly once in the narration
      {"narration": "full new narration, [tags] included"}  replaces the whole voiceover
    Beats are patched in place when every change sits inside one beat; otherwise the critic re-splits the beats
    around the locked narration (replan). Returns (script, notes)."""
    import copy
    out, notes = copy.deepcopy(script), []
    if spec.get("narration"):
        out["narration"] = spec["narration"].strip()
        notes.append("whole narration replaced word for word")
        need_split = True
    else:
        need_split = False
        for old, new in spec.get("replace") or []:
            n = out["narration"].count(old)
            if n != 1:
                raise ValueError(f"'{old[:60]}' appears {n} times in the narration - it must appear exactly once")
            out["narration"] = out["narration"].replace(old, new)
            hits = [b for b in out["beats"] if old in b["text"]]
            if len(hits) == 1:
                hits[0]["text"] = hits[0]["text"].replace(old, new)
            else:
                need_split = True
            notes.append(f"replaced '{old[:60]}' -> '{new[:60]}'")
            if out.get("lesson") and old in out["lesson"]:
                out["lesson"] = out["lesson"].replace(old, new)
    if need_split or spoken_words(" ".join(b["text"] for b in out["beats"])) != spoken_words(out["narration"]):
        locked = out["narration"]
        out, critic = replan({**out})
        out["narration"] = locked
        if spoken_words(" ".join(b["text"] for b in out["beats"])) != spoken_words(locked):
            raise ValueError("could not fit the new narration into beats without changing words")
        notes.append("beats re-split around the new wording (words locked)")
    return out, notes


def spoken_words(text: str) -> list[str]:
    return TAG.sub(" ", text).split()


# Phrases where the narration announces its own structure instead of telling the story (owner: "pointless before,
# number one and after - not really human"). ONE list in pipeline/voice_rules.py, also shown to the Writer and Critic.
SIGNPOSTS = voice_rules.PATTERNS


def signposts(narration: str, numbers: bool = True) -> list[str]:
    text = " ".join(spoken_words(narration))
    hits = [m.group(0).strip(" .!?") for p in SIGNPOSTS for m in re.finditer(p, text, re.I)]
    starts = {w.lower() for w in re.findall(r"(?:^|[.!?]\s+)(Before|After|Now|Then)\b", text)}
    if "before" in starts and starts & {"after", "now"}:
        hits.append("sentences opening with 'Before' ... 'After/Now'")
    if len(qa := voice_rules.qa_pairs(text)) > 1:
        hits.append(f"{len(qa)} 'Question? Answer.' pairs ({' / '.join(qa)}) - keep at most one after the hook")
    if numbers and (nums := voice_rules.precise_numbers(text)):
        hits.append(f"numbers too precise for the ear ({' / '.join(nums)}) - round them (over twelve million, nearly a "
                    "quarter of a million) unless the exact figure is the point")
    return hits


OPENING_WORDS = 6  # the first beat: ~3 s at the voice's ~2 words a second (owner, 11 Dec: plain topic, no hook styles)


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
    if (k := len(spoken_words(script["beats"][0]["text"]))) > OPENING_WORDS:
        problems.append(f"the first beat has {k} spoken words (max {OPENING_WORDS}) - the opening only says plainly what "
                        "the reel is about; move the rest into the next beat")
    ac = PROFILE.get("audience_check") or {}
    if ac.get("words") and (aud := (script.get("audience") or "").lower()):
        said = " ".join(str(script.get(k) or "") for k in ("narration", "cta_hook", "caption", "share_line", "comment_prompt")).lower()
        wrong = [w for w in ac["words"] if not re.search(rf"\b{re.escape(w)}\b", aud) and re.search(rf"\b{re.escape(w)}\b", said)]
        if wrong and not any(re.search(rf"\b{re.escape(w)}\b", aud) for w in ac["words"]):
            problems.append(f"the reel is for '{script['audience']}' but says {', '.join(repr(w) for w in wrong)} - "
                            "rewrite those lines for this reel's audience; no company-setup angle the topic does not have")
    if sum(b["shot"] == "stat" for b in script["beats"]) > 1:
        problems.append("more than one stat beat")
    if sum(b["shot"] == "ai_video" for b in script["beats"]) > 1:
        problems.append("more than one ai_video beat")
    if hits := signposts(script["narration"], numbers=False):
        problems.append("narration announces its structure instead of telling the story ("
                        + "; ".join(f'"{h}"' for h in hits) + ") - rewrite those lines so the content itself moves "
                        "the story on, as a person would tell it; keep every fact and the word count")
    # a figure one of the reel's own sources states (a legal threshold, a tax rate) is exact on purpose (owner, 11 Dec)
    exact = set().union(*(voice_rules.figures(f"{s.get('title', '')} {s.get('note', '')}") for s in script.get("sources") or [] if isinstance(s, dict)))
    if nums := voice_rules.precise_numbers(" ".join(spoken_words(script["narration"])), exact):
        problems.append(f"numbers too precise for the ear ({' / '.join(nums)}) - round them (over twelve million, nearly a "
                        "quarter of a million) unless the exact figure is the point; a figure the sources state is kept")
    return problems
