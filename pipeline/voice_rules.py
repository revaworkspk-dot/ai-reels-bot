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
]
# Checked separately in code (needs two sentences): one sentence opening "Before…" and another "After…"/"Now…".
BEFORE_AFTER = '"Before, … After/Now, …" sentence pairs'

PATTERNS = [rx for _, rx in PHRASES]


def prompt_text() -> str:
    """The spoken examples, for the Writer/Critic prompts."""
    return ", ".join([label for label, _ in PHRASES] + [BEFORE_AFTER])
