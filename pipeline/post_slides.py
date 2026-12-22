"""Carousel slides for a Studio post (Desk, Marketing > Studio; decision 149): 1080 x 1350 JPEGs in the Shortlist look
(house brand "the leader page", decision 159: Source Serif 4 headlines, Source Sans 3 text, white paper, ink and red).

Pictures (decision 152): first the Desk's photo Library (`lib-<id>` in data/library.json, rights checked there; decision 138):
a slide's "photo" is a lib id or a few words matched against the Library. No match: a text slide (never stock), unless an
owner or manager tapped "AI pictures" for that slide in the Desk (it costs ElevenLabs credits): then `ai_maker` makes a
realistic editorial picture, kept in the shared library and named on the slide as `ai:<id>` so a remake reuses it free.
The first slide is the cover, the last one carries SAVE THIS. Free: no credits are spent.

  python pipeline/post_slides.py demo out/            # sample slides with a made-up photo, to look at the design
"""
from __future__ import annotations

import re
import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont, ImageOps

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
FONTS = ROOT / "render" / "public" / "fonts"
W, H = 1080, 1350
# House look (decision 159): "the leader page" - a red Shortlist. tab (PT Serif, white hairline, banknote guilloche),
# Source Serif headlines, Source Sans text, red kickers and numerals.
INK, PAPER, CARD, MUTED, LINE = "#121212", "#FFFFFF", "#FFFFFF", "#5C6470", "#E3E3E3"
RED, BLUE, PANEL = "#C8001E", "#2E6F8E", "#E3ECF0"
GUILLOCHE = {"tab": 78, "page": 34}  # owner, 10 Dec: halfway between the first (40 / 22) and the loud (120 / 48) setting
NAVY, GOLD = INK, RED  # older names: headline ink and the accent
PAD = 84


def font(kind: str, size: int) -> ImageFont.FreeTypeFont:
    name = {"head": "source-serif-4-latin-600-normal.woff2", "text": "source-sans-3-latin-400-normal.woff2",
            "kick": "source-sans-3-latin-700-normal.woff2", "semi": "source-sans-3-latin-600-normal.woff2", "tab": "pt-serif-latin-400-normal.woff2"}[kind]
    return ImageFont.truetype(str(FONTS / name), size)


def guilloche(size: tuple[int, int], colour: tuple[int, int, int], alpha: int, rings: int = 26, scale: float = 1.0) -> Image.Image:
    """Banknote guilloche lines (owner's pick, 10 Dec) as an RGBA layer: wavy rings around the centre."""
    import math
    w, h = size
    layer = Image.new("RGBA", size, (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    cx, cy, base = w / 2, h / 2, min(w, h) * 0.12 * scale
    step = max(w, h) * 0.022 * scale
    for k in range(rings):
        pts = []
        for i in range(0, 361, 2):
            t = math.radians(i)
            r = base + k * step + step * 1.35 * math.sin(12 * t + k * .35) + step * .6 * math.sin(5 * t)
            pts.append((cx + r * math.cos(t) * 1.6, cy + r * math.sin(t)))
        d.line(pts + [pts[0]], fill=(*colour, alpha), width=max(1, round(min(w, h) / 400)))
    return layer


def soft_edges(layer: Image.Image, fade: int) -> Image.Image:
    """Fade a texture layer out over `fade` px at its top and bottom, so it never stops on a hard line."""
    w, h = layer.size
    col = [round(255 * min(1.0, y / fade, (h - 1 - y) / fade)) for y in range(h)]
    m = Image.new("L", (1, h))
    m.putdata(col)
    a = layer.getchannel("A")
    from PIL import ImageChops
    layer.putalpha(ImageChops.multiply(a, m.resize((w, h))))
    return layer


def tab(height: int, text: str = "Shortlist.") -> Image.Image:
    """The Shortlist. tab: red box, white PT Serif name sitting low, white hairline inside, faint guilloche."""
    f = font("tab", round(height * 0.62))
    tw = f.getlength(text)
    w = round(tw + height * 0.6) if len(text) > 2 else height
    im = Image.new("RGB", (w, height), RED)
    g = guilloche((w, height), (255, 255, 255), GUILLOCHE["tab"], rings=24, scale=0.9)
    im.paste(g, (0, 0), g)
    d = ImageDraw.Draw(im)
    inset = max(3, round(height * 0.07))
    d.rectangle((inset, inset, w - 1 - inset, height - 1 - inset), outline="#FFFFFF", width=max(1, round(height / 90)))
    bbox = d.textbbox((0, 0), text, font=f)
    d.text(((w - (bbox[2] - bbox[0])) / 2 - bbox[0], height * 0.78 - bbox[3]), text, font=f, fill="#FFFFFF")
    return im


def wrap(text: str, f: ImageFont.FreeTypeFont, width: int) -> list[str]:
    lines: list[str] = []
    for para in str(text or "").split("\n"):
        line = ""
        for word in para.split():
            test = f"{line} {word}".strip()
            if f.getlength(test) <= width or not line:
                line = test
            else:
                lines.append(line)
                line = word
        if line:
            lines.append(line)
    return lines


def fit(text: str, kind: str, width: int, big: int, small: int, max_lines: int) -> tuple[ImageFont.FreeTypeFont, list[str]]:
    """The biggest size (big down to small) at which the text fits in max_lines; at the smallest, extra lines are cut."""
    for size in range(big, small - 1, -4):
        f = font(kind, size)
        lines = wrap(text, f, width)
        if len(lines) <= max_lines:
            return f, lines
    f = font(kind, small)
    return f, wrap(text, f, width)[:max_lines]


def spaced(d: ImageDraw.ImageDraw, xy: tuple[int, int], text: str, f, fill, gap: int = 4) -> None:
    """Letter-spaced small capitals (kickers)."""
    x, y = xy
    for ch in text:
        d.text((x, y), ch, font=f, fill=fill)
        x += f.getlength(ch) + gap


def arrow(d: ImageDraw.ImageDraw, x: int, y: int, fill, w: int = 34) -> None:
    """A drawn arrow (the web fonts' latin subset has no arrow glyph). x, y: its right end, vertical middle."""
    d.line((x - w, y, x, y), fill=fill, width=4)
    d.line((x - 12, y - 11, x, y), fill=fill, width=4)
    d.line((x - 12, y + 11, x, y), fill=fill, width=4)


def block(d: ImageDraw.ImageDraw, x: int, y: int, lines: list[str], f, fill, lead: float) -> int:
    step = int(f.size * lead)
    for ln in lines:
        d.text((x, y), ln, font=f, fill=fill)
        y += step
    return y


def cover_crop(img: Image.Image, w: int, h: int) -> Image.Image:
    return ImageOps.fit(ImageOps.exif_transpose(img).convert("RGB"), (w, h), Image.LANCZOS, centering=(0.5, 0.45))


def shade(img: Image.Image, top: int, strength: int = 225) -> Image.Image:
    """A dark fade from y=top to the bottom, so white words stay readable on any photo."""
    grad = Image.new("L", (1, img.height), 0)
    for y in range(img.height):
        t = max(0.0, (y - top) / max(1, img.height - top))
        grad.putpixel((0, y), int(strength * min(1.0, t * 1.3)))
    dark = Image.new("RGB", img.size, INK)
    return Image.composite(dark, img, grad.resize(img.size))


FRAME = 28  # the hairline's inset on every slide (owner, 10 Dec; red since decision 159)
FADE_TOP = 620  # where the words start on a picture slide; the white fade begins 260 px above it


def fade_to_paper(img: Image.Image, top: int, start_gap: int = 260, ramp: int = 300, most: int = 235) -> Image.Image:
    """The photo fades into white from (top - start_gap) over `ramp` px, then stays at `most`/255 white to the bottom."""
    start = max(0, top - start_gap)
    col = [0] * start + [int(min(1.0, (y - start) / ramp) * most) for y in range(start, H)]
    mask = Image.new("L", (1, H))
    mask.putdata(col)
    mask = mask.resize((W, H))
    return Image.composite(Image.new("RGB", (W, H), PAPER), img.convert("RGB"), mask)


SHARE_LINE = "Send this to someone who is choosing"


def steps_of(s: dict) -> list[str]:
    """The SAVE THIS steps: the slide's own `steps` (Claude writes them, pipeline/social_post.py), else its sentences."""
    got = [str(x).strip() for x in s.get("steps") or [] if str(x).strip()]
    if not got:
        body = str(s.get("body") or "").replace("shortlist.ae", "").strip()
        got = [x.strip(' .,"') for x in re.split(r'(?<=[.!?])["\u201d]?\s+|,\s+and\s+|;\s+', body)]
        got = [x[0].upper() + x[1:] for x in got if len(x) > 3]
    return got[:4]  # whole lines: the card wraps and sizes them, never cuts one (owner, 11 Dec)


PAD_FINE, PAD_STRONG, PAD_CELL = (212, 223, 238), (194, 209, 230), 27


def math_pad() -> Image.Image:
    """Paper for slides without a photo: the Shortlist money print (red guilloche, faint, on white) since the owner's
    22 Dec call ("change the math copy shit to our money print", decision 280); the squared paper of decision 192 is
    kept below as squared_pad() for reference."""
    im = Image.new("RGB", (W, H), PAPER)
    g = guilloche((W, H), (200, 0, 30), GUILLOCHE["page"], rings=34, scale=1.4)
    im.paste(g, (0, 0), g)
    return im


def squared_pad() -> Image.Image:
    """Squared "maths pad" paper (decision 192; replaced by the money print on 22 Dec, decision 280)."""
    im = Image.new("RGB", (W, H), PAPER)
    d = ImageDraw.Draw(im)
    for k, x in enumerate(range(0, W, PAD_CELL)):
        d.line((x, 0, x, H), fill=PAD_STRONG if k % 5 == 0 else PAD_FINE, width=1)
    for k, y in enumerate(range(0, H, PAD_CELL)):
        d.line((0, y, W, y), fill=PAD_STRONG if k % 5 == 0 else PAD_FINE, width=1)
    return im


def bookmark(d: ImageDraw.ImageDraw, x: int, y: int, w: int = 54, h: int = 76) -> None:
    d.polygon([(x, y), (x + w, y), (x + w, y + h), (x + w / 2, y + h - w * 0.45), (x, y + h)], fill=RED)


def checklist(head: str, steps: list[str]) -> Image.Image:
    im = math_pad()  # the money print, one texture per page (decision 280)
    d = ImageDraw.Draw(im)
    bookmark(d, PAD, 170)
    spaced(d, (PAD + 84, 194), "SAVE THIS", font("kick", 30), RED, 5)
    f, lines = fit(head, "head", W - 2 * PAD, 96, 62, 3)
    y = block(d, PAD, 320, lines, f, INK, 1.1) + 50
    # the steps fill the page down to the share line: the biggest type at which every step fits whole (owner, 11 Dec)
    room, n = H - 190 - y, max(1, len(steps))
    for size in range(56, 31, -2):
        ft, fn = font("text", size), font("head", int(size * 1.7))
        wrapped = [wrap(t, ft, W - 2 * PAD - 110) for t in steps]
        need = sum(max(len(tl) * int(size * 1.3), int(size * 1.7)) for tl in wrapped)
        if need + n * 56 <= room:
            break
    gap = (room - need) // n
    for k, tl in enumerate(wrapped):
        h = max(len(tl) * int(ft.size * 1.3), int(ft.size * 1.7))
        if k:
            d.line((PAD, y, W - PAD, y), fill=LINE, width=2)
        top = y + gap // 2
        d.text((PAD, top - int(fn.size * 0.12)), str(k + 1), font=fn, fill=RED)
        block(d, PAD + 110, top + (h - len(tl) * int(ft.size * 1.3)) // 2, tl, ft, INK, 1.3)
        y += h + gap
    d.text((PAD, H - 150), SHARE_LINE, font=font("text", 34), fill=MUTED)
    d.text((PAD, H - 96), "shortlist.ae", font=font("kick", 28), fill=INK)
    return im


# ---------- inside slides: one big thing per slide (owner, 11 Dec: the Economist's posts carry a figure, a chart or a
# full photo on every slide; ours were a headline and two grey lines on a half-empty page) ----------
FIGURE = re.compile(
    r"(?:AED|USD|US\$|\$|£|€)\s?\d[\d,.]*\d?\s?(?:million|billion|bn|m|k)?\b|\d[\d,.]*\s?%"
    r"|\b\d[\d,.]*\s(?:million|billion)\b"
    r"|\b\d[\d,.]*\s(?:years?|months?|weeks?|days?|hours?|steps?|documents?|visas?|shareholders?|partners?|homes?|zones?)\b", re.I)
BAR_GREY = "#B9BEC5"


def big_of(i: int, s: dict) -> dict:
    """The slide's big thing: `big` written for it ({"bars": [{"label", "value", "text"}]} or {"figure", "label"};
    pipeline/social_post.py asks Claude and checks every number against the post), else a figure its own words state,
    else the point's number (slide 2 of the post is point 1)."""
    b = s.get("big") if isinstance(s.get("big"), dict) else {}
    bars = [x for x in b.get("bars") or [] if isinstance(x, dict) and str(x.get("label") or "").strip()
            and isinstance(x.get("value"), (int, float)) and x["value"] > 0][:4]
    if len(bars) >= 2:
        return {"bars": bars}
    if str(b.get("figure") or "").strip():
        return {"figure": str(b["figure"]).strip()[:14], "label": str(b.get("label") or "").strip()[:60]}
    m = FIGURE.search(f"{s.get('headline') or ''}. {s.get('body') or ''}")
    return {"figure": m.group(0).strip()} if m else {"numeral": str(i)}


def bar_chart(d: ImageDraw.ImageDraw, y: int, bars: list[dict], room: int) -> int:
    """Horizontal bars, the largest in red, each with its label above and its value at the end. Returns the y below it."""
    most = max(x["value"] for x in bars)
    row = min(250, room // len(bars))
    fl, fv = font("text", 38), font("semi", 40)
    width = W - 2 * PAD - 190
    for x in bars:
        txt = str(x.get("text") or f"{x['value']:,g}")[:12]
        d.text((PAD, y), str(x["label"])[:40], font=fl, fill=INK)
        w = max(10, int(width * x["value"] / most))
        d.rectangle((PAD, y + 56, PAD + w, y + 56 + row - 110), fill=RED if x["value"] == most else BAR_GREY)
        d.text((PAD + w + 18, y + 56 + (row - 110 - 40) // 2 - 6), txt, font=fv, fill=INK)
        y += row
    return y


def inside(i: int, n: int, s: dict, photo: Image.Image | None) -> Image.Image:
    head, body = str(s.get("headline") or "").strip(), str(s.get("body") or "").strip()
    kick = f"{i + 1:02d} / {n:02d}"
    bottom = H - 150
    if photo is not None:
        # the photo is the big thing: it fills the slide and melts into white behind the words (decision 155); the words
        # sit at the bottom, so the picture takes all the room they leave
        f, lines = fit(head, "head", W - 2 * PAD, 88, 56, 3)
        fb = font("text", 44)
        blines = wrap(body, fb, W - 2 * PAD)[:4] if body else []
        total = 64 + int(f.size * 1.1) * len(lines) + (30 + int(fb.size * 1.36) * len(blines) if blines else 0)
        top = max(FADE_TOP - 120, bottom - total)
        im = fade_to_paper(cover_crop(photo, W, H), top - 30, start_gap=230, ramp=250, most=245)
        d = ImageDraw.Draw(im)
        d.text((PAD, top), kick, font=font("kick", 32), fill=RED)
        y = block(d, PAD, top + 64, lines, f, INK, 1.1)
        if blines:
            block(d, PAD, y + 30, blines, fb, "#3B424C", 1.36)
    else:
        im = math_pad()
        d = ImageDraw.Draw(im)
        big = big_of(i, s)
        top = PAD + 110
        d.text((PAD, top), kick, font=font("kick", 32), fill=RED)
        start = top + 80
        fb = font("text", 46)
        if big.get("bars"):  # headline, then the chart, then the words
            f, lines = fit(head, "head", W - 2 * PAD, 84, 56, 3)
            blines = wrap(body, fb, W - 2 * PAD)[:3] if body else []
            words = int(fb.size * 1.36) * len(blines) + (40 if blines else 0)
            y = block(d, PAD, start, lines, f, INK, 1.1) + 28
            d.rectangle((PAD, y, PAD + 200, y + 5), fill=RED)
            y = bar_chart(d, y + 50, big["bars"], bottom - words - y - 50)
            if blines:
                block(d, PAD, bottom - words + 40, blines, fb, "#3B424C", 1.36)
        else:  # the figure (or the point's number) large in red, then the headline and the words; centred as one block
            text = big.get("figure") or big["numeral"]
            size = 400 if "numeral" in big else next((z for z in range(300, 119, -10) if font("head", z).getlength(text) <= W - 2 * PAD), 120)
            fg = font("head", size)
            label = big.get("label") or ""
            f, lines = fit(head, "head", W - 2 * PAD, 92, 56, 4)
            blines = wrap(body, fb, W - 2 * PAD) if body else []
            fig_h = int(size * 1.02)
            fixed = fig_h + (56 if label else 0) + 50 + int(f.size * 1.1) * len(lines)
            blines = blines[:max(0, (bottom - start - fixed - 36) // int(fb.size * 1.36))]
            total = fixed + (36 + int(fb.size * 1.36) * len(blines) if blines else 0)
            y = start + max(0, (bottom - start - total) // 2)
            d.text((PAD - int(size * 0.04), y - int(size * 0.22)), text, font=fg, fill=RED)
            y += fig_h
            if label:
                spaced(d, (PAD, y), label.upper(), font("kick", 30), MUTED, 4)
                y += 56
            d.rectangle((PAD, y + 8, PAD + 200, y + 13), fill=RED)
            y = block(d, PAD, y + 50, lines, f, INK, 1.1)
            if blines:
                block(d, PAD, y + 36, blines, fb, "#3B424C", 1.36)
    d.line((PAD, H - 110, W - PAD, H - 110), fill=LINE, width=2)
    d.text((PAD, H - 88), "shortlist.ae", font=font("kick", 28), fill=INK)
    if n > 1:
        arrow(d, W - PAD, H - 88 + 16, RED)
    return im


def slide(i: int, n: int, s: dict, photo: Image.Image | None, credit: str = "") -> Image.Image:
    head, body = str(s.get("headline") or "").strip(), str(s.get("body") or "").strip()
    last = i == n - 1 and n > 1
    if i == 0:  # the cover: the full tab hangs from the top edge
        if photo is not None:
            im = fade_to_paper(cover_crop(photo, W, H), 760, start_gap=300, ramp=320, most=250)
        else:
            im = Image.new("RGB", (W, H), PAPER)
            g = soft_edges(guilloche((W, 760), (200, 0, 30), GUILLOCHE["page"], rings=30), 200)
            im.paste(g, (0, 0), g)
        d = ImageDraw.Draw(im)
        f, lines = fit(head, "head", W - 2 * PAD, 104, 64, 4)
        y = H - 170 - int(f.size * 1.08) * len(lines) - (60 if body else 0)
        d.text((PAD, y - 58), str(s.get("kicker") or "Shortlist briefing"), font=font("kick", 32), fill=RED)
        y = block(d, PAD, y, lines, f, INK, 1.08)
        if body:
            d.text((PAD, y + 14), wrap(body, font("text", 34), W - 2 * PAD)[0], font=font("text", 34), fill=MUTED)
        if n > 1:
            fk = font("kick", 28)
            d.text((W - PAD - 52 - fk.getlength("Swipe"), H - 96), "Swipe", font=fk, fill=RED)
            arrow(d, W - PAD, H - 96 + 18, RED)
        t = tab(118)
        im.paste(t, (PAD, 0))
    elif last:  # the SAVE THIS card: a numbered checklist people save (decision 157)
        im = checklist(head, steps_of(s))
        photo = None
    else:
        im = inside(i, n, s, photo)
    d = ImageDraw.Draw(im)
    if credit and photo is not None:
        fc = font("text", 22)
        txt = credit[:80]
        y = 46
        d.text((W - 48 - fc.getlength(txt), y), txt, font=fc, fill="#F4F5F7", stroke_width=2, stroke_fill="#3B424C")  # readable on any sky
    d.rectangle((FRAME, FRAME, W - 1 - FRAME, H - 1 - FRAME), outline=RED, width=2)  # brand hairline (decisions 156, 159)
    if i == 0:
        im.paste(tab(118), (PAD, 0))  # the tab sits over the hairline
    elif not last:
        im.paste(tab(96, "S."), (PAD, 0))
    return im


# ---------- pictures from the Library ----------
AI_CREDIT = "AI picture"  # said on the slide, like a photo credit: an AI picture is never passed off as a photo
def library_photos(want: str, limit: int = 3) -> list[dict]:
    """Library photos for a slide, best first: an exact lib id (or `ai:<id>`, an AI picture made for a slide before), else
    the best matches for the words (Library photos only)."""
    from pipeline import shared_library as SL
    want = str(want or "").strip()
    if not want:
        return []
    if want.lower().startswith("ai:"):
        aid = want[3:].strip()
        return [a for a in SL.load() if a.get("kind") == "image" and a.get("id") == aid][:1]
    if want.startswith("lib-"):
        return [a for a in SL.load() if a.get("kind") == "photo" and a.get("id") == want][:1]
    return [a for a in SL.find("photo", want, limit=8) if str(a.get("id", "")).startswith("lib-")][:limit]


def library_photo(want: str) -> dict | None:
    hits = library_photos(want, 1)
    return hits[0] if hits else None


def _open(p: Path | None) -> Image.Image | None:
    if not p:
        return None
    try:
        im = Image.open(p)
        im.load()
        return im
    except Exception as e:  # noqa: BLE001
        print(f"photo unreadable ({str(e)[:80]}), text slide instead")
        return None


def make(order: dict, out: Path, fetch=None, ai_maker=None, report: list | None = None, fits=None) -> list[Path]:
    """All slides of one post as JPEGs in out/. fetch(asset, path) -> local file (defaults to the Library's R2 copy).
    fits(path, slide) -> bool: does a photo found by words really fit the slide (Claude looks; free)? An exact id is trusted.
    order["ai"]: slide numbers (1-based) an owner approved AI pictures for; ai_maker(slide, path) -> (file, id) or None.
    report (filled when given): one {"n", "source": lib-id | "ai" | "text", "want", "id"?} per slide, for the Desk."""
    from concurrent.futures import ThreadPoolExecutor
    from pipeline import shared_library as SL
    fetch = fetch or SL.fetch
    slides = [s for s in order.get("slides") or [] if (s.get("headline") or s.get("body"))][:10]
    if len(slides) < 2:
        raise ValueError("a carousel needs at least 2 slides")
    ai_ok = {int(n) for n in order.get("ai") or [] if str(n).isdigit()}
    out.mkdir(parents=True, exist_ok=True)

    def look(i: int) -> list[tuple[dict, Path]]:
        """The Library photos that fit slide i, best first (Claude's checks run for all slides at once)."""
        s = slides[i]
        if i == len(slides) - 1:  # the SAVE THIS card is type only (decision 157): no photo search, no checks
            return []
        want = str(s.get("photo") or "")
        exact = want.startswith("lib-") or want.lower().startswith("ai:")
        got = []
        for k, asset in enumerate(library_photos(want or (order.get("title") if i == 0 else ""))):
            p = fetch(asset, out / f"photo-{i + 1}-{k}")
            if not p:
                continue
            if not exact and fits and not fits(p, s):
                print(f"slide {i + 1}: {asset['id']} does not fit")
                continue
            got.append((asset, p))
            if exact or len(got) == 2:  # one spare in case an earlier slide takes the first
                break
        return got

    with ThreadPoolExecutor(max_workers=6) as pool:
        found = list(pool.map(look, range(len(slides))))
    used: set[str] = set()
    pictures: list = [None] * len(slides)
    entries = []
    for i, s in enumerate(slides):  # in slide order, so the same photo is not used twice by word match
        want = str(s.get("photo") or "")
        exact = want.startswith("lib-") or want.lower().startswith("ai:")
        entry = {"n": i + 1, "source": "text", "want": want[:120]}
        for asset, p in found[i]:
            if asset["id"] in used and not exact:
                continue
            photo = _open(p)
            if photo is None:
                continue
            used.add(asset["id"])
            if asset.get("kind") == "image":
                entry.update(source="ai", id=asset["id"])
                pictures[i] = (photo, AI_CREDIT)
            else:
                entry["source"] = asset["id"]
                pictures[i] = (photo, str(asset.get("credit") or "") if asset.get("rights") not in ("own", "owned", "bought") else "")
            break
        entries.append(entry)

    def ai(i: int):
        try:
            return ai_maker(slides[i], out / f"ai-{i + 1}")
        except Exception as e:  # noqa: BLE001 - never retried here: a paid call is not repeated blindly
            print(f"slide {i + 1}: AI picture failed ({type(e).__name__})")
            return None
    todo = [i for i in range(len(slides)) if pictures[i] is None and i + 1 in ai_ok] if ai_maker else []
    with ThreadPoolExecutor(max_workers=4) as pool:
        for i, got in zip(todo, pool.map(ai, todo)):
            photo = _open(got[0]) if got else None
            if photo is not None:
                entries[i].update(source="ai", id=got[1] or "")
                pictures[i] = (photo, AI_CREDIT)

    files = []
    for i, s in enumerate(slides):
        print(f"slide {i + 1}: {entries[i]['source']}")
        if report is not None:
            report.append(entries[i])
        photo, credit = pictures[i] or (None, "")
        f = out / f"slide-{i + 1}.jpg"
        slide(i, len(slides), s, photo, credit).save(f, "JPEG", quality=95, subsampling=0, optimize=True, progressive=True)  # full colour detail: crisp letter edges (owner, 10 Dec)
        files.append(f)
    return files


def demo(out: Path) -> list[Path]:
    """Sample slides with a made-up 'photo' (a gradient), to check the design locally."""
    pic = Image.linear_gradient("L").resize((1600, 1200)).convert("RGB")
    pic = ImageOps.colorize(pic.convert("L"), "#2b3f5c", "#d8c7a4")
    order = {"title": "Sample", "slides": [
        {"headline": "Three costs nobody mentions when you set up in Dubai", "body": "From our desk", "photo": "x"},
        {"headline": "The licence renewal", "body": "It comes back every year, and the fee is rarely the same as the first one.", "photo": "x"},
        {"headline": "Corporate tax starts above the threshold", "body": "Profit under AED 375,000 is taxed at zero. Above it, the rate is 9%."},
        {"headline": "Visas are per person", "body": "Each partner and each employee needs one. Budget for the medical and the Emirates ID too."},
        {"headline": "What a will costs to register", "body": "DIFC registration fees for the two common wills.",
         "big": {"bars": [{"label": "Full will", "value": 10000, "text": "AED 10,000"}, {"label": "Property will", "value": 7500, "text": "AED 7,500"}]}},
        {"headline": "Choose the bank first", "body": "Then the zone. A bank that will not open the account decides more than the licence does."}]}
    return _demo(order, pic, out)


def _demo(order: dict, pic: Image.Image, out: Path) -> list[Path]:
    out.mkdir(parents=True, exist_ok=True)
    files = []
    for i, s in enumerate(order["slides"]):
        f = out / f"slide-{i + 1}.jpg"
        slide(i, len(order["slides"]), s, pic if s.get("photo") else None, "Sample credit").save(f, "JPEG", quality=90)
        files.append(f)
    return files


if __name__ == "__main__":
    if len(sys.argv) >= 3 and sys.argv[1] == "demo":
        for p in demo(Path(sys.argv[2])):
            print(p)
    else:
        print(__doc__)
