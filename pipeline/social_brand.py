"""Shortlist house brand on the social profiles we hold API keys for (decision 168).

  python pipeline/social_brand.py check             read-only: what each key may do, what the profiles show now
  python pipeline/social_brand.py facebook_picture  Facebook Page profile picture  <- brand/shortlist/social/profile-1080.png
  python pipeline/social_brand.py facebook_cover    Facebook Page cover photo      <- brand/shortlist/social/facebook-cover-1640x624.png
  python pipeline/social_brand.py whatsapp_picture  WhatsApp Business profile photo <- brand/shortlist/social/whatsapp-640.png

Every change is outward-facing: run one only after the owner's yes on the preview for that platform.
Run logs are public: never print a token, and only the last 4 digits of a phone number.
Instagram, YouTube and LinkedIn have no route here (no API for the Instagram picture; no YouTube or LinkedIn keys):
the manual steps are in brand/shortlist/social/README.md.
"""
from __future__ import annotations

import io
import os
import sys
from pathlib import Path

import requests

V = "v21.0"
G = f"https://graph.facebook.com/{V}"
SOCIAL = Path(__file__).resolve().parent.parent / "brand" / "shortlist" / "social"


def err(j: dict) -> str:
    e = j.get("error") or {}
    return f"{e.get('message', '')[:220]} (code {e.get('code', '?')}{'/' + str(e['error_subcode']) if e.get('error_subcode') else ''})"


def call(method: str, path: str, token: str, **kw) -> dict:
    try:
        r = requests.request(method, f"{G}/{path}", headers={"Authorization": f"Bearer {token}"}, timeout=60, **kw)
        return r.json()
    except Exception as e:  # noqa: BLE001
        return {"error": {"message": str(e)[:200]}}


def scopes(token: str) -> tuple[list[str], str]:
    d = call("GET", "debug_token", token, params={"input_token": token}).get("data") or {}
    return sorted(d.get("scopes") or []), str(d.get("app_id") or "")


def tail(num: str) -> str:
    digits = "".join(c for c in str(num) if c.isdigit())
    return f"…{digits[-4:]}" if digits else "?"


# ---------------------------------------------------------------- Facebook Page
def fb_env() -> tuple[str, str]:
    tok, page = os.environ.get("META_PAGE_TOKEN_SHORTLIST", ""), os.environ.get("META_PAGE_ID_SHORTLIST", "")
    if not (tok and page):
        sys.exit("❌ META_PAGE_TOKEN_SHORTLIST / META_PAGE_ID_SHORTLIST are not set")
    return tok, page


def fb_check() -> list[str]:
    tok, page = os.environ.get("META_PAGE_TOKEN_SHORTLIST", ""), os.environ.get("META_PAGE_ID_SHORTLIST", "")
    out = ["### Facebook Page (META_PAGE_TOKEN_SHORTLIST)"]
    if not (tok and page):
        return out + ["➖ not set"]
    sc, _ = scopes(tok)
    out.append(f"- permissions on the key: {', '.join(sc) or '(none listed)'}")
    for need in ("pages_manage_posts", "pages_manage_metadata", "pages_read_engagement"):
        out.append(f"  - {need}: {'✅' if need in sc else '❌ missing'}")
    pg = call("GET", page, tok, params={"fields": "name,link,username,instagram_business_account{username},picture.type(large){url},cover{source}"})
    if "error" in pg:
        return out + [f"- ❌ page: {err(pg)}"]
    out.append(f"- page: **{pg.get('name')}** · cover set: {'yes' if pg.get('cover') else 'no'}")
    out.append(f"- public address: {pg.get('link') or '?'} (username: {pg.get('username') or 'none'})")  # for the site's sameAs
    ig = (pg.get("instagram_business_account") or {}).get("username")
    out.append(f"- linked Instagram: {'https://www.instagram.com/' + ig + '/' if ig else 'none linked to the Page'}")
    out.append(f"- current picture: {((pg.get('picture') or {}).get('data') or {}).get('url', '?')}")
    if pg.get("cover"):
        out.append(f"- current cover: {pg['cover'].get('source', '?')}")
    return out


def fb_upload(tok: str, page: str, name: str, caption: str) -> str:
    """Uploads a photo to the Page without posting it to the feed; returns its photo id."""
    data = (SOCIAL / name).read_bytes()
    j = call("POST", f"{page}/photos", tok, data={"published": "false", "caption": caption}, files={"source": (name, data, "image/png")})
    if "id" not in j:
        sys.exit(f"❌ upload of {name} refused: {err(j)}")
    print(f"- uploaded {name} as an unpublished photo ({j['id']})")
    return j["id"]


def fb_picture() -> None:
    tok, page = fb_env()
    pid = fb_upload(tok, page, "profile-1080.png", "Shortlist.")
    j = call("POST", f"{page}/picture", tok, data={"photo": pid})
    if j.get("error"):
        sys.exit(f"❌ Facebook refused the profile picture: {err(j)}")
    print("✅ Facebook Page profile picture set")
    print("\n".join(fb_check()[-3:]))


def fb_cover() -> None:
    tok, page = fb_env()
    pid = fb_upload(tok, page, "facebook-cover-1640x624.png", "Shortlist. Set up properly. Then kept in order.")
    j = call("POST", page, tok, data={"cover": pid, "offset_y": "0", "no_feed_story": "true", "no_notification": "true"})
    if j.get("error") or j.get("success") is False:
        sys.exit(f"❌ Facebook refused the cover photo: {err(j)}")
    print("✅ Facebook Page cover photo set")
    print("\n".join(fb_check()[-2:]))


# ---------------------------------------------------------------- WhatsApp Business (the Desk's number)
def wa_env() -> tuple[str, str]:
    tok, phone = os.environ.get("ERP_WHATSAPP_TOKEN", ""), os.environ.get("ERP_WHATSAPP_PHONE_ID", "")
    if not (tok and phone):
        sys.exit("❌ ERP_WHATSAPP_TOKEN / ERP_WHATSAPP_PHONE_ID are not set")
    return tok, phone


def wa_check() -> list[str]:
    tok, phone = os.environ.get("ERP_WHATSAPP_TOKEN", ""), os.environ.get("ERP_WHATSAPP_PHONE_ID", "")
    out = ["### WhatsApp Business (ERP_WHATSAPP_TOKEN, the Desk's number)"]
    if not (tok and phone):
        return out + ["➖ not set"]
    sc, app = scopes(tok)
    out.append(f"- permissions on the key: {', '.join(sc) or '(none listed)'} · app id known: {'yes' if app else 'no'}")
    out.append(f"  - whatsapp_business_management: {'✅' if 'whatsapp_business_management' in sc else '❌ missing'}")
    num = call("GET", phone, tok, params={"fields": "verified_name,display_phone_number,quality_rating"})
    if "error" in num:
        return out + [f"- ❌ number: {err(num)}"]
    out.append(f"- number: **{num.get('verified_name')}** ({tail(num.get('display_phone_number', ''))})")
    bp = call("GET", f"{phone}/whatsapp_business_profile", tok, params={"fields": "about,websites,profile_picture_url"})
    d = (bp.get("data") or [{}])[0] if "error" not in bp else {}
    out.append(f"- profile: about '{d.get('about', '')}' · websites {d.get('websites', [])} · picture set: {'yes' if d.get('profile_picture_url') else 'no'}"
               if d else f"- ❌ profile: {err(bp)}")
    return out


def wa_picture() -> None:
    from PIL import Image  # WhatsApp takes JPEG most reliably

    tok, phone = wa_env()
    _, app = scopes(tok)
    if not app:
        sys.exit("❌ could not read the app id from the WhatsApp key (debug_token)")
    buf = io.BytesIO()
    Image.open(SOCIAL / "whatsapp-640.png").convert("RGB").save(buf, "JPEG", quality=92)
    data = buf.getvalue()
    s = call("POST", f"{app}/uploads", tok, params={"file_name": "shortlist-whatsapp-640.jpg", "file_length": len(data), "file_type": "image/jpeg"})
    if "id" not in s:
        sys.exit(f"❌ upload session refused: {err(s)}")
    try:  # the Resumable Upload API wants "OAuth <token>" and the byte offset
        r = requests.post(f"{G}/{s['id']}", headers={"Authorization": f"OAuth {tok}", "file_offset": "0"}, data=data, timeout=60).json()
    except Exception as e:  # noqa: BLE001
        sys.exit(f"❌ upload failed: {str(e)[:200]}")
    if "h" not in r:
        sys.exit(f"❌ upload refused: {err(r)}")
    j = call("POST", f"{phone}/whatsapp_business_profile", tok, json={"messaging_product": "whatsapp", "profile_picture_handle": r["h"]})
    if j.get("error") or j.get("success") is False:
        sys.exit(f"❌ WhatsApp refused the profile photo: {err(j)}")
    print("✅ WhatsApp Business profile photo set")
    print("\n".join(wa_check()[-1:]))


def main() -> None:
    what = (sys.argv[1:] or ["check"])[0]
    acts = {"facebook_picture": fb_picture, "facebook_cover": fb_cover, "whatsapp_picture": wa_picture}
    if what == "check":
        print("## Social profiles check (read-only)\n" + "\n".join(fb_check() + [""] + wa_check()))
        print("\nInstagram / YouTube / LinkedIn: no API route here - manual steps in brand/shortlist/social/README.md")
    elif what in acts:
        print(f"## {what}")
        acts[what]()
    else:
        sys.exit(f"unknown action {what}: check | {' | '.join(acts)}")


if __name__ == "__main__":
    main()
