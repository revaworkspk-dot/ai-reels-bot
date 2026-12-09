"""Static ad quality test (owner's go, 9 Dec 2026): the same 3 Shortlist ad ideas made on 4 ElevenLabs picture models,
finished as 4:5 feed ads (picture + headline + button in the Shortlist look), so the owner can pick the ad model.

  python pipeline/ad_test.py            # generate (PAID: ElevenLabs credits) + compose, writes work/ads/
  python pipeline/ad_test.py --compose  # compose only, from pictures already in work/ads/raw (free; layout checks)
  python pipeline/ad_test.py --post     # post the sheet to the channel's Discord (SHEET_URL, ADS_BASE set by the workflow)
  python pipeline/ad_test.py --relayout       # free: the pictures in work/ads/raw in every layout of pipeline/ad_layouts.py
  python pipeline/ad_test.py --post-relayout  # post the layout sheets (ADS_BASE)

Each picture is generated once: a failed generation is logged and skipped, never retried. The real credit cost per
picture is measured from the account balance before and after each call. The run stops if it passes BUDGET credits.
"""
from __future__ import annotations

import argparse
import json
import os
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

OUT = ROOT / "work" / "ads"
RAW = OUT / "raw"
FONTS = ROOT / "render" / "public" / "fonts"
BUDGET = int(os.environ.get("AD_TEST_BUDGET", "6000"))  # hard stop (owner approved ~3,000-5,000)
W, H = 1080, 1350  # 4:5 feed ad

# model id -> (label, aspect ratio asked for; seedream has no 4:5, so 3:4 is cropped to 4:5)
MODELS = {
    "gemini-3.1-flash-lite-image": ("Gemini Flash Lite (today's reel model)", "4:5"),
    "gemini-3.1-flash-image": ("Gemini Flash", "4:5"),
    "gpt-image-2": ("GPT Image 2", "4:5"),
    "bytedance-seedream-5-pro": ("Seedream 5 Pro", "3:4"),
}

STYLE = (", realistic editorial photograph, bright natural daylight, premium and clean, sharp detail, portrait composition "
         "with calm open space in the lower third, no text, no signs, no labels, no screens or documents with writing, "
         "no logos, no watermark, natural skin and true-to-life colours, not glossy or over-processed, no passports, IDs or flags")

# Ad copy follows the Shortlist bible: no promises, no hype, "dirhams" never "AED", no "DM us" / "link in bio".
IDEAS = [
    {"id": "zone", "headline": "DMCC or mainland?", "sub": "Know which licence fits before you sign.",
     "cta": "Message us on WhatsApp", "backdrop": "DMCC",
     "kicker": "Dubai · DMCC", "classic_headline": "DMCC or *mainland?*", "classic_cta": "Speak to our desk",
     "body": "Two very different licences. One decides where you trade, who you hire and how you bank. Know which fits before you sign.",
     "prompt": "A focused international founder in her thirties at a light wooden desk in a bright modern Dubai office, "
               "floor-to-ceiling window behind her with the Dubai skyline softly out of focus, comparing two printed plans, "
               "warm morning light"},
    {"id": "move", "headline": "Moving your company to Dubai?",
     "sub": "Licence, visa and bank account, in the right order.", "cta": "Get your setup plan", "backdrop": "DUBAI",
     "kicker": "Dubai · Company setup", "classic_headline": "Moving your company to *Dubai?*", "classic_cta": "Plan it with our desk",
     "body": "Licence, visa and bank account depend on each other. Set them up in the right order from the first step.",
     "prompt": "Two business partners, one South Asian man and one European woman, walking through a sunlit modern office "
               "lobby in Dubai Internet City with palm trees visible outside, carrying laptop bags, confident and relaxed"},
    {"id": "visa", "headline": "A Golden Visa through your company?",
     "sub": "See what the rules ask of founders.", "cta": "Check if you qualify", "backdrop": "GOLDEN VISA",
     "kicker": "UAE · Golden Visa", "classic_headline": "A *Golden Visa* through your company?", "classic_cta": "Check with our desk",
     "body": "Founders and investors can qualify through the business they own. See what the rules ask for before you apply.",
     "prompt": "A Middle Eastern businessman in a light suit standing on a shaded terrace in Dubai Marina at golden hour, "
               "looking out over the water and towers, calm and thoughtful, shot from a slight angle"},
]

NAVY, GOLD, IVORY, INK, SLATE = (15, 30, 61), (176, 141, 87), (251, 250, 247), (17, 20, 24), (68, 80, 106)


def font(name: str, size: int):
    from PIL import ImageFont
    return ImageFont.truetype(str(FONTS / name), size)


def wrap(d, text: str, f, width: int) -> list[str]:
    lines, cur = [], ""
    for w in text.split():
        t = f"{cur} {w}".strip()
        if d.textlength(t, font=f) <= width or not cur:
            cur = t
        else:
            lines.append(cur)
            cur = w
    return lines + [cur] if cur else lines


def compose(pic: Path, idea: dict, out: Path) -> Path:
    """Picture on top (cover-cropped), ivory panel below: gold rule, serif headline, sub line, navy button, wordmark."""
    from PIL import Image, ImageDraw
    panel = 470
    img = Image.new("RGB", (W, H), IVORY)
    src = Image.open(pic).convert("RGB")
    ph = H - panel
    s = max(W / src.width, ph / src.height)
    src = src.resize((round(src.width * s), round(src.height * s)), Image.LANCZOS)
    x, y = (src.width - W) // 2, max(0, (src.height - ph) // 3)  # keep faces: crop more from the bottom than the top
    img.paste(src.crop((x, y, x + W, y + ph)), (0, 0))
    d = ImageDraw.Draw(img)
    pad, top = 72, ph + 50
    d.rectangle((pad, top, pad + 70, top + 4), fill=GOLD)
    hf = font("cormorant-garamond-latin-700-normal.woff2", 74)
    lines = wrap(d, idea["headline"], hf, W - 2 * pad)
    if len(lines) > 2:
        hf = font("cormorant-garamond-latin-700-normal.woff2", 62)
        lines = wrap(d, idea["headline"], hf, W - 2 * pad)
    yy = top + 26
    for ln in lines:
        d.text((pad, yy), ln, font=hf, fill=NAVY)
        yy += int(hf.size * 1.02)
    sf = font("inter-latin-700-normal.woff2", 30)
    for ln in wrap(d, idea["sub"], sf, W - 2 * pad):
        d.text((pad, yy + 12), ln, font=sf, fill=SLATE)
        yy += 42
    bf = font("inter-latin-800-normal.woff2", 30)
    bw, bh, by = int(d.textlength(idea["cta"], font=bf)) + 76, 78, H - 72 - 78
    d.rounded_rectangle((pad, by, pad + bw, by + bh), radius=bh // 2, fill=NAVY)
    d.text((pad + 38, by + bh // 2), idea["cta"], font=bf, fill=IVORY, anchor="lm")
    wf = font("inter-latin-800-normal.woff2", 26)
    mark = "S H O R T L I S T"
    d.text((W - pad, by + bh // 2), mark, font=wf, fill=GOLD, anchor="rm")
    img.save(out, quality=92)
    return out


def sheet(cells: dict, out: Path) -> Path:
    """Rows = ad ideas, columns = models; column heads show the model and its measured credits per picture."""
    from PIL import Image, ImageDraw
    tw, th, gap, head = 432, 540, 14, 96
    cols = list(MODELS)
    img = Image.new("RGB", (gap + len(cols) * (tw + gap), head + len(IDEAS) * (th + gap) + gap), (236, 232, 223))
    d = ImageDraw.Draw(img)
    hf, cf = font("inter-latin-800-normal.woff2", 24), font("inter-latin-700-normal.woff2", 20)
    for c, m in enumerate(cols):
        x = gap + c * (tw + gap)
        d.text((x, 18), f"{c + 1}. {MODELS[m][0]}", font=hf, fill=NAVY)
        costs = [v["credits"] for (mm, _), v in cells.items() if mm == m and v.get("credits") is not None]
        d.text((x, 54), f"~{round(sum(costs) / len(costs))} credits / picture" if costs else "credits: n/a", font=cf, fill=SLATE)
        for r, idea in enumerate(IDEAS):
            y = head + r * (th + gap)
            v = cells.get((m, idea["id"]), {})
            if v.get("ad"):
                img.paste(Image.open(v["ad"]).convert("RGB").resize((tw, th), Image.LANCZOS), (x, y))
            else:
                d.rectangle((x, y, x + tw, y + th), fill=(210, 205, 195))
                d.text((x + 20, y + th // 2), "failed: " + (v.get("error") or "not made")[:40], font=cf, fill=(150, 40, 40))
    img.save(out, quality=90)
    return out


def balance(el) -> int | None:
    try:
        s = el.subscription()
        return int(s["character_count"])
    except Exception as e:  # noqa: BLE001
        print(f"[ads] balance read failed: {type(e).__name__}")
        return None


def generate() -> dict:
    from pipeline.elevenlabs_client import ElevenLabs
    el = ElevenLabs()
    RAW.mkdir(parents=True, exist_ok=True)
    cells, spent, start = {}, 0, balance(el)
    for m, (label, ratio) in MODELS.items():
        for idea in IDEAS:
            if spent >= BUDGET:
                cells[(m, idea["id"])] = {"error": "budget stop"}
                continue
            before = balance(el)
            try:
                data, mime = el.image(idea["prompt"] + STYLE, model_id=m, aspect_ratio=ratio)
            except Exception as e:  # noqa: BLE001 - never retried (paid)
                cells[(m, idea["id"])] = {"error": str(e)[:200]}
                print(f"[ads] {m} / {idea['id']}: FAILED {str(e)[:200]}")
                continue
            after = balance(el)
            used = after - before if before is not None and after is not None else None
            spent += used or 0
            ext = "png" if "png" in (mime or "") else "jpg"
            p = RAW / f"{m}__{idea['id']}.{ext}"
            p.write_bytes(data)
            cells[(m, idea["id"])] = {"raw": str(p), "credits": used}
            print(f"[ads] {m} / {idea['id']}: ok, {used} credits (total {spent})")
    import time
    time.sleep(20)  # the balance can lag a little behind the last picture
    end = balance(el)
    if start is not None and end is not None:
        print(f"[ads] account balance moved by {end - start} credits over the whole test")
        (OUT / "total.json").write_text(json.dumps({"credits": end - start}))
    return cells


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--compose", action="store_true")
    ap.add_argument("--post", action="store_true")
    ap.add_argument("--relayout", action="store_true")
    ap.add_argument("--post-relayout", action="store_true")
    a = ap.parse_args()
    if a.post:
        return post()
    if a.relayout:
        return relayout()
    if a.post_relayout:
        return post_relayout()
    OUT.mkdir(parents=True, exist_ok=True)
    if a.compose:
        cells = {}
        for f in RAW.glob("*__*.*"):
            m, i = f.stem.split("__")
            cells[(m, i)] = {"raw": str(f), "credits": None}
    else:
        cells = generate()
    for (m, i), v in cells.items():
        if v.get("raw"):
            v["ad"] = str(compose(Path(v["raw"]), next(x for x in IDEAS if x["id"] == i), OUT / f"ad_{i}_{m}.jpg"))
    sheet(cells, OUT / "ad-test-sheet.jpg")
    summary = {f"{m}__{i}": {k: v.get(k) for k in ("credits", "error")} | {"ad": Path(v["ad"]).name if v.get("ad") else None}
               for (m, i), v in cells.items()}
    (OUT / "summary.json").write_text(json.dumps(summary, indent=1))
    total = sum(v.get("credits") or 0 for v in cells.values())
    print(f"[ads] done: {sum(1 for v in cells.values() if v.get('ad'))} ads, {total} credits measured")
    return 0


def post() -> int:
    from pipeline import discord
    summary = json.loads((OUT / "summary.json").read_text())
    base = os.environ["ADS_BASE"]
    lines = []
    for n, (m, (label, _)) in enumerate(MODELS.items(), 1):
        got = [v for k, v in summary.items() if k.startswith(m + "__")]
        cr = [v["credits"] for v in got if v.get("credits") is not None]
        links = " · ".join(f"[{i['id']}]({base}/{v['ad']})" for i in IDEAS
                           for k, v in summary.items() if k == f"{m}__{i['id']}" and v.get("ad"))
        lines.append(f"**{n}. {label}** - {'~' + str(round(sum(cr) / len(cr))) + ' credits/picture' if cr else 'cost n/a'}  {links}")
    t = OUT / "total.json"
    total = json.loads(t.read_text())["credits"] if t.exists() else sum(v.get("credits") or 0 for v in summary.values())
    discord.post(content=("🖼️ **Static ad test** - the same 3 ads on 4 picture models (columns). Headline, text and button "
                          "are drawn by us, only the photo is AI. Tell Claude the column number you like best.\n"
                          + "\n".join(lines) + f"\nTotal: {total} ElevenLabs credits."),
                 embeds=[{"title": "Ad test: 3 ideas x 4 models", "image": {"url": os.environ["SHEET_URL"]}, "color": discord.GREEN}])
    return 0


def relayout() -> int:
    """Free: the pictures already paid for, in every new layout. One sheet per layout (rows = ideas, columns = models)."""
    from PIL import Image, ImageDraw
    from pipeline import ad_layouts as L
    out = OUT / "relayout"
    out.mkdir(parents=True, exist_ok=True)
    raws = {tuple(f.stem.split("__")): f for f in RAW.glob("*__*.*")}
    models = [m for m in MODELS if any(k[0] == m for k in raws)]
    tw, th, gap, head = 432, 540, 14, 70
    only = [x.strip() for x in os.environ.get("AD_LAYOUTS", "").split(",") if x.strip()]
    lays = [x for x in L.LAYOUTS if not only or x in only]
    (out / "layouts.json").write_text(json.dumps(lays))
    for lay in lays:
        img = Image.new("RGB", (gap + len(models) * (tw + gap), head + len(IDEAS) * (th + gap) + gap), (236, 232, 223))
        d = ImageDraw.Draw(img)
        for c, m in enumerate(models):
            x = gap + c * (tw + gap)
            d.text((x, 22), f"{chr(65 + c)}. {MODELS[m][0]}", font=font("inter-latin-800-normal.woff2", 24), fill=NAVY)
            for r, idea in enumerate(IDEAS):
                f = raws.get((m, idea["id"]))
                if not f:
                    continue
                use = idea
                if lay in ("magazine", "print"):  # classical copy: italic accent, signature instead of a button
                    use = {**idea, "headline": idea["classic_headline"], "cta": idea["classic_cta"]}
                ad = L.compose(f, use, lay, out / f"{lay}_{idea['id']}_{m}.jpg")
                img.paste(Image.open(ad).resize((tw, th), Image.LANCZOS), (x, head + r * (th + gap)))
                a = L.AUDIT.get(ad.name, {})
                flag = "TEXT ON A FACE" if a.get("text_on_face") else ("NO FREE SIDE: PRINT LAYOUT USED" if a.get("layout") != lay else "")
                if flag:  # flag it on the sheet
                    yy = head + r * (th + gap)
                    d.rectangle((x, yy, x + tw, yy + 36), fill=(170, 30, 30) if a.get("text_on_face") else (150, 110, 40))
                    d.text((x + 10, yy + 6), flag, font=font("inter-latin-800-normal.woff2", 20), fill=(255, 255, 255))
        img.save(out / f"sheet-{lay}.jpg", quality=90)
    (out / "models.json").write_text(json.dumps(models))
    (out / "audit.json").write_text(json.dumps(L.AUDIT, indent=1))
    bad = [k for k, v in L.AUDIT.items() if v["text_on_face"]]
    moved = [k for k, v in L.AUDIT.items() if not k.startswith(v["layout"] + "_")]
    print(f"[ads] face audit: {len(L.AUDIT)} ads, {sum(1 for v in L.AUDIT.values() if v['faces'])} with faces, "
          f"{len(moved)} moved to the print layout {moved}, {len(bad)} still with text on a face {bad}")
    print(f"[ads] relayout: {len(raws)} pictures x {len(L.LAYOUTS)} layouts")
    return 0


def post_relayout() -> int:
    from pipeline import discord
    from pipeline import ad_layouts as L
    base = os.environ["ADS_BASE"]
    models = json.loads((OUT / "relayout" / "models.json").read_text())
    names = {"overlay": "1. Full photo, text on a navy fade", "split": "2. Photo on top, ivory panel",
             "band": "3. Full photo, name as masthead, navy block", "left": "4. Full photo, text on the left over a soft fade",
             "magazine": "5. Classical magazine ad (film look, frame, signature)", "print": "6. Classical print page (framed photo on paper)"}
    lays = json.loads((OUT / "relayout" / "layouts.json").read_text())
    audit = json.loads((OUT / "relayout" / "audit.json").read_text())
    with_faces = sum(1 for v in audit.values() if v["faces"])
    bad = sorted(k.removesuffix(".jpg") for k, v in audit.items() if v["text_on_face"])
    moved = sorted(k.removesuffix(".jpg") for k, v in audit.items() if not k.startswith(v["layout"] + "_"))
    check = (f"Face check: {with_faces} of {len(audit)} ads have people. Text covers a face in "
             + (f"{len(bad)}: {', '.join(bad)} (red on the sheet)." if bad else "none.")
             + (f" {len(moved)} photos had no free side for text, so they use the print layout (gold label)." if moved else ""))
    cols = " · ".join(f"{chr(65 + c)} = {MODELS[m][0]}" for c, m in enumerate(models))
    discord.post(content=("🖼️ **Static ads, new look** (no credits: the same photos re-laid). Website fonts, big headline, "
                          "real logo, the topic's name as a faint backdrop. One sheet per layout; columns are the picture "
                          f"models ({cols}). Tell Claude the layout number and the column you like.\n{check}\n"
                          + "\n".join(f"**{names[x]}**: {base}/sheet-{x}.jpg" for x in lays)),
                 embeds=[{"title": names[x], "image": {"url": f"{base}/sheet-{x}.jpg"}, "color": discord.GREEN} for x in lays])
    return 0


if __name__ == "__main__":
    sys.exit(main())
