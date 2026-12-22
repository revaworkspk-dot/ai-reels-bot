"""Review a finished long video without watching all of it (decision 285): a per-shot table (what is on screen, for how
long, which words are spoken over it) and contact sheets (one frame every 2 s with its time), plus the checks the
owner asked for: nothing on screen holds too long, and nothing is shown twice.

  python -m pipeline.longform_review table  render/public/gen/long/long.json
  python -m pipeline.longform_review sheets render/out/long.mp4 out_dir [--every 2]
  python -m pipeline.longform_review check  render/public/gen/long/long.json      (exit 1 when a rule is broken)
"""
from __future__ import annotations

import argparse
import json
import subprocess
import sys
from pathlib import Path

HOLD = {"photo": 5.9, "video": 5.4, "page": 7.0, "map": 8.0, "card": 7.0, "words": 6.0, "split": 7.0, "chapter": 4.0}


def beats_of(shot: dict) -> list[float]:
    """The moments the picture changes inside a shot (a card's reveals, a page's zoom, a split's second half)."""
    return sorted(float(t) for t in (shot.get("reveal") or []) if shot["start"] < float(t) < shot["end"])


def longest_hold(shot: dict) -> float:
    """Longest stretch of a shot with no new thing on screen."""
    marks = [shot["start"], *beats_of(shot), shot["end"]]
    return max(b - a for a, b in zip(marks, marks[1:]))


def words_in(words: list[dict], a: float, b: float) -> str:
    return " ".join(w["text"] for w in words if a - 0.02 <= w["start"] < b - 0.02)


def table(props: dict) -> list[str]:
    out = []
    for i, s in enumerate(props["shots"]):
        what = s.get("src") or ""
        c = s.get("card") or {}
        if s["type"] == "card":
            what = f"{c.get('type')}: {c.get('title') or c.get('value') or c.get('text') or ''}"
        elif s["type"] == "chapter":
            what = (s.get("chapter") or {}).get("title", "")
        elif s["type"] == "words":
            what = " ".join(s.get("lines") or [])
        elif s["type"] == "split":
            what = " | ".join(f"{h.get('label', '')}" for h in s.get("halves") or [])
        tag = "".join(f" [{k}]" for k in ("cut", "label", "title", "key") if s.get(k) and k == "cut") + (f" <{s['label']}>" if s.get("label") else "")
        out.append(f"{i:3d} {s['start']:7.2f}-{s['end']:7.2f} {s['end'] - s['start']:5.1f}s {s['type']:7s} {Path(str(what)).name[:44]:44s}"
                   f"{tag} | {s.get('about', '')[:40]} | {words_in(props['words'], s['start'], s['end'])[:150]}")
    return out


def check(props: dict) -> list[str]:
    """Rules of decision 285. Returns the problems (empty = fine)."""
    bad, seen = [], {}
    shots = props["shots"]
    for i, s in enumerate(shots):
        hold, limit = longest_hold(s), HOLD.get(s["type"], 6.0)
        if hold > limit + 0.05:
            bad.append(f"shot {i} ({s['type']}) at {s['start']:.0f}s: nothing new for {hold:.1f}s (limit {limit}s)")
        src = s.get("src")
        if src and s["type"] == "photo" and s.get("move") != "detail":
            if src in seen and i - seen[src] > 1:
                bad.append(f"shot {i} at {s['start']:.0f}s shows {Path(src).name} again (first at shot {seen[src]})")
            seen.setdefault(src, i)
    for a, b in zip(shots, shots[1:]):
        if abs(a["end"] - b["start"]) > 0.05:
            bad.append(f"gap or overlap at {a['end']:.2f}s -> {b['start']:.2f}s")
    return bad


def stats(props: dict) -> dict:
    shots = props["shots"]
    marks = sorted({round(s["start"], 2) for s in shots} | {round(t, 2) for s in shots for t in beats_of(s)}
                   | {round(p["at"], 2) for p in props.get("pops") or []} | {round(k["at"], 2) for k in props.get("keys") or []})
    total = props["durationSec"]
    gaps = [b - a for a, b in zip(marks, marks[1:] + [total])]
    kinds: dict[str, int] = {}
    for s in shots:
        kinds[s["type"]] = kinds.get(s["type"], 0) + 1
    files = [s["src"] for s in shots if s["type"] in ("photo", "video") and s.get("src")]
    return {"shots": len(shots), "kinds": kinds, "visual_changes": len(marks), "average_seconds_between_changes": round(total / max(1, len(marks)), 2),
            "longest_without_change": round(max(gaps, default=0), 1), "distinct_pictures": len(set(files)), "picture_shots": len(files),
            "longest_hold": round(max((longest_hold(s) for s in shots), default=0), 1)}


def sheets(video: str, out_dir: str, every: float = 2.0, cols: int = 6, rows: int = 5, width: int = 400) -> list[Path]:
    """Contact sheets: one frame every `every` seconds, its time burned in, cols x rows a sheet."""
    od = Path(out_dir)
    od.mkdir(parents=True, exist_ok=True)
    h = int(width * 9 / 16)
    vf = (f"fps=1/{every},scale={width}:{h},drawtext=text='%{{pts\\:hms}}':x=6:y=6:fontsize=20:fontcolor=white:box=1:boxcolor=black@0.7,"
          f"tile={cols}x{rows}:padding=4:margin=4")
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", video, "-vf", vf, "-q:v", "4", str(od / "sheet-%02d.jpg")], check=True)
    return sorted(od.glob("sheet-*.jpg"))


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("cmd", choices=["table", "sheets", "check"])
    ap.add_argument("src")
    ap.add_argument("out", nargs="?", default="render/out/review")
    ap.add_argument("--every", type=float, default=2.0)
    a = ap.parse_args()
    if a.cmd == "sheets":
        print("\n".join(str(f) for f in sheets(a.src, a.out, a.every)))
        return
    props = json.loads(Path(a.src).read_text())
    if a.cmd == "table":
        print("\n".join(table(props)))
        print(json.dumps(stats(props), indent=2))
        return
    bad = check(props)
    print(json.dumps(stats(props), indent=2))
    print("\n".join(bad) if bad else "review: every rule holds")
    sys.exit(1 if bad else 0)


if __name__ == "__main__":
    main()
