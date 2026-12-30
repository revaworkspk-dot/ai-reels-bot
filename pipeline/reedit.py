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
  "36=person:<name>"    that person's own portrait (Wikipedia / Commons), cut out (free)
  "43=logo:<name>"      that organisation's real logo card (free; authority logos with the falcon are fine, decision 304)
  "cover=person:<name>" the A/B covers get a cut-out of that person's real portrait (Wikipedia / Commons, free)
  "cover=place:<search>" the A/B covers get a real photo behind the words (free)
  "series=name:<SERIES>" the reel joins one of the channel's series: badge on the video and the covers (free)
  "cover=upload:<id>"   the A/B covers get the owner's own photo (Desk Library photo <id>) behind the words (free)
  "cover=beat:"         the A/B covers get the reel's own first two pictures behind the words (free)
  "cover=undo:"         the A/B covers go back to the backdrop they had before the last upload (free)
Storyboard (SHOT="shot:<i>:<kind>"): besides redo/comment/photo/ban/set, "upload" puts the owner's own photo (FEEDBACK =
{"desk_photo": <Desk Library id>}) or video ({"desk_video": <id>}, fitted to the shot, muted, 9:16) on that one shot, "record"
records a website scrolling on a phone ({"record_url": <link>, "focus": <words>}, decision 232), and "undo" puts back the shot's picture from before its last change.
Every change first saves the shot as it was (work/undo.json + gen/undo/), so Undo never touches other shots, voice or music.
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
    audio, words = mr.speak(ElevenLabs(), text, script["narration"], mr.VOICE_STYLES["default"])  # Urdu channels: decision 241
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


def new_music(edl: dict, script: dict, style: str) -> str:
    """FIX "music=style:<words>": a newly composed track for this reel in the style the owner names (Central Asia reel,
    12 Dec 2026: "create a regional -stan music track"), fitted to the current word timings (after a revoice, the new
    ones). The words lead the style; the reel's emotion profile keeps the arc (hook, groove, twist, outro). ~music credits."""
    from pipeline import sound
    from pipeline.elevenlabs_client import ElevenLabs, TimedWord
    words = [TimedWord(w["text"], w["start"], w["end"]) for w in edl.get("words") or []]
    if not words or not style:
        return "music: no word timings or no style given - kept the old music"
    a = dict(script.get("audio") or {})
    parts = [s.strip() for s in style.split(",") if s.strip()]
    a.update(genre=parts[0], styles=parts[1:7], mood=a.get("mood") or "")
    path, cost = sound.make_music(ElevenLabs(), {**script, "audio": a}, words, GEN / "music.mp3")
    if not path:
        return "music: composition failed - kept the old music"
    edl["music"] = {**(edl.get("music") or {}), "src": "gen/music.mp3"}
    edl["music"].pop("loop", None)  # composed for this length
    return f"new music composed: {style[:80]} (~{cost} credits)"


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
                "properties": {"kind": {"type": "string", "enum": ["document", "checklist", "steps", "compare", "stat", "statement"]},
                               "headline": {"type": "string", "description": "2-5 word title that states the line's actual point"},
                               "value": {"type": "number", "description": "stat only: the one number"},
                               "prefix": {"type": "string"}, "suffix": {"type": "string", "description": "stat only, e.g. %"},
                               "label": {"type": "string", "description": "stat only: 2-5 words saying what the number is (e.g. 'shareholders ki manzoori')"},
                               "quote": {"type": "string", "description": "statement only: the line's point as one short sentence, max 12 words, set large"},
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
    "same_person_as": {"type": "integer", "description": "image only, and only when the comment asks for the same person "
                       "as another shot: that shot's number; its AI picture is used as the face reference"},
    "note": {"type": "string", "description": "one short line for the owner: what will be shown now"}},
    "required": ["action", "text", "note"]}


if mr.PROFILE.get("map_shots"):  # 20 Dec: "do a map animation instead" on a shot comment (decision 242 maps, per shot)
    from pipeline.schemas import BEAT as _BEAT
    SHOT_SCHEMA["properties"]["action"]["enum"].append("map")
    SHOT_SCHEMA["properties"]["map"] = {**_BEAT["properties"]["map"], "description": "map only: the animated OpenStreetMap shot"}

from pipeline.pages import other_page  # noqa: E402,F401  (moved to pipeline/pages.py)


def used_photos(edl: dict, but: int | None = None) -> set:
    """Fingerprints of the pictures a new search for shot `but` must not bring back: the shot's OWN current picture (a
    Redo that returns the same photo changed nothing - owner, 11 Dec: "redo brings the same back") and every other
    picture of this reel, the cover included (never the same picture twice in one reel - decision 183)."""
    out = set()
    for sh in edl["shots"]:
        c = sh.get("cover") or {}
        for el in [sh] + list(sh.get("elements") or []) + [{"src": c.get(k)} for k in ("texture", "person")]:
            src = el.get("src")
            if src and (PUB / src).exists():
                out.add(R.dhash((PUB / src).read_bytes()))
    return out


def _beat_of(sh: dict, script: dict) -> dict:
    """The script beat behind a shot ({} when unknown). Never from a changed picture's file name: that number is the
    shot index, and it pointed at the wrong beat on every reel with a split shot (decision 177)."""
    from pipeline.build_edl import beat_index
    n, beats = beat_index(sh), script.get("beats") or []
    return beats[n] if n is not None and 0 <= n < len(beats) else {}


def _keep_beat(sh: dict) -> None:
    """Call BEFORE a shot's picture is replaced: the shot remembers which beat it belongs to."""
    from pipeline.build_edl import beat_index
    n = beat_index(sh)
    if n is not None:
        sh["beat"] = n


def split_now(edl: dict, look: dict) -> int:
    """Cut long shots in two (retention) - but never during a storyboard change: the cards and their buttons are keyed
    by shot index, and a new cut in the middle would make every later button act on the shot before it. The render
    run (no SHOT) makes the cuts (decision 177)."""
    if os.environ.get("SHOT"):
        return 0
    from pipeline.build_edl import split_long_shots
    return split_long_shots(edl["shots"], [w["start"] for w in edl.get("words") or []], look)


def keep_interview(edl: dict, before: dict) -> None:
    """An interview shot that a FIX turned into a picture shot goes back to the interview layout (portrait cards, the
    host's question or the guest's fact), with the new picture in the middle (decision 296; frame review 26 Dec)."""
    for sh in edl["shots"]:  # pictures an earlier fix brought (beat<i>_fix.*) are photos or AI pictures, never pages
        if sh.get("type") == "interview" and "_fix." in str(sh.get("src", "")) and not sh.get("fit"):
            sh["fit"] = "center"
    for k, old in before.items():
        sh = edl["shots"][k]
        if sh.get("type") == "interview":
            continue
        src = str(sh.get("src") or "")
        new = dict(old)
        if src.endswith((".png", ".jpg", ".jpeg", ".webp")):
            new["src"] = src
            new["fit"] = "center"  # a fix brings a photo or AI picture, never a page
        edl["shots"][k] = new


def _set_picture(edl: dict, i: int, new: dict) -> None:
    sh, old_src = edl["shots"][i], edl["shots"][i].get("src")
    _keep_beat(sh)
    for k in ("cut", "elements", "name", "role", "url", "highlight", "captured", "via", "entry", "srcB", "source", "credit", "text",
              "hideCaptions", "cover", "value", "prefix", "suffix", "label", "clipFrom", "badge"):
        sh.pop(k, None)
    sh.update(new)
    for k in [k for k, v in new.items() if v is None]:  # {"src": None}: a collage has no picture of its own
        sh.pop(k, None)
    twin_cuts(edl, i, old_src)


COVER_SCHEMA = {"type": "object", "properties": {
    "text": {"type": "string", "description": "new cover words (2-4 words, UPPERCASE, one *highlighted* word) or empty to keep"},
    "hero": {"type": "string", "enum": ["keep", "new", "none"], "description": "the cut-out: keep it, a new object, or none"},
    "object": {"type": "string", "description": "hero=new: ONE recognisable physical thing tied to the story, as a photo query - never a sheet of paper, document or letter"},
    "texture": {"type": "string", "description": "a backdrop from the channel list, or empty to keep"},
    "place": {"type": "string", "description": "a REAL photo behind the words instead: photo search words for the real "
              "place the story is about, with its city (e.g. 'Karachi skyline Clifton daytime'); empty to keep"},
    "layout": {"type": "string", "enum": ["keep", "left", "center"],
               "description": "placement: left = words on the right, cut-out bottom left; center = words centred on top, "
                              "cut-out centred below (best for a wide object or when words or cut-out sit badly). keep = no change"},
    "note": {"type": "string"}}, "required": ["hero", "note"]}


def _cover_files(update: dict) -> None:
    """The video's first beat and the A/B cover images share the cover design: change them together - but A and B stay
    two different covers (owner, 20 Dec: "covers A and B have no difference"): a layout change gives B the other layout,
    and a new backdrop goes to B only as `texture_b` (its own second photo) when there is one."""
    update = dict(update)
    tex_b = update.pop("texture_b", None)
    for lay in ("a", "b"):
        f = GEN / f"cover-{lay}.json"
        if f.exists():
            c = json.loads(f.read_text())
            for k, v in update.items():
                if lay == "b" and k == "layout" and v in ("left", "center"):
                    v = "center" if v == "left" else "left"
                if lay == "b" and k == "texture" and tex_b:
                    v = tex_b
                if v is None:
                    c.pop(k, None)
                else:
                    c[k] = v
            f.write_text(json.dumps(c))


def _second_photo(query: str, used: set) -> str | None:
    """Cover B's own photo of the same place: `used` is the set the first search filled (real_photo adds the photo it
    placed), so B never gets cover A's photo or one the reel shows."""
    if not query:
        return None
    rb = R.real_photo(query, "", GEN / "cover_photo_fix_b", cut=False, used=used)
    return f"gen/{rb['src']}" if rb and rb.get("src") else None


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
            f"Backdrop textures available: {', '.join(textures)}. Current layout: {cov.get('layout', 'left')}.\n"
            f"Owner's comment: \"{feedback}\"\n"
            + ("This channel's covers use a real photo of the story's place: when the backdrop is wrong, looks like another "
               "city, or the checker flags it, give `place`. " if mr.PROFILE["look"].get("cover_style") == "photo" else "")
            + "Change only what the comment asks for. A comment about placement, position, size, or words or cut-out "
            "off screen / cut off / not visible is a layout change: switch to the other layout."), COVER_SCHEMA, tools="Read", timeout=300,
            system="You turn a video owner's comment into a precise cover change.", max_turns=4)
    upd: dict = {}
    if plan.get("layout") in ("left", "center") and plan["layout"] != cov.get("layout", "left"):
        upd["layout"] = plan["layout"]
    if plan.get("text"):
        upd["text"] = mr.no_tags(plan["text"])
    if plan.get("place"):  # a real photo of the place behind the words, B gets its own (20 Dec)
        used = used_photos(edl)
        r = R.real_photo(plan["place"], "", GEN / f"cover_place_{abs(hash(plan['place'])) % 10000}", cut=False, used=used)
        if r and r.get("src"):
            upd["texture"] = f"gen/{r['src']}"
            b = _second_photo(plan["place"], used)
            if b:
                upd["texture_b"] = b
    elif plan.get("texture") in textures and mr.PROFILE["look"].get("cover_style") != "photo":  # photo channels: never a texture (30 Dec)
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
        return {"_note": "nothing to change on the cover - say which words, cut-out, backdrop or placement to change."}
    edl["theme"] = mr.PROFILE["look"]["theme"]  # a board made before a look change gets the channel's current look
    upd.setdefault("theme", edl["theme"])
    for k, v in upd.items():
        if k in ("texture_b", "theme"):  # the cover image files only; the video's opening cover is cover A
            continue
        if v is None:
            cov.pop(k, None)
        else:
            cov[k] = v
    _cover_files(upd)
    return {str(i): plan.get("note") or "cover changed"}


def _cover_texture(key: str = "texture") -> str | None:
    """The A/B covers' backdrop now ('' = none). With key "texture_prev": the one before the last upload, None = no upload to undo."""
    f = GEN / "cover-a.json"
    c = json.loads(f.read_text()) if f.exists() else {}
    return c.get(key, "" if key == "texture" else None)


def desk_photo(photo_id, out: Path) -> Path:
    """The owner's own photo from the Desk Library (Studio's "Upload my photo", 15 Dec), fetched with GitHub's signed
    identity like library_sync. JPG, PNG or WebP in; an upright RGB JPEG out (the renderer and the frame checks read it)."""
    from pipeline import library_sync as LS
    pid = int(str(photo_id).strip())
    data = LS.desk("file", id=pid)
    if not isinstance(data, (bytes, bytearray)):
        raise RuntimeError((data or {}).get("error") or "the Desk sent no file")
    jpg, _, _ = LS.to_jpeg(bytes(data))
    out = out.with_suffix(".jpg")
    out.write_bytes(jpg)
    return out


def fit_clip(src: Path, out: Path, seconds: float) -> Path:
    """The owner's clip made to fit one shot (16 Dec): cover-cropped to 9:16 1080x1920 (portrait or landscape in), no sound
    (the reel has its own voice and music), trimmed to the shot - or looped when it is shorter - 30 fps H.264."""
    import subprocess
    secs = max(0.5, min(float(seconds), 60.0))
    out = out.with_suffix(".mp4")
    cmd = ["ffmpeg", "-y", "-v", "error", "-stream_loop", "-1", "-i", str(src), "-t", f"{secs:.2f}", "-an", "-vf",
           "scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,setsar=1,fps=30,format=yuv420p",
           "-c:v", "libx264", "-preset", "veryfast", "-crf", "21", "-movflags", "+faststart", str(out)]
    if subprocess.run(cmd, check=False).returncode != 0 or not out.exists() or out.stat().st_size < 1000:
        raise RuntimeError("the video could not be read - export it again as MP4 (H.264)")
    return out


def desk_video(photo_id, out: Path, seconds: float) -> Path:
    """The owner's own video from the Desk Library (Studio's "Upload photo or video", 16 Dec): streamed from desk-media
    through /hooks/library-video (GitHub's signed identity, like library_sync), then fitted to the shot (fit_clip)."""
    from pipeline import library_sync as LS
    pid = int(str(photo_id).strip())
    raw = out.with_name(out.name + "_raw.bin")
    try:
        LS.fetch_video({"id": pid}, raw)
        return fit_clip(raw, out, seconds)
    finally:
        raw.unlink(missing_ok=True)


def fix_cover_part(edl: dict, kind: str, text: str) -> str:
    """Re-edit FIX for a rendered reel's A/B covers (owner, 11 Dec: Kublai Khan's cover showed the DIFC Gate and no
    Kublai). person: a real portrait of that person from Wikipedia / Commons, cut out (only people whose likeness
    survives - never an AI face). place: a real photo behind the words, never one the reel already shows. Free."""
    if kind == "person":
        from pipeline import assets as A
        r = A.person_photo(text, GEN / "cover_person_fix")
        if not r or not r.get("src") or not R.single_subject(GEN / Path(r["src"]).name, max_ratio=1.8):
            return f"cover: no clean real portrait of '{text}' found - cover kept"
        _cover_files({"person": f"gen/{r['src']}"})
        return f"cover: real portrait of {text}"
    if kind == "upload":  # the owner's own photo from the Desk Library behind the words (15 Dec)
        try:
            f = desk_photo(text, GEN / "cover_upload")
        except Exception as e:  # noqa: BLE001
            return f"cover: your photo could not be fetched ({e}) - cover kept"
        prev = _cover_texture()
        _cover_files({"texture": f"gen/{f.name}", "texture_prev": prev})
        return "cover: your photo is behind the words"
    if kind == "undo":
        prev = _cover_texture("texture_prev")
        if prev is None:
            return "cover: nothing to undo - cover kept"
        _cover_files({"texture": prev or None, "texture_prev": None})
        return "cover: back to the backdrop it had before"
    if kind == "beat":  # the reel's own opening pictures behind the words (owner, 30 Dec): A = first beat, B = second
        pics = [sh["src"] for sh in edl["shots"] if sh.get("src") and sh.get("type") not in ("cover", "outro", "takeaway")
                and not str(sh["src"]).endswith((".mp4", ".webm"))][:2]
        if not pics:
            return "cover: the reel has no picture to use - backdrop kept"
        _cover_files({"texture": pics[0], **({"texture_b": pics[1]} if len(pics) > 1 else {})})
        return "cover: the reel's opening picture is behind the words"
    if kind == "place":
        used = used_photos(edl)
        r = R.real_photo(text, "", GEN / "cover_photo_fix", cut=False, used=used)
        if not r or not r.get("src"):
            return f"cover: no usable photo of '{text}' - backdrop kept"
        b = _second_photo(text, used)
        _cover_files({"texture": f"gen/{r['src']}", **({"texture_b": b} if b else {})})
        return f"cover: backdrop is a real photo of '{text}'" + ("" if b else " (one photo found - both covers use it)")
    return f"cover: '{kind}' is not a cover fix (use person or place)"


def keep_opening(edl: dict, script: dict) -> list[str]:
    """The opening card stays an opening card (decision 181): when a change gives the first shot a new picture or photo,
    the picture goes behind the headline instead of replacing it (Stockholms Banco, 12 Dec: a comment Redo on shot 1
    turned the hook into a plain picture and the render lost "Europe's first banknotes")."""
    from pipeline import build_edl as B
    shots = edl.get("shots") or []
    if not shots or shots[0].get("type") not in ("image", "photo") or not shots[0].get("src"):
        return []
    b = _beat_of(shots[0], script)
    if b.get("shot") != "hook" and not (b.get("headline") and script.get("beats") and b is script["beats"][0]):
        return []
    sh = shots[0]
    sh.update(type="hook", text=B.hook_text(b.get("headline") or b["text"], B.proper_names(script)), hideCaptions=True,
              motion="punchIn")
    for k in ("cut", "source", "alt", "entry"):
        sh.pop(k, None)
    return ["opening headline card kept over the new picture"]


def set_series(edl: dict, script: dict, name: str) -> str:
    """A finished reel joins a series after the fact (Kublai Khan, 11 Dec: "Money, a history" was chosen after the
    render): the badge on the video, on the first-frame cover and on the A/B covers. Must be one of the channel's
    series (formats.json); "none" takes the badge off. Free."""
    known = {k.upper(): k for k in (mr.PROFILE.get("formats") or {}).get("series", {})}
    key = known.get(name.upper())
    if name.lower() != "none" and not key:
        return f"series: '{name}' is not one of this channel's series ({', '.join(known.values())})"
    targets = [edl, script] + [sh["cover"] for sh in edl["shots"] if sh.get("cover")]
    covers = [GEN / f"cover-{lay}.json" for lay in ("a", "b") if (GEN / f"cover-{lay}.json").exists()]
    for t in targets:
        t.pop("series", None) if not key else t.update(series=key)
    for f in covers:
        c = json.loads(f.read_text())
        c.pop("series", None) if not key else c.update(series=key)
        f.write_text(json.dumps(c))
    (WORK / "script.json").write_text(json.dumps(script, indent=2, ensure_ascii=False))
    return f"series badge: {key}" if key else "series badge removed"


def _board() -> dict:
    try:
        return json.loads((WORK / "board_prev.json").read_text())
    except (OSError, ValueError):
        return {}


def checker_note(i: int) -> str:
    """The frame checker's issue on shot i of this storyboard (saved with the board's state), or ''."""
    return str((_board().get("notes") or {}).get(str(i), "")).strip()


def _tried(i: int) -> list[dict]:
    return list((_board().get("tried") or {}).get(str(i)) or [])


def shot_history(i: int) -> str:
    """Every earlier attempt at shot i - the instruction used and what the checker said after it - so the AI never
    repeats a prompt, a search or an idea (decision 176)."""
    rows = []
    for r in _tried(i):
        what = f"{r['action']}: {r['text']}" if r.get("text") else r.get("change", "")
        rows.append(f"- tried {what[:400]} -> checker then said: {r.get('checker_after', '')}")
    return "\n".join(rows)


def _graphic_text(g: dict) -> str:
    bits = [g.get("kind", ""), g.get("headline", ""), g.get("doc_title", ""), g.get("quote", ""),
            f"{g.get('prefix', '')}{g.get('value', '')}{g.get('suffix', '')} {g.get('label', '')}".strip() if g.get("kind") == "stat" else "",
            ", ".join(g.get("items") or []),
            ", ".join(s.get("title", "") for s in g.get("steps") or [])]
    return " - ".join(x for x in bits if x)


TEXT_GRAPHICS = ("checklist", "steps", "compare", "document")  # need time to read: at least GRAPHIC_MIN seconds on screen
CARD_GRAPHICS = ("stat", "statement")  # one number or one sentence: readable on a short shot
GRAPHIC_MIN = 3.0


def _kind_of(sh: dict) -> str:
    """The graphic kind a shot shows ('statement' for a page line set as a card), else ''."""
    t = sh.get("type", "")
    if t in TEXT_GRAPHICS or t == "stat":
        return t
    return "statement" if t == "screenshot" and sh.get("statement") else ""


def graphics_in_reel(edl: dict, i: int) -> dict[str, int]:
    """{graphic kind: board shot number} for the reel's OTHER shots (the halves of shot i's own split do not count):
    each graphic kind is used at most once per reel (bible, Picture rhythm) - the 22 Dec board drew three comparisons."""
    group = set(_shot_group(edl, i))
    most = int(mr.PROFILE.get("graphic_kind_max") or 1)  # Brick & Mortar allows two of a layout (its writer prompt)
    seen: dict[str, list[int]] = {}
    for j, s in enumerate(edl.get("shots") or []):
        k = _kind_of(s)
        if k and j not in group and s.get("offset") is None:  # `offset`: a split graphic's later half
            seen.setdefault(k, []).append(j + 1)
    return {k: v[0] for k, v in seen.items() if len(v) >= most}


_END = re.compile(r"[.!?…][\"'”’)]*$")


def full_sentence(edl: dict, i: int) -> str:
    """The whole sentence(s) shot i plays under. A long beat is cut in two pictures, so one card can hear only the
    end of a sentence ("sab se aham hai.") - the 22 Dec board's planner never knew WHAT mattered most and drew an
    unrelated table three times. Expands to the sentence ends either side (owner, 22 Dec)."""
    words, sh = edl.get("words") or [], edl["shots"][i]
    end = edl["shots"][_shot_group(edl, i)[-1]]["end"]
    idx = [k for k, w in enumerate(words) if sh["start"] <= w["start"] < end]
    if not idx:
        return ""
    a, b = idx[0], idx[-1]
    while a > 0 and not _END.search(str(words[a - 1]["text"])):
        a -= 1
    while b < len(words) - 1 and not _END.search(str(words[b]["text"])):
        b += 1
    return " ".join(str(w["text"]) for w in words[a:b + 1])


def visual_context(edl: dict, script: dict, i: int, line: str) -> str:
    """What the planner must know to show the line's POINT, not its filler words: the full sentence, the whole
    narration, the shot's length and the graphic kinds the reel already uses."""
    sent = full_sentence(edl, i)
    span = _span(edl, i)
    used = graphics_in_reel(edl, i)
    narr = mr.se.TAG.sub("", str(script.get("narration") or " ".join(b.get("text", "") for b in script.get("beats") or []))).strip()
    return ((f"This shot plays under the words \"{line}\" - part of the sentence: \"{sent}\". Show the point of that "
             "WHOLE sentence.\n" if sent and sent.strip() != line.strip() else "")
            + (f"Whole narration of the reel (context: when the line refers to a fact said elsewhere - 'the condition', "
               f"'this rule' - the visual names that fact): \"{narr[:1800]}\"\n" if narr else "")
            + f"The shot is {span:.1f} seconds long."
            + (f" Too short for a checklist, steps, compare or document graphic (they need {GRAPHIC_MIN:.0f} s to read): "
               "choose a picture, a stat or a statement card." if span < GRAPHIC_MIN else "")
            + (" Graphic kinds already used elsewhere in this reel (each kind at most once per reel - pick another kind "
               "or a picture): " + ", ".join(f"{k} (shot {n})" for k, n in used.items()) + "." if used else "") + "\n")


def graphic_problem(edl: dict, i: int, out: dict, current: dict | None = None, issue: str = "") -> str:
    """Why a planned graphic cannot be used on shot i, else '' (checked in code, not only asked for)."""
    if out.get("action") != "graphic":
        return ""
    g = out.get("graphic") or {}
    k = g.get("kind", "")
    if k in TEXT_GRAPHICS and _span(edl, i) < GRAPHIC_MIN:
        return (f"a {k} graphic needs {GRAPHIC_MIN:.0f} seconds to read and this shot is {_span(edl, i):.1f} s - "
                "use a stat, a statement card or a picture")
    if k in graphics_in_reel(edl, i):
        return f"the reel already has a {k} graphic (shot {graphics_in_reel(edl, i)[k]}) - each kind at most once per reel"
    if issue and current and current.get("action") == k:
        return (f"the checker said this shot does not show what the voice says, and it is already a {k} graphic - "
                "change the kind of visual, not only its words")
    return ""


def current_ask(edl: dict, script: dict, i: int) -> dict:
    """The instruction behind the picture shot i shows NOW: the board's record of the last change when it made this
    picture, else the beat it was built from. {"action", "text"}."""
    sh = edl["shots"][i]
    for r in reversed(_tried(i)):
        if r.get("text") and r.get("src") and r["src"] == sh.get("src"):
            return {"action": r.get("action", ""), "text": r["text"]}
    t = sh.get("type", "")
    m = re.match(r"(?:gen/)?beat(\d+)\.", str(sh.get("src", "")).split("/")[-1])  # only an original beat picture maps to its beat
    beats = script.get("beats") or []
    b = beats[int(m.group(1))] if m and int(m.group(1)) < len(beats) else {}
    if t in ("image", "hook"):
        return {"action": "image", "text": b.get("visual_prompt") or ""}
    if t == "photo":
        return {"action": "photo", "text": b.get("query") or sh.get("source") or ""}
    if t in ("website", "screenshot") and not sh.get("statement"):
        return {"action": "page", "text": sh.get("url") or b.get("url") or ""}
    if t == "logo":
        return {"action": "logo", "text": sh.get("name") or ""}
    if t == "collage":
        return {"action": "collage", "text": ", ".join(str(e.get("label") or e.get("kind") or "") for e in sh.get("elements") or [])}
    return {"action": _kind_of(sh) or t or "shot", "text": " - ".join(str(x) for x in (sh.get("docTitle"), sh.get("title"), sh.get("headline"),
            sh.get("label"), sh.get("quote"), sh.get("text"), ", ".join(sh.get("items") or []),
            " vs ".join(f"{(sh.get(k) or {}).get('title', '')}: {', '.join((sh.get(k) or {}).get('rows') or [])}" for k in ("left", "right") if sh.get(k))) if x)}


def neighbours(edl: dict, i: int) -> list[tuple[str, int]]:
    """The cards either side of shot i on the board (its order when known; a split shot's other half is not a neighbour)."""
    order = [o for o in (_board().get("order") or []) if isinstance(o, int) and 0 <= o < len(edl["shots"])]
    if i in order:
        k = order.index(i)
        return [(side, order[k + d]) for side, d in (("before", -1), ("after", 1)) if 0 <= k + d < len(order)]
    out, src = [], edl["shots"][i].get("src")
    for side, d in (("before", -1), ("after", 1)):
        j = i + d
        while 0 <= j < len(edl["shots"]) and src and edl["shots"][j].get("src") == src:
            j += d
        if 0 <= j < len(edl["shots"]) and edl["shots"][j].get("type") not in ("outro", "takeaway"):
            out.append((side, j))
    return out


_BOILER = set("realistic editorial photo photograph image picture no text logos readable the a an of in on at and with to for "
              "from by is are visible two one their his her its into over under".split())


def _words(t: str) -> set:
    return {w for w in re.findall(r"[a-z0-9]+", str(t).lower()) if len(w) > 2 and w not in _BOILER}


def similarity(a: str, b: str) -> float:
    """Word overlap of two instructions (Jaccard on the meaningful words, house style words left out). 1 = same words."""
    wa, wb = _words(a), _words(b)
    return len(wa & wb) / len(wa | wb) if wa and wb else 0.0


TOO_SIMILAR = 0.5


def too_similar(text: str, others: list[str]) -> str:
    """The earlier/neighbouring instruction `text` nearly repeats, or ''."""
    for o in others:
        if o and similarity(text, o) >= TOO_SIMILAR:
            return o
    return ""


def _record(i: int, action: str, text: str, before: str) -> None:
    """What this change asked for: storyboard.update adds it to the board's per-shot history (`tried`)."""
    (WORK / "attempt.json").write_text(json.dumps({str(i): {"action": action, "text": str(text)[:600], "before": str(before)[:600]}}))


ACTIONS = ("Choose ONE action: 'image' (write a full literal AI picture prompt of at least 70 words, as long as it needs: realistic editorial photo, subject, setting, "
           "the main object described as a museum catalogue would - real size, material, shape, colour, how it is printed, "
           "stamped, written or worn - a person's age, build, hair, clothes of their time and what their hands do, and one "
           "short 'not a ...' clause when the object has a common look-alike (an early banknote vs a sealed letter), "
           "people's nationality only when the line is about one country's people - never one nationality as a stand-in for residents or expats, no readable text, no passports unless asked), 'photo' (search words for a "
           "real photo of the exact place/thing - the channel's Library and shared photos are searched first), 'logo' "
           "(organisation name), 'page' (a url whose page states the line, plus the exact sentence to highlight) or 'graphic' "
           "(a designed graphic: document = a MODERN UAE official paper drawn on a Dubai desk, with doc_title 1-2 words, stamp = the word said when it lands, seal "
           "= issuer; checklist = items 1-3 words each in the order said; steps = 2-3 steps; compare = left/right columns, only "
           "when the line itself sets two things side by side; stat = one number with a label; statement = the line's point as "
           "one short sentence set large; always a short headline and kicker; use only facts said in the line or, when the "
           "line refers to one, in the narration).")
ACTIONS += (" A graphic states the line's ACTUAL POINT: its headline, label or statement is the fact itself (\"75% "
            "shareholders ki manzoori\", \"Start date abhi announce nahi\"), never a filler phrase lifted from the words "
            "(\"Sab se aham\") and never a fact from another line of the reel. Pick the visual type from what THIS line "
            "says - a place: its photo or map; a person: their photo; a number: a stat; a rule or condition: a statement "
            "or document; a list: a checklist - not from the reel's format or the graphics around it.")
ACTIONS += (" Rhythm (20 Dec checker): 'logo' only for a shot under 3.5 seconds - a lone logo on empty paper for longer looks "
            "unfinished, so a longer shot about an organisation gets its building, its page or a photo of what it does; never "
            "a text 'graphic' when a neighbouring shot is already a text graphic - pick a photo, a page or an AI picture instead.")
if mr.PROFILE.get("map_shots"):
    ACTIONS += (" Or 'map' (an animated OpenStreetMap shot: kind outline = an area's boundary drawn, route = a road "
                "from a place to a place with its km and minutes, pins = up to 4 named places; text = a short summary). "
                "When the comment asks for a map, map animation, location or route, the action MUST be 'map'. A map must "
        "show the exact place the line names as a pin or a route (the port, the airport) - a plain map of the city is "
        "wrong; never a map when the reel already has two, or when another map in the reel shows the same area - a "
        "repeat of the same dark map reads as a replay (Gwadar, 20 Dec): pick a real photo instead.")


def map_note(edl: dict, i: int) -> str:
    """Which other shots of this reel are already maps (the redo and comment planners must not add a third or a repeat)."""
    shots = edl.get("shots") or []
    maps = [j + 1 for j, s in enumerate(shots)  # a map split into twin cuts counts once (same clip as the shot before)
            if j != i and str(s.get("source", "")).startswith("map:") and not (j and shots[j - 1].get("src") == s.get("src"))]
    seen = sorted(set(maps))
    return (f"\nMaps already in this reel: shot(s) {', '.join(map(str, seen))} ({len(seen)} of at most 2)." if seen else "")


PAST = re.compile(r"\b(\d{1,4}\s?(BC|BCE)|\d{1,2},\d{3} years|\d{3,4} years (old|ago)|AD\s?\d{1,4}|ancient|antiquity|medieval|centuries (old|ago)|"
                  r"(in|by|from|until) 1[0-7]\d\d(?!\d|,\d|\s*(%|per|dirhams|dollars|euros|pounds|people|companies|firms|units|square|sq|metres|meters|km))|\d{1,2}(st|nd|rd|th)[- ]century|"  # "In 1260" (Kublai Khan)
                  r"(first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|eleventh|twelfth|thirteenth|fourteenth|"
                  r"fifteenth|sixteenth|seventeenth|eighteenth)[- ]century|"
                  r"(one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|"
                  r"sixteen|seventeen|eighteen|nineteen|twenty|twenty-\w+|thirty|forty)\s+centuries)\b", re.I)


def past_story(script: dict) -> str:
    """The period words when the story is set long ago ("c. 200 BC", "twenty-two centuries"), else "". Owner, 11 Dec:
    a Redo drew a modern Dubai certificate ("Al Fulan Holding Ltd", 2026, a coffee cup) for a widow of 200 BC."""
    text = " ".join(str(script.get(k, "")) for k in ("title", "narration", "lesson"))
    m = PAST.search(text)
    return m.group(0) if m else ""


def period_rules(script: dict) -> str:
    """Told to the planner on every Redo / Change of a story from history (decision 205)."""
    era = past_story(script)
    if not era:
        return ""
    return (f"\nTHIS STORY IS SET IN THE PAST ({era}). A line about that time shows THAT time and place: a real photo of "
            "the ruins, the inscription or a museum piece, or an AI picture of the period (its people are imagined, "
            "realistic people of their time, in their dress and setting). Never a modern desk, office, paper, document, "
            "phone or city, and never the 'document' graphic (it draws a modern UAE government paper on a Dubai desk). "
            "Only a line about today (DIFC, ADGM, families now) shows today's UAE.\n")


def period_clash(script: dict, out: dict) -> str:
    """Why a planned change cannot be used in a story from history, else ""."""
    if not past_story(script):
        return ""
    if out.get("action") == "graphic" and (out.get("graphic") or {}).get("kind") == "document":
        return "the 'document' graphic draws a modern UAE paper on a Dubai desk - wrong for a story set in the past"
    return ""


def redo_plan(edl: dict, script: dict, i: int, line: str, issue: str = "", failed: str = "") -> dict:
    """Redo (decision 176): Claude looks at the current frame and the neighbouring frames, reads the line, the current
    instruction and every earlier attempt, decides what is wrong or stale and returns a NEW instruction (SHOT_SCHEMA).
    A new AI prompt or photo search that nearly repeats the current one, an earlier one or a neighbour's is sent back
    once with that feedback; an AI prompt that still repeats is never sent (no credits spent on the same picture)."""
    from pipeline.claude_cli import run_agent
    sh = edl["shots"][i]
    now = current_ask(edl, script, i)
    rows = _tried(i)
    earlier = [now["text"]] + [r.get("text", "") for r in rows] + [r.get("before", "") for r in rows]
    stills = [(f"this shot (shot {i})", WORK / "board" / f"shot{i:02d}.png")]
    near = []
    for side, j in neighbours(edl, i):
        a = current_ask(edl, script, j)
        near.append((side, j, a))
        stills.append((f"the shot {side} it", WORK / "board" / f"shot{j:02d}.png"))
    seen = [(what, p) for what, p in stills if p.exists()]
    history = shot_history(i)
    task = (f"The owner tapped Redo on one shot of a short-form video storyboard. The current picture did not work for "
            f"them. Evaluate the scene and write a NEW visual instruction - never the same prompt, search or scene again.\n"
            f"Story: {script.get('title', '')}\nVoice during the shot: \"{line}\"\n"
            f"Current shot: {sh.get('type')} - {now['action']}: {now['text'] or '(unknown)'}\n"
            + visual_context(edl, script, i, line)
            + ("Open these frames with the Read tool and look at them before deciding:\n"
               + "\n".join(f"- {what}: {p.resolve()}" for what, p in seen) + "\n" if seen else "")
            + (f"The frame checker found this problem: {issue}. Fix exactly that - you are free to recreate, reimagine or redesign the shot completely. "
               "When it says the picture does not show what the voice says, change the KIND of visual and its content (another "
               "graphic kind with the line's own fact, a real photo, a map, a person), not only new pictures of the same idea.\n" if issue else
               "The checker saw no fault, so the owner finds it weak, generic or repetitive: decide what is wrong or stale "
               "(too like its neighbours, a cliché desk meeting, not showing what the line says, the same scene again).\n")
            + (f"Earlier attempts at this shot - do not repeat any of them:\n{history}\n" if history else "")
            + ("Neighbouring shots - the new visual must be a clearly different scene, setting and subject from both:\n"
               + "\n".join(f"- shot {side}: {a['action']}: {a['text']}"[:400] for side, _, a in near) + "\n" if near else "")
            + (f"Your last choice found nothing usable ({failed}) - choose a different action or other words.\n" if failed else "")
            + "Prefer the free options when they show the line well: a real photo of the exact place or thing, the official "
              "page, a logo, or a designed graphic that fills the frame. Choose an AI picture only when it is clearly the best "
              "visual, and then write a completely new prompt: a different subject, setting, moment and framing tied to the "
              "line's own words (no people at a desk again if a neighbour or an earlier attempt had that).\n\n" + ACTIONS + map_note(edl, i)
            + " In 'note' say in one short line what is new." + period_rules(script))
    others = [t for t in earlier if t] + [a["text"] for _, _, a in near if a["text"]]
    kw = {"add_dirs": tuple(sorted({str(p.parent.resolve()) for _, p in seen}))} if seen else {}
    for attempt in (1, 2):
        out = run_agent("checker", task, SHOT_SCHEMA, tools="Read", timeout=300, max_turns=8,
                        system="You are a video editor who rethinks one weak shot of a storyboard and writes one precise new visual instruction.", **kw)
        act, text = out.get("action", "image"), str(out.get("text", ""))
        clash = period_clash(script, out) or graphic_problem(edl, i, out, {"action": _kind_of(sh)}, issue)
        if clash:
            print(f"redo shot {i}: {clash} - asking again")
            task += (f"\n\nYOUR ANSWER WAS REJECTED: {clash}. "
                     + ("Choose a real photo or an AI picture of the period." if period_clash(script, out) else "Choose another visual."))
            continue
        same = too_similar(text, others) if act in ("image", "photo") else (
            text if text and text.strip().lower() in {o.strip().lower() for o in others} else "")
        if not same:
            return out
        print(f"redo shot {i}: the new {act} instruction repeats an earlier one ({similarity(text, same):.2f}) - asking again")
        task += (f"\n\nYOUR ANSWER WAS REJECTED: '{text[:300]}' nearly repeats '{same[:300]}' (current, earlier or neighbouring "
                 "shot). Write something clearly different: another subject, setting and kind of visual.")
    if graphic_problem(edl, i, out, {"action": _kind_of(sh)}, issue):
        return {"_note": f"Claude kept proposing a graphic that cannot be used ({graphic_problem(edl, i, out, {'action': _kind_of(sh)}, issue)[:120]})"}
    if act == "image":  # never spend credits on a near-identical picture
        return {"_note": "Claude kept proposing nearly the same picture - nothing was generated. Use ✏️ Change with a comment to steer it.", "_final": True}
    return out


def set_shot(edl: dict, i: int, spec: str) -> dict:
    """`shot:<i>:set` with FEEDBACK = JSON naming the exact pictures, all from the shared library (owner, 11 Dec: "bring
    DIFC back" - a collage of two named Library photos). {"type": "photo", "lib": "lib-21"} or
    {"type": "collage", "elements": [{"lib": "lib-2", "label": "DIFC"}, {"lib": "lib-21", "label": "ADGM"}]}.
    Only library ids are taken (never an address), and a banned picture is refused.
    {"type": "person", "name": "...", "role": "..."} puts that person's real portrait (Wikipedia / Commons) on the shot."""
    from pipeline import shared_library as SL
    try:
        want = json.loads(spec)
    except json.JSONDecodeError:
        return {"_note": "set: the description is not valid JSON"}
    if want.get("type") == "person":  # {"type": "person", "name": "Giovanni di Bicci de' Medici"} - that person's own
        #  portrait (Wikipedia / Commons), cut out, free; same test as the re-edit FIX "<s>=person:<name>" (decision 209)
        from pipeline import assets as A
        name = str(want.get("name", "")).strip()
        r = A.person_photo(name, GEN / f"beat{i}_setperson", role=str(want.get("role", ""))[:60]) if name else None
        if not r or not R.single_subject(GEN / r["src"], max_ratio=1.8):
            return {"_note": f"set: no usable portrait of '{name}' - nothing changed"}
        sh = edl["shots"][i]
        for k in ("elements", "url", "highlight", "captured", "via", "motion", "srcB", "cut", "alt", "entry", "quote"):
            sh.pop(k, None)
        sh.update(type="cutout", src=f"gen/{r['src']}", name=name, role=str(want.get("role", ""))[:60],
                  source=r.get("source"), entry="slideUp", **({"credit": r["credit"]} if r.get("credit") else {}))
        _record(i, "photo", f"set: portrait of {name}", "")
        return {str(i): f"real portrait of {name}"}
    if want.get("type") == "photo" and want.get("url"):  # {"type": "photo", "url": "https://commons.wikimedia.org/wiki/File:..."}
        #  the exact Commons file (free licence and photo check as in make_reel; decision 214) - Commons only, no other address
        if not R.COMMONS_FILE.match(str(want["url"])):
            return {"_note": "set: only a commons.wikimedia.org/wiki/File: link is taken - nothing changed"}
        sh = edl["shots"][i]
        line = " ".join(str(w.get("text", "")) for w in edl.get("words") or []
                        if isinstance(w, dict) and sh.get("start", 0) <= w.get("start", -1) < sh.get("end", 0))
        r = R.commons_file(want["url"], GEN / f"beat{i}_setcommons", str(want.get("label", "")), line)
        if not r:
            return {"_note": f"set: {want['url']} not usable (not found, not a free licence, or refused) - nothing changed"}
        _set_picture(edl, i, {"type": "photo", "src": f"gen/{r['src']}", "cut": False, "source": r.get("source", "")})
        from urllib.parse import unquote
        name = unquote(want["url"].rsplit("/", 1)[-1]).replace("_", " ")[:60]
        _record(i, "photo", f"set: Commons {name}", "")
        return {str(i): f"Commons photo {name}"}
    lib = {a["id"]: a for a in SL.load()}

    def get(lib_id: str, k: int) -> str | None:
        a = lib.get(str(lib_id))
        if not a or a.get("kind") != "photo":
            return None
        f = SL.fetch(a, GEN / f"beat{i}_set{k}")
        if f:
            SL.mark_used(a)
        return f"gen/{f.name}" if f else None

    if want.get("type") == "collage":
        els = []
        for k, e in enumerate(want.get("elements") or []):
            src = get(e.get("lib", ""), k)
            if not src:
                return {"_note": f"set: library photo {e.get('lib')} not found or banned - nothing changed"}
            els.append({"src": src, "cut": False, "kind": "photo", "label": str(e.get("label", ""))[:40]})
        if not 1 <= len(els) <= 4:
            return {"_note": "set: a collage takes 1 to 4 pictures"}
        _set_picture(edl, i, {"type": "collage", "elements": els, "entry": "swingIn", "src": None})
        msg = "collage: " + " + ".join(f"{e['label']} ({w.get('lib')})" for e, w in zip(els, want["elements"]))
    else:
        src = get(want.get("lib", ""), 0)
        if not src:
            return {"_note": f"set: library photo {want.get('lib')} not found or banned - nothing changed"}
        _set_picture(edl, i, {"type": "photo", "src": src, "cut": False, "source": lib[want['lib']].get("source", "")})
        msg = f"photo {want.get('lib')}"
    _record(i, "photo", "set: " + msg, "")
    return {str(i): msg}


def _pieces(sh: dict) -> list[tuple[int | None, dict]]:
    """The pictures a shot shows: (element index or None for the shot's own picture, element)."""
    if sh.get("type") == "collage":
        return [(k, el) for k, el in enumerate(sh.get("elements") or []) if el.get("kind") == "photo" and el.get("src")]
    return [(None, sh)] if sh.get("src") and sh.get("type") in ("photo", "image", "clip") else []


def ban_shot(edl: dict, script: dict, i: int, why: str) -> dict:
    """Ban (owner, 11 Dec: "remove the current adgm picture and ban it"; decision 203). The picture is added to the
    banned list (by its bytes and its fingerprint, so no site, Library upload or resized copy brings it back) and is
    replaced. In a collage only the named piece goes: its own search runs again; if nothing else is found the piece
    is left out. Returns {"_redo": issue} when the whole shot should be redone, else the usual change result."""
    from pipeline import shared_library as SL
    sh = edl["shots"][i]
    pieces = _pieces(sh)
    if not pieces:
        return {"_note": "this shot shows no photo or picture to ban - use ✏️ Change instead"}
    if len(pieces) > 1:  # which one: the comment names it by its label ("the ADGM one")
        said = set(re.findall(r"[a-z0-9]+", why.lower()))
        hit = [(k, el) for k, el in pieces if set(re.findall(r"[a-z0-9]+", str(el.get("label", "")).lower())) & said]
        if not hit:
            return {"_note": "say which picture to ban: " + ", ".join(str(el.get("label") or f"piece {k + 1}") for k, el in pieces)}
        pieces = hit
    done = []
    for k, el in pieces:
        f = PUB / el["src"]
        if not f.exists():
            continue
        SL.ban(f.read_bytes(), what=str(el.get("label") or sh.get("source") or el["src"]), why=why, img=str(el.get("img") or ""))
        done.append((k, el))
    if not done:
        return {"_note": "the picture's file was not found - nothing banned"}
    if sh.get("type") != "collage":
        return {"_redo": f"BANNED: the owner banned this picture ({why}). Show the line with a clearly different picture."}
    b = _beat_of(sh, script)
    asks = {str(e.get("label", "")).lower(): e for e in b.get("elements") or []}
    gone, swapped = [], []
    for k, el in done:
        ask = asks.get(str(el.get("label", "")).lower()) or {}
        query = ask.get("query") or str(el.get("label", ""))
        r = R.real_photo(query, "", GEN / f"beat{i}_ban{k}", cut=False, used=used_photos(edl), line=query)
        if r:
            sh["elements"][k] = {**el, "src": f"gen/{r['src']}", "cut": False, "source": r.get("source"), "img": r.get("img", "")}
            swapped.append(str(el.get("label") or k + 1))
        else:
            gone.append(k)
    sh["elements"] = [el for k, el in enumerate(sh["elements"]) if k not in gone]
    left = [str(done_el.get("label") or k + 1) for k, done_el in done if k in gone]
    msg = "banned " + ", ".join(str(el.get("label") or k + 1) for k, el in done) + (
        f"; new photo for {', '.join(swapped)}" if swapped else "") + (
        f"; no other photo found for {', '.join(left)} - left out of the collage" if left else "")
    _record(i, "photo", "ban: " + why, current_ask(edl, script, i)["text"])
    return {str(i): msg}


def _undo_file() -> Path:
    return WORK / "undo.json"


UNDO_KEEP = 8  # pictures remembered per shot


def _shot_group(edl: dict, i: int) -> list[int]:
    """Shot i and the neighbouring cuts that show the same picture (one storyboard card, changed together by twin_cuts)."""
    shots, src = edl["shots"], edl["shots"][i].get("src")
    out = [i]
    for step in (-1, 1):
        j = i + step
        while src and 0 <= j < len(shots) and shots[j].get("src") == src:
            out.append(j)
            j += step
    return sorted(out)


def _files_of(sh: dict) -> list[str]:
    c = sh.get("cover") or {}
    paths = [sh.get("src"), sh.get("srcB")] + [el.get("src") for el in sh.get("elements") or []] + [c.get(k) for k in ("texture", "person", "logo")]
    return sorted({p for p in paths if isinstance(p, str) and p.startswith("gen/") and (PUB / p).is_file()})


def push_undo(edl: dict, i: int) -> None:
    """Save shot i (and its twin cuts) as it is now, with copies of its files, before a storyboard change."""
    import shutil
    stack = json.loads(_undo_file().read_text()) if _undo_file().exists() else {}
    rows = stack.setdefault(str(i), [])
    n = (max([r.get("n", 0) for r in rows]) + 1) if rows else 1
    group = _shot_group(edl, i)
    keep = f"undo/{i}_{n}"
    files = sorted({f for j in group for f in _files_of(edl["shots"][j])})
    for f in files:
        dst = GEN / keep / f.removeprefix("gen/")
        dst.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(PUB / f, dst)
    row = {"n": n, "shots": {str(j): edl["shots"][j] for j in group}, "files": files, "dir": keep}
    if edl["shots"][i].get("type") == "cover":
        row["covers"] = {lay: json.loads((GEN / f"cover-{lay}.json").read_text()) for lay in ("a", "b") if (GEN / f"cover-{lay}.json").exists()}
    rows.append(row)
    for old in rows[:-UNDO_KEEP]:
        shutil.rmtree(GEN / old["dir"], ignore_errors=True)
    stack[str(i)] = rows[-UNDO_KEEP:]
    _undo_file().write_text(json.dumps(stack))


def drop_undo(i: int) -> None:
    """The change did nothing: forget the copy saved for it."""
    import shutil
    stack = json.loads(_undo_file().read_text()) if _undo_file().exists() else {}
    if stack.get(str(i)):
        shutil.rmtree(GEN / stack[str(i)].pop()["dir"], ignore_errors=True)
        _undo_file().write_text(json.dumps(stack))


def undo_shot(edl: dict, i: int) -> dict:
    """Shot i goes back to the picture it showed before its last change (owner, 15 Dec). Other shots, voice and music
    stay as they are; a second Undo goes one more step back."""
    import shutil
    stack = json.loads(_undo_file().read_text()) if _undo_file().exists() else {}
    rows = stack.get(str(i)) or []
    if not rows:
        return {"_note": "nothing to undo on this shot - it still shows its first picture"}
    row = rows.pop()
    for f in row["files"]:
        src = GEN / row["dir"] / f.removeprefix("gen/")
        if src.is_file():
            (PUB / f).parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(src, PUB / f)
    for j_s, old in row["shots"].items():
        j = int(j_s)
        if 0 <= j < len(edl["shots"]):
            now = edl["shots"][j]
            edl["shots"][j] = {**old, **{k: now[k] for k in ("start", "end", "transitionIn") if k in now}}
    if row.get("room"):  # a website recording that borrowed time from its neighbours
        from pipeline import webrec as W
        W.put_back(edl, row["room"])
    for lay, c in (row.get("covers") or {}).items():
        (GEN / f"cover-{lay}.json").write_text(json.dumps(c))
    shutil.rmtree(GEN / row["dir"], ignore_errors=True)
    stack[str(i)] = rows
    _undo_file().write_text(json.dumps(stack))
    return {str(i): "back to the previous picture"}


def _span(edl: dict, i: int) -> float:
    """Seconds shot i is on screen, with its twin cuts (a long shot cut in two shows the same picture)."""
    g = [edl["shots"][j] for j in _shot_group(edl, i)] or [edl["shots"][i]]
    return max(s.get("end", 0) for s in g) - min(s.get("start", 0) for s in g)


def _put_clip(edl: dict, i: int, f: Path, source: str, extra: dict | None = None) -> None:
    """Shot i (and its twin cuts) becomes a video shot playing clip f; the twin cuts continue the clip instead of starting it again."""
    _set_picture(edl, i, {"type": "video", "src": f"gen/{f.name}", "landscape": False, "motion": None, "source": source, **(extra or {})})
    group = _shot_group(edl, i)
    first = min(edl["shots"][j].get("start", 0) for j in group)
    for j in group:
        off = round(edl["shots"][j].get("start", 0) - first, 3)
        edl["shots"][j].pop("clipFrom", None)
        if off > 0:
            edl["shots"][j]["clipFrom"] = off


def _absorbed_span(edl: dict, room: dict) -> float:
    return sum(edl["shots"][int(j)]["end"] - edl["shots"][int(j)]["start"] for j in (room.get("absorbed") or {}))


def _carry_clip(edl: dict, i: int, room: dict) -> None:
    """A shot taken over by make_room plays on in the same clip (a twin cut of it)."""
    if not room.get("absorbed"):
        return
    pic = {k: v for k, v in edl["shots"][i].items() if k not in ("start", "end", "transitionIn", "entry", "clipFrom")}
    for j in room["absorbed"]:
        j = int(j)
        edl["shots"][j] = {**pic, **{k: edl["shots"][j][k] for k in ("start", "end", "transitionIn") if k in edl["shots"][j]}}
    group = _shot_group(edl, i)
    first = min(edl["shots"][j]["start"] for j in group)
    for j in group:
        edl["shots"][j].pop("clipFrom", None)
        off = round(edl["shots"][j]["start"] - first, 3)
        if off > 0:
            edl["shots"][j]["clipFrom"] = off


def _remember_room(i: int, room: dict) -> None:
    """Undo of this change also gives the neighbours their time (and any taken-over shot) back."""
    stack = json.loads(_undo_file().read_text()) if _undo_file().exists() else {}
    if stack.get(str(i)):
        stack[str(i)][-1]["room"] = room
        _undo_file().write_text(json.dumps(stack))


def map_shot(edl: dict, i: int, spec: dict) -> dict:
    """A shot comment asking for a map (20 Dec): the shot (with its twin cuts) becomes an animated OpenStreetMap clip
    (pipeline/mapshot.py, decision 242), borrowing time from its neighbours when it is shorter than a map needs.
    Nothing changes when the place is not found or the clip does not render."""
    from pipeline import mapshot as M
    from pipeline import webrec as W
    if not (M.MAPSHOT / "node_modules").exists():
        return {"_note": "the map renderer is not installed in this run - nothing changed"}
    room = W.make_room(edl, i, M.MIN_SECONDS)
    try:
        props, why = M.build(spec, _span(edl, i) + 0.4 + _absorbed_span(edl, room), mr.PROFILE["look"]["theme"],
                             mr.PROFILE.get("map_country", ""), style=M.map_style())
    except M.MapError as e:
        W.put_back(edl, room)
        return {"_note": f"no map ({e}) - nothing changed. Name the place as OpenStreetMap knows it, with its city."}
    out = GEN / f"beat{i}_fixmap{len(list(GEN.glob(f'beat{i}_fixmap*.mp4'))) + 1}.mp4"
    err = M.render([(props, out)]).get(out)
    if err:
        W.put_back(edl, room)
        return {"_note": f"the map did not render ({err[:140]}) - nothing changed"}
    _put_clip(edl, i, out, "map: Imagery EOxCloudless 2016 by EOX (contains modified Copernicus Sentinel data 2016) · © OpenStreetMap"
              if props.get("satellite") else "map: © OpenStreetMap contributors · OpenFreeMap")
    if room:
        _carry_clip(edl, i, room)
        _remember_room(i, room)
    _record(i, "video", "map: " + json.dumps(spec, ensure_ascii=False)[:200], "")
    return {str(i): "animated map" + (f" ({'; '.join(why)})" if why else "")}


def record_shot(edl: dict, i: int, spec: str) -> dict:
    """"Record a website" (decision 232): FEEDBACK {"record_url": <link>, "focus": <words>} - the page is opened in a phone
    browser and recorded scrolling like a person for exactly the shot's length (pipeline/webrec.py), then used like an
    uploaded video. Bot walls and sign-ins are never bypassed: the owner is told on the card and nothing changes. The
    recording is also filed in the Desk Library as a website capture with its address."""
    from pipeline import webrec as W
    sh = edl["shots"][i]
    if sh.get("type") == "cover":
        return {"_note": "the cover takes a photo, not a website recording - nothing changed"}
    try:
        want = json.loads(spec) if spec.strip().startswith("{") else {"record_url": spec}
    except ValueError:
        want = {}
    url, focus = str(want.get("record_url") or "").strip(), str(want.get("focus") or "").strip()
    tap = str(want.get("tap") or "").strip()[:80]
    try:
        url = W.safe_url(url)
    except ValueError as e:
        return {"_note": f"{e} - nothing changed"}
    host = W.host_of(url)
    n = len(list(GEN.glob(f"beat{i}_fixrec*.mp4"))) + 1
    room = W.make_room(edl, i)  # a short shot borrows time from its neighbours (owner, 16 Dec: at least ~5.5 s)
    try:
        info = W.record(url, focus, _span(edl, i) + 0.5 + _absorbed_span(edl, room), GEN / f"beat{i}_fixrec{n}.mp4", light=mr.LIGHT, tap=tap)
    except W.Blocked as e:
        W.put_back(edl, room)
        return {"_note": f"{host} {e}, so it was not recorded (the bot never gets around a sign-in or a robot check) - nothing changed. Try another page, or record it on your phone and use Upload photo or video."}
    except Exception as e:  # noqa: BLE001
        W.put_back(edl, room)
        return {"_note": f"{host} could not be recorded ({str(e).splitlines()[0][:120] if str(e) else type(e).__name__}) - nothing changed"}
    clip = GEN / info["src"]
    _put_clip(edl, i, clip, f"website: {host}", {"url": url})
    if room:
        _carry_clip(edl, i, room)
        _remember_room(i, room)
    _record(i, "video", f"record: {host}" + (f" · focus: {focus}" if focus else "") + (f" · tap: {tap}" if tap else ""), "")
    line = " ".join(w["text"] for w in edl.get("words") or [] if sh.get("start", 0) <= w["start"] < sh.get("end", 0))
    print(W.to_library(clip, info, mr.PROFILE.get("id") or os.environ.get("CHANNEL", "ai"), line))
    if info.get("poster"):
        (GEN / info["poster"]).unlink(missing_ok=True)  # only the Library needed the still
    miss = "" if info.get("focus_found") else " (your focus words were not on the page, so it stops on the headings)"
    t = info.get("tap") or {}
    if t.get("opened"):
        miss += f" - taps \"{tap}\" and opens {t['opened']}"
    elif t.get("found"):
        miss += f" - taps \"{tap}\" ({t.get('note') or 'stays on the page'})"
    elif tap:
        miss += f" ({t.get('note') or 'the tap words were not found'})"
    return {str(i): f"recording of {host}{miss}"}


def upload_shot(edl: dict, i: int, spec: str) -> dict:
    """The owner's own photo or video (Desk Library) on shot i - the cover shot gets a photo behind its words; covers
    stay photos, so a video is refused there. A video is trimmed or looped to the shot, muted, cover-cropped to 9:16."""
    sh, want, vid = edl["shots"][i], {}, None
    try:
        want = json.loads(spec) if spec.strip().startswith("{") else {"desk_photo": spec}
        vid = want.get("desk_video")
        if vid is not None and sh.get("type") == "cover":
            return {"_note": "the cover takes a photo, not a video - nothing changed"}
        n = len(list(GEN.glob(f"beat{i}_fixup*.*"))) + 1
        f = (desk_video(vid, GEN / f"beat{i}_fixup{n}", _span(edl, i) + 0.5) if vid is not None
             else desk_photo(want.get("desk_photo"), GEN / f"beat{i}_fixup{n}"))
    except Exception as e:  # noqa: BLE001
        return {"_note": f"your {'video' if vid is not None else 'photo'} could not be used ({str(e)[:120]}) - nothing changed"}
    if sh.get("type") == "cover":
        sh.setdefault("cover", {})["texture"] = f"gen/{f.name}"
        _cover_files({"texture": f"gen/{f.name}"})
        _record(i, "photo", "upload: your photo behind the cover words", "")
        return {str(i): "your photo is behind the cover words"}
    if vid is not None:
        _put_clip(edl, i, f, "your video")
        _record(i, "video", "upload: your own video", "")
        return {str(i): "your video"}
    _set_picture(edl, i, {"type": "photo", "src": f"gen/{f.name}", "cut": False, "source": "your photo"})
    _record(i, "photo", "upload: your own photo", "")
    return {str(i): "your photo"}


def pick_shot(edl: dict, i: int, k: str) -> dict:
    """"Use <k>" on a storyboard card (decision 272): the k-th real photo or page screenshot the hunt kept for this shot."""
    from pipeline import photo_hunt as PH
    sh = edl["shots"][i]
    new = PH.pick(sh, k)
    if not new:
        return {"_note": f"choice {k} is no longer there - try 📷 Real photo instead with search words"}
    before = str(sh.get("src") or "")
    if new["src"] == before:
        return {"_note": f"choice {k} is already on this shot"}
    _set_picture(edl, i, new)
    what = f"choice {k}: {'the page on ' if new['type'] == 'website' else 'a real photo from '}{new.get('source') or 'the web'}"
    _record(i, "pick", f"pick: {what}", before)
    return {str(i): f"your pick - {what}"}


def apply_shot(edl: dict, script: dict, spec: str, feedback: str) -> dict:
    """Every change but Undo first saves the shot as it is (push_undo); a change that did nothing drops that copy."""
    parts = spec.split(":")
    parts = parts[1:] if parts and parts[0] == "shot" else parts
    i_s, kind = (parts + ["", ""])[:2]
    i = int(i_s) if i_s.strip().lstrip("-").isdigit() else -1
    there = 0 <= i < len(edl.get("shots") or [])
    if kind in ("undo", "upload", "record", "pick") and not there:
        return {"_note": "that shot no longer exists"}
    if kind == "undo":
        return undo_shot(edl, i)
    if there:
        push_undo(edl, i)
    out = (upload_shot(edl, i, feedback) if kind == "upload" else record_shot(edl, i, feedback) if kind == "record"
           else pick_shot(edl, i, feedback) if kind == "pick" else _apply_shot_retry(edl, script, spec, feedback))
    if there and str(i) not in out:
        drop_undo(i)
    return out


def _apply_shot_retry(edl: dict, script: dict, spec: str, feedback: str) -> dict:
    """Storyboard change for ONE shot. A Redo whose free choice (photo, page, logo, graphic) finds nothing asks Claude
    once more, told what failed (owner, 11 Dec: "redo never really worked")."""
    out = _apply_shot(edl, script, spec, feedback)
    parts = spec.split(":")
    parts = parts[1:] if parts and parts[0] == "shot" else parts
    if (parts + ["", ""])[1] == "redo" and set(out) == {"_note"} and not out.get("_final"):
        print(f"redo found nothing ({out['_note']}) - asking for another visual")
        again = _apply_shot(edl, script, spec, feedback, failed=out["_note"])
        if set(again) - {"_final"} != {"_note"}:
            return again
        return {"_note": again["_note"]}
    out.pop("_final", None)
    return out


def _apply_shot(edl: dict, script: dict, spec: str, feedback: str, failed: str = "") -> dict:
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
    if kind == "set":  # Claude or the owner names the exact pictures (internal, not a button)
        return set_shot(edl, i, feedback)
    if sh.get("type") == "cover":
        return apply_cover(edl, script, i, kind, feedback)
    if kind == "ban":  # decision 203: never use this picture again, then replace it
        out = ban_shot(edl, script, i, feedback)
        if out.get("_redo") is None:
            return out
        kind, feedback, failed = "redo", out["_redo"], failed
    b = _beat_of(sh, script)
    words = edl.get("words") or []
    line = " ".join(w["text"] for w in words if sh["start"] <= w["start"] < sh["end"])
    dark = mr.sound.profile_for(script) in mr.sound.DARK
    issue = (feedback.strip() if feedback.startswith("BANNED:") else checker_note(i) or feedback.strip()) if kind == "redo" else ""  # the Desk sends the card's checker note too
    redo = kind == "redo"
    if redo:  # decision 176: EVERY Redo re-engages Claude - it looks at this frame and its neighbours, reads the line and
        #       every earlier attempt, and writes a NEW instruction (never the same prompt or scene again)
        out = redo_plan(edl, script, i, line, issue, failed)
        if "_note" in out:
            return out
        kind, feedback = out.get("action", "image"), out.get("text", "")
        note = f"{'Redo (fixing the checker)' if issue else 'Redo'}: {out.get('note', '')}"
        if kind == "page":
            b = {**b, "url": feedback, "highlight_text": out.get("highlight", "")}
    elif kind == "comment":
        from pipeline.claude_cli import run_agent
        still = WORK / "board" / f"shot{i:02d}.png"  # the current picture, as the owner and the checker saw it
        history = shot_history(i)
        near = [f"shot {side}: {a['action']} - {a['text']}"[:300] for side, j in neighbours(edl, i) for a in [current_ask(edl, script, j)]]
        task = (f"A short-form video shot needs changing. The owner's comment decides what changes.\n"
                f"Voice during the shot: \"{line}\"\nCurrent shot: {sh.get('type')} - {current_ask(edl, script, i)['text']}\n"
                + visual_context(edl, script, i, line)
                + (f"The current frame is this image - open it with the Read tool and look before deciding: {still.resolve()}\n" if still.exists() else "")
                + (f"Earlier attempts at this shot (do NOT repeat an approach that the checker flagged; pick a clearly different one):\n{history}\n" if history else "")
                + (f"The neighbouring shots show this - the new visual must be a clearly different scene, setting or kind of visual from both:\n" + "\n".join(near) + "\n" if near else "")
                + "A real photo or a clean single picture usually beats a text-heavy graphic; a graphic must fill the frame.\n"
                f"Owner's comment: \"{feedback}\"\n\n" + ACTIONS + map_note(edl, i) + " Follow the comment literally." + period_rules(script))
        for _ in (1, 2):
            out = run_agent("checker", task, SHOT_SCHEMA, tools="Read", timeout=300,
                            system="You turn a video owner's comment into one precise visual instruction.", max_turns=6,
                            **({"add_dirs": (str(still.parent.resolve()),)} if still.exists() else {}))
            clash = period_clash(script, out)
            if not clash:
                break
            print(f"change shot {i}: {clash} - asking again")
            task += f"\n\nYOUR ANSWER WAS REJECTED: {clash}. Choose a real photo or an AI picture of the period."
        else:
            return {"_note": "the change kept asking for a modern paper in a story set in the past - nothing was changed"}
        kind, feedback = out.get("action", "image"), out.get("text", feedback)
        note = f"from your comment: {out.get('note', '')}"
        if kind == "page":
            b = {**b, "url": feedback, "highlight_text": out.get("highlight", "")}
    else:
        out, note = {}, ""
    if kind == "map":  # a comment (or a Redo) chose an animated map (20 Dec)
        if not isinstance(out.get("map"), dict):
            return {"_note": "the map had no place in it - say which area, route or places to show"}
        r = map_shot(edl, i, out["map"])
        return {str(i): f"{note} - {r[str(i)]}"} if str(i) in r else r
    if kind in ("image", "photo", "logo", "page", "graphic"):  # the board keeps every instruction per shot (decision 176)
        _record(i, kind, feedback if kind != "graphic" else _graphic_text(out.get("graphic") or {}),
                current_ask(edl, script, i)["text"])
    if kind == "graphic":
        from pipeline.build_edl import GRAPHICS, graphic, graphic_ok
        g = dict(out.get("graphic") or {})
        g["shot"] = g.pop("kind", "document")
        if g["shot"] in CARD_GRAPHICS:  # one number or one sentence (22 Dec: "75% shareholders ki manzoori")
            return _card_graphic(edl, i, g, note)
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
    if kind == "image":  # one picture; a Redo's is checked by Claude with ONE paid retry only if it is faulty (no reference
        #                   picture and no library reuse on a Redo: both bring back what was there - decision 176)
        out_f = GEN / (f"beat{i}_redo{len(_tried(i))}" if redo else f"beat{i}_fix")
        refs, more = [], ""  # owner, 11 Dec: "the same woman as shot 10" - that shot's picture is the face reference
        j = out.get("same_person_as")
        if isinstance(j, int) and 0 <= j < len(edl["shots"]) and j != i and edl["shots"][j].get("type") == "image" \
                and (PUB / str(edl["shots"][j].get("src", ""))).is_file():
            from pipeline.refs import SAME_PERSON
            refs, more = [PUB / edl["shots"][j]["src"]], SAME_PERSON
            print(f"shot {i}: the person of shot {j} is the reference")
        r = A.ai_image(mr.ElevenLabs(), feedback + more, out_f, dark=dark, **({"refs": refs} if refs else {}),
                       **({"line": mr.se.TAG.sub("", line), "reuse": False} if redo else {}))
        _set_picture(edl, i, {"type": "image", "src": f"gen/{r['src']}", "motion": sh.get("motion") or "kenBurns"})
        return {str(i): f"{note} (~{r.get('credits', mr.IMAGE_CREDITS)} credits)" if note else f"new AI picture from your words (~{mr.IMAGE_CREDITS} credits)"}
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
        lg = R.logo(feedback, GEN / f"beat{i}_fixlogo") if _span(edl, i) < 3.5 else None  # a long lone logo looks empty (20 Dec)
        if lg:
            _set_picture(edl, i, {"type": "logo", "src": f"gen/{lg['src']}", "name": lg.get("name") or ""})
            return {str(i): note or f"no photo found - the '{feedback}' logo"}
        return {"_note": f"no real photo or logo found for '{feedback}' - try other search words or ✏️ with a comment."}
    return {"_note": "unknown change"}


def _card_graphic(edl: dict, i: int, g: dict, note: str) -> dict:
    """A stat (one number + label) or a statement card (the line's point, set large) on shot i - drawn by the renderer,
    free, below the speaker badge (decision 282)."""
    if g["shot"] == "stat":
        try:
            value = float(g.get("value"))
        except (TypeError, ValueError):
            return {"_note": "the stat had no number - try a statement card or a picture"}
        label = str(g.get("label") or g.get("headline") or "").strip()[:60]
        if not label:
            return {"_note": "the stat had no label saying what the number is"}
        new = {"type": "stat", "value": int(value) if value.is_integer() else value, "prefix": str(g.get("prefix") or "")[:6],
               "suffix": str(g.get("suffix") or "")[:8], "label": label, "src": None, "motion": None}
    else:
        quote = str(g.get("quote") or g.get("headline") or "").strip()
        if len(quote.split()) < 2:
            return {"_note": "the statement card had no sentence"}
        new = {"type": "screenshot", "quote": quote[:140], "statement": True, "src": None, "motion": None}
    _set_picture(edl, i, new)
    for k in ("src", "motion", "statement", "quote", "items", "steps", "left", "right", "pick", "docTitle", "stamp", "seal",
              "docBody", "docFields", "reveal", "kicker", "title", "offset"):
        if k not in new or new[k] is None:
            edl["shots"][i].pop(k, None)
    what = f"{new.get('prefix', '')}{new.get('value', '')}{new.get('suffix', '')} {new.get('label', '')}".strip() if g["shot"] == "stat" else new["quote"]
    return {str(i): f"{note} - {g['shot']} card: {what}" if note else f"{g['shot']} card (free): {what}"}


def recapture_pages(edl: dict, script: dict) -> str:
    """Capture every website/article shot again with the current capture rules (pop-ups cleared, highlight checked).
    Free - no credits. Shots whose page can't be captured keep their old picture."""
    from playwright.sync_api import sync_playwright
    beats = script.get("beats", [])
    phrase = {b.get("url"): b.get("highlight_text", "") for b in beats if b.get("url")}

    def url_of(sh: dict) -> str:  # article screenshots don't keep their url: take it from the beat the picture came from
        return sh.get("url") or _beat_of(sh, script).get("url", "")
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
            _keep_beat(sh)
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
    from pipeline import build_edl as B
    names = B.proper_names(script)
    for s in edl["shots"]:  # text cards are re-set with the current case rules (Kublai, 11 Dec: "Kublai khan's")
        if s["type"] == "hook" and s.get("text"):
            b = _beat_of(s, script)
            src = b.get("headline") or b.get("text") if b else None
            if src and B.hook_text(src) == s["text"]:
                s["text"] = B.hook_text(src, names)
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
            if i is None:
                notes.append(f"{t:.0f}s: not an AI picture - not regenerated")
                continue
            b = _beat_of(edl["shots"][i], script)  # the shot's own beat, not beats[shot index] (decision 177)
            said = b.get("text") or " ".join(w["text"] for w in edl.get("words") or []
                                             if edl["shots"][i]["start"] <= w["start"] < edl["shots"][i]["end"])
            prompt = b.get("visual_prompt") or f"realistic editorial photo of: {mr.se.TAG.sub('', said)}"
            # documents never carry a nationality the story isn't about ("British passport" in a China/Dubai story)
            prompt = re.sub(r"\b[A-Z][a-z]+ (passport|ID card|id card|identity card|flag)", r"closed generic \1", prompt)
            prompt += ", no passports or ID documents visible, no handwriting or readable text anywhere"
            r = A.ai_image(el, prompt, GEN / f"beat{i}_redo", dark=mr.sound.profile_for(script) in mr.sound.DARK)
            _keep_beat(edl["shots"][i])
            edl["shots"][i]["src"] = f"gen/{r['src']}"
            notes.append(f"{t:.0f}s: picture regenerated (~{mr.IMAGE_CREDITS} credits)")

    if os.environ.get("REVOICE", "").lower() in ("1", "true", "yes"):
        notes.append(revoice(edl, script))

    if os.environ.get("RECAPTURE", "").lower() in ("1", "true", "yes"):
        notes.append(recapture_pages(edl, script))

    # interview reels (decision 296): a fixed shot keeps its interview layout - only the middle picture changes
    _iv = {k: dict(sh) for k, sh in enumerate(edl["shots"]) if sh.get("type") == "interview"}
    for item in [x for x in os.environ.get("FIX", "").split(";") if "=" in x and ":" in x]:
        when, rest = item.split("=", 1)
        kind, text = rest.split(":", 1)
        if when.strip().lower() == "series":  # "series=name:<SERIES>" - the series badge on the video and both covers
            notes.append(set_series(edl, script, text.strip()))
            continue
        if when.strip().lower() == "music":  # "music=style:<words>" - compose a new track in that style (decision 215)
            notes.append(new_music(edl, script, text.strip()))
            continue
        if when.strip().lower() == "cover":  # "cover=person:<name>" / "cover=place:<search>" - the A/B covers only
            notes.append(fix_cover_part(edl, kind.strip().lower(), text.strip()))
            continue
        t, kind, text = float(when.strip().rstrip("s")), kind.strip().lower(), text.strip()
        i = next((k for k, s in enumerate(edl["shots"]) if s["start"] <= t < s["end"]), None)
        if i is None or edl["shots"][i]["type"] in ("cover", "outro", "takeaway"):
            notes.append(f"{t:.0f}s: nothing to replace")
            continue
        sh = edl["shots"][i]
        old_src = sh.get("src")
        _keep_beat(sh)
        if kind == "image":
            from pipeline import assets as A
            from pipeline.elevenlabs_client import ElevenLabs
            base = A.STYLE.split(", any documents")[0]  # the owner's prompt decides what documents/people appear
            data, mime = ElevenLabs().image(text + base)
            p = GEN / f"beat{i}_fix.{'png' if 'png' in mime else 'jpg'}"
            p.write_bytes(data)
            for k in ("cut", "elements", "name", "role", "url", "highlight", "captured", "via", "entry", "badge"):  # badge: the old picture's logo overlay
                sh.pop(k, None)
            sh.update(type="image", src=f"gen/{p.name}", motion=sh.get("motion") or "kenBurns")
            notes.append(f"{t:.0f}s: new picture from your prompt (~{mr.IMAGE_CREDITS} credits)")
            twin_cuts(edl, i, old_src)
        elif kind == "person":  # "36=person:Kublai Khan" - that person's own portrait (Wikipedia / Commons), cut out
            from pipeline import assets as A
            r = A.person_photo(text, GEN / f"beat{i}_fixperson", role=_beat_of(sh, script).get("role", ""))
            if not r or not R.single_subject(GEN / r["src"], max_ratio=1.8):
                notes.append(f"{t:.0f}s: no usable portrait of '{text}' - kept the old shot")
                continue
            for k in ("elements", "url", "highlight", "captured", "via", "motion", "srcB", "cut", "alt", "entry"):
                sh.pop(k, None)
            b = _beat_of(sh, script)
            sh.update(type="cutout", src=f"gen/{r['src']}", name=b.get("person_name") or text, role=b.get("role", ""),
                      source=r.get("source"), **({"credit": r["credit"]} if r.get("credit") else {}))
            notes.append(f"{t:.0f}s: real portrait of '{text}'")
        elif kind == "photo":
            said = " ".join(w["text"] for w in edl.get("words") or [] if sh["start"] <= w["start"] < sh["end"])
            r = R.real_photo(text, "", GEN / f"beat{i}_fix", used=used_photos(edl, but=i), line=said)  # checked against the voice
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
        elif kind == "logo":  # "43=logo:Central Bank of the UAE" - the organisation's real logo card (free, decision 304)
            lg = R.logo(text, GEN / f"beat{i}_fixlogo")
            if not lg:
                notes.append(f"{t:.0f}s: no logo found for '{text}' - kept the old shot")
                continue
            for k in ("elements", "name", "role", "url", "highlight", "captured", "via", "motion", "src", "srcB", "cut", "badge"):
                sh.pop(k, None)
            sh.update(type="logo", src=f"gen/{lg['src']}", name=lg.get("name") or text)
            notes.append(f"{t:.0f}s: real logo of '{text}'")
        else:
            notes.append(f"{t:.0f}s: unknown change '{kind}' (image, photo, person or logo) - kept the old shot")
            continue
        twin_cuts(edl, i, old_src)

    keep_interview(edl, _iv)
    from pipeline.build_edl import NOT_LIST
    for sh in edl["shots"]:  # "who can never..." checklists get a cross, also on reels built before the rule (27 Dec)
        if sh.get("type") == "checklist" and not sh.get("mark") and NOT_LIST.search(f"{sh.get('title', '')} {sh.get('kicker', '')}"):
            sh["mark"] = "cross"

    if os.environ.get("SHOT"):  # storyboard: change one shot by index (no render follows)
        (WORK / "attempt.json").unlink(missing_ok=True)  # the resumed run's record is not this change's
        changed = apply_shot(edl, script, os.environ["SHOT"], os.environ.get("FEEDBACK", ""))
        (WORK / "changed.json").write_text(json.dumps(changed))
        notes.append("storyboard: " + "; ".join(f"shot {k}: {v}" for k, v in changed.items()))

    replaced = [i for i, s in enumerate(edl["shots"]) if str(s.get("src", "")).split("/")[-1].startswith(f"beat{i}_")
                and any(x in s["src"] for x in ("_redo", "_fix"))]
    if replaced and edl.get("stickers"):
        relayout(edl, replaced)
        notes.append("stickers re-placed on the new picture(s)")

    notes.extend(keep_opening(edl, script))
    from pipeline.build_edl import assign_entries, edit_style
    n = split_now(edl, {**look, **edit_style(script)})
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
    mr.apply_speaker(edl, look)  # decision 282: a re-render picks up the speaker badge (or drops it) with the look
    if edl.get("interview"):
        edl.pop("speaker", None)  # interview reels show the two portrait cards instead (owner, 23 Dec 2026)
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

    from pipeline import location as LOC
    LOC.fix(script, mr.PROFILE)  # channel default location tag (decision 293)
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
