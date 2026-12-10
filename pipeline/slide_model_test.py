"""Slide picture model test (owner, 10 Dec 2026: "use ideal models for each task for best ROI on viewership").

PAID (ElevenLabs credits; marketing spend approved, decision 153). Three slides of post 1 "Why the Gulf keeps drawing
founders" on three picture models. Claude writes one scene per slide (the same brief the live slides use,
social_post.scene_for); every model gets the same scene and the channel's look. Each picture becomes a finished slide
(post_slides.slide) and all of them go on one sheet: rows = slides, columns = models, with measured credits per picture.
The sheet is posted to the channel's Discord. Each picture is made once: a failure is shown, never retried.
Public log: model names, counts and credits only.
  python pipeline/slide_model_test.py          # generate + sheet (work/slide-test/)
  python pipeline/slide_model_test.py --post   # Discord (needs SHEET_URL)
"""
from __future__ import annotations

import json
import os
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
from PIL import Image, ImageDraw  # noqa: E402

from pipeline import post_slides as PS  # noqa: E402

OUT = ROOT / "work" / "slide-test"
MODELS = {
    "gemini-3.1-flash-image": "Gemini Flash",
    "gpt-image-2": "GPT Image 2",
    "gemini-3.1-flash-lite-image": "Gemini Flash Lite (today)",
}
SLIDES = [  # post 1, as made on 10 Dec (Desk, Marketing > Studio)
    {"headline": "Tax treatment is one factor", "body": "Many founders look at how the Gulf treats tax. It matters, but what "
     "applies to you depends on your structure, residency and where income comes from."},
    {"headline": "Safety and security count too", "body": "Founders often weigh personal safety and security when choosing "
     "where to live and run a business. It shapes daily life, hiring and family decisions."},
    {"headline": "A base for business across regions", "body": "The location suits companies working with clients and "
     "partners in several regions. Check what that means for your own operations."},
]
POS = [1, 2, 5]  # where these slides sit in the 7-slide post (0-based)


def balance(el) -> int | None:
    try:
        return int(el.subscription()["character_count"])
    except Exception:  # noqa: BLE001
        return None


def generate() -> dict:
    from pipeline.assets import STYLE
    from pipeline.elevenlabs_client import ElevenLabs
    from pipeline.social_post import scene_for
    el = ElevenLabs()
    (OUT / "raw").mkdir(parents=True, exist_ok=True)
    scenes = [scene_for(s) for s in SLIDES]
    (OUT / "scenes.json").write_text(json.dumps(scenes, indent=1))
    cells, start = {}, balance(el)
    for m in MODELS:
        for r, scene in enumerate(scenes):
            before = balance(el)
            try:
                data, mime = el.image(scene + STYLE, model_id=m, aspect_ratio="4:5")
            except Exception as e:  # noqa: BLE001 - paid: never retried
                cells[(m, r)] = {"error": str(e)[:120]}
                print(f"{m} slide {r + 1}: failed ({type(e).__name__})")
                continue
            after = balance(el)
            used = after - before if before is not None and after is not None else None
            p = OUT / "raw" / f"{m}__{r}.{'png' if 'png' in (mime or '') else 'jpg'}"
            p.write_bytes(data)
            cells[(m, r)] = {"raw": p, "credits": used}
            print(f"{m} slide {r + 1}: ok, {used} credits")
    time.sleep(20)  # the balance lags a little behind the last picture
    end = balance(el)
    if start is not None and end is not None:
        (OUT / "total.json").write_text(json.dumps({"credits": end - start}))
        print(f"total: {end - start} credits")
    return cells


def sheet(cells: dict) -> Path:
    tw, th, gap, head = 432, 540, 14, 96
    img = Image.new("RGB", (gap + len(MODELS) * (tw + gap), head + len(SLIDES) * (th + gap) + gap), PS.PAPER)
    d = ImageDraw.Draw(img)
    hf, cf = PS.font("head", 30), PS.font("text", 20)
    for c, m in enumerate(MODELS):
        x = gap + c * (tw + gap)
        d.text((x, 16), f"{c + 1}. {MODELS[m]}", font=hf, fill=PS.NAVY)
        cr = [v["credits"] for (mm, _), v in cells.items() if mm == m and v.get("credits")]
        d.text((x, 60), f"~{round(sum(cr) / len(cr))} credits / picture" if cr else "credits: n/a", font=cf, fill=PS.NAVY)
        for r, s in enumerate(SLIDES):
            y = head + r * (th + gap)
            v = cells.get((m, r), {})
            if v.get("raw"):
                f = OUT / f"slide_{r + 1}_{m}.jpg"
                PS.slide(POS[r], 7, s, Image.open(v["raw"]), PS.AI_CREDIT).save(f, "JPEG", quality=90)
                img.paste(Image.open(f).convert("RGB").resize((tw, th), Image.LANCZOS), (x, y))
            else:
                d.rectangle((x, y, x + tw, y + th), fill=(210, 205, 195))
                d.text((x + 20, y + th // 2), "failed: " + (v.get("error") or "not made")[:34], font=cf, fill=(150, 40, 40))
    out = OUT / "slide-model-sheet.jpg"
    img.save(out, quality=90)
    return out


def post() -> int:
    from pipeline import discord
    t = OUT / "total.json"
    total = json.loads(t.read_text())["credits"] if t.exists() else "?"
    discord.post(content=("🖼️ **Slide picture test** - the same 3 slides of post 1 on 3 picture models (columns). Claude "
                          "wrote one scene per slide; every model got the same scene. Tell Claude the column number you "
                          f"like best - it becomes the picture model for slides, ads and reels.\nTotal: {total} ElevenLabs credits."),
                 embeds=[{"title": "Slides: 3 slides x 3 models", "image": {"url": os.environ["SHEET_URL"]}, "color": discord.GREEN}])
    return 0


JUDGE = {"type": "object", "properties": {
    "scores": {"type": "array", "items": {"type": "object", "properties": {
        "model": {"type": "string"}, "score": {"type": "integer", "description": "1-10"},
        "notes": {"type": "string", "description": "max 30 words: realism, fit to the slide, AI look, faults"}},
        "required": ["model", "score", "notes"]}},
    "best": {"type": "string"}, "why": {"type": "string", "description": "max 40 words"}}, "required": ["scores", "best", "why"]}


def judge(base: str) -> int:
    """Claude looks at the finished slides of an earlier test (free) and says which model did best."""
    import requests
    from pipeline.claude_cli import run_agent
    d = OUT / "judge"
    d.mkdir(parents=True, exist_ok=True)
    listing = []
    for m in MODELS:
        for r in range(len(SLIDES)):
            name = f"slide_{r + 1}_{m}.jpg"
            got = requests.get(f"{base}/{name}", timeout=60)
            if got.status_code == 200:
                (d / name).write_bytes(got.content)
                listing.append(f"- {(d / name).resolve()}  (model: {m}, slide: {SLIDES[r]['headline']})")
    task = ("These are Instagram carousel slides for Shortlist, a Dubai business-setup consultancy. The same scene was made by "
            "three AI picture models; only the photo part differs. Open every file with the Read tool.\n" + "\n".join(listing)
            + "\n\nJudge each model over its slides for: looks like a real editorial photograph (not glossy, not AI-looking), "
            "fits the slide's point, would stop a scroller, no faults (garbled text, warped hands or faces). The owner dislikes "
            "anything generic, stock-like or AI-looking. Score each model 1-10 and name the best.")
    out = run_agent("checker", task, JUDGE, tools="Read", timeout=600, system="You are a strict art director. Judge only what you see.",
                    add_dirs=(str(d.resolve()),), max_turns=20)
    for x in out.get("scores", []):
        print(f"JUDGE {x.get('model')}: {x.get('score')}/10 - {x.get('notes')}")
    print(f"JUDGE best: {out.get('best')} - {out.get('why')}")
    return 0


if __name__ == "__main__":
    if sys.argv[1:2] == ["--post"]:
        sys.exit(post())
    if sys.argv[1:2] == ["--judge"]:
        sys.exit(judge(sys.argv[2]))
    OUT.mkdir(parents=True, exist_ok=True)
    print(sheet(generate()))
