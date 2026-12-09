"""Static ad layouts for Shortlist (owner, 9 Dec 2026): website fonts (Bodoni Moda headlines, Hanken Grotesk text),
big readable headline, the real Shortlist logo, and the entity the ad is about as a faint typographic backdrop
(our own lettering of the name, never the entity's logo - decision 136).

  overlay - full photo, navy fade at the bottom, white headline, gold button, backdrop word over the photo
  split   - photo on top, ivory panel below with the backdrop word in sand behind a navy headline
  band    - full photo with the backdrop word as a masthead, headline in a solid navy block
  left    - full photo, a soft navy fade from the left edge, text in the left column (owner's ask, 9 Dec)

compose(photo, idea, layout, out) -> out. idea: headline, sub, cta, backdrop (the entity name, may be "").
"""
from __future__ import annotations

from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
FONTS = ROOT / "render" / "public" / "fonts"
LOGOS = ROOT / "brand" / "shortlist" / "ads"
W, H = 1080, 1350  # 4:5 feed ad
PAD = 76
LAYOUTS = ("overlay", "split", "band", "left")

NAVY, NAVY2, GOLD, GOLD_L, IVORY, SAND, INK = (15, 30, 61), (27, 45, 85), (176, 141, 87), (217, 190, 140), (251, 250, 247), (236, 232, 223), (34, 48, 77)


def font(kind: str, size: int):
    from PIL import ImageFont
    name = {"head": "bodoni-moda-latin-700-normal.woff2", "back": "bodoni-moda-latin-600-normal.woff2",
            "text": "hanken-grotesk-latin-500-normal.woff2", "btn": "hanken-grotesk-latin-700-normal.woff2"}[kind]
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


def fit_head(d, text: str, width: int, start: int = 112, low: int = 72, max_lines: int = 3):
    size = start
    while True:
        f = font("head", size)
        lines = wrap(d, text, f, width)
        if (len(lines) <= max_lines and all(d.textlength(x, font=f) <= width for x in lines)) or size <= low:
            return f, lines
        size -= 4


def cover(src, w: int, h: int, bias: float = 0.35):
    """Scale-to-fill crop; bias < 0.5 keeps more of the top (faces) than the bottom."""
    from PIL import Image
    s = max(w / src.width, h / src.height)
    src = src.resize((round(src.width * s), round(src.height * s)), Image.LANCZOS)
    x, y = (src.width - w) // 2, int((src.height - h) * bias)
    return src.crop((x, y, x + w, y + h))


def gradient(w: int, h: int, color, a0: int, a1: int, ease: float = 1.6):
    from PIL import Image
    col = Image.new("RGBA", (1, h))
    col.putdata([color + (int(a0 + (a1 - a0) * (y / max(1, h - 1)) ** ease),) for y in range(h)])
    return col.resize((w, h))


def logo(white: bool, width: int):
    from PIL import Image
    im = Image.open(LOGOS / ("logo-white.png" if white else "logo-navy.png")).convert("RGBA")
    return im.resize((width, round(im.height * width / im.width)), Image.LANCZOS)


def backdrop(img, word: str, box: tuple[int, int, int, int], color, alpha: int, anchor: str = "lm"):
    """The entity name, huge and faint, sized to the box width (may bleed off the edge)."""
    from PIL import Image, ImageDraw
    if not word:
        return
    x0, y0, x1, y1 = box
    layer = Image.new("RGBA", img.size, (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    size = 400
    while size > 60 and d.textlength(word, font=font("back", size)) > (x1 - x0):
        size -= 10
    f = font("back", min(size, int((y1 - y0) * 1.25)))
    d.text((x0 if anchor[0] == "l" else (x0 + x1) // 2, (y0 + y1) // 2), word, font=f, fill=color + (alpha,), anchor=anchor)
    img.alpha_composite(layer)


def button(d, x: int, y: int, text: str, bg, fg, h: int = 84) -> int:
    f = font("btn", 32)
    w = int(d.textlength(text, font=f)) + 84
    d.rounded_rectangle((x, y, x + w, y + h), radius=h // 2, fill=bg)
    d.text((x + w // 2, y + h // 2 + 1), text, font=f, fill=fg, anchor="mm")
    return w


def _text_block(d, x: int, y: int, idea: dict, width: int, head_col, sub_col, max_lines: int = 3, draw: bool = True,
                hf=None, lines=None, start: int = 112) -> int:
    """Headline + sub line from y; returns the y under the block. draw=False only measures."""
    if hf is None:
        hf, lines = fit_head(d, idea["headline"], width, start=start, max_lines=max_lines)
    asc, desc = hf.getmetrics()
    for k, ln in enumerate(lines):
        if draw:
            d.text((x, y), ln, font=hf, fill=head_col)
        y += int((asc + desc) * 0.86) if k < len(lines) - 1 else asc + desc
    if idea.get("sub"):
        sf = font("text", 38)
        y += 22
        for ln in wrap(d, idea["sub"], sf, width):
            if draw:
                d.text((x, y), ln, font=sf, fill=sub_col)
            y += 50
    return y


def overlay(photo, idea: dict):
    from PIL import ImageDraw
    img = cover(photo, W, H).convert("RGBA")
    img.alpha_composite(gradient(W, 260, NAVY, 150, 0, 1.0), (0, 0))  # top: keeps the white logo readable
    d = ImageDraw.Draw(img)
    top = H - PAD - 84 - 44 - _text_block(d, 0, 0, idea, W - 2 * PAD, None, None, draw=False)
    fade = H - top + 420  # starts well above the backdrop word, solid behind the headline
    img.alpha_composite(gradient(W, fade, NAVY, 0, 238, 0.7), (0, H - fade))
    img.alpha_composite(logo(True, 250), (PAD, 64))
    backdrop(img, idea.get("backdrop", "").upper(), (PAD - 8, top - 250, W - PAD + 8, top - 30), (255, 255, 255), 70)
    d = ImageDraw.Draw(img)
    # measure the block, then place it so the button sits PAD from the bottom
    block = _text_block(d, 0, 0, idea, W - 2 * PAD, None, None, draw=False)
    y = H - PAD - 84 - 44 - block
    _text_block(d, PAD, y, idea, W - 2 * PAD, (255, 255, 255), (232, 228, 218))
    button(d, PAD, H - PAD - 84, idea["cta"], GOLD_L, NAVY)
    return img


def split(photo, idea: dict):
    from PIL import ImageDraw
    ph = 690
    img = cover(photo, W, ph).convert("RGBA")
    from PIL import Image
    canvas = Image.new("RGBA", (W, H), IVORY + (255,))
    canvas.alpha_composite(img, (0, 0))
    backdrop(canvas, idea.get("backdrop", "").upper(), (PAD - 10, ph + 20, W + 260, H - 40), SAND, 255)
    d = ImageDraw.Draw(canvas)
    d.rectangle((PAD, ph + 58, PAD + 80, ph + 63), fill=GOLD)
    _text_block(d, PAD, ph + 90, idea, W - 2 * PAD, NAVY, INK, max_lines=2, start=96)
    by = H - PAD - 84
    button(d, PAD, by, idea["cta"], NAVY, IVORY)
    lg = logo(False, 210)
    canvas.alpha_composite(lg, (W - PAD - lg.width, by + (84 - lg.height) // 2))
    return canvas


def band(photo, idea: dict):
    from PIL import ImageDraw
    img = cover(photo, W, H).convert("RGBA")
    img.alpha_composite(gradient(W, 380, NAVY, 170, 0, 1.0), (0, 0))
    backdrop(img, idea.get("backdrop", "").upper(), (PAD - 8, 40, W - PAD + 8, 300), (255, 255, 255), 120)
    d = ImageDraw.Draw(img)
    bw = W - 2 * PAD + 40
    hf, lines = fit_head(d, idea["headline"], bw - 2 * 56, start=100)
    bh = 86 + _text_block(d, 0, 0, idea, bw - 112, None, None, draw=False, hf=hf, lines=lines) + 40 + 84 + 56
    x0, y0 = PAD - 20, H - PAD + 20 - bh
    d.rectangle((x0, y0, x0 + bw, y0 + bh), fill=NAVY + (242,))
    d.rectangle((x0 + 56, y0 + 56, x0 + 56 + 80, y0 + 61), fill=GOLD_L)
    y = _text_block(d, x0 + 56, y0 + 86, idea, bw - 112, (255, 255, 255), (226, 222, 212), hf=hf, lines=lines)
    button(d, x0 + 56, y + 40, idea["cta"], GOLD_L, NAVY)
    lg = logo(True, 190)
    img.alpha_composite(lg, (x0 + bw - 56 - lg.width, y + 40 + (84 - lg.height) // 2))
    return img


def left(photo, idea: dict):
    """Full-page photo; a soft navy fade from the left edge (strong behind the text, gone before the right edge)."""
    from PIL import Image, ImageDraw
    img = cover(photo, W, H, bias=0.3).convert("RGBA")
    solid, end, peak = int(W * 0.50), int(W * 0.92), 215

    def alpha(x: int) -> int:
        if x <= solid:
            return peak
        t = min(1.0, (x - solid) / (end - solid))
        return int(peak * (1 - t * t * (3 - 2 * t)))  # smoothstep: no visible edge
    row = Image.new("RGBA", (W, 1))
    row.putdata([NAVY + (alpha(x),) for x in range(W)])
    img.alpha_composite(row.resize((W, H)), (0, 0))
    col = int(W * 0.52)  # text column
    d = ImageDraw.Draw(img)
    hf, lines = fit_head(d, idea["headline"], col, start=96, low=60, max_lines=4)
    block = _text_block(d, 0, 0, idea, col, None, None, draw=False, hf=hf, lines=lines)
    y = max(420, (H - block - 44 - 84) // 2 + 80)
    backdrop(img, idea.get("backdrop", "").upper(), (PAD - 6, max(190, y - 300), PAD + col + 60, y - 60), (255, 255, 255), 40)
    img.alpha_composite(logo(True, 240), (PAD, 72))
    d = ImageDraw.Draw(img)
    d.rectangle((PAD, y - 34, PAD + 80, y - 29), fill=GOLD_L)
    y = _text_block(d, PAD, y, idea, col, (255, 255, 255), (236, 232, 222), hf=hf, lines=lines)
    button(d, PAD, y + 44, idea["cta"], GOLD_L, NAVY)
    return img


def compose(photo_path: Path, idea: dict, layout: str, out: Path) -> Path:
    from PIL import Image
    photo = Image.open(photo_path).convert("RGB")
    img = {"overlay": overlay, "split": split, "band": band, "left": left}[layout](photo, idea)
    img.convert("RGB").save(out, quality=92)
    return out
