"""Owner, 18 Dec: a channel may set its own narration length (profile narration_words); AI keeps 70-105."""
from __future__ import annotations

import json
import os
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
RUN = """
import json
from pipeline import script_engine as se
words = " ".join(["lafz"] * 140) + "."
s = {"narration": "Islamabad ka naya plan. " + words, "beats": [{"text": "Islamabad ka naya plan.", "shot": "hook"},
     {"text": words, "shot": "photo", "real": True}]}
print(json.dumps([p for p in se.validate(s) if "spoken words" in p]))
"""


def length_problems(channel: str) -> list[str]:
    out = subprocess.run([sys.executable, "-c", RUN], cwd=ROOT, capture_output=True, text=True,
                         env={**os.environ, "CHANNEL": channel}, check=True).stdout
    return json.loads(out.strip().splitlines()[-1])


def test_brickandmortar_allows_long_reels():
    assert length_problems("brickandmortarglobal") == []


def test_ai_keeps_its_limit():
    assert any("max 105" in p for p in length_problems("ai"))
