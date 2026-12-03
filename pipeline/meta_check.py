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
    lines += ["### Cross-check"] + (clash or ["- ✅ no two channels share a page or Instagram account"])
    md = "\n".join(lines) + "\n"
    print(md)
    if os.environ.get("GITHUB_STEP_SUMMARY"):
        Path(os.environ["GITHUB_STEP_SUMMARY"]).write_text(md)
    return 0


if __name__ == "__main__":
    sys.exit(main())
