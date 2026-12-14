"""Footage mode (phase 1): the owner's own talking-to-camera phone clips -> one cut, captioned reel for approval.

  python pipeline/footage.py make      # download -> normalise -> speech-to-text -> edit plan (Claude) -> guards -> cut
  python pipeline/footage.py notify    # the preview card in Discord (Publish / slots / Pick a time / Re-cut / Kill)

env (make): CHANNEL, FOOTAGE_URLS (one http(s) link a line: Discord attachments, Google Drive or Dropbox share links),
FOOTAGE_NOTE (the owner's free text, e.g. "keep under 40s, title: 5 marla plots ready"), ELEVENLABS_API_KEY,
CLAUDE_CODE_OAUTH_TOKEN, GITHUB_RUN_ID.

A re-cut: when work/footage/transcript.json already exists (the workflow restored the previous run's work/footage/),
download, normalising and speech-to-text are skipped - only the edit is planned again with the new FOOTAGE_NOTE, so a
re-cut costs no ElevenLabs credits.

"Without mistakes" is the core rule: the model only proposes word ranges, a title and a caption. Everything it decides
passes deterministic guards (pure functions below, unit-tested in tests/test_footage.py): ranges are validated, cuts
fall only on word boundaries, pauses are tightened without touching words, the length limit drops from the end with a
note, retimed words are checked, every number or watch word not in channels/<id>/claims.json is listed for the owner,
and a title/caption can never carry a number nobody said. The owner's words are never silently removed - only flagged.

Logs are public (public repo): never print a link. Discord CDN links carry signed parameters; every message that can
reach the log goes through redact().
"""
from __future__ import annotations

import json
import math
import os
import random
import re
import subprocess
import sys
import time
import traceback
from pathlib import Path
from urllib.parse import parse_qs, urlencode, urlparse, urlunparse

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

GEN = ROOT / "render" / "public" / "gen"
WORK = ROOT / "work"
FOOT = WORK / "footage"
FPS = 30
W, H = 1080, 1920
LEAD, TAIL = 0.06, 0.10  # seconds kept before the first / after the last word of a kept range
MERGE_GAP = 0.12  # segments of one clip closer than this become one (no jump cut for nothing)
FADE = 0.015  # audio fade at every cut (no clicks)
STT_URL = "https://api.elevenlabs.io/v1/speech-to-text"
# Scribe is billed per hour of audio. The credit figure is APPROXIMATE (shown on the card as an estimate only - the
# ElevenLabs usage page has the real number); a channel can correct it with footage.stt_credits_per_minute.
STT_CREDITS_PER_MINUTE = 100
MAX_DOWNLOAD_BYTES = 2 * 1024 ** 3

DEFAULTS = {
    "stt_model": "scribe_v1",
    "language": None,  # None = auto-detect
    "max_seconds": 75,
    "min_seconds": 5,
    "pause_keep": 0.35,
    "max_raw_seconds": 900,  # all clips together; longer = refused before any credits are spent
    "music_query": "calm corporate real estate",
    "music_fallback": "curious lo-fi electronic",  # shared-library music text when the query finds nothing
    "music_url": "",  # a fixed track (URL or gen/ path) instead of a library search
    "music_volume": 0.22,
    "music_duck": 0.08,
    "claims_file": "claims.json",
    "stt_credits_per_minute": STT_CREDITS_PER_MINUTE,
    "outro": {"name": "", "role": "", "cta": "", "action": "", "contact": "", "duration": 3.2},
}
DEFAULT_WATCH = ["approved", "noc", "possession", "guaranteed", "return", "profit", "%", "lakh", "crore", "price"]


class FootageError(RuntimeError):
    """A clear, owner-readable reason the reel was not made."""


# ====================================================================== settings
def settings(p: dict | None = None) -> dict:
    """The channel's `footage` block over the defaults (any key may be missing)."""
    f = dict((p or {}).get("footage") or {})
    out = {**DEFAULTS, **{k: v for k, v in f.items() if v is not None or k == "language"}}
    out["outro"] = {**DEFAULTS["outro"], **(f.get("outro") or {})}
    for k in ("max_seconds", "min_seconds", "pause_keep", "max_raw_seconds", "music_volume", "music_duck", "stt_credits_per_minute"):
        out[k] = float(out[k])
    out["outro"]["duration"] = float(out["outro"].get("duration") or 3.2)
    return out


def load_claims(p: dict | None, cfg: dict) -> dict | None:
    """channels/<id>/claims.json, or None when the channel has none (then every number and watch word is listed)."""
    if not p or not p.get("dir"):
        return None
    f = Path(p["dir"]) / (cfg.get("claims_file") or "claims.json")
    if not f.exists():
        return None
    try:
        c = json.loads(f.read_text())
    except json.JSONDecodeError as e:
        raise FootageError(f"{f.name} is not valid JSON: {e}") from None
    return {"allowed_numbers": list(c.get("allowed_numbers") or []), "allowed_claims": list(c.get("allowed_claims") or []),
            "watch_words": list(c.get("watch_words") or DEFAULT_WATCH)}


def note_rules(note: str, cfg: dict) -> dict:
    """Deterministic reading of the owner's note: `title: ...` is used word for word; "under 40s" lowers the limit."""
    out = {"title": None, "max_seconds": cfg["max_seconds"]}
    m = re.search(r"\btitle\s*[:=]\s*([^\n;,]+)", note or "", re.I)
    if m and m.group(1).strip(" \"“”'"):
        out["title"] = m.group(1).strip().strip("\"“”'").strip()[:80]
    m = re.search(r"\b(?:under|max(?:imum)?|below|less than|within|at most|upto|up to)\s*(\d{1,3})\s*(?:s|sec|secs|seconds)\b", note or "", re.I)
    if m:
        out["max_seconds"] = float(max(5, min(180, int(m.group(1)))))
    return out


# ====================================================================== logging without links
_URL_RE = re.compile(r"https?://[^\s'\"<>)\]]+", re.I)


def redact(text) -> str:
    """Every link becomes <host link>: signed query strings never reach the public log."""
    def sub(m: re.Match) -> str:
        host = urlparse(m.group(0)).hostname or "link"
        return f"<{host} link>"
    return _URL_RE.sub(sub, str(text))


def log(msg) -> None:
    print(redact(msg), flush=True)


# ====================================================================== share links
_DRIVE_HOSTS = ("drive.google.com", "docs.google.com", "drive.usercontent.google.com")


def drive_id(url: str) -> str | None:
    u = urlparse(url.strip())
    if (u.hostname or "").lower() not in _DRIVE_HOSTS:
        return None
    m = re.search(r"/(?:file/)?d/([A-Za-z0-9_-]{10,})", u.path)
    if m:
        return m.group(1)
    q = parse_qs(u.query)
    return (q.get("id") or [None])[0]


def direct_url(url: str) -> tuple[str, str]:
    """(kind, url to fetch): Google Drive -> the direct download address; Dropbox -> dl=1; anything else unchanged."""
    url = url.strip()
    did = drive_id(url)
    if did:
        return "drive", f"https://drive.usercontent.google.com/download?id={did}&export=download&confirm=t"
    u = urlparse(url)
    host = (u.hostname or "").lower()
    if host == "dropbox.com" or host.endswith(".dropbox.com"):
        q = {k: v[0] for k, v in parse_qs(u.query, keep_blank_values=True).items()}
        q.pop("raw", None)
        q["dl"] = "1"
        return "dropbox", urlunparse(u._replace(query=urlencode(q)))
    return "direct", url


def parse_urls(text: str) -> list[str]:
    out = []
    for tok in re.split(r"\s+", text or ""):
        tok = tok.strip().strip("<>")
        if re.match(r"^https?://", tok, re.I) and tok not in out:
            out.append(tok)
    return out


# ====================================================================== the guards (pure)
def _is_int(x) -> bool:
    return isinstance(x, int) and not isinstance(x, bool)


def validate_keep(keep: list, clips: list[dict]) -> tuple[list[dict], list[str]]:
    """Valid keep ranges in plan order; invalid ones are dropped with a QA note."""
    ranges, notes = [], []
    for n, r in enumerate(keep or [], 1):
        c, a, b = (r or {}).get("clip"), (r or {}).get("first_word"), (r or {}).get("last_word")
        why = None
        if not (_is_int(c) and _is_int(a) and _is_int(b)):
            why = "not whole numbers"
        elif not 0 <= c < len(clips):
            why = f"clip {c + 1} does not exist"
        elif not (0 <= a < len(clips[c]["words"]) and 0 <= b < len(clips[c]["words"])):
            why = f"word numbers outside clip {c + 1} (it has {len(clips[c]['words'])} words)"
        elif a > b:
            why = "first word after last word"
        elif any(x["clip"] == c and not (b < x["first"] or a > x["last"]) for x in ranges):
            why = "overlaps another kept part of the same clip"
        if why:
            notes.append(f"Edit plan: ignored kept part {n} ({why}).")
            continue
        ranges.append({"clip": c, "first": a, "last": b})
    return ranges, notes


def range_to_cut(words: list[dict], first: int, last: int, clip_dur: float, lead: float = LEAD, tail: float = TAIL) -> tuple[float, float]:
    """Time cut on word boundaries: a little air around the words, never reaching past the middle of the gap to the
    neighbouring word (kept or not), never outside the clip."""
    s = words[first]["start"] - lead
    if first > 0:
        s = max(s, (words[first - 1]["end"] + words[first]["start"]) / 2)
    e = words[last]["end"] + tail
    if last + 1 < len(words):
        e = min(e, (words[last]["end"] + words[last + 1]["start"]) / 2)
    s, e = max(0.0, s), min(clip_dur, e)
    if e <= s:  # degenerate timings from speech-to-text: fall back to the words themselves
        s, e = max(0.0, words[first]["start"]), min(clip_dur, max(words[last]["end"], words[first]["start"] + 1 / FPS))
    return s, e


def tighten(words: list[dict], clip: int, first: int, last: int, start: float, end: float, pause_keep: float) -> list[dict]:
    """Split a kept range at every pause longer than 2*pause_keep so that only pause_keep of it remains. Words are never cut."""
    segs, cur_s, cur_first = [], start, first
    for i in range(first, last):
        gap = words[i + 1]["start"] - words[i]["end"]
        if gap > 2 * pause_keep:
            segs.append({"clip": clip, "start": cur_s, "end": words[i]["end"] + pause_keep / 2, "first": cur_first, "last": i})
            cur_s, cur_first = words[i + 1]["start"] - pause_keep / 2, i + 1
    segs.append({"clip": clip, "start": cur_s, "end": end, "first": cur_first, "last": last})
    return segs


def merge_segments(segs: list[dict], gap: float = MERGE_GAP) -> list[dict]:
    """Consecutive segments of the same clip, in spoken order and closer than `gap`, become one."""
    out: list[dict] = []
    for s in segs:
        p = out[-1] if out else None
        if p and p["clip"] == s["clip"] and s["first"] > p["last"] and s["start"] - p["end"] < gap and s["start"] >= p["start"]:
            p["end"], p["last"] = max(p["end"], s["end"]), s["last"]
        else:
            out.append(dict(s))
    return out


def quantise(segs: list[dict], clip_durs: list[float]) -> list[dict]:
    """Cut points on whole frames (talk.mp4 is 30 fps CFR), at least one frame long, inside the clip."""
    out = []
    for s in segs:
        last_frame = math.floor(clip_durs[s["clip"]] * FPS + 1e-6)
        a = max(0, round(s["start"] * FPS))
        b = min(last_frame, round(s["end"] * FPS))
        if b <= a:
            b = min(last_frame, a + 1)
        if b <= a:
            continue
        out.append({**s, "start": a / FPS, "end": b / FPS})
    return out


def seg_frames(s: dict) -> int:
    return round((s["end"] - s["start"]) * FPS)


def total_seconds(segs: list[dict]) -> float:
    return sum(seg_frames(s) for s in segs) / FPS


def plan_segments(ranges: list[dict], clips: list[dict], pause_keep: float) -> list[dict]:
    """Valid ranges -> frame-exact segments: word-boundary cuts, tightened pauses, merged neighbours."""
    segs = []
    for r in ranges:
        c = clips[r["clip"]]
        s, e = range_to_cut(c["words"], r["first"], r["last"], c["duration"])
        segs += tighten(c["words"], r["clip"], r["first"], r["last"], s, e, pause_keep)
    durs = [c["duration"] for c in clips]
    return merge_segments(quantise(merge_segments(segs), durs))


_SENT_END = re.compile(r"[.?!۔؟]$")


def enforce_length(segs: list[dict], clips: list[dict], max_s: float, min_s: float) -> tuple[list[dict], list[str]]:
    """Keep the plan's order; over the limit, drop from the end (on a word boundary, a sentence end when one fits) and
    say what was dropped. Under the minimum: refuse."""
    out, total, notes, dropped = [], 0.0, [], []
    for i, s in enumerate(segs):
        d = seg_frames(s) / FPS
        if total + d <= max_s + 1e-6:
            out.append(s)
            total += d
            continue
        words = clips[s["clip"]]["words"]
        last_frame = math.floor(clips[s["clip"]]["duration"] * FPS + 1e-6)
        fits = []
        for j in range(s["first"], s["last"] + 1):
            e = min(s["end"], words[j]["end"] + TAIL)
            if j + 1 < len(words):
                e = min(e, (words[j]["end"] + words[j + 1]["start"]) / 2)
            e = min(last_frame, round(e * FPS)) / FPS
            if e > s["start"] and total + (e - s["start"]) <= max_s + 1e-6:
                fits.append((j, e))
        sent = [f for f in fits if _SENT_END.search(words[f[0]]["text"].strip())]
        pick = (sent or fits or [None])[-1]
        if pick:
            j, e = pick
            out.append({**s, "end": e, "last": j})
            total += round((e - s["start"]) * FPS) / FPS
            dropped += [w["text"] for w in words[j + 1:s["last"] + 1]]
        else:
            dropped += [w["text"] for w in words[s["first"]:s["last"] + 1]]
        for t in segs[i + 1:]:
            dropped += [w["text"] for w in clips[t["clip"]]["words"][t["first"]:t["last"] + 1]]
        break
    if dropped:
        txt = " ".join(dropped)
        notes.append(f"Cut to {total:.0f} s (limit {max_s:.0f} s); the bot dropped: “{txt[:220]}{'…' if len(txt) > 220 else ''}”")
    if total < min_s - 1e-6:
        raise FootageError(f"The cut is only {total:.1f} s long (the minimum is {min_s:.0f} s). Send a longer clip or say what to keep.")
    return out, notes


def retime_words(segs: list[dict], clips: list[dict]) -> list[dict]:
    """Transcript words on the reel's timeline; words that were cut are gone."""
    out, t = [], 0.0
    for s in segs:
        for j in range(s["first"], s["last"] + 1):
            w = clips[s["clip"]]["words"][j]
            st, en = max(w["start"], s["start"]), min(w["end"], s["end"])
            if en <= st:
                continue
            out.append({"text": w["text"], "start": round(t + st - s["start"], 3), "end": round(t + en - s["start"], 3),
                        "clip": s["clip"], "index": j})
        t += seg_frames(s) / FPS
    return out


def verify(segs: list[dict], words: list[dict], video_seconds: float | None = None) -> list[str]:
    """Problems with the cut (empty = fine): words monotonic, every word inside a segment, total = sum of segments."""
    problems, bounds, t = [], [], 0.0
    for s in segs:
        d = seg_frames(s) / FPS
        if d <= 0:
            problems.append(f"empty segment in clip {s['clip'] + 1}")
        bounds.append((t, t + d))
        t += d
    prev = -1.0
    for w in words:
        if w["start"] < prev - 1e-6 or w["end"] < w["start"]:
            problems.append(f"word “{w['text']}” at {w['start']:.2f}s is out of order")
        prev = w["start"]
        if not any(a - 1e-3 <= w["start"] and w["end"] <= b + 1e-3 for a, b in bounds):
            problems.append(f"word “{w['text']}” at {w['start']:.2f}s is not inside a kept segment")
    if video_seconds is not None and abs(video_seconds - t) > 1 / FPS + 1e-3:
        problems.append(f"talk.mp4 is {video_seconds:.3f}s but the segments add up to {t:.3f}s")
    return problems


def pick_emphasis(words: list[dict], wanted: list[dict] | None, every: int = 6) -> list[dict]:
    """Mark the plan's emphasis words (kept ones only) - at most one per `every` words, never two within 3 words.
    No usable choice from the plan: numbers get it."""
    pos = {(w["clip"], w["index"]): i for i, w in enumerate(words)}
    idx = sorted({pos[(e.get("clip"), e.get("word"))] for e in (wanted or []) if (e.get("clip"), e.get("word")) in pos})
    if not idx:
        idx = [i for i, w in enumerate(words) if _num_token(_norm_tokens(w["text"]))]
    cap = max(1, len(words) // every) if words else 0
    chosen: list[int] = []
    for i in idx:
        if len(chosen) >= cap:
            break
        if chosen and i - chosen[-1] < 3:
            continue
        chosen.append(i)
    out = [dict(w) for w in words]
    for w in out:
        w.pop("emphasis", None)
    for i in chosen:
        out[i]["emphasis"] = True
    return out


# ---------------------------------------------------------------------- claims
NUM_WORDS = {
    "one": "1", "two": "2", "three": "3", "four": "4", "five": "5", "six": "6", "seven": "7", "eight": "8", "nine": "9",
    "ten": "10", "eleven": "11", "twelve": "12", "fifteen": "15", "twenty": "20", "thirty": "30", "forty": "40",
    "fifty": "50", "hundred": "100", "thousand": "1000",
    # Roman Urdu (ambiguous English words such as "do" are left out on purpose)
    "ek": "1", "teen": "3", "chaar": "4", "paanch": "5", "panch": "5", "chay": "6", "chhe": "6", "saat": "7", "aath": "8",
    "nau": "9", "das": "10", "bara": "12", "pandrah": "15", "bees": "20", "pachees": "25", "tees": "30", "chalees": "40",
    "pachas": "50", "pachaas": "50", "sau": "100",
    # Urdu script
    # (دو, نو and سو are left out: they are also everyday words - "give", "new/nine", "sleep")
    "ایک": "1", "تین": "3", "چار": "4", "پانچ": "5", "چھ": "6", "سات": "7", "آٹھ": "8", "دس": "10", "بیس": "20", "پچاس": "50",
}
UNITS = {
    "lakh": "lakh", "lac": "lakh", "lakhs": "lakh", "lacs": "lakh", "laakh": "lakh", "لاکھ": "lakh",
    "crore": "crore", "crores": "crore", "karor": "crore", "karod": "crore", "cr": "crore", "کروڑ": "crore",
    "marla": "marla", "marlay": "marla", "marle": "marla", "marlas": "marla", "مرلہ": "marla", "مرلے": "marla",
    "kanal": "kanal", "kanals": "kanal", "کنال": "kanal",
    "percent": "%", "percentage": "%", "fisad": "%", "feesad": "%", "فیصد": "%", "%": "%",
    "pkr": "pkr", "rs": "pkr", "rupees": "pkr", "rupay": "pkr", "rupee": "pkr", "روپے": "pkr",
    "million": "million", "billion": "billion", "hazar": "1000", "hazaar": "1000", "ہزار": "1000",
    "sqft": "sqft", "acre": "acre", "acres": "acre",
}


def _norm_tokens(text: str) -> list[str]:
    """Lowercase tokens for matching: digits split from letters ("5marla" -> 5 marla), thousands commas removed,
    % kept as its own token, Urdu digits become 0-9, unit spellings unified, number words become digits."""
    t = (text or "").lower()
    t = t.translate(str.maketrans("۰۱۲۳۴۵۶۷۸۹٠١٢٣٤٥٦٧٨٩", "01234567890123456789"))
    t = re.sub(r"(?<=\d),(?=\d{2,3}\b)", "", t)
    t = re.sub(r"(\d)([^\W\d_])", r"\1 \2", t)
    t = re.sub(r"([^\W\d_])(\d)", r"\1 \2", t)
    t = t.replace("%", " % ")
    out = []
    for tok in re.findall(r"\d+(?:\.\d+)?|%|[^\W_]+", t):
        out.append(NUM_WORDS.get(tok) or UNITS.get(tok) or tok)
    return out


def _num_token(toks: list[str]) -> bool:
    return any(re.match(r"^\d", x) or x in set(UNITS.values()) for x in toks)


def number_spans(tokens: list[str]) -> list[tuple[int, int]]:
    """Index ranges [a, b] of runs of word tokens that are numbers or number units (one claim each)."""
    flags = [_num_token(_norm_tokens(t)) for t in tokens]
    spans, i = [], 0
    while i < len(tokens):
        if flags[i]:
            j = i
            while j + 1 < len(tokens) and flags[j + 1]:
                j += 1
            spans.append((i, j))
            i = j + 1
        else:
            i += 1
    return spans


def _contains(hay: list[str], needle: list[str]) -> bool:
    n = len(needle)
    return n > 0 and any(hay[i:i + n] == needle for i in range(len(hay) - n + 1))


def _watch_hit(tok_norm: list[str], watch: str) -> bool:
    w = _norm_tokens(watch)
    if not w:
        return False
    if len(w) > 1:
        return _contains(tok_norm, w)
    w = w[0]
    return any(x == w or (len(w) >= 4 and x.startswith(w)) for x in tok_norm)


def flag_claims(words: list[dict], claims: dict | None, max_lines: int = 10) -> list[str]:
    """QA lines for every number and watch word in the kept speech that claims.json does not allow.
    words: retimed words ({text, start}). Nothing is removed - the owner checks."""
    texts = [w["text"] for w in words]
    norm = [_norm_tokens(t) for t in texts]
    allowed_nums = [_norm_tokens(x) for x in (claims or {}).get("allowed_numbers", []) + (claims or {}).get("allowed_claims", [])]
    allowed_claims = [_norm_tokens(x) for x in (claims or {}).get("allowed_claims", [])]
    watch = (claims or {}).get("watch_words") or DEFAULT_WATCH
    hits: list[tuple[int, int]] = []
    covered: set[int] = set()  # tokens of an allowed number ("50 lakh") are not flagged again as a watch word ("lakh")
    for a, b in number_spans(texts):
        phrase = [x for toks in norm[a:b + 1] for x in toks]
        if any(_contains(al, phrase) for al in allowed_nums):
            covered.update(range(a, b + 1))
        else:
            hits.append((a, b))
    for i, toks in enumerate(norm):
        if i in covered:
            continue
        for wd in watch:
            if not _watch_hit(toks, wd):
                continue
            window = {x for tt in norm[max(0, i - 8):i + 9] for x in tt}
            ok = False
            for cl in allowed_claims:
                sig = [x for x in cl if len(x) > 2 or x[:1].isdigit()]
                if _watch_hit(cl, wd) and sig and sum(x in window for x in sig) / len(sig) >= 0.5:
                    ok = True
                    break
            if not ok:
                hits.append((i, i))
            break
    if not hits:
        return []
    hits.sort()
    groups = [list(hits[0])]
    for a, b in hits[1:]:
        if a <= groups[-1][1] + 2 and b - groups[-1][0] <= 8:  # neighbours share a line; a line never grows past ~9 words
            groups[-1][1] = max(groups[-1][1], b)
        else:
            groups.append([a, b])
    lines = []
    for a, b in groups:
        ctx = " ".join(texts[max(0, a - 3):b + 4])
        lines.append(f"Check claim at {words[a]['start']:.0f}s: “{ctx[:160]}”")
    if len(lines) > max_lines:
        lines = lines[:max_lines] + [f"…and {len(lines) - max_lines} more claims to check in the transcript"]
    return lines


def guard_title(title: str, known: str) -> tuple[str, list[str]]:
    """Remove any number from the title that nobody said (known = kept speech + owner's note + allowed claims)."""
    k = _norm_tokens(known)
    toks = (title or "").split()
    bad = set()
    for a, b in number_spans(toks):
        phrase = [x for t in toks[a:b + 1] for x in _norm_tokens(t)]
        if not _contains(k, phrase):
            bad.update(range(a, b + 1))
    if not bad:
        return (title or "").strip(), []
    clean = re.sub(r"\s+", " ", " ".join(t for i, t in enumerate(toks) if i not in bad)).strip(" -–—:,")
    gone = " ".join(toks[i] for i in sorted(bad))
    return clean, [f"Title: removed “{gone}” (not said in the clip)."]


def guard_caption(caption: str, known: str) -> tuple[str, list[str]]:
    """Caption lines with a number nobody said are dropped; in a hashtag line only the bad hashtag goes."""
    k = _norm_tokens(known)
    out, notes = [], []
    for line in (caption or "").splitlines():
        toks = line.split()
        tags = bool(toks) and all(t.startswith("#") for t in toks)
        bad = set()
        # a hashtag line: every hashtag is its own claim (#5marla #10marla are two, not one run)
        for a, b in ([(i, i) for i, t in enumerate(toks) if _num_token(_norm_tokens(t))] if tags else number_spans(toks)):
            phrase = [x for t in toks[a:b + 1] for x in _norm_tokens(t)]
            if not _contains(k, phrase):
                bad.update(range(a, b + 1))
        if not bad:
            out.append(line)
        elif tags:
            keep = [t for i, t in enumerate(toks) if i not in bad]
            notes.append(f"Caption: removed {' '.join(toks[i] for i in sorted(bad))} (number not said in the clip).")
            if keep:
                out.append(" ".join(keep))
        else:
            notes.append(f"Caption: removed the line “{line.strip()[:120]}” (number not said in the clip).")
    return re.sub(r"\n{3,}", "\n\n", "\n".join(out)).strip(), notes


# ---------------------------------------------------------------------- EDL
def build_edl(segs: list[dict], words: list[dict], title: str, cfg: dict, look: dict, music: str | None = None,
              bg: str = "gen/last.jpg") -> dict:
    """The renderer's EDL for a footage reel: one shot per kept segment (zoom alternates so every jump cut is masked,
    title on the first shot only), then the end card over the cut's last frame."""
    shots, t = [], 0.0
    for i, s in enumerate(segs):
        d = seg_frames(s) / FPS
        shot = {"type": "footage", "start": round(t, 3), "end": round(t + d, 3), "src": "gen/talk.mp4", "from": round(t, 3),
                "zoom": 1 if i % 2 == 0 else 1.12}
        if i == 0 and title:
            shot.update(title=title, titleUntil=2.6)
        shots.append(shot)
        t += d
    D = round(t, 3)
    o = cfg["outro"]
    dur = float(o.get("duration") or 3.2)
    shots.append({"type": "outro", "start": D, "end": round(D + dur, 3), "hideCaptions": True,
                  "outro": {**{k: o.get(k, "") for k in ("name", "role", "cta", "action", "contact")}, "bg": bg}})
    styles = look.get("caption_styles") or []
    edl = {"title": title, "durationSec": round(D + dur, 3), "footage": True,
           "words": [{k: w[k] for k in ("text", "start", "end", "emphasis") if k in w} for w in words],
           "shots": shots, "voiceover": {"src": "gen/voice.mp3", "volume": 1},
           "theme": look.get("theme") or {}, "captionStyle": (styles[0] if isinstance(styles, list) and styles else "block"),
           "autoSfx": False}
    if music:
        edl["music"] = {"src": music, "volume": cfg["music_volume"], "duckVolume": cfg["music_duck"], "loop": True}
    return edl


# ====================================================================== media (ffmpeg / network)
def _run(cmd: list[str], what: str) -> subprocess.CompletedProcess:
    p = subprocess.run(cmd, capture_output=True, text=True)
    if p.returncode != 0:
        raise FootageError(f"{what} failed: {redact(p.stderr[-1200:])}")
    return p


def probe(path: Path) -> dict:
    p = subprocess.run(["ffprobe", "-v", "error", "-print_format", "json", "-show_streams", "-show_format", str(path)],
                       capture_output=True, text=True)
    if p.returncode != 0:
        return {}
    try:
        return json.loads(p.stdout)
    except json.JSONDecodeError:
        return {}


def video_info(info: dict) -> dict | None:
    """Display size (rotation applied), duration, audio, HDR - or None when there is no video stream."""
    vs = next((s for s in info.get("streams", []) if s.get("codec_type") == "video"
               and not (s.get("disposition") or {}).get("attached_pic")), None)
    if not vs:
        return None
    rot = 0
    for sd in vs.get("side_data_list") or []:
        if "rotation" in sd:
            rot = int(float(sd["rotation"]))
    rot = rot or int(float((vs.get("tags") or {}).get("rotate", 0) or 0))
    w, h = int(vs.get("width") or 0), int(vs.get("height") or 0)
    if abs(rot) % 180 == 90:
        w, h = h, w
    dur = float(vs.get("duration") or (info.get("format") or {}).get("duration") or 0)
    return {"width": w, "height": h, "rotation": rot, "duration": dur,
            "has_audio": any(s.get("codec_type") == "audio" for s in info.get("streams", [])),
            "hdr": vs.get("color_transfer") in ("arib-std-b67", "smpte2084")}


def layout_for(w: int, h: int) -> str:
    """Portrait (up to 4:5) fills the frame; anything wider sits over a blurred copy of itself (no cropped heads)."""
    return "cover" if h and w / h <= 0.8 else "blur"


def _has_filter(name: str) -> bool:
    p = subprocess.run(["ffmpeg", "-hide_banner", "-filters"], capture_output=True, text=True)
    return bool(re.search(rf"\s{re.escape(name)}\s", p.stdout))


def normalise_filter(layout: str, hdr: bool = False) -> str:
    pre = ("zscale=t=linear:npl=100,format=gbrpf32le,zscale=p=bt709,tonemap=tonemap=hable:desat=0,"
           "zscale=t=bt709:m=bt709:r=tv,format=yuv420p," if hdr else "")
    if layout == "cover":
        return f"[0:v]{pre}scale={W}:{H}:force_original_aspect_ratio=increase,crop={W}:{H},fps={FPS},setsar=1,format=yuv420p[v]"
    return (f"[0:v]{pre}split=2[a][b];"
            f"[a]scale={W // 4}:{H // 4}:force_original_aspect_ratio=increase,crop={W // 4}:{H // 4},boxblur=12:2,"
            f"scale={W}:{H},eq=brightness=-0.06[bg];[b]scale={W}:-2[fg];"
            f"[bg][fg]overlay=(W-w)/2:(H-h)/2,fps={FPS},setsar=1,format=yuv420p[v]")


def normalise(src: Path, dst: Path, n: int) -> tuple[float, list[str]]:
    """One clip -> 1080x1920, 30 fps CFR, H.264 yuv420p, AAC 48 kHz stereo. Returns (duration, notes)."""
    vi = video_info(probe(src))
    if not vi or not vi["width"]:
        raise FootageError(f"clip {n} is not a video file.")
    if not vi["has_audio"]:
        raise FootageError(f"clip {n} has no sound - footage mode needs the clip's own voice.")
    notes = []
    hdr = vi["hdr"] and _has_filter("zscale")
    flat = f"Clip {n} was filmed in HDR; colours may look flat (turn HDR video off in the phone camera)."
    if vi["hdr"] and not hdr:
        notes.append(flat)

    def run(tonemap: bool) -> None:
        _run(["ffmpeg", "-y", "-v", "error", "-i", str(src), "-filter_complex", normalise_filter(layout_for(vi["width"], vi["height"]), tonemap),
              "-map", "[v]", "-map", "0:a:0", "-c:v", "libx264", "-preset", "veryfast", "-crf", "18", "-pix_fmt", "yuv420p",
              "-c:a", "aac", "-b:a", "192k", "-ar", "48000", "-ac", "2", "-movflags", "+faststart", str(dst)], f"normalising clip {n}")
    try:
        run(hdr)
    except FootageError:
        if not hdr:
            raise
        log(f"clip {n}: HDR tone-mapping failed, normalising without it")
        notes.append(flat)
        run(False)
    d = (video_info(probe(dst)) or {}).get("duration") or 0
    if d <= 0:
        raise FootageError(f"clip {n}: normalised file is empty.")
    return d, notes


def cut(segs: list[dict], clip_files: list[Path], out: Path) -> None:
    """All kept segments -> one file in ONE encode: each segment is its own (coarse-seeked) input, trimmed frame-exactly,
    15 ms audio fades at every cut, then concat."""
    args, parts, labels = ["ffmpeg", "-y", "-v", "error"], [], []
    for i, s in enumerate(segs):
        k = round(s["start"] * FPS)
        n = seg_frames(s)
        k0 = max(0, k - 2 * FPS)  # coarse input seek 2 s early, landing between two frames (no rounding doubt)
        ss = max(0.0, (k0 - 0.5) / FPS) if k0 > 0 else 0.0
        rel = k / FPS - ss  # the segment's first frame, in the seeked input's time
        args += (["-ss", f"{ss:.6f}"] if ss > 0 else []) + ["-t", f"{rel + n / FPS + 1:.6f}", "-i", str(clip_files[s["clip"]])]
        d = n / FPS
        parts.append(f"[{i}:v]trim=start={max(0.0, rel - 0.25 / FPS):.6f},setpts=PTS-STARTPTS,trim=end_frame={n},setpts=PTS-STARTPTS[v{i}]")
        parts.append(f"[{i}:a]atrim=start={rel:.6f},asetpts=PTS-STARTPTS,atrim=end_sample={round(d * 48000)},apad=whole_len={round(d * 48000)},"
                     f"afade=t=in:d={FADE},afade=t=out:st={max(0.0, d - FADE):.6f}:d={FADE}[a{i}]")
        labels.append(f"[v{i}][a{i}]")
    graph = ";".join(parts) + f";{''.join(labels)}concat=n={len(segs)}:v=1:a=1[v][a]"
    _run(args + ["-filter_complex", graph, "-map", "[v]", "-map", "[a]", "-r", str(FPS), "-c:v", "libx264", "-preset", "veryfast",
                 "-crf", "19", "-pix_fmt", "yuv420p", "-g", str(2 * FPS), "-c:a", "aac", "-b:a", "192k", "-ar", "48000", "-ac", "2",
                 "-movflags", "+faststart", str(out)], "cutting the reel")


def frame_count(path: Path) -> int:
    info = probe(path)
    vs = next((s for s in info.get("streams", []) if s.get("codec_type") == "video"), {})
    n = int(vs.get("nb_frames") or 0)
    return n or round(float(vs.get("duration") or 0) * FPS)


def voice_and_still(talk: Path) -> None:
    _run(["ffmpeg", "-y", "-v", "error", "-i", str(talk), "-vn", "-af", "loudnorm=I=-14:TP=-1.5:LRA=11", "-ar", "48000",
          "-c:a", "libmp3lame", "-b:a", "192k", str(GEN / "voice.mp3")], "making voice.mp3")
    _run(["ffmpeg", "-y", "-v", "error", "-sseof", "-0.2", "-i", str(talk), "-frames:v", "1", "-q:v", "2", str(GEN / "last.jpg")],
         "taking the last frame")


def download(url: str, out: Path, n: int) -> Path:
    import requests
    kind, u = direct_url(url)
    if kind == "drive":
        try:
            import gdown  # optional: handles Drive's quirks best when installed
            got = gdown.download(id=drive_id(url), output=str(out), quiet=True)
            if got and out.exists() and out.stat().st_size > 0:
                log(f"clip {n} ({out.stat().st_size / 1e6:.1f} MB, Google Drive)")
                return out
        except ImportError:
            pass
        except Exception as e:  # noqa: BLE001
            log(f"clip {n}: gdown failed ({redact(e)}), trying the direct address")
    hdr = {"User-Agent": "Mozilla/5.0 (reels-bot footage download)"}
    try:
        with requests.Session() as s:
            r = s.get(u, stream=True, timeout=(20, 300), headers=hdr, allow_redirects=True)
            if kind == "drive" and "text/html" in r.headers.get("content-type", ""):
                page = r.text  # the "can't scan for viruses" page: its form carries the confirm token
                q = {k: v for k, v in re.findall(r'name="(id|export|confirm|uuid|at)" value="([^"]*)"', page)}
                if not q.get("id"):
                    raise FootageError(f"clip {n}: Google Drive did not give the file - set sharing to “Anyone with the link”.")
                r = s.get("https://drive.usercontent.google.com/download", params=q, stream=True, timeout=(20, 300), headers=hdr)
            if r.status_code >= 400:
                raise FootageError(f"clip {n}: download failed (HTTP {r.status_code}). The link may have expired - send the clip again.")
            if "text/html" in r.headers.get("content-type", ""):
                raise FootageError(f"clip {n}: the link opened a web page, not a video file (check the sharing setting).")
            size = 0
            with out.open("wb") as f:
                for chunk in r.iter_content(1 << 20):
                    size += len(chunk)
                    if size > MAX_DOWNLOAD_BYTES:
                        raise FootageError(f"clip {n} is larger than 2 GB.")
                    f.write(chunk)
    except requests.RequestException as e:
        raise FootageError(f"clip {n}: download failed: {redact(e)}") from None
    if size == 0:
        raise FootageError(f"clip {n}: the download was empty.")
    log(f"clip {n} ({size / 1e6:.1f} MB)")
    return out


def speech_to_text(path: Path, model_id: str, language_code: str | None = None) -> dict:
    """ElevenLabs Scribe, word timestamps. A failed paid call is not retried except on 429 (rejected before work)."""
    import requests
    key = os.environ.get("ELEVENLABS_API_KEY", "")
    if not key:
        raise FootageError("ELEVENLABS_API_KEY is not set.")
    data = {"model_id": model_id, "timestamps_granularity": "word", "tag_audio_events": "true", "diarize": "false"}
    if language_code:
        data["language_code"] = language_code
    for attempt in range(5):
        with path.open("rb") as f:
            r = requests.post(STT_URL, headers={"xi-api-key": key}, data=data, files={"file": (path.name, f, "audio/mpeg")}, timeout=600)
        if r.status_code != 429 or attempt == 4:
            break
        wait = float(r.headers.get("retry-after") or 0) or 5 * 2 ** attempt
        log(f"speech-to-text busy (429), retrying in {wait:.0f}s")
        time.sleep(wait)
    if r.status_code >= 400:
        raise FootageError(f"speech-to-text failed ({r.status_code}): {redact(r.text[:400])}")
    return r.json()


def parse_stt(resp: dict) -> dict:
    words, events = [], []
    for w in resp.get("words") or []:
        text = (w.get("text") or "").strip()
        if not text or w.get("start") is None or w.get("end") is None:
            continue
        item = {"text": text, "start": round(float(w["start"]), 3), "end": round(max(float(w["end"]), float(w["start"])), 3)}
        if w.get("type", "word") == "word":
            words.append(item)
        elif w.get("type") == "audio_event":
            events.append(item)
    words.sort(key=lambda x: x["start"])
    return {"words": words, "events": events, "language": resp.get("language_code") or "",
            "language_probability": resp.get("language_probability")}


# ====================================================================== the edit plan (Claude)
PLAN_SCHEMA = {
    "type": "object",
    "properties": {
        "keep": {"type": "array", "items": {"type": "object", "properties": {
            "clip": {"type": "integer"}, "first_word": {"type": "integer"}, "last_word": {"type": "integer"},
            "why": {"type": "string"}}, "required": ["clip", "first_word", "last_word"]}},
        "title": {"type": "string"},
        "emphasis": {"type": "array", "items": {"type": "object", "properties": {
            "clip": {"type": "integer"}, "word": {"type": "integer"}}, "required": ["clip", "word"]}},
        "caption": {"type": "string"},
        "claims": {"type": "array", "items": {"type": "object", "properties": {
            "text": {"type": "string"}, "clip": {"type": "integer"}, "word": {"type": "integer"}}, "required": ["text"]}},
        "notes": {"type": "array", "items": {"type": "string"}},
    },
    "required": ["keep", "title", "caption", "claims", "notes"],
}

SYSTEM = """You are a careful video editor for a property salesperson's talking-to-camera reels. You never invent words:
you only choose which of the speaker's own words stay, by word numbers. Speech is often Urdu/English mixed (Roman Urdu
or Urdu script); keep everything exactly as spoken.

Rules for `keep` (ordered list of word ranges, by the numbers shown in the transcript):
- When a sentence is said more than once (a retake), keep only the best, complete, fluent take - usually the last one.
- Remove fillers and false starts: "umm", "uh", "hmm", "matlab" or "acha" or "you know" used as filler, half sentences
  that are restarted, "cut", "one more time", "dobara", "phir se", laughing at a mistake, talking to someone off camera.
- Keep the order as spoken unless a different order is clearly better; never build a sentence the speaker did not say
  by stitching words from different sentences.
- Ranges never overlap. Start and end each range on a whole word. Prefer ending the reel on a complete sentence.
`title`: at most 6 words, plain, says what the reel is about (no teasing, no clickbait, no number that was not said);
you may wrap ONE word in *asterisks* for colour.
`emphasis`: the few words worth highlighting in captions (prices, sizes, places, key words) - at most one per 6 words.
`caption`: an Instagram caption in the language spoken (same script/mix): 2-4 short lines, then a call to action to
WhatsApp, then 5-8 relevant hashtags on one line. Say nothing the speaker did not say - no new prices, approvals,
returns or promises.
`claims`: every factual claim in the kept words (prices, sizes, approvals/NOC, possession dates, returns, distances,
payment plans) with the exact words.
`notes`: anything the owner should check (unclear words, a take that may be wrong, a claim that sounds risky).
"""


def plan_task(clips: list[dict], note: str, claims: dict | None, max_s: float, min_s: float, previous: dict | None = None) -> str:
    lines = [f"Make an edit of these {len(clips)} clip(s). Length: between {min_s:.0f} and {max_s:.0f} seconds of speech."]
    lines.append(f"Owner's note: {note.strip()}" if (note or "").strip() else "Owner's note: (none)")
    if claims and (claims["allowed_numbers"] or claims["allowed_claims"]):
        lines.append("Claims the owner has confirmed (allowed): " + "; ".join(claims["allowed_numbers"] + claims["allowed_claims"])[:1500])
    else:
        lines.append("No confirmed claims list for this channel: list every claim in `claims`.")
    if previous:
        lines.append("This is a RE-CUT. The previous cut kept: " + json.dumps(previous.get("keep", []))
                     + f"; title “{previous.get('title', '')}”. Change it as the owner's note asks; keep what the note does not mention.")
    for ci, c in enumerate(clips):
        lines.append(f"\nCLIP {ci} ({c['duration']:.1f} s) - word number [start-end seconds] word:")
        ev = sorted(c.get("events") or [], key=lambda e: e["start"])
        for wi, w in enumerate(c["words"]):
            while ev and ev[0]["start"] <= w["start"]:
                e = ev.pop(0)
                lines.append(f"   ({e['text']} {e['start']:.1f}-{e['end']:.1f})")
            if wi and w["start"] - c["words"][wi - 1]["end"] >= 0.3:
                lines.append(f"   -- pause {w['start'] - c['words'][wi - 1]['end']:.1f}s --")
            lines.append(f"{wi} [{w['start']:.2f}-{w['end']:.2f}] {w['text']}")
        for e in ev:
            lines.append(f"   ({e['text']} {e['start']:.1f}-{e['end']:.1f})")
    return "\n".join(lines)


def make_plan(clips: list[dict], note: str, claims: dict | None, cfg: dict, max_s: float, p: dict, previous: dict | None) -> dict:
    from pipeline.claude_cli import ClaudeError, run_agent
    models = p.get("claude_models") or {}
    role = "footage" if models.get("footage") else "writer"
    system = SYSTEM
    bible = Path(p.get("dir", "")) / "bible.md" if p.get("dir") else None
    if bible and bible.exists():
        system += "\n\nThe channel's rules (for the caption and claims):\n" + bible.read_text()[:6000]
    try:
        return run_agent(role, plan_task(clips, note, claims, max_s, cfg["min_seconds"], previous), PLAN_SCHEMA, tools="",
                         timeout=600, system=system, max_turns=4)
    except ClaudeError as e:
        raise FootageError(f"edit plan failed: {redact(e)}") from None


# ====================================================================== music
def pick_music(cfg: dict, p: dict) -> tuple[str | None, str]:
    """(track, note): a fixed track, else the shared library (query, then the calm fallback), else the channel's
    music_pool from the R2 manifest. No match = no music (said on the card)."""
    if cfg.get("music_url"):
        return cfg["music_url"], ""
    media = os.environ.get("R2_PUBLIC_BASE", "https://media.reva-works.com")
    try:
        from pipeline import shared_library as SL
        for q in (cfg.get("music_query"), cfg.get("music_fallback")):
            hits = SL.find("music", q or "", limit=5)
            if hits:
                return f"{media}/{random.choice(hits)['path']}", ""
    except Exception as e:  # noqa: BLE001
        log(f"music: shared library unavailable ({e})")
    try:
        import requests
        man = requests.get(f"{media}/library/manifest.json", timeout=20).json()
        pool = [t for cat in p.get("music_pool") or [] for t in man.get("music", {}).get(cat, [])]
        if pool:
            return f"{media}/{random.choice(pool)}", ""
    except Exception as e:  # noqa: BLE001
        log(f"music: library manifest unavailable ({redact(e)})")
    return None, f"No background music (nothing in the library matched “{cfg.get('music_query')}”)."


# ====================================================================== stages
def save(path: Path, obj) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(obj, indent=2, ensure_ascii=False))


def summary(md: str) -> None:
    print(redact(md))
    if os.environ.get("GITHUB_STEP_SUMMARY"):
        with open(os.environ["GITHUB_STEP_SUMMARY"], "a") as f:
            f.write(redact(md) + "\n")


def ingest(urls: list[str], cfg: dict) -> tuple[dict, list[str], int]:
    """Download + normalise + speech-to-text. Returns (transcript, notes, approximate credits)."""
    if not urls:
        raise FootageError("No clip links were given (FOOTAGE_URLS is empty).")
    raw = FOOT / "raw"
    raw.mkdir(parents=True, exist_ok=True)
    clips, notes, audio_s = [], [], 0.0
    for n, url in enumerate(urls, 1):
        src = download(url, raw / f"clip{n}", n)
        dst = FOOT / f"clip{n - 1}.mp4"
        dur, nn = normalise(src, dst, n)
        notes += nn
        audio_s += dur
        if audio_s > cfg["max_raw_seconds"]:
            raise FootageError(f"The clips are longer than {cfg['max_raw_seconds'] / 60:.0f} minutes together - send shorter clips.")
        clips.append({"file": dst.name, "duration": round(dur, 3)})
        src.unlink(missing_ok=True)
    langs = {}
    for i, c in enumerate(clips):
        mp3 = FOOT / f"clip{i}.stt.mp3"
        _run(["ffmpeg", "-y", "-v", "error", "-i", str(FOOT / c["file"]), "-vn", "-ac", "1", "-ar", "16000", "-c:a", "libmp3lame",
              "-b:a", "64k", str(mp3)], f"audio of clip {i + 1}")
        st = parse_stt(speech_to_text(mp3, cfg["stt_model"], cfg.get("language")))
        mp3.unlink(missing_ok=True)
        c.update(words=st["words"], events=st["events"], language=st["language"])
        langs[st["language"]] = langs.get(st["language"], 0) + len(st["words"])
        log(f"clip {i + 1}: {c['duration']:.1f}s, {len(st['words'])} words heard ({st['language'] or '?'})")
    if not any(c["words"] for c in clips):
        raise FootageError("No speech was heard in the clips.")
    credits = round(audio_s / 60 * cfg["stt_credits_per_minute"])  # approximate (see STT_CREDITS_PER_MINUTE)
    transcript = {"language": max(langs, key=langs.get) if langs else "", "audio_seconds": round(audio_s, 2),
                  "credits_estimate": credits, "clips": clips}
    save(FOOT / "transcript.json", transcript)
    return transcript, notes, credits


def make() -> int:
    from pipeline import profile
    p = profile.load()
    cfg = settings(p)
    note = os.environ.get("FOOTAGE_NOTE", "")
    rules = note_rules(note, cfg)
    claims = load_claims(p, cfg)
    GEN.mkdir(parents=True, exist_ok=True)
    WORK.mkdir(exist_ok=True)
    qa: list[str] = []
    tfile = FOOT / "transcript.json"
    recut = tfile.exists()
    if recut:
        transcript = json.loads(tfile.read_text())
        missing = [c["file"] for c in transcript["clips"] if not (FOOT / c["file"]).exists()]
        if missing:
            raise FootageError(f"Re-cut: the saved clips are missing ({', '.join(missing)}) - send the clips again.")
        credits = 0
        log(f"re-cut: reusing {len(transcript['clips'])} clip(s) and their transcript (no new speech-to-text)")
    else:
        transcript, notes, credits = ingest(parse_urls(os.environ.get("FOOTAGE_URLS", "")), cfg)
        qa += notes
    clips = transcript["clips"]
    pfile = FOOT / "plan.json"
    previous = json.loads(pfile.read_text()) if recut and pfile.exists() else None

    plan = make_plan(clips, note, claims, cfg, rules["max_seconds"], p, previous)
    save(pfile, {**plan, "note": note})
    ranges, notes = validate_keep(plan.get("keep") or [], clips)
    qa += notes
    if not ranges:
        raise FootageError("The edit plan kept nothing usable - try again or add a note saying what to keep.")
    segs = plan_segments(ranges, clips, cfg["pause_keep"])
    segs, notes = enforce_length(segs, clips, rules["max_seconds"], cfg["min_seconds"])
    qa += notes
    words = pick_emphasis(retime_words(segs, clips), plan.get("emphasis"))
    problems = verify(segs, words)
    if problems:
        raise FootageError("The cut failed its checks: " + "; ".join(problems[:5]))
    kept = " ".join(w["text"] for w in words)

    o = cfg["outro"]
    known = " ".join([kept, note] + (claims or {}).get("allowed_numbers", []) + (claims or {}).get("allowed_claims", [])
                     + [str(o.get(k, "")) for k in ("name", "role", "cta", "action", "contact")])
    if rules["title"]:
        title = rules["title"]  # the owner's own title, word for word
    else:
        title, notes = guard_title(plan.get("title", ""), known)
        qa += notes
        title = title or " ".join(w["text"] for w in words[:5]).strip(" ,.")
    caption, notes = guard_caption(plan.get("caption", ""), known)
    qa += notes
    claim_lines = flag_claims(words, claims)
    qa += claim_lines
    seen = {x for line in claim_lines for x in _norm_tokens(line)}
    for c in plan.get("claims") or []:  # the model's own claim list, when the scan did not already list it
        toks = [x for x in _norm_tokens(c.get("text", "")) if len(x) > 2]
        if toks and sum(x in seen for x in toks) / len(toks) < 0.5:
            qa.append(f"Check claim: “{c.get('text', '')[:140]}”")
    qa += [f"Editor note: {n}" for n in (plan.get("notes") or [])[:5]]
    if not claims or not (claims["allowed_numbers"] or claims["allowed_claims"]):
        qa.append("No confirmed claims yet (channels/<id>/claims.json is empty) - every number and claim above needs your check.")
    if any(re.search(r"X{2,}|your name", str(o.get(k, "")), re.I) for k in ("name", "contact")) or not o.get("contact"):
        qa.append("End card: the name or WhatsApp number is still a placeholder (channel profile → footage.outro).")

    talk = GEN / "talk.mp4"
    cut(segs, [FOOT / c["file"] for c in clips], talk)
    want = sum(seg_frames(s) for s in segs)
    got = frame_count(talk)
    if abs(got - want) > 1:
        raise FootageError(f"The cut video has {got} frames but the edit has {want} - not posting a broken cut.")
    voice_and_still(talk)
    music, mnote = pick_music(cfg, p)
    if mnote:
        qa.append(mnote)
    lang = transcript.get("language") or "?"
    qa.append(f"Speech-to-text language: {lang}")

    edl = build_edl(segs, words, title, cfg, p.get("look") or {}, music)
    (GEN / "edl.json").write_text(json.dumps(edl, indent=2, ensure_ascii=False))
    (GEN / "words.json").write_text(json.dumps([{k: w[k] for k in ("text", "start", "end", "emphasis") if k in w} for w in words],
                                               ensure_ascii=False))
    D = edl["durationSec"]
    hashtags = re.findall(r"#[^\s#]+", caption)
    script = {"title": title, "caption": caption, "caption_full": caption, "hashtags": hashtags, "narration": kept,
              "duration": D, "footage": True, "language": lang, "pillar": p.get("default_pillar") or next(iter(p.get("pillars") or {"footage": 0})),
              "topic_id": None, "location": None, "note": note, "recut": recut,
              "segments": [{"clip": s["clip"], "start": s["start"], "end": s["end"]} for s in segs]}
    save(WORK / "script.json", script)
    save(WORK / "media.json", {"title": title, "duration": D, "credits": credits, "caption": caption, "footage": True,
                               "language": lang, "location": None, "qa": qa})
    summary(f"## ✂️ Footage cut\n\n{len(segs)} segments · {D - cfg['outro']['duration']:.1f}s speech + end card · "
            f"{'re-cut, no new credits' if recut else f'~{credits:,} ElevenLabs credits (approximate)'}\n\n**{title}**\n\n"
            + "\n".join(f"- {q}" for q in qa) + "\n")
    return 0


def notify() -> int:
    from pipeline import discord
    m = json.loads((WORK / "media.json").read_text()) if (WORK / "media.json").exists() else {}
    discord.footage_reel(m.get("title", "Reel"), discord.media_url("reel.mp4"), m.get("duration", 0), m.get("credits", 0), m.get("qa"))
    discord.caption(m.get("title", "Reel"), m.get("caption", ""))
    return 0


def main(argv: list[str]) -> int:
    cmd = argv[0] if argv else ""
    try:
        if cmd == "make":
            return make()
        if cmd == "notify":
            return notify()
        print(__doc__)
        return 2
    except FootageError as e:
        print(f"footage: {redact(e)}", file=sys.stderr)
        if os.environ.get("GITHUB_STEP_SUMMARY"):
            with open(os.environ["GITHUB_STEP_SUMMARY"], "a") as f:
                f.write(f"## ⚠️ Footage failed\n\n{redact(e)}\n")
        return 1
    except Exception:  # noqa: BLE001 - a traceback can carry a signed link: print it redacted
        print(redact(traceback.format_exc()), file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
