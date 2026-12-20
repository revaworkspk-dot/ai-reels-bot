"""Claude looks at images (Max subscription, no ElevenLabs credits):
- check_sticker: does this cut-out really show the object? (stops "matches" -> Matchbox Toys factory)
- zones: where is baked-in text / the key subject in a background image, so stickers don't cover it.
Model: channels/<id>/profile.json -> claude_models.checker.
"""
from __future__ import annotations

from pathlib import Path

from pipeline.claude_cli import ClaudeError, run_agent

SYSTEM = ("You are a strict visual QA checker for a short-video editor. Open the image file with the Read tool, look at it, "
          "and answer only what is asked. Be literal: judge what is actually visible, not what the file name suggests.")

STICKER_SCHEMA = {
    "type": "object",
    "properties": {
        "ok": {"type": "boolean", "description": "true only if the main visible subject literally IS the requested object"},
        "what": {"type": "string", "description": "what the image actually shows, max 10 words"},
    },
    "required": ["ok", "what"],
}

ZONES_SCHEMA = {
    "type": "object",
    "properties": {
        "zones": {"type": "array", "maxItems": 6, "items": {"type": "object", "properties": {
            "kind": {"type": "string", "enum": ["text", "face", "subject"]},
            "label": {"type": "string"},
            "x": {"type": "number"}, "y": {"type": "number"}, "w": {"type": "number"}, "h": {"type": "number"}},
            "required": ["kind", "label", "x", "y", "w", "h"]}},
    },
    "required": ["zones"],
}


def check_sticker(path: Path, query: str) -> tuple[bool, str]:
    """(ok, what). If the checker itself fails, returns (None-ish False, reason) and the caller decides."""
    path = Path(path).resolve()
    task = (f"Image file: {path}\n\nThis cut-out will pop on screen while the narrator says '{query}'. "
            f"Is the main subject clearly and literally '{query}' (the everyday object/animal/thing), recognisable at a glance? "
            "Answer ok=false for: a building, a shop, a brand/product box with a different name, a poster, text, a logo, a person, "
            "a scene with many things, or anything a viewer would not instantly read as that object. "
            "Also ok=false if it shows a specific country's name, emblem or flag (e.g. a 'British passport') unless the "
            f"request itself names that country ('{query}').")
    out = run_agent("checker", task, STICKER_SCHEMA, tools="Read", timeout=240, system=SYSTEM,
                    add_dirs=(str(path.parent),), max_turns=4)
    return bool(out.get("ok")), str(out.get("what", ""))[:80]


def check_logo(path: Path, brand: str) -> tuple[bool, str]:
    """(ok, what): is this picture the logo of `brand` itself (decision 217: logos from websites and image search)?"""
    path = Path(path).resolve()
    task = (f"Image file: {path}\n\nThis will be shown as the logo of '{brand}' while the narrator names it. "
            f"Is it clearly the logo (emblem and/or wordmark) of '{brand}' itself, readable at a glance? "
            "Answer ok=false for: the logo of a different organisation, a parent or partner, a sub-brand, campaign, event "
            "or award logo, an old logo if a newer one is obvious, a photo, a banner or ad with other text, a screenshot, "
            "a blurry or cropped mark, or several logos together. A plain wordmark of the name counts as ok.")
    out = run_agent("checker", task, STICKER_SCHEMA, tools="Read", timeout=240, system=SYSTEM,
                    add_dirs=(str(path.parent),), max_turns=4)
    return bool(out.get("ok")), str(out.get("what", ""))[:80]


PHOTO_SCHEMA = {
    "type": "object",
    "properties": {
        "ok": {"type": "boolean", "description": "false only if the photo clearly shows something other than what was asked"},
        "what": {"type": "string", "description": "what the photo actually shows (place / thing / any readable name), max 12 words"},
    },
    "required": ["ok", "what"],
}


def _channel_photo_rules() -> list[str]:
    """Extra refusals a channel adds to the photo check (profile.json -> photo_check_rules), e.g. Shortlist: no temples
    or rites on screen (Croesus reel, 11 Dec: a Temple of Artemis photo passed as "Sardis city walls")."""
    try:
        from pipeline import profile
        return [str(r) for r in profile.load().get("photo_check_rules") or []]
    except Exception:  # noqa: BLE001
        return []


def check_photo(path: Path, query: str, line: str = "") -> tuple[bool, str]:
    """(ok, what): is this real photo of `query`, or of somewhere/something else (Festival City or a Gulfood stand
    for 'Jafza')? Raises if the checker is unavailable - the caller decides."""
    path = Path(path).resolve()
    said = f" while the narrator says: \"{line[:300]}\"" if line else ""
    task = (f"Image file: {path}\n\nThis real photo was found by searching '{query}'. It will be shown full screen{said}.\n"
            "Answer ok=false if ANY of these is true:\n"
            "- readable signs, logos, banners or captions name a DIFFERENT place, company, event or product than the search "
            "(e.g. 'Dubai Festival City' or 'Gulfood' when the search is a free zone);\n"
            "- it is clearly a different kind of thing (an exhibition stand, a shopping mall, a hotel lobby, a stadium, a "
            "food stall) than the search names;\n"
            "- it is not a photo of a real scene: a map, a diagram, a poster, a page of text, a logo, a collage, a "
            "screenshot, a watermarked stock preview;\n"
            "- it is mostly blurry, very dark, or a tiny detail nobody could recognise;\n"
            "- the search names ONE specific building, tower, landmark or venue (e.g. 'Almas Tower', 'Burj Khalifa', "
            "'DIFC Gate') and the photo does not clearly show that building as its main subject: an aerial of a whole "
            "district, a construction site, a different tower, or an indoor scene does not count;\n"
            "- it shows an event (ribbon-cutting, groundbreaking, signing, handshake, panel, award) and the spoken line "
            "is not about that event;\n"
            "- the narrator names something that should be visible (red seals, a crowd, a ship, a signature) and it is not "
            "in the photo: a different object from the same topic does not count (a printing plate for 'notes stamped "
            "with red seals' - Kublai Khan reel, 11 Dec).\n"
            + "".join(f"- {r}\n" for r in _channel_photo_rules()) +
            "Otherwise ok=true: for a general place or thing ('Dubai skyline', 'a free zone office', 'a port'), a plausible "
            "photo passes. In 'what', say what is visible and any readable name.")
    out = run_agent("checker", task, PHOTO_SCHEMA, tools="Read", timeout=240, system=SYSTEM,
                    add_dirs=(str(path.parent),), max_turns=4)
    return bool(out.get("ok")), str(out.get("what", ""))[:100]


def check_person(path: Path, name: str, role: str = "", title: str = "", line: str = "") -> tuple[bool, str]:
    """(ok, what): is this web photo a clear, real photo of ONE person who can be `name` (decision 256)? Claude cannot
    recognise faces with certainty, so it judges the page title, the setting and the person against the name and role,
    and rejects anything that is not a clean single-person photo. Raises if the checker is unavailable."""
    path = Path(path).resolve()
    task = (f"Image file: {path}\n\nThis photo was found on a web page titled \"{title[:200]}\" by searching for "
            f"'{name}'{f' ({role})' if role else ''}. It will be shown as a cut-out of that person"
            f"{f' while the narrator says: \"{line[:240]}\"' if line else ''}.\n"
            "Answer ok=false if ANY of these is true:\n"
            "- ANY other person's face, head or body is visible beside or behind the main person, even partly or out of "
            "focus (the cut-out keeps everyone in the frame - Mustafa Kamal with two aides behind him, 20 Dec);\n"
            "- the main person is small, turned away, blurred or cut off;\n"
            "- it is not a real photo: a drawing, cartoon, AI-looking face, poster, collage, meme, screenshot, video "
            "thumbnail with text, or a picture with a watermark or a big logo over it;\n"
            "- nothing fits the name and role: the page title is about someone else, the clothing/setting clearly belongs "
            "to a different kind of person (a footballer for a politician), or the gender or age clearly differs;\n"
            "- it is a crowd, an event banner or a group stage photo.\n"
            "Otherwise ok=true. In 'what', say who and what is visible and anything that names the person.")
    out = run_agent("checker", task, PHOTO_SCHEMA, tools="Read", timeout=240, system=SYSTEM,
                    add_dirs=(str(path.parent),), max_turns=4)
    return bool(out.get("ok")), str(out.get("what", ""))[:100]


CUTOUT_SCHEMA = {
    "type": "object",
    "properties": {
        "ok": {"type": "boolean", "description": "true only if the cut-out is the subject alone, whole, with clean edges"},
        "what": {"type": "string", "description": "what is in the cut-out, and what is wrong with it if anything, max 14 words"},
    },
    "required": ["ok", "what"],
}


def check_cutout(path: Path, subject: str) -> tuple[bool, str]:
    """(ok, what): is this cut-out (background removed) ONLY the subject, whole, with clean edges? The cut-out is put on a
    flat grey so leftover background, people or cars stand out. Raises if the checker is unavailable."""
    from PIL import Image
    path = Path(path).resolve()
    cut = Image.open(path).convert("RGBA")
    board = Image.new("RGB", cut.size, (128, 128, 128))
    board.paste(cut, mask=cut.getchannel("A"))
    k = min(1.0, 1600 / max(board.size))
    view = path.with_name(path.stem + "_check.jpg")
    board.resize((max(1, round(board.width * k)), max(1, round(board.height * k)))).save(view, quality=90)
    task = (f"Image file: {view}\n\nThis is a cut-out: the background of a photo was removed and the result was put on flat "
            f"grey. It should show ONLY '{subject[:200]}' and will be placed on an ad or a video by itself.\n"
            "Answer ok=false if ANY of these is true:\n"
            "- other things are still attached: people, cars, trees, street furniture, other buildings, chunks of sky, "
            "ground or the original background;\n"
            "- the subject is cut off: part of it is missing, chopped by the photo's edge or eaten into by the removal;\n"
            "- the edges are ragged, blotchy or have a visible halo or fringe;\n"
            "- it is not clearly the subject named above.\n"
            "Otherwise ok=true. A building's own base, steps or a small plinth belonging to it is fine.")
    out = run_agent("checker", task, CUTOUT_SCHEMA, tools="Read", timeout=240, system=SYSTEM,
                    add_dirs=(str(view.parent),), max_turns=4)
    return bool(out.get("ok")), str(out.get("what", ""))[:120]


def check_reuse(path: Path, line: str, made_for: str) -> tuple[bool, str]:
    """(ok, what): can this library picture (made for another reel) be the visual for this spoken line?"""
    path = Path(path).resolve()
    task = (f"Image file: {path}\n\nThis picture was made earlier for: \"{made_for[:300]}\". A new short video wants "
            f"to show it full screen while the narrator says: \"{line[:300]}\".\nReuse is welcome: the same picture may "
            "appear in many videos. ok=true if a viewer would see it as a literal, fitting picture of THIS line (same kind "
            "of place, object, people and situation). ok=false only if it does not fit the line, shows a different "
            "country, nationality or document than the line implies, or shows something that only makes sense in the "
            "earlier story (a named event, a specific person, readable text about it).")
    out = run_agent("checker", task, PHOTO_SCHEMA, tools="Read", timeout=240, system=SYSTEM,
                    add_dirs=(str(path.parent),), max_turns=4)
    return bool(out.get("ok")), str(out.get("what", ""))[:100]


def check_page(path: Path, line: str, highlight_text: str = "", has_highlight: bool = False) -> tuple[bool, str]:
    """(ok, what): is this web-page capture fit to show full screen for this line? (weekly digest: tiny text, ads,
    garbled lines, a highlight that contradicts the voice were the most common notes on both channels)."""
    path = Path(path).resolve()
    hl = (f"The orange box marks the sentence that will be highlighted (it should read: \"{highlight_text[:200]}\"). "
          if has_highlight else "No sentence is highlighted. ")
    task = (f"Image file: {path}\n\nThis is a capture of a web page. A vertical phone video shows it for a few seconds "
            f"while the narrator says: \"{line[:300]}\". {hl}\nAnswer ok=false if ANY of these is true:\n"
            "- the main text is too small to read on a phone, or the capture is mostly blank space, a menu, a cookie or "
            "sign-up banner, an error or a login/robot-check page;\n"
            "- text is garbled, overlapping or cut through the middle of a line;\n"
            "- an advert or an unrelated card/picture (another story, another product) takes a large part of the frame or "
            "sits right next to the marked sentence;\n"
            "- the marked sentence (or, with no mark, the visible text) does not state what the narrator says, or shows a "
            "DIFFERENT number, date or name for the same thing (narrator 'over 130 treaties', page '146 agreements' -> "
            "false; narrator 'nine percent', page '9%' -> fine).\n"
            "Otherwise ok=true. In 'what', say in max 12 words what is wrong, or what the page shows.")
    out = run_agent("checker", task, PHOTO_SCHEMA, tools="Read", timeout=240, system=SYSTEM,
                    add_dirs=(str(path.parent),), max_turns=4)
    return bool(out.get("ok")), str(out.get("what", ""))[:100]


def check_ai_image(path: Path, prompt: str, line: str = "") -> tuple[bool, str]:
    """(ok, what): technical faults in a generated picture - garbled lettering, broken shapes, extra limbs."""
    path = Path(path).resolve()
    task = (f"Image file: {path}\n\nThis picture was generated by AI from: \"{prompt[:4000]}\"."
            + (f" It is shown full screen while the narrator says: \"{line[:300]}\"." if line else "")
            + "\nAnswer ok=false ONLY for a fault a viewer would notice at a glance:\n"
            "- readable-looking but garbled or misspelled writing (signs, screens, documents, labels);\n"
            "- broken anatomy or objects (extra or fused fingers/limbs, melted faces, warped or floating objects);\n"
            "- it clearly shows something other than what was asked (wrong kind of place, object or people).\n"
            "Small imperfections are fine: ok=true. In 'what', name the fault in max 12 words, or say what it shows.")
    out = run_agent("checker", task, PHOTO_SCHEMA, tools="Read", timeout=240, system=SYSTEM,
                    add_dirs=(str(path.parent),), max_turns=4)
    return bool(out.get("ok")), str(out.get("what", ""))[:100]


def zones(path: Path) -> list[dict]:
    """Normalised (0-1) boxes of readable text, faces and the key subject in a full-frame background image."""
    path = Path(path).resolve()
    task = (f"Image file: {path}\n\nThis image fills a vertical 9:16 video frame. List up to 6 boxes a pop-up sticker must "
            "NOT cover: readable text (signs, headlines, labels), faces, and the one key subject. Coordinates are fractions "
            "of the image: x,y = top-left corner, w,h = size, all between 0 and 1. Return an empty list if nothing matters.")
    try:
        out = run_agent("checker", task, ZONES_SCHEMA, tools="Read", timeout=240, system=SYSTEM,
                        add_dirs=(str(path.parent),), max_turns=4)
    except (ClaudeError, Exception) as e:  # noqa: BLE001
        print(f"zones check skipped for {path.name}: {str(e)[:160]}")
        return []
    res = []
    for z in out.get("zones") or []:
        try:
            x, y, w, h = (max(0.0, min(1.0, float(z[k]))) for k in ("x", "y", "w", "h"))
        except (KeyError, TypeError, ValueError):
            continue
        if w > 0.01 and h > 0.01:
            res.append({"kind": z.get("kind", "subject"), "label": str(z.get("label", ""))[:40], "x": x, "y": y, "w": w, "h": h})
    return res


BOX_SCHEMA = {
    "type": "object",
    "properties": {
        "found": {"type": "boolean", "description": "true if the named subject is clearly in the photo"},
        "x0": {"type": "number", "description": "left edge of the subject, 0-1 of the image width"},
        "y0": {"type": "number", "description": "top edge, 0-1 of the image height"},
        "x1": {"type": "number", "description": "right edge, 0-1 of the image width"},
        "y1": {"type": "number", "description": "bottom edge, 0-1 of the image height"},
        "what": {"type": "string", "description": "what is inside the box, and what touches or overlaps it, max 14 words"},
    },
    "required": ["found", "x0", "y0", "x1", "y1", "what"],
}


def subject_box(path: Path, subject: str) -> dict | None:
    """Where the named subject is (decision 144): a box in 0-1 fractions, so a cut-out model cuts THAT building and not its
    neighbours. The photo is shown with a 10% grid so the edges can be read off. None if the subject is not there.
    Raises if the checker is unavailable."""
    from PIL import Image, ImageDraw
    path = Path(path).resolve()
    im = Image.open(path).convert("RGB")
    k = min(1.0, 1600 / max(im.size))
    im = im.resize((max(1, round(im.width * k)), max(1, round(im.height * k))))
    d = ImageDraw.Draw(im)
    for i in range(1, 10):  # a light grid with labels every 10%
        x, y = im.width * i / 10, im.height * i / 10
        d.line([(x, 0), (x, im.height)], fill=(255, 0, 255), width=1)
        d.line([(0, y), (im.width, y)], fill=(255, 0, 255), width=1)
        d.text((x + 3, 3), f"{i / 10:.1f}", fill=(255, 0, 255))
        d.text((3, y + 3), f"{i / 10:.1f}", fill=(255, 0, 255))
    view = path.with_name(path.stem + "_grid.jpg")
    im.save(view, quality=90)
    task = (f"Image file: {view}\n\nThe magenta grid lines are at every 10% of the width and height (labelled 0.1 ... 0.9). "
            f"Find '{subject[:200]}' in this photo: the ONE building, landmark or object that the name means, not its "
            "neighbours. Give the tightest box around ALL of it - from the very top (spire, roof, sign) to where it meets "
            "the ground or the photo's edge, and both sides - as fractions 0-1 of the width and height. If it is cut off by "
            "the photo's edge, the box goes to that edge. found=false if it is not clearly in the photo.")
    out = run_agent("checker", task, BOX_SCHEMA, tools="Read", timeout=240, system=SYSTEM, add_dirs=(str(view.parent),), max_turns=4)
    if not out.get("found"):
        return None
    c = lambda v: max(0.0, min(1.0, float(v or 0)))  # noqa: E731
    x0, y0, x1, y1 = c(out["x0"]), c(out["y0"]), c(out["x1"]), c(out["y1"])
    if x1 - x0 < 0.03 or y1 - y0 < 0.03:
        return None
    return {"x0": min(x0, x1), "y0": min(y0, y1), "x1": max(x0, x1), "y1": max(y0, y1), "what": str(out.get("what", ""))[:120]}
