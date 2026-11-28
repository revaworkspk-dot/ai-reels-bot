"""Minimal ElevenLabs REST client for the reels pipeline (voice, SFX, music, image, video).

Auth: env ELEVENLABS_API_KEY. Every generation spends credits on the user's account.
"""
from __future__ import annotations

import base64
import re
import os
import time
from dataclasses import dataclass

import requests

BASE = "https://api.elevenlabs.io"

# Non-secret channel settings (voice, model) live in config/channel.json and override GitHub variables.
_CFG = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "config", "channel.json")
if os.path.exists(_CFG):
    import json as _json
    with open(_CFG) as _f:
        _c = _json.load(_f)
    if _c.get("voice_id"):
        os.environ["ELEVENLABS_VOICE_ID"] = _c["voice_id"]
    if _c.get("tts_model"):
        os.environ["ELEVENLABS_TTS_MODEL"] = _c["tts_model"]


class ElevenLabsError(RuntimeError):
    pass


@dataclass
class TimedWord:
    text: str
    start: float
    end: float


class ElevenLabs:
    def __init__(self, api_key: str | None = None, timeout: int = 120):
        self.key = api_key or os.environ.get("ELEVENLABS_API_KEY", "")
        if not self.key:
            raise ElevenLabsError("ELEVENLABS_API_KEY is not set")
        self.timeout = timeout
        self.s = requests.Session()
        self.s.headers["xi-api-key"] = self.key

    # ---------- low level ----------
    def _req(self, method: str, path: str, **kw) -> requests.Response:
        # Retry rate limits / transient errors with back-off. Generation POSTs are only retried on 429
        # (request rejected before any work started), never on 5xx, so we can't be charged twice.
        is_gen = method == "POST"
        for attempt in range(6):
            r = self.s.request(method, f"{BASE}/{path.lstrip('/')}", timeout=self.timeout, **kw)
            retry = r.status_code == 429 or (not is_gen and r.status_code >= 500)
            if not retry or attempt == 5:
                break
            wait = float(r.headers.get("retry-after") or 0) or min(60, 4 * 2 ** attempt)
            print(f"ElevenLabs {r.status_code} on {path}, retrying in {wait:.0f}s")
            time.sleep(wait)
        if r.status_code >= 400:
            raise ElevenLabsError(f"{method} {path} -> {r.status_code}: {r.text[:500]}")
        return r

    # ---------- account ----------
    def subscription(self) -> dict:
        return self._req("GET", "v1/user/subscription").json()

    def voices(self) -> list[dict]:
        return self._req("GET", "v2/voices", params={"page_size": 100}).json().get("voices", [])

    # ---------- voice ----------
    def tts_with_timestamps(
        self,
        text: str,
        voice_id: str,
        model_id: str = "eleven_v3",  # chosen by ear in the voice test (preset D)
        stability: float = 0.5,  # v3 "Natural"
        similarity: float = 0.8,
        style: float = 0.0,
        speed: float = 1.0,
    ) -> tuple[bytes, list[TimedWord]]:
        """Returns (mp3 bytes, word timings). Word timings come from the character alignment."""
        body = {
            "text": text,
            "model_id": model_id,
            "voice_settings": {
                "stability": stability,
                "similarity_boost": similarity,
                "style": style,
                "use_speaker_boost": True,
                "speed": speed,
            },
        }
        r = self._req(
            "POST",
            f"v1/text-to-speech/{voice_id}/with-timestamps",
            params={"output_format": "mp3_44100_128"},
            json=body,
        ).json()
        audio = base64.b64decode(r["audio_base64"])
        al = r.get("alignment") or r.get("normalized_alignment")
        if not al:
            raise ElevenLabsError("TTS response had no alignment")
        return audio, words_from_alignment(
            al["characters"], al["character_start_times_seconds"], al["character_end_times_seconds"]
        )

    # ---------- sound ----------
    def sound_effect(self, text: str, duration_seconds: float | None = None, prompt_influence: float = 0.5) -> bytes:
        body: dict = {"text": text, "prompt_influence": prompt_influence}
        if duration_seconds:
            body["duration_seconds"] = duration_seconds
        return self._req("POST", "v1/sound-generation", params={"output_format": "mp3_44100_128"}, json=body).content

    def music_plan(self, plan: dict) -> bytes:
        """Compose music from a section plan (exact section durations, local styles per section)."""
        body = {"composition_plan": plan, "respect_sections_durations": True}
        return self._req("POST", "v1/music", params={"output_format": "mp3_44100_128"}, json=body).content

    def music(self, prompt: str, length_ms: int = 45000, instrumental: bool = True) -> bytes:
        body = {"prompt": prompt, "music_length_ms": length_ms, "force_instrumental": instrumental}
        return self._req("POST", "v1/music", params={"output_format": "mp3_44100_128"}, json=body).content

    # ---------- image / video (async "flows" API, Pro plan or above) ----------
    def _generate_media(self, kind: str, body: dict, poll_every: float, max_wait: float) -> tuple[bytes, str]:
        created = self._req("POST", f"v1/flows/{kind}", json=body).json()
        gid = created["id"]
        deadline = time.time() + max_wait
        while True:
            g = self._req("GET", f"v1/flows/{kind}/{gid}").json()
            status = g.get("status")
            if status == "completed":
                data = requests.get(g["content_url"], timeout=self.timeout).content
                return data, g.get("content_mime_type", "")
            if status == "failed":
                raise ElevenLabsError(f"{kind} generation failed: {g.get('failure_reason')} {g.get('error_message')}")
            if time.time() > deadline:
                raise ElevenLabsError(f"{kind} generation {gid} timed out (last status {status})")
            time.sleep(poll_every)

    def image(self, prompt: str, model_id: str = "gemini-3.1-flash-image", aspect_ratio: str = "9:16", **extra) -> tuple[bytes, str]:
        body = {"model_id": model_id, "prompt": prompt, "aspect_ratio": aspect_ratio, **extra}
        return self._generate_media("image", body, poll_every=3, max_wait=300)

    def video(
        self,
        prompt: str,
        model_id: str = "veo-3.1-fast-generate-001",
        aspect_ratio: str = "9:16",
        duration_secs: int = 4,
        resolution: str = "720p",
        generate_audio: bool = False,
        **extra,
    ) -> tuple[bytes, str]:
        body = {
            "model_id": model_id,
            "prompt": prompt,
            "aspect_ratio": aspect_ratio,
            "duration_secs": duration_secs,
            "resolution": resolution,
            "generate_audio": generate_audio,
            **extra,
        }
        return self._generate_media("video", body, poll_every=8, max_wait=900)


ACRONYMS = {"AI", "AGI", "GPU", "GPUS", "CEO", "API", "LLM", "LLMS", "US", "UK", "EU", "OK", "NASA", "IBM", "TV"}


def clean_for_tts(text: str) -> str:
    """Normalise script text so the voice reads it naturally (no shouted ALL-CAPS words, no markup)."""
    text = text.replace("*", "")
    def fix(m: re.Match) -> str:
        w = m.group(0)
        return w if w.upper() in ACRONYMS or len(w) <= 1 else w.lower()
    text = re.sub(r"\b[A-Z]{2,}\b", fix, text)
    # capitalise sentence starts again after lower-casing
    text = re.sub(r"(^|[.!?]\s+)([a-z])", lambda m: m.group(1) + m.group(2).upper(), text)
    return re.sub(r"\s+", " ", text).strip()


def words_from_alignment(chars: list[str], starts: list[float], ends: list[float]) -> list[TimedWord]:
    """Group per-character timings into whitespace-separated words."""
    words: list[TimedWord] = []
    buf, ws, we = "", None, None
    for c, s, e in zip(chars, starts, ends):
        if c.isspace():
            if buf:
                words.append(TimedWord(buf, ws, we))
            buf, ws, we = "", None, None
            continue
        if ws is None:
            ws = s
        buf += c
        we = e
    if buf:
        words.append(TimedWord(buf, ws, we))
    return words
