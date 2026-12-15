"""Smoke test for real-world sourcing (no ElevenLabs credits). Writes files to asset-test/ and a summary."""
import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from pipeline import real_assets as R  # noqa: E402

out = Path("asset-test")
out.mkdir(exist_ok=True)
rows = []


def rec(name, res):
    rows.append(f"| {name} | {'✅' if res else '❌'} | {', '.join(f'{k}={v}' for k, v in (res or {}).items() if k != 'highlight')[:160]} |")


if os.environ.get("LOGOS"):  # logo finding only (decision 217): which source answered is in the log lines "logo <name>: ..."
    for b in [x.strip() for x in os.environ["LOGOS"].split(";") if x.strip()]:
        rec(f"logo {b}", R.logo(b, out / f"logo-{''.join(c for c in b if c.isalnum())[:40]}"))
    md = "## Logo test\n\n| Test | OK | Result |\n|---|---|---|\n" + "\n".join(rows) + "\n"
    print(md)
    if os.environ.get("GITHUB_STEP_SUMMARY"):
        Path(os.environ["GITHUB_STEP_SUMMARY"]).write_text(md)
    sys.exit(0)
from playwright.sync_api import sync_playwright  # noqa: E402

for b in ("Amazon", "Best Buy", "OpenAI", "Nvidia", "Microsoft"):
    rec(f"logo {b}", R.logo(b, out / f"logo-{b.replace(' ', '')}"))
with sync_playwright() as pw:
    br = pw.chromium.launch()
    for u in ("https://www.aboutamazon.com/news", "https://corporate.bestbuy.com/news/", "https://www.amazon.com/"):
        rec(f"website {u}", R.website(u, "", out / f"site-{R.host(u).replace('.', '_')}", br))
    br.close()
rec("photo amazon warehouse (cut)", R.real_photo("amazon warehouse robots", "aboutamazon.com", out / "photo-warehouse"))
rec("photo data center (polaroid)", R.real_photo("data center servers", "", out / "photo-dc", cut=False))
rec("broll warehouse robots", R.broll("warehouse robots", out / "broll"))
md = "## 🌍 Real-asset smoke test\n\n| Test | OK | Result |\n|---|---|---|\n" + "\n".join(rows) + "\n"
print(md)
if os.environ.get("GITHUB_STEP_SUMMARY"):
    Path(os.environ["GITHUB_STEP_SUMMARY"]).write_text(md)
