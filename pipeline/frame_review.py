"""Frame review: Claude looks at one frame per shot of the finished reel and flags what a viewer would notice.

Runs after the render on the Max subscription (Claude Code, no API key, no ElevenLabs credits). All frames go to
ONE review call. It only flags - it never changes the reel. Notes are added to work/media.json -> "qa" and appear on
the video card under "🔍 Check before publishing" (prefixed 👁️). Never fails the job: any problem = skipped review.

  python pipeline/frame_review.py                 # in the Make reel job (uses render/out/reel.mp4 + gen/edl.json)
  python pipeline/frame_review.py --run <id>      # review an existing reel from R2 (test / second opinion)
Per channel: profile.json -> "frame_review": false turns it off.
"""
from __future__ import annotations

import argparse
import json
import shutil
import subprocess
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from pipeline import profile  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
WORK = ROOT / "work"
FRAMES = WORK / "frames"
MAX_NOTES = 8

SYSTEM = ("You are the final visual QA editor for a short-form video channel. You open frame images with the Read tool "
          "and judge them like a viewer scrolling on a phone. Be concrete and literal; report only real problems.")

SCHEMA = {
    "type": "object",
    "properties": {
        "notes": {"type": "array", "maxItems": MAX_NOTES, "items": {"type": "object", "properties": {
            "shot": {"type": "integer", "description": "shot number as listed"},
            "issue": {"type": "string", "description": "what a viewer would notice, max 25 words, plain language"}},
            "required": ["shot", "issue"]}},
        "verdict": {"type": "string", "enum": ["looks good", "minor issues", "fix before publishing"]},
    },
    "required": ["notes", "verdict"],
}


def shot_lines(edl: dict) -> list[dict]:
    """Each shot with the words spoken during it and the moment to grab (middle of the shot, after its transition)."""
    words = edl.get("words") or []
    out = []
    for i, s in enumerate(edl.get("shots") or []):
        start, end = float(s.get("start", 0)), float(s.get("end", 0))
        if end - start < 0.4:
            continue
        line = " ".join(w["text"] for w in words if start <= w["start"] < end)
        at = start + min(max((end - start) * 0.55, 0.3), end - start - 0.1)
        out.append({"n": len(out) + 1, "type": s.get("type"), "start": start, "end": end, "at": round(at, 2),
                    "line": line or ("(closing SAVE THIS card)" if s.get("type") == "takeaway" else "(brand end slate: logo + call to action)"
                             if s.get("type") == "outro" else "(no voice)"),
                    "text": s.get("text") or (s.get("cover") or {}).get("text") or ""})
    return out


def grab(video: Path, shots: list[dict]) -> list[dict]:
    FRAMES.mkdir(parents=True, exist_ok=True)
    got = []
    for s in shots:
        f = FRAMES / f"shot{s['n']:02d}.jpg"
        r = subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-ss", str(s["at"]), "-i", str(video), "-frames:v", "1",
                            "-vf", "scale=540:-2", "-q:v", "3", str(f)], capture_output=True, text=True)
        if r.returncode == 0 and f.exists():
            got.append({**s, "file": str(f.resolve())})
        else:
            print(f"frame {s['n']} not grabbed: {r.stderr[-200:]}")
    return got


# Channels with drawn graphics (Shortlist): the owner WANTS government papers drawn as real as is safe (decision 196) -
# the checker kept flagging them as "fake official documents" (16 Dec, air-taxi board, shot 7).
DOCS_OK = ("Intended, never a problem (owner's decision): a drawn government paper - title deed, NOC, trade licence, visa, "
           "approval or certificate - that looks real, with a small faint SPECIMEN word, placeholder names such as Fulan Al "
           "Fulani or Al Fulan Holding, made-up reference numbers and a neutral crest or seal. It teaches viewers what the "
           "real paper looks like: never call it fake, made-up, risky or misleading. A real authority's name and logo on it "
           "(the UAE falcon included) is fine too (decision 304). Flag it only when it carries a real person's name, a "
           "ruler's face, banknotes, or no SPECIMEN mark at all.\n\n"
           "Also intended: a real ministry's, authority's or free zone's logo - even one that includes the UAE falcon or an "
           "emirate's emblem - as a logo card or a small badge labelling the body the voice names (decision 304). Never "
           "flag it. A real official or news PHOTO of a UAE ruler, or a real photo of dirhams, is fine (decision 305). Flag an "
           "AI-drawn ruler or member of a ruling family, and AI-drawn banknotes.\n\n")


def task_text(p: dict, script: dict, shots: list[dict]) -> str:
    look = p.get("look") or {}
    lines = "\n".join(
        f"Shot {s['n']} ({s['type']}, {s['start']:.1f}-{s['end']:.1f}s){' - CONTEXT ONLY (already checked: use it only to spot repetition, never note it)' if s.get('context') else ''} - frame: {s['file']}\n"
        f"   Voice during this shot: \"{s['line']}\"" + (f"\n   Intended on-screen text: \"{s['text']}\"" if s["text"] else "")
        for s in shots)
    return (
        f"Channel: {p['name']}. Look: {look.get('notes', '')[:400]}\n"
        f"Reel: \"{script.get('title', '')}\" - lesson: {script.get('lesson', '')}\n\n"
        f"Open EVERY frame below with the Read tool (one frame per shot, in order), then report problems a viewer would "
        f"notice. For each shot ask:\n"
        f"1. Does the picture show what the voice is saying at that moment? (wrong subject, unrelated stock look, a "
        f"different company/person/place, a metaphor instead of the real thing)\n"
        f"2. Any text on screen that contradicts the voice, is misspelled, cut off, unreadable, or covered by a sticker, "
        f"caption or badge?\n"
        f"3. Is the frame empty, broken, black, blurry, a cookie/login wall, an error page, or a plain slide with nothing "
        f"to look at?\n"
        f"4. Anything off-brand for this channel or inappropriate (for this channel's rules), e.g. an AI image of a real "
        f"person, a logo that is the wrong company.\n\n"
        f"Report at most {MAX_NOTES} notes, most important first, each tied to its shot number. Skip shots that are fine. "
        f"Do not comment on taste or suggest improvements that are not problems. If everything is fine return no notes.\n"
        f"Intended, never a problem: a web page or article zoomed into one highlighted phrase with the rest of the page "
        f"dimmed (neighbouring words and the site menu being cropped or dark is the design - only flag it when the "
        f"HIGHLIGHTED phrase itself is cut or unreadable); two shots in a row showing the same picture with a different "
        f"camera move (long lines are cut in two on purpose).\n"
        f"Repetition IS a problem (owner, 11 Dec): a shot that is a DIFFERENT picture of nearly the same scene as the shot "
        f"right before or after it (same setting, same kind of people doing the same thing, e.g. two desk meetings in the same "
        f"office in a row) - note it on that shot and say which neighbour it repeats.\n\n"
        + (DOCS_OK if p.get("graphics") else "")
        + f"{lines}")


def review(video: Path, edl: dict, script: dict) -> list[str]:
    from pipeline.claude_cli import run_agent
    p = profile.load()
    if p.get("frame_review") is False:
        print("frame review: off for this channel")
        return []
    if not shutil.which("ffmpeg"):
        print("frame review skipped: ffmpeg missing")
        return []
    shots = grab(video, shot_lines(edl))
    if not shots:
        return []
    out = run_agent("checker", task_text(p, script, shots), SCHEMA, tools="Read", timeout=600, system=SYSTEM,
                    add_dirs=(str(FRAMES.resolve()),), max_turns=len(shots) + 6)
    by_n = {s["n"]: s for s in shots}
    notes = []
    for n in (out.get("notes") or [])[:MAX_NOTES]:
        s = by_n.get(n.get("shot"))
        where = f"{s['start']:.0f}s" if s else f"shot {n.get('shot')}"
        notes.append(f"👁️ {where}: {str(n.get('issue', '')).strip()}")
    print(f"frame review: {out.get('verdict')} · {len(notes)} note(s) on {len(shots)} frames")
    return notes


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--run", default="", help="review an existing reel from R2 instead of this job's render")
    a = ap.parse_args()
    try:
        if a.run:
            import requests
            from pipeline import discord
            base = f"{discord.REELS}/{a.run}"
            WORK.mkdir(exist_ok=True)
            video = WORK / "review.mp4"
            video.write_bytes(requests.get(f"{base}/reel.mp4", timeout=180).content)
            edl = requests.get(f"{base}/edl.json", timeout=30).json()
            script = requests.get(f"{base}/script.json", timeout=30).json()
        else:
            video = ROOT / "render" / "out" / "reel.mp4"
            edl = json.loads((ROOT / "render" / "public" / "gen" / "edl.json").read_text())
            script = json.loads((WORK / "script.json").read_text())
        notes = review(video, edl, script)
    except Exception as e:  # noqa: BLE001 - a failed review must never block the reel
        print(f"frame review skipped: {str(e)[:300]}")
        if not a.run:  # the free QA notes still go to the lessons log
            m = WORK / "media.json"
            try:
                record_lessons(json.loads(m.read_text()) if m.exists() else {})
            except Exception:  # noqa: BLE001
                pass
        return 0
    if notes:
        md = "## 👁️ Frame review\n\n" + "\n".join(f"- {n}" for n in notes) + "\n"
        print(md)
        import os
        if os.environ.get("GITHUB_STEP_SUMMARY"):
            with open(os.environ["GITHUB_STEP_SUMMARY"], "a") as f:
                f.write(md)
    if not a.run:  # add to the notes the video card shows
        m = WORK / "media.json"
        media = json.loads(m.read_text()) if m.exists() else {}
        if notes:
            media["qa"] = (media.get("qa") or []) + notes
            m.write_text(json.dumps(media, indent=2, ensure_ascii=False))
        record_lessons(media)
    return 0


def record_lessons(media: dict) -> None:
    """Append this reel's QA + frame-review notes to the channel's central lessons log (state/<ch>/lessons.jsonl in R2,
    uploaded by the workflow) so problems that keep coming back can be spotted and turned into rules."""
    import os
    import time
    import requests
    from pipeline import discord
    if not media.get("qa"):
        return
    try:
        r = requests.get(f"{discord.STATE}/lessons.jsonl", timeout=20)
        log = r.text if r.status_code == 200 else ""
    except Exception:  # noqa: BLE001
        log = ""
    row = {"at": int(time.time()), "channel": profile.load()["id"], "run": os.environ.get("GITHUB_RUN_ID", "local"),
           "title": media.get("title", ""), "notes": media["qa"]}
    lines = (log.strip().splitlines() + [json.dumps(row, ensure_ascii=False)])[-2000:]
    (WORK / "lessons.jsonl").write_text("\n".join(lines) + "\n")


if __name__ == "__main__":
    sys.exit(main())
