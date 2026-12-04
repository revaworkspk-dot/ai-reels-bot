"""Search a channel's reusable asset library before generating anything new.

Index: brand/<channel>/library/index.json (files live in R2 under library/<channel>/).
  python pipeline/library.py find mirror man          # best matches first
  python pipeline/library.py find shadow --kind image
  python pipeline/library.py list --kind sfx
"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def load(channel: str = "mindonion") -> dict:
    return json.loads((ROOT / "brand" / channel / "library" / "index.json").read_text())


def score(asset: dict, words: list[str]) -> int:
    tags = {t.lower() for t in asset.get("tags", [])}
    text = " ".join([asset.get("id", ""), asset.get("desc", ""), asset.get("character", "")]).lower()
    return sum(3 if w in tags else 1 if w in text else 0 for w in words)


def find(words: list[str], channel: str = "mindonion", kind: str | None = None, limit: int = 10) -> list[dict]:
    words = [w.lower() for w in words]
    hits = [(score(a, words), a) for a in load(channel)["assets"] if not kind or a["kind"] == kind]
    hits = [h for h in hits if h[0] > 0]
    hits.sort(key=lambda h: -h[0])
    return [a for _, a in hits[:limit]]


def main(argv: list[str] | None = None) -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("cmd", choices=["find", "list"])
    ap.add_argument("words", nargs="*")
    ap.add_argument("--channel", default="mindonion")
    ap.add_argument("--kind")
    a = ap.parse_args(argv)
    rows = find(a.words, a.channel, a.kind, 25) if a.cmd == "find" else \
        [x for x in load(a.channel)["assets"] if not a.kind or x["kind"] == a.kind]
    for r in rows:
        print(f"{r['kind']:9} {r['url']}\n          {r['desc']}  [{', '.join(r.get('tags', []))}]")


if __name__ == "__main__":
    main(sys.argv[1:])
