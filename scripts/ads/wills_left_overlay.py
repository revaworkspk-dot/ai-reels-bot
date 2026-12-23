"""Wills ad: AI picture full-bleed, white text on the dark left side over a soft gradient (no box)."""
import sys
from pathlib import Path
sys.path.insert(0, "/home/user/ai-reels-bot")
from PIL import Image, ImageDraw
from pipeline import ad_layouts as L

W, H = 1080, 1350
src, out = Path(sys.argv[1]), Path(sys.argv[2])
img = L.cover(Image.open(src).convert("RGB"), W, H) if hasattr(L, "cover") else Image.open(src).convert("RGB").resize((W, H))
img = img.convert("RGBA")
# left-to-right shadow that merges into the picture: strong on the left, gone by ~62%
grad = Image.new("L", (W, 1))
for x in range(W):
    t = x / W
    a = 238 if t < 0.36 else max(0, int(238 * (1 - (t - 0.36) / 0.24) ** 1.5)) if t < 0.60 else 0
    grad.putpixel((x, 0), a)
shade = Image.new("RGBA", (W, H), (12, 12, 14, 255)); shade.putalpha(grad.resize((W, H)))
img = Image.alpha_composite(img, shade)
d = ImageDraw.Draw(img)
X, col = 70, 470
L.tab(img, X)
y = 300
L.tracked(d, (X, y), "FOR DUBAI PROPERTY OWNERS", L.font("kick", 20), (230, 60, 75))
y += 60
hf = L.font("head", 80)
for line in ["Register", "your DIFC"]:
    d.text((X, y), line, font=hf, fill=(255, 255, 255)); y += 88
d.text((X, y), "WILL.", font=L.font("head", 140), fill=(255, 255, 255)); y += 185
d.line((X, y, X + 120, y), fill=(200, 0, 30), width=5); y += 40
sf = L.font("text", 30)
for line in ["Property Will  AED 12,500", "Full Will  AED 15,000"]:
    d.text((X, y), line, font=L.font("btn", 34), fill=(255, 255, 255)); y += 50
y += 14
for line in ["DIFC fee included.", "Free changes for 3 years."]:
    d.text((X, y), line, font=sf, fill=(225, 225, 225)); y += 42
y += 40
bw, bh = 380, 80
d.rounded_rectangle((X, y, X + bw, y + bh), radius=42, fill=(200, 0, 30))
d.text((X + bw // 2, y + bh // 2), "Message us on WhatsApp", font=L.font("btn", 28), fill=(255, 255, 255), anchor="mm")
d.text((X, H - 70), "shortlist.ae  ·  WhatsApp +971 50 566 3645", font=L.font("btn", 24), fill=(210, 210, 210))
img.convert("RGB").save(out, quality=94)
print(out)
