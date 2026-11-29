"""Extract a website's brand palette + fonts (HTML, linked CSS, CSS variables, theme-color, screenshot dominant colours)."""
import collections, re, sys, urllib.parse
import requests

url = sys.argv[1]
UA = {"User-Agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/131 Safari/537.36"}
html = requests.get(url, headers=UA, timeout=30).text
css = html
for href in re.findall(r'<link[^>]+href="([^"]+\.css[^"]*)"', html)[:12]:
    try:
        css += requests.get(urllib.parse.urljoin(url, href), headers=UA, timeout=20).text
    except Exception:
        pass
hexes = collections.Counter(h.lower() for h in re.findall(r"#[0-9a-fA-F]{6}\b", css))
rgbs = collections.Counter(re.findall(r"rgba?\(\s*\d+\s*,\s*\d+\s*,\s*\d+", css))
print("theme-color:", re.findall(r'name="theme-color" content="([^"]+)"', html))
print("css variables:", sorted(set(re.findall(r"(--[\w-]*(?:color|primary|secondary|accent|brand|bg|background)[\w-]*)\s*:\s*([^;]+);", css)))[:40])
print("top hex:", hexes.most_common(25))
print("top rgb:", rgbs.most_common(10))
print("fonts:", collections.Counter(f.strip().strip("'\"") for f in re.findall(r"font-family\s*:\s*([^;}{]+)", css)).most_common(10))
print("google fonts:", re.findall(r"fonts.googleapis.com/css2?\?family=([^\"'&]+)", html))
try:
    from playwright.sync_api import sync_playwright
    from PIL import Image
    with sync_playwright() as pw:
        b = pw.chromium.launch(); p = b.new_page(viewport={"width": 1280, "height": 2400}); p.goto(url, wait_until="networkidle", timeout=45000)
        p.wait_for_timeout(2500); p.screenshot(path="brand.png", full_page=False); b.close()
    im = Image.open("brand.png").convert("RGB").quantize(colors=10).convert("RGB")
    cols = sorted(im.getcolors(1_000_000), reverse=True)[:10]
    print("screenshot dominant:", [("#%02x%02x%02x" % c, round(n * 100 / sum(x for x, _ in cols), 1)) for n, c in cols])
except Exception as e:
    print("screenshot step failed:", e)
