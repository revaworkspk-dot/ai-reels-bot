"""JSON schemas for the agents. Pillars and cover textures come from the active channel profile."""
from pipeline import profile

_P = profile.load()
SOURCE = {"type": "object", "properties": {"title": {"type": "string"}, "url": {"type": "string"}}, "required": ["title", "url"]}
PILLAR = {"type": "string", "enum": list(_P["pillars"])}

SCOUT = {
    "type": "object",
    "properties": {
        "candidates": {
            "type": "array", "minItems": 3, "maxItems": 10,
            "items": {
                "type": "object",
                "properties": {
                    "title": {"type": "string"},
                    "pillar": PILLAR,
                    "hook": {"type": "string"},
                    "why_now": {"type": "string"},
                    "signal": {"type": "string", "description": "Hard popularity evidence, e.g. 'HN #2 · 900 pts · 3h' or '40 outlets in 12h'"},
                    "angle": {"type": "string"},
                    "sources": {"type": "array", "items": SOURCE, "minItems": 2},
                    "novelty": {"type": "number"}, "curiosity": {"type": "number"},
                    "visual": {"type": "number"}, "breadth": {"type": "number"},
                    "score": {"type": "number"},
                },
                "required": ["title", "pillar", "hook", "why_now", "angle", "sources", "score"],
            },
        }
    },
    "required": ["candidates"],
}

BEAT = {
    "type": "object",
    "properties": {
        "text": {"type": "string"},
        "shot": {"type": "string", "enum": ["hook", "ai_video", "image", "screenshot", "person", "versus", "stat",
                                             "logo", "logo_vs", "website", "photo", "broll", "collage"]},
        "real": {"type": "boolean"},
        "my_take": {"type": "boolean"},
        "stickers": {"type": "array", "maxItems": 4, "description": "Visual punchlines: literal pop-in cut-outs for vivid words. "
                     "A spoken list ('matches, knives and pills') = one sticker per item, each on its own word. Never on beat 0.",
                     "items": {"type": "object", "properties": {
                         "word": {"type": "string", "description": "exact word from this beat's text where it pops in"},
                         "query": {"type": "string", "description": "ONE concrete everyday object, 1-3 words, e.g. 'cow', 'box of matches', "
                                   "'kitchen knife', 'pills' - never a brand, place or person"},
                         "sfx": {"type": "string", "description": "matching sound, e.g. 'cow moo', 'match strike', 'knife shing'"},
                         "placement": {"type": "string", "enum": ["free", "on"], "description": "free (default) = empty space, never "
                                       "covering text or faces; on = deliberately lands ON something in the shot (a FAKE stamp on a headline)"},
                         "target": {"type": "string", "description": "only for placement 'on': what it lands on, e.g. 'the headline'"}},
                         "required": ["word", "query", "sfx"]}},
        "brand": {"type": "string"},
        "brand_b": {"type": "string"},
        "domain": {"type": "string"},
        "query": {"type": "string"},
        "elements": {"type": "array", "maxItems": 4, "items": {"type": "object", "properties": {
            "kind": {"type": "string", "enum": ["person", "logo", "photo"]},
            "name": {"type": "string"}, "domain": {"type": "string"}, "query": {"type": "string"}, "label": {"type": "string"}},
            "required": ["kind", "name"]}},
        "headline": {"type": "string"},
        "visual_prompt": {"type": "string"},
        "url": {"type": "string"},
        "highlight_text": {"type": "string"},
        "person_name": {"type": "string"},
        "person_name_b": {"type": "string"},
        "role": {"type": "string"},
        "label_a": {"type": "string"},
        "label_b": {"type": "string"},
        "value": {"type": "number"},
        "prefix": {"type": "string"},
        "suffix": {"type": "string"},
        "label": {"type": "string"},
    },
    "required": ["text", "shot"],
}
if _P.get("website_clips"):  # decision 233: a recorded phone scroll of a page instead of a still (pipeline/webrec.py)
    BEAT["properties"].update({
        "clip": {"type": "boolean", "description": "website/screenshot only: show the page as a recorded scroll (official lists, registers, portals, fee tables)"},
        "focus": {"type": "string", "description": "clip only: 2-6 words on that page where the scroll stops"},
        "tap": {"type": "string", "description": "clip only, optional: exact words of the link/button to tap (e.g. 'Apply now') when the line says to apply there"}})
if _P.get("map_shots"):  # decision 242: a photo beat shown as an animated OpenStreetMap shot (pipeline/mapshot.py)
    _place = {"type": "object", "properties": {"place": {"type": "string", "description": "the real place, searchable on "
              "OpenStreetMap, with its city (e.g. 'Chakri Interchange, Rawalpindi')"}, "label": {"type": "string", "description": "pin "
              "label, 1-3 words, UPPERCASE"}, "below": {"type": "boolean", "description": "label hangs under the point"}},
              "required": ["place", "label"]}
    BEAT["properties"]["map"] = {"type": "object", "description": "photo beats only, at most 2 per reel: show the line on an "
        "animated map instead of the photo (the photo is the fallback)", "properties": {
        "kind": {"type": "string", "enum": ["outline", "route", "pins"]},
        "area": {"type": "string", "description": "outline: the administrative area exactly as OpenStreetMap names it "
                 "('Islamabad Capital Territory')"},
        "from": {"type": "string", "description": "route: start place"}, "to": {"type": "string", "description": "route: end place"},
        "pins": {"type": "array", "maxItems": 4, "items": _place},
        "title": {"type": "string", "description": "optional, 2-4 words UPPERCASE on top of the map"},
        "stat": {"type": "string", "description": "optional figure card, e.g. '906 km²' (a route shows its km and minutes by itself)"}},
        "required": ["kind"]}
if _P.get("logo_overlays"):  # decision 236: the real logo laid on an AI picture as a card (pipeline/logo_overlay.py)
    BEAT["properties"]["logo_overlay"] = {"type": "string", "description": "AI-picture beats only: exact name of the one "
                                          "organisation the line is about; its real logo is overlaid as a small card"}
if _P.get("flags"):  # decision 281: national flags laid on the picture (pipeline/flags.py)
    from pipeline import flags as _FL
    BEAT["properties"]["flags"] = {"type": "array", "maxItems": 2, "items": {"type": "string", "enum": _FL.CODES},
                                   "description": "1-2 country codes the line names as its subject, in that order; real flags "
                                   "laid on the picture; at most 2 beats per reel"}
if _P.get("cast"):  # interview reels (owner, 23 Dec 2026): who says the line, and the guest's on-screen point
    BEAT["properties"]["speaker"] = {"type": "string", "enum": ["host", "guest"],
                                     "description": "interview reels only: host asks, guest answers"}
    BEAT["properties"]["fact"] = {"type": "string", "description": "interview reels, guest beats: the beat's point as an "
                                  "on-screen headline, at most 9 words, a statement with exact numbers"}
if _P.get("graphics"):  # designed graphics drawn in code (free) - channels opt in with "graphics": true
    BEAT["properties"]["shot"]["enum"] = BEAT["properties"]["shot"]["enum"] + ["checklist", "steps", "compare", "document"]
    BEAT["properties"].update({
        "kicker": {"type": "string", "description": "graphics: small caps line above the title, 2-5 words"},
        "items": {"type": "array", "maxItems": 5, "items": {"type": "string"}, "description": "checklist: 2-5 items, 1-3 words each, in the order spoken"},
        "steps": {"type": "array", "maxItems": 3, "items": {"type": "object", "properties": {
            "title": {"type": "string"}, "sub": {"type": "string"}}, "required": ["title"]}, "description": "steps: 2-3 steps in order"},
        "left": {"type": "object", "properties": {"title": {"type": "string"}, "rows": {"type": "array", "maxItems": 4, "items": {"type": "string"}}},
                 "required": ["title", "rows"]},
        "right": {"type": "object", "properties": {"title": {"type": "string"}, "rows": {"type": "array", "maxItems": 4, "items": {"type": "string"}}},
                  "required": ["title", "rows"]},
        "pick": {"type": "string", "enum": ["left", "right", "none"]},
        "doc_title": {"type": "string", "description": "document: the paper's name, 1-2 words, e.g. 'Approval', 'Trade licence'"},
        "stamp": {"type": "string", "description": "document: stamp word that lands when it is said, e.g. 'Approved'"},
        "seal": {"type": "string", "description": "document: issuer on the round seal, e.g. 'FSRA ADGM'"},
        "doc_kind": {"type": "string", "enum": ["title_deed", "noc", "trade_licence", "moa", "share_register", "emirates_id", "visa", "ejari", "certificate"],
                     "description": "document: which UAE paper it is, so it is drawn with that paper's own look (certificate = any other)"},
        "doc_body": {"type": "string", "description": "document: optional, the paper's one-sentence wording as a real one reads, people as [Name], companies as [Company Name], numbers as [0000] - the renderer fills them with the Fulan Al Fulani sample data"},
        "doc_fields": {"type": "array", "maxItems": 4, "items": {"type": "string"}, "description": "document: optional, 2-4 'Label: [placeholder]' lines the real paper shows, e.g. 'Licence No.: [000000]'"},
    })

SCRIPT = {
    "type": "object",
    "properties": {
        "title": {"type": "string"},
        "pillar": PILLAR,
        "narration": {"type": "string"},
        "beats": {"type": "array", "items": BEAT, "minItems": 6, "maxItems": 12},
        "emphasis_words": {"type": "array", "items": {"type": "string"}},
        "lesson": {"type": "string", "description": "the one concrete thing the viewer learns"},
        "takeaways": {"type": "array", "items": {"type": "string"}, "minItems": 2, "maxItems": 4},
        "share_line": {"type": "string"},
        "comment_prompt": {"type": "string"},
        "caption": {"type": "string"},
        "hashtags": {"type": "array", "items": {"type": "string"}},
        "sources": {"type": "array", "items": SOURCE, "minItems": 1},
        "cover": {"type": "object", "description": "Thumbnail/cover design", "properties": {
            "text": {"type": "string", "description": "2-4 words, UPPERCASE, one *highlighted* word, e.g. 'DID AI *CHEAT*?'"},
            "object": {"type": "string", "description": "The physical thing the story is about, as a photo query (e.g. 'AI teddy bear toy', 'humanoid robot', 'Nvidia GPU chip') - the default cover hero"},
            "person": {"type": "string", "description": "ONLY a globally recognisable figure who IS the story (Musk, Altman, Huang...). Leave empty for local officials / lesser-known people"},
            "brand": {"type": "string", "description": "Company/product brand for a logo, if any"},
            "texture": {"type": "string", "enum": list(_P["look"]["cover_textures"])}},
            "required": ["text", "texture"]},
        "audio": {"type": "object", "description": "Per-reel sound design", "properties": {
            "genre": {"type": "string", "enum": ["deep house", "tech house", "dark synth", "industrial", "eerie ambient glitch",
                                                  "phonk", "trap", "cinematic tension", "lo-fi electronic", "synthwave"]},
            "energy": {"type": "string", "enum": ["ominous", "tense", "melancholic", "eerie", "curious", "hype", "triumphant"],
                       "description": "the EMOTION of the finding (dystopian warning = ominous/melancholic)"},
            "mood": {"type": "string", "description": "3-6 words, e.g. 'tense, sleek, ominous'"},
            "styles": {"type": "array", "items": {"type": "string"}, "maxItems": 5,
                       "description": "extra production cues, e.g. '120 bpm', 'rolling sub bass', 'glitchy hats'"},
            "sfx_style": {"type": "string", "description": "texture for transition SFX, e.g. 'digital cyber', 'cinematic heavy', 'glitchy data'"},
            "stingers": {"type": "array", "maxItems": 2, "items": {"type": "object", "properties": {
                "beat": {"type": "integer"}, "prompt": {"type": "string", "description": "one short sound, e.g. 'cash register cha-ching'"}},
                "required": ["beat", "prompt"]}}},
            "required": ["energy", "genre", "mood", "sfx_style"]},
        "format": {"type": "string"},
        "hook_style": {"type": "string"},
        "series": {"type": "string"},
        "location": {"type": "object", "description": "Real place at the centre of the story (for Instagram/Facebook location tag). Omit if none.",
                     "properties": {"city": {"type": "string"}, "region": {"type": "string"}, "country": {"type": "string"},
                                    "why": {"type": "string"}},
                     "required": ["city", "country", "why"]},
    },
    "required": ["title", "pillar", "narration", "beats", "emphasis_words", "lesson", "takeaways", "caption", "hashtags", "sources"],
}
if _P["look"].get("cover_style") == "photo":  # bright real photo behind the cover words (Swiss editorial look)
    SCRIPT["properties"]["cover"]["properties"]["place"] = {"type": "string", "description": (
        "The real, photographable place the story is about, as a photo search - e.g. 'Jebel Ali Port', 'DIFC Gate "
        "Building', 'Abu Dhabi Global Market Square', 'Dubai Marina daytime'. Shown bright behind the cover words. A story from "
        "history: a real place or museum piece of that time (ruins, a coin, a banknote), never a modern city.")}
SCRIPT["properties"].update(_P.get("script_fields") or {})  # channel-only fields (e.g. Shortlist's end-slate hook)
if _P.get("script_required"):  # channel-only required fields (LooseGravel360's hook options, outro, poll, part - decision 239)
    SCRIPT["required"] = SCRIPT["required"] + [k for k in _P["script_required"] if k not in SCRIPT["required"]]

CRITIC = {
    "type": "object",
    "properties": {
        "verdict": {"type": "string", "enum": ["pass", "revised", "reject"]},
        "verification": {"type": "string", "enum": ["confirmed", "single_source", "disputed"]},
        "verification_note": {"type": "string"},
        "notes": {"type": "array", "items": {"type": "string"}},
        "script": SCRIPT,
    },
    "required": ["verdict", "notes", "verification"],
}
