"""LinkedIn pack (decision 262): after a reel goes through publishing, a card with everything Sara needs to post it on
LinkedIn BY HAND - the MP4 to download (native video, never an Instagram link), the English post text, and the
matching shortlist.ae guide for the first comment. Business-topic reels only (Claude decides, with the reason in the
log). Posted from Sara's own profile first, then reshared by the Shortlist page. Nothing logs in to LinkedIn.

Settings: channel profile `linkedin_pack` ({enabled, ...}); role `linkedin` in claude_models / claude_effort;
prompt channels/<id>/prompts/linkedin.md. Once per reel: the pack is saved at <reels>/<run>/linkedin/pack.json.

  python -m pipeline.linkedin_pack --run <reel run id> [--force] [--english-only]
"""
from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path
from urllib.parse import urlencode

import requests

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from pipeline import profile  # noqa: E402

OUT = Path("work/linkedin")

SCHEMA = {
    "type": "object",
    "properties": {
        "fit": {"type": "boolean"},
        "why": {"type": "string"},
        "post": {"type": "string"},
        "hashtags": {"type": "array", "items": {"type": "string"}},
    },
    "required": ["fit", "why"],
}


def cfg(p: dict | None = None) -> dict:
    return (p or profile.load()).get("linkedin_pack") or {}


def reel_base(run: str, p: dict | None = None) -> str:
    from pipeline import discord
    return f"{discord.MEDIA}/{profile.reels_prefix(p or profile.load())}/{run}"


def guide_url(p: dict, script: dict) -> str:
    """The matching shortlist.ae page (pipeline/site_links.py), tagged so LinkedIn visits show in the site's stats.
    Empty while the website is halted or the channel has no site links."""
    from pipeline import site_links
    sl = (p.get("caption") or {}).get("site_links") or {}
    if not sl.get("base") or p.get("site_halted"):
        return ""
    text = " ".join(str(script.get(k) or "") for k in ("title", "topic", "lesson", "caption"))
    path = site_links.pick(sl, text, script.get("topic_id"))
    if not path:
        return ""
    q = {"utm_source": "linkedin", "utm_medium": "social", "utm_campaign": f"T-{script['topic_id']}" if script.get("topic_id") else "reel"}
    return f"{sl['base'].rstrip('/')}{path}?{urlencode(q)}"


def task_text(script: dict, guide: str) -> str:
    src = "\n".join(f"- {s.get('title', '')}: {s.get('url', '')}" for s in script.get("sources") or []) or "- none listed"
    return f"""A Shortlist reel has just gone out on Instagram (Roman Urdu narration, for Pakistanis at home and in the UAE).
Decide if it suits LinkedIn and, if so, write the LinkedIn post Sara Fahad (Director, Shortlist) will put up by hand
with the video uploaded natively.

`fit` = true only for business topics professionals act on: UAE or Pakistan company setup, free zones, mainland,
DIFC/ADGM structures, foundations, wills and succession, corporate tax, VAT, e-invoicing, banking, visas for founders and
investors, compliance deadlines, rules that change how companies operate. `fit` = false for general news, lifestyle,
tourism, economy round-ups with nothing to act on. Give the reason in `why` either way.

If fit, `post` (English, 80-180 words): first line = the takeaway in plain words (it shows before "...see more"; no
question hook, no clickbait). Then 3 short lines or bullets with the facts that matter (dates, amounts, who it applies
to) taken ONLY from the script and sources below - never add a fact, figure or claim that is not there. Then one
practical next step. Then one specific question that invites comments. No links (the guide goes in the first comment),
no "link in comments", no emojis except at most one, no "we are the best". `hashtags`: 3 relevant ones, no spaces.
{"The first comment will link this guide: " + guide if guide else "There is no guide link for this reel."}

Title: {script.get('title', '')}
Lesson: {script.get('lesson', '')}
Narration (Roman Urdu): {script.get('narration', '')}
Caption: {script.get('caption', '')}
Sources:
{src}"""


LINK = re.compile(r"https?://\S+|\bwww\.\S+|\b[a-z0-9-]+\.(?:ae|com|org|net|io|pk)(?:/\S*)?", re.I)


def finish(out: dict) -> dict | None:
    """The post as Sara will paste it: no links, 3 hashtags at most at the end. None when not a LinkedIn topic."""
    if not out.get("fit"):
        return None
    post = LINK.sub("", str(out.get("post") or "")).strip()
    post = re.sub(r"[ \t]{2,}", " ", post)
    post = re.sub(r"\n{3,}", "\n\n", post)
    if len(post.split()) < 40:
        return None
    tags = []
    for t in out.get("hashtags") or []:
        t = "#" + re.sub(r"[^A-Za-z0-9]", "", str(t))
        if len(t) > 2 and t.lower() not in (x.lower() for x in tags):
            tags.append(t)
    post = re.sub(r"(\s#[A-Za-z0-9]+)+\s*$", "", post).rstrip()
    return {"post": (post + ("\n\n" + " ".join(tags[:3]) if tags else ""))[:2900]}


def comment_text(guide: str) -> str:
    return f"Full guide with the official sources: {guide}" if guide else ""


def card(run: str, title: str, pack: dict) -> None:
    from pipeline import desk, discord
    fields = []
    if pack["comment"]:
        fields.append({"name": "First comment", "value": pack["comment"][:1000], "inline": False})
    fields.append({"name": "How", "value": "1. Download the video. 2. On the Shortlist LinkedIn page: upload the video, paste the "
                   "post. 3. Add the first comment. 4. Share the page's post on your own profile.", "inline": False})
    embed = {"title": f"💼 LinkedIn pack: {title}"[:256], "description": pack["post"][:4000], "fields": fields,
             "footer": {"text": "Post by hand. Native video, never an Instagram link."}}
    buttons = [discord._btn("📋 Copy post", "blcopy", 1)]
    if pack["comment"]:
        buttons.append(discord._btn("📋 Copy comment", "licom", 2))
    buttons += [{"type": 2, "style": 5, "label": "⬇️ Download video", "url": pack["video"][:512]}, discord._btn("✅ Posted", "blok", 3)]
    discord.post(embeds=[embed], buttons=buttons)
    desk.note("linkedin", reel=run, title=title, post=pack["post"], comment=pack["comment"], video=pack["video"], guide=pack["guide"])


def already(run: str, p: dict) -> bool:
    try:
        return requests.head(f"{reel_base(run, p)}/linkedin/pack.json", timeout=15).status_code == 200
    except requests.RequestException:
        return False


URDU = set("hai hain ka ki ke ko mein aur se nahi nahin kya yeh ye woh wo aap hum par bhi tha thi karna karein liye agar lekin sirf abhi"
           " apni apna apne hota hoti hote raha rahi".split())


def is_english(text: str) -> bool:
    """Roman Urdu narration (decision 252, Shortlist since 20 Dec) is full of these little words; English has almost none."""
    words = re.findall(r"[a-z]+", re.sub(r"\[[^\]]*\]", " ", str(text or "").lower()))
    return bool(words) and sum(w in URDU for w in words) / len(words) < 0.06


def make(run: str, force: bool = False, english_only: bool = False) -> int:
    from pipeline import claude_cli
    p = profile.load()
    if not cfg(p).get("enabled"):
        print(f"[linkedin] not switched on for {p['id']} (profile linkedin_pack.enabled)")
        return 0
    if not force and already(run, p):
        print(f"[linkedin] reel {run} already has a pack")
        return 0
    base = reel_base(run, p)
    script = requests.get(f"{base}/script.json", timeout=30).json()
    if english_only and not is_english(script.get("narration")):
        print(f"[linkedin] reel {run}: Roman Urdu narration - skipped (English reels only)")
        return 0
    guide = guide_url(p, script)
    out = claude_cli.run_agent("linkedin", task_text(script, guide), SCHEMA, tools="WebFetch",
                               system=profile.role_prompt("linkedin", p), timeout=600, max_turns=8)
    print(f"[linkedin] reel {run}: fit={bool(out.get('fit'))} - {str(out.get('why'))[:300]}")
    done = finish(out)
    OUT.mkdir(parents=True, exist_ok=True)
    pack = {"run": run, "fit": bool(done), "why": str(out.get("why") or "")[:500], "post": "", "comment": "", "video": f"{base}/reel.mp4", "guide": guide}
    if done:
        pack.update(post=done["post"], comment=comment_text(guide))
    (OUT / "pack.json").write_text(json.dumps(pack, indent=1, ensure_ascii=False))
    if done:  # the reel is public already, so its post can go in the (public) log for checking
        print(f"[linkedin] post:\n{pack['post']}\n[linkedin] first comment: {pack['comment'] or '-'}")
        card(run, script.get("title", ""), pack)
    return 0


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--run", required=True)
    ap.add_argument("--force", action="store_true")
    ap.add_argument("--english-only", action="store_true")
    a = ap.parse_args()
    if not re.fullmatch(r"\d{1,20}", a.run):
        raise SystemExit("bad run id")
    return make(a.run, a.force, a.english_only)


if __name__ == "__main__":
    sys.exit(main())
