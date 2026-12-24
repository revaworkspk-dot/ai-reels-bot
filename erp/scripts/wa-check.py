#!/usr/bin/env python3
"""WhatsApp number check for the Desk (decision 265). Run by erp-deploy.yml and whatsapp-check.yml.
Shows the Desk number's state, where Meta sends its messages (webhook), which apps are subscribed to its WhatsApp
Business Account, and subscribes the Desk's app to that account (the WABA id comes from channels/shortlist/profile.json
meta_ads.waba, so it works even when the key cannot list its accounts). Prints no key and only the last 4 digits of a number."""
import json, os, sys, urllib.error, urllib.parse, urllib.request

T, PID, V = os.environ.get("WA_TOKEN", ""), os.environ.get("WA_PHONE_ID", ""), os.environ.get("WA_VERSION", "v23.0")
HOOK = os.environ.get("WA_HOOK", "https://desk.shortlist.ae/hooks/whatsapp")
if not (T and PID):
    print("WhatsApp not set up: nothing to check."); sys.exit(0)

def g(path, method="GET", data=None):
    body = urllib.parse.urlencode(data).encode() if data else None
    req = urllib.request.Request(f"https://graph.facebook.com/{V}/{path}", data=body, method=method, headers={"Authorization": f"Bearer {T}"})
    try:
        with urllib.request.urlopen(req, timeout=30) as r: return json.load(r)
    except urllib.error.HTTPError as e:
        try: return {"error": json.load(e).get("error", {})}
        except Exception: return {"error": {"message": f"HTTP {e.code}"}}

def err(x): return (x.get("error") or {}).get("message", "")[:160]
def host(u): return urllib.parse.urlparse(u or "").netloc + urllib.parse.urlparse(u or "").path if u else "-"

out = []
n = g(f"{PID}?fields=display_phone_number,verified_name,code_verification_status,name_status,status,quality_rating,platform_type,webhook_configuration")
if "error" in n:
    out.append(f"Number: Meta refused ({err(n)}). Is the system user 'Desk' given this WhatsApp account?")
else:
    num = "".join(c for c in n.get("display_phone_number", "") if c.isdigit())
    out.append(f"Number ...{num[-4:]}: name '{n.get('verified_name','')}' ({n.get('name_status','?')}), code {n.get('code_verification_status','?')}, "
               f"status {n.get('status','?')}, platform {n.get('platform_type','?')}, quality {n.get('quality_rating','?')}")
    wc = n.get("webhook_configuration") or {}
    where = wc.get("phone_number") or wc.get("whatsapp_business_account") or wc.get("application")
    out.append(f"Messages go to: {host(where)} (number override: {host(wc.get('phone_number'))}, account override: {host(wc.get('whatsapp_business_account'))}, app: {host(wc.get('application'))})")
    if where and host(where) != host(HOOK):
        out.append(f"::warning::Messages to this number go to {host(where)}, not the Desk ({host(HOOK)}).")

wabas = set(filter(None, (os.environ.get("WA_WABA", ""),)))
d = g(f"debug_token?input_token={T}")
for s in (d.get("data") or {}).get("granular_scopes", []):
    if s.get("scope") in ("whatsapp_business_messaging", "whatsapp_business_management"): wabas.update(s.get("target_ids") or [])
for b in g("me/businesses?fields=id").get("data", []):
    for edge in ("owned_whatsapp_business_accounts", "client_whatsapp_business_accounts"):
        wabas.update(x["id"] for x in g(f"{b['id']}/{edge}?fields=id").get("data", []))
if not wabas: out.append("No WhatsApp account known: set meta_ads.waba in channels/shortlist/profile.json.")
fix = os.environ.get("WA_FIX", "subscribe")
for i, w in enumerate(sorted(wabas), 1):
    phones = g(f"{w}/phone_numbers?fields=id")
    has = any(p.get("id") == PID for p in phones.get("data", []))
    tag = f"WhatsApp account {i}{' (from the profile)' if w == os.environ.get('WA_WABA') else ''}{' - has the Desk number' if has else (' - number list refused: ' + err(phones) if 'error' in phones else ' - not the Desk number')}"
    before = g(f"{w}/subscribed_apps")
    apps = [f"{(a.get('whatsapp_business_api_data') or a).get('name', '?')}{' -> ' + host(a.get('override_callback_uri')) if a.get('override_callback_uri') else ''}" for a in before.get("data", [])]
    out.append(f"{tag}: subscribed apps {apps if 'error' not in before else 'refused (' + err(before) + ')'}")
    if has:
        t = g(f"{w}/message_templates?fields=name,status,language,category&limit=100")
        names = sorted(f"{x.get('name')} ({x.get('language')}, {x.get('status')}, {x.get('category')})" for x in t.get("data", []))
        out.append(f"  templates: {', '.join(names) if names else ('refused - ' + err(t) if 'error' in t else 'none')}")
        need = {"desk_handoff", "desk_reminder", "desk_question", "desk_document"} - {x.get("name") for x in t.get("data", []) if x.get("status") == "APPROVED"}
        if "error" not in t and need: out.append(f"  ::warning::Templates the Desk uses but Meta does not have approved: {', '.join(sorted(need))}")
    if fix in ("subscribe", "reset"):
        data = {"override_callback_uri": HOOK, "verify_token": os.environ["WA_VERIFY"]} if fix == "reset" and os.environ.get("WA_VERIFY") else None
        r = g(f"{w}/subscribed_apps", "POST", data)
        out.append(f"  subscribe the Desk app{' with the Desk webhook as override' if data else ''}: {'yes' if r.get('success') is True else 'NO - ' + err(r)}")
print("\n".join(out))
if os.environ.get("GITHUB_STEP_SUMMARY"):
    with open(os.environ["GITHUB_STEP_SUMMARY"], "a") as f: f.write("\n".join(x for x in out if not x.startswith("::")) + "\n")
