"""Studio posts (Desk, Marketing > Studio; decision 149): make carousel slides and post to Facebook and Instagram.

The Desk starts workflow social-post.yml when someone taps Make the slides or Ready to post. This script asks the Desk for
its orders (POST /hooks/posts, op "orders", signed with GitHub's identity token: no shared secret), then:
  - slides: makes each carousel's slides (pipeline/post_slides.py: Library photos first; an AI picture only for a slide an
    owner or manager approved in the Desk, decision 152 - that spends ElevenLabs credits), puts them on R2 under
    posts/<channel>/<post id>/<run>/ and tells the Desk ("slides", with which picture each slide got), which makes them
    the post's pictures;
  - posts: puts every picture on R2 as a JPEG Instagram accepts (4:5 to 1.91:1, at most 1440 wide), then posts as the
    company's Facebook page and its Instagram account with the channel's own publishing keys - the ones its reels use
    (META_PAGE_TOKEN, META_PAGE_ID, IG_USER_ID + the channel's suffix, checked by meta-check.yml) - or, without them, the
    Desk's Meta key (ERP_META_ADS_TOKEN), and reports each channel ("posted" with the link, or "post_failed" with Meta's
    short reason). Keys live in GitHub secrets only.
Every post was approved by an owner or manager in the Desk first; this script never chooses what to post. Nothing is spent,
except AI slide pictures an owner or manager approved for that post.
Public repo: the log shows post numbers, channels and HTTP outcomes only - never words, people or keys.
"""
from __future__ import annotations

import json
import os
import re
import subprocess
import sys
import time
from pathlib import Path
from urllib.parse import urlparse

import requests
from PIL import Image, ImageOps

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
from pipeline import desk, profile, site_links  # noqa: E402

G = f"https://graph.facebook.com/{os.environ.get('META_GRAPH_VERSION', 'v23.0')}"
WORK = ROOT / "work" / "social"
MEDIA = os.environ.get("R2_PUBLIC_BASE", "https://media.reva-works.com")


def hook_url(prof: dict) -> str:
    url = str((prof.get("desk") or {}).get("url") or "")
    return url.rsplit("/hooks/", 1)[0] + "/hooks/posts" if url.startswith("https://") and "/hooks/" in url else ""


class Desk:
    def __init__(self, s, url: str, channel: str):
        self.s, self.url, self.channel = s, url, channel
        self.token = desk._oidc(urlparse(url).hostname or "")

    def __call__(self, op: str, **body) -> dict:
        r = self.s.post(self.url, json={"channel": self.channel, "op": op, **body}, headers={"Authorization": f"Bearer {self.token}"},
                        timeout=60, allow_redirects=False)
        if r.status_code != 200:
            raise RuntimeError(f"the Desk answered {r.status_code} to {op}")
        return r.json() if r.content else {}


def upload(prefix: str, files: list[Path]) -> list[str]:
    """Put files on R2 (scripts/publish-to-r2.sh); returns their public links in order."""
    if not files:
        return []
    out = subprocess.run(["bash", str(ROOT / "scripts" / "publish-to-r2.sh"), prefix, *map(str, files)], check=True,
                         capture_output=True, text=True, env={**os.environ, "R2_NO_STAMP": "1", "GITHUB_STEP_SUMMARY": "/dev/null"})
    links = [ln.strip() for ln in out.stdout.splitlines() if ln.strip().startswith("https://")]
    if len(links) != len(files):
        raise RuntimeError("the pictures could not be put on R2 (are the R2 keys set?)")
    return links


def instagram_jpeg(raw: bytes, out: Path) -> Path:
    """A JPEG Instagram takes: RGB, aspect between 4:5 and 1.91:1 (cropped in the middle), at most 1440 px wide."""
    from io import BytesIO
    im = ImageOps.exif_transpose(Image.open(BytesIO(raw))).convert("RGB")
    w, h = im.size
    ratio = w / h
    if ratio < 0.8:
        im = ImageOps.fit(im, (w, int(w / 0.8)), Image.LANCZOS)
    elif ratio > 1.91:
        im = ImageOps.fit(im, (int(h * 1.91), h), Image.LANCZOS)
    if im.width > 1440:
        im = im.resize((1440, round(im.height * 1440 / im.width)), Image.LANCZOS)
    im.save(out, "JPEG", quality=95, subsampling=0, optimize=True)  # keep slide text crisp
    return out


class Meta:
    """Graph API with the Desk's key. Errors come back as RuntimeError with Meta's short message (no ids, no keys)."""

    def __init__(self, s, token: str):
        self.s, self.token = s, token

    def call(self, method: str, path: str, token: str | None = None, **data) -> dict:
        data = {k: (json.dumps(v) if isinstance(v, (dict, list)) else v) for k, v in data.items() if v is not None}
        tok = token or self.token
        if method == "GET":
            r = self.s.get(f"{G}/{path}", params={**data, "access_token": tok}, timeout=60)
        else:
            r = self.s.post(f"{G}/{path}", data={**data, "access_token": tok}, timeout=120)
        out = r.json() if r.content else {}
        if isinstance(out, dict) and "error" in out:
            e = out["error"]
            raise RuntimeError((e.get("error_user_msg") or e.get("message") or "Meta refused")[:240])
        if r.status_code >= 300:
            raise RuntimeError(f"Meta answered {r.status_code}")
        return out


def page_and_ig(meta: Meta, prof: dict) -> tuple[str, str, str]:
    """The company's Facebook page (meta_ads.page in the profile, else the only page the key sees), the page's own token
    (falls back to the key itself) and the Instagram account linked to the page ("" when none)."""
    page = str((prof.get("meta_ads") or {}).get("page") or "")
    if not page:
        pages = meta.call("GET", "me/accounts", fields="id").get("data") or []
        if len(pages) != 1:
            raise RuntimeError(f"set meta_ads.page in the channel profile (the key sees {len(pages)} pages)")
        page = pages[0]["id"]
    info = meta.call("GET", page, fields="access_token,instagram_business_account")
    return page, info.get("access_token") or meta.token, str((info.get("instagram_business_account") or {}).get("id") or "")


def wait_ready(meta: Meta, container: str, token: str, tries: int = 30) -> None:
    for _ in range(tries):
        st = meta.call("GET", container, token=token, fields="status_code").get("status_code")
        if st in (None, "FINISHED"):
            return
        if st in ("ERROR", "EXPIRED"):
            raise RuntimeError(f"Instagram could not take the picture ({st.lower()})")
        time.sleep(4)
    raise RuntimeError("Instagram took too long to take the picture")


def post_instagram(meta: Meta, ig: str, token: str, text: str, images: list[str]) -> dict:
    if not ig:
        raise RuntimeError("no Instagram account is linked to the Facebook page")
    if not images:
        raise RuntimeError("Instagram needs a picture")
    caption = text[:2200]
    if len(images) == 1:
        container = meta.call("POST", f"{ig}/media", token=token, image_url=images[0], caption=caption)["id"]
    else:
        kids = [meta.call("POST", f"{ig}/media", token=token, image_url=u, is_carousel_item="true")["id"] for u in images[:10]]
        for k in kids:
            wait_ready(meta, k, token)
        container = meta.call("POST", f"{ig}/media", token=token, media_type="CAROUSEL", children=",".join(kids), caption=caption)["id"]
    wait_ready(meta, container, token)
    media = meta.call("POST", f"{ig}/media_publish", token=token, creation_id=container)["id"]
    link = meta.call("GET", media, token=token, fields="permalink").get("permalink")
    return {"id": media, "url": link}


def post_facebook(meta: Meta, page: str, token: str, text: str, images: list[str], link: str | None) -> dict:
    if not images:
        out = meta.call("POST", f"{page}/feed", token=token, message=text, link=link)
    elif len(images) == 1:
        out = meta.call("POST", f"{page}/photos", token=token, url=images[0], caption=text + (f"\n\n{link}" if link else ""))
        out = {"id": out.get("post_id") or out.get("id")}
    else:
        ids = [meta.call("POST", f"{page}/photos", token=token, url=u, published="false")["id"] for u in images[:10]]
        out = meta.call("POST", f"{page}/feed", token=token, message=text + (f"\n\n{link}" if link else ""),
                        attached_media=[{"media_fbid": i} for i in ids])
    pid = out.get("id")
    url = ""
    try:
        url = meta.call("GET", pid, token=token, fields="permalink_url").get("permalink_url") or ""
    except RuntimeError:
        pass
    return {"id": pid, "url": url or f"https://www.facebook.com/{pid}"}


SCENE_SCHEMA = {"type": "object", "properties": {"scene": {"type": "string", "description": "the picture to make, 25-60 words"}}, "required": ["scene"]}
PHOTO_FIT = {"type": "object", "properties": {"ok": {"type": "boolean"}, "what": {"type": "string", "description": "what the photo shows, max 12 words"}},
             "required": ["ok", "what"]}


def _slide_words(s: dict) -> str:
    return " - ".join(x for x in (str(s.get("headline") or "").strip(), str(s.get("body") or "").strip()) if x)[:400]


def photo_fits(path: Path, s: dict) -> bool:
    """Claude looks at a Library photo found by words: does it really fit this slide? (free; no Claude: it is used)."""
    try:
        from pipeline.claude_cli import run_agent
        from pipeline.vision import SYSTEM
        path = Path(path).resolve()
        task = (f"Image file: {path}\n\nThis photo would fill a slide of an Instagram carousel by a Dubai business-setup "
                f"consultancy. The slide says: \"{_slide_words(s)}\". ok=true only if a viewer would see the photo as a "
                "fitting, literal picture for THIS slide's point (its place, thing or situation). A landmark or building "
                "that has nothing to do with the point (a foreign bank tower on a slide about company formation steps, a "
                "skyline on a slide about safety) is ok=false.")
        out = run_agent("checker", task, PHOTO_FIT, tools="Read", timeout=240, system=SYSTEM, add_dirs=(str(path.parent),), max_turns=4)
        return bool(out.get("ok"))
    except Exception as e:  # noqa: BLE001
        print(f"photo check unavailable ({type(e).__name__}): photo used")
        return True


def scene_for(s: dict) -> str:
    """Claude turns a slide into one literal, realistic scene for an AI picture (free); words only without Claude."""
    words = str(s.get("photo") or "").strip()
    words = "" if words.lower().startswith(("lib-", "ai:")) else words
    try:
        from pipeline.claude_cli import run_agent
        task = (f"Write the picture for one slide of an Instagram carousel by a Dubai business-setup consultancy (Shortlist). "
                f"The slide says: \"{_slide_words(s)}\"." + (f" Picture idea from the writer: {words}." if words else "")
                + "\nDescribe ONE realistic editorial photograph that shows the slide's point literally and makes people stop "
                "scrolling. Pick a specific, concrete moment with a clear subject, as a magazine photographer would: a "
                "container port at dawn for trade, a family walking a quiet residential street at dusk for safety, a "
                "founder's hands signing a lease at a balcony table for a new base. Avoid generic office scenes: no meeting "
                "rooms, no people in suits around a table, no pointing at laptops or charts, no posed smiles, no national-"
                "dress-plus-suit clichés. No text, signs, screens with writing or logos; no famous landmark, brand or real "
                "person by name (a generic modern Gulf setting instead); no horror, no glowing brains or handshakes over "
                "globes. Natural light, candid, true-to-life colour. 25-60 words, plain description only.")
        scene = str(run_agent("writer", task, SCENE_SCHEMA, tools="Read", timeout=240, system="You write short, literal photo briefs.", max_turns=3).get("scene") or "")
        if len(scene) > 20:
            return scene[:500]
    except Exception as e:  # noqa: BLE001
        print(f"scene writer unavailable ({type(e).__name__})")
    return (f"{words}. " if words else "") + f"A realistic editorial photograph that shows: {_slide_words(s)}. No text, no logos"


def ai_maker():
    """Makes one approved AI slide picture: (file, shared-library id) or None. Reuses a picture the channel already paid for
    when Claude agrees it fits (free); otherwise one paid picture, checked by Claude, one paid retry if faulty (assets.ai_image)."""
    state: dict = {}

    def make(s: dict, out: Path):
        import hashlib
        from pipeline import shared_library as SL
        from pipeline.assets import ai_image
        from pipeline.elevenlabs_client import ElevenLabs
        if "el" not in state:
            state["el"] = ElevenLabs()
        got = ai_image(state["el"], scene_for(s), out, line=_slide_words(s))
        f = out.parent / got["src"]
        aid = got.get("reused") or ""
        if not aid:
            h = hashlib.sha1(f.read_bytes()).hexdigest()[:12]
            aid = h if any(a.get("id") == h for a in SL._pending()["add"]) else ""
        print(f"AI picture: {'reused' if got.get('reused') else 'made'}, {got.get('credits', 0)} credits")
        return f, aid
    return make


STEPS_SCHEMA = {"type": "object", "properties": {"steps": {"type": "array", "minItems": 3, "maxItems": 3, "items": {
    "type": "string", "description": "one step, 3-7 words, starts with a verb"}}}, "required": ["steps"]}


def save_steps(order: dict) -> None:
    """The SAVE THIS card is a numbered checklist (decision 157): Claude turns its words into 3 short steps (free)."""
    slides = [s for s in order.get("slides") or [] if (s.get("headline") or s.get("body"))]
    if len(slides) < 2 or slides[-1].get("steps") or not os.environ.get("CLAUDE_CODE_OAUTH_TOKEN"):
        return
    last = slides[-1]
    try:
        from pipeline.claude_cli import run_agent
        task = (f"The last slide of an Instagram carousel by a Dubai business-setup consultancy is a SAVE THIS checklist. "
                f"Post: \"{order.get('title', '')}\". Slide: \"{_slide_words(last)}\". Write exactly 3 steps a reader can act "
                "on, each 3-7 words, starting with a verb, in order, no promises, no hype, plain English.")
        steps = run_agent("writer", task, STEPS_SCHEMA, tools="Read", timeout=240, system="You write short, plain checklists.", max_turns=3).get("steps") or []
        if len(steps) >= 3:
            last["steps"] = [str(x)[:60] for x in steps[:3]]
    except Exception as e:  # noqa: BLE001 - the sentences of the slide are the fallback
        print(f"steps writer unavailable ({type(e).__name__})")


BIG_SCHEMA = {"type": "object", "properties": {"slides": {"type": "array", "items": {"type": "object", "properties": {
    "n": {"type": "integer", "description": "the slide's number as given"},
    "figure": {"type": "string", "description": "the one figure the slide is about, exactly as the post states it, max 12 characters (AED 375,000 / 9% / 3 years); empty if none"},
    "label": {"type": "string", "description": "what the figure is, max 6 words"},
    "bars": {"type": "array", "maxItems": 4, "items": {"type": "object", "properties": {
        "label": {"type": "string"}, "value": {"type": "number"}, "text": {"type": "string", "description": "the value as printed, e.g. AED 10,000"}},
        "required": ["label", "value", "text"]}, "description": "only when the slide compares 2-4 amounts of the same kind stated in the post"}},
    "required": ["n"]}}}, "required": ["slides"]}


def _digits(text: str) -> set[str]:
    return {re.sub(r"[,.]", "", m) for m in re.findall(r"\d[\d,.]*\d|\d", str(text))}


def save_big(order: dict) -> None:
    """Every inside slide carries one big thing (owner, 11 Dec): Claude picks the slide's figure, or a small bar chart
    when it compares amounts (free). Nothing is invented: a figure or bar whose number the post does not state is
    dropped here, and the slide falls back to a figure in its own words or its point number (post_slides.big_of)."""
    slides = [s for s in order.get("slides") or [] if (s.get("headline") or s.get("body"))]
    inner = [(k + 1, s) for k, s in enumerate(slides) if 0 < k < len(slides) - 1 and not s.get("big")]
    if not inner or not os.environ.get("CLAUDE_CODE_OAUTH_TOKEN"):
        return
    stated = _digits(" ".join(_slide_words(s) for s in slides))
    try:
        from pipeline.claude_cli import run_agent
        task = ("Slides of an Instagram carousel by a Dubai consultancy. For each slide below give the ONE figure it is about "
                "(with its unit, exactly as written) and a short label, or - only when the slide compares 2 to 4 amounts of the "
                "same kind - the bars of a small chart. Use only numbers written in these slides. A slide with no number: "
                "leave figure empty.\n" + "\n".join(f"Slide {n}: {_slide_words(s)}" for n, s in inner))
        got = run_agent("writer", task, BIG_SCHEMA, tools="Read", timeout=240, system="You pick figures for editorial charts. You never invent a number.", max_turns=3).get("slides") or []
    except Exception as e:  # noqa: BLE001 - the slide's own words are the fallback
        print(f"figure picker unavailable ({type(e).__name__})")
        return
    by_n = dict(inner)
    for g in got:
        s = by_n.get(g.get("n"))
        if s is None:
            continue
        bars = [b for b in g.get("bars") or [] if _digits(b.get("text", "")) and _digits(b.get("text", "")) <= stated
                and isinstance(b.get("value"), (int, float)) and b["value"] > 0]
        fig = str(g.get("figure") or "").strip()
        if len(bars) >= 2 and len(bars) == len(g.get("bars") or []):
            s["big"] = {"bars": [{"label": str(b["label"])[:40], "value": b["value"], "text": str(b["text"])[:12]} for b in bars]}
        elif fig and _digits(fig) and _digits(fig) <= stated:
            s["big"] = {"figure": fig[:14], "label": str(g.get("label") or "")[:60]}


def make_slides(order: dict, channel: str, run: str, ask) -> None:
    from pipeline import post_slides
    pid = order["post_id"]
    try:
        save_steps(order)
        save_big(order)
        report: list = []
        files = post_slides.make(order, WORK / f"slides-{pid}", ai_maker=ai_maker() if order.get("ai") else None, report=report,
                                 fits=photo_fits if os.environ.get("CLAUDE_CODE_OAUTH_TOKEN") else None)
        links = upload(f"posts/{channel}/{pid}/{run}", files)
        ask("slides", post_id=pid, assets=links, report=report)
        print(f"post {pid}: {len(links)} slides made ({sum(r['source'] != 'text' for r in report)} with a picture)")
    except Exception as e:  # noqa: BLE001
        print(f"post {pid}: slides failed")
        ask("slides_failed", post_id=pid, error=str(e)[:300])


def rehost(s, pid: int, images: list[str], channel: str, run: str, cache: dict) -> list[str]:
    """Every picture of a post as an Instagram-safe JPEG on our own R2 (done once per post per run)."""
    if pid in cache:
        return cache[pid]
    files = []
    for n, u in enumerate(images[:10], 1):
        r = s.get(u, timeout=60)
        if r.status_code != 200:
            raise RuntimeError(f"picture {n} could not be fetched ({r.status_code})")
        files.append(instagram_jpeg(r.content, WORK / f"post-{pid}-{n}.jpg"))
    cache[pid] = upload(f"posts/{channel}/{pid}/{run}/out", files)
    return cache[pid]


def with_site_link(prof: dict, text: str, platform: str) -> str:
    """Adds the matching website page (caption.site_links in the profile, pipeline/site_links.py) to a post."""
    cfg = (prof.get("caption") or {}).get("site_links") or {}
    extra = site_links.line(cfg, text, platform) if cfg and text else ""
    return f"{text}\n\n{extra}" if extra else text


def main() -> int:
    prof = profile.load()
    channel = prof.get("id") or os.environ.get("CHANNEL") or ""
    url = hook_url(prof)
    if not url:
        print(f"{channel}: no Desk in the profile, nothing to do")
        return 0
    WORK.mkdir(parents=True, exist_ok=True)
    s = requests.Session()
    ask = Desk(s, url, channel)
    run = os.environ.get("GITHUB_RUN_ID", "local")
    orders = ask("orders")
    for o in orders.get("slides") or []:
        make_slides(o, channel, run, ask)
    posts = orders.get("posts") or []
    if not posts:
        print(f"{channel}: {len(orders.get('slides') or [])} slide order(s), no posts waiting")
        return 0
    own = [os.environ.get(k, "") for k in ("META_PAGE_TOKEN", "META_PAGE_ID", "IG_USER_ID")]
    token = own[0] or os.environ.get("ERP_META_ADS_TOKEN", "")
    meta = Meta(s, token)
    try:
        if not token:
            raise RuntimeError("no Meta key: set the channel's publishing keys (META_PAGE_TOKEN...) or ERP_META_ADS_TOKEN")
        page, ptoken, ig = (own[1], own[0], own[2]) if all(own[:2]) else page_and_ig(meta, prof)
    except Exception as e:  # noqa: BLE001
        for p in posts:
            ask("post_failed", post_id=p["post_id"], platform=p["platform"], error=str(e)[:300])
        print(f"{channel}: Meta not reachable, {len(posts)} post(s) failed")
        return 1
    cache: dict = {}
    failed = 0
    for p in posts:
        pid, platform = p["post_id"], p["platform"]
        try:
            images = rehost(s, pid, p.get("images") or [], channel, run, cache) if p.get("images") else []
            text = with_site_link(prof, p.get("text") or "", platform)
            if platform == "instagram":
                res = post_instagram(meta, ig, ptoken, text, images)
            elif platform == "facebook":
                res = post_facebook(meta, page, ptoken, text, images, p.get("link"))
            else:
                raise RuntimeError(f"{platform} is posted by hand")
            ask("posted", post_id=pid, platform=platform, url=res.get("url"), id=str(res.get("id") or ""))
            print(f"post {pid}: {platform} posted")
        except Exception as e:  # noqa: BLE001
            failed += 1
            ask("post_failed", post_id=pid, platform=platform, error=str(e)[:300])
            print(f"post {pid}: {platform} failed")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
