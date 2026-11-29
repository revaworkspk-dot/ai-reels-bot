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
from pipeline import discord  # noqa: E402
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
        "snippet": {"title": title, "description": meta["caption"][:4900], "categoryId": str((PROFILE.get("publish") or {}).get("youtube_category_id", "28")),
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
    params = {"media_type": "REELS", "video_url": meta["video_url"], "caption": meta["caption"][:2200],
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
                                               "description": meta["caption"][:2200], "access_token": token})
    if meta["cover_url"]:
        try:
            img = requests.get(meta["cover_url"], timeout=60).content
            requests.post(f"{GRAPH}/{vid}/thumbnails", timeout=60, data={"is_preferred": "true", "access_token": token},
                          files={"source": ("cover.png", img, "image/png")})
        except Exception as e:  # noqa: BLE001
            print(f"facebook cover skipped: {e}")
    return {"platform": "Facebook Reels", "id": vid, "url": f"https://www.facebook.com/reel/{vid}"}


# ------------------------------------------------------------------ orchestration
def publish_now(run: str) -> list[dict]:
    meta = reel_meta(run)
    results = []
    wanted = (PROFILE.get("publish") or {}).get("platforms") or ["youtube", "instagram", "facebook"]
    for key, name, fn in (("youtube", "YouTube Shorts", youtube), ("instagram", "Instagram Reels", instagram),
                          ("facebook", "Facebook Reels", facebook)):
        if key not in wanted:
            continue
        try:
            r = fn(meta)
            results.append(r or {"platform": name, "skipped": "keys not set"})
        except Exception as e:  # noqa: BLE001 - one platform failing must not block the others
            results.append({"platform": name, "error": str(e)[:300]})
    OUT.mkdir(exist_ok=True)
    (OUT / "published.json").write_text(json.dumps({"run": run, "at": int(time.time()), "results": results}, indent=2))
    lines = []
    for r in results:
        if r.get("url"):
            extra = " (private - see setup notes)" if r.get("privacy") == "private" else ""
            lines.append(f"✅ **{r['platform']}**: {r['url']}{extra}")
        elif r.get("skipped"):
            lines.append(f"➖ {r['platform']}: {r['skipped']}")
        else:
            lines.append(f"❌ {r['platform']}: {r.get('error')}")
    if any(r.get("url") for r in results):
        T.set_status(meta.get("topic_id"), "published", run, links=[r["url"] for r in results if r.get("url")])
    discord.post(embeds=[{"title": f"🚀 Published: {meta['title'][:200]}", "description": "\n".join(lines), "color": discord.GREEN}])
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
    a = ap.parse_args()
    if a.count_due:
        print(sum(i["slot"] == a.count_due for i in load_queue()))
        return 0
    if a.due:
        q = load_queue()
        due = [i for i in q if i["slot"] == a.due]
        for item in due:
            publish_now(item["run"])
        save_queue([i for i in q if i["slot"] != a.due])
        print(f"{len(due)} queued reel(s) published for {a.due}")
        return 0
    if a.when == "now":
        publish_now(a.run)
    else:
        q = [i for i in load_queue() if i["run"] != a.run] + [{"run": a.run, "slot": a.when, "added": int(time.time())}]
        save_queue(q)
        title = reel_meta(a.run)["title"]
        discord.post(content=f"🗓️ **Scheduled:** {title}\nGoes out at the next **{SLOTS[a.when]}** slot.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
