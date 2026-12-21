"""Backlink finder (decision 260): find fresh public questions and journalist requests a channel can genuinely help
with, and DRAFT answers for a person to post by hand.

Hard limits (agreed with the owner, 21 Dec 2026):
- Nothing is posted anywhere by this code except the draft cards in our own Discord channel and Desk Studio.
- Nothing logs in to LinkedIn or fetches linkedin.com: LinkedIn posts are found only as Brave Search results.
- No paid links, link swaps, fake accounts or invented credentials. A draft is a helpful answer first, with at most one
  link to the channel's own site, and only when that page truly answers the question.

Sources: Brave web search (BRAVE_API_KEY, past week) for LinkedIn posts, Quora and forums; Reddit's public JSON for a
few subreddits (with a proper user agent; Reddit may refuse cloud addresses, then Brave's site:reddit.com query covers it);
Brave for journalist requests (#journorequest and public request pages).

Settings: channel profile `backlinks` (topics, places, question_queries, reddit, journo_queries, daily_cap, journo_cap,
max_age_days, quote_by) and the role `backlinks` in claude_models / claude_effort. Seen links are kept in
data/<channel>/backlinks_seen.json (the AI channel would use data/backlinks_seen.json).

  python -m pipeline.backlinks run [--dry-run] [--count N]
"""
from __future__ import annotations

import argparse
import json
import os
import re
import sys
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path
from urllib.parse import urlparse, urlunparse

import requests

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from pipeline import profile  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
BRAVE = "https://api.search.brave.com/res/v1/web/search"
UA = "web:shortlist-backlink-finder:1.0 (public questions reader; contact via shortlist.ae)"
KEEP_SEEN_DAYS = 90


# ---------------------------------------------------------------- settings
def cfg(p: dict | None = None) -> dict:
    return (p or profile.load()).get("backlinks") or {}


def seen_file(p: dict | None = None) -> Path:
    p = p or profile.load()
    return ROOT / "data" / ("" if p.get("id") == "ai" else p["id"]) / "backlinks_seen.json"


def load_seen(path: Path) -> dict:
    try:
        return json.loads(path.read_text())
    except (FileNotFoundError, ValueError):
        return {}


def save_seen(path: Path, seen: dict, now: datetime) -> None:
    cut = (now - timedelta(days=KEEP_SEEN_DAYS)).date().isoformat()
    keep = {u: d for u, d in seen.items() if str(d) >= cut}
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(dict(sorted(keep.items())), indent=1) + "\n")


def norm_url(u: str) -> str:
    """One spelling per post: https, no www / query / fragment / trailing slash, lower-case host."""
    try:
        p = urlparse(u.strip())
    except ValueError:
        return u.strip()
    host = (p.hostname or "").lower().removeprefix("www.").removeprefix("old.").removeprefix("m.")
    if host.endswith(".linkedin.com"):
        host = "linkedin.com"
    return urlunparse(("https", host, p.path.rstrip("/"), "", "", ""))


def platform_of(u: str) -> str:
    h = urlparse(u).hostname or ""
    m = re.match(r"/r/([A-Za-z0-9_]+)", urlparse(u).path or "")
    if "reddit." in h and m:
        return f"Reddit r/{m.group(1)}"
    for k, name in (("linkedin.", "LinkedIn"), ("reddit.", "Reddit"), ("quora.", "Quora"), ("x.com", "X"), ("twitter.", "X"),
                    ("qwoted.", "Qwoted"), ("featured.", "Featured")):
        if k in h:
            return name
    return h.removeprefix("www.") or "web"


# ---------------------------------------------------------------- dates
_AGO = re.compile(r"(\d+)\s*(minute|hour|day|week|month|year)s?\s+ago", re.I)


def parse_age(page_age: str | None, age: str | None, now: datetime) -> datetime | None:
    """Brave gives page_age (ISO) and/or age ("3 days ago", "December 18, 2026")."""
    for v in (page_age, age):
        if not v:
            continue
        v = str(v).strip()
        try:
            d = datetime.fromisoformat(v.replace("Z", "+00:00"))
            return d if d.tzinfo else d.replace(tzinfo=timezone.utc)
        except ValueError:
            pass
        m = _AGO.search(v)
        if m:
            n, unit = int(m.group(1)), m.group(2).lower()
            days = {"minute": 1 / 1440, "hour": 1 / 24, "day": 1, "week": 7, "month": 30, "year": 365}[unit] * n
            return now - timedelta(days=days)
        for fmt in ("%B %d, %Y", "%b %d, %Y", "%d %B %Y", "%d %b %Y"):
            try:
                return datetime.strptime(v, fmt).replace(tzinfo=timezone.utc)
            except ValueError:
                pass
    return None


# ---------------------------------------------------------------- sources
def brave_web(q: str, count: int = 20, freshness: str = "pw") -> list[dict]:
    key = os.environ.get("BRAVE_API_KEY")
    if not key:
        print("[backlinks] BRAVE_API_KEY is not set: Brave sources skipped")
        return []
    for attempt in range(3):
        try:
            r = requests.get(BRAVE, params={"q": q, "count": count, "freshness": freshness, "safesearch": "moderate"},
                             headers={"X-Subscription-Token": key, "Accept": "application/json"}, timeout=25)
        except requests.RequestException as e:
            print(f"[backlinks] brave network error: {type(e).__name__}")
            time.sleep(2)
            continue
        if r.status_code == 429:  # the free plan allows about one query a second
            time.sleep(2 + attempt * 2)
            continue
        if r.status_code != 200:
            print(f"[backlinks] brave answered {r.status_code} for: {q[:60]}")
            return []
        data = r.json()  # forum threads (Reddit, Quora, expat forums) also come as "discussions", usually with a date
        return (data.get("web") or {}).get("results", []) + [{**d, "description": " ".join(filter(None, [d.get("description"),
                (d.get("data") or {}).get("question"), (d.get("data") or {}).get("top_comment")]))} for d in (data.get("discussions") or {}).get("results", [])]
    return []


def from_brave(queries: list[str], kind: str, now: datetime) -> list[dict]:
    out = []
    for q in queries:
        res, fresh = brave_web(q), "pw"
        if not res:  # Brave dates few LinkedIn / Quora pages; the past month, then only results with a date this week
            time.sleep(1.1)
            res, fresh = brave_web(q, freshness="pm"), "pm"
        print(f"[backlinks] brave {len(res):>2} results ({fresh}): {q[:70]}")
        for it in res:
            url = it.get("url") or ""
            if not url.startswith("http"):
                continue
            date = parse_age(it.get("page_age"), it.get("age"), now)
            if fresh == "pm" and not date:
                continue
            out.append({"kind": kind, "url": url, "platform": platform_of(url), "title": _clean(it.get("title")),
                        "text": _clean(" ".join([it.get("description") or ""] + list(it.get("extra_snippets") or []))),
                        "date": date, "via": "brave"})
        time.sleep(1.1)
    return out


def from_reddit(subs: list[str], now: datetime) -> list[dict]:
    out, token = [], reddit_token()
    print(f"[backlinks] reddit: {'official API' if token else 'public JSON (no Reddit keys set)'}")
    for sub in subs:
        try:
            if token:
                r = requests.get(f"https://oauth.reddit.com/r/{sub}/new", params={"limit": 100, "raw_json": 1},
                                 headers={"User-Agent": UA, "Authorization": f"Bearer {token}"}, timeout=25)
            else:
                r = requests.get(f"https://www.reddit.com/r/{sub}/new.json", params={"limit": 100, "raw_json": 1},
                                 headers={"User-Agent": UA, "Accept": "application/json"}, timeout=25)
        except requests.RequestException as e:
            print(f"[backlinks] reddit r/{sub}: network error {type(e).__name__}")
            continue
        if r.status_code != 200:
            got = reddit_rss(sub, now)
            print(f"[backlinks] reddit r/{sub} JSON answered {r.status_code}; RSS gave {len(got)} posts")
            out += got
            time.sleep(2)
            continue
        posts = [c.get("data") or {} for c in (r.json().get("data") or {}).get("children", [])]
        print(f"[backlinks] reddit r/{sub}: {len(posts)} new posts")
        for d in posts:
            if d.get("stickied") or d.get("over_18") or d.get("locked") or d.get("removed_by_category"):
                continue
            out.append({"kind": "question", "url": "https://www.reddit.com" + (d.get("permalink") or ""), "platform": f"Reddit r/{sub}",
                        "title": _clean(d.get("title")), "text": _clean(d.get("selftext"))[:1500],
                        "date": datetime.fromtimestamp(float(d.get("created_utc") or 0), timezone.utc), "via": "reddit",
                        "comments": d.get("num_comments")})
        time.sleep(2)
    return out


BSKY = "https://api.bsky.app/xrpc/app.bsky.feed.searchPosts"


def from_bluesky(queries: list[str], kind: str, now: datetime, max_age: int = 7) -> list[dict]:
    """Bluesky's public post search (no sign-in): many #journorequest posts are there now."""
    out = []
    since = (now - timedelta(days=max_age)).strftime("%Y-%m-%dT%H:%M:%SZ")
    for q in queries:
        try:
            r = requests.get(BSKY, params={"q": q, "sort": "latest", "since": since, "limit": 50, "lang": "en"},
                             headers={"User-Agent": UA, "Accept": "application/json"}, timeout=25)
        except requests.RequestException as e:
            print(f"[backlinks] bluesky network error: {type(e).__name__}")
            continue
        if r.status_code != 200:
            print(f"[backlinks] bluesky answered {r.status_code} for: {q[:60]}")
            continue
        posts = r.json().get("posts") or []
        print(f"[backlinks] bluesky {len(posts):>2} posts: {q[:70]}")
        for pst in posts:
            rec, who = pst.get("record") or {}, (pst.get("author") or {}).get("handle", "")
            rkey = str(pst.get("uri", "")).rsplit("/", 1)[-1]
            when = parse_age(rec.get("createdAt") or pst.get("indexedAt"), None, now)
            if not (who and rkey and when):
                continue
            text = _clean(rec.get("text"))
            out.append({"kind": kind, "url": f"https://bsky.app/profile/{who}/post/{rkey}", "platform": "Bluesky", "title": text[:200],
                        "text": text, "date": when, "via": "bluesky"})
        time.sleep(0.5)
    return out


def reddit_token() -> str:
    """Reddit's official API (read-only, app-only), used when REDDIT_CLIENT_ID / REDDIT_CLIENT_SECRET are set: Reddit
    refuses its public JSON and RSS from cloud servers."""
    cid, sec = os.environ.get("REDDIT_CLIENT_ID", ""), os.environ.get("REDDIT_CLIENT_SECRET", "")
    if not (cid and sec):
        return ""
    try:
        r = requests.post("https://www.reddit.com/api/v1/access_token", data={"grant_type": "client_credentials"},
                          auth=(cid, sec), headers={"User-Agent": UA}, timeout=25)
        return r.json().get("access_token", "") if r.status_code == 200 else ""
    except (requests.RequestException, ValueError):
        return ""


def reddit_rss(sub: str, now: datetime) -> list[dict]:
    """Reddit's public RSS feed of new posts (Atom), tried when the JSON is refused."""
    import xml.etree.ElementTree as ET
    ns = {"a": "http://www.w3.org/2005/Atom"}
    for host in ("www.reddit.com", "old.reddit.com"):
        try:
            r = requests.get(f"https://{host}/r/{sub}/new/.rss", params={"limit": 50},
                             headers={"User-Agent": UA, "Accept": "application/atom+xml"}, timeout=25)
        except requests.RequestException:
            continue
        if r.status_code != 200:
            continue
        try:
            root = ET.fromstring(r.content)
        except ET.ParseError:
            continue
        out = []
        for e in root.findall("a:entry", ns):
            link = (e.find("a:link", ns).attrib.get("href", "") if e.find("a:link", ns) is not None else "")
            when = parse_age((e.findtext("a:published", "", ns) or e.findtext("a:updated", "", ns)), None, now)
            if link and when:
                out.append({"kind": "question", "url": link, "platform": f"Reddit r/{sub}", "title": _clean(e.findtext("a:title", "", ns)),
                            "text": _clean(e.findtext("a:content", "", ns))[:1500], "date": when, "via": "reddit"})
        return out
    return []


def _clean(t) -> str:
    t = re.sub(r"<[^>]+>", " ", str(t or ""))
    t = t.replace("&amp;", "&").replace("&quot;", '"').replace("&#39;", "'").replace("&lt;", "<").replace("&gt;", ">")
    return re.sub(r"\s+", " ", t).strip()


# ---------------------------------------------------------------- filter and rank
QUESTION = re.compile(r"\?|\b(how|what|which|anyone|any advice|advice|recommend|should i|can i|is it|looking for|help|need)\b", re.I)
JOURNO = re.compile(r"journo ?request|pr ?request|looking for (an? )?(expert|comment|source)|seeking (an? )?(expert|comment)|deadline|"
                    r"(writing|working on) (a|an) (piece|story|article|feature)", re.I)


JOURNO_SUBJECT = re.compile(r"\b(business|founder|entrepreneur|startup|wealth|inheritance|succession|will|tax|expat|family office|investor|relocat\w*|visa)\b", re.I)
UAE_SUBS = ("Reddit r/dubai", "Reddit r/UAE")


def _has(words: list[str], low: str) -> list[str]:
    return [w for w in words if re.search(rf"(?<![a-z]){re.escape(w.lower())}(?![a-z])", low)]


def score(c: dict, conf: dict, now: datetime) -> float:
    low = f" {c['title']} {c['text']} ".lower()
    topics, places = _has(conf.get("topics") or [], low), _has(conf.get("places") or [], low)
    if c["kind"] == "journo":  # a request needs only to be a request and touch the UAE or our subjects; Claude judges the fit
        if not JOURNO.search(low) or not (topics or places or JOURNO_SUBJECT.search(low)):
            return 0
        return 4 + len(topics) * 2 + min(len(places), 2) + (max(0, 3 - (now - c["date"]).days / 2) if c.get("date") else 0)
    if not topics:
        return 0
    if not places and c["platform"] not in UAE_SUBS:  # r/expats, r/pakistan, LinkedIn...: the post itself must name the UAE
        return 0
    s = len(topics) * 2 + min(len(places), 2)
    if QUESTION.search(f" {c['title']} "):
        s += 3
    elif QUESTION.search(low):
        s += 1
    else:
        return 0  # not asking anything (firms promoting their own articles, ads, news)
    if c.get("date"):
        s += max(0, 3 - (now - c["date"]).days / 2)
    return s


def candidates(raw: list[dict], conf: dict, seen: dict, now: datetime, keep: int = 15) -> list[dict]:
    """Fresh (<= max_age_days), not seen before, relevant and question-like; best first; one per link."""
    max_age = timedelta(days=float(conf.get("max_age_days", 7)))
    by_url: dict[str, dict] = {}
    for c in raw:
        u = norm_url(c["url"])
        if not u or u in seen or u in by_url:
            continue
        if "shortlist.ae" in u:  # our own pages never count
            continue
        if c.get("date") and now - c["date"] > max_age:
            continue
        if c["via"] == "reddit" and not c.get("date"):
            continue
        c = {**c, "key": u}
        c["score"] = score(c, conf, now)
        if c["score"] > 0:
            by_url[u] = c
    return sorted(by_url.values(), key=lambda c: -c["score"])[:keep]


# ---------------------------------------------------------------- site pages the drafts may link to
def site_pages(p: dict) -> list[dict]:
    """[{path, title, description}] of the channel's live guides and service pages (empty while the site is halted)."""
    sl = (p.get("caption") or {}).get("site_links") or {}
    if not sl.get("base") or p.get("site_halted"):
        return []
    site = ROOT / ((p.get("article") or {}).get("site_dir") or "sites/shortlist")
    out = []
    for f in sorted((site / "src" / "content" / "pages").glob("*.json")):
        try:
            d = json.loads(f.read_text())
        except ValueError:
            continue
        if not d.get("path") or d.get("path") in ("privacy-policy", "terms-of-use", "data-deletion"):
            continue
        out.append({"path": f"/{d['path'].strip('/')}/", "title": d.get("seo_title") or d.get("title", ""), "description": d.get("description", "")})
    for f in sorted((site / "src" / "content" / "guides").glob("*.md")):
        head = f.read_text(encoding="utf-8").split("---", 2)
        fm = head[1] if len(head) >= 3 else ""
        if re.search(r"^draft:\s*true", fm, re.M):
            continue
        t = re.search(r'^title:\s*"?(.+?)"?\s*$', fm, re.M)
        d = re.search(r'^description:\s*"?(.+?)"?\s*$', fm, re.M)
        out.append({"path": f"/guides/{f.stem}/", "title": t.group(1) if t else f.stem, "description": d.group(1) if d else ""})
    return out


# ---------------------------------------------------------------- Claude: choose and draft
SCHEMA = {
    "type": "object",
    "properties": {
        "items": {"type": "array", "items": {"type": "object", "properties": {
            "id": {"type": "integer"},
            "use": {"type": "boolean"},
            "why": {"type": "string"},
            "question": {"type": "string"},
            "draft": {"type": "string"},
            "guide": {"type": "string"},
            "deadline": {"type": "string"},
            "outlet": {"type": "string"},
        }, "required": ["id", "use", "why"]}},
        "extra": {"type": "array", "items": {"type": "object", "properties": {
            "url": {"type": "string"},
            "posted": {"type": "string"},
            "title": {"type": "string"},
            "why": {"type": "string"},
            "question": {"type": "string"},
            "draft": {"type": "string"},
            "guide": {"type": "string"},
            "deadline": {"type": "string"},
            "outlet": {"type": "string"},
        }, "required": ["url", "posted", "question", "draft"]}},
        "note": {"type": "string"},
    },
    "required": ["items"],
}


def task_text(cands: list[dict], pages: list[dict], kind: str, cap: int, base: str, quote_by: dict, want_more: bool = False,
              max_age: int = 7, today: str = "", seen_hint: str = "none") -> str:
    rows = []
    for i, c in enumerate(cands):
        when = c["date"].strftime("%d %b %Y") if c.get("date") else "this week"
        rows.append(f"[{i}] {c['platform']} · {when} · {c['url']}\n    title: {c['title'][:300]}\n    text: {c['text'][:1200]}")
    guides = "\n".join(f"- {g['path']} - {g['title']}" + (f": {g['description'][:160]}" if g["description"] else "") for g in pages) or "- (none: never add a link)"
    if kind == "journo":
        what = (f"These are public posts that may be journalist or podcast requests for expert comment. Choose at most {cap} that are "
                f"genuine, open requests where a UAE corporate service provider can truly add expert comment (UAE business setup, "
                f"free zones, DIFC/ADGM structures, foundations, wealth, succession, wills, corporate tax). For each, write a short "
                f"quote of 60-120 words that {quote_by['name']}, {quote_by['role']} at Shortlist, could send. Put the deadline "
                f"(as written in the request, or \"not stated\") in `deadline` and the outlet if named in `outlet`.")
    else:
        what = (f"These are fresh public questions. Choose at most {cap} where a real, specific answer helps the person (company "
                f"setup, free zones, mainland, DIFC/ADGM, foundations, wills and succession, corporate tax, VAT, golden visas, bank "
                f"accounts) and that are still open. For each, write the reply a knowledgeable person at Shortlist would post by hand: "
                f"60-170 words, plain English, the answer first.")
    search = (f"""
FINDING MORE: the candidate list below is short. Use WebSearch to find more posts of the same kind published in the last
{max_age} days (today is {today}): public LinkedIn posts (only from search results - never open linkedin.com), Reddit
threads in r/dubai, r/UAE, r/expats or r/pakistan, Quora questions, expat forums""" + (", or journalist requests (#journorequest, "
              "#prrequest on X/Bluesky/LinkedIn, public Qwoted or Featured pages)" if kind == "journo" else "") + f""". You may open
Reddit, Quora and forum pages to read the question and check the date. For Reddit, WebFetch the public listing
https://www.reddit.com/r/<sub>/new.json?limit=50 (or https://old.reddit.com/r/<sub>/new/): `created_utc` is the date. Add each in `extra` with its exact `url`, the date it
was `posted` (YYYY-MM-DD, as shown on the page or the search result; skip it if you cannot see a date) and the same fields
as a chosen item. Never invent a post, a URL or a date. Do not re-list these already seen: {seen_hint}
""" if want_more else "")
    return f"""{what}
{search}
In `note`, say in one or two lines what you searched and why nothing (or little) was usable, if so.
Return every candidate in `items` with its `id` and `use` (true for the chosen ones, false for the rest) and a short `why`.
For chosen ones also fill `question` (one line: what they asked) and `draft` (the text to post, no greeting like "Great question").

Site pages you may point to (path - title). Fill `guide` with ONE path only when that page directly answers the question
and the platform accepts a helpful link (LinkedIn comments and Quora answers usually do; Reddit often removes links - leave
it empty there unless the sub clearly allows it). Otherwise leave `guide` empty. Never put any link in `draft` itself: the
link is added by code as the last line. Base: {base}
{guides}

Candidates:
""" + ("\n\n".join(rows) or "(none found by the search API today)")


def system_text(p: dict) -> str:
    try:
        return profile.role_prompt("backlinks", p)
    except FileNotFoundError:
        return ""


def draft(cands: list[dict], pages: list[dict], kind: str, cap: int, p: dict, seen: dict | None = None,
          now: datetime | None = None) -> list[dict]:
    from pipeline import claude_cli
    if cap <= 0:
        return []
    now = now or datetime.now(timezone.utc)
    seen = seen or {}
    max_age = int(cfg(p).get("max_age_days", 7))
    want_more = True  # the APIs miss most fresh posts (21 Dec dry runs): Claude always looks for more, dates checked here
    people = {"sara": {"name": "Sara Fahad", "role": "Director"}}
    quote_by = people.get(cfg(p).get("quote_by", "sara"), people["sara"])
    base = ((p.get("caption") or {}).get("site_links") or {}).get("base", "")
    hint = ", ".join(sorted(seen)[-40:]) or "none"
    out = claude_cli.run_agent("backlinks", task_text(cands, pages, kind, cap, base, quote_by, want_more, max_age, now.date().isoformat(), hint),
                               SCHEMA, tools="WebSearch,WebFetch", system=system_text(p), timeout=1200, max_turns=40 if want_more else 20)
    print(f"[backlinks] {kind}: {len(out.get('items') or [])} judged, {len(out.get('extra') or [])} found by Claude. Note: {str(out.get('note') or '-')[:400]}")
    cands, items = list(cands), list(out.get("items") or [])
    for x in out.get("extra") or []:  # posts Claude found itself: checked here like the search API's (date, seen, not ours)
        url = str(x.get("url") or "").strip()
        key, posted = norm_url(url), parse_age(str(x.get("posted") or ""), None, now)
        if not url.startswith("https://") or "shortlist.ae" in key or key in seen or any(c["key"] == key for c in cands):
            continue
        if not posted or now - posted > timedelta(days=max_age) or posted > now + timedelta(days=1):
            print(f"[backlinks] {kind} extra dropped (date {x.get('posted')!r}): {url[:100]}")
            continue
        cands.append({"kind": kind, "url": url, "key": key, "platform": platform_of(url), "title": _clean(x.get("title") or x.get("question"))[:300],
                      "text": "", "date": posted, "via": "claude"})
        items.append({**x, "id": len(cands) - 1, "use": True})
    out = {"items": items}
    for it in out.get("items") or []:  # public posts only; shows why each was taken or left
        i = it.get("id")
        if isinstance(i, int) and 0 <= i < len(cands):
            print(f"[backlinks] {kind} [{i}] {'USE ' if it.get('use') else 'skip'} {cands[i]['platform']}: {cands[i]['title'][:80]} - {str(it.get('why'))[:140]}")
    return finish(out.get("items") or [], cands, pages, kind, cap, base, quote_by)


LINK = re.compile(r"https?://\S+|\bwww\.\S+|\b[a-z0-9-]+\.(?:ae|com|org|net|io)(?:/\S*)?", re.I)


def finish(items: list[dict], cands: list[dict], pages: list[dict], kind: str, cap: int, base: str, quote_by: dict) -> list[dict]:
    """Checks in code what the prompt asks: a chosen id that exists, a non-empty draft with no links of its own, at most one
    link (to a page that exists) added as the last line, the cap."""
    known = {g["path"] for g in pages}
    done, used = [], set()
    for it in items:
        i = it.get("id")
        if not it.get("use") or not isinstance(i, int) or not 0 <= i < len(cands) or i in used:
            continue
        text = LINK.sub("", str(it.get("draft") or "")).strip()
        text = re.sub(r"[ \t]+\n", "\n", re.sub(r"[ \t]{2,}", " ", text))
        if len(text.split()) < 25:
            continue
        guide = str(it.get("guide") or "").strip()
        guide = guide if guide in known else ""
        c = cands[i]
        if c["platform"].startswith("Reddit"):
            guide = ""  # Reddit: no links (most UAE subs remove self-promotion)
        url = f"{base.rstrip('/')}{guide}" if guide and base else ""
        if kind == "journo":
            text = f"{text}\n\n{quote_by['name']}, {quote_by['role']}, Shortlist Consultancy (Dubai)" + (f" - {base.removeprefix('https://')}" if base else "")
        elif url:
            text = f"{text}\n\nMore detail: {url}"
        used.add(i)
        done.append({"kind": kind, "url": c["url"], "key": c["key"], "platform": c["platform"], "title": c["title"],
                     "date": c["date"].date().isoformat() if c.get("date") else "", "question": str(it.get("question") or c["title"])[:300],
                     "why": str(it.get("why") or "")[:300], "draft": text[:3500], "guide": url,
                     "deadline": str(it.get("deadline") or "")[:120], "outlet": str(it.get("outlet") or "")[:120]})
        if len(done) >= cap:
            break
    return done


# ---------------------------------------------------------------- cards
def card_embed(d: dict) -> dict:
    journo = d["kind"] == "journo"
    head = "📰 Journalist request" if journo else f"💬 Question on {d['platform']}"
    fields = [{"name": "They asked" if not journo else "The request", "value": d["question"][:1000] or "-", "inline": False},
              {"name": "Where", "value": f"[{d['platform']}]({d['url']})" + (f" · {d['date']}" if d["date"] else ""), "inline": True}]
    if journo:
        fields.append({"name": "Deadline", "value": (d["deadline"] or "not stated")[:200], "inline": True})
    if d["guide"]:
        fields.append({"name": "Guide linked", "value": d["guide"][:300], "inline": True})
    foot = ("Reply by hand before the deadline, from Sara's own account. Check every fact first." if journo else
            "Post by hand from your own account; change anything. Never paste the same text twice.")
    return {"title": head[:256], "url": d["url"], "description": d["draft"][:4000], "fields": fields, "footer": {"text": foot}}


def buttons(d: dict) -> list[dict]:
    from pipeline import discord
    return [discord._btn("📋 Copy text", "blcopy", 1), {"type": 2, "style": 5, "label": "🔗 Open post", "url": d["url"][:512]},
            discord._btn("✅ Posted", "blok", 3), discord._btn("⏭️ Skip", "blskip", 2)]


def post_cards(drafts: list[dict], counts: dict) -> None:
    from pipeline import desk, discord
    q = [d for d in drafts if d["kind"] == "question"]
    j = [d for d in drafts if d["kind"] == "journo"]
    discord.post(content=(f"🔗 **Backlink drafts for today**: {len(q)} question(s), {len(j)} journalist request(s) "
                          f"(from {counts.get('found', 0)} fresh posts). Nothing is posted by the bot: copy, change, post by hand."))
    for d in drafts:
        discord.post(embeds=[card_embed(d)], buttons=buttons(d))
        desk.note("backlink", title=f"Backlink drafts · {datetime.now(timezone.utc).strftime('%d %b')}", **{k: d[k] for k in (
            "kind", "url", "platform", "date", "question", "draft", "guide", "deadline", "outlet")})


# ---------------------------------------------------------------- run
def run(dry: bool = False, count: int | None = None, max_age: int | None = None) -> int:
    p = profile.load()
    conf = cfg(p)
    if max_age:  # sample runs only (the workflow allows it on dry runs): look further back than the daily 7 days
        conf = {**conf, "max_age_days": max_age}
        p = {**p, "backlinks": conf}
    if not conf.get("enabled"):
        print(f"[backlinks] not switched on for {p['id']} (profile backlinks.enabled)")
        return 0
    now = datetime.now(timezone.utc)
    sf = seen_file(p)
    seen = load_seen(sf)
    cap = int(count or conf.get("daily_cap", 5))
    jcap = min(int(conf.get("journo_cap", 2)), cap)

    age = int(conf.get("max_age_days", 7))
    raw = (from_brave(conf.get("question_queries") or [], "question", now) + from_reddit(conf.get("reddit") or [], now)
           + from_bluesky(conf.get("bluesky_questions") or [], "question", now, age))
    qc = candidates(raw, conf, seen, now, keep=15)
    jraw = from_brave(conf.get("journo_queries") or [], "journo", now) + from_bluesky(conf.get("bluesky_journo") or [], "journo", now, age)
    jc = candidates(jraw, conf, seen, now, keep=8)
    print(f"[backlinks] {len(raw)} question results -> {len(qc)} candidates; {len(jraw)} request results -> {len(jc)} candidates")

    pages = site_pages(p)
    journos = draft(jc, pages, "journo", jcap, p, seen, now)
    questions = draft(qc, pages, "question", cap - len(journos), p, seen, now)
    drafts = journos + questions

    for c in qc + jc + drafts:  # every post Claude looked at, or found and drafted, is not offered again
        seen[c["key"]] = now.date().isoformat()
    Path("work").mkdir(exist_ok=True)
    Path("work/backlinks.json").write_text(json.dumps(drafts, indent=1, ensure_ascii=False))

    if dry:
        print(f"\n===== DRY RUN: {len(drafts)} draft(s), nothing posted, seen list unchanged =====")
        for n, d in enumerate(drafts, 1):
            print(f"\n--- {n}. {d['kind']} · {d['platform']} · {d['date']} · {d['url']}")
            print(f"Asked: {d['question']}")
            if d["kind"] == "journo":
                print(f"Deadline: {d['deadline'] or 'not stated'}" + (f" · Outlet: {d['outlet']}" if d["outlet"] else ""))
            print(f"Why: {d['why']}\n\n{d['draft']}")
        return 0
    save_seen(sf, seen, now)
    if drafts:
        post_cards(drafts, {"found": len(qc) + len(jc)})
    else:
        print("[backlinks] nothing worth answering today; no card posted")
    return 0


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("cmd", choices=["run"])
    ap.add_argument("--dry-run", action="store_true")
    ap.add_argument("--count", type=int, default=None)
    ap.add_argument("--max-age", type=int, default=None)
    a = ap.parse_args()
    return run(dry=a.dry_run, count=a.count, max_age=a.max_age if a.dry_run else None)


if __name__ == "__main__":
    sys.exit(main())
