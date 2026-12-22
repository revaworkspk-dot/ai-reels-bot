"""Real-world assets: logos, website captures, official/licensed photos, public-agency footage, cut-outs.

Sourcing order for real things (never AI for a real brand, product, person or place):
  official site (Brave search restricted to the company's domain) -> Wikimedia/Wikipedia -> Openverse (CC)
  -> caller falls back to an AI image for abstract concepts only. No stock sites (Pexels and Pixabay removed from
  reels - decision 178; the websites' stock footage is a separate workflow).
Every returned dict carries a `source` credit shown on screen.
"""
from __future__ import annotations

import io
import json
import os
import re
import time
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import quote, urlparse

import requests

from pipeline import profile
from pipeline.elevenlabs_client import IMAGE_CREDITS  # the channel image model's price per picture

UA = {"User-Agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36"}
WIKI_UA = {"User-Agent": "ai-reels-bot/0.2 (https://github.com/revaworkspk-dot/ai-reels-bot; educational shorts) python-requests"}
SI_VERSION = "16.38.1"
SAFE_PHOTO_HOSTS = ("wikimedia.org", "wikipedia.org", "staticflickr.com")
BLOCK_WORDS = re.compile(r"captcha|robot check|are you a robot|access denied|verify you are human|unusual traffic|"
                         r"pardon our interruption|request blocked|403 forbidden|enable javascript and cookies|"
                         r"performing security verification|security check|checking your browser|just a moment|"
                         r"attention required|cloudflare ray id|ddos protection|please wait while we verify|"
                         r"subscribe to continue|sign in to continue|you have reached your limit", re.I)


def host(url: str) -> str:
    h = urlparse(url).netloc.lower()
    return h[4:] if h.startswith("www.") else h


DEAD: dict[str, int] = {}  # host -> connection/certificate failures this run
DEAD_AFTER = 2  # a site that failed twice (bad certificate, refused, timed out) is skipped for the rest of the run


def dead(url: str) -> bool:
    return DEAD.get(host(url), 0) >= DEAD_AFTER


def _failed(url: str, e: Exception) -> None:
    h = host(url)
    DEAD[h] = DEAD.get(h, 0) + 1
    if DEAD[h] == DEAD_AFTER:
        print(f"  {h}: failed {DEAD_AFTER} times ({type(e).__name__}) - skipped for the rest of this run")


def _get(url: str, **kw) -> requests.Response | None:
    if dead(url):
        return None
    try:
        r = requests.get(url, timeout=kw.pop("timeout", 25), **kw)
        if r.status_code != 200:
            search_status(url, r.status_code)
        return r if r.status_code == 200 else None
    except (requests.ConnectionError, requests.Timeout) as e:
        _failed(url, e)
        return None
    except requests.RequestException:
        return None


SEARCH_DOWN: set[str] = set()  # photo searches that refused the bot in this run (shown on the card)


def search_status(url: str, code: int) -> None:
    """Remember a search service that is out of quota: every search then looks like "no photo exists" (22 Dec: Brave
    answered 402 all afternoon and nobody was told)."""
    if "api.search.brave.com" in url and code in (401, 402, 403) and not SEARCH_DOWN:
        SEARCH_DOWN.add(f"Brave photo search refused the bot ({code}"
                        + (", monthly credit used up" if code == 402 else "") + "): fewer real photos than usual")
        print(f"::warning::{next(iter(SEARCH_DOWN))}")


def _valid_image(data: bytes, min_side: int = 400) -> tuple[bool, str]:
    try:
        from PIL import Image
        im = Image.open(io.BytesIO(data))
        im.load()
        return min(im.size) >= min_side, (im.format or "png").lower()
    except Exception:  # noqa: BLE001
        return False, ""


def _plain(p: Path) -> Path:
    """A downloaded .webp (or .gif) logo or photo -> .png / .jpg; anything else as it is."""
    if p.suffix.lower() in (".webp", ".gif", ".bmp", ".tif", ".tiff"):
        from pipeline import images
        return images.fix_file(p)
    return p


def save_image(data: bytes, out: Path, min_side: int = 400) -> Path | None:
    ok, fmt = _valid_image(data, min_side)
    if not ok:
        return None
    if fmt not in ("jpeg", "png"):  # WebP, GIF...: the renderer and the checks get a plain .png / .jpg (15 Dec)
        from pipeline import images
        return images.write(data, out)
    p = out.with_suffix(".jpg" if fmt == "jpeg" else ".png")
    p.write_bytes(data)
    return p


# ---------------------------------------------------------------- search APIs
def brave_images(query: str, count: int = 20) -> list[dict]:
    key = os.environ.get("BRAVE_API_KEY")
    if not key:
        return []
    r = _get("https://api.search.brave.com/res/v1/images/search", params={"q": query, "count": count, "safesearch": "strict"},
             headers={"X-Subscription-Token": key, "Accept": "application/json"})
    if not r:
        return []
    out = []
    for it in r.json().get("results", []):
        img = (it.get("properties") or {}).get("url") or (it.get("thumbnail") or {}).get("src")
        if img:
            out.append({"img": img, "page": it.get("url", ""), "title": it.get("title", "")})
    return out


def commons_images(query: str, count: int = 12) -> list[dict]:
    """Free-licence photos straight from Wikimedia Commons' own search (free, no key) - used when Brave brings none."""
    r = _get("https://commons.wikimedia.org/w/api.php", headers=WIKI_UA, params={
        "action": "query", "format": "json", "generator": "search", "gsrnamespace": 6, "gsrlimit": count * 2,
        "gsrsearch": f"{query} filetype:bitmap", "prop": "imageinfo", "iiprop": "url|size|mime|extmetadata"})
    try:
        pages = list(((r.json() if r else {}).get("query") or {}).get("pages", {}).values())
    except ValueError:
        pages = []
    out = []
    for p in sorted(pages, key=lambda x: x.get("index", 999)):
        ii = (p.get("imageinfo") or [{}])[0]
        lic = ((ii.get("extmetadata") or {}).get("LicenseShortName") or {}).get("value", "")
        if (ii.get("mime") in ("image/jpeg", "image/png") and min(ii.get("width", 0), ii.get("height", 0)) >= 500
                and FREE_LICENCE.search(lic)):
            out.append({"img": ii["url"], "page": ii.get("descriptionurl", ""), "title": p.get("title", "")})
    print(f"commons '{query}': {len(out)} photos")
    return out[:count]


def openverse_images(query: str) -> list[dict]:
    try:
        r = requests.get("https://api.openverse.org/v1/images/", params={"q": query, "page_size": 20, "license_type": "commercial"},
                         headers=WIKI_UA, timeout=25)
    except requests.RequestException as e:
        print(f"openverse error: {e}")
        return []
    if r.status_code != 200:
        print(f"openverse {r.status_code}: {r.text[:200]}")
        return []
    print(f"openverse '{query}': {len(r.json().get('results', []))} results")
    return [{"img": x["url"], "page": x.get("foreign_landing_url", ""), "credit": f"{x.get('creator') or 'Unknown'} · "
             f"CC {x.get('license', '').upper()} {x.get('license_version', '')}".strip()} for x in r.json().get("results", [])]


STICKER_PROMPT = ("a single {q}, isolated studio product photograph on a plain seamless light grey background, the whole "
                  "object fully in frame and centred with empty space around it, realistic, sharp focus, soft even light, "
                  "no text, no labels, no logos, no people, no hands")


DOCUMENTS = re.compile(r"\b(passports?|id cards?|identity cards?|visas?|licen[cs]es?|residence cards?|emirates id|flags?)\b", re.I)


def sticker_slug(query: str) -> str:
    slug = re.sub(r"[^a-z0-9]+", "_", query.lower()).strip("_")[:40] or "object"
    return slug + "_generic" if DOCUMENTS.search(query) else slug  # never reuse an old country-specific copy


def _verified(path: Path, query: str, strict: bool) -> bool:
    """Claude looks at the cut-out. strict=True (search results): a failed check rejects; False (AI): a failed check passes."""
    from pipeline import vision
    try:
        ok, what = vision.check_sticker(path, query)
        print(f"sticker check '{query}': {'OK' if ok else 'REJECTED'} - shows: {what}")
        return ok
    except Exception as e:  # noqa: BLE001
        print(f"sticker check '{query}' unavailable ({str(e)[:120]}) -> {'reject' if strict else 'accept'}")
        return not strict


def blank_box(path: Path) -> bool:
    """True if a 'cut-out' would show on screen as a plain rectangle: no transparency at all, or a solid block with
    no detail inside (a failed background removal, a blank white card). The template draws a white edge + glow around
    stickers, so these become glowing white boxes."""
    try:
        import numpy as np
        from PIL import Image
        a = np.asarray(Image.open(path).convert("RGBA")).astype(float)
        m = a[..., 3] > 128
        if m.mean() < 0.005:
            return True
        if (a[..., 3] < 250).mean() < 0.02:  # nothing transparent: it's a rectangle
            return True
        ys, xs = np.where(m)
        fill = m[ys.min():ys.max() + 1, xs.min():xs.max() + 1].mean()
        lum = (a[..., :3] @ [0.299, 0.587, 0.114])[m]
        return bool(fill > 0.9 and lum.std() < 16)
    except Exception as e:  # noqa: BLE001
        print(f"blank-box check skipped for {Path(path).name}: {str(e)[:100]}")
        return False


def _cache_sticker(p: Path, slug: str) -> None:
    """Every verified cut-out goes into the R2 sticker library, so the same object is free in every later reel."""
    import subprocess
    lib = p.parent / "stickers"
    lib.mkdir(exist_ok=True)
    (lib / f"{slug}.png").write_bytes(p.read_bytes())
    subprocess.run(["scripts/publish-to-r2.sh", "library/stickers", str(lib / f"{slug}.png")], check=False,
                   env={**os.environ, "R2_NO_STAMP": "1", "GITHUB_STEP_SUMMARY": "/dev/null"}, stdout=subprocess.DEVNULL)


def sticker(query: str, out: Path, el=None) -> dict | None:
    """Clean cut-out of an everyday object for a visual punchline. Never a framed photo: no clean, verified cut-out -> None.
    1) channel sticker library in R2 (library/stickers/<slug>.png, already verified, free)
    2) Openverse / Wikimedia search (free), only if the cut-out is clean AND Claude confirms it shows the object
    3) AI-generated isolated object (one paid image, then cached in the library for every future reel)
    Returns {"src", "cut": True, "source", "credits"}; {"src": None, "credits"} if paid work was unusable; or None."""
    slug = sticker_slug(query)
    media = os.environ.get("R2_PUBLIC_BASE", "https://media.reva-works.com")
    r = _get(f"{media}/library/stickers/{slug}.png")
    if r and _valid_image(r.content, 200)[0]:
        p = out.with_suffix(".png")
        p.write_bytes(r.content)
        if not blank_box(p):
            print(f"sticker '{query}': from library")
            return {"src": p.name, "cut": True, "source": "", "credits": 0}
        print(f"sticker '{query}': library copy is a blank box - ignored")
    spent = 0
    # 2) free search first (owner 2026-12-06: stickers were the biggest picture cost); 3) paid AI only if nothing fits
    cands = [(x["img"], x["credit"]) for x in openverse_images(query)[:6]]
    for it in brave_images(f"{query} site:commons.wikimedia.org")[:4]:
        if any(h in host(it["img"]) for h in SAFE_PHOTO_HOSTS):
            cands.append((it["img"], "Wikimedia Commons"))
    tries = 0
    for img, credit in cands:
        if tries >= 3:  # each try costs a Claude check; stop after 3 clean candidates
            break
        hdrs = WIKI_UA if any(h in host(img) for h in ("wikimedia.org", "flickr.com")) else UA
        try:
            r = requests.get(img, headers=hdrs, timeout=30)
        except requests.RequestException:
            continue
        if r.status_code != 200 or not _valid_image(r.content, 300)[0]:
            continue
        p, clean = cutout(r.content, out)
        if not clean or blank_box(p):
            continue
        tries += 1
        if _verified(p, query, strict=True):
            _cache_sticker(p, slug)
            print(f"sticker '{query}': free search cut-out, cached in the library")
            return {"src": p.name, "cut": True, "source": credit, "credits": 0}
    if el is not None:
        try:  # one paid generation, never retried blindly
            prompt = STICKER_PROMPT.format(q=query)
            if DOCUMENTS.search(query):  # a passport/ID must not show a country the story isn't about
                prompt += ", a plain generic design with no country name, no national emblem, no flag, cover closed"
            data, _ = el.image(prompt)
            p, clean = cutout(data, out)
            if clean and not blank_box(p) and _verified(p, query, strict=False):
                _cache_sticker(p, slug)
                print(f"sticker '{query}': generated and cached in the library")
                return {"src": p.name, "cut": True, "source": "", "credits": IMAGE_CREDITS}
            print(f"sticker '{query}': generated image unusable (clean={clean})")
            spent = IMAGE_CREDITS
        except Exception as e:  # noqa: BLE001
            print(f"sticker '{query}' generation failed: {str(e)[:160]}")
            spent = 0
    print(f"sticker '{query}': no clean, verified cut-out -> skipped")
    return {"src": None, "credits": spent} if spent else None


SPACE_RE = re.compile(r"\b(space|nasa|rocket|satellite|orbit|mars|moon|lunar|astronaut|spacex|starlink|telescope|galaxy|planet|iss)\b", re.I)


def nasa_media(query: str, media: str = "image") -> list[dict]:
    """NASA Image & Video Library: public domain. Only used for space-related queries."""
    r = _get("https://images-api.nasa.gov/search", params={"q": query, "media_type": media}, headers=WIKI_UA)
    out = []
    for it in ((r.json().get("collection") or {}).get("items", []) if r else [])[:8]:
        d = (it.get("data") or [{}])[0]
        if media == "image":
            link = next((l["href"] for l in it.get("links", []) if l.get("render") == "image"), None)
            if link:
                out.append({"img": link.replace("~thumb", "~large"), "credit": f"NASA · {d.get('center', '')}".strip(" ·")})
        else:
            coll = _get(it.get("href", ""), headers=WIKI_UA)
            files = coll.json() if coll else []
            mp4 = next((f for f in files if f.endswith("~mobile.mp4")), None) or next((f for f in files if f.endswith(".mp4")), None)
            if mp4:
                out.append({"url": mp4.replace("http://", "https://"), "credit": "NASA"})
    return out


# ---------------------------------------------------------------- logos
_si_index: dict[str, str] | None = None


def _simple_icons_slug(brand: str) -> str | None:
    global _si_index
    if _si_index is None:
        r = _get(f"https://cdn.jsdelivr.net/npm/simple-icons@{SI_VERSION}/data/simple-icons.json")
        _si_index = {}
        if r:
            data = r.json()
            items = data if isinstance(data, list) else data.get("icons", [])
            for it in items:
                title = it.get("title", "")
                slug = it.get("slug") or re.sub(r"[^a-z0-9]", "", title.lower().replace("+", "plus").replace(".", "dot").replace("&", "and"))
                _si_index[title.lower()] = slug
    return _si_index.get(brand.lower()) or _si_index.get(brand.lower().replace(" ", ""))


def _logo_score(filename: str, brand: str) -> tuple:
    """Lower is better: no extra words (sub-brands, 'historical', 'superstores'), newest year, SVG, wordmark over symbol."""
    name = re.sub(r"^file:", "", filename.lower())
    stem, ext = (name.rsplit(".", 1) + [""])[:2]
    words = re.findall(r"[a-z]+|\d{4}", stem)
    brand_words = set(re.findall(r"[a-z0-9]+", brand.lower()))
    allowed = {"logo", "wordmark", "inc", "co", "company", "corporation", "the", "new", "official", "current"}
    years = [int(w) for w in words if w.isdigit() and 1900 < int(w) < 2100]
    extra = [w for w in words if not w.isdigit() and w not in brand_words and w not in allowed]
    return (len(extra), -(max(years) if years else 0), ext != "svg", "symbol" in stem or "icon" in stem)


def expand_aliases(text: str) -> str:
    """Acronyms searched as-is find the wrong thing ("ADGM" -> Agdam, a ruined town): a channel lists the full names in
    profile.json -> search_aliases and every photo/logo search uses them."""
    for short, full in (profile.load().get("search_aliases") or {}).items():
        if full.lower() not in text.lower():
            text = re.sub(rf"\b{re.escape(short)}\b", full, text)
    return text


def logo(brand: str, out: Path, domain: str = "") -> dict | None:
    """Brand logo: Simple Icons (CC0 vectors) -> Wikipedia infobox logo -> Wikimedia Commons search -> Wikidata's
    logo record (P154) -> the organisation's own website (owner, 15 Dec: "make it comfortable pulling logos" - UAE
    authorities and free zones were often missed by the first three)."""
    full = expand_aliases(brand)
    names = [full, brand] if full != brand else [brand]
    for n in names:
        r = logo_exact(n, out)
        if r:
            return r
    site = domain
    for n in names:
        r, site_found = wikidata_logo(n, out)
        if r:
            return r
        site = site or site_found
    return (site_logo(full, site, out) if site else None) or search_logo(full, out, site)


def _logo_ok(p: Path, brand: str) -> bool:
    """Claude looks at a logo found on a website or by image search; a failed check rejects (never a wrong logo)."""
    from pipeline import vision
    try:
        ok, what = vision.check_logo(p, brand)
        print(f"logo check '{brand}': {'OK' if ok else 'REJECTED'} - shows: {what}")
        return ok
    except Exception as e:  # noqa: BLE001
        print(f"logo check '{brand}' unavailable ({str(e)[:120]}) -> reject")
        return False


def _save_logo(data: bytes, url: str, out: Path, brand: str, check: bool) -> Path | None:
    """A downloaded logo -> plain file -> (Claude check) -> clean_logo. SVG is kept as it is (not checked by eye)."""
    if url.lower().split("?")[0].endswith(".svg") or data.lstrip()[:300].lower().find(b"<svg") >= 0:
        p = out.with_suffix(".svg")
        p.write_bytes(data)
        return p
    ok, fmt = _valid_image(data, 64)
    if not ok:
        return None
    p = out.with_suffix("." + ("jpg" if fmt == "jpeg" else (fmt or "png")))
    p.write_bytes(data)
    p = _plain(p)
    if check and not _logo_ok(p, brand):
        return None
    return clean_logo(p)


def search_logo(brand: str, out: Path, domain: str = "", checks: int = 4) -> dict | None:
    """Last source: Brave image search "<brand> logo". Results from the brand's own site and Wikimedia first, PNG/SVG
    before JPG; every raster candidate is checked by Claude (up to `checks`), an SVG only if its address says logo."""
    hint = str(profile.load().get("logo_search_hint") or "").strip()  # e.g. "UAE": the GCAA, not the UK's or Saudi's
    queries = ([f"{brand} logo site:{domain}"] if domain else []) + \
        ([f"{brand} {hint} logo"] if hint and hint.lower() not in brand.lower() else []) + [f"{brand} logo"]
    items = [{**it, "q": qi} for qi, q in enumerate(queries) for it in brave_images(q, count=20)]

    def rank(it):  # the official site first, then the hinted search ("... UAE logo"), then the plain one
        h, u = host(it["img"]), it["img"].lower().split("?")[0]
        return (0 if domain and domain in h else 1, it["q"], 0 if "wikimedia.org" in h else 1,
                0 if u.endswith(".svg") else 1 if u.endswith(".png") else 2)
    seen, tried = set(), 0
    for it in sorted(items, key=rank):
        url = it["img"]
        if url in seen or tried >= checks:
            continue
        seen.add(url)
        is_svg = url.lower().split("?")[0].endswith(".svg")
        if is_svg and "logo" not in url.lower():
            continue
        d = _get(url, headers=WIKI_UA if "wikimedia.org" in host(url) else UA)
        if not d:
            continue
        tried += 0 if is_svg else 1
        p = _save_logo(d.content, url, out, brand, check=True)
        if p:
            print(f"logo {brand}: image search ({host(url)})")
            return {"src": p.name, "source": f"{brand} logo · {host(url)}"}
    print(f"logo {brand}: image search found nothing usable ({len(items)} results, {tried} checked)")
    return None


def _norm(t: str) -> str:
    return re.sub(r"[^a-z0-9]", "", re.sub(r"^the\s+", "", t.lower()))


def wikidata_logo(brand: str, out: Path) -> tuple[dict | None, str]:
    """Wikidata: the item whose label or alias IS the brand -> its logo image (P154, a Commons file) and its official
    website (P856, used by site_logo when there is no logo record). Returns (logo or None, website domain or "")."""
    r = _get("https://www.wikidata.org/w/api.php", headers=WIKI_UA, params={
        "action": "wbsearchentities", "format": "json", "language": "en", "type": "item", "limit": 5, "search": brand})
    hits = [h for h in (r.json().get("search", []) if r else [])
            if _norm((h.get("match") or {}).get("text", "")) == _norm(brand) or _norm(h.get("label", "")) == _norm(brand)]
    for h in hits[:2]:
        c = _get("https://www.wikidata.org/w/api.php", headers=WIKI_UA, params={
            "action": "wbgetentities", "format": "json", "ids": h["id"], "props": "claims"})
        claims = (((c.json().get("entities") or {}).get(h["id"]) or {}).get("claims") or {}) if c else {}

        def vals(p):
            return [((x.get("mainsnak") or {}).get("datavalue") or {}).get("value") for x in claims.get(p, [])
                    if x.get("rank") != "deprecated"]
        site = next((urlparse(v).netloc.removeprefix("www.") for v in vals("P856") if isinstance(v, str)), "")
        for fname in [v for v in vals("P154") if isinstance(v, str)][:2]:
            d = _get("https://commons.wikimedia.org/wiki/Special:FilePath/" + fname.replace(" ", "_"), headers=WIKI_UA)
            if not d:
                continue
            p = out.with_suffix(Path(fname).suffix.lower() or ".png")
            p.write_bytes(d.content)
            p = clean_logo(_plain(p))
            if p:
                print(f"logo {brand}: wikidata {h['id']} {fname}")
                return {"src": p.name, "source": f"{brand} logo · Wikimedia"}, site
        if site:
            return None, site
    return None, ""


_LOGO_TAG = re.compile(r"<(img|link|meta)\b[^>]*>", re.I)


def site_logo(brand: str, domain: str, out: Path) -> dict | None:
    """The logo on the organisation's own home page: an <img> whose src/alt/class/id says "logo" (header first, SVG
    preferred), then an SVG icon or the apple-touch-icon. Raster candidates are checked by Claude (is this <brand>'s
    logo?); an SVG is taken only when its name or alt text says logo."""
    from urllib.parse import urljoin
    domain = re.sub(r"^https?://", "", domain).strip("/").split("/")[0]
    page = None
    for base in (f"https://{domain}/", f"https://www.{domain}/"):
        page = _get(base, headers=UA)
        if page and "<" in page.text[:2000]:
            break
    if not page:
        print(f"logo {brand}: {domain} home page did not load")
        return None
    cands: list[tuple[int, str, bool]] = []  # (rank, url, named_logo)
    for n, m in enumerate(_LOGO_TAG.finditer(page.text[:400_000])):
        tag = m.group(0)
        attr = dict((k.lower(), v) for k, v in re.findall(r'([\w:-]+)\s*=\s*["\']([^"\']*)["\']', tag))
        if m.group(1).lower() == "img":
            src = attr.get("src") or attr.get("data-src") or ""
            text = " ".join(attr.get(k, "") for k in ("src", "alt", "class", "id", "title")).lower()
            if src and "logo" in text and not src.startswith("data:"):
                cands.append((n + (0 if src.lower().split("?")[0].endswith(".svg") else 1000), src, True))
        elif m.group(1).lower() == "link":
            rel, href = attr.get("rel", "").lower(), attr.get("href", "")
            if href and "icon" in rel and (href.lower().split("?")[0].endswith(".svg") or "apple-touch" in rel):
                cands.append((5000 + n, href, False))
    seen, tried = set(), 0
    for _, src, named in sorted(cands):
        url = urljoin(page.url, src)
        if url in seen or tried >= 3:
            continue
        seen.add(url)
        d = _get(url, headers=UA)
        if not d:
            continue
        is_svg = url.lower().split("?")[0].endswith(".svg") or d.content.lstrip()[:300].lower().find(b"<svg") >= 0
        if is_svg and not named:
            continue
        tried += 0 if is_svg else 1
        p = _save_logo(d.content, url, out, brand, check=True)
        if p:
            print(f"logo {brand}: {domain} home page")
            return {"src": p.name, "source": f"{brand} logo · {domain}"}
    print(f"logo {brand}: nothing usable on {domain} ({len(cands)} candidates)")
    return None


def logo_exact(brand: str, out: Path) -> dict | None:
    slug = _simple_icons_slug(brand)
    if slug:
        r = _get(f"https://cdn.jsdelivr.net/npm/simple-icons@{SI_VERSION}/icons/{slug}.svg")
        if r and r.text.lstrip().startswith("<svg"):
            p = out.with_suffix(".svg")
            p.write_text(r.text)
            return {"src": p.name, "source": f"{brand} logo"}
    for title in (f"{brand} (company)", f"{brand} Inc.", brand):
        r = _get("https://en.wikipedia.org/w/api.php", headers=WIKI_UA, params={
            "action": "query", "format": "json", "prop": "images", "imlimit": 50, "titles": title, "redirects": 1})
        if not r:
            continue
        page = next(iter(r.json().get("query", {}).get("pages", {}).values()), {})
        key = re.sub(r"[^a-z0-9]", "", brand.lower())
        # acronyms redirect to the full name (DIFC -> Dubai International Financial Centre): accept files named either way
        full = re.sub(r"[^a-z0-9]", "", re.sub(r"\(.*?\)", "", page.get("title", "")).lower())
        keys = {k for k in (key, full) if len(k) >= 2}
        files = [im["title"] for im in page.get("images", [])
                 if any(k in re.sub(r"[^a-z0-9]", "", im["title"].lower()) for k in keys)
                 and ("logo" in im["title"].lower() or "wordmark" in im["title"].lower())]
        print(f"logo {brand}: page '{title}' candidates {files[:6]}")
        named = f"{brand} {page.get('title', '')}"  # words of the full name are not "extra" words
        files = [f for f in files if _logo_score(f, named)[0] <= 0]  # plain "<Brand> logo (year)" only
        files.sort(key=lambda t: _logo_score(t, named))
        for ft in files[:3]:
            info = _get("https://en.wikipedia.org/w/api.php", headers=WIKI_UA, params={
                "action": "query", "format": "json", "titles": ft, "prop": "imageinfo", "iiprop": "url"})
            pages = (info.json().get("query", {}).get("pages", {}) if info else {})
            ii = next(iter(pages.values()), {}).get("imageinfo") if pages else None
            if not ii:
                continue
            url = ii[0]["url"]
            d = _get(url, headers=WIKI_UA)
            if d:
                p = out.with_suffix(Path(urlparse(url).path).suffix or ".png")
                p.write_bytes(d.content)
                p = clean_logo(_plain(p))
                if not p:
                    continue
                print(f"logo {brand}: wikipedia {ft}")
                return {"src": p.name, "source": f"{brand} logo"}
    r = _get("https://commons.wikimedia.org/w/api.php", headers=WIKI_UA, params={
        "action": "query", "format": "json", "list": "search", "srnamespace": 6, "srlimit": 15, "srsearch": f"{brand} logo"})
    hits = [h["title"] for h in (r.json().get("query", {}).get("search", []) if r else [])]
    hits = sorted([t for t in hits if "logo" in t.lower() and _logo_score(t, brand)[0] <= 0 and _names_all(t, brand)],
                  key=lambda t: _logo_score(t, brand))
    print(f"logo {brand}: commons candidates {hits[:4]}")
    for t in hits:
        info = _get("https://commons.wikimedia.org/w/api.php", headers=WIKI_UA, params={
            "action": "query", "format": "json", "titles": t, "prop": "imageinfo", "iiprop": "url"})
        if not info:
            continue
        url = next(iter(info.json()["query"]["pages"].values()))["imageinfo"][0]["url"]
        d = _get(url, headers=WIKI_UA)
        if d:
            p = out.with_suffix(Path(urlparse(url).path).suffix or ".png")
            p.write_bytes(d.content)
            p = clean_logo(_plain(p))
            if p:
                return {"src": p.name, "source": f"{brand} logo · Wikimedia"}
    return None


_MINOR = {"of", "the", "and", "for", "in", "de", "al", "el"}


def _names_all(filename: str, brand: str) -> bool:
    """Every word of the brand is in the file name: 'Civil Aviation Authority logo.svg' (the UK's) is not the logo of
    the General Civil Aviation Authority (UAE) - 15 Dec, air-taxi reel."""
    words = set(re.findall(r"[a-z0-9]+", re.sub(r"^file:", "", filename.lower())))
    need = {w for w in re.findall(r"[a-z0-9]+", brand.lower()) if w not in _MINOR}
    return need <= words


def clean_logo(p: Path) -> Path | None:
    """Logos are drawn as a white silhouette (filter brightness 0 + invert), so every opaque pixel turns white:
    - a plain background (JPG/opaque PNG) would become a white rectangle -> keyed out;
    - a logo that is itself a solid block (white text on a coloured badge) would become a blank white box -> the
      block's colour is keyed out so the lettering is what remains;
    - if neither works (busy photo-like background, nothing left) -> None (next candidate / fallback)."""
    if p.suffix.lower() == ".svg":
        return p
    try:
        import numpy as np
        from PIL import Image

        def key(a, colour):
            dist = np.sqrt(((a[..., :3] - colour) ** 2).sum(-1))
            a = a.copy()
            a[..., 3] = np.minimum(a[..., 3], np.clip((dist - 18) / 50, 0, 1) * 255)
            return a

        def fill(a):  # share of the logo's bounding box that is solid (1.0 = a blank block once drawn white)
            m = a[..., 3] > 128
            if m.mean() < 0.005:
                return 0.0
            ys, xs = np.where(m)
            box = m[ys.min():ys.max() + 1, xs.min():xs.max() + 1]
            return float(box.mean())

        a = np.asarray(Image.open(p).convert("RGBA")).astype(float)
        changed = False
        if (a[..., 3] < 250).mean() <= 0.05:  # no real transparency: key out the plain background
            edge = np.concatenate([a[0, :, :3], a[-1, :, :3], a[:, 0, :3], a[:, -1, :3]])
            bg = np.median(edge, axis=0)
            if np.abs(edge - bg).max(axis=1).mean() > 18:
                print(f"logo {p.name}: busy background - skipped")
                return None
            a, changed = key(a, bg), True
        if fill(a) > 0.8:  # a solid badge: drop the badge colour, keep the lettering
            solid = a[a[..., 3] > 128][:, :3]
            a, changed = key(a, np.median(solid, axis=0)), True
        f = fill(a)
        if not 0.02 <= f <= 0.8:
            print(f"logo {p.name}: would render as a blank box (fill {f:.2f}) - skipped")
            return None
        # trim empty margins (20 Dec: a Dubai Chamber logo with wide transparent padding rendered tiny on the cover)
        ys, xs = np.where(a[..., 3] > 16)
        pad = 4
        y0, y1, x0, x1 = max(0, ys.min() - pad), min(a.shape[0], ys.max() + pad + 1), max(0, xs.min() - pad), min(a.shape[1], xs.max() + pad + 1)
        if (y1 - y0) * (x1 - x0) < 0.9 * a.shape[0] * a.shape[1]:
            a, changed = a[y0:y1, x0:x1], True
        if not changed:
            return p
        out = p.with_name(p.stem + "_clean.png")
        Image.fromarray(a.astype("uint8"), "RGBA").save(out)
        return out
    except Exception as e:  # noqa: BLE001
        print(f"logo clean failed for {p.name}: {str(e)[:120]}")
        return p


# ---------------------------------------------------------------- websites
def _blocked(page) -> bool:
    try:
        text = page.inner_text("body", timeout=3000)[:4000]
    except Exception:  # noqa: BLE001
        return True
    return len(text.strip()) < 300 or bool(BLOCK_WORDS.search(page.title() + " " + text[:1500]))


_PHRASE_JS = """(phrase) => {
  const words = phrase.trim().split(/\\s+/).map(w => w.replace(/[.*+?^${}()|[\\]\\\\]/g, '\\\\$&'));
  if (!words.length) return null;
  const re = new RegExp(words.join('\\\\s+'), 'i');
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  let n;
  while ((n = walker.nextNode())) {
    const m = re.exec(n.textContent);
    if (!m) continue;
    const el = n.parentElement;
    if (!el || !el.offsetParent) continue;
    el.scrollIntoView({block: 'center'});
    const r = document.createRange();
    r.setStart(n, m.index); r.setEnd(n, m.index + m[0].length);
    const b = r.getBoundingClientRect();
    if (b.width < 4 || b.height < 4) continue;
    return {x: b.left, y: b.top, width: b.width, height: b.height};
  }
  return null;
}"""


_OVERLAYS_JS = """() => {
  const vw = innerWidth, vh = innerHeight; let n = 0;
  for (const el of document.querySelectorAll('body *')) {
    const cs = getComputedStyle(el);
    if (cs.position !== 'fixed' && cs.position !== 'sticky') continue;
    const r = el.getBoundingClientRect();
    const big = r.width * r.height > vw * vh * 0.25, bottomBar = r.height < vh * 0.4 && r.bottom >= vh - 2;
    const modal = /cookie|consent|gdpr|modal|popup|newsletter|overlay|backdrop|subscribe|banner/i.test((el.id || '') + ' ' + (el.className && el.className.baseVal === undefined ? el.className : ''));
    if (big || bottomBar || modal) { el.remove(); n++; }
  }
  for (const e of [document.documentElement, document.body]) { if (e) { e.style.overflow = 'auto'; e.style.filter = 'none'; } }
  return n;
}"""


def clear_overlays(page) -> None:
    """Cookie/newsletter pop-ups and their dark backdrops dim the whole capture: remove fixed layers that cover the
    page, bottom consent bars and anything named like a modal, then unlock scrolling."""
    try:
        n = page.evaluate(_OVERLAYS_JS)
        if n:
            print(f"website: removed {n} overlay(s)")
    except Exception as e:  # noqa: BLE001
        print(f"overlay clean-up failed: {str(e)[:100]}")


def highlight_mode(png: bytes, hl: dict) -> str | None:
    """How a highlighted phrase can be marked so it stays readable, judged from the capture's own pixels:
    'marker'  dark text on a light page - the classic colour wash works
    'outline' light text on a photo / dark page - a wash would hide it, draw only a frame
    None      text and background are too close (e.g. white headline on a pale sky): no highlight at all."""
    try:
        import numpy as np
        from PIL import Image
        im = Image.open(io.BytesIO(png)).convert("L")
        w, h = im.size
        box = (int(hl["x"] / 100 * w), int(hl["y"] / 100 * h), int((hl["x"] + hl["w"]) / 100 * w), int((hl["y"] + hl["h"]) / 100 * h))
        a = np.asarray(im.crop(box), dtype=float)
        if a.size < 50:
            return "marker"
        lo, mid, hi = np.percentile(a, [3, 50, 97])
        if hi - lo < 70:
            return None
        return "marker" if mid > 175 and lo < 110 else "outline"
    except Exception as e:  # noqa: BLE001
        print(f"highlight mode check failed: {str(e)[:100]}")
        return "marker"


def fit_width(page, base: int = 1200, most: int = 1600) -> int:
    """Pages wider than the capture get cut at both edges (nav bars, long lines): widen the viewport to the page."""
    try:
        sw = int(page.evaluate("Math.max(document.documentElement.scrollWidth, document.body ? document.body.scrollWidth : 0)"))
    except Exception:  # noqa: BLE001
        return base
    if sw <= base + 8:
        return base
    vw = min(most, sw)
    page.set_viewport_size({"width": vw, "height": int(vw * 1.25)})
    page.wait_for_timeout(600)
    return vw


def _phrase_box(page, phrase: str) -> dict | None:
    """Viewport box of exactly the phrase's words (not its whole paragraph), scrolled to the middle of the screen."""
    try:
        box = page.evaluate(_PHRASE_JS, phrase)
        if box:
            page.wait_for_timeout(400)
            box = page.evaluate(_PHRASE_JS, phrase) or box  # re-measure after the scroll settled
        return box
    except Exception as e:  # noqa: BLE001
        print(f"phrase box failed: {str(e)[:120]}")
        return None


_CUT_JS = """(y) => {
  // lines of text that the horizontal line y (viewport px) runs through: [top of the highest, bottom of the lowest]
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  let n, up = null, down = null;
  while ((n = walker.nextNode())) {
    if (!n.textContent.trim() || !n.parentElement || !n.parentElement.offsetParent) continue;
    const r = document.createRange(); r.selectNodeContents(n);
    for (const b of r.getClientRects()) {
      if (b.width < 4 || b.height < 6 || b.height > 220) continue;
      if (b.top < y && b.bottom > y) { up = up === null ? b.top : Math.min(up, b.top); down = down === null ? b.bottom : Math.max(down, b.bottom); }
    }
  }
  return up === null ? null : [up, down];
}"""


def clean_top(top: float, cut: list | None, clip_h: float, box: dict, vh: float, pad: float) -> float:
    """The capture's top edge must not slice a line of text (frame review, 11 Dec: "the page heading is cut off at
    the top, so only a stray letter fragment shows"). cut = [top, bottom] of the text the edge runs through. The edge
    moves just above that text, else just below it, as long as the highlighted phrase stays inside the capture."""
    if not cut:
        return top
    ok = lambda t: 0 <= t <= max(0, vh - clip_h) and box["y"] - t >= pad / 2 and box["y"] + box["height"] - t <= clip_h - pad / 2  # noqa: E731
    for t in (cut[0] - 14, cut[1] + 8):
        if ok(t):
            return t
    return top


def _clean_top(page, top: float, clip_h: float, box: dict, vh: float, pad: float) -> float:
    try:
        return clean_top(top, page.evaluate(_CUT_JS, top), clip_h, box, vh, pad)
    except Exception as e:  # noqa: BLE001 - the capture is still usable with a cut line
        print(f"clean top failed: {str(e)[:100]}")
        return top


def website(url: str, phrase: str, out: Path, browser) -> dict | None:
    """Capture the real page; if blocked (captcha/error/empty) fall back to the Internet Archive copy."""
    captured = datetime.now(timezone.utc).strftime("%b %d, %Y")
    attempts = [("live", url)]
    snap = _get("https://archive.org/wayback/available", params={"url": url}, timeout=20)
    ts = (((snap.json() if snap else {}).get("archived_snapshots") or {}).get("closest") or {}).get("timestamp")
    if ts:
        attempts.append(("archive", f"https://web.archive.org/web/{ts}if_/{url}"))
    for via, target in attempts:
        # 2x pixels: the template zooms into the highlighted phrase, so the capture must stay sharp at 3x
        ctx = browser.new_context(viewport={"width": 1200, "height": 1500}, device_scale_factor=2, user_agent=UA["User-Agent"],
                                  locale="en-US")
        page = ctx.new_page()
        try:
            resp = page.goto(target, wait_until="domcontentloaded", timeout=35000)
            page.wait_for_timeout(3000)
            for label in ("Accept all", "Accept All", "Accept all cookies", "Accept All Cookies", "Accept Cookies", "Allow all", "Allow All", "Allow all cookies", "I Accept", "Accept", "I agree", "Agree", "Got it", "OK", "Close", "No thanks", "Continue"):
                try:
                    page.get_by_role("button", name=label, exact=True).first.click(timeout=600)
                except Exception:  # noqa: BLE001
                    pass
            page.keyboard.press("Escape")
            clear_overlays(page)
            if (resp and resp.status >= 400) or _blocked(page):
                print(f"website {via} blocked/empty: {target}")
                continue
            vw = fit_width(page)
            box = _phrase_box(page, phrase) if phrase else None  # tight box around just the phrase
            if phrase and not box:
                try:  # fallback: the element that contains the phrase (can be a whole paragraph)
                    loc = page.get_by_text(phrase, exact=False).first
                    loc.scroll_into_view_if_needed(timeout=4000)
                    page.wait_for_timeout(500)
                    box = loc.bounding_box()
                except Exception:  # noqa: BLE001
                    box = None
            clip_h, pad = round(vw * 0.75), 60  # the template expects a 4:3 capture
            # centre the highlighted phrase in the capture so the zoom never cuts it at an edge
            top = max(0, box["y"] + box["height"] / 2 - clip_h / 2) if box else 0
            vh = (page.viewport_size or {}).get("height") or 1500
            top = min(top, max(0, vh - clip_h))  # the clip must stay inside the viewport (else Playwright fails)
            if box:
                top = _clean_top(page, top, clip_h, box, vh, pad)
            if not box:
                page.evaluate("window.scrollTo(0,0)")
            clear_overlays(page)
            page.wait_for_timeout(1200)  # scroll-triggered fade-ins finish before the capture
            png = page.screenshot(clip={"x": 0, "y": top, "width": vw, "height": clip_h})
            p = out.with_suffix(".png")
            p.write_bytes(png)
            shot = {"src": p.name, "url": url, "captured": captured, "via": via, "source": host(url)}
            fits = box and box["height"] < clip_h * 0.5 and box["y"] - top >= pad / 2 and box["y"] + box["height"] - top <= clip_h - pad / 2
            if box and not fits:
                print(f"website: highlight would touch the capture edge or is too big - shown without highlight")
            if fits:
                shot["highlight"] = {"x": round(max(0, box["x"] - 6) / vw * 100, 1), "y": round((box["y"] - top - 4) / clip_h * 100, 1),
                                     "w": round(min(100, (box["width"] + 12) / vw * 100), 1), "h": round((box["height"] + 8) / clip_h * 100, 1),
                                     "delay": 0.5}
                mode = highlight_mode(png, shot["highlight"])
                if mode is None:  # often a late pop-up or a fade-in: clear, wait, capture once more
                    clear_overlays(page)
                    page.wait_for_timeout(1500)
                    png = page.screenshot(clip={"x": 0, "y": top, "width": vw, "height": clip_h})
                    p.write_bytes(png)
                    mode = highlight_mode(png, shot["highlight"])
                if mode is None:
                    print("website: phrase is unreadable on its own background - shown without highlight")
                    shot.pop("highlight")
                elif mode != "marker":
                    shot["highlight"]["mode"] = mode
            return shot
        except Exception as e:  # noqa: BLE001
            print(f"website {via} failed {target}: {e}")
        finally:
            ctx.close()
    return None


# ---------------------------------------------------------------- real photos + cut-outs
def cutout(data: bytes, out: Path, model: str = "isnet-general-use") -> tuple[Path, bool]:
    """Remove the background. Returns (path, clean). Not clean -> caller shows it as a polaroid instead.
    A cut-out that is not clean is still kept beside it as <out>_try.png, for a person who may want it anyway (decision 141)."""
    from PIL import Image
    from rembg import new_session, remove
    try:
        cut = remove(data, session=new_session(model))
        im = Image.open(io.BytesIO(cut)).convert("RGBA")
        alpha = im.getchannel("A")
        hist = alpha.histogram()
        total = sum(hist)
        solid = sum(hist[200:]) / total
        partial = sum(hist[30:200]) / total
        clean = 0.06 <= solid <= 0.85 and partial < 0.12  # enough subject, not mostly fringe
        bbox = alpha.point(lambda v: 255 if v > 30 else 0).getbbox()
        if bbox:
            im = im.crop(bbox)
        if clean:
            p = out.with_suffix(".png")
            im.save(p)
            return p, True
        if bbox:
            im.save(out.with_name(out.name + "_try.png"))
    except Exception as e:  # noqa: BLE001
        print(f"cutout failed: {e}")
    p = save_image(data, out.with_name(out.name + "_photo"), 300)
    if p is None:
        p = out.with_name(out.name + "_photo.jpg")
        p.write_bytes(data)
    return p, False


def guided_masks(data: bytes, box: dict, which: tuple[str, ...] = ("sam", "birefnet")) -> dict:
    """The two masks for one subject inside a box (0-1 fractions, from vision.subject_box) - decision 144. Each model runs
    once (running them again in one job ran a GitHub runner out of memory). "sam": Segment Anything told the box (which
    object). "birefnet": BiRefNet on the box only (sharp edges). Arrays are 0-1, full photo size."""
    import gc
    import numpy as np
    from PIL import Image
    from rembg import remove
    im = Image.open(io.BytesIO(data)).convert("RGB")
    W, H = im.size
    bx = [round(box["x0"] * W), round(box["y0"] * H), round(box["x1"] * W), round(box["y1"] * H)]
    pad = round(0.04 * max(bx[2] - bx[0], bx[3] - bx[1]))
    crop = [max(0, bx[0] - pad), max(0, bx[1] - pad), min(W, bx[2] + pad), min(H, bx[3] + pad)]
    out = {"im": im, "box": bx, "crop": crop}
    if "sam" in which:
        cx, cy = (bx[0] + bx[2]) / 2, (bx[1] + bx[3]) / 2
        m = remove(im, session=_session("sam"), only_mask=True,
                   sam_prompt=[{"type": "rectangle", "data": bx, "label": 1}, {"type": "point", "data": [cx, cy], "label": 1}])
        out["sam"] = np.asarray(m.convert("L").resize((W, H)), np.float32) / 255
        gc.collect()
    if "birefnet" in which:
        part = im.crop(crop)
        bm = remove(part, session=_session("birefnet-general"), only_mask=True).convert("L").resize(part.size)
        bir = np.zeros((H, W), np.float32)
        bir[crop[1]:crop[3], crop[0]:crop[2]] = np.asarray(bm, np.float32) / 255
        out["birefnet"] = bir
        gc.collect()
    return out


def cutout_from_masks(masks: dict, out: Path, how: str = "sam+birefnet") -> tuple[Path | None, dict]:
    """how: "sam" (the right object, soft edges), "birefnet" (sharp edges, may keep neighbours inside the box),
    "sam+birefnet" (SAM decides which pixels belong to the subject, BiRefNet draws the edge inside SAM's area)."""
    import numpy as np
    from PIL import Image
    im, bx = masks["im"], masks["box"]
    if how == "sam":
        alpha = masks["sam"]
    elif how == "birefnet":
        alpha = masks["birefnet"]
    else:
        import cv2  # PIL's MaxFilter on a full-size photo takes many minutes; OpenCV's dilate takes milliseconds
        sam, bir = masks["sam"], masks["birefnet"]
        grown = cv2.dilate(sam, np.ones((15, 15), np.uint8))
        alpha = np.where(sam > 0.5, np.maximum(bir, sam * 0.9), bir * grown)
    a = (np.clip(alpha, 0, 1) * 255).astype("uint8")
    stats = {"how": how, "box": bx, "solid": round(float((a > 200).mean()), 3)}
    bbox = Image.fromarray(a).point(lambda v: 255 if v > 30 else 0).getbbox()
    if not bbox or stats["solid"] < 0.01:
        return None, stats
    rgba = im.copy()
    rgba.putalpha(Image.fromarray(a))
    p = out.with_suffix(".png")
    rgba.crop(bbox).save(p)
    return p, stats


def cutout_guided(data: bytes, out: Path, box: dict, how: str = "sam+birefnet") -> tuple[Path | None, dict]:
    """One guided cut-out (see guided_masks / cutout_from_masks)."""
    return cutout_from_masks(guided_masks(data, box, tuple(how.split("+"))), out, how)


_SESSIONS: dict = {}


def _session(name: str):
    from rembg import new_session
    if name not in _SESSIONS:
        _SESSIONS[name] = new_session(name)
    return _SESSIONS[name]


def dhash(data: bytes) -> int | None:
    """Perceptual fingerprint (64-bit difference hash): the same photo from two URLs, or resized, gives (almost) the
    same number. Used so one reel never shows the same photo twice."""
    try:
        from PIL import Image
        im = Image.open(io.BytesIO(data))
        if im.mode in ("RGBA", "LA", "P"):
            im = im.convert("RGBA")
            bg = Image.new("RGBA", im.size, (255, 255, 255, 255))
            bg.alpha_composite(im)
            im = bg
        g = im.convert("L").resize((9, 8))
        px = list(g.getdata())
        return sum(1 << k for k in range(64) if px[(k // 8) * 9 + k % 8] > px[(k // 8) * 9 + k % 8 + 1])
    except Exception:  # noqa: BLE001
        return None


class ReelPhotos(set):
    """Photos already placed in one reel (urls + fingerprints) plus candidates Claude rejected for it.
    Owner, 11 Dec (decision 183): a picture is never shown twice in one reel - the same reel repeating itself is the
    problem; across reels a suitable photo may be used as often as needed (9 Dec, e.g. the DIFC Gate building).
    start_shot(i) only records which shot is being filled; nothing is forgotten until the reel is done."""

    def __init__(self, *a):
        super().__init__(*a)
        self.shot, self.placed = 0, {}

    def update(self, *others) -> None:  # real_photo adds a placed photo's url + fingerprint together with update()
        for o in others:
            o = set(o)
            super().update(o)
            self.placed.setdefault(self.shot, set()).update(o)

    def start_shot(self, i: int) -> None:
        self.shot = i


def same_photo(h: int | None, used: set) -> bool:
    return h is not None and any(bin(h ^ u).count("1") <= 8 for u in used if u is not None)


PHOTO_CHECKS = 6  # Claude looks at up to this many candidates per search (~4s each, Max subscription - no credits; 4 ran out on noisy Pakistan results, 20 Dec)


def _photo_ok(data: bytes, out: Path, query: str, line: str) -> bool:
    """Claude looks at the photo before it is used (wrong-place photos: Festival City / Gulfood for 'Jafza').
    If the checker itself is unavailable the photo is accepted, as before - a check outage never breaks a reel."""
    from pipeline import vision
    tmp = out.with_name(out.name + "_check.jpg")
    try:
        from PIL import Image
        im = Image.open(io.BytesIO(data))
        if im.mode in ("RGBA", "LA", "P"):  # see-through PNGs: on white, else the checker sees a black frame
            im = im.convert("RGBA")
            bg = Image.new("RGBA", im.size, (255, 255, 255, 255))
            bg.alpha_composite(im)
            im = bg
        im = im.convert("RGB")
        im.thumbnail((1280, 1280))
        im.save(tmp, "JPEG", quality=85)
        ok, what = vision.check_photo(tmp, query, line)
        print(f"  photo check '{query}': {'OK' if ok else 'REJECTED'} - shows: {what}")
        return ok
    except Exception as e:  # noqa: BLE001
        print(f"  photo check '{query}' unavailable ({str(e)[:120]}) -> accept")
        return True
    finally:
        tmp.unlink(missing_ok=True)


WIKI_THUMB = re.compile(r"^(https://upload\.wikimedia\.org/wikipedia/commons)/thumb/([0-9a-f]/[0-9a-f]{2}/[^/?]+)/\d+px-[^/?]+")


def full_size(img: str) -> str:
    """Wikimedia thumbnail links (".../thumb/e/eb/Almas_Tower.png/60px-Almas_Tower.png") -> the full-size file.
    Openverse/Brave often hand out the 60px thumb; it failed the size check and the real Almas Tower photo was lost."""
    img = img.replace("https://thumb.wikimedia.org/", "https://upload.wikimedia.org/")
    if "/hs-fs/hubfs/" in img or "hubspotusercontent" in img:  # HubSpot CDN previews (?width=600 / ?length=800)
        base, _, qs = img.partition("?")
        keep = [kv for kv in qs.split("&") if kv and kv.split("=")[0].lower() not in ("width", "height", "length")]
        return base + ("?" + "&".join(keep) if keep else "")
    m = WIKI_THUMB.match(img)
    if not m:
        return img
    name = m.group(2).rsplit("/", 1)[1]
    if name.lower().endswith(".svg"):  # an SVG needs a rendered PNG; 1280px is a standard Wikimedia size
        return f"{m.group(1)}/thumb/{m.group(2)}/1280px-{name}.png"
    return f"{m.group(1)}/{m.group(2)}"  # the original file (a bigger-than-original thumb returns 400)


def too_wide(w: int, h: int) -> bool:
    """Wider than 5:4: in a vertical frame such a photo loses over a third of its width or sits small on the page."""
    return h <= 0 or w / h > 1.25


COMMONS_FILE = re.compile(r"^https?://commons\.(?:m\.)?wikimedia\.org/wiki/(File:[^?#]+)", re.I)
FREE_LICENCE = re.compile(r"\b(cc[ -]?by|cc[ -]?0|cc[ -]?zero|public domain|pd\b|attribution)", re.I)


def commons_credit(img_url: str) -> dict:
    """Full credit for a picture on upload.wikimedia.org: {"credit": "<artist> · <licence> · Wikimedia Commons",
    "page": <file page>} or {} (not Commons, not found, licence not free). One free API call."""
    from urllib.parse import unquote, urlparse
    u = urlparse(img_url or "")
    if not u.netloc.endswith("upload.wikimedia.org"):
        return {}
    parts = [x for x in u.path.split("/") if x]
    name = parts[-2] if "thumb" in parts and len(parts) >= 2 else (parts[-1] if parts else "")
    if not name:
        return {}
    r = _get("https://commons.wikimedia.org/w/api.php", headers=WIKI_UA, params={
        "action": "query", "format": "json", "titles": f"File:{unquote(name)}", "prop": "imageinfo", "iiprop": "url|extmetadata"})
    page = next(iter((r.json().get("query", {}).get("pages", {}) if r else {}).values()), {})
    ii = (page.get("imageinfo") or [{}])[0]
    meta = ii.get("extmetadata") or {}
    lic = (meta.get("LicenseShortName") or {}).get("value", "")
    if not FREE_LICENCE.search(lic):
        return {}
    artist = re.sub(r"<[^>]+>", "", (meta.get("Artist") or {}).get("value", "")).strip()[:60]
    return {"credit": f"{artist or 'Unknown author'} · {lic} · Wikimedia Commons", "page": ii.get("descriptionurl", "")}


def credit_note(saved: Path | None, img: str, credit: str) -> None:
    """Writes <picture>.credit.json beside a saved real photo: where it came from and its full credit, for the website
    articles made from reels (decision 222). The reel's on-screen credit is unchanged. Never raises."""
    if not saved:
        return
    try:
        note = {"img": img, "credit": credit}
        if "wikimedia.org" in (img or "") and not FREE_LICENCE.search(credit or ""):
            note.update(commons_credit(img))
        saved.with_name(saved.name + ".credit.json").write_text(json.dumps(note, ensure_ascii=False))
    except Exception as e:  # noqa: BLE001
        print(f"  credit note skipped: {str(e)[:120]}")


def commons_file(url: str, out: Path, query: str = "", line: str = "", cut: bool = False,
                 used: set | None = None) -> dict | None:
    """The exact Wikimedia Commons file a script names (`url` = commons.wikimedia.org/wiki/File:...), instead of a word
    search. A search for a city far from the Gulf returned Gulf skylines (Central Asia storyboard, 12 Dec 2026: "Tashkent
    City" found the DIFC Gate and Etihad Towers, then an AI picture). Free licences only; the photo check still runs
    (temples, rites, a wrong subject are refused). None = not a Commons file, not free, or refused."""
    from urllib.parse import unquote
    m = COMMONS_FILE.match((url or "").strip())
    if not m:
        return None
    title = unquote(m.group(1)).replace("_", " ")
    r = None
    for wait in (0, 4, 12):  # Commons answers 429 when busy: wait and ask again before giving up
        time.sleep(wait)
        r = _get("https://commons.wikimedia.org/w/api.php", headers=WIKI_UA, params={
            "action": "query", "format": "json", "titles": title, "prop": "imageinfo",
            "iiprop": "url|extmetadata", "iiurlwidth": 1600})
        if r:
            break
    page = next(iter((r.json().get("query", {}).get("pages", {}) if r else {}).values()), {})
    ii = (page.get("imageinfo") or [{}])[0]
    meta = ii.get("extmetadata") or {}
    lic = (meta.get("LicenseShortName") or {}).get("value", "")
    if not ii.get("url") or not FREE_LICENCE.search(lic):
        print(f"commons file {title}: {'not found' if not ii.get('url') else 'licence not free: ' + lic}")
        return None
    artist = re.sub(r"<[^>]+>", "", (meta.get("Artist") or {}).get("value", "")).strip()[:60]
    credit = f"{artist or 'Wikimedia Commons'} · {lic} · Wikimedia Commons"
    for img in (ii["url"], ii.get("thumburl"), ii["url"]):  # the original first: a vertical crop needs every pixel
        d = _get(img, headers=WIKI_UA, timeout=40) if img else None
        if not d and img:
            time.sleep(5)
        if not d or not _valid_image(d.content, 500)[0]:
            continue
        if used is not None and img in used:
            return None
        if os.environ.get("PHOTO_CHECK", "1") != "0" and not _photo_ok(d.content, out, query or title, line):
            return None
        if used is not None:
            used.add(img)
        print(f"commons file {title}: used ({lic})")
        if cut:
            p, clean = cutout(d.content, out)
            credit_note(p, img, credit)
            return {"src": p.name, "cut": clean, "source": credit, "img": img}
        p = save_image(d.content, out, 500)
        credit_note(p, img, credit)
        return {"src": p.name, "cut": False, "source": credit, "img": img} if p else None
    return None


def real_photo(query: str, domain: str, out: Path, cut: bool = True, used: set | None = None, line: str = "",
               check: bool = True, tall: bool = False, wide: tuple[int, float] | None = None) -> dict | None:
    """Shared library first (photos any channel already found and Claude checked - decision 119), then the official
    site (Brave site: search), Wikimedia, Openverse. Never stock sites or unfiltered web photos.
    check=True: Claude looks at each candidate (up to PHOTO_CHECKS) and skips photos of another place/thing."""
    from pipeline import shared_library as SL
    query = expand_aliases(query)
    used = used if used is not None else set()
    # tall=True (a single photo shown in a vertical frame; owner, 11 Dec: "why is the fall back landscape"): upright and
    # near-square photos are taken first; a wide one is kept aside and used only when no upright photo was found
    state = {"checks": 0, "wide": [], "second": False}
    from pipeline import photo_hunt as PH
    limit = PH.checks(PHOTO_CHECKS)  # the channel's photo_hunt asks Claude to look at more candidates (decision 272)

    from PIL import Image  # used by the upright/wide size checks below (it was never imported: the check always failed)

    def take(img: str, credit: str, rec: dict | None):
        """None = try the next one; "stop" = out of checks; dict = the photo."""
        img = full_size(img)
        if img in used:
            return None
        if dead(img):
            return None
        hdrs = WIKI_UA if any(h in host(img) for h in ("wikimedia.org", "wikipedia.org", "flickr.com")) else UA
        try:
            r = requests.get(img, headers=hdrs, timeout=30)
        except requests.RequestException as e:
            print(f"  download error {type(e).__name__}: {img[:100]}")
            if isinstance(e, (requests.ConnectionError, requests.Timeout)):
                _failed(img, e)
            return None
        if r.status_code != 200:
            print(f"  download {r.status_code}: {img[:100]}")
            return None
        if not _valid_image(r.content, 500)[0]:
            print(f"  too small/invalid: {img[:100]}")
            return None
        if tall and not state["second"]:
            try:
                size = Image.open(io.BytesIO(r.content)).size
            except Exception:  # noqa: BLE001 - unreadable here: let the usual checks decide
                size = (1, 1)
            if too_wide(*size):
                print(f"  landscape {size[0]}x{size[1]} - kept aside, looking for an upright photo first: {img[:80]}")
                state["wide"].append((img, credit, rec))
                return None
        if wide:  # long form (16:9 full frame): a small or upright photo is passed over before any Claude check
            try:
                w, h = Image.open(io.BytesIO(r.content)).size
            except Exception:  # noqa: BLE001
                w, h = 0, 1
            if w < wide[0] or w / max(1, h) < wide[1]:
                print(f"  {w}x{h} too small or upright for 16:9: {img[:80]}")
                used.add(img)
                return None
        if SL.is_banned(r.content, img):  # the owner banned this picture (decision 203)
            print(f"  banned picture: {img[:100]}")
            return None
        h = dhash(r.content)
        if same_photo(h, {u for u in used if isinstance(u, int)}):
            print(f"  already used in this reel: {img[:100]}")
            return None
        if check and os.environ.get("PHOTO_CHECK", "1") != "0":
            if state["checks"] >= limit:
                print(f"  photo '{query}': {limit} candidates rejected - no real photo")
                return "stop"
            state["checks"] += 1
            if not _photo_ok(r.content, out, query, line):
                used.add(img)  # never offered again in this reel
                return None
        used.update({img, h})  # the caller's set: the next search in this reel skips this photo
        if rec:
            SL.mark_used(rec)
            print(f"  photo '{query}': reused from the shared library ({rec['id']}, first found by {rec['channel']})")
        else:
            orig = save_image(r.content, out.with_name(out.name + "_orig"), 500)
            if orig:
                SL.add("photo", orig, query, source=credit, img=img)
        if cut:
            p, clean = cutout(r.content, out)
            credit_note(p, img, credit)
            return {"src": p.name, "cut": clean, "source": credit, "img": img}
        p = save_image(r.content, out, 500)
        credit_note(p, img, credit)
        return {"src": p.name, "cut": False, "source": credit, "img": img} if p else None

    for rec in SL.find("photo", query):
        res = take(f"{SL.MEDIA}/{rec['path']}", rec.get("source", ""), rec)
        if res == "stop":
            return None
        if res:
            return res
    candidates: list[tuple[str, str]] = []
    if PH.on():  # decision 272: official press offices, many more Commons/Openverse photos, a shorter query when thin
        candidates = PH.photo_candidates(query, domain)
    elif domain:
        for it in brave_images(f"{query} site:{domain}"):
            if host(it["page"]).endswith(host("https://" + domain)) or domain in it["img"]:
                candidates.append((it["img"], host("https://" + domain)))
    if not PH.on():
        for it in brave_images(f"{query} site:commons.wikimedia.org")[:5]:
            if any(h in host(it["img"]) for h in SAFE_PHOTO_HOSTS):
                candidates.append((it["img"], "Wikimedia Commons"))
        if SPACE_RE.search(query):
            candidates = [(x["img"], x["credit"]) for x in nasa_media(query)[:4]] + candidates
        candidates += [(x["img"], x["credit"]) for x in openverse_images(query)[:6]]
    print(f"photo '{query}': {len(candidates)} candidates")
    for img, credit in candidates:
        res = take(img, credit, None)
        if res == "stop":
            return None
        if res:
            return res
    state["second"] = True  # no upright photo: the wide ones after all (the frame crops them)
    for img, credit, rec in state["wide"]:
        res = take(img, credit, rec)
        if res == "stop":
            return None
        if res:
            print(f"  photo '{query}': only landscape photos found - using one")
            return res
    return None


# ---------------------------------------------------------------- the team's own videos (decision 165)
def library_video(query: str, out: Path, used: set | None = None, line: str = "") -> dict | None:
    """A clip from the Desk Library (people's own or bought videos) whose words match: used before any photo, stock clip or
    AI picture (owner, 11 Dec: video first). Clips of at least 3 seconds (a Shortlist shot runs up to 4); never twice in a reel."""
    from pipeline import shared_library as SL
    used = used if used is not None else set()
    seen: set[str] = set()
    for text in (query, line):
        for rec in SL.find("video", text or ""):
            if rec["id"] in seen or rec["id"] in used or float(rec.get("duration") or 0) < 3:
                continue
            seen.add(rec["id"])
            p = SL.fetch(rec, out)
            if not p:
                continue
            used.add(rec["id"])
            SL.mark_used(rec)
            print(f"  video '{query[:60]}': the team's own clip {rec['id']}")
            return {"src": p.name, "landscape": bool(rec.get("landscape")), "source": rec.get("source", ""), "library": rec["id"]}
    return None


# ---------------------------------------------------------------- real footage (no stock)
def broll(query: str, out: Path, used: set | None = None, line: str = "") -> dict | None:
    """Real footage: NASA's public library for space stories; Pixabay real-place footage only on channels that allow
    it (pipeline/stock_place.py, decision 255). Other stock is not used in reels (decision 178); the team's own Library clips come
    first in make_reel (decision 165). Landscape clips get a slow pan."""
    if profile.load().get("stock_video"):  # decision 255: real-place footage, opted-in channels only
        from pipeline.stock_place import place_video
        if (pv := place_video(query, out, line)):
            return pv
    picks: list[tuple[str, bool, str]] = []
    if SPACE_RE.search(query):
        picks += [(v["url"], True, v["credit"]) for v in nasa_media(query, "video")[:3]]
    for link, landscape, credit in picks[:4]:
        r = _get(link, headers=UA, timeout=90)
        if r and len(r.content) < 60_000_000:
            p = out.with_suffix(".mp4")
            p.write_bytes(r.content)
            return {"src": p.name, "landscape": landscape, "source": credit}
    return None


TEXTURE_QUERY = profile.load()["look"]["cover_textures"]


def texture(kind: str, out: Path, el=None) -> dict | None:
    """Cover backdrop from the channel's AI texture library (generated once per kind, cached in R2)."""
    media = os.environ.get("R2_PUBLIC_BASE", "https://media.reva-works.com")
    kind = kind if kind in TEXTURE_QUERY else profile.load()["look"].get("default_texture", next(iter(TEXTURE_QUERY)))
    url = f"{media}/library/textures/{kind.replace(' ', '_')}.png"
    r = _get(url)
    if r and _valid_image(r.content, 500)[0]:
        p = out.with_suffix(".png")
        p.write_bytes(r.content)
        return {"src": p.name}
    if el is None:
        return None
    try:  # first use of this texture: generate it once in the channel style and cache it in the library
        data, _ = el.image(f"full-frame close-up texture of {TEXTURE_QUERY[kind]}, high detail, dramatic contrast, "
                           f"no people, no text, no logos, vertical 9:16 background")
        p = out.with_suffix(".png")
        p.write_bytes(data)
        import subprocess
        lib = out.parent / "textures"
        lib.mkdir(exist_ok=True)
        (lib / f"{kind.replace(' ', '_')}.png").write_bytes(data)
        subprocess.run(["scripts/publish-to-r2.sh", "library/textures", str(lib / f"{kind.replace(' ', '_')}.png")], check=False,
                       env={**os.environ, "R2_NO_STAMP": "1", "GITHUB_STEP_SUMMARY": "/dev/null"}, stdout=subprocess.DEVNULL)
        print(f"texture '{kind}' generated and cached in the library")
        return {"src": p.name, "generated": True}
    except Exception as e:  # noqa: BLE001
        print(f"texture generation failed: {e}")
        return None


def single_subject(path: Path, max_ratio: float = 1.15) -> bool:
    """Keep only the largest subject in a cut-out (drops a second person/object); reject group shots. A named person's
    own portrait passes a higher max_ratio: a seated emperor in wide robes is wider than tall (Kublai Khan, 11 Dec)."""
    try:
        import numpy as np
        from PIL import Image
        from scipy import ndimage
        im = Image.open(path).convert("RGBA")
        a = np.array(im)
        mask = a[:, :, 3] > 40
        lab, n = ndimage.label(mask)
        if n == 0:
            return False
        sizes = ndimage.sum(mask, lab, range(1, n + 1))
        keep = lab == (int(np.argmax(sizes)) + 1)
        a[:, :, 3] = np.where(keep, a[:, :, 3], 0)
        ys, xs = np.where(keep)
        h, w = ys.max() - ys.min(), xs.max() - xs.min()
        if w > h * max_ratio:  # much wider than tall = likely several people side by side
            print(f"cut-out rejected as group shot: {path.name}")
            return False
        Image.fromarray(a).crop((xs.min(), ys.min(), xs.max() + 1, ys.max() + 1)).save(path)
        return True
    except Exception as e:  # noqa: BLE001
        print(f"single_subject check skipped: {e}")
        return True
