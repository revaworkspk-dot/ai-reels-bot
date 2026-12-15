"""Side-by-side model test (decision 217): the same Scout run and the same script (writer + critic) under two model
setups, nothing published. Workflow model-compare.yml. Writes work/compare.json + work/compare.md and posts one
comparison card (with compare.md attached) to the channel's Discord.

Setups are JSON: {"label": "...", "models": {role: model}, "effort": {role: level}} - they override the profile's
claude_models / claude_effort for that half only (env CLAUDE_MODELS_JSON / CLAUDE_EFFORT_JSON, see claude_cli.setting).
"""
from __future__ import annotations

import argparse
import json
import os
import sys
import time
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from pipeline import claude_cli, discord, script_engine as se  # noqa: E402

ROLES = ("scout", "writer", "critic", "checker")
DEFAULT_A = {"label": "Fable 5.2 (today)", "models": {r: "claude-fable-5-2" for r in (*ROLES, "helper")}, "effort": {}}
DEFAULT_B = {"label": "Opus 5.5 medium", "models": {**{r: "claude-opus-5-5" for r in ROLES}, "helper": "claude-opus-5-5"},
             "effort": {r: "medium" for r in ROLES}}
WORK = Path("work")


def under(setup: dict, fn, *args):
    """Run fn with this setup's models/effort; return (result, wall seconds, usage rows, error)."""
    os.environ["CLAUDE_MODELS_JSON"] = json.dumps(setup["models"])
    os.environ["CLAUDE_EFFORT_JSON"] = json.dumps(setup["effort"])
    start, n = time.time(), len(claude_cli.USAGE)
    try:
        out, err = fn(*args), ""
    except Exception as e:  # noqa: BLE001 - one half failing must still show the other half
        out, err = None, f"{type(e).__name__}: {str(e)[:300]}"
    return out, round(time.time() - start), claude_cli.USAGE[n:], err


def script(topic: dict) -> dict:
    """The script stage of make_reel.py without saving or posting: write, critic, one more critic pass if needed."""
    draft = se.write(topic)
    final, critic = se.critique(draft)
    problems = se.validate(final)
    if problems:
        final, critic2 = se.critique({**final, "_structural_problems": problems})
        final.pop("_structural_problems", None)
        critic["notes"] = critic.get("notes", []) + critic2.get("notes", [])
        problems = se.validate(final)
    return {"script": final, "critic": critic, "problems": problems}


def totals(rows: list[dict], wall: int) -> dict:
    cost = [r["cost_usd"] for r in rows if r.get("cost_usd") is not None]
    return {"wall_s": wall, "calls": len(rows), "agent_s": sum(r["seconds"] for r in rows),
            "tokens_in": sum(r["tokens_in"] for r in rows), "tokens_out": sum(r["tokens_out"] for r in rows),
            "cost_usd": round(sum(cost), 2) if cost else None, "rows": rows}


def line(t: dict, err: str) -> str:
    if err:
        return f"❌ failed: {err[:150]}"
    cost = f" · ${t['cost_usd']:.2f} list" if t["cost_usd"] is not None else ""
    return (f"⏱️ {t['wall_s'] // 60}m {t['wall_s'] % 60}s · {t['calls']} calls\n"
            f"🔢 {t['tokens_in'] // 1000}k in / {t['tokens_out'] // 1000}k out{cost}")


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--focus", default="")
    ap.add_argument("--count", type=int, default=5)
    ap.add_argument("--topic", default="", help="own subject for the script half (blank = setup A's top Scout pick)")
    ap.add_argument("--a", default="")
    ap.add_argument("--b", default="")
    ap.add_argument("--no-post", action="store_true")
    a = ap.parse_args()
    setups = [json.loads(a.a) if a.a else DEFAULT_A, json.loads(a.b) if a.b else DEFAULT_B]
    from pipeline import trends
    signals = trends.collect()  # fetched once, so both Scouts read the same live trend numbers
    trends.collect = lambda: signals
    recent: list[str] = []
    res: dict = {"setups": setups, "scout": [], "script": []}

    for s in setups:  # 1) Scout, same focus and exclusions
        cands, wall, rows, err = under(s, se.scout, a.focus, recent, a.count)
        res["scout"].append({"topics": cands or [], "error": err, **totals(rows, wall)})
        print(f"[compare] scout · {s['label']}: {wall}s {err}")

    # 2) one script per setup for the SAME topic
    first = next((r["topics"][0] for r in res["scout"] if r["topics"]), None)
    topic = ({"title": a.topic, "angle": "creator-chosen topic: the owner's own brief. Cover exactly what it asks for."}
             if a.topic else first)
    if not topic:
        print("[compare] no topic from either Scout and no --topic given")
        return 1
    res["topic"] = topic
    for s in setups:
        out, wall, rows, err = under(s, script, topic)
        res["script"].append({**(out or {}), "error": err, **totals(rows, wall)})
        print(f"[compare] script · {s['label']}: {wall}s {err}")

    WORK.mkdir(exist_ok=True)
    (WORK / "compare.json").write_text(json.dumps(res, indent=2, ensure_ascii=False))
    md = [f"# Model side-by-side: {setups[0]['label']} vs {setups[1]['label']}\n",
          f"Script topic (same for both): **{topic['title']}**\n"]
    for i, s in enumerate(setups):
        sc, sp = res["scout"][i], res["script"][i]
        md.append(f"\n## {chr(65 + i)}. {s['label']}\n\n### Scout\n{line(sc, sc['error'])}\n")
        md += [f"{n}. **{c.get('title')}** (score {c.get('score')}) - {c.get('angle', '')}" for n, c in enumerate(sc["topics"], 1)]
        md.append(f"\n### Script\n{line(sp, sp['error'])}\n")
        if sp.get("script"):
            sct, cr = sp["script"], sp.get("critic") or {}
            md += [f"**{sct.get('title')}** · critic: {cr.get('verdict')} · verification: {cr.get('verification')}\n",
                   f"> {sct.get('narration')}\n", f"Lesson: {sct.get('lesson', '')}\n",
                   "Sources:\n" + "\n".join(f"- {x.get('title')} {x.get('url')}" for x in sct.get("sources", [])),
                   "\nCritic notes:\n" + "\n".join(f"- {n}" for n in cr.get("notes", []))]
            if sp.get("problems"):
                md.append(f"\nStill open: {sp['problems']}")
        md.append("\nPer call: " + "; ".join(f"{r['role']} {r['seconds']}s {r['tokens_out'] // 1000}k out"
                                              for r in sc["rows"] + sp["rows"]))
    (WORK / "compare.md").write_text("\n".join(md))
    print("\n".join(md))
    if os.environ.get("GITHUB_STEP_SUMMARY"):
        with open(os.environ["GITHUB_STEP_SUMMARY"], "a") as f:
            f.write("\n".join(md) + "\n")

    if not a.no_post:
        fields = []
        for i, s in enumerate(setups):
            sc, sp = res["scout"][i], res["script"][i]
            title = (sp.get("script") or {}).get("title", "-")
            verdict = (sp.get("critic") or {}).get("verdict", "-")
            fields.append({"name": f"{chr(65 + i)}. {s['label']}", "inline": True, "value": (
                f"**🔭 Scout**\n{line(sc, sc['error'])}\nTop: {(sc['topics'] or [{}])[0].get('title', '-')[:90]}\n\n"
                f"**📝 Script**\n{line(sp, sp['error'])}\n{title[:90]} · critic {verdict}")[:1024]})
        discord.post("🧪 **Model side-by-side** - same Scout run, same script topic, nothing published. "
                     "Both scripts and topic lists are in the attached file.",
                     embeds=[{"title": f"Script topic: {topic['title'][:200]}", "color": discord.GREEN, "fields": fields,
                              "footer": {"text": "Choose in the Claude chat · $ = list price shown by Claude Code; "
                                                 "the Max subscription is not billed per call"}}],
                     files=[(str(WORK / "compare.md"), "text/markdown")])
    return 0


if __name__ == "__main__":
    sys.exit(main())
