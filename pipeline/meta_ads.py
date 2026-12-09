"""Read-only Meta ads sync for the Desk (Marketing > Ads, decision 134 / phase A).

For every channel whose profile has `"meta_ads": {"account": "<ad account id>"}` and a Desk (`"desk": {"url": ...}`), reads the
ad account, its campaigns, ad sets and ads, and the daily numbers per ad (last 37 days: Meta keeps adjusting recent days), then
sends them to the Desk's /hooks/ads, signed with GitHub's OIDC identity token (no shared secret), like pipeline/desk.py.

The key is the GitHub secret ERP_META_ADS_TOKEN (the "Desk" system user, read-only: it has no ads_management).
This script only reads from Meta. Run logs are public: it prints counts and HTTP codes only, never names, money or the key.
"""
from __future__ import annotations

import json
import os
import sys
from datetime import date, timedelta
from pathlib import Path
from urllib.parse import urlparse

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from pipeline import profile  # noqa: E402

G = "https://graph.facebook.com/v23.0"
DAYS = 37
LEAD_TYPES = ("lead", "onsite_conversion.lead_grouped", "leadgen_grouped")  # the same leads reported under several names: take the largest
MSG_TYPES = ("onsite_conversion.messaging_conversation_started_7d",)
BATCH = 400  # daily rows per call to the Desk (its limit is 512 KB a call)


def num(v, minor: bool = False) -> float | None:
    """Meta sends numbers as strings; budgets and account totals are in minor units (cents / fils)."""
    try:
        n = float(v)
    except (TypeError, ValueError):
        return None
    return round(n / 100, 2) if minor else round(n, 2)


def count(actions, types) -> int:
    best = 0
    for a in actions or []:
        if a.get("action_type") in types:
            best = max(best, int(float(a.get("value") or 0)))
    return best


def day_row(r: dict) -> dict:
    """One ad's numbers for one day, in plain fields."""
    acts = r.get("actions") or []
    return {"ad_id": r.get("ad_id"), "campaign_id": r.get("campaign_id"), "date": r.get("date_start"),
            "spend": num(r.get("spend")) or 0, "impressions": int(float(r.get("impressions") or 0)), "reach": int(float(r.get("reach") or 0)),
            "clicks": int(float(r.get("clicks") or 0)), "link_clicks": int(float(r.get("inline_link_clicks") or 0)),
            "leads": count(acts, LEAD_TYPES), "messages": count(acts, MSG_TYPES), "video_3s": count(acts, ("video_view",)),
            "thruplays": count(r.get("video_thruplay_watched_actions"), ("video_view",))}


def item(level: str, r: dict) -> dict:
    cr = r.get("creative") or {}
    life = ((r.get("insights") or {}).get("data") or [{}])[0]
    return {"level": level, "id": r.get("id"), "name": (r.get("name") or "")[:200], "status": r.get("effective_status") or r.get("status"),
            "campaign_id": r.get("campaign_id") if level != "campaign" else r.get("id"), "adset_id": r.get("adset_id"),
            "objective": r.get("objective") or r.get("optimization_goal"), "daily_budget": num(r.get("daily_budget"), True),
            "lifetime_budget": num(r.get("lifetime_budget"), True), "start": (r.get("start_time") or "")[:10] or None,
            "stop": (r.get("stop_time") or "")[:10] or None, "spend_total": num(life.get("spend")),
            "thumb": cr.get("thumbnail_url") or cr.get("image_url"), "text": ((cr.get("body") or cr.get("title") or "")[:500]) or None}


def week_row(r: dict) -> dict:
    return {"ad_id": r.get("ad_id"), "reach_7d": int(float(r.get("reach") or 0)), "frequency_7d": num(r.get("frequency")),
            "impressions_7d": int(float(r.get("impressions") or 0)), "link_clicks_7d": int(float(r.get("inline_link_clicks") or 0))}


def pages(session, path: str, token: str, **params) -> list[dict]:
    out, url, q = [], f"{G}/{path}", {**params, "access_token": token, "limit": 200}
    for _ in range(50):
        r = session.get(url, params=q, timeout=60)
        data = r.json()
        if "error" in data:
            raise RuntimeError(f"Meta refused {path.split('/')[-1] or 'the account'}: {data['error'].get('message', '')[:160]}")
        out += data.get("data") or []
        url, q = (data.get("paging") or {}).get("next"), None
        if not url:
            break
    return out


def collect(session, token: str, account: str, today: date | None = None) -> dict:
    today = today or date.today()
    act = f"act_{account}"
    acc = session.get(f"{G}/{act}", params={"access_token": token, "fields": "name,currency,timezone_name,account_status,amount_spent,spend_cap"}, timeout=60).json()
    if "error" in acc:
        raise RuntimeError(f"Meta refused the ad account: {acc['error'].get('message', '')[:160]}")
    life = "insights.date_preset(maximum){spend}"
    camps = pages(session, f"{act}/campaigns", token, fields=f"id,name,objective,status,effective_status,daily_budget,lifetime_budget,start_time,stop_time,{life}")
    sets = pages(session, f"{act}/adsets", token, fields=f"id,name,campaign_id,status,effective_status,daily_budget,lifetime_budget,optimization_goal,start_time,end_time,{life}")
    ads = pages(session, f"{act}/ads", token, fields=f"id,name,campaign_id,adset_id,status,effective_status,creative{{thumbnail_url,image_url,title,body}},{life}")
    since, until = (today - timedelta(days=DAYS)).isoformat(), today.isoformat()
    daily = pages(session, f"{act}/insights", token, level="ad", time_increment=1, time_range=json.dumps({"since": since, "until": until}),
                  fields="ad_id,campaign_id,date_start,spend,impressions,reach,clicks,inline_link_clicks,actions,video_thruplay_watched_actions")
    week = pages(session, f"{act}/insights", token, level="ad", date_preset="last_7d", fields="ad_id,reach,frequency,impressions,inline_link_clicks")
    return {"account": {"id": account, "name": acc.get("name"), "currency": acc.get("currency"), "timezone": acc.get("timezone_name"),
                        "status": acc.get("account_status"), "amount_spent": num(acc.get("amount_spent"), True), "spend_cap": num(acc.get("spend_cap"), True)},
            "items": [item("campaign", c) for c in camps] + [item("adset", s) for s in sets] + [item("ad", a) for a in ads],
            "daily": [day_row(r) for r in daily], "week": [week_row(r) for r in week], "since": since, "until": until}


def bodies(channel: str, data: dict) -> list[dict]:
    """Split into calls: the first carries the account and items, every call carries a slice of the daily rows."""
    rows = data["daily"]
    parts = [rows[i:i + BATCH] for i in range(0, len(rows), BATCH)] or [[]]
    head = {k: data[k] for k in ("account", "items", "week", "since", "until")}
    return [{"channel": channel, "part": i + 1, "parts": len(parts), "daily": p, **(head if i == 0 else {"account": {"id": data["account"]["id"]}})}
            for i, p in enumerate(parts)]


def hook_url(prof: dict) -> str:
    url = str((prof.get("desk") or {}).get("url") or "")
    return url.rsplit("/hooks/", 1)[0] + "/hooks/ads" if url.startswith("https://") and "/hooks/" in url else ""


def main() -> int:
    import requests
    from pipeline.desk import _oidc
    token = os.environ.get("ERP_META_ADS_TOKEN", "")
    want = os.environ.get("CHANNEL", "").strip()
    failed = 0
    for cid in profile.list_channels():
        prof = profile.load(cid)
        account = str((prof.get("meta_ads") or {}).get("account") or "")
        url = hook_url(prof)
        if (want and cid != want) or not account or not url:
            continue
        if not token:
            print(f"[ads] {cid}: the secret ERP_META_ADS_TOKEN is not set")
            return 1
        try:
            with requests.Session() as s:
                data = collect(s, token, account)
                oidc = _oidc(urlparse(url).hostname or "")
                codes = []
                for b in bodies(cid, data):
                    r = s.post(url, json=b, headers={"Authorization": f"Bearer {oidc}"}, timeout=60, allow_redirects=False)
                    codes.append(r.status_code)
                    if r.status_code != 200:  # who answered (the Desk's short error, or a sign-in redirect); never the body we sent
                        where = r.headers.get("location", "")[:80] or (r.text or "")[:120].replace("\n", " ")
                        print(f"[ads] {cid}: the Desk answered {r.status_code}: {where}")
            n = {k: sum(1 for i in data["items"] if i["level"] == k) for k in ("campaign", "adset", "ad")}
            print(f"[ads] {cid}: {n['campaign']} campaign(s), {n['adset']} ad set(s), {n['ad']} ad(s), {len(data['daily'])} day row(s) sent: HTTP {codes}")
            failed += any(c != 200 for c in codes)
        except Exception as e:  # noqa: BLE001
            print(f"[ads] {cid}: not synced: {str(e)[:220]}")
            failed += 1
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
