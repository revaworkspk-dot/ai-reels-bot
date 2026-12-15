"""Monthly fact re-check of the website guides (decision 226; workflow article-recheck.yml).

  check --slug <guide>   asks Claude to check the guide's facts against official sources (prompt prompts/recheck.md)
                         and applies its exact, minimal replacements. Writes work/recheck/<slug>.json (the report) and,
                         when something changed, work/recheck/<slug>.md (the corrected page with today's `updated`).
  summary                one Discord message listing what changed and why.

The `published` date never moves (decision 225); `updated` moves only when a fact really changed.
"""
from __future__ import annotations

import argparse
import datetime as dt
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
from pipeline import profile  # noqa: E402

OUT = ROOT / "work" / "recheck"
LOCKED = re.compile(r"^(updated|published|reel|image|  src|  alt|  width|  height):", re.M)

SCHEMA = {
    "type": "object",
    "properties": {
        "changes": {"type": "array", "items": {"type": "object", "properties": {
            "old": {"type": "string"}, "new": {"type": "string"}, "why": {"type": "string"}, "source": {"type": "string"}},
            "required": ["old", "new", "why", "source"]}},
        "checked": {"type": "integer", "description": "how many facts were checked"},
        "not_checked": {"type": "array", "items": {"type": "string"}},
    },
    "required": ["changes", "checked"],
}


def guides_dir(p: dict | None = None) -> Path:
    site = ((p or profile.load()).get("article") or {}).get("site_dir", "")
    return ROOT / site / "src" / "content" / "guides"


def apply_changes(text: str, changes: list[dict], today: str) -> tuple[str, list[dict], list[str]]:
    """Exact, unique replacements only; nothing in the locked front-matter lines. Returns (text, applied, refused)."""
    applied, refused = [], []
    for c in changes:
        old, new = c.get("old") or "", c.get("new") or ""
        if not old or old == new:
            continue
        if text.count(old) != 1:
            refused.append(f"not found exactly once: {old[:60]}")
            continue
        start = text.index(old)
        line_start = text.rfind("\n", 0, start) + 1
        touched = text[line_start:start + len(old)]
        if LOCKED.search(touched) or LOCKED.search(new):
            refused.append(f"locked line: {old[:60]}")
            continue
        text = text.replace(old, new, 1)
        applied.append(c)
    if applied:
        text = re.sub(r"^updated:.*$", f"updated: {today}", text, count=1, flags=re.M)
    return text, applied, refused


def front_matter_ok(text: str) -> bool:
    import yaml
    parts = text.split("---", 2)
    try:
        return len(parts) == 3 and isinstance(yaml.safe_load(parts[1]), dict)
    except yaml.YAMLError:
        return False


def check(slug: str) -> dict:
    from pipeline import claude_cli
    p = profile.load()
    page = guides_dir(p) / f"{slug}.md"
    text = page.read_text()
    system = profile.system_prompt("recheck", p)
    task = (f"Re-check this guide: {page}\nToday is {dt.date.today().isoformat()}. Open the file, check its facts against "
            "official sources now, and return only the replacements that are needed.")
    res = claude_cli.run_agent("recheck", task, SCHEMA, tools="WebSearch,WebFetch,Read", timeout=1200, system=system,
                               add_dirs=(str(page.parent),), max_turns=50)
    new, applied, refused = apply_changes(text, res.get("changes") or [], dt.date.today().isoformat())
    if applied and not front_matter_ok(new):
        new, refused = text, refused + ["front matter would break: nothing applied"]
        applied = []
    OUT.mkdir(parents=True, exist_ok=True)
    report = {"slug": slug, "checked": res.get("checked", 0), "applied": applied, "refused": refused,
              "not_checked": res.get("not_checked") or []}
    (OUT / f"{slug}.json").write_text(json.dumps(report, indent=2, ensure_ascii=False))
    if applied:
        (OUT / f"{slug}.md").write_text(new)
    print(f"{slug}: {report['checked']} facts checked, {len(applied)} changed, {len(refused)} refused")
    return report


def summary(folder: Path, live_url: str) -> str:
    reports = [json.loads(f.read_text()) for f in sorted(folder.rglob("*.json"))]
    changed = [r for r in reports if r.get("applied")]
    facts = sum(r.get("checked", 0) for r in reports)
    lines = [f"🔎 **Monthly fact re-check:** {len(reports)} guides, {facts} facts checked, {len(changed)} updated."]
    for r in changed:
        lines.append(f"• {live_url}/guides/{r['slug']}/")
        lines += [f"   – {c['why'][:150]}" for c in r["applied"][:4]]
    if not changed:
        lines.append("Nothing had changed: every guide keeps its date.")
    return "\n".join(lines)[:1900]


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("mode", choices=["list", "check", "summary"])
    ap.add_argument("--slug", default="")
    ap.add_argument("--reports", default=str(OUT))
    a = ap.parse_args()
    if a.mode == "list":
        print(json.dumps(sorted(f.stem for f in guides_dir().glob("*.md"))))
    elif a.mode == "check":
        check(a.slug)
    else:
        from pipeline import discord
        text = summary(Path(a.reports), (profile.load().get("article") or {}).get("live_url", ""))
        print(text)
        discord.post(content=text)
    return 0


if __name__ == "__main__":
    sys.exit(main())
