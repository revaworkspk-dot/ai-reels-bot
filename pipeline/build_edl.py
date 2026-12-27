"""Deterministic 'Editor': script beats + real word timings + assets -> Edit Decision List for Remotion."""
from __future__ import annotations

import os
import re
from pathlib import Path

from pipeline import profile
from pipeline.elevenlabs_client import TimedWord

_LOOK = profile.load()["look"]
# Cut styles rotate in this order; a channel can choose its own set in look.json (e.g. no glitch for a premium look).
TRANSITIONS = _LOOK.get("transitions") or ["whip", "zoom", "glitch", "whip", "flash", "zoom", "whip", "glitch"]
TWIST_TRANSITION = _LOOK.get("twist_transition", "glitch")
MOTIONS = ["kenBurns", "punchIn", "pan"]
# Named edit styles: cut rhythm + camera language. A channel maps its formats to styles in look.json -> edit_styles
# ({"default": "crisp", "by_format": {"breaking": "newsroom"}}); the owner can force one with /dial edit and scale
# the pace with /dial pace. Channels without edit_styles and without these dials keep their own look untouched.
EDIT_STYLES = {
    "crisp": {"transitions": ["none", "zoom", "none", "whip", "none", "zoom"], "hook_seconds": 2.4, "max_shot_seconds": 3.6,
              "motions": ["punchIn", "kenBurns", "pan"], "about": "mostly hard cuts, clean and natural"},
    "newsroom": {"transitions": ["flash", "none", "zoom", "none", "whip"], "hook_seconds": 2.2, "max_shot_seconds": 3.2,
                 "motions": ["punchIn", "pan", "kenBurns"], "about": "fast bulletin rhythm for breaking stories"},
    "punchy": {"transitions": ["whip", "zoom", "flash", "whip", "zoom"], "hook_seconds": 2.0, "max_shot_seconds": 2.8,
               "motions": ["punchIn", "punchIn", "pan"], "about": "quick, energetic cuts for lists and myths"},
    "explainer": {"transitions": ["zoom", "none", "none", "whip", "none"], "hook_seconds": 2.8, "max_shot_seconds": 4.4,
                  "motions": ["kenBurns", "punchIn", "kenBurns"], "about": "calmer, lets each point land"},
    "editorial": {"transitions": ["none", "none", "zoom", "none", "none", "zoom"], "hook_seconds": 2.6, "max_shot_seconds": 4.0,
                  "motions": ["kenBurns", "punchIn", "kenBurns"], "about": "hard cuts and slow pushes only - no whip, no flash"},
    "documentary": {"transitions": ["none", "none", "zoom", "none"], "hook_seconds": 3.0, "max_shot_seconds": 5.0,
                    "motions": ["kenBurns", "pan", "kenBurns"], "about": "slow pushes and hard cuts for stories"},
}
PACE = {"fast": 0.8, "normal": 1.0, "relaxed": 1.25}


def edit_style(script: dict | None = None, p: dict | None = None) -> dict:
    """The edit settings for this reel: {} = the channel's own look (nothing changes)."""
    p = p or profile.load()
    look, d = p["look"], p.get("dials") or {}
    cfg = look.get("edit_styles") or {}
    name = d.get("edit") or (cfg.get("by_format") or {}).get((script or {}).get("format") or "") or cfg.get("default")
    st = dict(EDIT_STYLES.get(name) or {})
    if st:
        st["name"] = name
    k = PACE.get(d.get("pace") or "normal", 1.0)
    if k != 1.0:
        for key in ("hook_seconds", "max_shot_seconds"):
            base = st.get(key) or look.get(key) or {"hook_seconds": 2.6, "max_shot_seconds": 4.0}[key]
            st[key] = round(base * k, 2)
    return st


TWIST = re.compile(r"\[whispers\]|weird|but here|the twist|nobody|actually", re.I)


def no_tags(text: str) -> str:
    """Remove voice directions like [shocked] from text that goes on screen."""
    return re.sub(r"\s+", " ", re.sub(r"\[[^\]]*\]", " ", text or "")).strip()


def strip_tags(words: list[TimedWord]) -> list[TimedWord]:
    out, inside = [], False
    for w in words:
        t = w.text
        if t.startswith("["):
            inside = True
        if not inside:
            out.append(w)
        if inside and t.endswith("]"):
            inside = False
        elif inside and "]" in t:  # "[tag]word" glued
            rest = t.split("]", 1)[1]
            inside = False
            if rest:
                out.append(TimedWord(rest, w.start, w.end))
    return out


def spoken_count(text: str) -> int:
    return len(re.sub(r"\[[^\]]+\]", " ", text).split())


def norm(w: str) -> str:
    return re.sub(r"[^a-z0-9%$]", "", w.lower())


ENTRY_TYPES = ("cutout", "photo", "collage")


def assign_entries(shots: list[dict], script: dict | None = None) -> None:
    """Different entrances for cut-outs / photos / collages, so they don't all slide up the same way. The channel
    lists the calm ones it allows (look.json -> entries); the 'slam' (bang) only lands on a twist beat, if allowed."""
    calm = _LOOK.get("entries") or ["slideUp", "rollIn", "dropIn", "swingIn"]
    slam_ok = _LOOK.get("slam_on_twist", True)
    beats = (script or {}).get("beats") or []
    k = 0
    for i, s in enumerate(shots):
        if s.get("type") not in ENTRY_TYPES or s.get("entry"):
            continue
        twist = i < len(beats) and bool(TWIST.search(beats[i].get("text", "")))
        if twist and slam_ok:
            s["entry"] = "slam"
        else:
            s["entry"] = calm[k % len(calm)]
            k += 1


SPLITTABLE = ("hook", "image", "photo")


def split_long_shots(shots: list[dict], word_starts: list[float], look: dict | None = None) -> int:
    """Retention: no picture sits on screen too long. A channel sets look.json -> hook_seconds (the opening text card)
    and max_shot_seconds (any other picture). A longer shot is cut at the next word after the limit into a second
    shot: its second picture when the media stage made one (`alt`, decision 182), else the same picture with a
    different camera move (the hook's second half drops the text card and shows captions). Unset = off (AI channel unchanged). Returns the number of cuts added."""
    look = _LOOK if look is None else look
    hook_s, max_s = look.get("hook_seconds"), look.get("max_shot_seconds")
    if not hook_s and not max_s:
        return 0
    added, i, mi = 0, 0, 0
    while i < len(shots):
        sh = shots[i]
        if sh.get("type") == "cover" and hook_s and sh["end"] - sh["start"] > hook_s + 1.2:
            cut = next((round(t - 0.05, 3) for t in word_starts if t - 0.05 >= sh["start"] + hook_s), None)
            c = sh.get("cover") or {}
            nxt = dict(sh.pop("beatShot", None) or {})  # the first beat's own picture, else the cover's hero
            if not nxt.get("src"):
                nxt = ({"type": "photo", "src": c["person"], "cut": True} if c.get("person") else
                       {"type": "logo", "src": c["logo"], "name": ""} if c.get("logo") else
                       {"type": "image", "src": c["texture"], "motion": "kenBurns"} if c.get("texture") else {})
            if cut and nxt.get("src") and sh["end"] - cut >= 1.2:
                for k in ("text", "hideCaptions", "entry", "transitionIn"):
                    nxt.pop(k, None)
                if nxt["type"] == "hook":
                    nxt["type"] = "image"
                nxt.update(start=cut, end=sh["end"], transitionIn="zoom")
                sh["end"] = cut
                shots.insert(i + 1, nxt)
                added += 1
            i += 1
            continue
        limit = hook_s if sh.get("type") == "hook" else max_s
        if limit and sh.get("type") in SPLITTABLE and sh.get("src") and not sh.get("cut") \
                and sh["end"] - sh["start"] > limit + 1.2:
            cut = next((round(t - 0.05, 3) for t in word_starts if t - 0.05 >= sh["start"] + limit), None)
            if cut and sh["end"] - cut >= 1.2:
                nxt = {k: v for k, v in sh.items() if k not in ("text", "hideCaptions", "entry", "transitionIn", "alt")}
                motion = sh.get("motion", "punchIn")
                nxt.update(start=cut, transitionIn="zoom",
                           motion=[m for m in MOTIONS if m != motion][mi % 2])
                if (alt := sh.get("alt")) and alt.get("src"):  # a second, different picture (decision 182), not a re-animation
                    nxt["src"] = alt["src"]
                    nxt.pop("source", None)
                    if alt.get("source"):
                        nxt["source"] = alt["source"]
                if sh["type"] == "hook":
                    nxt["type"] = "image"
                mi += 1
                sh["end"] = cut
                shots.insert(i + 1, nxt)
                added += 1
        i += 1
    return added


_CHANGED = re.compile(r"beat\d+_(?:fix|redo|page)")  # files a later change wrote: named after the SHOT, not the beat


def beat_index(shot: dict) -> int | None:
    """The script beat a shot belongs to, or None when it cannot be known. An original picture is named after its beat
    (`beat<beat>.jpg`); a picture made by a later change is named after the SHOT index (`beat<shot>_fix`, `_redoN`,
    `_page`), which differs from the beat as soon as a long shot was split in two - so a changed shot is never read by
    its file name; it carries the beat it replaced in `beat` (decision 177)."""
    if isinstance(shot.get("beat"), int):
        return shot["beat"]
    name = str(shot.get("src") or "").split("/")[-1]
    m = re.match(r"beat(\d+)", name)
    return int(m.group(1)) if m and not _CHANGED.match(name) else None


GRAPHICS = ("checklist", "steps", "compare", "document")
NOT_LIST = re.compile(r"\b(never|cannot|can't|not allowed|not eligible|excluded|exempt|ineligible|banned|avoid|don't|do not|won't|outside|out of|not covered|left out|needs? (?:another|a separate|its own)|requires? (?:another|a separate))\b", re.I)
try:  # the desk photo document shots lie on (channel profile `document_desk`, a file under render/public/)
    from pipeline import profile as _prof
    DESK = str(_prof.load().get("document_desk") or "")
except Exception:  # noqa: BLE001
    DESK = ""
if DESK and not (Path(__file__).resolve().parent.parent / "render" / "public" / DESK).exists():
    DESK = ""


# Words that stay in capitals when a headline written in ALL CAPS is set in sentence case (light looks).
ACRONYMS = {"UAE", "DIFC", "ADGM", "AED", "USD", "VAT", "KYC", "AML", "UBO", "NOC", "GCC", "DMCC", "IFZA", "RAK", "RAKEZ", "JAFZA",
            "DED", "DET", "FTA", "ESR", "SPV", "LLC", "FZE", "FZCO", "FZ", "ID", "CEO", "CFO", "DLD", "RERA", "GDRFA", "ICP",
            "MOHRE", "UK", "EU", "KSA", "IPO", "AI", "HR", "MOA", "POA", "TRN", "IBAN"}


def proper_names(script: dict) -> set[str]:
    """Words the script writes with a capital in the middle of a sentence (Kublai, Khan, Stockholm): names that must keep
    their capital when an ALL CAPS headline becomes sentence case (Kublai Khan reel, 11 Dec: "Kublai khan's")."""
    names: set[str] = set()
    texts = [b.get("text") or "" for b in script.get("beats", [])] + [script.get("title") or "", script.get("topic") or "",
             script.get("caption") or "", script.get("lesson") or ""] + list(script.get("takeaways") or []) + \
        [s.get("title") or "" for s in script.get("sources") or [] if isinstance(s, dict)]
    for t in texts:
        toks = (no_tags(t) if isinstance(t, str) else "").split()
        if isinstance(t, str) and t.upper() != t:  # acronyms the script writes in capitals in normal text (IT, DIFC):
            #  kept UPPER in a sentence-case headline (Central Asia board, 12 Dec: "It Park uzbekistan") - stored upper case
            names.update(a for w in toks if re.fullmatch(r"[A-Z]{2,6}", a := re.sub(r"['’]s$|\W", "", w)))
        for prev, w in zip(toks, toks[1:]):
            m = re.match(r"^\W*([A-Z][a-z][\w'’-]*)", w)
            if m and not re.search(r"[.!?:]\W*$", prev):
                names.add(re.sub(r"['’]s$", "", m.group(1).rstrip("'’-")).lower())
    return names


def hook_text(text: str, names: set[str] | None = None) -> str:
    """The words of a text card. Dark looks (the AI channel): ALL CAPS, as always. Light looks (theme.mode 'light'): the
    renderer sets one sentence-case headline (owner, 11 Dec), so the writer's capitals are kept; a headline written in
    ALL CAPS becomes sentence case, known acronyms and the script's proper names (`proper_names`) staying up."""
    t = no_tags(text)
    if (_LOOK.get("theme") or {}).get("mode") != "light":
        return t.upper()
    if t.upper() != t:
        return t
    names = names or set()

    def low(w: str) -> str:
        if (letters := re.sub(r"[^A-Z]", "", w)) in ACRONYMS or letters in names or any(c.isdigit() for c in w):
            return w
        lw = w.lower()
        core = re.sub(r"['’]s$", "", re.sub(r"^\W+|\W+$", "", lw))
        return re.sub(r"[a-z]", lambda m: m.group(0).upper(), lw, count=1) if core in names else lw
    words = [low(w) for w in t.split()]
    out = " ".join(words)
    return re.sub(r"^([^A-Za-z]*)([a-z])", lambda m: m.group(1) + m.group(2).upper(), out) if out and not words[0].isupper() else out


def same_kind(elements: list[dict]) -> list[dict]:
    """Light looks: the pieces of a collage are all the same kind of thing (owner, 11 Dec: a logo next to a building
    photo when comparing two places "looks stupid"). The kind with the most pieces stays - logos, photos or people -
    when it has at least two; a tie keeps the kind of the first piece. Dark looks (the AI channel) are unchanged."""
    if (_LOOK.get("theme") or {}).get("mode") != "light" or len(elements) < 3:
        return elements
    kind = lambda e: e.get("kind") or "photo"  # noqa: E731
    counts: dict[str, int] = {}
    for e in elements:
        counts[kind(e)] = counts.get(kind(e), 0) + 1
    best = max(counts, key=lambda k: (counts[k], k == kind(elements[0])))
    return [e for e in elements if kind(e) == best] if counts[best] >= 2 and len(counts) > 1 else elements


def page_quote(b: dict) -> dict:
    """Light looks: the line a page is shown for (`highlight_text`) goes to the renderer, which sets it large under the
    page (decision 197). Dark looks (the AI channel) are unchanged: they zoom into the page instead."""
    q = str(b.get("highlight_text") or "").strip()
    return {"quote": q[:220]} if q and (_LOOK.get("theme") or {}).get("mode") == "light" else {}


def graphic_ok(b: dict) -> bool:
    k = b["shot"]
    return bool((k == "checklist" and b.get("items")) or (k == "steps" and b.get("steps"))
                or (k == "compare" and b.get("left") and b.get("right")) or k == "document")


def _norm(t: str) -> str:
    return re.sub(r"[^a-z0-9]", "", t.lower())


def reveal_times(labels: list[str], beat_words: list, start: float) -> list[float]:
    """Seconds (from the shot start) at which each label is said: its first matching word after the previous one."""
    out, j = [], 0
    for k, lab in enumerate(labels):
        keys = [_norm(x) for x in re.findall(r"[\w']+", lab) if len(_norm(x)) > 2] or [_norm(lab)]
        hit = next((n for n in range(j, len(beat_words)) if _norm(beat_words[n].text) in keys), None)  # exact word first
        if hit is None:  # then the same stem ("licence" / "licences", "approve" / "approved")
            hit = next((n for n in range(j, len(beat_words))
                        if any(_norm(beat_words[n].text).startswith(kk[:5]) for kk in keys if len(kk) >= 5)), None)
        if hit is None:
            t = (out[-1] + 0.7) if out else 0.4
        else:
            t, j = max(0.15, beat_words[hit].start - start - 0.1), hit + 1
        out.append(round(t, 2))
    return out


def graphic(b: dict, kind: str, beat_words: list, start: float) -> dict:
    g = {"type": kind, **({"kicker": b["kicker"]} if b.get("kicker") else {}), **({"title": b["headline"]} if b.get("headline") else {})}
    if kind == "checklist":
        g["items"] = [str(x)[:40] for x in b["items"][:5]]
        g["reveal"] = reveal_times(g["items"], beat_words, start)
        if NOT_LIST.search(f"{b.get('headline', '')} {b.get('kicker', '')}"):  # "who can never..." lists get a cross, not a tick
            g["mark"] = "cross"
    elif kind == "steps":
        g["steps"] = [{"title": str(x.get("title", ""))[:40], **({"sub": str(x["sub"])[:60]} if x.get("sub") else {})} for x in b["steps"][:3]]
        g["reveal"] = reveal_times([x["title"] for x in g["steps"]], beat_words, start)
    elif kind == "compare":
        g.update(left=b["left"], right=b["right"], pick=b.get("pick", "none"))
    else:
        g.update(docTitle=b.get("doc_title") or "Approval", **({"stamp": b["stamp"]} if b.get("stamp") else {}),
                 **({"seal": b["seal"]} if b.get("seal") else {}),
                 **({"docBody": str(b["doc_body"])[:260]} if b.get("doc_body") else {}),
                 **({"docFields": [str(x)[:60] for x in b["doc_fields"][:4]]} if b.get("doc_fields") else {}),
                 **({"docKind": b["doc_kind"]} if b.get("doc_kind") else {}),
                 docSeed=os.environ.get("GITHUB_RUN_ID", "local"),  # new placeholder numbers in every reel (decision 171)
                 **({"deskSrc": DESK} if DESK else {}))  # the paper lies on the channel's desk photo (decision 173)
        g["reveal"] = reveal_times([b.get("stamp") or g["docTitle"]], beat_words, start)
    return g


def build(script: dict, words: list[TimedWord], assets: dict[int, dict], voice_src: str, music_src: str) -> dict:
    words = strip_tags(words)
    emph = {norm(e) for e in script.get("emphasis_words", [])}
    names = proper_names(script)
    edl_words = [{"text": w.text, "start": round(w.start, 3), "end": round(w.end, 3),
                  **({"emphasis": True} if norm(w.text) in emph else {})} for w in words]
    duration = round(words[-1].end + 0.6, 2)

    # map beats -> word ranges by spoken word counts
    idx, starts = 0, []
    for b in script["beats"]:
        starts.append(min(idx, len(words) - 1))
        idx += spoken_count(b["text"])

    shots, sfx = [], [{"at": 0.0, "type": "hit", "volume": 0.9}]
    ti, mi = 0, 0
    st = edit_style(script)
    TRANSITIONS, MOTIONS = st.get("transitions") or globals()["TRANSITIONS"], st.get("motions") or globals()["MOTIONS"]
    for i, b in enumerate(script["beats"]):
        start = 0.0 if i == 0 else round(words[starts[i]].start - 0.05, 3)
        end = duration if i == len(script["beats"]) - 1 else round(words[starts[i + 1]].start - 0.05, 3)
        a = assets.get(i) or {}
        kind = b["shot"]
        if i == 0 and b.get("headline") and kind in ("photo", "image", "broll") and not str(a.get("src", "")).endswith(".mp4"):
            kind = "hook"  # a first beat with a headline is the opening card, its picture behind the words (decision 214:
            #                the Central Asia board planned beat 0 as a photo + headline and the headline never showed)
        shot: dict = {"start": start, "end": end}
        if kind in ("hook",):
            shot.update(type="hook", text=hook_text(b.get("headline") or b["text"], names), hideCaptions=True,
                        motion="punchIn", **({"src": a["src"]} if a.get("src") else {}))
        elif kind == "ai_video" and a.get("src", "").endswith(".mp4"):
            shot.update(type="video", src=a["src"])
        elif kind == "screenshot" and a.get("src"):
            shot.update(type="screenshot", src=a["src"], source=a.get("source"), tilt="right" if i % 2 else "left", **page_quote(b),
                        **({"highlight": a["highlight"]} if a.get("highlight") else {}))
        elif kind in ("screenshot", "website") and a.get("statement"):  # the page could not be shown: its line as a card
            shot.update(type="screenshot", quote=a["statement"], statement=True)
        elif kind == "person" and a.get("src"):
            shot.update(type="cutout", src=a["src"], name=b.get("person_name", ""), role=b.get("role", ""), source=a.get("source"),
                        **({"credit": a["credit"]} if a.get("credit") else {}))  # small photo credit on screen (decision 256)
        elif kind == "versus" and a.get("src") and a.get("srcB"):
            shot.update(type="vs", src=a["src"], srcB=a["srcB"], name=b.get("label_a") or b.get("person_name", ""),
                        nameB=b.get("label_b") or b.get("person_name_b", ""))
            sfx.append({"at": round(start + 0.3, 3), "type": "hit", "volume": 0.9})
        elif kind in GRAPHICS and graphic_ok(b):
            beat_words = [w for w in words[starts[i]:(starts[i + 1] if i + 1 < len(starts) else len(words))]]
            shot.update(graphic(b, kind, beat_words, start), hideCaptions=False)
        elif kind == "stat" and b.get("value") is not None:
            prefix, suffix, label = b.get("prefix", ""), b.get("suffix", ""), b.get("label", "")
            for code, word in (_LOOK.get("currency_words") or {}).items():  # e.g. Shortlist: AED -> "dirhams"
                if code.lower() in (prefix + " " + suffix).lower().split():
                    prefix = prefix.replace(code, "").strip()
                    suffix = suffix.replace(code, "").strip()
                    label = f"{label} (in {word})".strip() if word.lower() not in label.lower() else label
            shot.update(type="stat", value=b["value"], prefix=prefix, suffix=suffix, label=label)
            sfx.append({"at": round(start + 0.85, 3), "type": "hit", "volume": 0.9})
        elif kind == "logo" and a.get("src"):
            shot.update(type="logo", src=a["src"], name=a.get("name") or b.get("brand", ""))
            sfx.append({"at": round(start + 0.05, 3), "type": "hit", "volume": 0.85})
        elif kind == "logo_vs" and a.get("src") and a.get("srcB"):
            shot.update(type="logovs", src=a["src"], srcB=a["srcB"], name=b.get("brand", ""), nameB=b.get("brand_b", ""))
            sfx.append({"at": round(start + 0.3, 3), "type": "hit", "volume": 0.9})
        elif kind == "website" and a.get("src"):
            shot.update(type="website", src=a["src"], url=a.get("url"), captured=a.get("captured"), via=a.get("via"), **page_quote(b),
                        source=a.get("source"), **({"highlight": a["highlight"]} if a.get("highlight") else {}))
        elif kind == "photo" and a.get("src"):
            shot.update(type="photo", src=a["src"], cut=a.get("cut", False), source=a.get("source"), alt=a.get("alt"))
        elif kind == "broll" and a.get("src"):
            shot.update(type="video", src=a["src"], landscape=a.get("landscape", False), source=a.get("source"))
        elif kind == "collage" and a.get("elements"):
            shot.update(type="collage", elements=same_kind(a["elements"]))
            sfx.append({"at": round(start + 0.15, 3), "type": "whoosh", "volume": 0.5})
        elif a.get("src"):
            shot.update(type="image", src=a["src"], motion=MOTIONS[mi % 3], alt=a.get("alt")); mi += 1
        else:  # last-resort: stat-less text hook so the reel never breaks
            shot.update(type="hook", text=hook_text(b["text"], names)[:40], hideCaptions=True)
        if i > 0:
            twist = bool(TWIST.search(b["text"]))
            shot["transitionIn"] = TWIST_TRANSITION if twist else TRANSITIONS[ti % len(TRANSITIONS)]
            ti += 1
            if twist:
                sfx += [{"at": round(max(0, start - 1.9), 3), "type": "riser", "volume": 0.6}, {"at": start, "type": "bass", "volume": 1}]
        shots.append({k: v for k, v in shot.items() if v not in (None, "")})

    split_long_shots(shots, [w["start"] for w in edl_words], {**_LOOK, **st} if st else None)
    for sh in shots:
        sh.pop("alt", None)  # only the split reads it
    assign_entries(shots, script)
    return {
        "title": script["title"],
        "durationSec": duration,
        "words": edl_words,
        "shots": shots,
        "sfx": sfx,
        "autoSfx": True,
        "voiceover": {"src": voice_src, "volume": 1},
        "music": {"src": music_src, "volume": 0.28, "duckVolume": 0.1},
    }
