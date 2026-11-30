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
