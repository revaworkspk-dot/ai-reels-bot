"""Web-page shots that are fit to show: capture -> Claude looks at it -> another official page -> a designed graphic.

Weekly digest 2026-12-07 (both channels): page captures with tiny or garbled text, ads, and highlighted lines that
contradict the voice were the most common notes. Every check runs on the Max subscription (no ElevenLabs credits).
"""
from __future__ import annotations

import os
from pathlib import Path
from urllib.parse import urlparse

from pipeline import real_assets as R

OTHER_PAGE_SCHEMA = {
    "type": "object",
    "properties": {
        "ok": {"type": "boolean", "description": "true if a different page that states the line was found and opened"},
        "url": {"type": "string"},
        "highlight_text": {"type": "string", "description": "3-12 words copied verbatim from that page, stating the line"},
        "photo_query": {"type": "string", "description": "the one real place/building/organisation to photograph instead"},
    },
    "required": ["ok", "url", "highlight_text", "photo_query"],
}

GRAPHIC_SCHEMA = {"type": "object", "properties": {
    "kind": {"type": "string", "enum": ["document", "checklist", "steps", "compare", "none"]},
    "headline": {"type": "string", "description": "2-5 word title"},
    "kicker": {"type": "string", "description": "2-5 word small line above the title"},
    "doc_title": {"type": "string"}, "stamp": {"type": "string"}, "seal": {"type": "string"},
    "items": {"type": "array", "items": {"type": "string"}, "maxItems": 5},
    "steps": {"type": "array", "maxItems": 3, "items": {"type": "object", "properties": {
        "title": {"type": "string"}, "sub": {"type": "string"}}, "required": ["title"]}},
    "left": {"type": "object", "properties": {"title": {"type": "string"}, "rows": {"type": "array", "items": {"type": "string"}}}},
    "right": {"type": "object", "properties": {"title": {"type": "string"}, "rows": {"type": "array", "items": {"type": "string"}}}},
    "pick": {"type": "string", "enum": ["left", "right", "none"]}},
    "required": ["kind"]}


def enabled() -> bool:
    return os.environ.get("PAGE_CHECK", "1") != "0"


def other_page(line: str, current_url: str) -> dict:
    """Claude finds a DIFFERENT official page that states the line (never the same URL). Also names what to
    photograph if no page fits."""
    from pipeline.claude_cli import run_agent
    host = urlparse(current_url).netloc
    task = (f"A short video says: \"{line}\"\nIt showed this web page: {current_url} - a DIFFERENT page is needed.\n"
            f"Find another official page (the same organisation's own site {host} or the government authority's site - "
            "never a consultancy, blog or news aggregator) whose visible text states this line. It must not be the same "
            "URL (or the same page with another anchor/query). Open it with WebFetch and copy 3-12 words that appear "
            "verbatim on it and state the line - if the line says a number, date or name, the copied words must contain "
            "the SAME one. ok=false if you cannot find one. Always fill photo_query with the one real "
            "place, building or organisation a photo of which would show this line (e.g. 'Almas Tower Dubai').")
    try:
        out = run_agent("checker", task, OTHER_PAGE_SCHEMA, tools="WebSearch,WebFetch", timeout=360, max_turns=14,
                        system="You find official source pages for a short-video editor. Be literal and brief.")
    except Exception as e:  # noqa: BLE001
        print(f"other page search failed: {str(e)[:160]}")
        return {"ok": False, "url": "", "highlight_text": "", "photo_query": ""}

    def norm(u: str) -> str:
        return u.split("#")[0].split("?")[0].rstrip("/").lower()
    if out.get("ok") and norm(out.get("url", "")) == norm(current_url):
        out["ok"] = False
    print(f"other page for '{line[:60]}': {out}")
    return out


def looks_ok(shot: dict, gen: Path, line: str, highlight_text: str) -> bool:
    """Claude looks at the capture exactly as the viewer will see it (highlight box drawn in). Checker down -> accept."""
    if not enabled() or not line:
        return True
    from pipeline import vision
    src = gen / shot["src"]
    tmp = src.with_name(src.stem + "_check.jpg")
    try:
        from PIL import Image, ImageDraw
        im = Image.open(src).convert("RGB")
        hl = shot.get("highlight")
        if hl:
            w, h = im.size
            box = [hl["x"] / 100 * w, hl["y"] / 100 * h, (hl["x"] + hl["w"]) / 100 * w, (hl["y"] + hl["h"]) / 100 * h]
            ImageDraw.Draw(im).rectangle(box, outline=(255, 120, 0), width=max(4, w // 300))
        im.thumbnail((1400, 1400))
        im.save(tmp, "JPEG", quality=88)
        ok, what = vision.check_page(tmp, line, highlight_text, bool(hl))
        print(f"  page check {shot.get('url', '')[:70]}: {'OK' if ok else 'REJECTED'} - {what}")
        return ok
    except Exception as e:  # noqa: BLE001
        print(f"  page check unavailable ({str(e)[:120]}) -> accept")
        return True
    finally:
        tmp.unlink(missing_ok=True)


def best_page(url: str, highlight_text: str, out: Path, browser, line: str = "") -> tuple[dict | None, dict]:
    """(shot, info). The page if its capture passes the check; else another official page that passes; else None.
    info: {"photo_query": ..., "tried": [...]} for the caller's fallback (photo / graphic)."""
    info = {"photo_query": "", "tried": [url]}
    shot = R.website(url, highlight_text, out, browser)
    if shot and looks_ok(shot, out.parent, line, highlight_text):
        return shot, info
    if not enabled() or not line:
        return shot, info
    alt = other_page(line, url)
    info["photo_query"] = alt.get("photo_query", "")
    if alt.get("ok") and alt.get("url"):
        info["tried"].append(alt["url"])
        shot = R.website(alt["url"], alt.get("highlight_text", ""), out, browser)
        if shot and looks_ok(shot, out.parent, line, alt.get("highlight_text", "")):
            shot["highlight_text"] = alt.get("highlight_text", "")
            return shot, info
    return None, info


def graphic_for(line: str) -> dict | None:
    """A designed graphic (free, drawn by the renderer) that states the line, when no page is fit to show.
    Returns beat fields incl. "shot", or None if the line doesn't suit one."""
    from pipeline.build_edl import GRAPHICS, graphic_ok
    from pipeline.claude_cli import run_agent
    task = (f"A short vertical video says this line: \"{line}\"\nDesign ONE simple on-screen graphic that states it, "
            "using only facts and words said in the line (no new numbers, names or claims):\n"
            "- checklist: 2-4 items, 1-3 words each, in the order said (a list of things/requirements);\n"
            "- steps: 2-3 steps {title 2-4 words, sub max 7 words} (an order of events);\n"
            "- compare: left/right columns with a title and 1-3 short rows each (two options or before/after facts);\n"
            "- document: a named official paper - doc_title 1-3 words, stamp = one word said in the line, seal = issuer;\n"
            "- none: if the line is not a list, an order, a comparison or about a document.\n"
            "Always give a headline (2-5 words) and a kicker (2-5 words).")
    try:
        g = run_agent("checker", task, GRAPHIC_SCHEMA, tools="", timeout=180, max_turns=3,
                      system="You design clean editorial graphics for a short-video editor. Be literal and brief.")
    except Exception as e:  # noqa: BLE001
        print(f"graphic design failed: {str(e)[:160]}")
        return None
    g = dict(g)
    g["shot"] = g.pop("kind", "none")
    if g["shot"] not in GRAPHICS or not graphic_ok(g):
        return None
    return g
