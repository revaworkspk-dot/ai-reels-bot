"""Read-only delivery check for a channel's Meta ad account: why an approved campaign shows no results.

Workflow meta-ads-check.yml, key = secret ERP_META_ADS_TOKEN. Only GET calls: it changes nothing in Meta.
Run logs are public, so it prints statuses, counts, flags and hours only: no names, ids, money amounts, people or keys.
Campaigns are numbered C1, C2, ad sets C1.S1, ads C1.S1.A1, in the order Meta returns them.
"""
from __future__ import annotations

import json
import re
import os
import sys
from datetime import datetime, timezone
from pathlib import Path

import requests

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from pipeline import profile  # noqa: E402

G = "https://graph.facebook.com/v23.0"
ACCOUNT_STATUS = {1: "ACTIVE", 2: "DISABLED", 3: "UNSETTLED (payment due)", 7: "PENDING_RISK_REVIEW", 8: "PENDING_SETTLEMENT",
                  9: "IN_GRACE_PERIOD", 100: "PENDING_CLOSURE", 101: "CLOSED", 201: "ANY_ACTIVE", 202: "ANY_CLOSED"}
DISABLE_REASON = {0: "none", 1: "ADS_INTEGRITY_POLICY", 2: "ADS_IP_REVIEW", 3: "RISK_PAYMENT", 4: "GRAY_ACCOUNT_SHUT_DOWN",
                  5: "ADS_AFC_REVIEW", 6: "BUSINESS_INTEGRITY_RAR", 7: "PERMANENT_CLOSE", 8: "UNUSED_RESELLER_ACCOUNT", 9: "UNUSED_ACCOUNT"}
NOW = datetime.now(timezone.utc)
S = requests.Session()
TOKEN = ""


def get(path: str, **params) -> dict:
    """GET; a field Meta has dropped or refuses is removed and the call retried (logged), so one old field never hides the rest."""
    for _ in range(6):
        out = _get(path, **params)
        err = out.get("_error", "") if isinstance(out, dict) else ""
        fields = str(params.get("fields") or "")
        bad = [x for x in re.findall(r"[a-z_]{3,}", err) if re.search(rf"(^|,){x}([,{{]|$)", fields)] if err and fields else []
        if not bad and err and fields and "," in fields and "(#12)" in err and "/" not in path and "insights" not in path:
            return _one_by_one(path, params, fields)
        if not bad:
            return out
        print(f"   (field {bad[0]} refused by Meta, skipped)", flush=True)
        params["fields"] = ",".join(p for p in re.split(r",(?![^{]*})", fields) if not p.startswith(bad[0]))
    return out


def _one_by_one(path: str, params: dict, fields: str) -> dict:
    """Meta refused a field without naming it: read the fields one at a time and keep what answers."""
    merged, refused = {}, []
    for fld in re.split(r",(?![^{]*})", fields):
        out = _get(path, **{**params, "fields": fld})
        if "_error" in out:
            refused.append(fld.split("{")[0])
        else:
            merged.update(out)
    print(f"   (fields refused by Meta, skipped: {', '.join(refused) or 'none'})", flush=True)
    return merged or {"_error": "every field refused"}


def _get(path: str, **params) -> dict:
    r = S.get(f"{G}/{path}", params={**params, "access_token": TOKEN}, timeout=60)
    try:
        out = r.json()
    except ValueError:
        return {"_error": f"HTTP {r.status_code}"}
    if isinstance(out, dict) and "error" in out:
        e = out["error"]
        return {"_error": f"HTTP {r.status_code} code {e.get('code')}/{e.get('error_subcode')}: {(e.get('message') or '')[:140]}"}
    return out


def all_pages(path: str, **params) -> list[dict] | str:
    out, first = [], get(path, limit=100, **params)
    if "_error" in first:
        return first["_error"]
    data = first
    for _ in range(20):
        out += data.get("data") or []
        nxt = (data.get("paging") or {}).get("next")
        if not nxt:
            break
        data = S.get(nxt, timeout=60).json()
    return out


def hours(ts: str | None) -> str:
    """'starts in 30.0 h' / 'started 5.2 h ago' - no dates of the owner's own needed beyond this."""
    if not ts:
        return "not set"
    try:
        t = datetime.strptime(ts[:19] + ts[19:].replace(":", ""), "%Y-%m-%dT%H:%M:%S%z")
    except ValueError:
        return "unreadable"
    d = (t - NOW).total_seconds() / 3600
    return f"{t.date()} (in {d:.1f} h)" if d > 0 else f"{t.date()} ({-d:.1f} h ago)"


def issues(x: dict) -> list[str]:
    out = []
    for i in x.get("issues_info") or []:
        out.append(f"ISSUE {i.get('level')}/{i.get('error_code')}: {(i.get('error_summary') or '')[:120]} | {(i.get('error_message') or '')[:200]}")
    for r in x.get("recommendations") or []:
        out.append(f"RECOMMENDATION {r.get('code')} {r.get('importance', '')}: {(r.get('title') or '')[:100]} | {(r.get('message') or '')[:200]}")
    for k, v in (x.get("ad_review_feedback") or {}).items():
        out.append(f"REVIEW {k}: {', '.join(list(v)[:5]) if isinstance(v, dict) else str(v)[:160]}")
    return out


def p(line: str = "") -> None:
    print(line, flush=True)


def flag(found: list, text: str) -> None:
    found.append(text)
    p(f"   >>> {text}")


def results(act: str, acc: dict) -> None:
    """Results so far, account level, lifetime: counts only. Spend is shown only as a share of the account spending limit (no money in the log)."""
    p("\n== Results so far (lifetime, whole account)")
    f = "impressions,reach,frequency,clicks,inline_link_clicks,actions,spend"
    tot = get(f"{act}/insights", date_preset="maximum", fields=f)
    row = (tot.get("data") or [{}])[0] if "_error" not in tot else {}
    if "_error" in tot:
        p(f"   cannot read results: {tot['_error']}")
        return
    acts = {a.get("action_type"): int(float(a.get("value") or 0)) for a in row.get("actions") or []}
    conv = acts.get("onsite_conversion.messaging_conversation_started_7d", 0)
    spend = float(row.get("spend") or 0)
    cap = int(acc.get("spend_cap") or 0) / 100
    p(f"   impressions {row.get('impressions', 0)}, reach {row.get('reach', 0)}, frequency {row.get('frequency', '0')}, clicks {row.get('clicks', 0)}, "
      f"link clicks {row.get('inline_link_clicks', 0)}")
    p(f"   WhatsApp conversations started: {conv}; first replies: {acts.get('onsite_conversion.messaging_first_reply', 0)}; "
      f"leads: {max([acts.get(k, 0) for k in ('lead', 'onsite_conversion.lead_grouped', 'leadgen_grouped')])}")
    p(f"   spent anything: {'yes' if spend else 'no'}" + (f"; share of the account spending limit used: {100 * spend / cap:.1f}%" if cap else "")
      + "; cost per conversation: see Ads Manager (money is not printed here)")
    p(f"   all action types: {sorted(acts.items())}")
    days = get(f"{act}/insights", date_preset="maximum", time_increment=1, fields="impressions,reach,clicks,actions")
    for d in days.get("data") or []:
        dc = max([int(float(a.get("value") or 0)) for a in d.get("actions") or [] if a.get("action_type") == "onsite_conversion.messaging_conversation_started_7d"] or [0])
        p(f"   day {d.get('date_start')}: impressions {d.get('impressions')}, reach {d.get('reach')}, clicks {d.get('clicks')}, conversations {dc}")
    for bd in ("age", "gender", "region", "publisher_platform"):
        b = get(f"{act}/insights", date_preset="maximum", breakdowns=bd, fields="impressions,reach,clicks,actions")
        if "_error" in b:
            p(f"   by {bd}: cannot read ({b['_error']})")
            continue
        parts = []
        for r in sorted(b.get("data") or [], key=lambda r: -int(r.get("impressions") or 0))[:15]:
            c = max([int(float(a.get("value") or 0)) for a in r.get("actions") or [] if a.get("action_type") == "onsite_conversion.messaging_conversation_started_7d"] or [0])
            parts.append(f"{r.get(bd)}: {r.get('impressions')} imp / {r.get('clicks')} clk / {c} conv")
        p(f"   by {bd}: " + ("; ".join(parts) or "no rows"))


def main() -> int:
    global TOKEN
    TOKEN = os.environ.get("ERP_META_ADS_TOKEN", "")
    if not TOKEN:
        p("ERP_META_ADS_TOKEN is empty")
        return 1
    prof = profile.load(os.environ.get("CHANNEL") or "shortlist")
    ma = prof.get("meta_ads") or {}
    account = str(ma.get("account") or "")
    if not account:
        p("no meta_ads.account in the profile")
        return 1
    act = f"act_{account}"
    found: list[str] = []
    p(f"Check time (UTC): {NOW:%Y-%m-%d %H:%M}")

    # ---- the key
    perms = get("me/permissions")
    if "_error" not in perms:
        granted = sorted(x["permission"] for x in perms.get("data") or [] if x.get("status") == "granted")
        p(f"Key permissions: {', '.join(granted)}")

    # ---- account, billing
    p("\n== Ad account")
    acc = get(act, fields="account_status,disable_reason,currency,timezone_name,timezone_offset_hours_utc,spend_cap,amount_spent,"
                          "is_prepay_account,funding_source,funding_source_details,min_daily_budget,capabilities,business_country_code,"
                          "user_tasks,has_advertiser_opted_in_odax")
    if "_error" in acc:
        p(f"   cannot read the account: {acc['_error']}")
        return 1
    st = acc.get("account_status")
    p(f"   account_status: {ACCOUNT_STATUS.get(st, st)}; disable_reason: {DISABLE_REASON.get(acc.get('disable_reason'), acc.get('disable_reason'))}")
    if st != 1:
        flag(found, f"Ad account is not ACTIVE ({ACCOUNT_STATUS.get(st, st)}): nothing can deliver until billing/review is cleared")
    p(f"   currency: {acc.get('currency')}; timezone: {acc.get('timezone_name')} (UTC{acc.get('timezone_offset_hours_utc'):+})")
    fs = acc.get("funding_source_details") or {}
    p(f"   payment method on file: {'yes' if (acc.get('funding_source') or fs) else 'NO'}; type code: {fs.get('type', '?')}; prepaid account: {acc.get('is_prepay_account')}")
    if not (acc.get("funding_source") or fs):
        flag(found, "No payment method on the ad account")
    cap, spent = int(acc.get("spend_cap") or 0), int(acc.get("amount_spent") or 0)
    p(f"   account spending limit set: {'yes' if cap else 'no'}" + (f"; limit reached: {'YES' if spent >= cap else 'no'} (used {100 * spent / cap:.0f}%)" if cap else ""))
    if cap and spent >= cap:
        flag(found, "Account spending limit reached")
    p(f"   anything ever spent on the account: {'yes' if spent else 'no'}")
    min_daily = int(acc.get("min_daily_budget") or 0)

    # ---- campaigns
    camps = all_pages(f"{act}/campaigns", fields="name,objective,status,configured_status,effective_status,buying_type,bid_strategy,daily_budget,"
                                                 "lifetime_budget,spend_cap,special_ad_categories,start_time,stop_time,created_time,issues_info,"
                                                 "recommendations,is_adset_budget_sharing_enabled,smart_promotion_type,can_use_spend_cap",
                      effective_status=json.dumps(["ACTIVE", "PAUSED", "IN_PROCESS", "WITH_ISSUES", "PENDING_REVIEW", "DISAPPROVED",
                                                   "PREAPPROVED", "PENDING_BILLING_INFO", "CAMPAIGN_PAUSED", "ADSET_PAUSED"]))
    if isinstance(camps, str):
        p(f"   cannot list campaigns: {camps}")
        return 1
    p(f"\n== Campaigns: {len(camps)} (archived/deleted not shown)")
    total_daily = 0
    for ci, c in enumerate(camps, 1):
        tag = f"C{ci}"
        p(f"\n-- {tag}: objective {c.get('objective')}, configured {c.get('configured_status')}, effective {c.get('effective_status')}, created {hours(c.get('created_time'))}")
        p(f"   buying {c.get('buying_type')}; bid strategy {c.get('bid_strategy') or '(at ad set level)'}; campaign budget: {'yes' if c.get('daily_budget') or c.get('lifetime_budget') else 'no (ad set budgets)'}; "
          f"ad set budget sharing: {c.get('is_adset_budget_sharing_enabled')}; special ad categories: {c.get('special_ad_categories') or 'none'}")
        p(f"   campaign start {hours(c.get('start_time'))}; stop {hours(c.get('stop_time'))}; campaign spending limit: {'yes' if c.get('spend_cap') else 'no'}")
        for line in issues(c):
            flag(found, f"{tag} {line}")
        if c.get("effective_status") != "ACTIVE":
            flag(found, f"{tag} is {c.get('effective_status')} (not ACTIVE)")
        if c.get("spend_cap"):
            ins = get(f"{c['id']}/insights", date_preset="maximum", fields="spend")
            used = float(((ins.get("data") or [{}])[0]).get("spend") or 0) if "_error" not in ins else 0
            capv = int(c["spend_cap"]) / 100
            p(f"   campaign spending limit used: {100 * used / capv:.0f}%")
            if used >= capv:
                flag(found, f"{tag} campaign spending limit reached")

        sets = all_pages(f"{c['id']}/adsets", fields="status,configured_status,effective_status,daily_budget,lifetime_budget,bid_strategy,bid_amount,"
                                                    "billing_event,optimization_goal,destination_type,promoted_object,pacing_type,adset_schedule,"
                                                    "start_time,end_time,created_time,targeting,learning_stage_info,issues_info,recommendations,"
                                                    "daily_min_spend_target,daily_spend_cap,attribution_spec,frequency_control_specs")
        if isinstance(sets, str):
            p(f"   cannot list ad sets: {sets}")
            continue
        p(f"   ad sets: {len(sets)}")
        for si, s in enumerate(sets, 1):
            stag = f"{tag}.S{si}"
            db = int(s.get("daily_budget") or 0)
            if s.get("effective_status") == "ACTIVE":
                total_daily += db
            p(f"\n   -- {stag}: configured {s.get('configured_status')}, effective {s.get('effective_status')}; goal {s.get('optimization_goal')}, billing {s.get('billing_event')}, destination {s.get('destination_type')}")
            p(f"      start {hours(s.get('start_time'))}; end {hours(s.get('end_time'))}; created {hours(s.get('created_time'))}")
            if "(in " in hours(s.get("start_time")):
                flag(found, f"{stag} has not started yet: start time is {hours(s['start_time'])}")
            if "ago" in hours(s.get("end_time")):
                flag(found, f"{stag} end time has passed")
            p(f"      budget: {'daily' if db else ('lifetime' if s.get('lifetime_budget') else 'none (campaign or shared)')}"
              + (f", above Meta's account minimum: {'yes' if db >= min_daily else 'NO'}" if db and min_daily else "")
              + f"; bid strategy {s.get('bid_strategy')}; bid amount set: {'yes' if s.get('bid_amount') else 'no'}; pacing {s.get('pacing_type')}")
            if s.get("bid_strategy") in ("LOWEST_COST_WITH_BID_CAP", "COST_CAP"):
                flag(found, f"{stag} uses {s.get('bid_strategy')}: a low cap can stop all delivery")
            if s.get("adset_schedule"):
                days = sorted({d for x in s["adset_schedule"] for d in x.get("days", [])})
                mins = sum(max(0, x.get("end_minute", 0) - x.get("start_minute", 0)) * len(x.get("days", [])) for x in s["adset_schedule"])
                p(f"      dayparting ON: {len(s['adset_schedule'])} blocks, days {days}, {mins / 60:.1f} h a week, timezone {s['adset_schedule'][0].get('timezone_type')}")
                flag(found, f"{stag} has a delivery schedule (dayparting): it only runs {mins / 60:.1f} h a week")
            else:
                p("      dayparting: off (runs all day)")
            po = s.get("promoted_object") or {}
            p(f"      promoted object keys: {sorted(po)}; page set: {'yes' if po.get('page_id') else 'no'}; WhatsApp number set: "
              f"{'yes, ends ' + str(po.get('whatsapp_phone_number'))[-4:] if po.get('whatsapp_phone_number') else 'no'}")
            lsi = s.get("learning_stage_info") or {}
            p(f"      learning stage: {lsi.get('status', 'n/a')}; conversions so far: {lsi.get('conversions', 'n/a')}")
            for line in issues(s):
                flag(found, f"{stag} {line}")
            if s.get("effective_status") != "ACTIVE":
                flag(found, f"{stag} is {s.get('effective_status')} (not ACTIVE)")

            t = s.get("targeting") or {}
            geo = t.get("geo_locations") or {}
            pubs = t.get("publisher_platforms")
            p(f"      targeting: countries {geo.get('countries')}, regions {len(geo.get('regions') or [])}, cities {len(geo.get('cities') or [])}, "
              f"location types {geo.get('location_types')}; age {t.get('age_min')}-{t.get('age_max')}; genders {t.get('genders') or 'all'}")
            p(f"      placements: {'Advantage+ (automatic)' if not pubs else pubs}; positions FB {t.get('facebook_positions')}, IG {t.get('instagram_positions')}; "
              f"devices {t.get('device_platforms') or 'all'}; Advantage audience {((t.get('targeting_automation') or {}).get('advantage_audience'))}")
            p(f"      custom audiences attached: {len(t.get('custom_audiences') or [])}; excluded audiences: {len(t.get('excluded_custom_audiences') or [])}; "
              f"narrowing groups: {[sorted(g) for g in t.get('flexible_spec') or []]}; sizes of each: {[[len(v) for v in g.values()] for g in t.get('flexible_spec') or []]}")
            if not t.get("custom_audiences"):
                flag(found, f"{stag} has NO customer list attached (targets {geo.get('countries')} broadly)")
            if cap and db:
                p(f"      account spending limit left covers about {(cap - spent) / db:.1f} days of this ad set's daily budget")
            if pubs and pubs == ["audience_network"]:
                flag(found, f"{stag} placements limited to Audience Network only")
            for ai, ca in enumerate(t.get("custom_audiences") or [], 1):
                a = get(ca["id"], fields="subtype,operation_status,delivery_status,approximate_count_lower_bound,approximate_count_upper_bound,"
                                         "time_updated,time_created,data_source,is_value_based,retention_days")
                if "_error" in a:
                    p(f"      custom audience {ai}: cannot read ({a['_error']})")
                    continue
                os_, ds = a.get("operation_status") or {}, a.get("delivery_status") or {}
                lo, hi = a.get("approximate_count_lower_bound"), a.get("approximate_count_upper_bound")
                p(f"      custom audience {ai}: subtype {a.get('subtype')}; operation {os_.get('code')} {(os_.get('description') or '')[:120]}; "
                  f"delivery {ds.get('code')} {(ds.get('description') or '')[:120]}; size {lo}-{hi}; created {hours(str(a.get('time_created') and datetime.fromtimestamp(int(a['time_created']), timezone.utc).isoformat()))}")
                if os_.get("code") not in (None, 200):
                    flag(found, f"{stag} audience {ai} operation status {os_.get('code')}: {(os_.get('description') or '')[:120]}")
                if ds.get("code") not in (None, 200):
                    flag(found, f"{stag} audience {ai} delivery status {ds.get('code')}: {(ds.get('description') or '')[:120]}")
                if isinstance(hi, int) and hi >= 0 and hi < 1000:
                    flag(found, f"{stag} audience {ai} is too small (about {lo}-{hi} matched people; Meta needs ~1,000+ to deliver well)")
            est = get(f"{s['id']}/delivery_estimate", optimization_goal=s.get("optimization_goal") or "")
            e = (est.get("data") or [{}])[0] if "_error" not in est else {}
            if e:
                p(f"      delivery estimate: ready {e.get('estimate_ready')}; monthly active people {e.get('estimate_mau_lower_bound')}-{e.get('estimate_mau_upper_bound')}; "
                  f"daily outcomes curve points {len(e.get('daily_outcomes_curve') or [])}")
                if e.get("estimate_mau_upper_bound") is not None and int(e["estimate_mau_upper_bound"]) < 1000:
                    flag(found, f"{stag} Meta's own reach estimate is under 1,000 people")
            else:
                p(f"      delivery estimate: {est.get('_error', 'none')}")
            hr = get(f"{s['id']}/insights", date_preset="today", breakdowns="hourly_stats_aggregated_by_advertiser_time_zone", fields="impressions")
            if "_error" not in hr:
                p(f"      today's impressions by hour (Dubai): {[(r.get('hourly_stats_aggregated_by_advertiser_time_zone', '')[:5], r.get('impressions')) for r in hr.get('data') or []]}")
            for preset in ("today", "yesterday", "maximum"):
                ins = get(f"{s['id']}/insights", date_preset=preset, fields="impressions,reach,clicks,actions")
                row = (ins.get("data") or [{}])[0] if "_error" not in ins else {}
                msgs = max([int(float(a.get("value") or 0)) for a in row.get("actions") or [] if "messaging" in a.get("action_type", "")] or [0])
                p(f"      results {preset}: impressions {row.get('impressions', 0)}, reach {row.get('reach', 0)}, clicks {row.get('clicks', 0)}, messaging actions {msgs}"
                  + (f" ({ins['_error']})" if "_error" in ins else ""))

            ads = all_pages(f"{s['id']}/ads", fields="status,configured_status,effective_status,issues_info,recommendations,ad_review_feedback,"
                                                     "created_time,updated_time,creative{asset_feed_spec{bodies,titles,call_to_action_types},object_type,call_to_action_type,status,effective_object_story_id,"
                                                     "object_story_spec{link_data{call_to_action{type,value}}}}")
            if isinstance(ads, str):
                p(f"      cannot list ads: {ads}")
                continue
            p(f"      ads: {len(ads)}")
            for ai, ad in enumerate(ads, 1):
                atag = f"{stag}.A{ai}"
                cr = ad.get("creative") or {}
                cta = ((((cr.get("object_story_spec") or {}).get("link_data") or {}).get("call_to_action")) or {})
                p(f"      -- {atag}: configured {ad.get('configured_status')}, effective {ad.get('effective_status')}; created {hours(ad.get('created_time'))}; "
                  f"updated {hours(ad.get('updated_time'))}; text options {len(((cr.get('asset_feed_spec') or {}).get('bodies')) or [])}, "
                  f"feed CTA {((cr.get('asset_feed_spec') or {}).get('call_to_action_types'))}; creative CTA {cr.get('call_to_action_type') or cta.get('type')}; creative status {cr.get('status')}; "
                  f"WhatsApp link in CTA: {'yes' if 'whatsapp' in json.dumps(cta.get('value') or {}).lower() or (cr.get('call_to_action_type') or '').startswith('WHATSAPP') else 'n/a'}")
                for line in issues(ad):
                    flag(found, f"{atag} {line}")
                if ad.get("effective_status") != "ACTIVE":
                    flag(found, f"{atag} is {ad.get('effective_status')} (not ACTIVE)")

    if min_daily:
        p(f"\nActive ad sets' daily budgets in total: {'set' if total_daily else 'none at ad set level'}"
          + (f"; equals AED 50: {'yes' if total_daily == 5000 and acc.get('currency') == 'AED' else 'no'}" if total_daily else ""))

    # ---- audiences on the account (is there a customer list that could be attached?)
    auds = all_pages(f"{act}/customaudiences", fields="subtype,operation_status,delivery_status,approximate_count_lower_bound,approximate_count_upper_bound,time_created")
    if isinstance(auds, str):
        p(f"\n== Custom audiences on the account: cannot read ({auds})")
    else:
        p(f"\n== Custom audiences on the account: {len(auds)}")
        for i, a in enumerate(auds, 1):
            p(f"   audience {i}: subtype {a.get('subtype')}; operation {(a.get('operation_status') or {}).get('code')} {((a.get('operation_status') or {}).get('description') or '')[:100]}; "
              f"delivery {(a.get('delivery_status') or {}).get('code')}; size {a.get('approximate_count_lower_bound')}-{a.get('approximate_count_upper_bound')}")

    # ---- WhatsApp destination
    p("\n== WhatsApp destination")
    waba = str(ma.get("waba") or "")
    if waba:
        nums = get(f"{waba}/phone_numbers", fields="display_phone_number,status,code_verification_status,quality_rating,name_status,"
                                                   "platform_type,account_mode,messaging_limit_tier,is_official_business_account")
        if "_error" in nums:
            p(f"   cannot read the WhatsApp account's numbers: {nums['_error']}")
        for n in nums.get("data") or []:
            last = str(n.get("display_phone_number") or "")[-4:]
            p(f"   number ending {last}: status {n.get('status')}, platform {n.get('platform_type')}, mode {n.get('account_mode')}, verification "
              f"{n.get('code_verification_status')}, quality {n.get('quality_rating')}, display name {n.get('name_status')}")
            if last == "3645" and n.get("status") not in ("CONNECTED", None):
                flag(found, f"WhatsApp number ending 3645 is {n.get('status')}")
    page = str(ma.get("page") or "")
    if not page:
        pg = get("me/accounts", fields="id")
        if "_error" not in pg and len(pg.get("data") or []) == 1:
            page = pg["data"][0]["id"]
    if page:
        pw = get(page, fields="whatsapp_number,has_whatsapp_business_number,has_whatsapp_number,is_published")
        if "_error" in pw:
            p(f"   page WhatsApp link: cannot read ({pw['_error']})")
        else:
            p(f"   page published: {pw.get('is_published')}; page has a WhatsApp business number: {pw.get('has_whatsapp_business_number')}; "
              f"linked number ends {str(pw.get('whatsapp_number') or '')[-4:] or 'none'}")
            if pw.get("is_published") is False:
                flag(found, "The Facebook Page is unpublished: ads cannot run from it")
    else:
        p("   page: unknown (meta_ads.page is empty and the key sees zero or several pages)")

    # ---- Conversions API dataset (Events Manager): status and event counts only
    p("\n== Conversions API dataset")
    dataset = str(ma.get("dataset") or "")
    if not dataset:
        p("   meta_ads.dataset is empty in the profile")
    else:
        ds = get(dataset, fields="last_fired_time,is_unavailable,data_use_setting,enable_automatic_matching,automatic_matching_fields,"
                                 "is_created_by_business,creation_time")
        if "_error" in ds:
            flag(found, f"The key cannot read the dataset: {ds['_error']}")
        else:
            p(f"   readable: yes; unavailable: {ds.get('is_unavailable')}; last event received: {hours(ds.get('last_fired_time'))}; "
              f"data use: {ds.get('data_use_setting')}; automatic matching: {ds.get('enable_automatic_matching')} "
              f"{','.join(ds.get('automatic_matching_fields') or [])}")
            if not ds.get("last_fired_time"):
                p("   no event has ever reached this dataset")
            since = int(NOW.timestamp()) - 28 * 86400
            st = get(f"{dataset}/stats", aggregation="event", start_time=since)
            if "_error" in st:
                p(f"   event counts: cannot read ({st['_error']})")
            else:
                tot: dict[str, int] = {}
                for b in st.get("data") or []:
                    for d in b.get("data") or []:
                        tot[str(d.get("value"))] = tot.get(str(d.get("value")), 0) + int(d.get("count") or 0)
                p(f"   events, last 28 days: {', '.join(f'{k} {v}' for k, v in sorted(tot.items())) or 'none'}")
            for agg in ("event_source", "event_total_counts"):
                st2 = get(f"{dataset}/stats", aggregation=agg, start_time=since)
                if "_error" not in st2:
                    vals: dict[str, int] = {}
                    for b in st2.get("data") or []:
                        for d in b.get("data") or []:
                            vals[str(d.get("value"))] = vals.get(str(d.get("value")), 0) + int(d.get("count") or 0)
                    p(f"   by {agg}: {', '.join(f'{k} {v}' for k, v in sorted(vals.items())) or 'none'}")
        if waba:
            wd = get(f"{waba}/dataset")
            if "_error" in wd:
                p(f"   WhatsApp account's dataset link: cannot read ({wd['_error']})")
            else:
                linked = [str(x.get("id")) for x in wd.get("data") or [] if x.get("id")]
                p(f"   WhatsApp account has a business-messaging dataset: {'yes' if linked else 'no'}; "
                  f"it is the profile's dataset: {'yes' if dataset in linked else 'no'}")
                if linked and dataset not in linked:
                    flag(found, "The WhatsApp account's dataset is not meta_ads.dataset: WhatsApp events would go to the wrong place")

    results(act, acc)

    p("\n== Summary of findings")
    for f in found or ["no blocking issue found in the API: likely still in Meta's first hours (delivery can take up to 24 h after approval)"]:
        p(f" - {f}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
