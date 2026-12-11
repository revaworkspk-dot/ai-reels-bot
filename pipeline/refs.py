"""Reference pictures for AI shots (owner, 11 Dec, decision 172). The image model draws FROM a picture we give it:

- same person: the first AI picture of a person in a reel becomes the reference for every later AI picture with a
  person, so the reel shows one face, not a new stranger each time;
- real place: when a Library photo (`lib-<id>`, rights checked, decision 138) shows the place the line is about, the AI
  scene is made AT that place (Claude checks the photo fits the line first - free);
- document as a photo: our drawn UAE paper (render/src/components/Documents.tsx, decision 171) is rendered and photographed
  on a desk, so its text stays exact (profile flag `document_photo`, off until the owner approves).

Free to decide; the picture itself costs what any AI picture costs.
"""
from __future__ import annotations

import json
import os
import re
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PERSON = re.compile(r"\b(man|woman|men|women|person|people|businessman|businesswoman|entrepreneur|founder|owner|investor|client|"
                    r"partner|expat|buyer|tenant|he|she|his|her|family|couple|manager|employee|worker|professional)\b", re.I)
NOT_SAME = re.compile(r"\b(crowd|officials?|staff|team|employees|different (man|woman|person|people|couple|family|men|women))\b", re.I)

SAME_PERSON = (" Use the person in the reference image: the same face, age, skin tone, hair and build (clothes may change"
               " to suit the scene). Do not copy the reference's background.")
AT_PLACE = (" The reference image is a real photograph of the place: set the scene there, keeping the real building and"
            " surroundings recognisable and unchanged; add only what the prompt describes.")
DOC_PHOTO = ("A realistic editorial photograph of this exact paper document lying on a desk in a modern Dubai office,"
             " natural window light, shallow depth of field, slight angle. Keep every word, number, table line, stamp and the"
             " layout of the reference exactly as they are; do not add, remove or retype any text.")


class Reel:
    """Remembers the reel's person picture; hands out references per shot."""

    def __init__(self):
        self.person: Path | None = None

    def for_shot(self, prompt: str, line: str, out_dir: Path) -> tuple[list[Path], str]:
        """(refs, extra prompt words) for one AI shot."""
        refs, extra = [], ""
        place = library_place(line or prompt, out_dir)
        if place:
            refs.append(place)
            extra += AT_PLACE
        if self.person and PERSON.search(prompt) and not NOT_SAME.search(prompt):
            refs.append(self.person)
            extra += SAME_PERSON
        return refs, extra

    def made(self, prompt: str, path: Path) -> None:
        if self.person is None and PERSON.search(prompt) and not NOT_SAME.search(prompt) and Path(path).exists():
            self.person = Path(path)
            print(f"reference person: {Path(path).name}")


def library_place(text: str, out_dir: Path) -> Path | None:
    """A Library photo of the place this line names, checked by Claude; None if nothing fits."""
    from pipeline import shared_library as SL
    hits = [a for a in SL.find("photo", text, limit=4) if str(a.get("id", "")).startswith("lib-")]
    for a in hits:
        p = SL.fetch(a, out_dir / f"ref-{a['id']}")
        if not p:
            continue
        try:
            from pipeline import vision
            ok, what = vision.check_reuse(p, text, a.get("text", ""))
        except Exception as e:  # noqa: BLE001 - no check, no reference
            print(f"place reference check unavailable: {str(e)[:100]}")
            return None
        print(f"place reference {a['id']} for '{text[:50]}': {'yes' if ok else 'no'} - {what}")
        if ok:
            return p
    return None


def paper_still(shot: dict, out: Path) -> Path | None:
    """Our drawn paper (stamp landed) as a PNG, rendered by Remotion's Paper composition."""
    jobs = out.with_suffix(".json")
    jobs.write_text(json.dumps([{"props": {"shot": shot}, "frame": 0, "out": str(out.with_suffix(".png").resolve()), "scale": 1,
                                 "composition": "Paper"}]))
    env = {**os.environ}
    r = subprocess.run(["node", "scripts/stills.mjs", str(jobs.resolve())], cwd=ROOT / "render", env=env, capture_output=True, text=True, timeout=600)
    png = out.with_suffix(".png")
    if r.returncode or not png.exists():
        print(f"paper still failed: {(r.stderr or r.stdout)[-300:]}")
        return None
    return png


def document_photo(el, shot: dict, out: Path) -> dict | None:
    """A document shot as a photograph of our drawn paper. Returns {"src", "credits"} or None (then it stays drawn)."""
    from pipeline.elevenlabs_client import IMAGE_CREDITS
    paper = paper_still(shot, out.with_name(out.name + "-paper"))
    if not paper:
        return None
    data, mime = el.image(DOC_PHOTO, refs=[paper])
    dst = out.with_suffix(".png" if "png" in mime else ".jpg")
    dst.write_bytes(data)
    return {"src": dst.name, "credits": IMAGE_CREDITS, "paper": paper.name}


def shot_from_beat(b: dict) -> dict:
    """The renderer's document props from a script beat (same mapping as build_edl.graphic)."""
    shot = {"type": "document", "start": 0, "end": 1, "docTitle": b.get("doc_title") or "Approval",
            "docSeed": os.environ.get("GITHUB_RUN_ID", "local")}
    for k, v in (("stamp", "stamp"), ("seal", "seal"), ("doc_kind", "docKind"), ("doc_body", "docBody"), ("doc_fields", "docFields"),
                 ("headline", "title"), ("kicker", "kicker")):
        if b.get(k):
            shot[v] = b[k]
    return shot
