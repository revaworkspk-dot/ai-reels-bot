"""Re-edit a finished reel from its saved media with the channel's CURRENT rules - no new voice, music or pictures.

Used by "Make reel" with resume_run_id (after the old run's media is restored into render/public/gen + work/):
  - ending: drop the SAVE THIS card / add the brand end slate, as the channel's look.json says now
  - logos: re-clean every logo file (solid backgrounds / blank badges no longer render as white boxes)
  - caption: rebuilt with the current caption rules (CTA, footer, disclaimers)
  - QA notes recomputed for the video card
The only possible spend is the channel's sonic logo, once, if it is not in the library yet (~100 credits), and
REGEN_AT (env, e.g. "31" or "12,31"): regenerate the AI picture shown at those seconds with the channel's current image
rules (~330 credits each) - for one bad picture without redoing the whole reel.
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
            notes.append(f"{t:.0f}s: picture regenerated (~330 credits)")

    if not look.get("takeaway_card", True) and any(s["type"] == "takeaway" for s in edl["shots"]):
        edl["shots"] = [s for s in edl["shots"] if s["type"] != "takeaway"]
        notes.append("SAVE THIS card removed")
    edl["durationSec"] = round(max(s["end"] for s in edl["shots"]), 3)
    if look.get("outro") and not any(s["type"] == "outro" for s in edl["shots"]):
        from pipeline.elevenlabs_client import ElevenLabs
        try:
            el = ElevenLabs()
        except Exception:  # noqa: BLE001 - no key: the slate still works, just without its sound
            el = None
        mr.add_outro(edl, script, look["outro"], el)
        notes.append("brand end slate added")
    edl["theme"] = look["theme"]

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
    mr.summary(f"## ✂️ Re-edit (no new voice, music or pictures)\n\n{'; '.join(notes) or 'logos re-cleaned, caption rebuilt'}"
               f" · {edl['durationSec']}s\n")
    return 0


if __name__ == "__main__":
    sys.exit(main())
