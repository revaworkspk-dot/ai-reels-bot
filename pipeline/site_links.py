"""Pick the website page a reel or post should send people to, and write the caption line for it.

Set in the channel profile under caption.site_links (channels without it get nothing):
  base        the site, e.g. https://shortlist.ae
  default     path used when nothing matches, e.g. /guides/
  guides_dir  folder of guide Markdown files; a guide whose front matter says `reel: T-<topic>` wins for that reel
  pages       [{"path": "/guides/x/", "words": ["phrase", ...]}] - the page whose phrases appear most in the text wins
  line        caption line, "{link}" is replaced, e.g. "📖 Full guide: {link}"
  link_platforms  platforms where links are clickable: they get the full link with utm tags; others get a short
                  readable address (shortlist.ae/guides/x/) because Instagram captions do not make links clickable.
"""
from __future__ import annotations

import re
from pathlib import Path
from urllib.parse import urlencode

ROOT = Path(__file__).resolve().parent.parent


def _guide_for_reel(guides_dir: str, topic_id) -> str | None:
    if not (guides_dir and topic_id):
        return None
    folder = ROOT / guides_dir
    want = f"T-{topic_id}"
    for f in sorted(folder.glob("*.md")) if folder.is_dir() else []:
        head = f.read_text(encoding="utf-8").split("---", 2)
        if len(head) >= 3 and re.search(rf"^reel:\s*[\"']?{re.escape(want)}[\"']?\s*$", head[1], re.M):
            return f"/guides/{f.stem}/"
    return None


def pick(cfg: dict, text: str, topic_id=None) -> str | None:
    """The path to link to, or None when the channel has no site links."""
    if not cfg.get("base"):
        return None
    hit = _guide_for_reel(cfg.get("guides_dir", ""), topic_id)
    if hit:
        return hit
    low = f" {(text or '').lower()} "
    best, score = None, 0
    for page in cfg.get("pages") or []:
        s = sum(len(w.split()) for w in page.get("words") or [] if re.search(rf"(?<![a-z]){re.escape(w.lower())}(?![a-z])", low))
        if s > score:
            best, score = page.get("path"), s
    return best or cfg.get("default")


def link(cfg: dict, path: str, platform: str, topic_id=None) -> str:
    base = cfg["base"].rstrip("/")
    if platform in (cfg.get("link_platforms") or []):
        q = {"utm_source": platform, "utm_medium": "social", "utm_campaign": f"T-{topic_id}" if topic_id else "post"}
        return f"{base}{path}?{urlencode(q)}"
    return re.sub(r"^https?://(www\.)?", "", base) + path


def line(cfg: dict, text: str, platform: str, topic_id=None) -> str:
    """The caption line for this platform, or "" when the channel has no site links or the text already links the page."""
    path = pick(cfg, text, topic_id)
    if not path:
        return ""
    short = re.sub(r"^https?://(www\.)?", "", cfg["base"].rstrip("/")) + path
    if short in (text or ""):
        return ""
    return cfg.get("line", "{link}").replace("{link}", link(cfg, path, platform, topic_id))
