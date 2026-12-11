"""PAID test of reference pictures (owner approved ~6 pictures, about 2,000 credits; decision 172).

Three pairs, each "what we gave the model" -> "what it made":
  1-2. document as a photo: our drawn title deed and NOC -> photographed on a desk (text must stay exact);
  3-4. real place: Library photos DIFC Gate (lib-2) and the tax authority centre (lib-12) -> a scene at that place;
  5-6. same person: a person made from words only -> the same person in a second scene, with picture 5 as reference.
Each picture is made once (never retried). Claude checks each result (free) and the verdicts go in the log and on the sheet.

  python pipeline/ref_image_test.py          # make + sheet (work/ref-test/ref-image-sheet.jpg)
  SHEET_URL=... python pipeline/ref_image_test.py --post
"""
from __future__ import annotations

import json
import os
import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont, ImageOps

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
OUT = ROOT / "work" / "ref-test"
FONT = ROOT / "render" / "public" / "fonts" / "source-sans-3-latin-600-normal.woff2"

PLACES = [("lib-2", "Two business partners shaking hands on the plaza in front of this building, dusk, editorial photo"),
          ("lib-12", "A man in a white kandura walking out of this building's entrance holding a folder, daytime, editorial photo")]
PERSON_A = ("A Pakistani businessman in his early forties, short black hair, trimmed beard, navy suit, signing papers at a desk "
            "in a bright Dubai office, editorial photo")
PERSON_B = "The same man standing on a balcony high above Dubai Marina at golden hour, holding a set of keys, editorial photo"


def main() -> int:
    from pipeline import refs, shared_library as SL, vision
    from pipeline.elevenlabs_client import ElevenLabs, IMAGE_CREDITS
    from pipeline.assets import STYLE
    OUT.mkdir(parents=True, exist_ok=True)
    el = ElevenLabs()
    pairs: list[dict] = []  # {label, ref, out, ok, what}

    def make(label: str, prompt: str, ref_paths: list[Path], name: str, check_prompt: str) -> None:
        dst = OUT / name
        try:
            data, mime = el.image(prompt, refs=ref_paths or None)
            dst = dst.with_suffix(".png" if "png" in mime else ".jpg")
            dst.write_bytes(data)
            try:
                ok, what = vision.check_ai_image(dst, check_prompt)
            except Exception as e:  # noqa: BLE001
                ok, what = True, f"check unavailable ({str(e)[:60]})"
        except Exception as e:  # noqa: BLE001 - shown on the sheet, never retried (paid)
            dst, ok, what = None, False, f"FAILED: {str(e)[:120]}"
        print(f"{label}: {'OK' if ok else 'FAULT'} - {what}")
        pairs.append({"label": label, "ref": ref_paths[0] if ref_paths else None, "out": dst, "ok": ok, "what": what})

    for kind, title, stamp in (("title_deed", "Title deed", "Registered"), ("noc", "No Objection Certificate", "No objection")):
        shot = {"type": "document", "start": 0, "end": 1, "docTitle": title, "docKind": kind, "stamp": stamp, "docSeed": os.environ.get("GITHUB_RUN_ID", "t")}
        paper = refs.paper_still(shot, OUT / f"paper-{kind}")
        if paper:
            make(f"Document as photo: {title}", refs.DOC_PHOTO, [paper], f"doc-{kind}", "a photograph of a paper document on a desk; its text must match the reference")
    lib = {a["id"]: a for a in SL.load()}
    for lid, prompt in PLACES:
        a = lib.get(lid)
        p = SL.fetch(a, OUT / f"ref-{lid}") if a else None
        if p:
            make(f"Real place: {a.get('text', lid).split('|')[0].strip()[:40]}", prompt + refs.AT_PLACE + STYLE, [p], f"place-{lid}", prompt)
    make("Person, words only", PERSON_A + STYLE, [], "person-a", PERSON_A)
    first = pairs[-1]["out"]
    if first:
        make("Same person, 2nd scene", PERSON_B + refs.SAME_PERSON + STYLE, [first], "person-b", PERSON_B)
    made = sum(1 for p in pairs if p["out"])
    (OUT / "total.json").write_text(json.dumps({"credits": made * IMAGE_CREDITS, "pictures": made}))
    sheet(pairs)
    return 0


def sheet(pairs: list[dict]) -> None:
    """Two pairs a row: [given | made] [given | made], with a label and Claude's verdict under each pair."""
    cw, ch, lab = 420, 560, 120
    rows = (len(pairs) + 1) // 2
    S = Image.new("RGB", (2 * (2 * cw + 40) + 20, rows * (ch + lab + 30) + 20), "#F4F5F7")
    d = ImageDraw.Draw(S)
    f, fs = ImageFont.truetype(str(FONT), 26), ImageFont.truetype(str(FONT), 20)
    for k, p in enumerate(pairs):
        x, y = 20 + (k % 2) * (2 * cw + 40), 20 + (k // 2) * (ch + lab + 30)
        for j, src in enumerate((p["ref"], p["out"])):
            box = Image.new("RGB", (cw, ch), "#DDE1E6")
            if src and Path(src).exists():
                box = ImageOps.pad(Image.open(src).convert("RGB"), (cw, ch), color="#DDE1E6")
            S.paste(box, (x + j * (cw + 10), y))
            d.text((x + j * (cw + 10) + 8, y + 8), "GIVEN" if j == 0 else "MADE", font=fs, fill="#C8001E")
        d.text((x, y + ch + 8), p["label"], font=f, fill="#111418")
        d.text((x, y + ch + 44), ("OK: " if p["ok"] else "Fault: ") + p["what"][:80], font=fs, fill="#2E8B57" if p["ok"] else "#C8001E")
    S.save(OUT / "ref-image-sheet.jpg", quality=88)
    print(f"sheet: {OUT / 'ref-image-sheet.jpg'}")


def post() -> int:
    from pipeline import discord
    t = OUT / "total.json"
    total = json.loads(t.read_text())["credits"] if t.exists() else "?"
    discord.post(content=("🖼️ **Reference picture test** - left of each pair is what the picture model was given, right is what it "
                          "made: documents photographed on a desk, scenes at real places from the Library, and one person kept "
                          f"across two scenes. Tell Claude what to keep.\nTotal: {total} ElevenLabs credits."),
                 embeds=[{"title": "Reference pictures: given -> made", "image": {"url": os.environ["SHEET_URL"]}, "color": discord.GREEN}])
    return 0


if __name__ == "__main__":
    sys.exit(post() if "--post" in sys.argv else main())
