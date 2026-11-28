"""Add an ElevenLabs Voice Library voice (config/channel.json voice_id) to the account so the API can use it. Free."""
import json
import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from pipeline.elevenlabs_client import ElevenLabs  # noqa: E402

cfg = json.loads((Path(__file__).resolve().parent.parent / "config" / "channel.json").read_text())
vid, name = cfg["voice_id"], cfg.get("voice_name", "Channel voice").split(" (")[0]
el = ElevenLabs()
try:
    el._req("GET", f"v1/voices/{vid}")
    print(f"✅ {name} is already in your account")
    sys.exit(0)
except Exception:  # noqa: BLE001
    pass
search = name.split(" - ")[0].split(" – ")[0]
found = el._req("GET", "v1/shared-voices", params={"search": search, "page_size": 100}).json().get("voices", [])
match = next((v for v in found if v.get("voice_id") == vid), None)
if not match:
    print(f"❌ {vid} not found in the Voice Library search for '{search}'")
    sys.exit(1)
el._req("POST", f"v1/voices/add/{match['public_owner_id']}/{vid}", json={"new_name": name})
msg = f"✅ Added '{name}' ({vid}) to your ElevenLabs voices"
print(msg)
if os.environ.get("GITHUB_STEP_SUMMARY"):
    Path(os.environ["GITHUB_STEP_SUMMARY"]).write_text(msg + "\n")
