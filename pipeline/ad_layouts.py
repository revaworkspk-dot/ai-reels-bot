"""Static ad layouts for Shortlist in the house brand "the leader page" (decision 179, owner 11 Dec 2026; was Bodoni
Moda + Hanken Grotesk in navy and gold): Source Serif 4 headlines, Source Sans 3 text, white paper, ink, red #C8001E as
the one accent, and the red Shortlist. tab hanging from the top edge (brand/shortlist/brand.json). Big readable
headline, and the entity the ad is about as a faint typographic backdrop (our own lettering of the name, never the
entity's logo - decision 136).

  overlay - full photo, ink fade at the bottom, white headline, red button, backdrop word over the photo
  split   - photo on top, white panel below with the backdrop word in pale grey behind an ink headline
  band    - full photo with the backdrop word as a masthead, headline in a solid ink block
  left    - full photo, a soft ink fade from the left edge, text in the left column (owner's ask, 9 Dec)
  magazine - classical print ad: film-graded full photo, red hairline frame, spaced-capitals kicker, headline with
             one accented word, a short paragraph and a signature block (S. icon, site, WhatsApp) instead of a button
  print    - classical print page: the photo framed on white paper, kicker, headline and copy set below it
  clear    - photo on top, solid white panel below: red kicker, big flush-left ink headline, sub, red WhatsApp button
Classical ideas also carry: kicker, body, and *word* in the headline for the accent - red on paper, a red rule under
the word on a photo (owner, 9 Dec: "like an ad someone made in Photoshop, classical, real and grounded").

compose(photo, idea, layout, out) -> out. idea: headline, sub, cta, backdrop (the entity name, may be "").
"""
from __future__ import annotations

from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
FONTS = ROOT / "render" / "public" / "fonts"
LOGOS = ROOT / "brand" / "shortlist" / "logo"
W, H = 1080, 1350  # 4:5 feed ad
PAD = 76
LAYOUTS = ("overlay", "split", "band", "left", "magazine", "print", "clear")  # + "cutout" (needs a cut-out building, ad_make.py)

INK, RED, PAPER, MUTED, LINE, WHITE = (18, 18, 18), (200, 0, 30), (255, 255, 255), (92, 100, 112), (227, 227, 227), (255, 255, 255)
FAINT = (240, 240, 240)  # the backdrop word on paper
NAVY = INK  # older name, still used by ad_make.py


def font(kind: str, size: int):
    from PIL import ImageFont
    name = {"head": "source-serif-4-latin-600-normal.woff2", "back": "source-serif-4-latin-600-normal.woff2",
            "kick": "source-sans-3-latin-700-normal.woff2", "text": "source-sans-3-latin-400-normal.woff2",
            "btn": "source-sans-3-latin-700-normal.woff2"}[kind]
    return ImageFont.truetype(str(FONTS / name), size)


def wrap(d, text: str, f, width: int) -> list[str]:
    lines, cur = [], ""
    for w in text.split(" "):  # plain spaces only: a non-breaking space keeps "AED 15,000" on one line
        if not w:
            continue
        t = f"{cur} {w}".strip(" ")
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


# ---------- faces: crops keep them whole, text never sits on them (owner, 9 Dec) ----------
MODEL = ROOT / "brand" / "models" / "face_detection_yunet_2023mar.onnx"  # YuNet (MIT), OpenCV's face detector
_CTX: dict = {}  # per compose(): faces in the photo, faces in the crop, text boxes drawn


def detect_faces(photo) -> list[tuple[int, int, int, int]]:
    """Faces in the photo as (x, y, w, h), grown to the whole head (hair, chin). [] when OpenCV is missing."""
    try:
        import cv2
        import numpy as np
    except ImportError:
        print("[ads] face check skipped: opencv-python-headless not installed")
        return []
    im = cv2.cvtColor(np.array(photo.convert("RGB")), cv2.COLOR_RGB2BGR)
    h, w = im.shape[:2]
    det = cv2.FaceDetectorYN.create(str(MODEL), "", (w, h), 0.6)
    _, found = det.detect(im)
    out = []
    for r in [] if found is None else found:
        x, y, fw, fh = (float(v) for v in r[:4])
        out.append((int(x - fw * 0.3), int(y - fh * 0.45), int(fw * 1.6), int(fh * 1.8)))
    return out


def cover(src, w: int, h: int, bias: float = 0.35, prefer: str = ""):
    """Scale-to-fill crop. With faces known (compose), the window keeps the most heads whole (a cut head counts
    against it), puts them near the top with headroom, and with prefer="right" leans them to the right half
    (text goes left). Without faces, bias < 0.5 keeps more of the top. Records the faces' place in the crop."""
    from PIL import Image
    s = max(w / src.width, h / src.height)
    sw, sh = round(src.width * s), round(src.height * s)
    big = src.resize((sw, sh), Image.LANCZOS)
    x, y = (sw - w) // 2, int((sh - h) * bias)
    faces = [(fx * s, fy * s, fw * s, fh * s) for fx, fy, fw, fh in _CTX.get("faces", [])]

    def score(ox: float, oy: float) -> float:
        sc = 0.0
        for fx, fy, fw, fh in faces:
            inside = fx >= ox and fx + fw <= ox + w and fy >= oy and fy + fh <= oy + h
            cut = not inside and fx < ox + w and fx + fw > ox and fy < oy + h and fy + fh > oy
            sc += 1000 * inside - 600 * cut
            if inside:
                cx, cy = (fx + fw / 2 - ox) / w, (fy + fh / 2 - oy) / h
                sc -= 200 * abs(cy - 0.3)  # heads in the upper third
                if prefer == "right":
                    sc += 150 * cx
        return sc
    if faces:
        xs = range(0, sw - w + 1, max(1, (sw - w) // 40)) if sw > w else [0]
        ys = range(0, sh - h + 1, max(1, (sh - h) // 40)) if sh > h else [0]
        x, y = max(((ox, oy) for ox in xs for oy in ys), key=lambda p: score(*p))
    _CTX["crop_faces"] = [(int(fx - x), int(fy - y), int(fw), int(fh)) for fx, fy, fw, fh in faces]
    return big.crop((x, y, x + w, y + h))


def faces_in(rect, offset=(0, 0)) -> bool:
    """Does any face in the current crop (placed at offset on the ad) touch rect (x0, y0, x1, y1)?"""
    ox, oy = offset
    return any(fx + ox < rect[2] and fx + ox + fw > rect[0] and fy + oy < rect[3] and fy + oy + fh > rect[1]
               for fx, fy, fw, fh in _CTX.get("crop_faces", []))


def text_at(rect, offset=(0, 0)):
    """Record a text area for the audit (any face under it is reported)."""
    _CTX.setdefault("text", []).append((rect, offset))


def gradient(w: int, h: int, color, a0: int, a1: int, ease: float = 1.6):
    from PIL import Image
    col = Image.new("RGBA", (1, h))
    col.putdata([color + (int(a0 + (a1 - a0) * (y / max(1, h - 1)) ** ease),) for y in range(h)])
    return col.resize((w, h))


TAB_W = 250


def tab(img, x: int, width: int = TAB_W) -> None:
    """The red Shortlist. tab hanging from the top edge, left aligned to the text column (brand rule: never floated,
    never recoloured). It counts as text for the face check."""
    from PIL import Image
    im = Image.open(LOGOS / "shortlist-tab-600.png").convert("RGBA")
    im = im.resize((width, round(im.height * width / im.width)), Image.LANCZOS)
    img.alpha_composite(im, (x, 0))
    text_at((x, 0, x + width, im.height))


def icon(size: int):
    """The S. icon, for a sign-off too small for the tab."""
    from PIL import Image
    return Image.open(LOGOS / "shortlist-icon-192.png").convert("RGBA").resize((size, size), Image.LANCZOS)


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
    d = ImageDraw.Draw(img)
    top = H - PAD - 84 - 44 - _text_block(d, 0, 0, idea, W - 2 * PAD, None, None, draw=False)
    fade = H - top + 420  # starts well above the backdrop word, solid behind the headline
    img.alpha_composite(gradient(W, fade, INK, 0, 238, 0.7), (0, H - fade))
    tab(img, PAD)
    backdrop(img, idea.get("backdrop", "").upper(), (PAD - 8, top - 250, W - PAD + 8, top - 30), (255, 255, 255), 70)
    d = ImageDraw.Draw(img)
    # measure the block, then place it so the button sits PAD from the bottom
    block = _text_block(d, 0, 0, idea, W - 2 * PAD, None, None, draw=False)
    y = H - PAD - 84 - 44 - block
    _text_block(d, PAD, y, idea, W - 2 * PAD, WHITE, (232, 232, 232))
    button(d, PAD, H - PAD - 84, idea["cta"], RED, WHITE)
    text_at((PAD, y - 20, W - PAD, H - PAD))
    return img


def split(photo, idea: dict):
    from PIL import ImageDraw
    ph = 690
    img = cover(photo, W, ph).convert("RGBA")
    from PIL import Image
    canvas = Image.new("RGBA", (W, H), PAPER + (255,))
    canvas.alpha_composite(img, (0, 0))
    backdrop(canvas, idea.get("backdrop", "").upper(), (PAD - 10, ph + 20, W + 260, H - 40), FAINT, 255)
    tab(canvas, PAD)
    d = ImageDraw.Draw(canvas)
    d.rectangle((PAD, ph + 58, PAD + 80, ph + 63), fill=RED)
    _text_block(d, PAD, ph + 90, idea, W - 2 * PAD, INK, MUTED, max_lines=2, start=96)
    by = H - PAD - 84
    button(d, PAD, by, idea["cta"], RED, WHITE)
    d.text((W - PAD, by + 42), "shortlist.ae", font=font("kick", 26), fill=INK, anchor="rm")
    return canvas


def band(photo, idea: dict):
    from PIL import ImageDraw
    img = cover(photo, W, H).convert("RGBA")
    img.alpha_composite(gradient(W, 420, INK, 170, 0, 1.0), (0, 0))
    backdrop(img, idea.get("backdrop", "").upper(), (PAD - 8, 130, W - PAD + 8, 380), (255, 255, 255), 120)
    tab(img, PAD - 20)
    d = ImageDraw.Draw(img)
    bw = W - 2 * PAD + 40
    hf, lines = fit_head(d, idea["headline"], bw - 2 * 56, start=100)
    bh = 86 + _text_block(d, 0, 0, idea, bw - 112, None, None, draw=False, hf=hf, lines=lines) + 40 + 84 + 56
    x0, y0 = PAD - 20, H - PAD + 20 - bh
    d.rectangle((x0, y0, x0 + bw, y0 + bh), fill=INK + (242,))
    text_at((x0, y0, x0 + bw, y0 + bh))
    d.rectangle((x0 + 56, y0 + 56, x0 + 56 + 80, y0 + 61), fill=RED)
    y = _text_block(d, x0 + 56, y0 + 86, idea, bw - 112, WHITE, (226, 226, 226), hf=hf, lines=lines)
    button(d, x0 + 56, y + 40, idea["cta"], RED, WHITE)
    d.text((x0 + bw - 56, y + 40 + 42), "shortlist.ae", font=font("kick", 26), fill=WHITE, anchor="rm")
    return img


def left(photo, idea: dict):
    """Full-page photo; a soft ink fade from one edge (strong behind the text, gone before the other edge). The text
    goes on the left, or on the right when a face would be under it."""
    from PIL import Image, ImageDraw
    img = cover(photo, W, H, bias=0.3, prefer="right").convert("RGBA")
    col = int(W * 0.52)  # text column
    d = ImageDraw.Draw(img)
    hf, lines = fit_head(d, idea["headline"], col, start=96, low=60, max_lines=4)
    block = _text_block(d, 0, 0, idea, col, None, None, draw=False, hf=hf, lines=lines)
    y = max(420, (H - block - 44 - 84) // 2 + 80)
    right = faces_in((PAD, y - 60, PAD + col, y + block + 140)) and not faces_in((W - PAD - col, y - 60, W - PAD, y + block + 140))
    tx = W - PAD - col if right else PAD
    solid, end, peak = int(W * 0.50), int(W * 0.92), 215

    def alpha(x: int) -> int:
        x = W - 1 - x if right else x
        if x <= solid:
            return peak
        t = min(1.0, (x - solid) / (end - solid))
        return int(peak * (1 - t * t * (3 - 2 * t)))  # smoothstep: no visible edge
    row = Image.new("RGBA", (W, 1))
    row.putdata([INK + (alpha(x),) for x in range(W)])
    img.alpha_composite(row.resize((W, H)), (0, 0))
    backdrop(img, idea.get("backdrop", "").upper(), (tx - 6, max(190, y - 300), tx + col + 60, y - 60), (255, 255, 255), 40)
    tab(img, tx)
    d = ImageDraw.Draw(img)
    d.rectangle((tx, y - 34, tx + 80, y - 29), fill=RED)
    y2 = _text_block(d, tx, y, idea, col, WHITE, (236, 236, 236), hf=hf, lines=lines)
    button(d, tx, y2 + 44, idea["cta"], RED, WHITE)
    text_at((tx, y - 40, tx + col, y2 + 130))
    return img


# ---------- classical (magazine / print) ----------
SIGN = "shortlist.ae  ·  WhatsApp +971 50 566 3645"


def film(photo, strength: float = 1.0):
    """Make a clean digital/AI picture read as photographed: warm muted grade, lifted blacks, soft vignette, grain."""
    from PIL import Image, ImageChops, ImageEnhance, ImageFilter
    im = photo.convert("RGB")
    im = ImageEnhance.Color(im).enhance(1 - 0.16 * strength)
    im = ImageEnhance.Contrast(im).enhance(1 - 0.08 * strength)
    r, g, b = im.split()
    r = r.point(lambda v: min(255, int(v * 1.03 + 6 * strength)))
    g = g.point(lambda v: min(255, int(v * 1.0 + 4 * strength)))
    b = b.point(lambda v: min(255, int(v * 0.93 + 8 * strength)))  # lifted, warm blacks
    im = Image.merge("RGB", (r, g, b))
    w, h = im.size
    vig = Image.radial_gradient("L").resize((w, h)).point(lambda v: int(min(255, v * 1.25) * 0.42 * strength))
    im = Image.composite(Image.new("RGB", (w, h), (20, 16, 12)), im, vig)
    noise = Image.effect_noise((w // 2, h // 2), 34).resize((w, h)).filter(ImageFilter.GaussianBlur(0.6))
    grain = Image.merge("RGB", (noise, noise, noise))
    return ImageChops.overlay(im, Image.blend(Image.new("RGB", (w, h), (128, 128, 128)), grain, 0.22 * strength))


def tracked(d, xy, text: str, f, fill, track: float = 0.22, anchor_right: bool = False) -> int:
    """Spaced capitals (letter-spacing), the classical kicker. Returns the width."""
    sp = f.size * track
    width = int(sum(d.textlength(c, font=f) for c in text) + sp * (len(text) - 1))
    x, y = xy
    if anchor_right:
        x -= width
    for c in text:
        d.text((x, y), c, font=f, fill=fill)
        x += d.textlength(c, font=f) + sp
    return width


def rich_lines(d, text: str, size: int, width: int):
    """Headline words with *accented* words, wrapped: [[(word, font, accented), ...], ...]."""
    fn = font("head", size)
    words, ital = [], False
    for w in text.split():
        start, end = w.startswith("*"), w.endswith("*") or w.endswith("*?") or w.endswith("*.")
        ital = ital or start
        words.append((w.replace("*", ""), fn, ital))
        if end:
            ital = False
    sp = d.textlength(" ", font=fn)
    lines, cur, cw = [], [], 0.0
    for w, f, hot in words:
        ww = d.textlength(w, font=f)
        if cur and cw + sp + ww > width:
            lines.append(cur)
            cur, cw = [], 0.0
        cw += (sp if cur else 0) + ww
        cur.append((w, f, hot))
    return lines + [cur] if cur else lines


def fit_rich(d, text: str, width: int, start: int, low: int, max_lines: int):
    size = start
    while True:
        lines = rich_lines(d, text, size, width)
        if len(lines) <= max_lines or size <= low:
            return size, lines
        size -= 4


def classic_block(d, x: int, y: int, idea: dict, width: int, ink, soft, accent, start: int, max_lines: int = 3,
                  draw: bool = True, on_photo: bool = False) -> int:
    """Kicker, headline (one accented word: red on paper, a red rule under it on a photo), short paragraph. Returns
    the y under it."""
    kf = font("kick", 25)
    if idea.get("kicker"):
        if draw:
            tracked(d, (x, y), idea["kicker"].upper(), kf, accent)
        y += 62
    size, lines = fit_rich(d, idea["headline"], width, start, 60, max_lines)
    fn = font("head", size)
    asc, desc = fn.getmetrics()
    sp = d.textlength(" ", font=fn)
    for k, ln in enumerate(lines):
        if draw:
            xx = x
            for w, f, hot in ln:
                d.text((xx, y), w, font=f, fill=RED if hot and not on_photo else ink)
                if hot and on_photo:
                    d.rectangle((xx, y + asc + 2, xx + d.textlength(w, font=f), y + asc + 2 + max(4, size // 18)), fill=RED)
                xx += d.textlength(w, font=f) + sp
        y += int((asc + desc) * 0.86) if k < len(lines) - 1 else asc + desc
    body = idea.get("body") or idea.get("sub")
    if body:
        bf = font("text", 33)
        y += 26
        for ln in wrap(d, body, bf, width):
            if draw:
                d.text((x, y), ln, font=bf, fill=soft)
            y += 47
    return y


def signature(img, d, x0: int, x1: int, y: int, ink, rule, light: bool, cta: str = ""):
    """Thin rule, then the S. icon left and site + WhatsApp right (the classical ad's sign-off, no button)."""
    d.line((x0, y, x1, y), fill=rule, width=2)
    lg = icon(56)
    img.alpha_composite(lg, (x0, y + 30))
    sf = font("kick", 22)
    tracked(d, (x1, y + 30 + lg.height // 2 - 12), SIGN.upper(), sf, ink, track=0.12, anchor_right=True)
    if cta:  # spaced capitals with a short rule under them (the fonts have no arrow glyph)
        cf = font("kick", 24)
        cw = tracked(d, (x1, y - 58), cta.upper(), cf, ink, track=0.16, anchor_right=True)
        d.line((x1 - cw, y - 22, x1 - cw + 56, y - 22), fill=ink, width=2)


def magazine(photo, idea: dict):
    from PIL import Image, ImageDraw
    img = film(cover(photo, W, H, bias=0.3, prefer="right")).convert("RGBA")
    d = ImageDraw.Draw(img)
    col = int(W * 0.56)
    block = classic_block(d, 0, 0, idea, col, None, None, None, start=100, draw=False)
    y = max(150, H - 250 - block)
    zone = lambda x0: (x0, y - 10, x0 + col, H - 190)  # noqa: E731
    right = faces_in(zone(PAD + 10)) and not faces_in(zone(W - PAD - 10 - col))
    x = W - PAD - 10 - col if right else PAD + 10
    shade = Image.new("RGBA", (W, 1))
    end = int(W * 0.95)
    shade.putdata([(12, 14, 20, int(175 * max(0.0, 1 - (W - 1 - i if right else i) / end))) for i in range(W)])  # no visible edge
    img.alpha_composite(shade.resize((W, H)), (0, 0))
    bottom = Image.new("RGBA", (1, 360))
    bottom.putdata([(12, 14, 20, int(170 * (v / 359) ** 1.4)) for v in range(360)])
    img.alpha_composite(bottom.resize((W, 360)), (0, H - 360))
    d = ImageDraw.Draw(img)
    m = 28
    d.rectangle((m, m, W - m, H - m), outline=RED + (255,), width=2)  # the brand's red hairline frame; the tab sits over it
    tab(img, x)
    d = ImageDraw.Draw(img)
    classic_block(d, x, y, idea, col, WHITE, (236, 236, 236), WHITE, start=100, on_photo=True)
    text_at(zone(x))
    signature(img, d, PAD + 10, W - PAD - 10, H - 160, (236, 236, 236), (236, 236, 236, 150), True, idea.get("cta", ""))
    text_at((PAD + 10, H - 220, W - PAD - 10, H - 60))
    return img


def paper(w: int, h: int):
    from PIL import Image
    return Image.new("RGBA", (w, h), PAPER + (255,))  # pages are white (house brand)


def print_page(photo, idea: dict):
    from PIL import ImageDraw
    from PIL import Image
    img = paper(W, H)
    m, ph = 64, 600
    probe = ImageDraw.Draw(Image.new("RGB", (8, 8)))
    while ph > 500 and idea.get("cta") and classic_block(probe, 0, m + ph + 52, idea, W - 2 * m, 0, 0, 0, start=84,
                                                          max_lines=2, draw=False) >= H - 130 - 76:
        ph -= 20  # a smaller photo before dropping the call to action
    pic = film(cover(photo, W - 2 * m, ph, bias=0.3), 0.85).convert("RGBA")
    img.alpha_composite(pic, (m, m))
    d = ImageDraw.Draw(img)
    d.rectangle((28, 28, W - 28, H - 28), outline=RED + (255,), width=2)  # the brand's red hairline frame
    tab(img, m)
    d = ImageDraw.Draw(img)
    if idea.get("credit"):  # photo credit as the licence asks, small under the frame
        d.text((W - m + 12, m + ph + 22), idea["credit"], font=font("text", 17), fill=(120, 124, 135), anchor="ra")
    x = m
    under = classic_block(d, x, m + ph + 52, idea, W - 2 * m, INK, MUTED, RED, start=84, max_lines=2)
    text_at((m, m + ph + 40, W - m, H - 40), offset=(m, m))
    room = under < H - 130 - 76  # the call to action only when it does not crowd the copy
    signature(img, d, m, W - m, H - 130, INK, LINE + (255,), False, idea.get("cta", "") if room else "")
    return img


def cutout_page(cut, idea: dict):
    """Classical print page with a real building cut out (background removed) standing on the white paper, the
    entity's name huge and faint behind it, a soft shadow at its base; kicker, headline, copy and signature below.
    cut: RGBA cut-out of the building (owner, 9 Dec: "cut out just the building and use it")."""
    from PIL import Image, ImageDraw, ImageFilter
    img = paper(W, H)
    m, top_h = 64, 640
    probe = ImageDraw.Draw(Image.new("RGB", (8, 8)))
    while top_h > 520 and classic_block(probe, 0, m + top_h + 40, idea, W - 2 * m, 0, 0, 0, start=84, max_lines=2,
                                        draw=False) >= H - 130 - 76:
        top_h -= 20
    backdrop(img, idea.get("backdrop", "").upper(), (m - 10, m + 60, W - m + 10, m + 60 + int(top_h * 0.62)), FAINT, 255, anchor="mm")
    rgb = film(cut.convert("RGB"), 0.7)
    rgb.putalpha(cut.getchannel("A"))
    box_w, box_h = W - 2 * m - 40, top_h - 40
    s = min(box_w / rgb.width, box_h / rgb.height)
    b = rgb.resize((max(1, int(rgb.width * s)), max(1, int(rgb.height * s))), Image.LANCZOS)
    ground = m + top_h
    bx, by = (W - b.width) // 2, ground - b.height
    shadow = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    ImageDraw.Draw(shadow).ellipse((bx + b.width * 0.08, ground - 16, bx + b.width * 0.92, ground + 16), fill=(40, 32, 20, 90))
    img.alpha_composite(shadow.filter(ImageFilter.GaussianBlur(12)))
    img.alpha_composite(b, (bx, by))
    d = ImageDraw.Draw(img)
    if idea.get("credit"):
        d.text((W - m, ground + 14), idea["credit"], font=font("text", 17), fill=(120, 124, 135), anchor="ra")
    under = classic_block(d, m, ground + 46, idea, W - 2 * m, INK, MUTED, RED, start=84, max_lines=2)
    room = under < H - 130 - 76
    d.rectangle((28, 28, W - 28, H - 28), outline=RED + (255,), width=2)
    tab(img, m)
    d = ImageDraw.Draw(img)
    signature(img, d, m, W - m, H - 130, INK, LINE + (255,), False, idea.get("cta", "") if room else "")
    return img


def clear(photo, idea: dict):
    """Readable panel (owner, 22 Dec: "text left aligned and clearly readable"): the photo fills the top, a solid white
    panel below holds a red kicker, a large ink headline, a dark sub line and a red WhatsApp button, all set flush left
    on one column. No text ever sits on the photo, so nothing fights the picture for contrast."""
    from PIL import Image, ImageDraw
    img = paper(W, H)
    m = PAD
    probe = ImageDraw.Draw(Image.new("RGB", (8, 8)))
    width = W - 2 * m
    hf, lines = fit_head(probe, idea["headline"], width, start=88, low=64, max_lines=3)
    asc, desc = hf.getmetrics()
    head_h = int((asc + desc) * 0.92) * (len(lines) - 1) + asc + desc
    sf = font("text", 44)
    sub = wrap(probe, idea.get("sub", ""), sf, width) if idea.get("sub") else []
    kick = idea.get("kicker", "")
    panel = 64 + (52 if kick else 0) + head_h + (24 + 58 * len(sub) if sub else 0) + 48 + 96 + 70 + 56
    ph = max(520, H - panel)
    pic = film(cover(photo, W, ph, bias=0.35), 0.6).convert("RGBA")
    img.alpha_composite(pic, (0, 0))
    d = ImageDraw.Draw(img)
    d.rectangle((0, ph, W, ph + 8), fill=RED)  # red rule where the photo meets the page
    tab(img, m)
    d = ImageDraw.Draw(img)
    if idea.get("credit"):
        cf = font("text", 17)
        cw = d.textlength(idea["credit"], font=cf)
        d.rectangle((W - m - cw - 12, ph - 34, W - m + 6, ph - 8), fill=(0, 0, 0, 120))
        d.text((W - m, ph - 30), idea["credit"], font=cf, fill=(235, 235, 235), anchor="ra")
    y = ph + 64
    if kick:
        tracked(d, (m, y), kick.upper(), font("kick", 26), RED, track=0.16)
        y += 52
    for k, ln in enumerate(lines):
        d.text((m, y), ln, font=hf, fill=INK)
        y += int((asc + desc) * 0.92) if k < len(lines) - 1 else asc + desc
    if sub:
        y += 24
        for ln in sub:
            d.text((m, y), ln, font=sf, fill=(40, 40, 40))
            y += 58
    y = max(y + 48, H - 96 - 56 - 70)
    bw = button(d, m, y, idea.get("cta", ""), RED, WHITE, h=96)
    text_at((m, ph, W - m, H - 40))
    sf2 = font("kick", 24)
    d.text((m, y + 96 + 28), SIGN, font=sf2, fill=MUTED)
    return img


def compose(photo_path: Path, idea: dict, layout: str, out: Path) -> Path | None:
    """Render one ad. If text would still cover a face (the photo has no free side for it), no ad is made (owner,
    9 Dec: no substitute ads) and None is returned. AUDIT[out.name] records faces, any text on a face, and skips."""
    from PIL import Image
    if layout == "cutout":  # a background-free building: no faces, no crop
        cutout_page(Image.open(photo_path).convert("RGBA"), idea).convert("RGB").save(out, quality=92)
        AUDIT[out.name] = {"faces": 0, "text_on_face": 0, "skipped": False}
        return out
    photo = Image.open(photo_path).convert("RGB")
    draw = {"overlay": overlay, "split": split, "band": band, "left": left, "magazine": magazine, "print": print_page, "clear": clear}

    def render(lay: str):
        _CTX.clear()
        _CTX["faces"] = faces
        im = draw[lay](photo, idea)
        return im, sum(1 for rect, off in _CTX.get("text", []) if faces_in(rect, off))
    faces = detect_faces(photo)
    img, hits = render(layout)
    AUDIT[out.name] = {"faces": len(faces), "text_on_face": 0, "skipped": bool(hits)}
    if hits:
        return None
    img.convert("RGB").save(out, quality=92)
    return out


AUDIT: dict = {}
