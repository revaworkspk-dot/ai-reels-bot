"""Roman Urdu narration -> Urdu-script voice text, word for word (decision 241; LooseGravel360 phase 2, Brick & Mortar Global).

The script, the captions and the screen stay Roman Urdu. Only the text sent to the voice is Urdu script (English words
the speaker says in English stay in Latin letters), with language code `ur`. Each Roman word becomes one spoken form,
which may be several words ("360" -> "تھری سکسٹی"); the voice's word timings are merged back so every caption word
is the Roman word, timed to how it was said.

Spellings come from, in order: the channel's own fixes (profile.json -> pronunciation_ur, {"roman": "urdu"}; a fix
applies to every later reel), then one Claude call for the rest of the words.
Used only when a channel's profile has "tts_language": "ur" (AI and Shortlist: unchanged).
"""
from __future__ import annotations

import re

from pipeline.elevenlabs_client import TimedWord

TAG = re.compile(r"^\[[A-Za-z ]+\]$")
EDGE = re.compile(r"^(\W*)(.*?)(\W*)$", re.S)

SYSTEM = """You turn Roman Urdu (Urdu written in Latin letters, Pakistani social-media style) into the text a
text-to-speech voice reads, word by word.
For each word give its spoken form:
- an Urdu word -> the same word in correct Urdu script (Nastaliq letters), common modern spelling, no diacritics unless
  the word is ambiguous without them ("ke" -> "کے", "hai" -> "ہے", "mein" -> "میں", "naya" -> "نیا").
- an English word a Pakistani says in English (plot, society, sector, interchange, airport, highway, master plan,
  overseas, possession, glacier) -> keep it in Latin letters exactly as written.
- a number or a number with letters -> the words a Pakistani would say, in Urdu script for Urdu numbers
  ("3,600" -> "چھتیس سو", "2026" -> "دو ہزار چھبیس", "5" -> "پانچ"), English words for English codes ("M-2" ->
  "M two", "360" -> "three sixty"), unit words as spoken ("km" -> "کلومیٹر").
- names of places and people -> Urdu script as Pakistanis write them ("Islamabad" -> "اسلام آباد",
  "Rawalpindi" -> "راولپنڈی", "Fateh Jang" words separately), acronyms said letter by letter in Latin ("CDA" -> "C D A").
- the same Roman spelling can be different Urdu words: spell each one by its meaning in that place ("ke" = "of" ->
  "کے", "ke" = "that" -> "کہ"; "ki" -> "کی" or "کہ"; "se" -> "سے"; "yeh" -> "یہ").
Never translate, never add or drop a word, never change the meaning. Return every word you were given."""

SCHEMA = {
    "type": "object",
    "properties": {"words": {"type": "array", "items": {
        "type": "object", "properties": {"n": {"type": "integer"}, "roman": {"type": "string"}, "spoken": {"type": "string"}},
        "required": ["n", "roman", "spoken"]}}},
    "required": ["words"],
}


def _core(token: str) -> tuple[str, str, str]:
    return EDGE.match(token).groups()


def ask_claude(words: list[str], context: str) -> list[str]:
    """The spoken form of each word, in order. Every occurrence is spelled in its own place in the sentence: the same
    Roman word can be two Urdu words ("hai ke capital" -> کہ, "Haripur ke kuch" -> کے)."""
    from pipeline import claude_cli
    task = ("Sentence for context (do not return it):\n" + context +
            "\n\nGive the spoken form of each numbered word, as it is used in that place in the sentence. Return n, the "
            "word and its spoken form for every line:\n" + "\n".join(f"{i}. {w}" for i, w in enumerate(words, 1)))
    out = claude_cli.run_agent("helper", task, SCHEMA, tools="", timeout=300, system=SYSTEM, max_turns=3)
    by_n = {int(w["n"]): w["spoken"].strip() for w in out.get("words", []) if w.get("spoken")}
    return [by_n.get(i, "") for i in range(1, len(words) + 1)]


def convert(text: str, fixes: dict[str, str] | None = None, ask=None) -> tuple[str, list[str], list[int]]:
    """Returns (voice text, the Roman tokens, how many voice words each Roman token became).
    Voice tags ("[warm]") pass through unchanged. A word with no spelling stays in Latin letters (read as written)."""
    fixes = {k.lower(): v for k, v in (fixes or {}).items()}
    toks = text.split()
    need = [i for i, t in enumerate(toks) if not TAG.match(t) and _core(t)[1] and _core(t)[1].lower() not in fixes]
    got = (ask or ask_claude)([_core(toks[i])[1] for i in need], text) if need else []
    found = {i: g for i, g in zip(need, got) if g}
    spoken, groups = [], []
    for i, t in enumerate(toks):
        if TAG.match(t):
            out = t
        else:
            lead, core, trail = _core(t)
            say = fixes.get(core.lower()) or found.get(i) or core
            say = re.sub(r"\s+", " ", say).strip() or core
            out = f"{lead}{say}{trail}"
        spoken.append(out)
        groups.append(len(out.split()))
    return " ".join(spoken), toks, groups


def regroup(words: list[TimedWord], toks: list[str], groups: list[int]) -> list[TimedWord]:
    """Voice word timings (Urdu script) -> one timed word per Roman token, carrying the Roman text."""
    def merge(tk: list[str], gr: list[int]) -> list[TimedWord]:
        out, i = [], 0
        for t, n in zip(tk, gr):
            part = words[i:i + n]
            out.append(TimedWord(t, part[0].start, part[-1].end))
            i += n
        return out

    if sum(groups) == len(words):
        return merge(toks, groups)
    plain = [(t, g) for t, g in zip(toks, groups) if not TAG.match(t)]  # the voice may leave the tags out of its timings
    if sum(g for _, g in plain) == len(words):
        return merge([t for t, _ in plain], [g for _, g in plain])
    # last resort (the voice split or joined a word differently): share the take's time out by each word's length
    if not words:
        return []
    plain_toks = [t for t, _ in plain] or toks
    start, end = words[0].start, words[-1].end
    weights = [max(len(_core(t)[1]), 1) for t in plain_toks]
    total, acc, out = sum(weights), 0, []
    for t, w in zip(plain_toks, weights):
        a = start + (end - start) * acc / total
        acc += w
        out.append(TimedWord(t, round(a, 3), round(start + (end - start) * acc / total, 3)))
    return out


def speak(el, text: str, voice_id: str, style: dict, fixes: dict[str, str] | None = None, language: str = "ur",
          display: list[str] | None = None) -> tuple[bytes, list[TimedWord], str]:
    """Voice a Roman Urdu text. Returns (mp3, Roman word timings, the Urdu-script text that was sent).
    display: the Roman tokens to show (same count as text's tokens), e.g. with the script's original capitals."""
    voice_text, toks, groups = convert(text, fixes)
    if display and len(display) == len(toks):
        toks = display
    audio, words = el.tts_with_timestamps(voice_text, voice_id, language=language, **style)
    return audio, regroup(words, toks, groups), voice_text
