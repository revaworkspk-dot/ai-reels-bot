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


def hacker_news(limit: int = 12) -> list[dict]:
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


def github_rising(limit: int = 8) -> list[dict]:
    since = (datetime.now(timezone.utc) - timedelta(days=10)).strftime("%Y-%m-%d")
    headers = {"Accept": "application/vnd.github+json"}
    if os.environ.get("GITHUB_TOKEN"):
        headers["Authorization"] = f"Bearer {os.environ['GITHUB_TOKEN']}"
    out = []
    for q in (f"llm created:>{since}", f"ai agent created:>{since}"):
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


def collect() -> str:
    """Markdown block of live signals for the Scout prompt. Empty sections are skipped."""
    sections = [("Hacker News (what tech insiders are upvoting now)", hacker_news()),
                ("Trending AI research papers (Hugging Face daily papers / arXiv)", hf_papers()),
                ("Trending models", hf_models()),
                ("Fastest-rising AI repos on GitHub", github_rising())]
    parts = [f"### {name}\n" + "\n".join(f"- {it['line']}" for it in items) for name, items in sections if items]
    print(f"trends: {sum(len(l) for _, l in sections)} signals")
    return "\n\n".join(parts)


if __name__ == "__main__":
    print(collect())


# Spike thresholds for breaking-news alerts
SPIKE = {"hn_points": 250, "hn_max_age_h": 10, "hn_top_rank": 5, "paper_upvotes": 150, "github_stars": 4000}


def spikes() -> list[dict]:
    """Items hot enough to interrupt the day: fast-rising HN stories, viral papers, exploding repos."""
    out = []
    for it in hacker_news(20):
        fresh = it["age_h"] <= SPIKE["hn_max_age_h"]
        if fresh and (it["value"] >= SPIKE["hn_points"] or (it["rank"] and it["rank"] <= SPIKE["hn_top_rank"])):
            out.append(it)
    out += [it for it in hf_papers(10) if it["value"] >= SPIKE["paper_upvotes"]]
    out += [it for it in github_rising(10) if it["value"] >= SPIKE["github_stars"]]
    return out
