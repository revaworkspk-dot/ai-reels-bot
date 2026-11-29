"""Post-render notifications: `python pipeline/notify.py reel` | `... error "<stage>"` | `... caption <reel run id>`."""
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from pipeline import discord  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent

if __name__ == "__main__" and sys.argv[1:2] == ["reel"]:
    m = json.loads((ROOT / "work" / "media.json").read_text()) if (ROOT / "work" / "media.json").exists() else {}
    covers = [c for c in ("a", "b") if (ROOT / "render" / "out" / f"cover-{c}.png").exists()]
    discord.reel(m.get("title", "Reel"), discord.media_url("reel.mp4"), m.get("duration", 0), m.get("credits", 0),
                 m.get("location"), covers, m.get("qa"))
    discord.caption(m.get("title", "Reel"), m.get("caption", ""))
elif __name__ == "__main__" and sys.argv[1:2] == ["caption"]:  # caption of an existing reel, from R2
    import requests
    s = requests.get(f"{discord.REELS}/{sys.argv[2]}/script.json", timeout=30).json()
    discord.caption(s.get("title", "Reel"), s.get("caption_full") or s.get("caption", ""))
    print(s.get("caption_full") or s.get("caption", ""))
elif __name__ == "__main__":
    discord.error(sys.argv[2] if len(sys.argv) > 2 else "Pipeline", "See the run log for details.")
