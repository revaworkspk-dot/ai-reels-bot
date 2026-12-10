"""Vector Shortlist. logo (owner, 10 Dec 2026: "a sharper logo"; decision 159).

Builds the red tab and the S. icon as true vectors: PT Serif letters turned into outlines (shaped with HarfBuzz, so
kerning is right), the white hairline and the banknote guilloche as exact paths, clipped to the box. Same proportions
as `pipeline/post_slides.tab()`. Writes SVG, PDF and PNGs to brand/shortlist/logo/ and the texture SVGs to brand/shortlist/texture/.
  pip install fonttools brotli uharfbuzz cairosvg && python scripts/logo_svg.py
"""
from __future__ import annotations

import io
import math
import sys
from pathlib import Path

import cairosvg
import uharfbuzz as hb
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.ttLib import TTFont

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
from pipeline.post_slides import GUILLOCHE, RED  # noqa: E402

FONT = ROOT / "render" / "public" / "fonts" / "pt-serif-latin-400-normal.woff2"
OUT = ROOT / "brand" / "shortlist" / "logo"


def load():
    tt = TTFont(str(FONT))
    buf = io.BytesIO()
    tt.flavor = None
    tt.save(buf)
    data = buf.getvalue()
    return TTFont(io.BytesIO(data)), hb.Font(hb.Face(hb.Blob(data)))


def text_path(text: str, size: float, tt: TTFont, hbfont) -> tuple[str, float, float, float]:
    """SVG path of `text` at `size` px with its baseline at y=0; returns (d, ink_left, ink_right, advance)."""
    upem = tt["head"].unitsPerEm
    buf = hb.Buffer()
    buf.add_str(text)
    buf.guess_segment_properties()
    hb.shape(hbfont, buf, {"kern": True, "liga": True})
    gs, order = tt.getGlyphSet(), tt.getGlyphOrder()
    s = size / upem
    pen = SVGPathPen(gs)
    x, xmin, xmax = 0.0, math.inf, -math.inf
    glyf = tt["glyf"] if "glyf" in tt else None
    for info, pos in zip(buf.glyph_infos, buf.glyph_positions):
        name = order[info.codepoint]
        tp = TransformPen(pen, (s, 0, 0, -s, x + pos.x_offset * s, -pos.y_offset * s))
        gs[name].draw(tp)
        if glyf is not None and hasattr(glyf[name], "xMin") and glyf[name].numberOfContours:
            xmin = min(xmin, x + glyf[name].xMin * s)
            xmax = max(xmax, x + glyf[name].xMax * s)
        x += pos.x_advance * s
    return pen.getCommands(), xmin, xmax, x


def guilloche_paths(w: float, h: float, rings: int = 24, scale: float = 0.9) -> str:
    cx, cy, base, step = w / 2, h / 2, min(w, h) * 0.12 * scale, max(w, h) * 0.022 * scale
    out = []
    for k in range(rings):
        pts = []
        for i in range(0, 360):
            t = math.radians(i)
            r = base + k * step + step * 1.35 * math.sin(12 * t + k * .35) + step * .6 * math.sin(5 * t)
            pts.append(f"{cx + r * math.cos(t) * 1.6:.2f},{cy + r * math.sin(t):.2f}")
        out.append("M" + " L".join(pts) + "Z")
    return " ".join(out)


def svg(text: str, h: float = 300, texture: bool = True, hairline: bool = True) -> str:
    tt, hbfont = load()
    size = h * 0.62
    d, xmin, xmax, _ = text_path(text, size, tt, hbfont)
    ink = xmax - xmin
    w = round(ink + h * 0.6, 2) if len(text) > 2 else h
    dx = (w - ink) / 2 - xmin
    base = h * 0.78
    inset, hair = h * 0.07, max(1.0, h / 90)
    alpha = GUILLOCHE["tab"] / 255
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w} {h}" width="{w}" height="{h}">'
            f'<title>Shortlist.</title><defs><clipPath id="c"><rect width="{w}" height="{h}"/></clipPath></defs>'
            f'<rect width="{w}" height="{h}" fill="{RED}"/>'
            + (f'<path clip-path="url(#c)" d="{guilloche_paths(w, h)}" fill="none" stroke="#fff" stroke-opacity="{alpha:.3f}" stroke-width="{h / 300:.3f}"/>' if texture else "")
            + (f'<rect x="{inset + hair / 2:.2f}" y="{inset + hair / 2:.2f}" width="{w - 2 * inset - hair:.2f}" height="{h - 2 * inset - hair:.2f}" fill="none" stroke="#fff" stroke-width="{hair:.2f}"/>' if hairline else "")
            + f'<path transform="translate({dx:.2f} {base:.2f})" d="{d}" fill="#fff"/></svg>')


def texture(colour: str, alpha: float, w: int = 1200, h: int = 800) -> str:
    """The banknote guilloche alone, on a transparent ground, for web and print backgrounds."""
    return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w} {h}" preserveAspectRatio="xMidYMid slice">'
            f'<path d="{guilloche_paths(w, h, rings=30, scale=1.0)}" fill="none" stroke="{colour}" stroke-opacity="{alpha:.3f}" stroke-width="1"/></svg>')


def main() -> int:
    OUT.mkdir(parents=True, exist_ok=True)
    tex = OUT.parent / "texture"
    tex.mkdir(exist_ok=True)
    (tex / "guilloche-red-on-white.svg").write_text(texture(RED, GUILLOCHE["page"] / 255))
    (tex / "guilloche-white-on-red.svg").write_text(texture("#FFFFFF", GUILLOCHE["tab"] / 255))
    files = {"shortlist-tab": svg("Shortlist."), "shortlist-icon": svg("S."),
             "shortlist-icon-small": svg("S.", texture=False)}  # 16-48 px: the texture turns to noise, so none
    for name, doc in files.items():
        (OUT / f"{name}.svg").write_text(doc)
        cairosvg.svg2pdf(bytestring=doc.encode(), write_to=str(OUT / f"{name}.pdf"))
    for wpx in (600, 1200, 2400):
        cairosvg.svg2png(bytestring=files["shortlist-tab"].encode(), write_to=str(OUT / f"shortlist-tab-{wpx}.png"), output_width=wpx)
    for px in (16, 32, 48, 180, 512, 1024):
        cairosvg.svg2png(bytestring=files["shortlist-icon" if px > 48 else "shortlist-icon-small"].encode(), write_to=str(OUT / f"shortlist-icon-{px}.png"), output_width=px, output_height=px)
    print(sorted(p.name for p in OUT.iterdir()))
    return 0


if __name__ == "__main__":
    sys.exit(main())
