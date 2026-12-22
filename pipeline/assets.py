"""Fetch / generate the visual for each beat. Every function returns a dict of EDL shot fields or None (fallback)."""
from __future__ import annotations

import io
import os
import re
from pathlib import Path
from urllib.parse import urlparse

import requests

from pipeline import profile
from pipeline.elevenlabs_client import IMAGE_CREDITS, ElevenLabs

UA = {"User-Agent": "ai-reels-bot/0.1 (educational shorts; contact via repository)"}
OK_LICENSES = re.compile(r"^(CC BY(-SA)? [0-9.]+|CC0|Public domain|PD)", re.I)
# Realistic editorial look; the channel's colour grade is applied by the template, not baked into the image.
STYLE = profile.load()["look"]["image_style"]
STYLE_DARK = profile.load()["look"]["image_style_dark"]
# Speaker badge on (decision 282): the founder's photo card sits top-left all reel, so pictures keep that corner calm.
SPEAKER_ROOM = (" Composition: keep the top-left third of the frame calm and uncluttered - plain background only there (sky, wall,"
                " soft blur), no faces, people, text, signs or key objects in that corner; put the subject in the centre or right.")
if ((profile.load()["look"].get("speaker") or {}).get("enabled") and (profile.load()["look"].get("speaker") or {}).get("photo")):
    STYLE, STYLE_DARK = STYLE + SPEAKER_ROOM, STYLE_DARK + SPEAKER_ROOM


def domain(url: str) -> str:
    d = urlparse(url).netloc.lower()
    return d[4:] if d.startswith("www.") else d


# ---------- AI generations ----------
_REUSED_THIS_REEL: set[str] = set()


def upright(path: Path) -> bool:
    """A reel picture is never landscape (owner, 11 Dec). The model is asked for 9:16, but a reference picture can pull
    it to the reference's shape: a wide result is cut to an upright 9:16 from its middle. True if it was cut."""
    from PIL import Image
    try:
        im = Image.open(path)
        w, h = im.size
        if w <= h:
            return False
        nw = int(h * 9 / 16)
        im.crop(((w - nw) // 2, 0, (w - nw) // 2 + nw, h)).save(path)
        print(f"AI picture came back landscape ({w}x{h}) - cut to an upright {nw}x{h}")
        return True
    except Exception as e:  # noqa: BLE001 - leave the picture as it is
        print(f"upright check failed: {str(e)[:100]}")
        return False


def ai_image(el: ElevenLabs, prompt: str, out: Path, dark: bool = False, line: str = "", reuse: bool = True,
             refs: list | None = None) -> dict:
    """AI picture. With `line` (a reel shot): first reuse a picture this channel already paid for, if Claude agrees it
    fits the line (shared library, decision 119) - returns credits 0; else generate and add it to the library."""
    from pipeline import shared_library as SL
    if line and reuse and not refs:  # a 🔁 Redo wants a NEW picture: no reuse, but it is still added; a reference asks for a new one
        for rec in SL.find("image", f"{prompt} {line}"):
            if rec["id"] in _REUSED_THIS_REEL:  # one process = one reel: never the same picture twice in it (decision 183)
                continue
            p = SL.fetch(rec, out)
            if not p:
                continue
            try:
                from pipeline import vision
                ok, what = vision.check_reuse(p, line, rec.get("text", ""))
            except Exception as e:  # noqa: BLE001 - no check, no reuse (never show an unchecked picture)
                print(f"reuse check unavailable: {str(e)[:120]}")
                ok, what = False, ""
            print(f"library image {rec['id']} for '{line[:50]}': {'REUSED' if ok else 'no'} - {what}")
            if ok:
                _REUSED_THIS_REEL.add(rec["id"])
                SL.mark_used(rec)
                return {"src": p.name, "credits": 0, "reused": rec["id"]}
            p.unlink(missing_ok=True)
    base, cost, what = out, 0, ""
    for attempt in (1, 2):  # owner 2026-12-07: Claude looks at each AI picture; ONE paid retry if it is faulty
        data, mime = el.image(prompt + (STYLE_DARK if dark else STYLE), **({"refs": refs} if refs else {}))
        cost += IMAGE_CREDITS
        from pipeline import images
        out = images.write(data, base.with_suffix(".png" if "png" in mime else ".jpg"))  # Google's WebP -> .jpg / .png (15 Dec)
        upright(out)
        if not line or attempt == 2 or os.environ.get("IMAGE_CHECK", "1") == "0":
            break
        try:
            from pipeline import vision
            ok, what = vision.check_ai_image(out, prompt, line)
        except Exception as e:  # noqa: BLE001 - checker down: keep the picture
            print(f"AI picture check unavailable ({str(e)[:120]}) -> keep")
            break
        print(f"AI picture check '{line[:50]}': {'OK' if ok else 'FAULTY - one new attempt'} - {what}")
        if ok:
            break
    if line:  # owner, 10 Dec: describe it fully, so later posts and reels can find and reuse it
        SL.add("image", out, f"{prompt} | for: {line}" + (f" | shows: {what}" if what else ""))
    return {"src": out.name, "credits": cost}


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
            from pipeline.real_assets import highlight_mode
            mode = highlight_mode(png, hl)
            if mode:
                shot["highlight"] = {**hl, **({"mode": mode} if mode != "marker" else {})}
        return shot
    except Exception as e:  # noqa: BLE001
        print(f"screenshot failed for {url}: {e}")
        return None
    finally:
        page.close()


# ---------- real person photo (Wikimedia Commons, license-checked) + background removal ----------
def _image_bytes(urls: list, tries: int = 3) -> bytes | None:
    """First URL that really returns an image. Wikimedia answers a rate limit or a refused thumbnail width with an
    HTML page, which used to reach rembg as 'cannot identify image file' and turned a real portrait into an AI
    picture (Medici reel, Giovanni di Bicci, 12 Dec). Retries with a short wait, then tries the next URL."""
    import time
    for url in [u for u in urls if u]:
        for i in range(tries):
            try:
                r = requests.get(url, headers=UA, timeout=30)
                if r.ok and r.headers.get("content-type", "").startswith("image/"):
                    return r.content
                print(f"  image fetch {r.status_code} {r.headers.get('content-type', '')[:30]} - {url[:90]}")
            except requests.RequestException as e:
                print(f"  image fetch error {e} - {url[:90]}")
            time.sleep(2 * (i + 1))
    return None


def _commons_portrait(fname: str) -> tuple[bytes | None, str]:
    """A Commons file under a free licence: (image bytes, credit) or (None, why)."""
    r = requests.get("https://commons.wikimedia.org/w/api.php", headers=UA, timeout=20, params={
        "action": "query", "format": "json", "titles": f"File:{fname}", "prop": "imageinfo",
        "iiprop": "url|extmetadata", "iiurlwidth": 900})
    info = next(iter(r.json()["query"]["pages"].values()))["imageinfo"][0]
    meta = info.get("extmetadata", {})
    lic = meta.get("LicenseShortName", {}).get("value", "")
    if not OK_LICENSES.match(lic):
        return None, f"licence '{lic}' not reusable"
    artist = re.sub("<[^>]+>", "", meta.get("Artist", {}).get("value", "")).strip()[:40]
    img = _image_bytes([info.get("thumburl"), info["url"]])
    if not img:
        return None, "Commons sent no image (rate limit or thumbnail size refused)"
    return img, f"Wikimedia Commons · {lic}" + (f" · {artist}" if artist else "")


def _wiki_title(name: str, role: str) -> str:
    """The Wikipedia article for this person: a search with the role finds the right one among namesakes
    ('Mustafa Kamal' is many people); the title must contain every word of the name, else the name as given."""
    r = requests.get("https://en.wikipedia.org/w/api.php", headers=UA, timeout=20, params={
        "action": "query", "format": "json", "list": "search", "srsearch": f"{name} {role}".strip(), "srlimit": 3})
    hits = [h["title"] for h in r.json().get("query", {}).get("search", [])]
    words = [w.lower() for w in re.findall(r"[A-Za-z]+", name) if len(w) > 1]
    return next((t for t in hits if all(w in t.lower() for w in words)), name)


# agencies and stock libraries sell their photos: never taken (a takedown would hit the channel)
PAID_PHOTO = re.compile(r"getty|gettyimages|reuters|apimages|ap\.org|afp\.com|shutterstock|alamy|istock|dreamstime|"
                        r"depositphotos|123rf|bigstock|adobestock|stock\.adobe|pond5|epa\.eu|newscom", re.I)


def _web_portrait(name: str, role: str, out: Path, line: str = "") -> tuple[bytes | None, str]:
    """A public figure's photo from the open web (owner, 20 Dec: "attempt having their real photo from any source and
    credit it subtly"): Brave image search for name + role; the result's page or title must carry the name, agency and
    stock photos are skipped, and Claude checks that it is a clear photo of one real person fitting the name before use."""
    from pipeline import real_assets as R
    from pipeline import vision
    words = [w.lower() for w in re.findall(r"[A-Za-z]+", name) if len(w) > 1]
    for it in R.brave_images(f"{name} {role}".strip(), 20)[:12]:
        where = f"{it.get('page', '')} {it.get('title', '')}".lower()
        if PAID_PHOTO.search(it["img"]) or PAID_PHOTO.search(it.get("page", "")) or not all(w in where for w in words):
            continue
        img = _image_bytes([it["img"]], tries=1)
        if not img or len(img) < 15_000:
            continue
        tmp = out.with_name(out.name + "_face.jpg")
        ok, what = False, ""
        try:
            from PIL import Image
            im = Image.open(io.BytesIO(img)).convert("RGB")
            if min(im.size) < 300:
                continue
            im.thumbnail((1280, 1280))
            im.save(tmp, "JPEG", quality=88)
            ok, what = vision.check_person(tmp, name, role, it.get("title", ""), line)
        except Exception as e:  # noqa: BLE001
            print(f"  person check unavailable ({str(e)[:80]}) - skipped")
        finally:
            tmp.unlink(missing_ok=True)
        print(f"  web photo of {name}: {'OK' if ok else 'REJECTED'} - {what}")
        if ok:
            host = urlparse(it.get("page") or it["img"]).hostname or ""
            return img, f"Photo: {host.removeprefix('www.')}"
    return None, "no clear web photo"


def person_photo_cut_model() -> str:
    return "u2net_human_seg"


def person_cut(img: bytes) -> bytes:
    """A person cut out with rembg's model made for people (20 Dec checker: the general model left "a ragged patch of the
    old photo background stuck to the top right of his head"), then only the largest connected shape is kept, so loose
    patches of background, a microphone stand or a neighbour's shoulder fall away. Falls back to the default model."""
    from rembg import remove
    from pipeline import real_assets as R
    try:
        cut = remove(img, session=R._session(person_photo_cut_model()))
    except Exception as e:  # noqa: BLE001
        print(f"  people cut-out model unavailable ({str(e)[:80]}) - default model")
        cut = remove(img)
    try:
        import numpy as np
        from PIL import Image
        from scipy import ndimage
        im = Image.open(io.BytesIO(cut)).convert("RGBA")
        a = np.array(im)
        mask = a[..., 3] > 30
        lab, n = ndimage.label(mask)
        if n > 1:
            sizes = ndimage.sum(mask, lab, range(1, n + 1))
            keep = lab == (int(np.argmax(sizes)) + 1)
            keep = ndimage.binary_dilation(keep, iterations=2)  # keep the soft edge of hair
            a[..., 3] = np.where(keep, a[..., 3], 0)
            buf = io.BytesIO()
            Image.fromarray(a).save(buf, "PNG")
            cut = buf.getvalue()
    except Exception as e:  # noqa: BLE001
        print(f"  cut-out tidy skipped ({str(e)[:80]})")
    return cut


def person_photo(name: str, out: Path, role: str = "", line: str = "") -> dict | None:
    """A real photo of a real person, cut out: Wikipedia's portrait, then Wikidata's image (both free licences), then
    the open web (news / official pages, never agencies or stock) checked by Claude. The source goes on the shot as a
    small credit (decision 256). None when nothing fits: the caller falls back to its other options without stopping."""
    img, credit = None, ""
    try:
        title = _wiki_title(name, role)
        r = requests.get("https://en.wikipedia.org/w/api.php", headers=UA, timeout=20, params={
            "action": "query", "format": "json", "prop": "pageimages|pageprops", "piprop": "name",
            "titles": title, "redirects": 1})
        page = next(iter(r.json()["query"]["pages"].values()))
        if page.get("pageimage"):
            img, credit = _commons_portrait(page["pageimage"])
            if not img:
                print(f"{name}: Wikipedia portrait {credit}")
        qid = (page.get("pageprops") or {}).get("wikibase_item")
        if not img and qid:
            w = requests.get("https://www.wikidata.org/w/api.php", headers=UA, timeout=20, params={
                "action": "wbgetclaims", "format": "json", "entity": qid, "property": "P18"}).json()
            p18 = [c["mainsnak"]["datavalue"]["value"] for c in w.get("claims", {}).get("P18", []) if c["mainsnak"].get("datavalue")]
            if p18:
                img, credit = _commons_portrait(p18[0])
    except Exception as e:  # noqa: BLE001
        print(f"person photo (Wikipedia) failed for {name}: {e}")
        img = None
    if not img:
        try:
            img, credit = _web_portrait(name, role, out, line)
        except Exception as e:  # noqa: BLE001
            print(f"person photo (web) failed for {name}: {e}")
            img = None
    if not img:
        print(f"no real photo of {name} - the shot falls back")
        return None
    try:
        cut = person_cut(img)
        out = out.with_suffix(".png")
        out.write_bytes(cut)
        return {"src": out.name, "source": credit, "credit": credit}
    except Exception as e:  # noqa: BLE001
        print(f"person photo failed for {name}: {e}")
        return None
