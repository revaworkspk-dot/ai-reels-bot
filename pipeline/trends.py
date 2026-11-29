"""Free trend boosters for the Scout: what's hot in the channel's niche right now, with real popularity numbers.

Sources are plugins picked per channel in channels/<id>/scout.json ("sources": [{"type": ..., "section": ..., ...}]):
  hn         Hacker News (Algolia), filtered by the channel's keywords_regex   {"query": "AI", "limit": 12}
  hf_papers  Hugging Face daily papers (trending arXiv papers)                 {"limit": 8}
  hf_models  Hugging Face trending models                                      {"limit": 8}
  github     fastest-rising new GitHub repos                                   {"queries": ["llm"], "limit": 8}
  rss        any RSS/Atom feed (news sites, regulators, blogs)                 {"url": "...", "limit": 8, "filter": false}
Each returns short lines like "HN #2 · 900 pts · 3h: <title> <url>". No keys needed.
"""
from __future__ import annotations

import os
import re
import time
from datetime import datetime, timedelta, timezone

import sys
from pathlib import Path

import requests

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))  # so `python pipeline/trends.py` works on its own
from pipeline import profile  # noqa: E402

UA = {"User-Agent": "ai-reels-bot/0.3 (https://github.com/revaworkspk-dot/ai-reels-bot) python-requests"}
_CFG = profile.load()["scout"]
KEYWORDS = re.compile(_CFG.get("keywords_regex") or ".", re.I)  # niche filter for general feeds (HN, RSS)
EXCLUDE = re.compile(_CFG["exclude_regex"], re.I) if _CFG.get("exclude_regex") else None  # never show these to the Scout


def _get(url: str, **kw):
    try:
        r = requests.get(url, headers={**UA, **kw.pop("headers", {})}, timeout=20, **kw)
        return r.json() if r.status_code == 200 else None
    except Exception as e:  # noqa: BLE001
        print(f"trends: {url[:60]} failed: {e}")
        return None


def _age(ts: float) -> str:
    h = (time.time() - ts) / 3600
    return f"{h:.0f}h" if h < 48 else f"{h / 24:.0f}d"


def hacker_news(limit: int = 12, query: str = "AI") -> list[dict]:
    out, seen = [], set()
    front = _get("https://hn.algolia.com/api/v1/search", params={"tags": "front_page", "hitsPerPage": 60}) or {}
    since = int(time.time() - 48 * 3600)
    recent = _get("https://hn.algolia.com/api/v1/search", params={
        "query": query, "tags": "story", "numericFilters": f"created_at_i>{since},points>80", "hitsPerPage": 40}) or {}
    rank = {h["objectID"]: i + 1 for i, h in enumerate(front.get("hits", []))}
    hits = front.get("hits", []) + recent.get("hits", [])
    hits.sort(key=lambda h: h.get("points") or 0, reverse=True)
    for h in hits:
        t = h.get("title") or ""
        if h["objectID"] in seen or not KEYWORDS.search(t):
            continue
        seen.add(h["objectID"])
        pos = f"front page #{rank[h['objectID']]}" if h["objectID"] in rank else "rising"
        url = h.get("url") or f"https://news.ycombinator.com/item?id={h['objectID']}"
        out.append({"src": "hn", "title": t, "url": url, "value": h.get("points") or 0,
                    "rank": rank.get(h["objectID"]), "age_h": (time.time() - h["created_at_i"]) / 3600,
                    "line": f"HN {pos} · {h.get('points', 0)} pts · {h.get('num_comments', 0)} comments · {_age(h['created_at_i'])}: {t} <{url}>"})
        if len(out) >= limit:
            break
    return out


def hf_papers(limit: int = 8) -> list[dict]:
    data = _get("https://huggingface.co/api/daily_papers", params={"limit": 50}) or []
    items = []
    for p in data:
        paper = p.get("paper") or {}
        items.append((paper.get("upvotes", 0), paper.get("title", ""), paper.get("id", "")))
    items.sort(reverse=True)
    return [{"src": "paper", "title": t, "url": f"https://arxiv.org/abs/{i}", "value": u,
             "line": f"Trending paper · {u} upvotes: {t} <https://arxiv.org/abs/{i}>"} for u, t, i in items[:limit] if t]


def hf_models(limit: int = 8) -> list[dict]:
    data = _get("https://huggingface.co/api/models", params={"sort": "trendingScore", "limit": limit}) or []
    return [{"src": "model", "title": m.get("id"), "url": f"https://huggingface.co/{m.get('id')}", "value": m.get("likes", 0),
             "line": f"Trending model on Hugging Face · {m.get('likes', 0)} likes · {m.get('pipeline_tag') or 'model'}: {m.get('id')} "
                     f"<https://huggingface.co/{m.get('id')}>"} for m in data]


def github_rising(limit: int = 8, queries: tuple | list = ("llm", "ai agent")) -> list[dict]:
    since = (datetime.now(timezone.utc) - timedelta(days=10)).strftime("%Y-%m-%d")
    headers = {"Accept": "application/vnd.github+json"}
    if os.environ.get("GITHUB_TOKEN"):
        headers["Authorization"] = f"Bearer {os.environ['GITHUB_TOKEN']}"
    out = []
    for q in (f"{q} created:>{since}" for q in queries):
        data = _get("https://api.github.com/search/repositories", params={"q": q, "sort": "stars", "order": "desc", "per_page": limit},
                    headers=headers) or {}
        for r in data.get("items", []):
            if any(o["url"] == r["html_url"] for o in out):
                continue
            out.append({"src": "github", "title": f"{r['full_name']} - {(r.get('description') or '')[:120]}", "url": r["html_url"],
                        "value": r["stargazers_count"],
                        "line": f"GitHub rising · {r['stargazers_count']:,} stars in <10 days: {r['full_name']} - "
                                f"{(r.get('description') or '')[:120]} <{r['html_url']}>"})
    out.sort(key=lambda o: -o["value"])
    return out[:limit]


def rss(url: str, limit: int = 8, name: str = "", filter: bool = False, max_age_h: float = 0) -> list[dict]:  # noqa: A002
    """Latest items of an RSS/Atom feed (per-niche news sources). filter=True keeps only keywords_regex matches;
    the channel's exclude_regex always applies; max_age_h drops old or undated items."""
    import xml.etree.ElementTree as ET
    from email.utils import parsedate_to_datetime
    try:
        r = requests.get(url, headers=UA, timeout=20)
        root = ET.fromstring(r.content) if r.status_code == 200 else None
    except Exception as e:  # noqa: BLE001
        print(f"trends: rss {url[:60]} failed: {e}")
        root = None
    if root is None:
        return []
    local = lambda el: el.tag.rsplit("}", 1)[-1]  # noqa: E731
    out = []
    for item in (el for el in root.iter() if local(el) in ("item", "entry")):
        f = {local(c): c for c in item}
        title = (f["title"].text or "").strip() if "title" in f else ""
        link = (f["link"].text or f["link"].get("href") or "").strip() if "link" in f else ""
        when = next(((f[k].text or "") for k in ("pubDate", "published", "updated") if k in f), "")
        headline = title.rsplit(" - ", 1)[0]  # Google News appends " - Outlet"; don't let the outlet's name match
        if not title or not link or (filter and not KEYWORDS.search(headline)) or (EXCLUDE and EXCLUDE.search(headline)):
            continue
        try:
            ts = (parsedate_to_datetime(when) if "," in when else datetime.fromisoformat(when.replace("Z", "+00:00"))).timestamp()
        except Exception:  # noqa: BLE001
            ts = None
        if max_age_h and (ts is None or (time.time() - ts) / 3600 > max_age_h):
            continue
        age = f" · {_age(ts)}" if ts else ""
        out.append({"src": "rss", "title": title, "url": link, "value": 0, "age_h": (time.time() - ts) / 3600 if ts else None,
                    "line": f"{name or 'News'}{age}: {title} <{link}>"})
        if len(out) >= limit:
            break
    return out


def fetch(src: dict, limit: int | None = None) -> list[dict]:
    """Run one source plugin from scout.json."""
    kind, n = src.get("type"), limit or src.get("limit")
    kw = {"limit": n} if n else {}
    if kind == "hn":
        return hacker_news(query=src.get("query", "AI"), **kw)
    if kind == "hf_papers":
        return hf_papers(**kw)
    if kind == "hf_models":
        return hf_models(**kw)
    if kind == "github":
        return github_rising(queries=src.get("queries") or ("llm", "ai agent"), **kw)
    if kind == "rss":
        return rss(src["url"], name=src.get("name") or src.get("section", ""), filter=bool(src.get("filter")),
                   max_age_h=src.get("max_age_h", 0), **kw)
    print(f"trends: unknown source type '{kind}' in scout.json - skipped")
    return []


def collect() -> str:
    """Markdown block of live signals for the Scout prompt. Empty sections are skipped."""
    sections = [(src.get("section") or src.get("type", "?"), fetch(src)) for src in _CFG.get("sources", [])]
    parts = [f"### {name}\n" + "\n".join(f"- {it['line']}" for it in items) for name, items in sections if items]
    print(f"trends: {sum(len(l) for _, l in sections)} signals")
    return "\n\n".join(parts)


# Spike thresholds for breaking-news alerts (per channel, scout.json)
SPIKE = {"hn_points": 250, "hn_max_age_h": 10, "hn_top_rank": 5, "paper_upvotes": 150, "github_stars": 4000,
         "rss_max_age_h": 3, **(_CFG.get("spike_thresholds") or {})}


def spikes() -> list[dict]:
    """Items hot enough to interrupt the day: fast-rising HN stories, viral papers, exploding repos, fresh
    items in feeds marked "breaking": true. Only the channel's own sources are watched."""
    out = []
    for src in _CFG.get("sources", []):
        kind = src.get("type")
        if kind == "hn":
            for it in fetch(src, 20):
                fresh = it["age_h"] <= SPIKE["hn_max_age_h"]
                if fresh and (it["value"] >= SPIKE["hn_points"] or (it["rank"] and it["rank"] <= SPIKE["hn_top_rank"])):
                    out.append(it)
        elif kind == "hf_papers":
            out += [it for it in fetch(src, 10) if it["value"] >= SPIKE["paper_upvotes"]]
        elif kind == "github":
            out += [it for it in fetch(src, 10) if it["value"] >= SPIKE["github_stars"]]
        elif kind == "rss" and src.get("breaking"):
            out += [it for it in fetch(src, 10) if it["age_h"] is not None and it["age_h"] <= SPIKE["rss_max_age_h"]]
    return out


if __name__ == "__main__":
    print(collect())
