"""Aggressive real-picture hunt (decision 272, owner 22 Dec 2026: "I need the bot to aggressively look for real world photos
or open browsers in its environment and take and share screen shots").

Opt-in per channel with profile `photo_hunt` ({"enabled": true, ...}); a channel without it is unchanged (AI channel golden).
Three parts:
  1. photo_candidates(): many more real photos per search than before - the shot's official site, official press offices
     (`press_domains`, photos released for media use), up to `commons` Wikimedia and `openverse` Openverse photos, and a
     shorter query when the long one finds little. real_photo() uses it and lets Claude check up to `checks` candidates.
  2. press_page(): news agencies own most photos of real people, so their photos are never taken on their own. Instead the
     bot opens the real article on a news or official site (`news_domains`) in its own browser and screenshots the page's
     headline with its lead photo; the shot shows as a web page (site name, captured date) and Claude checks it first.
  3. alternatives() + sheet(): for every picture shot, up to `alternatives` other real photos and page screenshots are kept
     in gen/alts/ (gen/alts.json by beat). The storyboard card shows them as a numbered contact sheet; a number button
     (Discord `sbq|<board>|<shot>|<k>`, make-reel board `shot:<i>:pick`, feedback k) puts that choice on the shot.
Never: stock sites, logins, bot walls, or an agency photo cut out of its page.
"""
from __future__ import annotations

import json
import os
import re
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
GEN = ROOT / "render" / "public" / "gen"
ALTS = "alts"  # folder inside gen/
ALT_KINDS = ("photo", "person", "broll", "image", "website", "screenshot")  # shots that get other choices
FIND_LEAD = """() => {
  const box = r => r && ({x: r.left + window.scrollX, y: r.top + window.scrollY, w: r.width, h: r.height});
  const h1 = document.querySelector('article h1, main h1, h1');
  const imgs = [...document.querySelectorAll('article img, main img, figure img, picture img, img')]
    .map(im => ({im, r: im.getBoundingClientRect()}))
    .filter(o => o.r.width >= 480 && o.r.height >= 260 && o.r.top + window.scrollY < 3200
                 && o.r.height < window.innerHeight * 0.9 && getComputedStyle(o.im).position !== 'fixed'
                 && (o.im.naturalWidth || 0) >= 480 && !/logo|avatar|icon|sprite|ad[s_-]/i.test(o.im.className + ' ' + (o.im.alt || '')));
  imgs.sort((a, b) => b.r.width * b.r.height - a.r.width * a.r.height);
  const best = imgs[0];
  return {img: best ? box(best.r) : null, h1: h1 ? box(h1.getBoundingClientRect()) : null,
          title: h1 ? h1.innerText.trim().slice(0, 200) : document.title.slice(0, 200),
          width: document.documentElement.clientWidth};
}"""
HIDE_ADS = """() => { let n = 0;
  for (const el of document.querySelectorAll('iframe, ins, [aria-label*="dvertis" i], [id*="google_ads"], [class*="sponsor" i]')) { el.style.visibility = 'hidden'; n++; }
  for (const el of document.querySelectorAll('[id], [class]')) {
    const name = (el.id + ' ' + (typeof el.className === 'string' ? el.className : '')).toLowerCase();
    if (/(^|[\\s_-])(ad|ads|advert|advertisement|adslot|ad-slot|dfp|banner-ad)([\\s_-]|$)/.test(name) && !el.querySelector('h1')) { el.style.visibility = 'hidden'; n++; }
  }
  return n; }"""
DISMISS = ("Accept all", "Accept All", "Accept all cookies", "Accept All Cookies", "Accept Cookies", "Allow all", "Allow All",
           "I Accept", "Accept", "I agree", "Agree", "Got it", "OK", "Close", "No thanks", "Continue")


def cfg(p: dict | None = None) -> dict:
    """The channel's photo_hunt settings, or {} when the channel has not opted in."""
    if p is None:
        from pipeline import profile
        p = profile.load()
    c = p.get("photo_hunt") or {}
    return c if c.get("enabled") else {}


def on() -> bool:
    return bool(cfg()) and os.environ.get("PHOTO_HUNT", "1") != "0"


def checks(default: int) -> int:
    return int(cfg().get("checks") or default) if on() else default


def _hosts_match(h: str, domains: list[str]) -> bool:
    h = h.lower().removeprefix("www.")
    return any(h == d or h.endswith("." + d) for d in domains)


def _dedupe(items: list[tuple[str, str]]) -> list[tuple[str, str]]:
    seen, out = set(), []
    for img, credit in items:
        if img and img not in seen:
            seen.add(img)
            out.append((img, credit))
    return out


GENERIC = {"building", "buildings", "tower", "towers", "headquarters", "hq", "office", "offices", "campus", "complex",
           "mall", "port", "airport", "station", "bridge", "monument", "museum", "park", "market", "road", "street"}
JOINERS = {"of", "the", "and", "for", "in", "at", "on", "de", "al", "el", "bin", "&"}


def short_query(query: str) -> str:
    """The words that name the thing: up to and including its first kind-word ('DIFC Gate building Dubai at night' ->
    'DIFC Gate building', 'State Bank of Pakistan building Karachi' -> 'State Bank of Pakistan building'), else the first
    three words - never ending on 'of'/'the' (22 Dec: 'State Bank of' found US banks)."""
    words = [w for w in re.split(r"\s+", query.strip()) if w]
    if len(words) <= 3:
        return ""
    for i, w in enumerate(words):
        if i >= 1 and w.lower() in GENERIC:
            cut = words[:i + 1]
            return " ".join(cut) if len(cut) < len(words) else ""
    n = 3
    while n < len(words) and words[n - 1].lower() in JOINERS:
        n += 1
    return " ".join(words[:n]) if n < len(words) else ""


def photo_candidates(query: str, domain: str = "", wide: bool = True) -> list[tuple[str, str]]:
    """(image url, credit) in the order they are tried. Only sources whose photos may be shown: the shot's official
    site, official press offices, Wikimedia Commons, NASA (space) and Openverse (commercial licences)."""
    from pipeline import real_assets as R
    c = cfg()
    out: list[tuple[str, str]] = []
    if domain:
        for it in R.brave_images(f"{query} site:{domain}"):
            if R.host(it["page"]).endswith(R.host("https://" + domain)) or domain in it["img"]:
                out.append((it["img"], R.host("https://" + domain)))
    press = [d.lower() for d in c.get("press_domains") or []]
    if press and wide:
        q = f"{query} (" + " OR ".join(f"site:{d}" for d in press[:12]) + ")"
        for it in R.brave_images(q, 30):
            h = R.host(it["page"]) or R.host(it["img"])
            if _hosts_match(h, press):
                out.append((it["img"], h.removeprefix("www.")))
    for it in R.brave_images(f"{query} site:commons.wikimedia.org", 30)[:int(c.get("commons") or 12)]:
        if any(h in R.host(it["img"]) for h in R.SAFE_PHOTO_HOSTS):
            out.append((it["img"], "Wikimedia Commons"))
    if not any(credit == "Wikimedia Commons" for _, credit in out):  # Brave found none or is out of quota (22 Dec)
        out += [(it["img"], "Wikimedia Commons") for it in R.commons_images(query, int(c.get("commons") or 12))]
    if R.SPACE_RE.search(query):
        out = [(x["img"], x["credit"]) for x in R.nasa_media(query)[:4]] + out
    out += [(x["img"], x["credit"]) for x in R.openverse_images(query)[:int(c.get("openverse") or 15)]]
    out = _dedupe(out)
    if wide and len(out) < 8 and (sq := short_query(query)):
        print(f"photo hunt '{query}': only {len(out)} candidates - also searching '{sq}'")
        out = _dedupe(out + photo_candidates(sq, "", wide=False))
    print(f"photo hunt '{query}': {len(out)} candidates")
    return out


def web_results(query: str, domains: list[str], count: int = 15) -> list[dict]:
    """Brave web search limited to the given sites: [{url, title}] on those hosts only."""
    import requests
    key = os.environ.get("BRAVE_API_KEY")
    if not key or not domains:
        return []
    q = f"{query} (" + " OR ".join(f"site:{d}" for d in domains[:12]) + ")"
    try:
        r = requests.get("https://api.search.brave.com/res/v1/web/search", params={"q": q, "count": count, "safesearch": "strict"},
                         headers={"X-Subscription-Token": key, "Accept": "application/json"}, timeout=25)
    except requests.RequestException as e:
        print(f"photo hunt web search error: {e}")
        return []
    if r.status_code != 200:
        print(f"photo hunt web search {r.status_code}")
        from pipeline import real_assets as R
        R.search_status(r.url or "https://api.search.brave.com/", r.status_code)
        return []
    from pipeline.real_assets import host
    out = []
    for it in (r.json().get("web") or {}).get("results", []):
        u = it.get("url", "")
        if u.startswith("https://") and _hosts_match(host(u), domains):
            out.append({"url": u, "title": it.get("title", "")})
    return out


def clip_box(lead: dict, vw: float, vh: float) -> dict | None:
    """The 4:3 part of the page to capture: the headline and the lead photo together when they fit, else centred on the
    photo. None when the page has no lead photo or most of it would fall outside the capture."""
    img, h1 = lead.get("img"), lead.get("h1")
    if not img or vw <= 0:
        return None
    # the article column only (headline + photo), never the sidebar with its ads
    left = max(0.0, min(img["x"], h1["x"] if h1 and h1.get("w") else img["x"]) - 30)
    right = min(vw, max(img["x"] + img["w"], h1["x"] + h1["w"] if h1 and h1.get("w") else 0) + 30)
    width = right - left
    if width < 480:
        return None
    ch = round(width * 0.75)
    def seen_at(top: float) -> float:
        return max(0.0, min(img["y"] + img["h"], top + ch) - max(img["y"], top))
    if h1 and h1.get("h") and h1["y"] < img["y"] and seen_at(max(0.0, h1["y"] - 30)) >= 0.6 * img["h"]:
        top = max(0.0, h1["y"] - 30)  # the headline on top (it proves the story), most of the photo below it
    else:
        top = max(0.0, img["y"] + img["h"] / 2 - ch / 2)
    if vh:
        top = min(top, max(0.0, vh - ch))
    seen = max(0.0, min(img["y"] + img["h"], top + ch) - max(img["y"], top))
    if seen < 0.6 * min(img["h"], ch):
        return None
    return {"x": round(left), "y": round(top), "width": round(width), "height": ch}


def _open(browser, url: str):
    from pipeline import real_assets as R
    ctx = browser.new_context(viewport={"width": 1200, "height": 1600}, device_scale_factor=2, user_agent=R.UA["User-Agent"],
                              locale="en-US")
    page = ctx.new_page()
    resp = page.goto(url, wait_until="domcontentloaded", timeout=35000)
    page.wait_for_timeout(2500)
    for label in DISMISS:
        try:
            page.get_by_role("button", name=label, exact=True).first.click(timeout=500)
        except Exception:  # noqa: BLE001
            pass
    page.keyboard.press("Escape")
    page.mouse.wheel(0, 900)  # lazy photos load on scroll
    page.wait_for_timeout(1200)
    page.evaluate("window.scrollTo(0, 0)")
    page.wait_for_timeout(600)
    R.clear_overlays(page)
    return ctx, page, resp


def capture(url: str, out: Path, browser) -> dict | None:
    """Screenshot one article: headline + lead photo. Never past a bot wall, login or error page."""
    from pipeline import real_assets as R
    ctx = None
    try:
        ctx, page, resp = _open(browser, url)
        if (resp and resp.status >= 400) or R._blocked(page):
            print(f"  press page blocked/empty: {url}")
            return None
        lead = page.evaluate(FIND_LEAD)
        box = clip_box(lead, lead.get("width") or 1200, page.evaluate("document.documentElement.scrollHeight"))
        if not box:
            print(f"  press page has no lead photo: {url}")
            return None
        R.clear_overlays(page)
        page.evaluate(HIDE_ADS)  # ad frames and ad slots are blanked, never shown in a reel
        png = page.screenshot(clip=box, full_page=True)
        p = out.with_suffix(".png")
        p.write_bytes(png)
        return {"src": p.name, "url": url, "captured": datetime.now(timezone.utc).strftime("%b %d, %Y"), "via": "live",
                "source": R.host(url).removeprefix("www."), "title": lead.get("title", "")}
    except Exception as e:  # noqa: BLE001 - one page never breaks the reel
        print(f"  press page failed {url}: {str(e)[:160]}")
        return None
    finally:
        if ctx:
            ctx.close()


def press_page(query: str, line: str, out: Path, browser, used: set | None = None, check: bool = True,
               skip: set | None = None) -> dict | None:
    """The real article about `query` on a news or official site, captured in the bot's browser (headline + lead photo)."""
    from pipeline import real_assets as R
    c = cfg()
    domains = [d.lower() for d in c.get("news_domains") or []]
    if not domains or browser is None:
        return None
    skip = skip if skip is not None else set()
    for res in web_results(query, domains)[:int(c.get("pages") or 3)]:
        if res["url"] in skip or (used is not None and res["url"] in used):
            continue
        skip.add(res["url"])
        shot = capture(res["url"], out, browser)
        if not shot:
            continue
        if check and os.environ.get("PHOTO_CHECK", "1") != "0" and \
                not R._photo_ok((out.parent / shot["src"]).read_bytes(), out, query, line):
            (out.parent / shot["src"]).unlink(missing_ok=True)
            continue
        if used is not None:
            used.add(res["url"])
        print(f"  press page for '{query}': {res['url']}")
        return shot
    return None


def beat_query(b: dict) -> str:
    """What to look for on a shot: its photo words, the person, the label or the brand; '' = nothing concrete."""
    q = b.get("query") or (f"{b['person_name']} {b.get('role', '')}".strip() if b.get("person_name") else "") \
        or b.get("label") or b.get("brand") or ""
    return str(q).strip()


def alternatives(i: int, b: dict, line: str, browser, used: set | None = None) -> list[dict]:
    """Up to `alternatives` other real pictures for beat i: photos first, then `alt_pages` page screenshots.
    Not checked by Claude (the owner chooses); never a photo already placed in this reel or a banned one."""
    from pipeline import real_assets as R
    from pipeline import shared_library as SL
    c = cfg()
    q = beat_query(b)
    if not c or not q:
        return []
    most, pages = int(c.get("alternatives") or 6), int(c.get("alt_pages") or 1)
    folder = GEN / ALTS
    folder.mkdir(parents=True, exist_ok=True)
    placed = {u for u in (used or set()) if isinstance(u, str)}
    hashes = {u for u in (used or set()) if isinstance(u, int)}
    found: list[dict] = []
    for img, credit in photo_candidates(q, b.get("domain", "")):
        if len(found) >= most - pages:
            break
        img = R.full_size(img)
        if img in placed:
            continue
        if R.dead(img):  # a site that keeps failing is skipped for the rest of the run
            continue
        hdrs = R.WIKI_UA if any(h in R.host(img) for h in ("wikimedia.org", "wikipedia.org", "flickr.com")) else R.UA
        import requests
        try:
            r = requests.get(img, headers=hdrs, timeout=25)
        except (requests.ConnectionError, requests.Timeout) as e:
            R._failed(img, e)
            continue
        except Exception:  # noqa: BLE001
            continue
        if r.status_code != 200 or not R._valid_image(r.content, 500)[0] or SL.is_banned(r.content, img):
            continue
        h = R.dhash(r.content)
        if R.same_photo(h, hashes):
            continue
        p = R.save_image(r.content, folder / f"b{i}_{len(found) + 1}", 500)
        if p:
            hashes.add(h)
            found.append({"type": "photo", "src": f"gen/{ALTS}/{p.name}", "source": credit, "img": img})
    tried: set = set()
    for _ in range(pages):
        if len(found) >= most:
            break
        shot = press_page(q, line, folder / f"b{i}_{len(found) + 1}", browser, check=False, skip=tried)
        if shot:
            found.append({"type": "website", "src": f"gen/{ALTS}/{shot['src']}", "source": shot["source"], "url": shot["url"],
                          "captured": shot["captured"]})
    print(f"beat {i}: {len(found)} other real picture(s) kept for the storyboard")
    return found


def save(alts: dict[int, list[dict]]) -> None:
    (GEN / "alts.json").write_text(json.dumps({str(k): v for k, v in alts.items() if v}, indent=1))


def load() -> dict[str, list[dict]]:
    try:
        return json.loads((GEN / "alts.json").read_text())
    except (OSError, ValueError):
        return {}


def for_shot(shot: dict) -> list[dict]:
    from pipeline.build_edl import beat_index
    n = beat_index(shot)
    return [a for a in load().get(str(n), []) if (GEN.parent / a["src"]).is_file()] if n is not None else []


def pick(shot: dict, k: str | int) -> dict | None:
    """The k-th choice (1-based) for this shot, as the fields a shot takes; None when it is not there."""
    alts = for_shot(shot)
    try:
        a = alts[int(str(k).strip()) - 1]
    except (ValueError, IndexError):
        return None
    if a["type"] == "website":
        return {"type": "website", "src": a["src"], "url": a.get("url"), "captured": a.get("captured"), "via": "live",
                "source": a.get("source")}
    return {"type": "photo", "src": a["src"], "cut": False, "source": a.get("source")}


def sheet(shot: dict, out: Path) -> Path | None:
    """A numbered contact sheet of the shot's choices (3 across), for the storyboard card. None when there are none."""
    from PIL import Image, ImageDraw, ImageFont
    loaded = []
    for n, a in enumerate(for_shot(shot), 1):  # only pictures that open (no grey hole); each keeps its Use-n number
        try:
            loaded.append((n, a, Image.open(GEN.parent / a["src"]).convert("RGB")))
        except Exception:  # noqa: BLE001
            continue
    if not loaded:
        return None
    # as wide as the pictures it holds (owner, 22 Dec: one photo on a 3-wide sheet left a big blank area)
    cw, chh, cols = 360, 270, min(3, len(loaded))
    rows = (len(loaded) + cols - 1) // cols
    canvas = Image.new("RGB", (cols * cw + (cols + 1) * 8, rows * chh + (rows + 1) * 8), (245, 245, 245))
    draw = ImageDraw.Draw(canvas)
    try:
        font = ImageFont.truetype("DejaVuSans-Bold.ttf", 34)
    except OSError:
        font = ImageFont.load_default()
    for k, (num, a, im) in enumerate(loaded):
        s = max(cw / im.width, chh / im.height)
        im = im.resize((max(cw, round(im.width * s)), max(chh, round(im.height * s))))
        left, top = (im.width - cw) // 2, (im.height - chh) // 3
        im = im.crop((left, top, left + cw, top + chh))
        x, y = 8 + (k % cols) * (cw + 8), 8 + (k // cols) * (chh + 8)
        canvas.paste(im, (x, y))
        draw.rectangle((x, y, x + 56, y + 50), fill=(200, 0, 30))
        draw.text((x + 16, y + 6), str(num), fill="white", font=font)
        if a["type"] == "website":
            draw.rectangle((x, y + chh - 30, x + cw, y + chh), fill=(18, 18, 18))
            draw.text((x + 8, y + chh - 26), f"page: {a.get('source', '')}"[:40], fill="white")
    out.parent.mkdir(parents=True, exist_ok=True)
    canvas.save(out, "PNG")
    return out


def describe(shot: dict) -> str:
    alts = for_shot(shot)
    if not alts:
        return ""
    parts = [f"{k + 1} {'page ' if a['type'] == 'website' else ''}{a.get('source', '')}"[:40] for k, a in enumerate(alts)]
    return "🔎 Other real pictures found (sheet attached) - tap a number to use one: " + " · ".join(parts)
