"""One small Claude call that opens a web page, to see which models answer (workflow check-keys.yml, input claude_web_test).
Free: Claude runs on the Max subscription. Prints the same "[claude] ..." line every reel step prints."""
from __future__ import annotations

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from pipeline.claude_cli import run_agent  # noqa: E402

SCHEMA = {"type": "object", "properties": {"title": {"type": "string"}}, "required": ["title"]}

if __name__ == "__main__":
    out = run_agent("checker", "Open https://example.com with the WebFetch tool and report the page's title.", SCHEMA,
                    tools="WebFetch", timeout=240, system="You fetch one page and report its title.", max_turns=6)
    print("title:", out.get("title"))
