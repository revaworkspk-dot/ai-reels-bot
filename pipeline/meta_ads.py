"""Meta ads for the Desk (Marketing > Ads): the sync (phase A) and the Desk's orders (phases B and C, decisions 145-147).

For every channel whose profile has `"meta_ads": {"account": "<ad account id>"}` and a Desk (`"desk": {"url": ...}`), reads the
ad account, its campaigns, ad sets and ads, and the daily numbers per ad (last 37 days: Meta keeps adjusting recent days), then
sends them to the Desk's /hooks/ads, signed with GitHub's OIDC identity token (no shared secret), like pipeline/desk.py.

Then it asks the Desk for its orders (op "pull") and carries them out with the key: make a campaign PAUSED (campaign, ad set, picture,
creative, ad: nothing spends), Go live (an owner tapped it in the Desk, under the month's cap; the campaign's own spending limit is set
to what is left of the cap first), or pause. It sends Meta lead-form answers to the Desk, and the Conversions API events the Desk
queued (a lead arrived, a client was won) to the Meta dataset named in the profile (meta_ads.dataset; WhatsApp events also need
meta_ads.waba). Mode "act" (started by the Desk right after a tap) does only the orders and events; mode "sync" does everything.

The key is the GitHub secret ERP_META_ADS_TOKEN (the "Desk" system user; ads_management since 10 Dec, decision 145).
Run logs are public: it prints counts and HTTP codes only, never names, money, people's details or the key.
"""
from __future__ import annotations

import base64
import json
import os
import time
import sys
from datetime import date, datetime, timedelta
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


# ---------- the Desk's orders (phase C) ----------
class Meta:
    """Graph API calls with the ads key. Errors come back as RuntimeError with Meta's short message (no ids, no money)."""

    def __init__(self, session, token: str, account: str):
        self.s, self.token, self.act = session, token, f"act_{account}"

    def call(self, method: str, path: str, **data) -> dict:
        data = {k: (json.dumps(v) if isinstance(v, (dict, list)) else v) for k, v in data.items() if v is not None}
        if method == "GET":
            r = self.s.get(f"{G}/{path}", params={**data, "access_token": self.token}, timeout=60)
        else:
            r = self.s.post(f"{G}/{path}", data={**data, "access_token": self.token}, timeout=90)
        out = r.json() if r.content else {}
        if isinstance(out, dict) and "error" in out:
            e = out["error"]
            raise RuntimeError((e.get("error_user_msg") or e.get("message") or "Meta refused")[:240])
        return out


def dubai(day: str, end: bool = False) -> str:
    return f"{day}T{'23:59:00' if end else '00:00:00'}+0400"


def page_of(meta: Meta, prof: dict) -> str:
    """The Facebook page the ads run from: meta_ads.page in the profile, else the only page the key can see."""
    page = str((prof.get("meta_ads") or {}).get("page") or "")
    if page:
        return page
    pages = meta.call("GET", "me/accounts", fields="id").get("data") or []
    if len(pages) != 1:
        raise RuntimeError(f"set meta_ads.page in the channel profile (the key sees {len(pages)} pages)")
    return pages[0]["id"]


def make(meta: Meta, job: dict, page: str, link: str, today: str) -> dict:
    """Campaign -> ad set -> picture -> creative -> ad, every one PAUSED. A retry skips what an earlier try already made."""
    have = {k: v for k, v in (job.get("have") or {}).items() if v}
    whatsapp = job.get("goal") == "whatsapp"
    try:
        if not have.get("campaign"):
            have["campaign"] = meta.call("POST", f"{meta.act}/campaigns", name=job["name"], status="PAUSED", special_ad_categories=[],
                                         objective="OUTCOME_ENGAGEMENT" if whatsapp else "OUTCOME_LEADS", is_adset_budget_sharing_enabled=False)["id"]
        if not have.get("adset"):
            targeting = {"geo_locations": {"countries": job.get("countries") or ["AE"]}, "age_min": job.get("age_min") or 28,
                         "age_max": job.get("age_max") or 55, "targeting_automation": {"advantage_audience": 0}}
            start = job.get("start") or today
            have["adset"] = meta.call("POST", f"{meta.act}/adsets", name=job["name"], campaign_id=have["campaign"], status="PAUSED",
                                      daily_budget=int(round(float(job["daily_budget"]) * 100)), billing_event="IMPRESSIONS",
                                      bid_strategy="LOWEST_COST_WITHOUT_CAP", targeting=targeting, promoted_object={"page_id": page},
                                      optimization_goal="CONVERSATIONS" if whatsapp else "LEAD_GENERATION",
                                      destination_type="WHATSAPP" if whatsapp else "ON_AD",
                                      start_time=dubai(start) if start > today else None, end_time=dubai(job["end"], end=True))["id"]
        if not have.get("ad"):
            pic = meta.s.get(job["image_url"], timeout=60)
            if pic.status_code != 200 or not pic.content:
                raise RuntimeError(f"the picture could not be downloaded (HTTP {pic.status_code})")
            images = meta.call("POST", f"{meta.act}/adimages", bytes=base64.b64encode(pic.content).decode())["images"]
            image_hash = next(iter(images.values()))["hash"]
            cta = ({"type": "WHATSAPP_MESSAGE", "value": {"app_destination": "WHATSAPP"}} if whatsapp
                   else {"type": "SIGN_UP", "value": {"lead_gen_form_id": job.get("form_id")}})
            story = {"page_id": page, "link_data": {"image_hash": image_hash, "message": job.get("text") or "", "name": job.get("headline") or None,
                                                    "link": "https://api.whatsapp.com/send" if whatsapp else link, "call_to_action": cta}}
            story["link_data"] = {k: v for k, v in story["link_data"].items() if v is not None}
            creative = meta.call("POST", f"{meta.act}/adcreatives", name=job["name"], object_story_spec=story)["id"]
            have["ad"] = meta.call("POST", f"{meta.act}/ads", name=job["name"], adset_id=have["adset"], creative={"creative_id": creative}, status="PAUSED")["id"]
        return {"ok": True, "ids": have}
    except Exception as e:  # noqa: BLE001
        return {"ok": False, "error": str(e)[:240], "ids": have}


def go_live(meta: Meta, job: dict) -> dict:
    """An owner tapped Go live in the Desk, which checked the month's cap. Meta's own lock first, then ad, ad set, campaign."""
    cap = float(job.get("spend_cap") or 0)
    if cap <= 0 or not all(job.get(k) for k in ("campaign", "adset", "ad")):
        return {"ok": False, "error": "the order has no spending limit or is missing the campaign: not started"}
    try:
        meta.call("POST", job["campaign"], spend_cap=int(cap * 100))
        for k in ("ad", "adset", "campaign"):
            meta.call("POST", job[k], status="ACTIVE")
        return {"ok": True}
    except Exception as e:  # noqa: BLE001
        try:  # never leave it half started
            meta.call("POST", job["campaign"], status="PAUSED")
        except Exception:  # noqa: BLE001
            pass
        return {"ok": False, "error": str(e)[:240]}


def pause(meta: Meta, job: dict) -> dict:
    try:
        meta.call("POST", job["campaign"], status="PAUSED")
        return {"ok": True}
    except Exception as e:  # noqa: BLE001
        return {"ok": False, "error": str(e)[:240]}


def capi(meta: Meta, events: list[dict], dataset: str, waba: str, brand: str) -> list[dict]:
    """The Conversions API: one call per event, so each gets its own answer. Returns [{id, ok, error}] for the events it tried."""
    done, now = [], int(time.time())
    for e in events:
        p = e.get("payload") or {}
        try:
            at = int(datetime.fromisoformat(str(p.get("at") or "").replace("Z", "+00:00")).timestamp())
        except ValueError:
            at = now
        at = max(now - 7 * 86400 + 600, min(at, now))
        custom = {"value": p["value"], "currency": p.get("currency") or "AED"} if e["event"] == "Purchase" else {}
        if e["source"] == "whatsapp":
            if not waba:
                continue  # waits until meta_ads.waba is set
            ev = {"event_name": "LeadSubmitted" if e["event"] == "Lead" else "Purchase", "event_time": at, "action_source": "business_messaging",
                  "messaging_channel": "whatsapp", "user_data": {"whatsapp_business_account_id": waba, "ctwa_clid": p.get("ctwa_clid")}, "custom_data": custom}
        else:
            ev = {"event_name": e["event"], "event_time": at, "action_source": "system_generated", "user_data": {"lead_id": int(p.get("lead_id") or 0)},
                  "custom_data": {**custom, "event_source": "crm", "lead_event_source": brand}}
        try:
            meta.call("POST", f"{dataset}/events", data=[ev])
            done.append({"id": e["id"], "ok": True})
        except Exception as x:  # noqa: BLE001
            done.append({"id": e["id"], "ok": False, "error": str(x)[:240]})
    return done


def form_leads(meta: Meta, page: str, forms: list[str], days: int = 3) -> list[dict]:
    """Answers to the Desk's lead forms from the last few days (the Desk ignores the ones it already has)."""
    try:
        tok = meta.call("GET", page, fields="access_token").get("access_token") or meta.token
    except RuntimeError:
        tok = meta.token
    since, out = int(time.time()) - days * 86400, []
    for f in forms:
        rows = pages(meta.s, f"{f}/leads", tok, fields="id,created_time,ad_id,campaign_id,form_id,field_data",
                     filtering=json.dumps([{"field": "time_created", "operator": "GREATER_THAN", "value": since}]))
        for r in rows:
            fields = {d.get("name"): (d.get("values") or [""])[0] if len(d.get("values") or []) <= 1 else d.get("values") for d in r.get("field_data") or []}
            out.append({"id": r.get("id"), "form_id": r.get("form_id") or f, "ad_id": r.get("ad_id"), "campaign_id": r.get("campaign_id"), "fields": fields})
    return out


def desk_post(s, url: str, oidc: str, body: dict) -> dict:
    r = s.post(url, json=body, headers={"Authorization": f"Bearer {oidc}"}, timeout=60, allow_redirects=False)
    if r.status_code != 200:
        raise RuntimeError(f"the Desk answered {r.status_code} to {body.get('op') or 'the sync'}")
    return r.json() if r.content else {}


def orders(s, meta: Meta, cid: str, prof: dict, url: str, oidc: str, with_leads: bool) -> int:
    """Pull the Desk's orders and events, carry them out, report back. Returns the number of failures."""
    conf, failed = prof.get("meta_ads") or {}, 0
    todo = desk_post(s, url, oidc, {"channel": cid, "op": "pull"})
    jobs, events, forms = todo.get("jobs") or [], todo.get("events") or [], todo.get("forms") or []
    page = ""
    if jobs or (with_leads and forms):
        try:
            page = page_of(meta, prof)
        except RuntimeError as e:
            print(f"[ads] {cid}: {e}")
    results, today = [], date.today().isoformat()
    for j in jobs:
        if j.get("action") == "create":
            res = make(meta, j, page, str(conf.get("link") or f"https://www.facebook.com/{page}"), today) if page else {"ok": False, "error": "no Facebook page for the ads (meta_ads.page)"}
        elif j.get("action") == "live":
            res = go_live(meta, j)
        elif j.get("action") == "pause":
            res = pause(meta, j)
        else:
            res = {"ok": False, "error": "unknown order"}
        results.append({"id": j["id"], **res})
    if results:
        desk_post(s, url, oidc, {"channel": cid, "op": "results", "results": results})
        bad = sum(1 for r in results if not r["ok"])
        print(f"[ads] {cid}: {len(results)} order(s) carried out, {bad} refused by Meta (the reason is in the Desk)")
        failed += bad
    dataset, waba = str(conf.get("dataset") or ""), str(conf.get("waba") or "")
    if events and dataset:
        done = capi(meta, events, dataset, waba, str(prof.get("name") or cid)[:60])
        if done:
            desk_post(s, url, oidc, {"channel": cid, "op": "events", "done": done})
        print(f"[ads] {cid}: {sum(1 for d in done if d['ok'])} of {len(events)} Conversions API event(s) sent")
    elif events:
        print(f"[ads] {cid}: {len(events)} Conversions API event(s) wait for meta_ads.dataset in the channel profile")
    if with_leads and forms and page:
        try:
            got = form_leads(meta, page, forms)
            out = desk_post(s, url, oidc, {"channel": cid, "op": "leads", "leads": got}) if got else {}
            print(f"[ads] {cid}: {out.get('leads', 0)} new lead-form answer(s)")
        except RuntimeError as e:
            print(f"[ads] {cid}: lead forms not read: {str(e)[:200]}")
            failed += 1
    return failed


def main() -> int:
    import requests
    from pipeline.desk import _oidc
    token = os.environ.get("ERP_META_ADS_TOKEN", "")
    want = os.environ.get("CHANNEL", "").strip()
    mode = os.environ.get("MODE", "").strip() or "sync"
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
        with requests.Session() as s:
            oidc = _oidc(urlparse(url).hostname or "")
            if mode != "act":
                try:
                    data = collect(s, token, account)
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
            try:
                failed += orders(s, Meta(s, token, account), cid, prof, url, oidc, with_leads=mode != "act")
            except Exception as e:  # noqa: BLE001
                print(f"[ads] {cid}: orders not carried out: {str(e)[:220]}")
                failed += 1
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
