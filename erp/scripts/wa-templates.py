#!/usr/bin/env python3
"""Creates the Desk's four WhatsApp message templates on the WhatsApp Business Account (decision 265; wording as in
docs/go-live-keys.md step 12). Skips a template that already exists. Prints no key. Meta reviews each (minutes to a day)."""
import json, os, urllib.error, urllib.parse, urllib.request

T, V, W = os.environ["WA_TOKEN"], os.environ.get("WA_VERSION", "v23.0"), os.environ["WA_WABA"]
API = f"https://graph.facebook.com/{V}/"

def call(path, method="GET", body=None, raw=None, headers=None):
    h = {"Authorization": f"Bearer {T}", **(headers or {})}
    data = raw if raw is not None else (json.dumps(body).encode() if body is not None else None)
    if body is not None: h["content-type"] = "application/json"
    req = urllib.request.Request(path if path.startswith("http") else API + path, data=data, method=method, headers=h)
    try:
        with urllib.request.urlopen(req, timeout=60) as r: return json.load(r)
    except urllib.error.HTTPError as e:
        try: return {"error": json.load(e).get("error", {})}
        except Exception: return {"error": {"message": f"HTTP {e.code}"}}

def err(x): e = x.get("error") or {}; return f"{e.get('message', '')[:200]} {e.get('error_user_msg', '')[:200]}".strip()

def pdf_handle():
    """A sample PDF for the document header's example, through Meta's resumable upload (needs the app id behind the key)."""
    app = (call(f"debug_token?input_token={T}").get("data") or {}).get("app_id") or call("app").get("id")
    if not app: return None, "app id not found"
    pdf = (b"%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n"
           b"3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n")
    s = call(f"{app}/uploads?file_name=sample.pdf&file_length={len(pdf)}&file_type=application/pdf", "POST")
    if "id" not in s: return None, "upload session: " + err(s)
    h = call(s["id"], "POST", raw=pdf, headers={"Authorization": f"OAuth {T}", "file_offset": "0"})
    return h.get("h"), (None if h.get("h") else "upload: " + err(h))

def body(text, sample): return {"type": "BODY", "text": text, "example": {"body_text": [[sample]]}}
def quick(title): return {"type": "BUTTONS", "buttons": [{"type": "QUICK_REPLY", "text": title}]}
TEMPLATES = [
    ("desk_reminder", [body("Reminder from the Desk: {{1}}. Open the Desk for details.", "File VAT for Q4")]),
    ("desk_question", [body("The Desk has a question for you: {{1}}. Tap below to answer.", "Is the licence being renewed?"), quick("Answer now")]),
    ("desk_handoff", [body("A WhatsApp lead needs a person: {{1}}. Tap below to take the chat.", "Sample Founder - asked for a person"), quick("I'll take it")]),
    ("desk_document", None),
]
have = {x.get("name"): x.get("status") for x in call(f"{W}/message_templates?fields=name,status&limit=200").get("data", [])}
out = []
for name, comps in TEMPLATES:
    if name in have: out.append(f"{name}: already there ({have[name]})"); continue
    if name == "desk_document":
        h, why = pdf_handle()
        if not h: out.append(f"desk_document: NOT created ({why})"); continue
        comps = [{"type": "HEADER", "format": "DOCUMENT", "example": {"header_handle": [h]}}, body("Shortlist Desk sent you: {{1}}. The file is attached above.", "Sample trade licence")]
    r = call(f"{W}/message_templates", "POST", {"name": name, "language": "en", "category": "UTILITY", "components": comps})
    out.append(f"{name}: {'created, ' + str(r.get('status')) if 'id' in r else 'NOT created - ' + err(r)}")
print("\n".join(out))
if os.environ.get("GITHUB_STEP_SUMMARY"):
    with open(os.environ["GITHUB_STEP_SUMMARY"], "a") as f: f.write("\n".join(out) + "\n")
