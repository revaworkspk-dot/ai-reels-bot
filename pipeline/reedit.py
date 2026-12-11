"""Re-edit a finished reel from its saved media with the channel's CURRENT rules - no new voice, music or pictures.

Used by "Make reel" with resume_run_id (after the old run's media is restored into render/public/gen + work/):
  - ending: drop the SAVE THIS card / add the brand end slate, as the channel's look.json says now
  - logos: re-clean every logo file (solid backgrounds / blank badges no longer render as white boxes)
  - caption: rebuilt with the current caption rules (CTA, footer, disclaimers)
  - QA notes recomputed for the video card
The only possible spend is the channel's sonic logo, once, if it is not in the library yet (~100 credits), and
REGEN_AT (env, e.g. "31" or "12,31"): regenerate the AI picture shown at those seconds with the channel's current image
rules (~330 credits each) - for one bad picture without redoing the whole reel.
REVOICE=1 (env): record the narration again with the channel's CURRENT voice (profile.json voice_id, ~1 credit per
character) and stretch the edit's timing (cuts, stickers, SFX, captions) to the new take; pictures and music stay.
FIX (env, ';'-separated, times as seen in the video player):
  "35=image:<prompt>"   new AI picture for the shot on screen at 35 s, from exactly this prompt (~330 credits)
  "39=photo:<search>"   real photo instead (official site / Wikimedia / Openverse search, free)
"""
from __future__ import annotations

import json
import os
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
from pipeline import make_reel as mr  # noqa: E402
from pipeline import qa  # noqa: E402
from pipeline import real_assets as R  # noqa: E402

GEN, WORK = mr.GEN, mr.WORK
PUB = ROOT / "render" / "public"


def _logo(src: str | None) -> str | None:
    """Re-clean one logo file (path like gen/cover_logo.png). None = drop it."""
    if not src or not src.startswith("gen/") or not (PUB / src).exists():
        return src
    p = R.clean_logo(PUB / src)
    return f"gen/{p.relative_to(GEN)}" if p else None


def fix_cover(c: dict) -> dict:
    if c.get("logo"):
        new = _logo(c["logo"])
        if new:
            c["logo"] = new
        else:
            print(f"cover logo {c['logo']} dropped (would show as a blank box)")
            c.pop("logo")
    return c


def remap(old: list[tuple[float, float]]):
    """Piecewise-linear time map through (old time, new time) anchors; past the last anchor it keeps the offset."""
    pts = sorted(set(old))

    def f(t: float) -> float:
        if t <= pts[0][0]:
            return round(max(0.0, t + pts[0][1] - pts[0][0]), 3)
        for (a0, b0), (a1, b1) in zip(pts, pts[1:]):
            if a0 <= t <= a1:
                return round(b0 + (t - a0) * (b1 - b0) / ((a1 - a0) or 1), 3)
        return round(t + pts[-1][1] - pts[-1][0], 3)
    return f


def revoice(edl: dict, script: dict) -> str:
    """New voice, same pictures: record the narration with the current voice and move every timed thing in the edit
    from the old word timings to the new ones."""
    from pipeline.build_edl import strip_tags
    from pipeline.elevenlabs_client import ElevenLabs, clean_for_tts
    text = clean_for_tts(script["narration"])
    audio, words = ElevenLabs().tts_with_timestamps(text, os.environ["ELEVENLABS_VOICE_ID"], **mr.VOICE_STYLES["default"])
    (GEN / "voice.mp3").write_bytes(audio)
    (GEN / "words.json").write_text(json.dumps([w.__dict__ for w in words]))
    new = strip_tags(words)
    old = edl.get("words") or []
    if not old or not new:
        return "voice re-recorded (no word timings to align)"
    n = min(len(old), len(new))
    step = max(1, n // 40)  # anchors every few words keep the map smooth
    idx = sorted(set(list(range(0, n, step)) + [n - 1]))
    anchors = [(0.0, 0.0)] + [(old[round(i * (len(old) - 1) / (n - 1)) if n > 1 else 0]["start"], new[round(i * (len(new) - 1) / (n - 1)) if n > 1 else 0].start) for i in idx]
    anchors.append((old[-1]["end"], new[-1].end))
    f = remap(anchors)
    for s in edl["shots"]:
        s["start"], s["end"] = f(s["start"]), f(s["end"])
    for k in ("stickers", "sfx"):
        for c in edl.get(k) or []:
            c["at"] = f(c["at"])
    emph = [w.get("emphasis") for w in old]
    edl["words"] = [{"text": w.text, "start": round(w.start, 3), "end": round(w.end, 3),
                     **({"emphasis": True} if i < len(emph) and emph[i] else {})} for i, w in enumerate(new)]
    edl["voiceover"] = {**(edl.get("voiceover") or {}), "src": "gen/voice.mp3"}
    if edl.get("music"):  # music was composed for the old length; the composed tracks loop seamlessly
        edl["music"]["loop"] = True
    edl["durationSec"] = round(max(s["end"] for s in edl["shots"]), 3)
    return f"voice re-recorded with the channel's voice ({len(text)} credits), timing re-fitted"


def relayout(edl: dict, shots: list[int]) -> None:
    """Stickers on a replaced picture were placed for the OLD picture (a bank card landed on a face like a hat).
    Place them again around the new picture's text, faces and subject (Claude looks once; no sound regeneration)."""
    from pipeline import sticker_layout, vision
    for si in shots:
        sh = edl["shots"][si]
        on = [st for st in edl["stickers"] if sh["start"] <= st["at"] < sh["end"]]
        if not on:
            continue
        try:
            zones = {si: vision.zones(PUB / sh["src"])}
        except Exception as e:  # noqa: BLE001
            print(f"zones for shot {si} skipped: {e}")
            zones = {}
        others = [st for st in edl["stickers"] if st not in on]
        items = [{**{k: v for k, v in st.items() if k not in ("x", "y", "size", "r")}, "beat": si} for st in on]
        placed = sticker_layout.layout(edl, items, zones)
        edl["stickers"] = sorted(others + [{k: p[k] for k in ("at", "dur", "src", "cut", "x", "y", "size", "r")}
                                           for p in placed], key=lambda s: s["at"])


def twin_cuts(edl: dict, i: int, old_src) -> None:
    """A long shot is cut in two showing the same picture (split_long_shots): a fix replaces every neighbouring cut of
    that picture, not just the one on screen at the given second."""
    if not old_src:
        return
    new = {k: v for k, v in edl["shots"][i].items() if k not in ("start", "end", "transitionIn", "entry")}
    for step in (-1, 1):
        j = i + step
        while 0 <= j < len(edl["shots"]) and edl["shots"][j].get("src") == old_src:
            keep = {k: edl["shots"][j][k] for k in ("start", "end", "transitionIn", "entry") if k in edl["shots"][j]}
            edl["shots"][j] = {**new, **keep}
            j += step


SHOT_SCHEMA = {"type": "object", "properties": {
    "action": {"type": "string", "enum": ["image", "photo", "logo", "page", "graphic"]},
    "graphic": {"type": "object", "description": "graphic only: a designed graphic drawn in the channel look (free)",
                "properties": {"kind": {"type": "string", "enum": ["document", "checklist", "steps", "compare"]},
                               "headline": {"type": "string", "description": "2-5 word title"},
                               "kicker": {"type": "string", "description": "2-5 word small line above the title"},
                               "doc_title": {"type": "string"}, "stamp": {"type": "string"}, "seal": {"type": "string"},
                               "items": {"type": "array", "items": {"type": "string"}, "maxItems": 5},
                               "steps": {"type": "array", "maxItems": 3, "items": {"type": "object", "properties": {
                                   "title": {"type": "string"}, "sub": {"type": "string"}}, "required": ["title"]}},
                               "left": {"type": "object", "properties": {"title": {"type": "string"}, "rows": {"type": "array", "items": {"type": "string"}}}},
                               "right": {"type": "object", "properties": {"title": {"type": "string"}, "rows": {"type": "array", "items": {"type": "string"}}}},
                               "pick": {"type": "string", "enum": ["left", "right", "none"]}},
                "required": ["kind"]},
    "text": {"type": "string", "description": "image: full literal prompt; photo: search words; logo: organisation name; page: url"},
    "highlight": {"type": "string", "description": "page only: exact sentence on the page to highlight"},
    "note": {"type": "string", "description": "one short line for the owner: what will be shown now"}},
    "required": ["action", "text", "note"]}


from pipeline.pages import other_page  # noqa: E402,F401  (moved to pipeline/pages.py)


def used_photos(edl: dict, but: int | None = None) -> set:
    """Fingerprints of the pictures a new search for shot `but` must not bring back: the shot's OWN current picture (a
    Redo that returns the same photo changed nothing - owner, 11 Dec: "redo brings the same back"), its neighbours (never
    the same picture on two cards in a row) and the cover. All shots when but is None. Reuse elsewhere is fine (9 Dec)."""
    out = set()
    n = len(edl["shots"])
    covers = [j for j, s in enumerate(edl["shots"]) if s.get("type") == "cover"] or [0]
    near = range(n) if but is None else sorted({j for j in (but - 1, but, but + 1, *covers) if 0 <= j < n})
    for sh in [edl["shots"][j] for j in near]:
        for el in [sh] + list(sh.get("elements") or []):
            src = el.get("src")
            if src and (PUB / src).exists():
                out.add(R.dhash((PUB / src).read_bytes()))
    return out


def _beat_of(sh: dict, script: dict) -> dict:
    m = re.match(r"(?:gen/)?beat(\d+)", str(sh.get("src", "")).split("/")[-1])
    beats = script.get("beats") or []
    return beats[int(m.group(1))] if m and int(m.group(1)) < len(beats) else {}


def _set_picture(edl: dict, i: int, new: dict) -> None:
    sh, old_src = edl["shots"][i], edl["shots"][i].get("src")
    for k in ("cut", "elements", "name", "role", "url", "highlight", "captured", "via", "entry", "srcB", "source", "text",
              "hideCaptions", "cover", "value", "prefix", "suffix", "label"):
        sh.pop(k, None)
    sh.update(new)
    twin_cuts(edl, i, old_src)


COVER_SCHEMA = {"type": "object", "properties": {
    "text": {"type": "string", "description": "new cover words (2-4 words, UPPERCASE, one *highlighted* word) or empty to keep"},
    "hero": {"type": "string", "enum": ["keep", "new", "none"], "description": "the cut-out: keep it, a new object, or none"},
    "object": {"type": "string", "description": "hero=new: ONE recognisable physical thing tied to the story, as a photo query - never a sheet of paper, document or letter"},
    "texture": {"type": "string", "description": "a backdrop from the channel list, or empty to keep"},
    "note": {"type": "string"}}, "required": ["hero", "note"]}


def _cover_files(update: dict) -> None:
    """The video's first beat and the A/B cover images share the cover design: change them together."""
    for lay in ("a", "b"):
        f = GEN / f"cover-{lay}.json"
        if f.exists():
            c = json.loads(f.read_text())
            for k, v in update.items():
                if v is None:
                    c.pop(k, None)
                else:
                    c[k] = v
            f.write_text(json.dumps(c))


def apply_cover(edl: dict, script: dict, i: int, kind: str, feedback: str) -> dict:
    sh = edl["shots"][i]
    cov = sh.setdefault("cover", {})
    textures = list(mr.PROFILE["look"].get("cover_textures") or [])
    if kind == "nohero":
        plan = {"hero": "none", "note": "cover without the cut-out: words on the backdrop"}
    elif kind == "redo":
        plan = {"hero": "new", "object": "", "note": "a different cut-out"}
    else:
        from pipeline.claude_cli import run_agent
        plan = run_agent("checker", (
            f"A reel cover (thumbnail) needs changing. Story: {script.get('title', '')}. Lesson: {script.get('lesson', '')}\n"
            f"Current cover words: {cov.get('text', '')}. Hero cut-out: {(script.get('cover') or {}).get('object', '') or 'none'}. "
            f"Backdrop textures available: {', '.join(textures)}.\nOwner's comment: \"{feedback}\"\n"
            "Change only what the comment asks for."), COVER_SCHEMA, tools="Read", timeout=300,
            system="You turn a video owner's comment into a precise cover change.", max_turns=4)
    upd: dict = {}
    if plan.get("text"):
        upd["text"] = mr.no_tags(plan["text"])
    if plan.get("texture") in textures:
        r = R.texture(plan["texture"], GEN / f"cover_texture_{plan['texture']}", el=mr.ElevenLabs())
        if r and r.get("src"):
            upd["texture"] = f"gen/{r['src']}"
    if plan.get("hero") == "none":
        upd["person"] = None
    elif plan.get("hero") == "new":
        base = (script.get("cover") or {}).get("object", "")
        query = plan.get("object") or f"{base} close-up" if base else plan.get("object", "")
        if not query or R.DOCUMENTS.search(query) or re.search(r"\b(paper|sheet|letter|deed)\b", query, re.I):
            query = {"marble": "golden key", "dirhams": "stack of dirham banknotes", "port": "shipping container",
                     "towers": "glass office tower model"}.get(next((t for t in textures if t in str(cov.get("texture", ""))), ""), "golden key")
        r = R.sticker(query, GEN / f"cover_object_{abs(hash(query)) % 10000}", el=mr.ElevenLabs())
        if r and r.get("src") and not R.blank_box(PUB / f"gen/{r['src']}"):
            upd["person"] = f"gen/{r['src']}"
        else:
            return {"_note": f"no clean cut-out for '{query}' - try ✏️ with another object, or 🖼️ No cut-out."}
    if not upd:
        return {"_note": "nothing to change on the cover - say which words, cut-out or backdrop to change."}
    for k, v in upd.items():
        if v is None:
            cov.pop(k, None)
        else:
            cov[k] = v
    _cover_files(upd)
    return {str(i): plan.get("note") or "cover changed"}


def _board() -> dict:
    try:
        return json.loads((WORK / "board_prev.json").read_text())
    except (OSError, ValueError):
        return {}


def checker_note(i: int) -> str:
    """The frame checker's issue on shot i of this storyboard (saved with the board's state), or ''."""
    return str((_board().get("notes") or {}).get(str(i), "")).strip()


def shot_history(i: int) -> str:
    """What earlier changes of shot i did and what the checker said after each: so the AI never repeats a failed idea."""
    rows = (_board().get("tried") or {}).get(str(i)) or []
    return "\n".join(f"- tried: {r.get('change', '')} -> checker then said: {r.get('checker_after', '')}" for r in rows)


REDO_TAKES = ["a different camera angle", "seen from street level", "a wider establishing view", "a closer, tighter framing",
              "a different time of day", "seen from a higher vantage point", "a different moment with people going about their day"]


def redo_collage(edl: dict, script: dict, i: int, spoken: str) -> dict:
    """Redo on a collage (owner, 11 Dec): each photo slot gets a different real photo from its search; people and logos stay."""
    sh = edl["shots"][i]
    m = re.match(r"(?:gen/)?beat(\d+)_", str(sh["elements"][0].get("src", "")).split("/")[-1])
    beats = script.get("beats") or []
    specs = (beats[int(m.group(1))].get("elements") or []) if m and int(m.group(1)) < len(beats) else []
    used = used_photos(edl, but=i)
    for el in sh["elements"]:
        if el.get("src") and (PUB / el["src"]).exists():
            used.add(R.dhash((PUB / el["src"]).read_bytes()))
    new, changed = [], 0
    for j, el in enumerate(sh["elements"]):
        spec = specs[j] if j < len(specs) else {}
        if el.get("kind") in ("person", "logo"):
            new.append(el)
            continue
        q = spec.get("query") or spec.get("name") or el.get("label") or spoken
        r = R.real_photo(q, spec.get("domain", ""), GEN / f"beat{i}_redo_{j}", used=used, line=spoken)
        if r and r.get("src"):
            new.append({**el, "src": f"gen/{r['src']}", "cut": r.get("cut", False)})
            changed += 1
        else:
            new.append(el)
    if not changed:
        return {"_note": "no other photos fit this collage - use ✏️ Change with a comment or 📷 Real photo with search words."}
    sh["elements"] = new
    return {str(i): f"{changed} new photo(s) in the collage (free)"}


def apply_shot(edl: dict, script: dict, spec: str, feedback: str) -> dict:
    """Storyboard change for ONE shot. A Redo that finds nothing new does not give up (owner, 11 Dec: "redo never really
    worked"): Claude is asked for a clearly different visual for the line instead."""
    out = _apply_shot(edl, script, spec, feedback)
    parts = spec.split(":")
    parts = parts[1:] if parts and parts[0] == "shot" else parts
    if (parts + ["", ""])[1] == "redo" and set(out) == {"_note"}:
        print(f"redo found nothing new ({out['_note']}) - asking for a clearly different visual")
        again = _apply_shot(edl, script, f"{parts[0]}:comment",
                            "Redo: show this line in a clearly different way from the current shot - a different subject, angle "
                            "or kind of visual. Never bring back the same picture or graphic.")
        if set(again) != {"_note"}:
            return again
    return out


def _apply_shot(edl: dict, script: dict, spec: str, feedback: str) -> dict:
    """Storyboard change for ONE shot (by index): redo / comment / photo. Returns {shot index: what changed}."""
    from pipeline import assets as A
    parts = spec.split(":")
    if parts and parts[0] == "shot":  # the workflow passes the board input as is: "shot:<index>:<kind>"
        parts = parts[1:]
    i_s, kind = (parts + [""])[:2]
    i = int(i_s)
    if not 0 <= i < len(edl["shots"]):
        return {"_note": "that shot no longer exists"}
    sh = edl["shots"][i]
    if sh.get("type") == "cover":
        return apply_cover(edl, script, i, kind, feedback)
    b = _beat_of(sh, script)
    words = edl.get("words") or []
    line = " ".join(w["text"] for w in words if sh["start"] <= w["start"] < sh["end"])
    dark = mr.sound.profile_for(script) in mr.sound.DARK
    issue = (checker_note(i) or feedback.strip()) if kind == "redo" else ""  # the Desk sends the card's checker note too
    if issue:  # owner, 11 Dec: Redo fixes exactly what the checker found, free to recreate or redesign the shot - Claude decides how
        kind, feedback = "comment", (f"The frame checker found this problem: {issue}. Fix exactly that. You are free to recreate, "
                                     "reimagine or redesign the shot completely - a new picture, a real photo, a logo, a page or a "
                                     "designed graphic - whatever shows the line best without the problem.")
    if kind == "comment":
        from pipeline.claude_cli import run_agent
        still = WORK / "board" / f"shot{i:02d}.png"  # the current picture, as the owner and the checker saw it
        history = shot_history(i)
        near = []  # what the shots either side show, so the new visual does not repeat them (owner, 11 Dec)
        for j in (i - 1, i + 1):
            if 0 <= j < len(edl["shots"]) and edl["shots"][j].get("src") != sh.get("src"):
                o, ob = edl["shots"][j], _beat_of(edl["shots"][j], script)
                near.append(f"shot {'before' if j < i else 'after'}: {o.get('type')} - {ob.get('visual_prompt') or o.get('docTitle') or ob.get('query') or o.get('title') or ''}"[:300])
        task = (f"A short-form video shot needs changing. The owner's comment decides what changes.\n"
                f"Voice during the shot: \"{line}\"\nCurrent shot: {sh.get('type')} - prompt: {b.get('visual_prompt', '')} "
                f"url: {sh.get('url') or b.get('url', '')} photo query: {b.get('query', '')}\n"
                + (f"The current frame is this image - open it with the Read tool and look before deciding: {still.resolve()}\n" if still.exists() else "")
                + (f"Earlier attempts at this shot (do NOT repeat an approach that the checker flagged; pick a clearly different one):\n{history}\n" if history else "")
                + (f"The neighbouring shots show this - the new visual must be a clearly different scene, setting or kind of visual from both:\n" + "\n".join(near) + "\n" if near else "")
                + "A real photo or a clean single picture usually beats a text-heavy graphic; a graphic must fill the frame.\n"
                f"Owner's comment: \"{feedback}\"\n\n"
                f"Choose ONE action: 'image' (write a full literal AI picture prompt: realistic editorial photo, subject, "
                f"setting, people's nationality as the story says, no readable text, no passports unless asked), 'photo' "
                f"(search words for a real photo of the exact place/thing), 'logo' (organisation name), 'page' (a url "
                f"whose page states the line, plus the exact sentence to highlight) or 'graphic' (a designed graphic: "
                f"document = a named paper with doc_title 1-2 words, stamp = the word said when it lands, seal = issuer; "
                f"checklist = items 1-3 words each in the order said; steps = 2-3 steps; compare = left/right columns; "
                f"always a short headline and kicker; use only facts said in the line). Follow the comment literally.")
        out = run_agent("checker", task, SHOT_SCHEMA, tools="Read", timeout=300,
                        system="You turn a video owner's comment into one precise visual instruction.", max_turns=6,
                        **({"add_dirs": (str(still.parent.resolve()),)} if still.exists() else {}))
        kind, feedback = out.get("action", "image"), out.get("text", feedback)
        note = f"{'fixing the checker' if issue else 'from your comment'}: {out.get('note', '')}"
        if kind == "page":
            b = {**b, "url": feedback, "highlight_text": out.get("highlight", "")}
    else:
        note = ""
    if kind == "graphic":
        from pipeline.build_edl import GRAPHICS, graphic, graphic_ok
        g = dict(out.get("graphic") or {})
        g["shot"] = g.pop("kind", "document")
        if g["shot"] not in GRAPHICS or not graphic_ok(g):
            return {"_note": "the graphic was incomplete - try again with the items / steps / document name in your comment"}

        class _W:  # words with attributes, as build_edl expects
            def __init__(self, w): self.text, self.start, self.end = w["text"], w["start"], w["end"]
        end = sh["end"]
        j = i + 1
        while j < len(edl["shots"]) and edl["shots"][j].get("src") and edl["shots"][j].get("src") == sh.get("src"):
            end = edl["shots"][j]["end"]
            j += 1
        beat_words = [_W(w) for w in words if sh["start"] <= w["start"] < end]
        _set_picture(edl, i, {**graphic(g, g["shot"], beat_words, sh["start"]), "src": None, "motion": None})
        for k in ("src", "motion"):
            edl["shots"][i].pop(k, None)
        for k2 in range(i + 1, j):  # a split shot's later halves continue the same graphic (shot numbers stay stable
            #                           for the storyboard's buttons): no cut, the animation carries on via `offset`
            edl["shots"][k2] = {**{x: y for x, y in edl["shots"][i].items() if x not in ("start", "end", "transitionIn", "offset")},
                                "start": edl["shots"][k2]["start"], "end": edl["shots"][k2]["end"], "transitionIn": "none",
                                "offset": round(edl["shots"][k2]["start"] - sh["start"], 3)}
        return {str(i): note or f"{g['shot']} graphic (free)"}
    if kind == "redo":
        if sh.get("type") in ("image", "hook"):
            prompt = b.get("visual_prompt") or f"realistic editorial photo of: {mr.se.TAG.sub('', line)}"
            # the same prompt gives nearly the same picture (owner, 11 Dec: "redo never really does anything"): ask for a new take
            import random
            prompt = f"{prompt}. A clearly different take from the earlier picture: {random.choice(REDO_TAKES)}"
            r = A.ai_image(mr.ElevenLabs(), prompt, GEN / f"beat{i}_redo", dark=dark, line=mr.se.TAG.sub("", line), reuse=False)
            _set_picture(edl, i, {"type": "image", "src": f"gen/{r['src']}", "motion": sh.get("motion") or "kenBurns"})
            return {str(i): f"new attempt of the same picture (~{mr.IMAGE_CREDITS} credits)"}
        if sh.get("type") in ("website", "screenshot"):  # a different official page; none -> a real photo (free)
            spoken = mr.se.TAG.sub("", line)
            alt = other_page(spoken, sh.get("url") or b.get("url", ""))
            if alt.get("ok") and alt.get("url"):
                from playwright.sync_api import sync_playwright
                with sync_playwright() as pw:
                    br = pw.chromium.launch()
                    r = R.website(alt["url"], alt.get("highlight_text", ""), GEN / f"beat{i}_redo", br)
                    br.close()
                from pipeline import pages
                if r and pages.looks_ok(r, GEN, spoken, alt.get("highlight_text", "")):
                    _set_picture(edl, i, {"type": "website", "src": f"gen/{r['src']}", "url": alt["url"],
                                          **({"highlight": r["highlight"]} if r.get("highlight") else {})})
                    return {str(i): f"a different page: {alt['url']} (free)"}
            q = alt.get("photo_query") or b.get("query") or spoken
            r = R.real_photo(q, "", GEN / f"beat{i}_redo", used=used_photos(edl, but=i), line=spoken)
            if r and r.get("src"):
                _set_picture(edl, i, {"type": "photo", "src": f"gen/{r['src']}", "cut": r.get("cut", False), "source": r.get("source")})
                return {str(i): f"no other page states this line - a real photo of '{q}' instead (free)"}
            return {"_note": "no other page or photo fits this line - try 📷 with search words or ✏️ with a comment."}
        elif sh.get("type") == "photo":  # a different real photo from the same search (this one and the reel's skipped)
            used = used_photos(edl, but=i)
            if sh.get("src") and (PUB / sh["src"]).exists():
                used.add(R.dhash((PUB / sh["src"]).read_bytes()))
            r = R.real_photo(b.get("query") or mr.se.TAG.sub("", line), b.get("domain", ""), GEN / f"beat{i}_redo", used=used,
                             line=mr.se.TAG.sub("", line))
            if r and r.get("src"):
                _set_picture(edl, i, {"type": "photo", "src": f"gen/{r['src']}", "cut": r.get("cut", False), "source": r.get("source")})
                return {str(i): "a different real photo from the same search (free)"}
            return {"_note": "no other usable photo for this search - try 📷 with new search words or ✏️ with a comment."}
        elif sh.get("type") == "collage" and sh.get("elements"):  # new photos for the collage's photo slots (people and logos stay)
            return redo_collage(edl, script, i, mr.se.TAG.sub("", line))
        elif sh.get("type") == "document" and not sh.get("redrawn"):  # first Redo: the paper in today's look (its own UAE
            import random                                                 # design, on the desk) with new sample numbers (free)
            from pipeline.build_edl import DESK
            sh.update(redrawn=True, docSeed=f"redo{random.randint(1000, 9999)}", **({"deskSrc": DESK} if DESK else {}))
            return {str(i): "the paper redrawn in the new look with new sample details (free) - Redo again for a different visual"}
        elif sh.get("type") in ("stat", "checklist", "steps", "compare", "document"):  # a drawn graphic redrawn looks the same:
            spoken = mr.se.TAG.sub("", line)                                           # a real photo of the line instead (free)
            q = " ".join(x for x in [sh.get("label") or sh.get("headline") or "", spoken] if x)[:120]
            r = R.real_photo(q, "", GEN / f"beat{i}_redo", used=used_photos(edl, but=i), line=spoken)
            if r and r.get("src"):
                _set_picture(edl, i, {"type": "photo", "src": f"gen/{r['src']}", "cut": r.get("cut", False), "source": r.get("source")})
                return {str(i): "the graphic became a real photo of this line (free) - ✏️ Change with a comment brings a graphic back"}
            return {"_note": "no real photo fits this line - use ✏️ Change with a comment for a different graphic."}
        else:
            return {"_note": "🔁 this shot cannot be redone as it is - use ✏️ Change with a comment or 📷 Real photo with search words."}
    if kind == "image":
        r = A.ai_image(mr.ElevenLabs(), feedback, GEN / f"beat{i}_fix", dark=dark)
        _set_picture(edl, i, {"type": "image", "src": f"gen/{r['src']}", "motion": "kenBurns"})
        return {str(i): note or f"new AI picture from your words (~{mr.IMAGE_CREDITS} credits)"}
    if kind == "page" and feedback:
        from playwright.sync_api import sync_playwright
        with sync_playwright() as pw:
            br = pw.chromium.launch()
            r = R.website(feedback, b.get("highlight_text", ""), GEN / f"beat{i}_fix", br)
            br.close()
        if r:
            _set_picture(edl, i, {"type": "website", "src": f"gen/{r['src']}", "url": feedback,
                                  **({"highlight": r["highlight"]} if r.get("highlight") else {})})
            return {str(i): note or "page captured again"}
        return {"_note": f"the page {feedback} could not be captured - try 📷 with search words."}
    if kind in ("photo", "logo"):
        r = R.real_photo(feedback, b.get("domain", ""), GEN / f"beat{i}_fix", used=used_photos(edl, but=i),
                         line=mr.se.TAG.sub("", line)) if kind == "photo" else None  # the beat's official site first
        r = r if r and r.get("src") else None
        if r:
            _set_picture(edl, i, {"type": "photo", "src": f"gen/{r['src']}", "cut": r.get("cut", False), "source": r.get("source")})
            return {str(i): note or f"real photo of '{feedback}'"}
        lg = R.logo(feedback, GEN / f"beat{i}_fixlogo")
        if lg:
            _set_picture(edl, i, {"type": "logo", "src": f"gen/{lg['src']}", "name": lg.get("name") or ""})
            return {str(i): note or f"no photo found - the '{feedback}' logo"}
        return {"_note": f"no real photo or logo found for '{feedback}' - try other search words or ✏️ with a comment."}
    return {"_note": "unknown change"}


def recapture_pages(edl: dict, script: dict) -> str:
    """Capture every website/article shot again with the current capture rules (pop-ups cleared, highlight checked).
    Free - no credits. Shots whose page can't be captured keep their old picture."""
    from playwright.sync_api import sync_playwright
    beats = script.get("beats", [])
    phrase = {b.get("url"): b.get("highlight_text", "") for b in beats if b.get("url")}

    def url_of(sh: dict) -> str:  # article screenshots don't keep their url: take it from the beat the picture came from
        m = re.match(r"(?:gen/)?beat(\d+)", str(sh.get("src", "")).split("/")[-1])
        b = beats[int(m.group(1))] if m and int(m.group(1)) < len(beats) else {}
        return sh.get("url") or b.get("url", "")
    done = kept = 0
    with sync_playwright() as pw:
        browser = pw.chromium.launch()
        for i, sh in enumerate(edl["shots"]):
            url = url_of(sh) if sh.get("type") in ("website", "screenshot") else ""
            if not url:
                continue
            r = R.website(url, phrase.get(url, ""), GEN / f"beat{i}_page", browser)
            if not r:
                kept += 1
                continue
            sh["src"] = f"gen/{r['src']}"
            sh.pop("highlight", None)
            if r.get("highlight"):
                sh["highlight"] = r["highlight"]
            done += 1
        browser.close()
    return f"{done} page shot(s) captured again" + (f", {kept} kept (page unavailable)" if kept else "")


def main() -> int:
    edl = json.loads((GEN / "edl.json").read_text())
    script = json.loads((WORK / "script.json").read_text())
    look = mr.PROFILE["look"]
    notes = []

    for s in edl["shots"]:  # logos everywhere in the edit
        if s.get("cover"):
            fix_cover(s["cover"])
        if s["type"] in ("logo", "logovs"):
            for k in ("src", "srcB"):
                if s.get(k):
                    s[k] = _logo(s[k]) or s[k]
        for el in s.get("elements") or []:
            if el.get("kind") == "logo":
                el["src"] = _logo(el["src"]) or el["src"]
    for lay in ("a", "b"):
        f = GEN / f"cover-{lay}.json"
        if f.exists():
            c = fix_cover(json.loads(f.read_text()))
            c["theme"] = look["theme"]
            f.write_text(json.dumps(c))
    kept = []  # stickers that would show as blank glowing boxes are dropped
    for st in edl.get("stickers") or []:
        if str(st.get("src", "")).startswith("gen/") and (PUB / st["src"]).exists() and R.blank_box(PUB / st["src"]):
            notes.append(f"blank sticker at {st['at']:.0f}s removed")
            continue
        kept.append(st)
    if edl.get("stickers") is not None:
        edl["stickers"] = kept

    regen = [float(x) for x in os.environ.get("REGEN_AT", "").replace(" ", "").split(",") if x]
    if regen:
        from pipeline import assets as A
        from pipeline.elevenlabs_client import ElevenLabs
        el = ElevenLabs()
        for t in regen:
            gone = [st for st in edl.get("stickers") or [] if st["at"] - 0.2 <= t <= st["at"] + st.get("dur", 1.5) + 0.2]
            if gone:  # the problem at this moment is a pop-up sticker: drop it (no new picture needed)
                edl["stickers"] = [st for st in edl["stickers"] if st not in gone]
                notes.append(f"{t:.0f}s: sticker removed")
                continue
            # frame-review times are shot starts rounded to whole seconds ("31s" = a shot starting 30.5-31.5s), so
            # look at every shot on screen between t-0.5 and t+1 and take the AI picture among them
            near = [k for k, s in enumerate(edl["shots"]) if s["start"] < t + 1.0 and s["end"] > t - 0.5]
            i = next((k for k in near if edl["shots"][k]["type"] in ("image", "hook") and edl["shots"][k].get("src")), None)
            if i is None or i >= len(script.get("beats", [])):
                notes.append(f"{t:.0f}s: not an AI picture - not regenerated")
                continue
            b = script["beats"][i]
            prompt = b.get("visual_prompt") or f"realistic editorial photo of: {mr.se.TAG.sub('', b['text'])}"
            # documents never carry a nationality the story isn't about ("British passport" in a China/Dubai story)
            prompt = re.sub(r"\b[A-Z][a-z]+ (passport|ID card|id card|identity card|flag)", r"closed generic \1", prompt)
            prompt += ", no passports or ID documents visible, no handwriting or readable text anywhere"
            r = A.ai_image(el, prompt, GEN / f"beat{i}_redo", dark=mr.sound.profile_for(script) in mr.sound.DARK)
            edl["shots"][i]["src"] = f"gen/{r['src']}"
            notes.append(f"{t:.0f}s: picture regenerated (~{mr.IMAGE_CREDITS} credits)")

    if os.environ.get("REVOICE", "").lower() in ("1", "true", "yes"):
        notes.append(revoice(edl, script))

    if os.environ.get("RECAPTURE", "").lower() in ("1", "true", "yes"):
        notes.append(recapture_pages(edl, script))

    for item in [x for x in os.environ.get("FIX", "").split(";") if "=" in x and ":" in x]:
        when, rest = item.split("=", 1)
        kind, text = rest.split(":", 1)
        t, kind, text = float(when.strip().rstrip("s")), kind.strip().lower(), text.strip()
        i = next((k for k, s in enumerate(edl["shots"]) if s["start"] <= t < s["end"]), None)
        if i is None or edl["shots"][i]["type"] in ("cover", "outro", "takeaway"):
            notes.append(f"{t:.0f}s: nothing to replace")
            continue
        sh = edl["shots"][i]
        old_src = sh.get("src")
        if kind == "image":
            from pipeline import assets as A
            from pipeline.elevenlabs_client import ElevenLabs
            base = A.STYLE.split(", any documents")[0]  # the owner's prompt decides what documents/people appear
            data, mime = ElevenLabs().image(text + base)
            p = GEN / f"beat{i}_fix.{'png' if 'png' in mime else 'jpg'}"
            p.write_bytes(data)
            for k in ("cut", "elements", "name", "role", "url", "highlight", "captured", "via", "entry"):
                sh.pop(k, None)
            sh.update(type="image", src=f"gen/{p.name}", motion=sh.get("motion") or "kenBurns")
            notes.append(f"{t:.0f}s: new picture from your prompt (~{mr.IMAGE_CREDITS} credits)")
            twin_cuts(edl, i, old_src)
        elif kind == "photo":
            r = R.real_photo(text, "", GEN / f"beat{i}_fix", used=used_photos(edl, but=i))
            r = r if r and r.get("src") else None
            lg = None if r else R.logo(text, GEN / f"beat{i}_fixlogo")
            if lg:  # no usable photo: the organisation's logo beats keeping a wrong picture
                for k in ("elements", "name", "role", "url", "highlight", "captured", "via", "motion", "src", "srcB", "cut"):
                    sh.pop(k, None)
                sh.update(type="logo", src=f"gen/{lg['src']}", name=lg.get("name") or text)
                notes.append(f"{t:.0f}s: no photo for '{text}' - its logo instead")
                twin_cuts(edl, i, old_src)
                continue
            if not r:
                notes.append(f"{t:.0f}s: no usable real photo found for '{text}' - kept the old shot")
                continue
            for k in ("elements", "name", "role", "url", "highlight", "captured", "via", "motion", "src", "srcB"):
                sh.pop(k, None)
            sh.update(type="photo", src=f"gen/{r['src']}", cut=r.get("cut", False))
            notes.append(f"{t:.0f}s: real photo of '{text}'")
        twin_cuts(edl, i, old_src)

    if os.environ.get("SHOT"):  # storyboard: change one shot by index (no render follows)
        changed = apply_shot(edl, script, os.environ["SHOT"], os.environ.get("FEEDBACK", ""))
        (WORK / "changed.json").write_text(json.dumps(changed))
        notes.append("storyboard: " + "; ".join(f"shot {k}: {v}" for k, v in changed.items()))

    replaced = [i for i, s in enumerate(edl["shots"]) if str(s.get("src", "")).split("/")[-1].startswith(f"beat{i}_")
                and any(x in s["src"] for x in ("_redo", "_fix"))]
    if replaced and edl.get("stickers"):
        relayout(edl, replaced)
        notes.append("stickers re-placed on the new picture(s)")

    from pipeline.build_edl import assign_entries, edit_style, split_long_shots
    n = split_long_shots(edl["shots"], [w["start"] for w in edl.get("words") or []], {**look, **edit_style(script)})
    if n:
        notes.append(f"{n} long shot(s) split into two cuts (opening hook card shortened)")
    assign_entries(edl["shots"], script)  # varied cut-out entrances for older reels too

    if not look.get("takeaway_card", True) and any(s["type"] == "takeaway" for s in edl["shots"]):
        edl["shots"] = [s for s in edl["shots"] if s["type"] != "takeaway"]
        notes.append("SAVE THIS card removed")
    edl["durationSec"] = round(max(s["end"] for s in edl["shots"]), 3)
    out = next((s for s in edl["shots"] if s["type"] == "outro"), None)
    if out and look.get("outro"):  # current slate details (button, website, contact line); keep the reel's own question
        cfg = look["outro"]
        for k in ("icon", "wordmark", "action", "url", "contact"):
            if cfg.get(k):
                out["outro"][k] = cfg[k]
        if cfg.get("keep_colour"):  # logos in their own colours (decision 163)
            out["outro"]["keepColour"] = True
        else:
            out["outro"].pop("keepColour", None)
    if out:  # the end slate's blurred background follows the (possibly replaced) last picture
        last = next((s for s in reversed(edl["shots"]) if s.get("src") and s["type"] not in ("outro", "takeaway")), None)
        if last:
            out["outro"].pop("bg", None), out["outro"].pop("bgVideo", None)
            out["outro"]["bgVideo" if last["type"] == "video" else "bg"] = last["src"]
    if look.get("outro") and not out:
        from pipeline.elevenlabs_client import ElevenLabs
        try:
            el = ElevenLabs()
        except Exception:  # noqa: BLE001 - no key: the slate still works, just without its sound
            el = None
        mr.add_outro(edl, script, look["outro"], el)
        notes.append("brand end slate added")
    edl["theme"] = look["theme"]
    if edl.get("music") and str(edl["music"].get("src", "")).startswith("gen/"):
        import subprocess as sp
        try:  # a re-voiced reel can be longer than its composed music: loop it (seamless by design)
            secs = float(sp.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0",
                                 str(PUB / edl["music"]["src"])], capture_output=True, text=True).stdout.strip() or 0)
            if secs and secs < edl["durationSec"] - 0.5:
                edl["music"]["loop"] = True
                notes.append(f"music looped ({secs:.0f}s track, {edl['durationSec']:.0f}s reel)")
        except Exception:  # noqa: BLE001
            pass

    script["caption_full"] = mr.full_caption(script)
    (WORK / "script.json").write_text(json.dumps(script, indent=2, ensure_ascii=False))
    (GEN / "edl.json").write_text(json.dumps(edl, indent=2))
    m = WORK / "media.json"
    media = json.loads(m.read_text()) if m.exists() else {"credits": 0, "title": script["title"]}
    found = qa.check(script, edl)
    media.update(duration=edl["durationSec"], caption=script["caption_full"], credits=0, title=script["title"])
    media.pop("qa", None)
    if found:
        media["qa"] = found
    m.write_text(json.dumps(media, indent=2, ensure_ascii=False))
    mr.summary(f"## ✂️ Re-edit (reuses saved media; anything new is listed)\n\n{'; '.join(notes) or 'logos re-cleaned, caption rebuilt'}"
               f" · {edl['durationSec']}s\n")
    return 0


if __name__ == "__main__":
    sys.exit(main())
