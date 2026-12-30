"""Question guides bank (owner, 30 Dec 2026, decision 314): website guides and their reel scripts written ahead, in batches,
and kept as a series until the owner taps.

The questions live in `channels/<id>/guide-bank.json` (profile `guide_bank.file`): 100 to start, 70 on the channel's
services and 30 on everyday UAE rules. For each question the bot spends Claude compute only (Max subscription, no
ElevenLabs credits):
  1. the guide writer (role `guide`, prompt pipeline/prompts/guide.md) researches official pages and writes the guide;
  2. a code check lists stock "machine" phrases (TELLS);
  3. an independent critic (role `guide_critic`) re-checks every fact against official pages, cuts padding and the
     listed phrases, and passes, revises or rejects the guide;
  4. the reel writer and critic of the channel (script_engine, the same as every reel) write and check a reel script
     from the checked guide - stored only.
Everything is saved on R2 under <state>/guide-bank/<nnn>/ (article.json, <slug>.md, script.json, critic.json,
status.json) and posted as one card per question in Discord and the Desk Studio. Buttons:
  🌐 Publish article (not for specialist topics) / ✅ Reviewed by <reviewer>, publish (specialist topics: wills,
  inheritance, tax, immigration, family law) / 🎙️ Make reel (make-reel.yml mode voice from the stored script: the
  only step that spends ElevenLabs credits, one reel per tap) / ✏️ Change / ⏭️ Skip.
A reel made from a bank script carries `guide_bank`; when it is published, publish.yml starts guide-bank.yml mode
attach instead of a new article, and the reel plays on its guide.

  python pipeline/guide_bank.py plan --items next:10      -> the item numbers to draft (JSON list)
  python pipeline/guide_bank.py draft --n 7 [--feedback ...] [--previous <article.json url>]
  python pipeline/guide_bank.py card --n 7
  python pipeline/guide_bank.py publish --n 7 [--reviewed]
  python pipeline/guide_bank.py skip --n 7
  python pipeline/guide_bank.py attach --n 7 --run <reel run id>
  python pipeline/guide_bank.py index                     -> <state>/guide-bank/index.json + a summary line
"""
from __future__ import annotations

import argparse
import json
import os
import re
import sys
import time
from pathlib import Path

import requests

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
from pipeline import profile  # noqa: E402
from pipeline import article as ART  # noqa: E402

WORK = ROOT / "work" / "guide-bank"
MEDIA = os.environ.get("R2_PUBLIC_BASE", "https://media.reva-works.com")
# the site's topic labels (shown above the title and on cards); everyday guides get their own four
TOPICS = ART.TOPICS + ["Property", "Employment", "Family", "Daily life"]

# Stock phrases that make a page read as machine-written (owner, 30 Dec: "no signs of the article being AI written").
# The writer is told to avoid them, the critic removes them, and this check catches what is left.
TELLS = [r"\bdelv(e|es|ing)\b", r"\bin today'?s\b", r"\bever[- ]evolving\b", r"\blandscape\b", r"\bnavigat(e|es|ing)\b",
         r"\bit'?s (important|worth) (to note|noting)\b", r"\bit is (important|worth) (to note|noting)\b", r"\bwhether you'?re\b",
         r"\bseamless(ly)?\b", r"\brobust\b", r"\bunlock(s|ing)?\b", r"\bembark\b", r"\bgame[- ]changer\b", r"\btapestry\b",
         r"\brealm\b", r"\bplethora\b", r"\bmyriad\b", r"\bpivotal\b", r"\bvibrant\b", r"\bbustling\b", r"\bnestled\b",
         r"\belevate(s|d)?\b", r"\bempower(s|ing)?\b", r"\bstreamline(s|d)?\b", r"\blook no further\b", r"\brest assured\b",
         r"\ba testament to\b", r"\bpeace of mind\b", r"\bhassle[- ]free\b", r"\b(comprehensive|ultimate) guide\b",
         r"\bin conclusion\b", r"\bin summary\b", r"\bwhen it comes to\b", r"\bdive into\b", r"\bdeep dive\b",
         r"(^|[.!?]\s+)(Furthermore|Moreover|Additionally),"]
TELL_RE = [re.compile(t, re.I | re.M) for t in TELLS]

ARTICLE_SCHEMA = {
    "type": "object",
    "properties": {
        "slug": {"type": "string"}, "title": {"type": "string"}, "description": {"type": "string"},
        "topic": {"type": "string"}, "lesson": {"type": "string"}, "angle": {"type": "string"}, "checked": {"type": "string"},
        "takeaways": {"type": "array", "items": {"type": "string"}},
        "faqs": {"type": "array", "items": {"type": "object", "properties": {"q": {"type": "string"}, "a": {"type": "string"}},
                                             "required": ["q", "a"]}},
        "body": {"type": "string", "description": "Markdown body: ## sections, optional table, at most one > pull quote, closing checklist"},
        "sources": {"type": "array", "items": {"type": "object", "properties": {"title": {"type": "string"}, "url": {"type": "string"}},
                                               "required": ["title", "url"]}},
        "link_words": {"type": "array", "items": {"type": "string"}},
    },
    "required": ["slug", "title", "description", "topic", "lesson", "angle", "takeaways", "faqs", "body", "sources"],
}
CRITIC_SCHEMA = {
    "type": "object",
    "properties": {
        "verdict": {"type": "string", "enum": ["pass", "revised", "reject"]},
        "notes": {"type": "array", "items": {"type": "string"}},
        "fact_checks": {"type": "array", "items": {"type": "object", "properties": {
            "claim": {"type": "string"}, "url": {"type": "string"}, "status": {"type": "string", "enum": ["confirmed", "corrected", "removed"]}},
            "required": ["claim", "status"]}},
        "article": ARTICLE_SCHEMA,
    },
    "required": ["verdict", "notes", "fact_checks"],
}


# ---------------------------------------------------------------- the series
def cfg(p: dict | None = None) -> dict:
    c = (p or profile.load()).get("guide_bank") or {}
    return c if c.get("enabled") else {}


def bank(p: dict | None = None) -> dict:
    p = p or profile.load()
    return json.loads((Path(p["dir"]) / (cfg(p).get("file") or "guide-bank.json")).read_text())


def item(n: int, p: dict | None = None) -> dict:
    for it in bank(p)["items"]:
        if it["n"] == n:
            return it
    raise SystemExit(f"no question {n} in the bank")


def prefix(n: int | None = None, p: dict | None = None) -> str:
    """R2 key folder of the bank (state/<channel>/guide-bank) or of one item (…/007)."""
    root = f"{profile.state_prefix(p or profile.load())}/guide-bank"
    return root if n is None else f"{root}/{n:03d}"


def url(n: int, name: str = "", p: dict | None = None) -> str:
    return f"{MEDIA}/{prefix(n, p)}" + (f"/{name}" if name else "")


def get_json(u: str) -> dict | None:
    """A JSON file on R2, past the CDN cache (statuses change within minutes)."""
    try:
        r = requests.get(u, params={"t": int(time.time())}, timeout=30)
    except requests.RequestException:
        return None
    if r.status_code != 200:
        return None
    try:
        return r.json()
    except ValueError:
        return None


def status(n: int) -> dict:
    return get_json(url(n, "status.json")) or {}


def item_dir(n: int) -> Path:
    d = WORK / f"{n:03d}"
    d.mkdir(parents=True, exist_ok=True)
    return d


def set_status(n: int, state: str, **extra) -> dict:
    """Writes work/guide-bank/<nnn>/status.json (the workflow uploads the folder). Keeps what was there."""
    st = {**status(n), **{k: v for k, v in extra.items() if v is not None}, "n": n, "status": state,
          "at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())}
    st.setdefault("history", []).append({"status": state, "at": st["at"], "run": os.environ.get("GITHUB_RUN_ID", "local")})
    st["history"] = st["history"][-20:]
    (item_dir(n) / "status.json").write_text(json.dumps(st, indent=1, ensure_ascii=False))
    return st


PENDING = ("", "failed")  # never drafted, or the last draft broke


def parse_items(spec: str, statuses: dict[int, str], all_n: list[int]) -> list[int]:
    """"next:10" = the next 10 questions not drafted yet, in the bank's order; "1-10,15" = exactly those."""
    spec = (spec or "").strip().lower() or "next:10"
    if spec.startswith("next"):
        k = int(spec.split(":", 1)[1]) if ":" in spec else 10
        return [n for n in all_n if statuses.get(n, "") in PENDING][:max(1, min(k, 25))]
    out: list[int] = []
    for part in spec.replace(" ", "").split(","):
        if not part:
            continue
        a, _, b = part.partition("-")
        lo, hi = int(a), int(b or a)
        out += [n for n in range(lo, hi + 1) if n in all_n and n not in out]
    return out


# ---------------------------------------------------------------- checks
def tells(a: dict) -> list[str]:
    """The stock phrases (and em dashes) left in a guide's reader-facing text."""
    text = "\n".join([a.get("title", ""), a.get("description", ""), a.get("lesson", ""), a.get("body", "")]
                     + list(a.get("takeaways") or []) + [f"{f.get('q', '')} {f.get('a', '')}" for f in a.get("faqs") or []])
    found: list[str] = []
    for rx in TELL_RE:
        for m in rx.finditer(text):
            w = m.group(0).strip().strip(" .!?,")
            if w.lower() not in (x.lower() for x in found):
                found.append(w)
    if text.count("\u2014") > 0:
        found.append(f"em dash x{text.count(chr(0x2014))}")
    return found


def problems(a: dict) -> list[str]:
    """Hard faults a guide may not be published with."""
    out = []
    words = len(re.findall(r"\w+", a.get("body", "")))
    if words < 600:
        out.append(f"only {words} words")
    if not a.get("sources"):
        out.append("no sources")
    if len(re.findall(r"^## ", a.get("body", ""), re.M)) < 3:
        out.append("fewer than 3 sections")
    if re.search(r"^##\s*Sources", a.get("body", ""), re.M | re.I):
        out.append("its own Sources heading")
    bad = ART.not_english(a)
    if bad:
        out.append("not English in " + ", ".join(bad))
    return out


# ---------------------------------------------------------------- writing
def _efforts(over: dict) -> None:
    """The guide bank's effort for this run (profile guide_bank.effort): the reel writer and critic too, without changing the profile."""
    from pipeline import claude_cli
    os.environ["CLAUDE_EFFORT_JSON"] = json.dumps({**claude_cli.setting("claude_effort"), **over})


def task_text(it: dict, existing: list[str], pages: list[str], today: str, feedback: str = "", previous: dict | None = None) -> str:
    near = [x for x in pages if any(x.startswith(f"/guides/{s}/ ") for s in it.get("near") or [])]
    parts = [
        f"QUESTION: {it['q']}",
        f"WHO ASKS: {it.get('who') or 'people in the UAE'}",
        f"SUBJECT AREA: {it.get('hub', '')}",
        f"TODAY: {today}",
        "TOPICS (pick exactly one for `topic`): " + ", ".join(TOPICS),
        "NEARBY GUIDES (live; do not repeat them, take your own angle):\n" + ("\n".join(f"- {x}" for x in near) or "- none"),
        "SLUGS ALREADY ON THE SITE (do not reuse one): " + ", ".join(existing),
        "SITE PAGES YOU MAY LINK TO:\n" + "\n".join(f"- {x}" for x in pages),
    ]
    if previous:
        parts.append("YOUR PREVIOUS DRAFT (keep what works, change what the owner asks):\n"
                     + json.dumps({k: previous.get(k) for k in ("title", "description", "body", "faqs", "sources")}, ensure_ascii=False)[:20000])
    if feedback:
        parts.append(f"THE OWNER'S CHANGE REQUEST (do exactly this): {feedback}")
    parts.append("Research the official pages first, then write the guide.")
    return "\n\n".join(parts)


def critic_task(it: dict, a: dict, found: list[str], probs: list[str], pages: list[str]) -> str:
    near = [x for x in pages if any(x.startswith(f"/guides/{s}/ ") for s in it.get("near") or [])]
    return "\n\n".join([
        f"QUESTION: {it['q']}", f"WHO ASKS: {it.get('who') or 'people in the UAE'}",
        "TOPICS (`topic` must be exactly one): " + ", ".join(TOPICS),
        "NEARBY GUIDES:\n" + ("\n".join(f"- {x}" for x in near) or "- none"),
        "SITE PAGES (the only internal links allowed):\n" + "\n".join(f"- {x}" for x in pages),
        "THE CODE CHECK FOUND THESE MACHINE PHRASES (remove every one): " + (", ".join(found) or "none"),
        "THE CODE CHECK FOUND THESE FAULTS (fix every one): " + (", ".join(probs) or "none"),
        "THE DRAFT GUIDE:\n" + json.dumps(a, ensure_ascii=False)[:40000],
        "Check it as your role says. If you change anything, return the whole corrected guide in `article`.",
    ])


def write_article(it: dict, feedback: str = "", previous: dict | None = None) -> tuple[dict, dict]:
    from pipeline import claude_cli
    p = profile.load()
    site = ROOT / ART.cfg(p).get("site_dir", "sites/shortlist")
    existing = sorted(f.stem for f in (site / "src" / "content" / "guides").glob("*.md"))
    pages = ART.site_pages(site)
    today = ART.local_today(p).isoformat()
    d = item_dir(it["n"]) if it.get("n") else None
    a = claude_cli.run_agent("guide", task_text(it, existing, pages, today, feedback, previous), ARTICLE_SCHEMA,
                             tools="WebSearch,WebFetch", timeout=2400, max_turns=30)
    if d:  # saved at once: a critic that fails or times out never throws the writer's work away (owner, 30 Dec)
        (d / "writer.json").write_text(json.dumps(a, indent=1, ensure_ascii=False))
    found, probs = tells(a), problems(a)
    try:
        crit = claude_cli.run_agent("guide_critic", critic_task(it, a, found, probs, pages), CRITIC_SCHEMA,
                                    tools="WebSearch,WebFetch", timeout=2400, max_turns=30)
    except Exception as e:  # noqa: BLE001 - keep the draft, flag it for the owner
        print(f"critic did not finish: {str(e)[-300:]}")
        crit = {"verdict": "unchecked", "notes": ["The critic did not finish: this draft is the writer's, not fact-checked. "
                                                  "Tap Change (any comment) to run the check again."], "fact_checks": []}
    if crit["verdict"] == "revised" and crit.get("article"):
        a = crit["article"]
    left = tells(a)
    if left and crit["verdict"] != "reject":  # one narrow pass: only these phrases change, nothing else
        try:
            fix = claude_cli.run_agent(
                "guide_critic", "Replace ONLY these phrases in the guide with plain wording (keep every fact, link and heading; "
                "change nothing else) and return the whole guide: " + ", ".join(left) + "\n\nGUIDE:\n"
                + json.dumps(a, ensure_ascii=False)[:40000], ARTICLE_SCHEMA, tools="", timeout=1200, max_turns=4)
            if not problems(fix) or problems(fix) == problems(a):
                a = fix
            crit["notes"] = list(crit.get("notes") or []) + [f"Plain-wording pass: {', '.join(left)}"]
        except Exception as e:  # noqa: BLE001 - the phrases stay listed on the card
            print(f"plain-wording pass did not finish: {str(e)[-300:]}")
    a["slug"] = ART.slugify(a.get("slug") or a["title"])
    if a["slug"] in existing and not (previous and previous.get("slug") == a["slug"]):
        a["slug"] = ART.free_slug(a["slug"], existing)
    if a.get("topic") not in TOPICS:
        a["topic"] = ART.topic_label(a.get("topic", ""), f"{a.get('title', '')} {it.get('hub', '')}")
    known = {x.split(" - ")[0] for x in pages} | {"/", "/guides/", "/contact/", "/setup/", "/find-your-structure/"}
    a["body"] = ART.fix_links(a["body"], known, a["slug"])
    a["checked"] = a.get("checked") or today
    crit["tells_left"] = tells(a)
    crit["problems"] = problems(a)
    return a, crit


def write_reel(it: dict, a: dict) -> tuple[dict, dict]:
    """The reel script for this question, written and checked by the channel's own reel writer and critic, from the checked
    guide. Stored only: no voice, no pictures, no credits."""
    from pipeline import script_engine as se
    from pipeline import make_reel as MR
    from pipeline import location as LOC
    from pipeline.claude_cli import ClaudeError
    topic = {
        "title": it["q"],
        "angle": (f"Answer this question for {it.get('who') or 'people in the UAE'}. The website guide below was researched and "
                  "checked against official pages: build the reel on its facts and sources (add a fact only from an official "
                  f"page). The reel ends by pointing to the full guide on the website. Lesson: {a['lesson']}"),
        "guide": {"title": a["title"], "takeaways": a.get("takeaways") or [], "faqs": (a.get("faqs") or [])[:3],
                  "body": a["body"][:6000]},
        "sources": a.get("sources") or [],
    }
    draft = se.write(topic)
    final, critic = se.critique(draft)
    probs = se.validate(final)
    if probs:
        try:
            final, c2 = se.critique({**final, "_structural_problems": probs})
            critic["notes"] = list(critic.get("notes") or []) + list(c2.get("notes") or [])
        except ClaudeError as e:
            critic["notes"] = list(critic.get("notes") or []) + [f"Second critic pass did not run ({str(e)[:120]})"]
        final.pop("_structural_problems", None)
        probs = se.validate(final)
    final["topic_id"] = None
    final["guide_bank"] = it["n"]
    final["verification"] = critic.get("verification", "confirmed")
    final["verification_note"] = critic.get("verification_note", "")
    LOC.fix(final, profile.load())
    final["caption_full"] = MR.full_caption(final)
    critic["problems"] = probs
    return final, critic


def render(a: dict, n: int, today: str) -> str:
    md = ART.render_md({**a, "topic": a["topic"]}, None, [], f"/guides/{a['slug']}", today)
    return md.replace(f"\npublished: {today}\n", f"\npublished: {today}\nbank: {n}\n", 1)


def draft(n: int, feedback: str = "", previous: dict | None = None, reel: bool = True) -> dict:
    p = profile.load()
    it = item(n, p)
    _efforts({k: v for k, v in (cfg(p).get("effort") or {}).items() if v})
    d = item_dir(n)
    a, crit = write_article(it, feedback, previous)
    today = ART.local_today(p).isoformat()
    md = render(a, n, today)
    (d / f"{a['slug']}.md").write_text(md)
    art = {**a, "n": n, "q": it["q"], "who": it.get("who"), "hub": it.get("hub"), "kind": it.get("kind"),
           "specialist": bool(it.get("specialist")), "md_file": f"{a['slug']}.md", "markdown": md, "made": today}
    (d / "article.json").write_text(json.dumps(art, indent=1, ensure_ascii=False))
    reel_state = {}
    if reel and crit["verdict"] not in ("reject", "unchecked"):
        try:
            script, rcrit = write_reel(it, a)
            (d / "script.json").write_text(json.dumps(script, indent=1, ensure_ascii=False))
            reel_state = {"reel_verdict": rcrit.get("verdict"), "reel_notes": (rcrit.get("notes") or [])[:8], "reel_problems": rcrit.get("problems") or []}
        except Exception as e:  # noqa: BLE001 - the guide is kept; Change writes the script again
            print(f"reel script did not finish: {str(e)[-300:]}")
            reel_state = {"reel_verdict": "failed", "reel_notes": ["The reel script did not finish: tap Change to write it again."]}
    (d / "critic.json").write_text(json.dumps({"article": crit, **reel_state}, indent=1, ensure_ascii=False))
    state = "needs_owner" if crit["verdict"] in ("reject", "unchecked") or crit.get("problems") else "drafted"
    set_status(n, state, slug=a["slug"], title=a["title"], verdict=crit["verdict"], specialist=bool(it.get("specialist")),
               script=bool(reel_state) or bool(status(n).get("script")))
    return art


# ---------------------------------------------------------------- cards
def _lead(body: str) -> str:
    first = next((x for x in re.split(r"\n\s*\n", body.strip()) if x.strip() and not x.lstrip().startswith(("#", ">", "|", "-", "1."))), "")
    return re.sub(r"\[([^\]]+)\]\([^)]+\)", r"\1", first)[:700]


def card(n: int) -> None:
    from pipeline import desk, discord
    d = item_dir(n)
    art = json.loads((d / "article.json").read_text())
    crit = json.loads((d / "critic.json").read_text()) if (d / "critic.json").exists() else {}
    ac = crit.get("article") or {}
    script = json.loads((d / "script.json").read_text()) if (d / "script.json").exists() else None
    has_script = bool(script) or bool(status(n).get("script"))
    st = json.loads((d / "status.json").read_text()) if (d / "status.json").exists() else status(n)
    who = (ART.cfg().get("reviewer") or cfg().get("reviewer") or "the reviewer").capitalize()
    words = len(re.findall(r"\w+", art.get("body", "")))
    flags = (["⚠️ The critic could not confirm a sourced answer: read its notes before anything else."] if ac.get("verdict") == "reject" else []) \
        + (["⚠️ Not fact-checked: the critic did not finish. Tap Change to run the check again before publishing."] if ac.get("verdict") == "unchecked" else []) \
        + [f"⚠️ {x}" for x in ac.get("problems") or []] + ([f"⚠️ Phrases left: {', '.join(ac['tells_left'])}"] if ac.get("tells_left") else [])
    notes = "\n".join(f"• {x}" for x in (ac.get("notes") or [])[:5])
    checks = ac.get("fact_checks") or []
    tally = ", ".join(f"{sum(1 for c in checks if c.get('status') == s)} {s}" for s in ("confirmed", "corrected", "removed") if any(c.get("status") == s for c in checks))
    desc = (f"**{art['q']}**\n_{art.get('who') or ''}_\n\n{_lead(art['body'])}\n\n"
            f"**{words} words · {len(art.get('faqs') or [])} questions · {len(art.get('sources') or [])} sources**"
            f"{' · facts: ' + tally if tally else ''}\n"
            + (f"**Specialist topic:** goes live only with {who}'s review.\n" if art.get("specialist") else "")
            + ("\n".join(flags) + "\n" if flags else "")
            + (f"\n**Critic ({ac.get('verdict', '?')}):**\n{notes}\n" if notes else "")
            + (f"\n**Reel script ready** ({len((script or {}).get('narration', '').split())} words) - attached. Make reel spends ElevenLabs credits (~800 for the voice preview), one reel per tap.\n" if has_script else "\nNo reel script yet.\n"))
    files = [(d / art["md_file"], "text/markdown")]
    if script:
        txt = d / f"reel-script-{n:03d}.txt"
        spoken = re.sub(r"[ \t]+", " ", script.get("narration", ""))
        txt.write_text(f"{script.get('title', '')}\n\n{spoken}\n\nCaption:\n{script.get('caption_full', '')}\n")
        files.append((txt, "text/plain"))
    btns = []
    if st.get("status") not in ("published", "skipped"):
        btns.append(discord._btn(f"✅ Reviewed by {who}, publish", f"gbrv|{n}", 3) if art.get("specialist") else discord._btn("🌐 Publish article", f"gbpub|{n}", 3))
    if has_script:
        btns.append(discord._btn("🎙️ Make reel (credits)", f"gbreel|{n}", 1))
    btns += [discord._btn("✏️ Change", f"gbch|{n}", 2)] + ([discord._btn("⏭️ Skip", f"gbskip|{n}", 2)] if st.get("status") not in ("published", "skipped") else [])
    discord.post(content=f"📚 **Guide bank #{n}** · {art.get('hub', '')} · `/guides/{art['slug']}/`",
                 embeds=[{"title": f"📰 {art['title']}"[:256], "color": 0xC8001E, "description": desc[:4000]}], buttons=btns, files=files)
    desk.note("guide", n=n, title=art["title"], q=art["q"], who=art.get("who") or "", hub=art.get("hub") or "",
              specialist=bool(art.get("specialist")), reviewer=who, slug=art["slug"], description=art.get("description", ""),
              words=words, sources=len(art.get("sources") or []), verdict=ac.get("verdict", ""), notes=(ac.get("notes") or [])[:6],
              flags=flags, md=url(n, art["md_file"]), script_url=url(n, "script.json") if has_script else "",
              narration=(script or {}).get("narration", "")[:4000], status=st.get("status", "drafted"), live=st.get("url", ""))


# ---------------------------------------------------------------- publishing
def _site() -> Path:
    return ROOT / ART.cfg()["site_dir"]


def _bank_of(text: str) -> int | None:
    m = re.search(r"^bank:\s*(\d+)\s*$", text, re.M)
    return int(m.group(1)) if m else None


def publish(n: int, reviewed: bool = False) -> dict:
    """Write item n's guide into the site (the workflow builds, commits and publishes live). Specialist topics only with
    the reviewer's mark."""
    p = profile.load()
    art = get_json(url(n, "article.json"))
    if not art:
        raise SystemExit(f"question {n} has no draft yet")
    if art.get("specialist") and not reviewed:
        raise SystemExit(f"question {n} is a specialist topic: it goes live only with the reviewer's mark (✅ Reviewed)")
    guides = _site() / "src" / "content" / "guides"
    slug, md = art["slug"], art["markdown"]
    clash = guides / f"{slug}.md"
    if clash.exists() and _bank_of(clash.read_text()) != n:  # another guide has this address: never overwrite it
        new = ART.free_slug(slug, (f.stem for f in guides.glob("*.md")))
        md = md.replace(f"/guides/{slug}/", f"/guides/{new}/")
        slug = new
    today = ART.local_today(p).isoformat()
    first = None
    for old in guides.glob("*.md"):  # published again (after a change): keeps the first date, replaces the old page
        t = old.read_text()
        if _bank_of(t) == n:
            m = re.search(r"^published:\s*(\S+)", t, re.M)
            first = m.group(1) if m else first
            if old.stem != slug:
                old.unlink()
                ART.drop_link_page(Path(p["dir"]) / "profile.json", f"/guides/{old.stem}/")
    md = re.sub(r"^updated:.*$", f"updated: {today}", md, count=1, flags=re.M)
    md = re.sub(r"^published:.*$", f"published: {first or today}", md, count=1, flags=re.M)
    st = status(n)
    page = guides / f"{slug}.md"
    page.write_text(md)
    if st.get("reel_run"):
        add_video(page, st["reel_run"])
    if reviewed:
        who = ART.cfg().get("reviewer") or cfg().get("reviewer")
        if not who:
            raise SystemExit("no reviewer set in the profile (article.reviewer)")
        _mark(page, who, today)
    words = [w.strip().lower() for w in art.get("link_words") or [] if 2 < len(w.strip()) < 60]
    if words:
        ART.add_link_words(Path(p["dir"]) / "profile.json", f"/guides/{slug}/", words)
    live = f"{ART.cfg().get('live_url', '').rstrip('/')}/guides/{slug}/"
    set_status(n, "published", slug=slug, url=live, reviewed=bool(reviewed) or None)
    (WORK / "slug.txt").write_text(slug)
    return {"slug": slug, "url": live}


def _mark(page: Path, who: str, day: str) -> None:
    t = re.sub(r"^reviewed_by:.*\n|^reviewed:.*\n", "", page.read_text(), flags=re.M)
    t = re.sub(r"^(published: .*)$", rf"\1\nreviewed_by: {who}\nreviewed: {day}", t, count=1, flags=re.M)
    page.write_text(t)


def add_video(page: Path, run: str) -> bool:
    """The reel made from this question plays on its guide (the same player and VideoObject as reel articles)."""
    script = get_json(f"{MEDIA}/{profile.reels_prefix(profile.load())}/{run}/script.json") or {}
    v = ART.reel_video(run, script, ART.local_today().isoformat())
    if not v:
        return False
    t = re.sub(r"^video:\n(?:  .*\n)+", "", page.read_text(), flags=re.M)
    block = "video:\n" + f"  src: {ART._yaml_str(v['src'])}\n" + "".join(f"  {k}: {ART._yaml_str(str(v[k]))}\n" for k in ("poster", "duration", "uploaded") if v.get(k))
    t = re.sub(r"^(bank: .*\n)", lambda m: m.group(1) + block, t, count=1, flags=re.M)
    page.write_text(t)
    return True


def attach(n: int, run: str) -> str:
    """A reel made from question n was published: it plays on the guide if the guide is live, else when it goes live."""
    st = set_status(n, status(n).get("status") or "drafted", reel_run=run)
    if st.get("status") != "published":
        print(f"question {n}: reel {run} kept; it goes on the guide when the guide is published")
        return ""
    page = _site() / "src" / "content" / "guides" / f"{st['slug']}.md"
    if not page.exists() or not add_video(page, run):
        print(f"question {n}: the guide or the reel's video is not there - nothing changed")
        return ""
    (WORK / "slug.txt").write_text(st["slug"])
    return st["slug"]


def notice(n: int) -> None:
    """After publish / attach: one line in Discord and the Desk card moves to Published."""
    from pipeline import desk, discord
    st = json.loads((item_dir(n) / "status.json").read_text())
    it = item(n)
    if st.get("status") == "published":
        what = "✅ Reviewed and published" if st.get("reviewed") else "📰 Published"
        discord.post(content=f"{what} · guide bank #{n} (live in ~3 min): {st['url']}" + (" · the reel plays on the page" if st.get("reel_run") else ""))
    desk.note("guide", n=n, title=st.get("title") or it["q"], q=it["q"], hub=it.get("hub") or "", specialist=bool(it.get("specialist")),
              slug=st.get("slug", ""), status=st.get("status", ""), live=st.get("url", ""), reel_run=st.get("reel_run", ""),
              script_url=url(n, "script.json") if st.get("script") else "")


# ---------------------------------------------------------------- index
def index() -> dict:
    p = profile.load()
    rows, tally = [], {}
    for it in bank(p)["items"]:
        st = status(it["n"])
        s = st.get("status") or "waiting"
        tally[s] = tally.get(s, 0) + 1
        rows.append({"n": it["n"], "q": it["q"], "hub": it.get("hub"), "kind": it.get("kind"), "specialist": bool(it.get("specialist")),
                     "status": s, "slug": st.get("slug", ""), "url": st.get("url", ""), "reel_run": st.get("reel_run", "")})
    out = {"series": bank(p).get("series"), "at": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()), "tally": tally, "items": rows}
    WORK.mkdir(parents=True, exist_ok=True)
    (WORK / "index.json").write_text(json.dumps(out, indent=1, ensure_ascii=False))
    return out


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("mode", choices=["plan", "draft", "card", "publish", "skip", "attach", "index", "status", "notice"])
    ap.add_argument("--n", type=int, default=0)
    ap.add_argument("--items", default="next:10")
    ap.add_argument("--feedback", default="")
    ap.add_argument("--previous", default="", help="change: article.json of the draft being changed")
    ap.add_argument("--reviewed", action="store_true")
    ap.add_argument("--run", default="")
    ap.add_argument("--no-reel", action="store_true")
    a = ap.parse_args()
    if not cfg():
        print("the guide bank is not switched on for this channel (profile guide_bank.enabled)")
        return 1
    if a.mode == "plan":
        all_n = [x["n"] for x in bank()["items"]]
        sts = {} if not (a.items or "next").startswith("next") else {n: status(n).get("status", "") for n in all_n}
        print(json.dumps(parse_items(a.items, sts, all_n)))
        return 0
    if a.mode == "index":
        out = index()
        print(json.dumps(out["tally"]))
        return 0
    if not a.n:
        raise SystemExit("--n is required")
    if a.mode == "draft":
        prev = get_json(a.previous) if a.previous.startswith("http") else None
        try:
            art = draft(a.n, a.feedback, prev, reel=not a.no_reel)
        except Exception:
            set_status(a.n, "failed")
            raise
        print(f"question {a.n} drafted: /guides/{art['slug']}/")
    elif a.mode == "card":
        card(a.n)
    elif a.mode == "publish":
        print(json.dumps(publish(a.n, a.reviewed)))
    elif a.mode == "skip":
        set_status(a.n, "skipped")
    elif a.mode == "attach":
        if not re.fullmatch(r"\d{1,20}", a.run):
            raise SystemExit("bad run id")
        print(attach(a.n, a.run) or "nothing to change on the site")
    elif a.mode == "notice":
        notice(a.n)
    elif a.mode == "status":
        print(json.dumps(status(a.n), indent=1))
    return 0


if __name__ == "__main__":
    sys.exit(main())
