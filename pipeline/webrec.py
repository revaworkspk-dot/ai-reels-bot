"""Record a website (owner, 16 Dec 2026, decision 232): a link pasted on a storyboard shot becomes that shot's clip.

The page opens in a phone-sized Chrome (390 px wide at 3x pixels, a real mobile Chrome user agent), cookie banners and
pop-ups are dismissed (the same clicks and clean-up as the page captures, real_assets.website), and the bot "scrolls like a
person": a short look at the top, then smooth flicks (fast start, long soft stop) to the headings and key lines, short
pauses on each, and a longer stop on the owner's focus words when given. Every frame is a real screenshot taken at its
scroll position (30 fps), so the motion is smooth whatever the runner's speed. A browser bar with only the site's name sits
on top (the address never shows anywhere else - sources stay in the caption), and the clip is 1080x1920, muted, exactly
the shot's length. It then goes through the same path as an uploaded video (reedit.upload_shot / decision 230).

Bot walls and sign-ins are respected: a page that blocks automated browsers, asks to sign in or answers an error is not
recorded (no archive copy, no tricks) and the owner is told on the card. Runs in GitHub Actions only (Playwright).

  python pipeline/webrec.py <url> [focus words] [seconds]     # a local try: writes work/webrec/try.mp4
"""
from __future__ import annotations

import hashlib
import ipaddress
import json
import math
import random
import re
import shutil
import subprocess
import sys
from pathlib import Path
from urllib.parse import urlparse

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from pipeline import real_assets as R  # noqa: E402

VIEW_W, DPR = 390, 3                  # an iPhone-sized phone (390x844 screen), 3x pixels
SCREEN_H = 844
OUT_W, OUT_H, BAR_H = 1080, 1920, 150  # the clip; the browser bar on top (about Chrome's 56 px at this scale)
VIEW_H = round((OUT_H - BAR_H) * VIEW_W / OUT_W)  # 639 css px of page: what a 844 px phone shows under Chrome's bars
FPS = 30
MAX_SECONDS = 30.0
MOBILE_UA = ("Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) "
             "Chrome/131.0.0.0 Mobile Safari/537.36")


class Blocked(Exception):
    """The page cannot be recorded honestly (bot wall, sign-in, error page): the message is shown to the owner."""


# ---------------------------------------------------------------- the link
def safe_url(url: str) -> str:
    """A public http(s) page, or ValueError. No local or private addresses (the runner's own network)."""
    u = str(url or "").strip()
    if u and not re.match(r"^https?://", u, re.I):
        u = "https://" + u
    p = urlparse(u)
    host = (p.hostname or "").lower()
    if p.scheme not in ("http", "https") or not host or "." not in host or len(u) > 1000 or re.search(r"\s", u):
        raise ValueError("that is not a web address - paste the full link, e.g. https://www.difc.ae/business")
    if host == "localhost" or host.endswith((".local", ".internal", ".localhost")):
        raise ValueError("that address is not a public website")
    try:
        ip = ipaddress.ip_address(host)
        if not ip.is_global:
            raise ValueError("that address is not a public website")
    except ValueError as e:
        if "public" in str(e):
            raise
    return u


def host_of(url: str) -> str:
    return re.sub(r"^www\.", "", (urlparse(url).hostname or "").lower())


def focus_list(text: str) -> list[str]:
    """The owner's focus words: one phrase, or several split by commas, semicolons or new lines (at most 3)."""
    parts = [re.sub(r"\s+", " ", p).strip(" .\"'") for p in re.split(r"[,;\n]+", str(text or ""))]
    return [p[:120] for p in parts if len(p) >= 2][:3]


# ---------------------------------------------------------------- the scroll plan (pure, tested)
def ease(t: float, peak: float = 0.3) -> float:
    """A thumb's flick: speeds up over the first 30 %, then glides to a soft stop (velocity is a triangle)."""
    t = min(1.0, max(0.0, t))
    return t * t / peak if t <= peak else 1 - (1 - t) ** 2 / (1 - peak)


def move_time(dist: float) -> float:
    """Seconds for one scroll of `dist` css px: short hops are quick, long ones a little slower (never a jump)."""
    return min(1.6, max(0.6, 0.45 + abs(dist) / 1600))


PAUSE = {"focus": 1.3, "heading": 0.8, "row": 0.55}  # seconds: a key line is read, a heading glanced at, a row skimmed


def plan(seconds: float, max_scroll: float, stops: list[dict], seed: str = "", long_look: bool = False) -> list[tuple[float, float, float, float]]:
    """Segments (t0, t1, y0, y1) covering 0..seconds: holds (y0 == y1) and eased moves.

    stops: [{"y": document y, "focus": bool, "row": bool}] - the line is brought to about a quarter down the screen.
    Focus lines are always visited (headings and rows BEFORE them only when time allows) and are a stop, not the end:
    after them the clip carries on into the content - headings, then table rows, list items and cards about a screen
    apart, "several rows deep" (owner, 16 Dec: the MoF list stopped on its first company). It ends on a focus line only
    when nothing follows in time. With no stops the page glides down slowly with one pause. long_look: a longer opening
    look (the focus line is already on the first screen)."""
    D = max(0.5, float(seconds))
    rnd = random.Random(hashlib.sha1(seed.encode()).hexdigest())
    jit = lambda x: x * rnd.uniform(0.88, 1.12)  # noqa: E731 - people never pause for exactly the same time
    if max_scroll < 40:  # the page fits the screen: hold it
        return [(0.0, D, 0.0, 0.0)]
    top = lambda y: min(max_scroll, max(0.0, float(y) - VIEW_H * 0.26))  # noqa: E731
    kind = lambda s: "focus" if s.get("focus") else "row" if s.get("row") else "heading"  # noqa: E731
    rank = {"focus": 0, "heading": 1, "row": 2}
    seen: list[dict] = []
    for st in sorted(stops, key=lambda x: (x["y"], rank[kind(x)])):
        t, k = top(st["y"]), kind(st)
        if t < VIEW_H * 0.3 and k != "focus":
            continue  # already on the first screen
        gap = VIEW_H * (0.8 if k == "row" else 0.35)  # rows: about one stop per screen, not one per row
        near = [n for n, x in enumerate(seen) if abs(x["y"] - t) < (gap if k == "row" or x["kind"] == "row" else VIEW_H * 0.35)]
        if near:
            if rank[k] < rank[seen[near[0]]["kind"]]:
                seen[near[0]] = {"y": t, "kind": k}
            continue
        seen.append({"y": t, "kind": k})
    targets = sorted(seen, key=lambda x: x["y"])
    focus = [x for x in targets if x["kind"] == "focus"]
    lead = min(1.8, 0.25 * D) if long_look else min(1.1, 0.15 * D)
    if not targets:  # nothing to stop on: a slow glide with one pause (people stop to read)
        far = min(max_scroll, 110 * (D - lead))
        if far < 40:
            return [(0.0, D, 0.0, 0.0)]
        rest = D - lead
        m1, p, m2 = rest * 0.4, min(0.8, rest * 0.15), rest * 0.3
        mid = far * 0.5
        return [(0.0, lead, 0.0, 0.0), (lead, lead + m1, 0.0, mid), (lead + m1, lead + m1 + p, mid, mid),
                (lead + m1 + p, lead + m1 + p + m2, mid, far), (lead + m1 + p + m2, D, far, far)]
    route, y, t = [], 0.0, lead
    last_focus = focus[-1]["y"] if focus else -1.0
    need = (move_time(last_focus) + PAUSE["focus"] * len(focus)) if focus else 0.0  # time kept for the focus lines
    for tg in targets:
        mt, pause = move_time(tg["y"] - y), jit(PAUSE[tg["kind"]])
        left_after = D - (t + mt + pause)
        before_focus = tg["y"] < last_focus
        if tg["kind"] != "focus" and (left_after < 0.3 or (before_focus and left_after < need)):
            if before_focus:
                continue  # skip it: the focus line needs the time
            break  # the shot is over
        route.append((tg, mt, pause))
        t, y = t + mt + pause, tg["y"]
        if tg["kind"] == "focus":
            need = max(0.0, need - (mt + pause))
    if not route:
        tg = focus[0] if focus else targets[0]
        route = [(tg, move_time(tg["y"]), 1.0)]
    total = lead + sum(mt + p for _, mt, p in route)
    k = min(1.0, (D - 0.2) / total) if total > D - 0.2 else 1.0  # too long: everything a bit quicker (moves never under 0.35 s)
    segs, t, y = [], 0.0, 0.0
    segs.append((0.0, lead * k, 0.0, 0.0))
    t = lead * k
    for tg, mt, p in route:
        mt = max(0.35, mt * k)
        segs.append((t, t + mt, y, tg["y"]))
        t, y = t + mt, tg["y"]
        segs.append((t, t + p * k, y, y))
        t += p * k
    if t < D:
        tail, ends_on_focus = D - t, route[-1][0]["kind"] == "focus"
        rows_left = any(x["kind"] == "row" and x["y"] > y + 40 for x in targets)
        if not ends_on_focus and tail > (0.8 if rows_left else 1.2) and y < max_scroll - 40:
            # keep reading instead of a frozen frame: a steady skim down a list or table, else a gentle drift
            segs.append((t, D, y, min(max_scroll, y + (360 if rows_left else 70) * tail)))
        else:
            segs.append((t, D, y, y))
    segs[-1] = (segs[-1][0], D, segs[-1][2], segs[-1][3])
    return [s for s in segs if s[1] - s[0] > 1e-6]


def position(segs: list[tuple[float, float, float, float]], t: float) -> float:
    for t0, t1, y0, y1 in segs:
        if t0 <= t <= t1:
            if y0 == y1 or t1 <= t0:
                return y0
            p = (t - t0) / (t1 - t0)
            slow = abs(y1 - y0) / (t1 - t0) < 400  # a reading drift or skim: even speed with soft ends
            e = (1 - math.cos(p * math.pi)) / 2 if slow else ease(p)
            return y0 + (y1 - y0) * e
    return segs[-1][3] if segs else 0.0


# ---------------------------------------------------------------- in the browser
# The element that really scrolls: usually the page itself, but some sites lock the page and scroll <body> or a wrapper.
_SCROLLER = """const scroller = () => { const d = document.scrollingElement || document.documentElement;
    if (d.scrollHeight - d.clientHeight > 40) return d;
    let best = d, room = 0;
    for (const el of document.querySelectorAll('body, body *')) {
      const r = el.scrollHeight - el.clientHeight; if (r <= room + 40 || el.clientWidth < innerWidth * 0.8) continue;
      if (!/(auto|scroll|overlay)/.test(getComputedStyle(el).overflowY)) continue;
      best = el; room = r;
    }
    return best; };
  const isPage = (el) => el === (document.scrollingElement || document.documentElement);"""

_STOPS_JS = """([phrases, minPx]) => {
  """ + _SCROLLER + """
  const sc = scroller(), top0 = isPage(sc) ? 0 : sc.getBoundingClientRect().top;
  const out = {focus: [], lines: []}, sy = (isPage(sc) ? scrollY : sc.scrollTop) - top0;
  const visible = (el) => { if (!el || !el.offsetParent) return false; const cs = getComputedStyle(el);
    return cs.visibility !== 'hidden' && +cs.opacity > 0.05; };
  for (const phrase of phrases) {
    const words = phrase.trim().split(/\\s+/).map(w => w.replace(/[.*+?^${}()|[\\]\\\\]/g, '\\\\$&'));
    const re = new RegExp(words.join('\\\\s+'), 'i');
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    let n; const hits = [];
    while ((n = walker.nextNode()) && hits.length < 6) {
      const m = re.exec(n.textContent); if (!m || !visible(n.parentElement)) continue;
      const r = document.createRange(); r.setStart(n, m.index); r.setEnd(n, m.index + m[0].length);
      const b = r.getBoundingClientRect(); if (b.width < 2 || b.height < 2) continue;
      hits.push({y: b.top + sy, text: m[0]});
    }
    if (hits.length) out.focus.push(hits);
  }
  for (const el of document.querySelectorAll('h1, h2, h3, [role=heading], blockquote, p, li')) {
    if (!visible(el)) continue;
    const b = el.getBoundingClientRect(), text = (el.innerText || '').trim();
    if (b.height < 8 || text.length < 3 || b.width < innerWidth * 0.4) continue;
    const size = parseFloat(getComputedStyle(el).fontSize) || 0, weight = +getComputedStyle(el).fontWeight || 400;
    const tag = el.tagName.toLowerCase(), heading = /^h[1-3]$/.test(tag) || el.getAttribute('role') === 'heading';
    if (!heading && tag !== 'blockquote' && !(size >= minPx && weight >= 500)) continue;  // a key line: large and heavy
    out.lines.push({y: b.top + sy, text: text.slice(0, 60), size});
  }
  // content: table rows, list items and cards (the list or table a page is about), at most 300
  out.rows = [];
  for (const el of document.querySelectorAll('tbody tr, table tr, main li, article li, [role=row], [class*=card], [class*=item], [class*=result], [class*=provider], [class*=tile]')) {
    if (out.rows.length >= 300 || !visible(el)) continue;
    const b = el.getBoundingClientRect();
    if (b.height < 24 || b.height > 700 || b.width < innerWidth * 0.5 || (el.innerText || '').trim().length < 3) continue;
    if (el.closest('header, nav, footer, [role=navigation]')) continue;
    out.rows.push(Math.round(b.top + sy));
  }
  out.maxScroll = Math.max(0, sc.scrollHeight - sc.clientHeight);
  return out;
}"""

_GOTO_JS = """(y) => new Promise((done) => {
  """ + _SCROLLER + """
  const sc = window.__recScroller && window.__recScroller.isConnected ? window.__recScroller : (window.__recScroller = scroller());
  sc.style.scrollBehavior = 'auto'; document.documentElement.style.scrollBehavior = 'auto';
  if (isPage(sc)) window.scrollTo(0, y); else sc.scrollTop = y;
  requestAnimationFrame(() => requestAnimationFrame(() => done(isPage(sc) ? scrollY : sc.scrollTop))); })"""

_EAGER_JS = """() => { for (const im of document.querySelectorAll('img[loading=lazy], iframe[loading=lazy]')) im.loading = 'eager';
  for (const v of document.querySelectorAll('video')) { try { v.muted = true; } catch (e) {} } }"""

_LOGIN_JS = """() => { const pw = [...document.querySelectorAll('input[type=password]')].some(e => e.offsetParent);
  return {pw, text: (document.body ? document.body.innerText : '').length, url: location.href}; }"""

LOGIN_URL = re.compile(r"/(log-?in|sign-?in|signin|auth|sso|account/login|session)(/|\?|$)|[?&](returnurl|redirect_uri|next)=", re.I)


def dismiss(page) -> None:
    """Cookie banners and pop-ups: press the usual 'accept / close' buttons, Escape, then remove what still covers the page."""
    for label in ("Accept all", "Accept All", "Accept all cookies", "Accept All Cookies", "Accept Cookies", "Allow all", "Allow All",
                  "Allow all cookies", "I Accept", "Accept", "I agree", "Agree", "Got it", "OK", "Close", "No thanks", "Continue",
                  "Dismiss", "Not now", "Maybe later"):
        try:
            page.get_by_role("button", name=label, exact=True).first.click(timeout=500)
        except Exception:  # noqa: BLE001
            pass
    try:
        page.keyboard.press("Escape")
    except Exception:  # noqa: BLE001
        pass
    R.clear_overlays(page)


def check_open(page, resp, url: str) -> None:
    """Raise Blocked when the page is a bot wall, a sign-in or an error. Never tries to get past one."""
    status = resp.status if resp else 0
    if status in (401, 407):
        raise Blocked("asks for a sign-in")
    if status in (403, 429, 503) or (status >= 400 and R._blocked(page)):
        raise Blocked(f"does not let automated browsers in (it answered {status})")
    if status >= 400:
        raise Blocked(f"answered with an error ({status})")
    try:
        info = page.evaluate(_LOGIN_JS)
    except Exception:  # noqa: BLE001
        info = {"pw": False, "text": 9999, "url": url}
    moved_to_login = bool(LOGIN_URL.search(urlparse(info.get("url") or "").path + "?" + (urlparse(info.get("url") or "").query or ""))) \
        and not LOGIN_URL.search(urlparse(url).path + "?" + (urlparse(url).query or ""))
    if moved_to_login or (info.get("pw") and info.get("text", 0) < 2500):
        raise Blocked("asks for a sign-in")
    if R._blocked(page):
        raise Blocked("shows a robot check or too little to record")


def pick_stops(found: dict) -> tuple[list[dict], bool, bool]:
    """(stops for plan(), focus found, focus already on the first screen). Headings and key lines, plus the focus phrases
    the page really has: of a phrase's matches, the first one below the opening screen (a phrase that is also in the page's
    intro line would otherwise freeze the clip on the top), else the first. A focus line on the first screen is read in a
    longer opening look, and the clip then scrolls on through the headings."""
    stops, early, got = [], False, False
    for hits in found.get("focus") or []:
        hits = hits if isinstance(hits, list) else [hits]
        if not hits:
            continue
        got = True
        h = next((x for x in hits if x["y"] > VIEW_H * 0.6), hits[0])
        if h["y"] <= VIEW_H * 0.6:
            early = True
        else:
            stops.append({"y": h["y"], "focus": True})
    stops += [{"y": ln["y"], "focus": False} for ln in found.get("lines") or []]
    stops += [{"y": y, "focus": False, "row": True} for y in sorted(set(found.get("rows") or []))]
    return stops, got, early


# ---------------------------------------------------------------- the browser bar
def _font(size: int):
    from PIL import ImageFont
    for f in ("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", "/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf",
              "/usr/share/fonts/truetype/noto/NotoSans-Regular.ttf"):
        if Path(f).is_file():
            return ImageFont.truetype(f, size)
    return ImageFont.load_default(size=size)


def bar_png(host: str, out: Path, light: bool = True) -> Path:
    """A plain mobile browser bar: a rounded address pill with a lock and the site's name only (decision 232)."""
    from PIL import Image, ImageDraw
    s = 2  # drawn at 2x, then scaled down: smooth edges
    bg, pill, ink, lock = (("#f1f3f4", "#ffffff", "#3c4043", "#5f6368") if light else ("#202124", "#303134", "#e8eaed", "#9aa0a6"))
    im = Image.new("RGB", (OUT_W * s, BAR_H * s), bg)
    d = ImageDraw.Draw(im)
    d.rounded_rectangle([36 * s, 30 * s, (OUT_W - 36) * s, (BAR_H - 30) * s], radius=45 * s, fill=pill)
    f = _font(40 * s)
    text = host[:40]
    tw = d.textlength(text, font=f)
    lw = 26 * s  # the lock: a body and a shackle
    x0 = (OUT_W * s - (tw + lw + 18 * s)) / 2
    cy = BAR_H * s / 2
    d.rounded_rectangle([x0, cy - 4 * s, x0 + lw, cy + 18 * s], radius=4 * s, fill=lock)
    d.arc([x0 + 5 * s, cy - 20 * s, x0 + lw - 5 * s, cy + 6 * s], 180, 360, fill=lock, width=4 * s)
    d.text((x0 + lw + 18 * s, cy), text, font=f, fill=ink, anchor="lm")
    im.resize((OUT_W, BAR_H), Image.LANCZOS).save(out)
    return out


# ---------------------------------------------------------------- the recording
def encode(frames: Path, bar: Path, out: Path) -> Path:
    page_h = OUT_H - BAR_H
    cmd = ["ffmpeg", "-y", "-v", "error", "-framerate", str(FPS), "-i", str(frames / "%05d.jpg"), "-i", str(bar), "-filter_complex",
           f"[0:v]scale={OUT_W}:-2:flags=lanczos,crop={OUT_W}:{page_h}:0:0,setsar=1[p];[1:v]scale={OUT_W}:{BAR_H},setsar=1[b];"
           f"[b][p]vstack=inputs=2,format=yuv420p[v]", "-map", "[v]", "-an", "-r", str(FPS),
           "-c:v", "libx264", "-preset", "veryfast", "-crf", "20", "-movflags", "+faststart", str(out)]
    if subprocess.run(cmd, check=False).returncode != 0 or not out.is_file() or out.stat().st_size < 1000:
        raise RuntimeError("the recording could not be encoded")
    return out


def record(url: str, focus: str, seconds: float, out: Path, light: bool = True, browser=None) -> dict:
    """Record `url` scrolling like a person for `seconds` into `out` (.mp4, 1080x1920, no sound).
    Returns {src, url, host, seconds, focus_found, stops, poster}. Raises Blocked or ValueError (shown to the owner)."""
    url = safe_url(url)
    secs = min(MAX_SECONDS, max(1.0, float(seconds)))
    out = out.with_suffix(".mp4")
    work = out.with_name(out.stem + "_frames")
    shutil.rmtree(work, ignore_errors=True)
    work.mkdir(parents=True)
    phrases = focus_list(focus)
    own = browser is None
    pw = None
    if own:
        from playwright.sync_api import sync_playwright
        pw = sync_playwright().start()
        browser = pw.chromium.launch()
    ctx = browser.new_context(viewport={"width": VIEW_W, "height": VIEW_H}, screen={"width": VIEW_W, "height": SCREEN_H},
                              device_scale_factor=DPR, is_mobile=True, has_touch=True, user_agent=MOBILE_UA, locale="en-US",
                              color_scheme="light")
    try:
        page = ctx.new_page()
        try:
            resp = page.goto(url, wait_until="domcontentloaded", timeout=40000)
        except Exception as e:  # noqa: BLE001
            raise Blocked(f"did not open ({str(e).splitlines()[0][:80]})") from e
        try:
            page.wait_for_load_state("networkidle", timeout=8000)
        except Exception:  # noqa: BLE001
            pass
        page.wait_for_timeout(1500)
        dismiss(page)
        check_open(page, resp, url)
        page.evaluate(_EAGER_JS)
        found = page.evaluate(_STOPS_JS, [phrases, 20])
        reach = min(found["maxScroll"], 4000)  # wake lazy pictures down to where the clip may go, then back to the top
        y = 0
        while y < reach:
            y += VIEW_H * 0.8
            page.evaluate(_GOTO_JS, y)
            page.wait_for_timeout(250)
        page.evaluate(_GOTO_JS, 0)
        page.wait_for_timeout(1200)
        dismiss(page)  # late pop-ups (newsletter boxes after a scroll)
        found = page.evaluate(_STOPS_JS, [phrases, 20])  # measured again: pictures that loaded moved the lines
        stops, focus_found, early = pick_stops(found)
        segs = plan(secs, found["maxScroll"], stops, seed=url + "|" + "|".join(phrases), long_look=early)
        n = round(secs * FPS)
        for k in range(n):
            page.evaluate(_GOTO_JS, round(position(segs, k / FPS)))
            (work / f"{k:05d}.jpg").write_bytes(page.screenshot(type="jpeg", quality=90, caret="hide"))
        host = host_of(page.url) or host_of(url)
        bar = bar_png(host, work / "bar.png", light)
        encode(work, bar, out)
        poster = out.with_suffix(".jpg")
        subprocess.run(["ffmpeg", "-y", "-v", "error", "-ss", f"{min(secs - 0.1, secs * 0.5):.2f}", "-i", str(out), "-frames:v", "1",
                        "-q:v", "3", str(poster)], check=False)
        depth = max(s[3] for s in segs)
        return {"src": out.name, "url": url, "host": host, "seconds": round(secs, 2), "focus_found": focus_found or not phrases,
                "stops": len([s for s in segs if s[2] == s[3]]), "poster": poster.name if poster.is_file() else "",
                "depth": round(depth), "rows_seen": len([y for y in set(found.get("rows") or []) if y < depth + VIEW_H])}
    finally:
        ctx.close()
        shutil.rmtree(work, ignore_errors=True)
        if own:
            browser.close()
            pw.stop()


# ---------------------------------------------------------------- room on the timeline (owner, 16 Dec)
MIN_SECONDS = 5.5   # a website shot shorter than this cannot get past a page's intro
KEEP_SECONDS = 1.8  # what a neighbouring shot keeps when it lends time
FIXED = ("cover", "outro", "takeaway", "hook")


def group_of(edl: dict, i: int) -> list[int]:
    """Shot i and the neighbouring cuts that show the same picture (twin cuts)."""
    shots, src = edl["shots"], edl["shots"][i].get("src")
    out = [i]
    for step in (-1, 1):
        j = i + step
        while src and 0 <= j < len(shots) and shots[j].get("src") == src:
            out.append(j)
            j += step
    return sorted(out)


def make_room(edl: dict, i: int, least: float = MIN_SECONDS) -> dict:
    """Give shot i (with its twin cuts) at least `least` seconds without moving the voice: the next shot, then the one
    before, lend time down to KEEP_SECONDS each; if that is not enough the next ordinary shot is taken over (the clip
    carries into it) when it is still more than a second short. Covers, the opening card, the SAVE THIS card and the end slate never change. Returns what was
    changed ({"times": {j: [start, end]}, "absorbed": {j: shot}}) so Undo can put it back; {} when nothing changed."""
    shots = edl["shots"]
    g = group_of(edl, i)
    first, last = g[0], g[-1]
    need = least - (shots[last]["end"] - shots[first]["start"])
    if need <= 0.05:
        return {}
    times = {j: [shots[j]["start"], shots[j]["end"]] for j in range(len(shots))}
    ok = lambda j: 0 < j < len(shots) and shots[j].get("type") not in FIXED and not shots[j].get("cover")  # noqa: E731
    changed: dict = {"times": {}, "absorbed": {}}

    def lend(j: int, before: bool) -> None:
        nonlocal need
        dur = shots[j]["end"] - shots[j]["start"]
        give = round(min(need, dur - KEEP_SECONDS), 3)
        if give <= 0.05:
            return
        if before:
            shots[j]["end"] = round(shots[j]["end"] - give, 3)
            shots[first]["start"] = round(shots[first]["start"] - give, 3)
        else:
            shots[j]["start"] = round(shots[j]["start"] + give, 3)
            shots[last]["end"] = round(shots[last]["end"] + give, 3)
        need -= give
    if ok(last + 1):
        lend(last + 1, False)
    if need > 0.05 and ok(first - 1):
        lend(first - 1, True)
    if need > 1.0 and ok(last + 1) and shots[last + 1].get("src") != shots[i].get("src"):  # under a second short: close enough
        changed["absorbed"][last + 1] = json.loads(json.dumps(shots[last + 1]))
    changed["times"] = {j: t for j, t in times.items() if [shots[j]["start"], shots[j]["end"]] != t or j in changed["absorbed"]}
    if not changed["times"] and not changed["absorbed"]:
        return {}
    return changed


def put_back(edl: dict, changed: dict) -> None:
    """Undo make_room: the lent time and any shot that was taken over."""
    for j, shot in (changed.get("absorbed") or {}).items():
        if 0 <= int(j) < len(edl["shots"]):
            edl["shots"][int(j)] = json.loads(json.dumps(shot))
    for j, (a, b) in (changed.get("times") or {}).items():
        if 0 <= int(j) < len(edl["shots"]):
            edl["shots"][int(j)]["start"], edl["shots"][int(j)]["end"] = a, b


# ---------------------------------------------------------------- website clips chosen by the writer (decision 233)
def auto_clips(edl: dict, script: dict, gen: Path, light: bool = True, most: int = 2) -> list[str]:
    """Beats the writer marked `clip: true` (channels with "website_clips") become recordings once shot lengths are known.
    The page still the pipeline already captured is the fallback: a bot wall, a sign-in or any failure keeps it (and a
    beat whose page could not be captured at all already fell back to a photo or graphic). Returns notes for the log."""
    from pipeline.build_edl import beat_index
    beats, notes, done, pw, browser = script.get("beats") or [], [], 0, None, None
    try:
        for i, sh in enumerate(edl["shots"]):
            if done >= most:
                break
            if sh.get("type") not in ("website", "screenshot") or (i and sh.get("src") and edl["shots"][i - 1].get("src") == sh.get("src")):
                continue
            n = beat_index(sh)
            b = beats[n] if n is not None and 0 <= n < len(beats) else {}
            if not b.get("clip") or not b.get("url"):
                continue
            if browser is None:
                from playwright.sync_api import sync_playwright
                pw = sync_playwright().start()
                browser = pw.chromium.launch()
            room = make_room(edl, i)
            g = group_of(edl, i) + [int(j) for j in (room.get("absorbed") or {})]
            span = max(edl["shots"][j]["end"] for j in g) - min(edl["shots"][j]["start"] for j in g)
            try:
                info = record(b["url"], b.get("focus") or b.get("highlight_text") or "", span + 0.5, gen / f"beat{n}_clip.mp4", light, browser)
            except Exception as e:  # noqa: BLE001 - Blocked, a bad link or a browser failure: the still stays
                put_back(edl, room)
                notes.append(f"shot {i}: website clip not recorded ({str(e)[:100]}) - the page still stays")
                continue
            if info.get("poster"):
                (gen / info["poster"]).unlink(missing_ok=True)
            pic = {"type": "video", "src": f"gen/{info['src']}", "url": info["url"], "source": f"website: {info['host']}",
                   "landscape": False, "beat": n}
            first = min(edl["shots"][j]["start"] for j in g)
            for j in sorted(set(g)):
                keep = {k: edl["shots"][j][k] for k in ("start", "end", "transitionIn") if k in edl["shots"][j]}
                off = round(keep["start"] - first, 3)
                edl["shots"][j] = {**pic, **keep, **({"clipFrom": off} if off > 0 else {})}
            done += 1
            notes.append(f"shot {i}: website clip of {info['host']} ({span:.1f}s)")
    finally:
        if browser is not None:
            browser.close()
            pw.stop()
    return notes


# ---------------------------------------------------------------- into the Library (decision 138 / 165)
def to_library(clip: Path, info: dict, channel: str, line: str = "") -> str:
    """The recording goes to Marketing > Library as a website capture with its source address: the clip is put on R2 and
    the Desk files it (/hooks/library op "recorded"); the next library sync tags it like any library video. Returns a
    short state for the log (never the address of a private page - these are public pages anyway)."""
    from pipeline import library_sync as LS
    if not LS._r2():
        return "library: no media store in this run - not saved"
    name = "web-" + hashlib.sha1(f"{info['url']}|{clip.stat().st_size}|{clip.name}".encode()).hexdigest()[:16]
    tmp = clip.with_name(name + ".mp4")
    shutil.copy2(clip, tmp)
    poster = clip.with_suffix(".jpg")
    ptmp = clip.with_name(name + ".jpg")
    try:
        if poster.is_file():
            shutil.copy2(poster, ptmp)
        media = LS.r2_put(tmp, LS.VPREFIX)
        still = LS.r2_put(ptmp, LS.VPREFIX) if ptmp.is_file() else None
        if not media:
            return "library: upload failed - not saved"
        ans = LS.desk("recorded", channel=channel, url=info["url"], host=info["host"], media_url=media, poster_url=still,
                      duration=info["seconds"], width=OUT_W, height=OUT_H, line=str(line or "")[:300])
        if isinstance(ans, dict) and ans.get("id"):
            return f"library: saved as video {ans['id']}"
        return f"library: not saved ({(ans or {}).get('error') or (ans or {}).get('ignored') or 'no answer'})"[:200]
    except Exception as e:  # noqa: BLE001 - the shot is already changed; the Library copy is a bonus
        return f"library: not saved ({type(e).__name__})"
    finally:
        tmp.unlink(missing_ok=True)
        ptmp.unlink(missing_ok=True)


if __name__ == "__main__":
    a = sys.argv[1:]
    if not a:
        print(__doc__)
        sys.exit(1)
    dst = ROOT / "work" / "webrec" / "try.mp4"
    dst.parent.mkdir(parents=True, exist_ok=True)
    try:
        print(json.dumps(record(a[0], a[1] if len(a) > 1 else "", float(a[2]) if len(a) > 2 else 8.0, dst), indent=1))
    except (Blocked, ValueError) as e:
        print(f"not recorded: {e}")
        sys.exit(2)
