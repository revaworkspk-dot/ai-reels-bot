"""Publish a finished reel to YouTube Shorts, Instagram Reels and Facebook Reels.

Usage:
  python pipeline/publish.py --run <reel run id> --when now
  python pipeline/publish.py --run <id> --when us_prime|uk_evening|pk_evening   # add to the queue
  python pipeline/publish.py --due <slot>                                      # scheduler: publish what's queued for this slot

  python pipeline/publish.py --count-due <slot>                                # scheduler: how many reels are queued

Everything is read from R2 (media.reva-works.com/reels/<id>/): reel.mp4, script.json, cover.png (or cover-a.png).
Each platform is skipped cleanly if its keys are missing. Results go to Discord and reels/<id>/published.json.
The channel comes from env CHANNEL; its slots, platforms and storage paths come from channels/<id>/profile.json.
The workflow resolves the channel's publishing secrets (AI: YT_REFRESH_TOKEN..., others: YT_REFRESH_TOKEN_<CH>...).
"""
from __future__ import annotations

import argparse
import json
import os
import subprocess
import sys
import time
from pathlib import Path

import requests

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from pipeline import desk, discord  # noqa: E402
from pipeline import topics as T  # noqa: E402
from pipeline import profile  # noqa: E402

MEDIA = discord.MEDIA
PROFILE = discord.PROFILE
GRAPH = f"https://graph.facebook.com/{os.environ.get('META_GRAPH_VERSION', 'v23.0')}"
SLOTS = {name: s["label"] for name, s in (PROFILE.get("slots") or {}).items()}
QUEUE_URL = f"{discord.STATE}/publish_queue.json"
STATE_PREFIX = profile.state_prefix(PROFILE)
OUT = Path("publish-out")


class PublishError(RuntimeError):
    pass


def reel_meta(run: str) -> dict:
    base = f"{discord.REELS}/{run}"
    script = requests.get(f"{base}/script.json", timeout=30).json()
    cover = None
    for name in ("cover.png", "cover-a.png"):
        if requests.head(f"{base}/{name}", timeout=15).status_code == 200:
            cover = f"{base}/{name}"
            break
    caption = script.get("caption_full") or f"{script.get('caption', '')}\n\n{' '.join(script.get('hashtags', []))}"
    return {"video_url": f"{base}/reel.mp4", "cover_url": cover, "title": script["title"], "caption": caption,
            "topic_id": script.get("topic_id"),
            "hashtags": script.get("hashtags", []), "location": script.get("location"), "pillar": script.get("pillar")}


def caption_for(meta: dict, platform: str) -> str:
    """The caption for one platform. Channels with `caption.enquiry` in their profile get an enquiry-form line:
    a tracked link where captions are clickable (`link_platforms`), a "link in bio" line elsewhere. It sits just
    above the footer. Channels without the setting get the caption unchanged."""
    from urllib.parse import urlencode
    caption = meta.get("caption") or ""
    cap = PROFILE.get("caption") or {}
    enq = cap.get("enquiry") or {}
    if not enq.get("url"):
        return caption
    if platform in (enq.get("link_platforms") or []):
        q = {"utm_source": platform, "reel_id": f"T-{meta['topic_id']}" if meta.get("topic_id") else "",
             "pillar": meta.get("pillar") or ""}
        line = enq.get("link_line", "{link}").replace("{link}", f"{enq['url']}?{urlencode({k: v for k, v in q.items() if v})}")
    else:
        line = enq.get("bio_line", "")
    if not line:
        return caption
    footer = cap.get("footer", "")
    if footer and f"\n\n{footer}" in caption:
        return caption.replace(f"\n\n{footer}", f"\n\n{line}\n\n{footer}", 1)
    return f"{caption}\n\n{line}".strip()


# ------------------------------------------------------------------ YouTube
def youtube(meta: dict) -> dict | None:
    cid, sec, ref = (os.environ.get(k) for k in ("YT_CLIENT_ID", "YT_CLIENT_SECRET", "YT_REFRESH_TOKEN"))
    if not (cid and sec and ref):
        return None
    tok = requests.post("https://oauth2.googleapis.com/token", timeout=30, data={
        "client_id": cid, "client_secret": sec, "refresh_token": ref, "grant_type": "refresh_token"}).json()
    if "access_token" not in tok:
        raise PublishError(f"YouTube auth failed: {tok}")
    h = {"Authorization": f"Bearer {tok['access_token']}"}
    video = requests.get(meta["video_url"], timeout=120).content
    title = meta["title"][:90] + " #Shorts"
    body = {
        "snippet": {"title": title, "description": caption_for(meta, "youtube")[:4900], "categoryId": str((PROFILE.get("publish") or {}).get("youtube_category_id", "28")),
                    "tags": [t.lstrip("#") for t in meta["hashtags"]][:15]},
        "status": {"privacyStatus": "public", "selfDeclaredMadeForKids": False, "containsSyntheticMedia": True},
    }
    init = requests.post("https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status",
                         headers={**h, "Content-Type": "application/json", "X-Upload-Content-Type": "video/mp4",
                                  "X-Upload-Content-Length": str(len(video))}, data=json.dumps(body), timeout=60)
    if init.status_code >= 300:
        raise PublishError(f"YouTube init {init.status_code}: {init.text[:300]}")
    up = requests.put(init.headers["Location"], headers={**h, "Content-Type": "video/mp4"}, data=video, timeout=600)
    if up.status_code >= 300:
        raise PublishError(f"YouTube upload {up.status_code}: {up.text[:300]}")
    vid = up.json()["id"]
    status = up.json().get("status", {}).get("privacyStatus")
    return {"platform": "YouTube Shorts", "id": vid, "url": f"https://youtube.com/shorts/{vid}", "privacy": status}


# ------------------------------------------------------------------ Meta helpers
def _graph(method: str, path: str, **kw) -> dict:
    r = requests.request(method, f"{GRAPH}/{path.lstrip('/')}", timeout=60, **kw)
    data = r.json() if r.content else {}
    if r.status_code >= 300 or "error" in data:
        raise PublishError(f"Meta {path} {r.status_code}: {json.dumps(data)[:400]}")
    return data


def location_id(loc: dict | None, token: str) -> str | None:
    """Best-effort place lookup for the location tag (needs page search access; skipped quietly if unavailable)."""
    if not loc:
        return None
    try:
        q = f"{loc['city']}, {loc.get('region') or loc['country']}"
        res = _graph("GET", "pages/search", params={"q": q, "fields": "id,name,location", "access_token": token})
        for p in res.get("data", []):
            if (p.get("location") or {}).get("city", "").lower() == loc["city"].lower():
                return p["id"]
    except PublishError as e:
        print(f"location lookup skipped: {str(e)[:150]}")
    return None


def instagram(meta: dict) -> dict | None:
    token, ig = os.environ.get("META_PAGE_TOKEN"), os.environ.get("IG_USER_ID")
    if not (token and ig):
        return None
    params = {"media_type": "REELS", "video_url": meta["video_url"], "caption": caption_for(meta, "instagram")[:2200],
              "share_to_feed": "true", "access_token": token}
    if meta["cover_url"]:
        params["cover_url"] = meta["cover_url"]
    loc = location_id(meta["location"], token)
    if loc:
        params["location_id"] = loc
    container = _graph("POST", f"{ig}/media", data=params)["id"]
    for _ in range(60):  # Instagram fetches + processes the video
        st = _graph("GET", container, params={"fields": "status_code,status", "access_token": token})
        if st.get("status_code") == "FINISHED":
            break
        if st.get("status_code") == "ERROR":
            raise PublishError(f"Instagram processing error: {st.get('status')}")
        time.sleep(10)
    media = _graph("POST", f"{ig}/media_publish", data={"creation_id": container, "access_token": token})["id"]
    link = _graph("GET", media, params={"fields": "permalink", "access_token": token}).get("permalink")
    return {"platform": "Instagram Reels", "id": media, "url": link, "location_tagged": bool(loc)}


def facebook(meta: dict) -> dict | None:
    token, page = os.environ.get("META_PAGE_TOKEN"), os.environ.get("META_PAGE_ID")
    if not (token and page):
        return None
    start = _graph("POST", f"{page}/video_reels", data={"upload_phase": "start", "access_token": token})
    vid = start["video_id"]
    up = requests.post(start["upload_url"], timeout=300,
                       headers={"Authorization": f"OAuth {token}", "file_url": meta["video_url"]})
    if up.status_code >= 300:
        raise PublishError(f"Facebook upload {up.status_code}: {up.text[:300]}")
    _graph("POST", f"{page}/video_reels", data={"upload_phase": "finish", "video_id": vid, "video_state": "PUBLISHED",
                                               "description": caption_for(meta, "facebook")[:2200], "access_token": token})
    if meta["cover_url"]:
        try:
            img = requests.get(meta["cover_url"], timeout=60).content
            requests.post(f"{GRAPH}/{vid}/thumbnails", timeout=60, data={"is_preferred": "true", "access_token": token},
                          files={"source": ("cover.png", img, "image/png")})
        except Exception as e:  # noqa: BLE001
            print(f"facebook cover skipped: {e}")
    return {"platform": "Facebook Reels", "id": vid, "url": f"https://www.facebook.com/reel/{vid}"}


# ------------------------------------------------------------------ orchestration
def plain_error(err: str) -> str:
    """The platform's error in words the owner can act on (the raw text stays in the run log)."""
    e = err.lower()
    if '"code": 190' in e or "access token" in e or "session has expired" in e or "invalid_grant" in e:
        return "the key was refused (expired or wrong) - run the Meta keys check / renew the key"
    if '"code": 10' in e or '"code": 200' in e or "permission" in e:
        return "the key is missing a permission for this page/account"
    if '"code": 4' in e or '"code": 17' in e or '"code": 32' in e or "rate limit" in e or "quota" in e:
        return "the platform's limit was hit - try again in an hour"
    if "processing error" in e or "timed out" in e or "timeout" in e:
        return "the platform could not process the video - try again"
    if "reel.mp4" in e or "404" in e:
        return "the video file was not found for this reel"
    return err[:200]


def already_posted(run: str) -> dict:
    """Platforms this reel is already live on (from an earlier tap), so a retry never posts it twice."""
    try:
        r = requests.get(f"{discord.REELS}/{run}/published.json", timeout=15)
        prev = r.json().get("results", []) if r.status_code == 200 else []
    except Exception:  # noqa: BLE001
        prev = []
    return {x["platform"]: x for x in prev if isinstance(x, dict) and x.get("url")}


def publish_now(run: str) -> list[dict]:
    try:
        meta = reel_meta(run)
    except Exception as e:  # noqa: BLE001 - e.g. the reel's files are missing
        discord.post(embeds=[{"title": "❌ Not published", "color": discord.RED,
                              "description": f"Reel {run}: could not read the reel ({plain_error(str(e))})."}])
        OUT.mkdir(exist_ok=True)
        (OUT / "reported").write_text("1")
        print(f"reel {run}: {e}")
        return [{"platform": "all", "error": str(e)[:300]}]
    results = []
    done = already_posted(run)
    wanted = (PROFILE.get("publish") or {}).get("platforms") or ["youtube", "instagram", "facebook"]
    for key, name, fn in (("youtube", "YouTube Shorts", youtube), ("instagram", "Instagram Reels", instagram),
                          ("facebook", "Facebook Reels", facebook)):
        if key not in wanted:
            continue
        if name in done:
            results.append({**done[name], "earlier": True})
            continue
        try:
            r = fn(meta)
            results.append(r or {"platform": name, "skipped": "keys not set"})
        except Exception as e:  # noqa: BLE001 - one platform failing must not block the others
            results.append({"platform": name, "error": str(e)[:300]})
    OUT.mkdir(exist_ok=True)
    (OUT / "published.json").write_text(json.dumps({"run": run, "at": int(time.time()), "results": results}, indent=2))
    if any(r.get("url") and not r.get("earlier") for r in results):  # saved now (also for scheduled slots), so a retry skips them
        subprocess.run(["scripts/publish-to-r2.sh", f"{profile.reels_prefix(PROFILE)}/{run}", str(OUT / "published.json")],
                       check=False, env={**os.environ, "R2_NO_STAMP": "1", "GITHUB_STEP_SUMMARY": "/dev/null"})
    lines = []
    for r in results:
        if r.get("url"):
            extra = " (private - see setup notes)" if r.get("privacy") == "private" else ""
            extra += " (already posted earlier)" if r.get("earlier") else ""
            lines.append(f"✅ **{r['platform']}**: {r['url']}{extra}")
        elif r.get("skipped"):
            lines.append(f"➖ {r['platform']}: {r['skipped']}")
        else:
            lines.append(f"❌ **{r['platform']}**: {plain_error(r.get('error') or '')}")
            print(f"{r['platform']} error: {r.get('error')}")
    ok = [r for r in results if r.get("url")]
    failed = [r for r in results if r.get("error")]
    if ok:
        T.set_status(meta.get("topic_id"), "published", run, links=[r["url"] for r in ok])
    if failed and ok:
        title, color = f"⚠️ Partly published: {meta['title'][:180]}", discord.AMBER
    elif failed:
        title, color = f"❌ Not published: {meta['title'][:180]}", discord.RED
    elif ok:
        title, color = f"🚀 Published: {meta['title'][:200]}", discord.GREEN
    else:
        title, color = f"➖ Not published (no keys set): {meta['title'][:180]}", discord.AMBER
    buttons = [discord._btn("🔁 Try again (failed ones only)", f"publish|{run}|now", 1)] if failed else None
    desk.note("published", reel=run, title=meta.get("title", ""), headline=title,
              results=[{k: r.get(k) for k in ("platform", "url", "skipped", "earlier", "privacy")} | {"error": plain_error(r["error"]) if r.get("error") else None} for r in results])
    discord.post(embeds=[{"title": title, "description": "\n".join(lines), "color": color}], buttons=buttons)
    (OUT / "reported").write_text("1")
    print("\n".join(lines))
    return results


def load_queue() -> list[dict]:
    try:
        return requests.get(QUEUE_URL, timeout=15).json()
    except Exception:  # noqa: BLE001
        return []


def save_queue(q: list[dict]) -> None:
    OUT.mkdir(exist_ok=True)
    (OUT / "publish_queue.json").write_text(json.dumps(q, indent=2))
    subprocess.run(["scripts/publish-to-r2.sh", STATE_PREFIX, str(OUT / "publish_queue.json")], check=False,
                   env={**os.environ, "R2_NO_STAMP": "1", "GITHUB_STEP_SUMMARY": "/dev/null"})


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--run", default="")
    ap.add_argument("--when", default="now", choices=["now", *SLOTS])
    ap.add_argument("--due", default="", choices=["", *SLOTS])
    ap.add_argument("--count-due", default="", choices=["", *SLOTS], help="print how many reels are queued for a slot")
    ap.add_argument("--cancel", default="", help="'all' or a reel run id: remove it from the schedule (nothing is posted)")
    a = ap.parse_args()
    if a.cancel:
        q = load_queue()
        keep = [] if a.cancel == "all" else [i for i in q if i["run"] != a.cancel]
        save_queue(keep)
        gone = len(q) - len(keep)
        lines = [f"• reel {i['run']} ({SLOTS.get(i['slot'], i['slot'])})" for i in q if i not in keep]
        discord.post(content=f"🗓️❌ **Schedule cancelled:** {gone} queued post(s) removed." + ("\n" + "\n".join(lines) if lines else ""))
        print(f"cancelled {gone} queued post(s)")
        return 0
    if a.count_due:
        print(sum(i["slot"] == a.count_due for i in load_queue()))
        return 0
    if a.due:
        q = load_queue()
        due = [i for i in q if i["slot"] == a.due]
        failed = 0
        for item in due:
            failed += any(r.get("error") for r in publish_now(item["run"]))
        save_queue([i for i in q if i["slot"] != a.due])
        print(f"{len(due)} queued reel(s) for {a.due}, {failed} with a failed platform")
        return 1 if failed else 0  # the job shows red (❌) in GitHub too, not a false green
    if a.when == "now":
        return 1 if any(r.get("error") for r in publish_now(a.run)) else 0
    else:
        q = [i for i in load_queue() if i["run"] != a.run] + [{"run": a.run, "slot": a.when, "added": int(time.time())}]
        save_queue(q)
        title = reel_meta(a.run)["title"]
        discord.post(content=f"🗓️ **Scheduled:** {title}\nGoes out at the next **{SLOTS[a.when]}** slot.")
        desk.note("scheduled", reel=a.run, title=title, slot=a.when, slot_label=SLOTS[a.when])
    return 0


if __name__ == "__main__":
    sys.exit(main())
