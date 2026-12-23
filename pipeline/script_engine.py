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
    fmts = [f for f, v in FORMATS["formats"].items() if pillar in v["pillars"] and not v.get("on_request")] or \
        [f for f, v in FORMATS["formats"].items() if not v.get("on_request")]  # on_request: only when asked (interview)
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


def per_beat() -> bool:
    """profile `beat_visuals: "per_line"` (Shortlist, Brick & Mortar - decision 284): the format is only the reel's angle,
    caption style and label; every beat picks its own visual from its own words. Other channels (AI) are unchanged."""
    return PROFILE.get("beat_visuals") == "per_line"


PER_BEAT = ("THE FORMAT IS ONLY THE REEL'S ANGLE AND LABEL - IT NEVER DECIDES A PICTURE. Decide the visual of EACH beat on "
            "its own, from what that line actually says: a place -> its real photo or a map; a person -> their photo; an "
            "organisation's announcement -> its page; one number -> a `stat`; a rule or condition -> a `document` or the "
            "official page that states it; a spoken list -> a `checklist`; an order of events -> `steps`; two things the "
            "line itself sets side by side -> `compare`; a scene -> a literal picture. A comparison format does not make "
            "every beat a comparison, a list format does not make every beat a list. Each graphic kind at most once per "
            "reel. A graphic's headline, label or rows state the line's actual point (\"75% shareholders ki manzoori\"), "
            "never a filler phrase lifted from the words (\"Sab se aham\") and never a fact from another beat. A line that "
            "only points at a fact (\"this condition matters most\") is written so the fact is said in that same beat.\n")


INTERVIEW_PREFIX = re.compile(r"^\s*interview\s*[:\-]\s*", re.I)


def interview_topic(topic: dict | str) -> bool:
    """Interview reels (owner, 23 Dec 2026): a topic 'Interview: <question>' on a channel with a profile `cast`."""
    title = topic if isinstance(topic, str) else str(topic.get("title") or "")
    return bool(PROFILE.get("cast")) and bool(INTERVIEW_PREFIX.match(title))


def is_interview(script: dict) -> bool:
    return bool(PROFILE.get("cast")) and script.get("format") == "interview"


def interview_brief() -> str:
    c = PROFILE["cast"]
    h, g = c["host"]["name"], c["guest"]["name"]
    hf, gf = h.split()[0], g.split()[0]
    return (f"INTERVIEW FORMAT (owner, 23 Dec 2026): {h} (host, `speaker: host`) asks; {g} ({c['guest'].get('label', 'guest')}, "
            f"`speaker: guest`) answers. Every beat sets `speaker`. Write it as a real, warm conversation between colleagues: "
            f"- beat 1 is the host saying what the reel is about in at most 6 spoken words, as a plain question or statement "
            f"(the opening rule still applies); "
            f"- host beats are short plain questions in the viewer's own words (at most 12 words), shot `hook` with no "
            f"visual_prompt (the host's picture is his portrait card - no picture is made); the host never answers, never "
            f"pitches and never gives the desk line; "
            f"- guest beats answer: the rule, the steps, the catch, short spoken sentences (at most 14 words each), one idea "
            f"per beat; each guest beat sets `fact`: the beat's point as an on-screen headline (at most 9 words, a statement, "
            f"exact numbers, no hedge), and its shot shows what the line says (the official page, the document, a real photo, "
            f"a logo) as usual; "
            f"- alternate host and guest; 2-3 guest beats may follow each other when the answer needs it; "
            f"- the guest says the 'From our desk:' line (we, the desk - never 'I'), near the end; the last spoken line is the "
            f"guest's; no names spoken, no greetings, no 'great question', no 'thanks {gf}'; "
            f"- `narration` is exactly the beats' texts joined in order; 90-150 spoken words in all. "
            f"The narration stays clean (no hedges): what the official sources do not confirm is left out, not hedged.\n")


def write(topic: dict | str) -> dict:
    iv = interview_topic(topic)
    if iv:  # the 'Interview:' prefix is the switch, not part of the subject
        topic = INTERVIEW_PREFIX.sub("", topic) if isinstance(topic, str) else {**topic, "title": INTERVIEW_PREFIX.sub("", topic["title"])}
    t = topic if isinstance(topic, str) else json.dumps(topic, indent=2)
    pillar = topic.get("pillar", DEFAULT_PILLAR) if isinstance(topic, dict) else DEFAULT_PILLAR
    st = pick_style(pillar)
    if iv:
        st = {**st, "format": "interview", "format_options": ["interview"], "recent_formats": set()}
    series_txt = "\n".join(f'- "{k}": use when {v["when"]}' for k, v in st["series_options"].items()) or "- none"
    fmt_txt = "\n".join(f"- {f}: {FORMATS['formats'][f]['brief']}"
                         + (" (used by a recent reel - pick it only if it clearly fits best)" if f in st["recent_formats"] else "")
                         for f in st["format_options"])
    task = (f"Write the reel for this topic:\n{t}\n\n"
            + (f"FORMAT - research the story first, then choose the ONE format below that matches its real shape. "
               f"A single chain of events is a story: never invent a numbered list or a before/after that the facts "
               f"don't have. Set `format` to the name you chose.\n{fmt_txt}\n" if not iv else
               "FORMAT: set `format` to \"interview\".\n" + interview_brief())
            + (PER_BEAT if per_beat() else "") +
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
    if is_interview(script):
        note += "\n" + interview_brief()
    out = run_agent("writer", f"Revise this reel script. Creator feedback: {note}\n"
                    + (f"Keep its format label ({script.get('format')}) - it is only the angle; every beat's visual follows its own words. "
                       if per_beat() else f"Keep its FORMAT ({script.get('format')}) ") +
                    f"and OPENING rule ({script.get('hook_style')}: {(FORMATS['hook_styles'].get(script.get('hook_style')) or next(iter(FORMATS['hook_styles'].values())))}).\n\nCurrent script:\n" + json.dumps(script, indent=2), schemas.SCRIPT)
    for k in ("format", "hook_style", "caption_style"):
        out[k] = script.get(k) or out.get(k)
    return out


def critique(script: dict) -> tuple[dict, dict]:
    out = run_agent("critic", (PER_BEAT_CHECK if per_beat() else "")
                    + ("Keep it an interview: every beat keeps its `speaker` and guest beats their `fact`. " + interview_brief()
                       if is_interview(script) else "") + "Check and fix this draft reel script:\n"
                    + json.dumps(script, indent=2), schemas.CRITIC)
    final = out.get("script") if out["verdict"] == "revised" and out.get("script") else script
    for k in ("hook_style", "caption_style", "format"):  # set by the engine, not in the Critic's schema: a revision must not drop them
        if script.get(k) and final.get(k) != script[k]:
            final = {**final, k: script[k]}
    return final, out


PER_BEAT_CHECK = ("ALSO CHECK EVERY BEAT'S VISUAL AGAINST ITS OWN WORDS (decision 284): the format is only a label. A beat "
                  "whose shot follows the format instead of its line (a compare under a line that compares nothing, a list "
                  "under a single fact), a graphic whose headline is filler (\"Sab se aham\") instead of the fact, or a "
                  "second graphic of the same kind is an error you must fix.\n")


REPLAN = ("RE-PLAN THE VISUALS ONLY. The owner approved this narration word for word: keep `narration` and the words "
          "of every beat exactly as they are (you may move beat boundaries, but the beats must still join to the same "
          "narration, tags included). Re-plan every beat's shot, prompts, pages, highlights, stickers and graphics under "
          "the CURRENT channel rules - lists, designed graphics, real pages that state the line, literal pictures, "
          "nationalities, no fake writing. Leave title, caption, sources, lesson and takeaways as they are.\n")


def replan(script: dict) -> tuple[dict, dict]:
    """New shot plan for an approved script; the narration (and so the voice text) never changes."""
    out = run_agent("critic", REPLAN + (PER_BEAT_CHECK if per_beat() else "") + "Script:\n" + json.dumps(script, indent=2), schemas.CRITIC)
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
      {"hook": 2}  channels with hook options (decision 239): option 2 (0-based) becomes the spoken hook (beat 0)
    Beats are patched in place when every change sits inside one beat; otherwise the critic re-splits the beats
    around the locked narration (replan). Returns (script, notes)."""
    import copy
    out, notes = copy.deepcopy(script), []
    if spec.get("hook") is not None and not isinstance(spec["hook"], bool):
        return pick_hook(out, int(spec["hook"]))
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
    if out.get("hook_options") is not None:  # keep the channel's hook fields true to what is now spoken
        said = " ".join(spoken_words(out["beats"][0]["text"]))
        if _norm(said.split()) != _norm(spoken_words(out.get("hook") or "")):
            out["hook"] = said
            out["hook_options"] = ([said] + [o for o in out["hook_options"] if _norm(o.split()) != _norm(said.split())])[:5]
    return out, notes


def pick_hook(script: dict, i: int) -> tuple[dict, list[str]]:
    """The owner picked hook option i on the card: it becomes beat 0 and the start of the narration, word for word.
    Nothing else is rewritten (no agent call). Returns (script, notes)."""
    opts = script.get("hook_options") or []
    if not 0 <= i < len(opts):
        raise ValueError(f"there is no hook option {i + 1} (this script has {len(opts)})")
    b0 = script["beats"][0]["text"]
    if not script["narration"].startswith(b0):
        raise ValueError("the narration does not start with the first beat - cannot swap the hook safely")
    tags = re.match(r"^((?:\[[^\]]+\]\s*)*)", b0).group(1)
    new0 = tags + opts[i].strip()
    script["beats"][0]["text"] = new0
    script["narration"] = new0 + script["narration"][len(b0):]
    script["hook"] = opts[i].strip()
    script["hook_options"] = [opts[i]] + [o for j, o in enumerate(opts) if j != i]
    return script, [f"hook option {i + 1} chosen: '{opts[i][:80]}'"]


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
    rules = PROFILE.get("script_rules") or {}  # channel-only script format (LooseGravel360, decision 239); {} = engine checks
    if rules:
        problems += format_problems(script, rules)
    elif PROFILE.get("narration_words"):  # a channel's own range [min, max] (Brick & Mortar Global, owner 18 Dec)
        lo, hi = PROFILE["narration_words"][:2]
        if not lo <= n <= hi:
            problems.append(f"narration has {n} spoken words (allowed {lo}-{hi}) - "
                            + ("cut filler, never facts or context" if n > hi else "it is too thin - add the missing context"))
    elif not 70 <= n <= 105:
        problems.append(f"narration has {n} spoken words (target 80-100, max 105) - cut it down")
    REAL = {"screenshot", "website", "logo", "logo_vs", "person", "versus", "photo", "broll", "collage", "stat"}
    real = sum(b["shot"] in REAL for b in script["beats"])
    if real * 2 < len(script["beats"]):
        problems.append(f"only {real}/{len(script['beats'])} real-world shots (need at least half)")
    if not rules and (k := len(spoken_words(script["beats"][0]["text"]))) > OPENING_WORDS:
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
    if not rules.get("exact_numbers") and (nums := voice_rules.precise_numbers(" ".join(spoken_words(script["narration"])), exact)):
        problems.append(f"numbers too precise for the ear ({' / '.join(nums)}) - round them (over twelve million, nearly a "
                        "quarter of a million) unless the exact figure is the point; a figure the sources state is kept")
    return problems


# ---------------------------------------------------------------- channel script format (decision 239)
# A channel's profile.json -> script_rules replaces the engine's word count and opening check with its own format:
# hook (with 3-5 options) + body + outro, a spoken poll, parts. AI and Shortlist have no script_rules: nothing changes.
def _norm(words: list[str]) -> list[str]:
    return [w for w in (re.sub(r"[^\w']", "", x.lower()) for x in words) if w]


def format_problems(script: dict, r: dict) -> list[str]:
    out = []
    words = spoken_words(script.get("narration") or "")
    beats = script.get("beats") or [{"text": ""}]
    hook, opts = script.get("hook") or "", script.get("hook_options") or []
    hw = r.get("hook_words_max", 12)
    lo, hi = (r.get("hook_options") or [3, 5])[:2]
    if not lo <= len(opts) <= hi:
        out.append(f"{len(opts)} hook options (need {lo}-{hi}) - write {lo}-{hi} different opening statements, best first")
    for i, o in enumerate(opts):
        if len(spoken_words(o)) > hw:
            out.append(f"hook option {i + 1} has {len(spoken_words(o))} words (max {hw}): \"{o}\"")
        if "?" in o or re.search(r"\bkya aap jaante|\bkaun (hai|hain|tha|thi|the)\b", o, re.I):
            out.append(f"hook option {i + 1} asks instead of stating the fact: \"{o}\" - state the fact directly")
    if opts and _norm(spoken_words(hook)) != _norm(spoken_words(opts[0])):
        out.append("`hook` is not hook_options[0] - the spoken hook must be the first option")
    if _norm(spoken_words(beats[0]["text"])) != _norm(spoken_words(hook)):
        out.append(f"the first beat is not the hook (beat 0: \"{TAG.sub('', beats[0]['text']).strip()}\", hook: \"{hook}\") - beat 0 says exactly the hook")
    if (k := len(spoken_words(beats[0]["text"]))) > hw:
        out.append(f"the first beat has {k} spoken words (max {hw}) - the hook states the fact in at most {hw} words")
    outro = spoken_words(script.get("outro") or "")
    poll = script.get("poll") or {}
    q, cta = poll.get("question") or "", r.get("poll_cta", "")
    if not outro or _norm(words[-len(outro):]) != _norm(outro):
        out.append("the narration does not end with `outro` - the last words spoken must be exactly the outro")
    with_poll = bool(cta) and " ".join(_norm(spoken_words(cta))) in " ".join(_norm(outro))
    cap = r.get("outro_poll_words_max", 24) if with_poll else r.get("outro_words_max", 16)
    if len(outro) > cap:
        out.append(f"outro has {len(outro)} spoken words (max {cap}{' with the poll' if with_poll else ''}) - shorten the follow line")
    body = len(words) - len(outro) if outro and _norm(words[-len(outro):]) == _norm(outro) else len(words)
    if body > r.get("body_words_max", 80):
        out.append(f"hook + body has {body} spoken words (max {r.get('body_words_max', 80)}) - make the idea smaller (later parts in "
                   "next_parts), cut only filler, never facts")
    elif body < r.get("body_words_min", 0):
        out.append(f"hook + body has only {body} spoken words (min {r['body_words_min']}) - explain the fact and give the payoff")
    if cta and not with_poll:
        out.append(f"the outro must end with the poll question and \"{cta}.\"")
    elif cta and not " ".join(_norm(outro)).endswith(" ".join(_norm(spoken_words(cta)))):
        out.append(f"\"{cta}.\" must be the very last words")
    if q:
        if len(spoken_words(q)) > r.get("poll_question_words_max", 10):
            out.append(f"poll question has {len(spoken_words(q))} words (max {r.get('poll_question_words_max', 10)}): \"{q}\"")
        if not q.strip().endswith("?"):
            out.append("the poll question must end with '?'")
        if " ".join(_norm(spoken_words(q))) not in " ".join(_norm(outro)):
            out.append("the poll question is not spoken in the outro - say exactly poll.question before the poll call")
    else:
        out.append("no poll question")
    po = poll.get("options") or []
    plo, phi = (r.get("poll_options") or [2, 4])[:2]
    if not plo <= len(po) <= phi:
        out.append(f"{len(po)} poll options (need {plo}-{phi})")
    mx = r.get("poll_option_chars_max", 25)
    out += [f"poll option \"{o}\" has {len(o)} characters (max {mx})" for o in po if len(o) > mx]
    part, total = script.get("part"), script.get("part_total")
    if not (isinstance(part, int) and isinstance(total, int) and 1 <= part <= total):
        out.append(f"part / part_total must be whole numbers with 1 <= part <= part_total (got {part} / {total})")
    srcs = [s for s in script.get("sources") or [] if isinstance(s, dict)]
    wiki = sum("wikipedia.org" in (s.get("url") or "") for s in srcs)
    if wiki > r.get("wikipedia_max", 1):
        out.append(f"{wiki} Wikipedia sources (max {r.get('wikipedia_max', 1)}) - use news articles and official pages")
    if srcs and wiki == len(srcs):
        out.append("Wikipedia is the only source - add at least one real news article")
    if len(script.get("hashtags") or []) > r.get("hashtags_max", 99):
        out.append(f"{len(script['hashtags'])} hashtags (max {r['hashtags_max']}, one of them the location tag)")
    said = " ".join([script.get("narration") or "", script.get("caption") or "", script.get("share_line") or "",
                     script.get("comment_prompt") or ""])
    if bait := [m.group(0) for p in r.get("bait") or [] for m in re.finditer(p, said, re.I)]:
        out.append(f"engagement bait ({' / '.join(bait)}) - remove it; the only ask is the follow line and the poll")
    return out
