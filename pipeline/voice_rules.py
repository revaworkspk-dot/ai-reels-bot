"""The ONE list of phrases that make narration sound like an AI template instead of a person (decisions 109-110).

Used in two ways, so they can never drift apart:
- the Writer and Critic prompts get the spoken examples as {{banned_phrases}} (profile.render fills it);
- script_engine.signposts() runs the patterns as a free check in code; a hit sends the script back to the Critic once.
To ban a new phrase, add ONE row here: (what the prompt shows, regex the code checks).
"""
from __future__ import annotations

PHRASES: list[tuple[str, str]] = [
    ('"number one / number two"', r"\bnumber (one|two|three|four|five|1|2|3|4|5)\b"),
    ('"First, … Second, … Finally, …" opening sentences', r"(?:^|[.!?]\s+)(first|second|third|fourth|finally|lastly)\b[,:]"),
    ('"firstly / secondly"', r"\b(firstly|secondly|thirdly)\b"),
    ('"step one"', r"\bstep (one|two|three|1|2|3)\b"),
    ('"Myth: … Reality: …"', r"(?:^|[.!?]\s+)(myth|reality)\s*[:.,]"),
    ('"here\'s the thing / twist / kicker / catch / crazy part"',
     r"\bhere'?s the (thing|twist|kicker|catch|crazy part|wild part|scary part|best part)\b"),
    ('"here\'s why / what / how"', r"\bhere'?s (why|what|how)\b"),
    ('"let\'s break it down / dive in / unpack"', r"\b(let'?s|let me) (break (it|this) down|explain|dive in|unpack)\b"),
    ('"but that\'s not all"', r"\b(but )?that'?s not all\b"),
    ('"plot twist"', r"\bplot twist\b"),
    ('"buckle up"', r"\bbuckle up\b"),
    ('"it all started with"', r"\bit (all )?started with\b"),
    ('"the craziest part?"', r"\bthe (best|craziest|scariest|wildest) part\?"),
    ('"let that sink in"', r"\blet that sink in\b"),
    ('"the result? / the catch?"', r"\bthe (result|catch)\?"),
    ('"game-changer"', r"\bgame[- ]changer\b"),
    ('"in a world where"', r"\bin a world where\b"),
    ('"that\'s exactly what we map / do for clients"', r"\bthat'?s exactly what we (map|do|handle|plan)\b"),
]
# Checked separately in code (need the whole narration):
BEFORE_AFTER = '"Before, … After/Now, …" sentence pairs'
QA_PAIRS = ('more than one short "Question? Answer." pair after the hook ("Unsure? Scan your passport…", '
            '"Setting up this winter? That\'s what we map…") - the hook may ask, the rest of the script at most once')
PRECISE = ('exact or decimal numbers in the voice ("twelve point two million", "241,000") - round them ("over '
           'twelve million") unless the exact figure is the point')
SHORT_QUESTION = r"(?:^|(?<=[.!?…]))\s*([^.!?…]{1,60}\?)(?=\s+\S)"  # a question of up to ~8 words, then more speech

PATTERNS = [rx for _, rx in PHRASES]


def prompt_text() -> str:
    """The spoken examples, for the Writer/Critic prompts."""
    return ", ".join([label for label, _ in PHRASES] + [BEFORE_AFTER, QA_PAIRS, PRECISE])


def qa_pairs(text: str) -> list[str]:
    """Short rhetorical 'Question? Answer.' pairs after the first sentence (the hook may be a question)."""
    import re
    qs = [m.group(1).strip() for m in re.finditer(SHORT_QUESTION, text) if len(m.group(1).split()) <= 8]
    first = re.split(r"(?<=[.!?…])\s+", text.strip(), maxsplit=1)[0].strip()
    return [q for q in qs if q != first]


_NUM_WORD = (r"(?:one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|"
             r"seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|zero)")


def precise_numbers(text: str) -> list[str]:
    """Numbers said more precisely than a person would ("twelve point two million", "12.29 million", "241,000").
    Years (1900-2099) and small numbers are fine."""
    import re
    hits = [m.group(0) for m in re.finditer(rf"\b{_NUM_WORD}(?:[- ]{_NUM_WORD})* point {_NUM_WORD}\b", text, re.I)]
    hits += [m.group(0) for m in re.finditer(r"\b\d+\.\d+\b", text)]
    for m in re.finditer(r"\b\d{1,3}(?:,\d{3})+\b|\b\d{4,}\b", text):
        n = m.group(0).replace(",", "")
        if 1900 <= int(n) <= 2099 and "," not in m.group(0):
            continue
        if len(n.rstrip("0")) >= 3:  # 241000 -> '241': three significant digits = too precise for the ear
            hits.append(m.group(0))
    hits += [m.group(0) for m in re.finditer(
        rf"\b{_NUM_WORD} hundred (?:and )?{_NUM_WORD}(?:[- ]{_NUM_WORD})? (?:thousand|million|billion)\b", text, re.I)]
    return hits
