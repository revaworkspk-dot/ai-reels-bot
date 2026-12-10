"""Read-only check of every channel's Meta (Facebook + Instagram) secrets - prints names, IDs and expiry, never tokens.

For each channel (secret suffix "" = AI, "_SHORTLIST" = Shortlist, ...): which page the token belongs to, whether it
expires, which Instagram account the IG id is and whether it is linked to that page. Then cross-checks that no two
channels point at the same page or Instagram account.
"""
from __future__ import annotations

import os
import sys
from datetime import datetime, timezone
from pathlib import Path

import requests

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from pipeline import profile  # noqa: E402

G = "https://graph.facebook.com/v21.0"


def get(path: str, token: str, **params) -> dict:
    try:
        r = requests.get(f"{G}/{path}", params={**params, "access_token": token}, timeout=30)
        return r.json()
    except Exception as e:  # noqa: BLE001
        return {"error": {"message": str(e)}}


def check(cid: str, suffix: str) -> tuple[list[str], dict]:
    tok, page, ig = (os.environ.get(f"{k}{suffix}", "") for k in ("META_PAGE_TOKEN", "META_PAGE_ID", "IG_USER_ID"))
    out = [f"### {cid}  (secrets: META_PAGE_TOKEN{suffix}, META_PAGE_ID{suffix}, IG_USER_ID{suffix})"]
    seen = {"page": page, "ig": ig}
    if not (tok or page or ig):
        return out + ["➖ not set"], seen
    out.append(f"- page id set: {'yes ' + page if page else '❌ missing'} · IG id set: {'yes ' + ig if ig else '❌ missing'} · token set: {'yes' if tok else '❌ missing'}")
    if not tok:
        return out, seen
    me = get("me", tok, fields="id,name")
    if "error" in me:
        out.append(f"- ❌ token rejected by Meta: {me['error'].get('message', '')[:200]}")
        return out, seen
    dbg = get("debug_token", tok, input_token=tok).get("data") or {}
    exp = dbg.get("expires_at")
    when = "never" if exp == 0 else datetime.fromtimestamp(exp, timezone.utc).strftime("%Y-%m-%d %H:%M UTC") if exp else "unknown"
    kind = (dbg.get("type") or "?").lower()
    out.append(f"- token belongs to: **{me.get('name')}** ({me.get('id')}) · type: {kind} · expires: **{when}**")
    if kind == "page" and page and me.get("id") != page:
        out.append(f"- ❌ token is for page {me.get('id')} but META_PAGE_ID{suffix} is {page}")
    elif kind == "page" and page:
        out.append("- ✅ token and page id match")
    if kind != "page":
        out.append("- ⚠️ this is not a Page token - use the page's access_token from me/accounts")
    if exp and exp != 0:
        out.append("- ⚠️ token EXPIRES - posting will stop then; use a never-expiring page token")
    if page:
        pg = get(page, tok, fields="name,instagram_business_account")
        if "error" in pg:
            out.append(f"- ❌ page {page}: {pg['error'].get('message', '')[:160]}")
        else:
            linked = (pg.get("instagram_business_account") or {}).get("id")
            out.append(f"- page {page} = **{pg.get('name')}** · linked Instagram: {linked or 'none'}")
            if ig and linked and linked != ig:
                out.append(f"- ❌ IG_USER_ID{suffix} is {ig} but the page's Instagram is {linked}")
            elif ig and linked == ig:
                out.append("- ✅ Instagram id belongs to this page")
    if ig:
        acc = get(ig, tok, fields="username,name")
        out.append(f"- Instagram {ig} = **@{acc.get('username')}** ({acc.get('name')})" if "error" not in acc
                   else f"- ❌ Instagram {ig}: {acc['error'].get('message', '')[:160]}")
    return out, seen


SPENDS = {"ads_management", "ads_mcp_management"}  # scopes that can start paid ads (decision 135: discuss first)


def check_ads(tok: str, account: str) -> list[str]:
    """The Desk's ads key (ERP_META_ADS_TOKEN): expiry, scopes, and whether it can read the ad account. Never prints the key."""
    out = ["### Desk ads key  (secret: ERP_META_ADS_TOKEN)"]
    if not tok:
        return out + ["➖ not set"]
    me = get("me", tok, fields="id,name")
    if "error" in me:
        return out + [f"- ❌ key rejected by Meta: {me['error'].get('message', '')[:200]}"]
    dbg = get("debug_token", tok, input_token=tok).get("data") or {}
    exp = dbg.get("expires_at")
    when = "never" if exp == 0 else datetime.fromtimestamp(exp, timezone.utc).strftime("%Y-%m-%d %H:%M UTC") if exp else "unknown"
    scopes = sorted(dbg.get("scopes") or [])
    out.append(f"- key belongs to: **{me.get('name')}** ({me.get('id')}) · expires: **{when}**")
    out.append(f"- permissions ({len(scopes)}): {', '.join(scopes) or 'none listed'}")
    spend = SPENDS & set(scopes)
    out.append(f"- ⚠️ can SPEND money: {', '.join(sorted(spend))}" if spend else "- ✅ cannot start paid ads (no ads_management)")
    for need in ("ads_read", "leads_retrieval"):
        if need not in scopes:
            out.append(f"- ❌ missing {need}")
    acc = get(f"act_{account}", tok, fields="name,currency,timezone_name,account_status,spend_cap,amount_spent")
    if "error" in acc:
        out.append(f"- ❌ ad account {account}: {acc['error'].get('message', '')[:200]}")
    else:
        out.append(f"- ✅ ad account {account} = **{acc.get('name')}** · {acc.get('currency')} · {acc.get('timezone_name')} · "
                   f"status {acc.get('account_status')} · spent so far {acc.get('amount_spent')} (minor units)")
    pages = get("me/accounts", tok, fields="id,name,instagram_business_account{username}")
    if "error" in pages:
        out.append(f"- ❌ pages: {pages['error'].get('message', '')[:160]}")
    else:
        for pg in pages.get("data") or []:
            ig = (pg.get("instagram_business_account") or {}).get("username")
            out.append(f"- page **{pg.get('name')}** (id {pg.get('id')}) · Instagram: {('@' + ig) if ig else 'none'}  → profile meta_ads.page")
    # the IDs the Desk's Conversions API needs (decision 147): datasets (pixels) of the ad account, WhatsApp Business Accounts
    sets = get(f"act_{account}/adspixels", tok, fields="id,name")
    want = os.environ.get("CREATE_DATASET", "").strip()[:60]
    if want and "error" not in sets and not sets.get("data"):  # the one write, only when asked: a free dataset, spends nothing
        made = requests.post(f"{G}/act_{account}/adspixels", data={"name": want, "access_token": tok}, timeout=30).json()
        out.append(f"- ❌ dataset not created: {made['error'].get('message', '')[:160]}" if "error" in made else f"- ✅ dataset created: **{want}**")
        sets = get(f"act_{account}/adspixels", tok, fields="id,name")
    if "error" in sets:
        out.append(f"- ❌ datasets: {sets['error'].get('message', '')[:160]}")
    else:
        out += [f"- dataset **{d.get('name')}** (id {d.get('id')})  → profile meta_ads.dataset" for d in sets.get("data") or []] or ["- ➖ no dataset on the ad account yet (Events Manager > Connect data)"]
    biz = (get(f"act_{account}", tok, fields="business{id}").get("business") or {}).get("id")
    if biz:
        found = []
        for edge in ("owned_whatsapp_business_accounts", "client_whatsapp_business_accounts"):
            w = get(f"{biz}/{edge}", tok, fields="id,name")
            if "error" in w:
                out.append(f"- ❌ WhatsApp accounts ({edge.split('_')[0]}): {w['error'].get('message', '')[:160]}")
            found += w.get("data") or []
        out += [f"- WhatsApp Business Account **{w.get('name')}** (id {w.get('id')})  → profile meta_ads.waba" for w in found] or ["- ➖ no WhatsApp Business Account visible to the key"]
    return out


def main() -> int:
    lines, used = ["## Meta keys check (read-only)", ""], {}
    for cid in profile.list_channels():
        suffix = profile.secret_suffix(profile.load(cid))
        out, seen = check(cid, suffix)
        lines += out + [""]
        used[cid] = seen
    clash = []
    ids = [(c, k, v) for c, s in used.items() for k, v in s.items() if v]
    for i, (c1, k1, v1) in enumerate(ids):
        for c2, k2, v2 in ids[i + 1:]:
            if c1 != c2 and k1 == k2 and v1 == v2:
                clash.append(f"- ❌ {c1} and {c2} use the same {k1} ({v1}) - their posts would go to the same account")
    lines += ["### Cross-check"] + (clash or ["- ✅ no two channels share a page or Instagram account"]) + [""]
    lines += check_ads(os.environ.get("ERP_META_ADS_TOKEN", ""), os.environ.get("META_AD_ACCOUNT_SHORTLIST", "1176799618229599"))
    md = "\n".join(lines) + "\n"
    print(md)
    if os.environ.get("GITHUB_STEP_SUMMARY"):
        Path(os.environ["GITHUB_STEP_SUMMARY"]).write_text(md)
    return 0


if __name__ == "__main__":
    sys.exit(main())
