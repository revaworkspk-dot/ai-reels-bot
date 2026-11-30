"""Fetch / generate the visual for each beat. Every function returns a dict of EDL shot fields or None (fallback)."""
from __future__ import annotations

import io
import re
from pathlib import Path
from urllib.parse import urlparse

import requests

from pipeline import profile
from pipeline.elevenlabs_client import ElevenLabs

UA = {"User-Agent": "ai-reels-bot/0.1 (educational shorts; contact via repository)"}
OK_LICENSES = re.compile(r"^(CC BY(-SA)? [0-9.]+|CC0|Public domain|PD)", re.I)
# Realistic editorial look; the channel's colour grade is applied by the template, not baked into the image.
STYLE = profile.load()["look"]["image_style"]
STYLE_DARK = profile.load()["look"]["image_style_dark"]


def domain(url: str) -> str:
    d = urlparse(url).netloc.lower()
    return d[4:] if d.startswith("www.") else d


# ---------- AI generations ----------
NO_DOCS = ", no passports, visas, ID cards, licences, seals, flags or government emblems in the picture"
DOC_WORDS = re.compile(r"(,?\s*(?:with |and |next to |beside |holding )?(?:a |an |the )?(?:closed |open |generic |red |blue |green )*"
                       r"(?:[A-Z][a-z]+ )?(?:passports?|visas?|id cards?|identity cards?|residence cards?|national flags?|flags?|"
                       r"official seals?|government emblems?|emblems?)\b)", re.I)


def ai_image(el: ElevenLabs, prompt: str, out: Path, dark: bool = False) -> dict:
    """AI never draws official documents (they come out with fake text and emblems) - they are removed from the prompt."""
    prompt = DOC_WORDS.sub("", prompt)
    data, mime = el.image(prompt + (STYLE_DARK if dark else STYLE) + NO_DOCS)
    out = out.with_suffix(".png" if "png" in mime else ".jpg")
    out.write_bytes(data)
    return {"src": out.name}


def ai_video(el: ElevenLabs, prompt: str, out: Path, seconds: int = 6, dark: bool = False) -> dict:
    data, _ = el.video(prompt + (STYLE_DARK if dark else STYLE), duration_secs=seconds)
    out = out.with_suffix(".mp4")
    out.write_bytes(data)
    return {"src": out.name}


# ---------- real web screenshot with highlight ----------
def screenshot(url: str, phrase: str, out: Path, browser) -> dict | None:
    page = browser.new_page(viewport={"width": 1200, "height": 1600}, device_scale_factor=1)
    try:
        page.goto(url, wait_until="domcontentloaded", timeout=30000)
        page.wait_for_timeout(2500)
        for label in ("Accept all", "Accept", "I agree", "Agree", "Got it", "OK"):
            try:
                page.get_by_role("button", name=label, exact=True).first.click(timeout=800)
                break
            except Exception:  # noqa: BLE001
                pass
        box = None
        if phrase:
            loc = page.get_by_text(phrase, exact=False).first
            try:
                loc.scroll_into_view_if_needed(timeout=4000)
                page.wait_for_timeout(400)
                box = loc.bounding_box()
            except Exception:  # noqa: BLE001
                box = None
        vw, clip_h = 1200, 760
        if box:
            top = max(0, box["y"] - clip_h * 0.35)
            png = page.screenshot(clip={"x": 0, "y": top, "width": vw, "height": clip_h})
            hl = {
                "x": round(max(0, box["x"] - 6) / vw * 100, 1),
                "y": round((box["y"] - top - 4) / clip_h * 100, 1),
                "w": round(min(100, (box["width"] + 12) / vw * 100), 1),
                "h": round((box["height"] + 8) / clip_h * 100, 1),
                "delay": 0.5,
            }
        else:
            page.evaluate("window.scrollTo(0, 0)")
            png = page.screenshot(clip={"x": 0, "y": 0, "width": vw, "height": clip_h})
            hl = None
        out = out.with_suffix(".png")
        out.write_bytes(png)
        shot = {"src": out.name, "source": domain(url)}
        if hl and hl["h"] < 60:
            shot["highlight"] = hl
        return shot
    except Exception as e:  # noqa: BLE001
        print(f"screenshot failed for {url}: {e}")
        return None
    finally:
        page.close()


# ---------- real person photo (Wikimedia Commons, license-checked) + background removal ----------
def person_photo(name: str, out: Path) -> dict | None:
    try:
        r = requests.get("https://en.wikipedia.org/w/api.php", headers=UA, timeout=20, params={
            "action": "query", "format": "json", "prop": "pageimages", "piprop": "name",
            "titles": name, "redirects": 1})
        pages = r.json()["query"]["pages"]
        fname = next(iter(pages.values())).get("pageimage")
        if not fname:
            return None
        r = requests.get("https://commons.wikimedia.org/w/api.php", headers=UA, timeout=20, params={
            "action": "query", "format": "json", "titles": f"File:{fname}", "prop": "imageinfo",
            "iiprop": "url|extmetadata", "iiurlwidth": 900})
        info = next(iter(r.json()["query"]["pages"].values()))["imageinfo"][0]
        meta = info.get("extmetadata", {})
        lic = meta.get("LicenseShortName", {}).get("value", "")
        if not OK_LICENSES.match(lic):
            print(f"{name}: image license '{lic}' not reusable, skipping")
            return None
        artist = re.sub("<[^>]+>", "", meta.get("Artist", {}).get("value", "")).strip()[:40]
        img = requests.get(info.get("thumburl") or info["url"], headers=UA, timeout=30).content
        from rembg import remove  # heavy import, only when needed
        cut = remove(img)
        out = out.with_suffix(".png")
        out.write_bytes(cut)
        credit = f"Wikimedia Commons · {lic}" + (f" · {artist}" if artist else "")
        return {"src": out.name, "source": credit}
    except Exception as e:  # noqa: BLE001
        print(f"person photo failed for {name}: {e}")
        return None
