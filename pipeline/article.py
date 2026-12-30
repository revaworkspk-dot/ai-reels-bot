"""Reels become articles (decisions 218, 222): a website guide drafted from one approved reel, for the owner to approve.

  draft  (workflow article.yml, started when a reel is published or booked): reads the reel's script.json, edl.json and
         words.json plus its pictures (render/public/gen from the reel run's artifact), asks Claude for the guide, turns
         the chosen pictures into named WebP files and posts a card: ✅ Approve / ✏️ Change / ⏭️ Skip.
         Output in work/article/: article.json (everything), <slug>.md (the page), img/*.webp.
  apply  (✅ Approve): writes the page and pictures into the channel's site (profile `article.site_dir`), adds the
         article's phrases to caption.site_links so later reels on the subject link to it, and commits. The workflow then
         builds the site and puts it on the preview; 🌐 Go live publishes it.

Only channels with `"article": {"enabled": true, ...}` in their profile take part. Pictures follow decision 222: free-
licence photos with their credit, own/bought Library photos, small official logos, at most one AI picture; never
website captures, cut-outs, covers or photos found by general search.
"""
from __future__ import annotations

import argparse
import datetime as dt
import json
import os
import re
import sys
from pathlib import Path

import requests

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
from pipeline import profile  # noqa: E402

WORK = ROOT / "work" / "article"
# a free licence named in the credit; "Wikimedia Commons" alone is not enough (no author, no licence: it cannot be credited)
FREE = re.compile(r"\b(CC[ -]?(BY|0|PDM)|creative commons|public domain|PD|CC0)\b", re.I)

SCHEMA = {
    "type": "object",
    "properties": {
        "slug": {"type": "string"}, "title": {"type": "string"}, "description": {"type": "string"},
        "topic": {"type": "string"}, "lesson": {"type": "string"},
        "takeaways": {"type": "array", "items": {"type": "string"}},
        "faqs": {"type": "array", "items": {"type": "object", "properties": {"q": {"type": "string"}, "a": {"type": "string"}},
                                             "required": ["q", "a"]}},
        "body": {"type": "string", "description": "Markdown body: ## sections, optional table, one > pull quote, closing checklist"},
        "sources": {"type": "array", "items": {"type": "object", "properties": {"title": {"type": "string"}, "url": {"type": "string"}},
                                               "required": ["title", "url"]}},
        "link_words": {"type": "array", "items": {"type": "string"}},
        "pictures": {"type": "array", "items": {"type": "object", "properties": {
            "id": {"type": "string"}, "role": {"type": "string", "enum": ["lead", "inline"]},
            "after_heading": {"type": "string"}, "alt": {"type": "string"}, "caption": {"type": "string"},
            "filename": {"type": "string"}}, "required": ["id", "role", "alt", "filename"]}},
    },
    "required": ["slug", "title", "description", "topic", "lesson", "takeaways", "faqs", "body", "sources", "pictures"],
}


def cfg(p: dict | None = None) -> dict:
    c = (p or profile.load()).get("article") or {}
    return c if c.get("enabled") else {}


def slugify(s: str, words: int = 7) -> str:
    return "-".join(re.findall(r"[a-z0-9]+", s.lower())[:words]) or "picture"


def local_today(p: dict | None = None) -> dt.date:
    """Today on the channel's first clock (Shortlist: Dubai), not the runner's UTC: an early-morning article in the
    Gulf or Pakistan gets today's date, not yesterday's (audit 21 Dec)."""
    from zoneinfo import ZoneInfo
    p = profile.load() if p is None else p
    zone = ((p.get("clocks") or [{}])[0] or {}).get("zone") or "Asia/Karachi"
    return dt.datetime.now(ZoneInfo(zone)).date()


def free_slug(slug: str, taken) -> str:
    """slug, or slug-2, slug-3... - the first one no other page uses (a clash never overwrites another guide)."""
    taken = set(taken)
    if slug not in taken:
        return slug
    n = 2
    while f"{slug}-{n}" in taken:
        n += 1
    return f"{slug}-{n}"


def _reel_of(text: str) -> str | None:
    m = re.search(r'^reel:\s*"?T-(\d+)"?\s*$', text, re.M)
    return m.group(1) if m else None


# ---------------------------------------------------------------- pictures
def credit_note(gen: Path, name: str) -> dict:
    """The full credit the reel saved beside a real photo (real_assets.credit_note): {img, credit, page}, or {}."""
    f = gen / f"{name}.credit.json"
    try:
        return json.loads(f.read_text()) if f.exists() else {}
    except (OSError, ValueError):
        return {}


def kind_of(shot: dict, gen: Path) -> str | None:
    """Which pictures may go on the website (decision 222), or None."""
    t, src = shot.get("type"), str(shot.get("src") or "")
    if not src or not (gen / Path(src).name).exists() or Path(src).suffix.lower() not in (".jpg", ".jpeg", ".png", ".webp"):
        return None  # missing, or a vector logo (SVG) the picture tools cannot read
    source = str(credit_note(gen, Path(src).name).get("credit") or shot.get("source") or "")
    if t == "logo":
        return "logo"
    if t == "photo" and not shot.get("cut"):
        if Path(src).name.startswith("lib-") or FREE.search(source):
            return "photo"
        return None  # a photo found by general search: fine in a reel, not on the website
    if t in ("image", "hook") and src.startswith("gen/") and not source:
        return "ai"
    return None


def said_during(words: list[dict], start: float, end: float) -> str:
    return " ".join(w["text"] for w in words if start - 0.05 <= w["start"] < end)[:300]


def candidates(edl: dict, words: list[dict], gen: Path) -> list[dict]:
    out, seen = [], set()
    for sh in edl.get("shots") or []:
        k = kind_of(sh, gen)
        if not k:
            continue
        name = Path(str(sh["src"])).name
        if name in seen:
            continue
        seen.add(name)
        note = credit_note(gen, name)
        out.append({"id": f"p{len(out) + 1}", "kind": k, "file": str(gen / name), "credit": note.get("credit") or sh.get("source") or "",
                    "page": note.get("page") or "",
                    "name": sh.get("name") or "", "said": said_during(words, sh.get("start", 0), sh.get("end", 0))})
    return out[:14]


def to_webp(src: Path, out: Path, kind: str) -> tuple[int, int]:
    from PIL import Image, ImageOps
    im = ImageOps.exif_transpose(Image.open(src))
    im = im.convert("RGBA") if kind == "logo" else im.convert("RGB")
    im.thumbnail((480, 480) if kind == "logo" else (1600, 1600))
    out.parent.mkdir(parents=True, exist_ok=True)
    im.save(out, "WEBP", quality=82, method=6)
    return im.size


# ---------------------------------------------------------------- the page
def _yaml_str(s: str) -> str:
    return json.dumps(str(s), ensure_ascii=False)


def credit_html(c: str) -> str:
    return re.sub(r"\s+", " ", c).strip()


def figure(pic: dict, url: str) -> str:
    """One picture in the page body, in the site's photo treatment (caption, then the credit)."""
    cap, cred = pic.get("caption") or "", credit_html(pic.get("credit") or "")
    if pic["kind"] == "ai":
        cred = "Illustration"
    elif pic["kind"] == "photo" and cred and not cred.lower().startswith("photo"):
        cred = f"Photo: {cred}"
    elif pic["kind"] == "logo":
        cred = ""
    w, h = pic["size"]
    cls = "photo badge" if pic["kind"] == "logo" else "photo"
    link = f' <a href="{_esc(pic["page"])}" rel="noopener">{_esc(cred)}</a>' if cred and pic.get("page") else ""
    text = _esc(" · ".join(x for x in (cap, "" if link else cred) if x)) + (" ·" if cap and link else "") + link
    return (f'<figure class="{cls}"><img src="{url}" alt="{_esc(pic["alt"])}" width="{w}" height="{h}" loading="lazy" decoding="async" />'
            + (f"<figcaption><span>{text}</span></figcaption>" if text else "") + "</figure>")


def _esc(s: str) -> str:
    return str(s).replace("&", "&amp;").replace('"', "&quot;").replace("<", "&lt;").replace(">", "&gt;")


def insert_figures(body: str, figs: list[tuple]) -> str:
    """Each figure goes after the first paragraph under its heading (beside the text it illustrates); a badge (logo,
    third item True) goes straight under the heading so the paragraph wraps beside it; unknown headings: the end."""
    lines = body.split("\n")
    tail = []
    for head, fig, *badge in figs:
        head = head.strip().lstrip("#").strip().lower()
        at = next((i for i, l in enumerate(lines) if head and l.startswith("## ") and l[3:].strip().lower() == head), None)
        if at is None:
            tail.append(fig)
            continue
        j = at + 1
        if badge and badge[0]:
            lines[j:j] = ["", fig]
            continue
        while j < len(lines) and not lines[j].strip():
            j += 1
        while j < len(lines) and lines[j].strip() and not lines[j].startswith("#"):
            j += 1
        lines[j:j] = ["", fig]
    return "\n".join(lines) + ("\n\n" + "\n\n".join(tail) if tail else "")


def reel_video(run: str, script: dict, today: str) -> dict | None:
    """The reel's own MP4 and cover from R2, when they are there (a draft from an unrendered reel has none)."""
    from pipeline import discord
    base = f"{discord.REELS}/{run}"
    try:
        if requests.head(f"{base}/reel.mp4", timeout=15).status_code != 200:
            return None
        poster = next((f"{base}/{n}" for n in ("cover-a.png", "cover.png") if requests.head(f"{base}/{n}", timeout=15).status_code == 200), "")
    except requests.RequestException:
        return None
    return {"src": f"{base}/reel.mp4", "poster": poster, "duration": round(float(script["duration"])) if script.get("duration") else "",
            "uploaded": today}


def render_md(a: dict, topic_id, pics: list[dict], img_base: str, today: str, video: dict | None = None) -> str:
    """The guide file for the site's guides collection (front matter + body with figures + Sources)."""
    body = insert_figures(a["body"].strip(), [(p.get("after_heading") or "", figure(p, f"{img_base}/{p['out']}"), p["kind"] == "logo")
                                              for p in pics if p["role"] == "inline"])
    if a.get("sources"):
        body += "\n\n## Sources\n\n" + "\n".join(f"- [{s['title']}]({s['url'].strip().replace(' ', '%20')})" for s in a["sources"] if s.get("url"))
    fm = ["---", f"title: {_yaml_str(a['title'])}", f"description: {_yaml_str(a['description'])}",
          f"topic: {_yaml_str(a['topic'])}", f"lesson: {_yaml_str(a['lesson'])}", "takeaways:"]
    fm += [f"  - {_yaml_str(t)}" for t in a.get("takeaways") or []]
    fm.append(f"updated: {today}")
    fm.append(f"published: {today}")  # apply() keeps the first date when a reel's article is made again
    if topic_id:
        fm.append(f"reel: \"T-{topic_id}\"")
    if video:  # the reel plays on the page (owner, 30 Dec: better reach for the keywords; VideoObject for search)
        fm += ["video:", f"  src: {_yaml_str(video['src'])}"] + [f"  {k}: {_yaml_str(str(video[k]))}" for k in ("poster", "duration", "uploaded") if video.get(k)]
    lead = next((x for x in pics if x["role"] == "lead"), None)
    if lead:
        fm += ["image:", f"  src: {_yaml_str(img_base + '/' + lead['out'])}", f"  alt: {_yaml_str(lead['alt'])}",
               f"  width: {lead['size'][0]}", f"  height: {lead['size'][1]}"]
        if lead.get("caption"):
            fm.append(f"  caption: {_yaml_str(lead['caption'])}")
        if lead.get("credit") and lead["kind"] == "photo":
            fm.append(f"  credit: {_yaml_str(credit_html(lead['credit']))}")
            if lead.get("page"):
                fm.append(f"  credit_url: {_yaml_str(lead['page'])}")
    if a.get("faqs"):
        fm.append("faqs:")
        for f in a["faqs"]:
            fm += [f"  - q: {_yaml_str(f['q'])}", f"    a: {_yaml_str(f['a'])}"]
    fm.append("---")
    return "\n".join(fm) + "\n\n" + body.strip() + "\n"


# ---------------------------------------------------------------- draft
def site_pages(site: Path) -> list[str]:
    """'path - title' for every page and guide of the site, so the article can link to them."""
    out = []
    for f in sorted((site / "src" / "content" / "pages").glob("*.json")):
        try:
            d = json.loads(f.read_text())
        except ValueError:
            continue
        if d.get("path") in ("privacy-policy", "terms-of-use", "data-deletion"):
            continue
        out.append(f"/{d['path']}/ - {d.get('seo_title') or d.get('title', '')}")
    for f in sorted((site / "src" / "content" / "guides").glob("*.md")):
        m = re.search(r'^title:\s*"?(.+?)"?\s*$', f.read_text(), re.M)
        out.append(f"/guides/{f.stem}/ - {m.group(1) if m else f.stem}")
    return out


def task_text(script: dict, cands: list[dict], feedback: str, previous: dict | None, existing: list[str],
              pages: list[str] | None = None) -> str:
    pics = "\n".join(f"- {c['id']} ({c['kind']}{', ' + c['name'] if c['name'] else ''}): file {c['file']}"
                     f"{'; credit: ' + c['credit'] if c['credit'] else ''}; said on screen: \"{c['said']}\"" for c in cands) or "- none"
    src = "\n".join(f"- {s.get('title', '')}: {s.get('url', '')}" for s in script.get("sources") or [])
    parts = [
        "Write the website guide for this reel - in ENGLISH, whatever language the reel is in (translate the facts; "
        "no Roman Urdu or Urdu words anywhere in the article).",
        f"REEL TITLE: {script.get('title', '')}",
        f"LESSON: {script.get('lesson', '')}",
        f"NARRATION:\n{re.sub(r'\[[^\]]*\]', '', script.get('narration', '')).strip()}",
        f"TAKEAWAYS: {json.dumps(script.get('takeaways') or [], ensure_ascii=False)}",
        f"SOURCES THE SCRIPT WAS CHECKED AGAINST:\n{src or '- none listed'}",
        f"PICTURES YOU MAY USE (open each file before choosing):\n{pics}",
        "SLUGS ALREADY ON THE SITE (do not reuse one): " + ", ".join(existing),
        "SITE PAGES YOU MAY LINK TO:\n" + "\n".join(f"- {x}" for x in (pages or [])),
    ]
    if previous:
        parts.append("YOUR PREVIOUS DRAFT (keep what works, change what the owner asks):\n" + json.dumps(
            {k: previous.get(k) for k in ("title", "body", "faqs", "pictures")}, ensure_ascii=False)[:12000])
    if feedback:
        parts.append(f"THE OWNER'S CHANGE REQUEST (do exactly this): {feedback}")
    return "\n\n".join(parts)


ROMAN_URDU = re.compile(r"\b(hai|hain|mein|aur|nahi|nahin|yeh|woh|kya|bhi|karein|kariye|hota|hoti|hotay|wala|wali|liye|"
                        r"apni|apna|agar|lekin|sirf|abhi|pehle|jabke|ginti|marzi|milte|jati|jata|ki|ke|ka|ko|se)\b", re.I)


def not_english(a: dict) -> list[str]:
    """The fields of a draft that are not English: Urdu/Arabic script, or Roman Urdu (several of its common words in one
    field - 'ki', 'ke', 'se' alone appear in names, so it takes three)."""
    out = []
    fields = {k: a.get(k) for k in ("title", "description", "lesson", "body")}
    fields["takeaways"] = " ".join(a.get("takeaways") or [])
    fields["faqs"] = " ".join(f"{f.get('q', '')} {f.get('a', '')}" for f in a.get("faqs") or [])
    fields["captions"] = " ".join(f"{p.get('caption', '')} {p.get('alt', '')}" for p in a.get("pictures") or [])
    for k, v in fields.items():
        v = str(v or "")
        if re.search(r"[\u0600-\u06FF]", v) or len(ROMAN_URDU.findall(v)) >= 3:
            out.append(k)
    return out


def draft(run: str, gen: Path, script_file: Path, feedback: str = "", previous: dict | None = None) -> dict:
    from pipeline import claude_cli
    p = profile.load()
    c = cfg(p)
    script = json.loads(script_file.read_text())
    edl = json.loads((gen / "edl.json").read_text()) if (gen / "edl.json").exists() else {"shots": []}
    words = json.loads((gen / "words.json").read_text()) if (gen / "words.json").exists() else []
    cands = candidates(edl, words, gen)
    guides = ROOT / c.get("site_dir", "") / "src" / "content" / "guides"
    existing = sorted(f.stem for f in guides.glob("*.md")) if guides.is_dir() else []
    system = profile.system_prompt("article", p)
    if (Path(p["dir"]) / "persona.md").exists():
        system += "\n\n" + (Path(p["dir"]) / "persona.md").read_text()
    pages = site_pages(ROOT / c.get("site_dir", "")) if c.get("site_dir") else []
    task = task_text(script, cands, feedback, previous, existing, pages)
    a = claude_cli.run_agent("article", task, SCHEMA, tools="WebSearch,WebFetch,Read", timeout=1500, system=system,
                             add_dirs=(str(gen),), max_turns=60)
    bad = not_english(a)
    if bad:  # owner, 20 Dec: "reels in any language should be converted into English articles only"
        print(f"article: not English in {', '.join(bad)} - asking for an English rewrite")
        a = claude_cli.run_agent("article", task + "\n\nYOUR DRAFT (rewrite ALL of it in English, keep every fact):\n"
                                 + json.dumps(a, ensure_ascii=False)[:20000] + f"\nNot English: {', '.join(bad)}.",
                                 SCHEMA, tools="Read", timeout=900, system=system, add_dirs=(str(gen),), max_turns=20)
        bad = not_english(a)
        if bad:
            raise SystemExit(f"article still not in English ({', '.join(bad)}) - not published")
    a["slug"] = slugify(a.get("slug") or a["title"])
    if a["slug"] in existing and not (previous and previous.get("slug") == a["slug"]):
        a["slug"] = free_slug(a["slug"] + "-" + local_today(p).strftime("%Y%m"), existing)
    return finish(a, cands, script, run)


TOPICS = ["Business setup", "DIFC and ADGM", "Structuring", "Corporate tax", "Compliance", "Wills", "Succession",
          "Residence visas", "Banking"]


def topic_label(topic: str, text: str) -> str:
    """One of the site's short topic labels (shown on cards and above the title), never a sentence or a pillar id."""
    for t in TOPICS:
        if (topic or "").strip().lower() == t.lower():
            return t
    low = f"{topic} {text}".lower()
    for t, words in (("DIFC and ADGM", ("difc", "adgm")), ("Corporate tax", ("corporate tax", "vat")), ("Wills", ("will",)),
                     ("Residence visas", ("visa", "residen")), ("Banking", ("bank",)), ("Structuring", ("holding", "spv", "foundation"))):
        if any(w in low for w in words):
            return t
    return "Business setup"


def fix_links(body: str, known: set[str], slug: str) -> str:
    """Internal links must point to a page of the site (or this article); others become plain text."""
    def one(m):
        path = m.group(2).split("#")[0]
        if not path.startswith("/") or path in known or path == f"/guides/{slug}/":
            return m.group(0)
        return m.group(1)
    return re.sub(r"\[([^\]]+)\]\((/[^)\s]*)\)", one, body)


def finish(a: dict, cands: list[dict], script: dict, run: str) -> dict:
    """Turn the chosen pictures into named WebP files and write the page."""
    c = cfg()
    if c.get("site_dir"):
        known = {x.split(" - ")[0] for x in site_pages(ROOT / c["site_dir"])} | {"/", "/guides/", "/contact/", "/setup/", "/find-your-structure/"}
        a = {**a, "body": fix_links(a["body"], known, a["slug"])}
    a = {**a, "topic": topic_label(a.get("topic", ""), f"{a.get('title', '')} {a.get('lesson', '')}")}
    by_id = {x["id"]: x for x in cands}
    pics, used, n_ai, lead = [], set(), 0, False
    for pic in a.get("pictures") or []:
        cnd = by_id.get(pic.get("id"))
        if not cnd or pic["id"] in used:
            continue
        role = pic.get("role") if pic.get("role") in ("lead", "inline") else "inline"
        if cnd["kind"] == "logo" and role == "lead":
            role = "inline"
        if role == "lead" and lead:
            role = "inline"
        if cnd["kind"] == "ai":
            if n_ai:
                continue
            n_ai += 1
        if role == "inline" and sum(1 for x in pics if x["role"] == "inline") >= 3:
            continue
        name = slugify(pic.get("filename") or pic.get("alt") or cnd["id"])
        while any(x["out"] == f"{name}.webp" for x in pics):
            name += "-2"
        out = f"{name}.webp"
        try:
            size = to_webp(Path(cnd["file"]), WORK / "img" / out, cnd["kind"])
        except Exception as e:  # noqa: BLE001 - an unreadable picture is left out, never the whole article
            print(f"picture {pic['id']} left out: {str(e)[:120]}")
            continue
        pics.append({**pic, "role": role, "kind": cnd["kind"], "credit": cnd["credit"], "page": cnd.get("page") or "",
                     "out": out, "size": list(size)})
        used.add(pic["id"])
        lead = lead or role == "lead"
    img_base = f"/guides/{a['slug']}"
    today = local_today().isoformat()
    md = render_md(a, script.get("topic_id"), pics, img_base, today, video=reel_video(run, script, today))
    WORK.mkdir(parents=True, exist_ok=True)
    (WORK / f"{a['slug']}.md").write_text(md)
    art = {**a, "run": run, "topic_id": script.get("topic_id"), "reel_title": script.get("title"), "pictures": pics,
           "markdown": md, "md_file": f"{a['slug']}.md", "images": [x["out"] for x in pics], "made": today}
    (WORK / "article.json").write_text(json.dumps(art, indent=2, ensure_ascii=False))
    return art


# ---------------------------------------------------------------- apply
def apply(art: dict, img_dir: Path) -> list[str]:
    """Write the approved article into the site and its phrases into caption.site_links. Returns changed paths."""
    p = profile.load()
    c = cfg(p)
    site = ROOT / c["site_dir"]
    slug = art["slug"]
    guides = site / "src" / "content" / "guides"
    changed = []
    md = art["markdown"]
    clash = guides / f"{slug}.md"
    mine = str(art["topic_id"]) if art.get("topic_id") else None
    if clash.exists() and _reel_of(clash.read_text()) != mine:  # another guide has this address: never overwrite it
        new = free_slug(slug, (f.stem for f in guides.glob("*.md")))
        print(f"/guides/{slug}/ belongs to another guide - this one goes to /guides/{new}/")
        md = md.replace(f"/guides/{slug}/", f"/guides/{new}/")
        slug = art["slug"] = new
    first = None  # the article's true first date: kept when a page is replaced (decision 225)
    for old in guides.glob("*.md"):
        t = old.read_text()
        if old.stem == slug or (art.get("topic_id") and re.search(rf'^reel:\s*"?T-{art["topic_id"]}"?\s*$', t, re.M)):
            m = re.search(r"^published:\s*(\S+)", t, re.M) or re.search(r"^updated:\s*(\S+)", t, re.M)
            if m and (first is None or m.group(1) < first):
                first = m.group(1)
    if first:
        md = re.sub(r"^published:.*$", f"published: {first}", md, count=1, flags=re.M)
    if art.get("topic_id"):  # the same reel made into an article again: the new version replaces the old page
        for old in guides.glob("*.md"):
            if old.stem != slug and re.search(rf'^reel:\s*"?T-{art["topic_id"]}"?\s*$', old.read_text(), re.M):
                old.unlink()
                changed.append(str(old.relative_to(ROOT)))
                drop_link_page(Path(p["dir"]) / "profile.json", f"/guides/{old.stem}/")
                for f in sorted((site / "public" / "guides" / old.stem).glob("*")):
                    f.unlink()
    page = guides / f"{slug}.md"
    page.write_text(md)
    changed.append(str(page.relative_to(ROOT)))
    for name in art.get("images") or []:
        dst = site / "public" / "guides" / slug / name
        dst.parent.mkdir(parents=True, exist_ok=True)
        dst.write_bytes((img_dir / name).read_bytes())
        changed.append(str(dst.relative_to(ROOT)))
    words = [w.strip().lower() for w in art.get("link_words") or [] if 2 < len(w.strip()) < 60]
    if words and add_link_words(Path(p["dir"]) / "profile.json", f"/guides/{slug}/", words):
        changed.append(str((Path(p["dir"]) / "profile.json").relative_to(ROOT)))
    return changed


def drop_link_page(prof_file: Path, path: str) -> None:
    """Removes a deleted page's line from caption.site_links.pages (one-line entries written by add_link_words)."""
    raw = prof_file.read_text()
    out = "\n".join(l for l in raw.split("\n") if not (f'"path": "{path}"' in l))
    if out != raw:
        json.loads(out)
        prof_file.write_text(out)


def add_link_words(prof_file: Path, path: str, words: list[str]) -> bool:
    """Adds {"path", "words"} to caption.site_links.pages as a one-line edit (the file's own layout is kept)."""
    raw = prof_file.read_text()
    data = json.loads(raw)
    pages = ((data.get("caption") or {}).get("site_links") or {}).get("pages")
    if pages is None or any(x.get("path") == path for x in pages):
        return False
    anchor = '      "pages": [\n'
    if anchor not in raw:
        return False
    line = f'        {{"path": "{path}", "words": {json.dumps(words[:10], ensure_ascii=False)}}},\n'
    out = raw.replace(anchor, anchor + line, 1)
    json.loads(out)
    prof_file.write_text(out)
    return True


# ---------------------------------------------------------------- Discord card
def card(art: dict, base_url: str) -> None:
    from pipeline import desk, discord
    run = art["run"]
    lead = next((x for x in art["pictures"] if x["role"] == "lead"), None)
    words = len(re.findall(r"\w+", art.get("body", "")))
    desk.note("article", reel=str(run), title=art["title"], slug=art["slug"], description=art["description"], words=words,
              md=f"{base_url}/{art['md_file']}", lead=f"{base_url}/img/{lead['out']}" if lead else "")
    pics = ", ".join(f"{x['role']}: {x['alt'][:50]}" for x in art["pictures"]) or "no pictures"
    files = [(WORK / art["md_file"], "text/markdown")]
    embed = {"title": f"📰 {art['title']}"[:256], "color": 0xC8001E,
             "description": (f"{art['description']}\n\n**Lesson:** {art['lesson']}\n**{words} words · {len(art.get('faqs') or [])} questions"
                             f" · {len(art.get('sources') or [])} sources**\n**Pictures:** {pics}\n\nThe full page is attached "
                             f"({art['md_file']}). Approve puts it on the preview; nothing goes live without 🌐 Go live.")[:4000]}
    if lead:
        files.append((WORK / "img" / lead["out"], "image/webp"))
        embed["image"] = {"url": f"attachment://{lead['out']}"}
    discord.post(content=f"📰 **Article from reel #T-{art.get('topic_id') or '?'}** · `/guides/{art['slug']}/`", embeds=[embed],
                 buttons=[discord._btn("✅ Approve", f"artok|{run}", 3), discord._btn("✏️ Change", f"artch|{run}", 1),
                          discord._btn("⏭️ Skip", f"artskip|{run}", 2)], files=files)


def mark_reviewed(slug: str, who: str, day: str) -> Path:
    """Adds (or refreshes) reviewed_by / reviewed in a guide after the named person has read it (decision 248)."""
    page = ROOT / cfg()["site_dir"] / "src" / "content" / "guides" / f"{slug}.md"
    t = page.read_text()
    t = re.sub(r"^reviewed_by:.*\n|^reviewed:.*\n", "", t, flags=re.M)
    t = re.sub(r"^(published: .*)$", rf"\1\nreviewed_by: {who}\nreviewed: {day}", t, count=1, flags=re.M)
    if f"reviewed_by: {who}" not in t:  # no published line (older page): after updated
        t = re.sub(r"^(updated: .*)$", rf"\1\nreviewed_by: {who}\nreviewed: {day}", t, count=1, flags=re.M)
    page.write_text(t)
    return page


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("mode", choices=["draft", "apply", "card", "reviewed"])
    ap.add_argument("--run", required=True, help="the reel's run id")
    ap.add_argument("--gen", default=str(ROOT / "render" / "public" / "gen"))
    ap.add_argument("--script", default=str(ROOT / "work" / "script.json"))
    ap.add_argument("--feedback", default="")
    ap.add_argument("--previous", default="", help="article.json of the draft being changed")
    ap.add_argument("--base-url", default="", help="public folder of the article files on R2")
    a = ap.parse_args()
    if not cfg():
        print("articles are not switched on for this channel")
        return 0
    if a.mode == "draft":
        prev = json.loads(requests.get(a.previous, timeout=30).text) if a.previous.startswith("http") else None
        art = draft(a.run, Path(a.gen), Path(a.script), a.feedback, prev)
        print(f"article drafted: /guides/{art['slug']}/ ({len(art['pictures'])} pictures)")
        return 0
    if a.mode == "reviewed":
        art = requests.get(f"{a.base_url}/article.json", timeout=30).json()
        who = cfg().get("reviewer", "")
        if not who:
            print("no reviewer set in the profile (article.reviewer)")
            return 1
        page = mark_reviewed(art["slug"], who, local_today().isoformat())
        (WORK.mkdir(parents=True, exist_ok=True), (WORK / "slug.txt").write_text(art["slug"]))
        print(f"marked reviewed: {page.relative_to(ROOT)}")
        return 0
    if a.mode == "card":
        card(json.loads((WORK / "article.json").read_text()), a.base_url)
        return 0
    art = requests.get(f"{a.base_url}/article.json", timeout=30).json()
    img = WORK / "img"
    img.mkdir(parents=True, exist_ok=True)
    for name in art.get("images") or []:
        r = requests.get(f"{a.base_url}/img/{name}", timeout=60)
        r.raise_for_status()
        (img / name).write_bytes(r.content)
    for f in apply(art, img):
        print(f"wrote {f}")
    (WORK / "slug.txt").write_text(art["slug"])
    return 0


if __name__ == "__main__":
    sys.exit(main())
