"""Free trend boosters for the Scout: what's hot in AI right now, with real popularity numbers. No keys needed.

Sources: Hacker News (Algolia), Hugging Face daily papers (trending arXiv papers) + trending models, GitHub
fastest-rising AI repos. Each returns short lines like "HN #2 · 900 pts · 3h: <title> <url>".
"""
from __future__ import annotations

import os
import re
import time
from datetime import datetime, timedelta, timezone

import requests

UA = {"User-Agent": "ai-reels-bot/0.3 (https://github.com/revaworkspk-dot/ai-reels-bot) python-requests"}
AI_RE = re.compile(r"\b(AI|A\.I\.|LLM|GPT|ChatGPT|OpenAI|Anthropic|Claude|Gemini|DeepMind|Llama|Mistral|DeepSeek|Grok|xAI|"
                   r"neural|machine learning|deep learning|model|agent|agents|robot|robotics|deepfake|chatbot|AGI|Nvidia|"
                   r"transformer|diffusion|copilot|inference|GPU)\b", re.I)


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


def hacker_news(limit: int = 12) -> list[str]:
    out, seen = [], set()
    front = _get("https://hn.algolia.com/api/v1/search", params={"tags": "front_page", "hitsPerPage": 60}) or {}
    since = int(time.time() - 48 * 3600)
    recent = _get("https://hn.algolia.com/api/v1/search", params={
        "query": "AI", "tags": "story", "numericFilters": f"created_at_i>{since},points>80", "hitsPerPage": 40}) or {}
    rank = {h["objectID"]: i + 1 for i, h in enumerate(front.get("hits", []))}
    hits = front.get("hits", []) + recent.get("hits", [])
    hits.sort(key=lambda h: h.get("points") or 0, reverse=True)
    for h in hits:
        t = h.get("title") or ""
        if h["objectID"] in seen or not AI_RE.search(t):
            continue
        seen.add(h["objectID"])
        pos = f"front page #{rank[h['objectID']]}" if h["objectID"] in rank else "rising"
        url = h.get("url") or f"https://news.ycombinator.com/item?id={h['objectID']}"
        out.append(f"HN {pos} · {h.get('points', 0)} pts · {h.get('num_comments', 0)} comments · {_age(h['created_at_i'])}: {t} <{url}>")
        if len(out) >= limit:
            break
    return out


def hf_papers(limit: int = 8) -> list[str]:
    data = _get("https://huggingface.co/api/daily_papers", params={"limit": 50}) or []
    items = []
    for p in data:
        paper = p.get("paper") or {}
        items.append((paper.get("upvotes", 0), paper.get("title", ""), paper.get("id", "")))
    items.sort(reverse=True)
    return [f"Trending paper · {u} upvotes: {t} <https://arxiv.org/abs/{i}>" for u, t, i in items[:limit] if t]


def hf_models(limit: int = 8) -> list[str]:
    data = _get("https://huggingface.co/api/models", params={"sort": "trendingScore", "limit": limit}) or []
    return [f"Trending model on Hugging Face · {m.get('likes', 0)} likes · {m.get('pipeline_tag') or 'model'}: {m.get('id')} "
            f"<https://huggingface.co/{m.get('id')}>" for m in data]


def github_rising(limit: int = 8) -> list[str]:
    since = (datetime.now(timezone.utc) - timedelta(days=10)).strftime("%Y-%m-%d")
    headers = {"Accept": "application/vnd.github+json"}
    if os.environ.get("GITHUB_TOKEN"):
        headers["Authorization"] = f"Bearer {os.environ['GITHUB_TOKEN']}"
    out = []
    for q in (f"llm created:>{since}", f"ai agent created:>{since}"):
        data = _get("https://api.github.com/search/repositories", params={"q": q, "sort": "stars", "order": "desc", "per_page": limit},
                    headers=headers) or {}
        for r in data.get("items", []):
            line = (f"GitHub rising · {r['stargazers_count']:,} stars in <10 days: {r['full_name']} - "
                    f"{(r.get('description') or '')[:120]} <{r['html_url']}>")
            if line not in out:
                out.append(line)
    out.sort(key=lambda l: -int(re.search(r"([\d,]+) stars", l).group(1).replace(",", "")))
    return out[:limit]


def collect() -> str:
    """Markdown block of live signals for the Scout prompt. Empty sections are skipped."""
    sections = [("Hacker News (what tech insiders are upvoting now)", hacker_news()),
                ("Trending AI research papers (Hugging Face daily papers / arXiv)", hf_papers()),
                ("Trending models", hf_models()),
                ("Fastest-rising AI repos on GitHub", github_rising())]
    parts = [f"### {name}\n" + "\n".join(f"- {l}" for l in lines) for name, lines in sections if lines]
    print(f"trends: {sum(len(l) for _, l in sections)} signals")
    return "\n\n".join(parts)


if __name__ == "__main__":
    print(collect())
