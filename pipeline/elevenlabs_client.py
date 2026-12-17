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

# Non-secret channel settings (voice, model) live in channels/<id>/profile.json and override GitHub variables.
_MODEL = ""  # channel TTS model (profile.json -> tts_model); empty = eleven_v3
_TAGMAP: dict = {}  # channel voice-tag swaps (profile.json -> voice_tag_map), e.g. older scripts' [excited] -> [confident]
_PRON: dict = {}  # channel pronunciation rules (profile.json -> pronunciation), applied to every TTS call
IMAGE_MODEL = "gemini-3.1-flash-image"  # channel image model (profile.json -> image_model)
IMAGE_MODEL_FIRST = ""  # a model the owner prefers but the API may not offer yet (profile.json -> image_model_first): tried
# once per run; a refusal (422, not charged) switches the run to IMAGE_MODEL
IMAGE_CREDITS = 330  # what one picture costs on that model (profile.json -> image_credits), for the credit summary
try:
    from pipeline import profile as _profile
    _c = _profile.load()
    _PRON = _c.get("pronunciation") or {}
    _TAGMAP = {k.lower(): v for k, v in (_c.get("voice_tag_map") or {}).items()}
    IMAGE_MODEL = _c.get("image_model") or IMAGE_MODEL
    IMAGE_MODEL_FIRST = str(_c.get("image_model_first") or "")
    IMAGE_CREDITS = int(_c.get("image_credits") or IMAGE_CREDITS)
    if _c.get("voice_id"):
        os.environ["ELEVENLABS_VOICE_ID"] = _c["voice_id"]
    if _c.get("tts_model"):
        _MODEL = _c["tts_model"]
        os.environ["ELEVENLABS_TTS_MODEL"] = _c["tts_model"]
except ImportError:  # used standalone (no pipeline package on the path): keep the environment's values
    pass


def ref_image(path, max_side: int = 1600) -> dict:
    """A picture as an inline reference for the image API: JPEG, at most 1600 px on the long side."""
    import base64
    import io
    from PIL import Image, ImageOps
    im = ImageOps.exif_transpose(Image.open(path)).convert("RGB")
    im.thumbnail((max_side, max_side))
    buf = io.BytesIO()
    im.save(buf, "JPEG", quality=90)
    return {"type": "inline_base64", "content_base64": base64.b64encode(buf.getvalue()).decode(), "mime_type": "image/jpeg"}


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
        model_id: str = "",  # "" = the channel's tts_model, else eleven_v3 (chosen by ear in the voice test, preset D)
        stability: float = 0.5,  # v3 "Natural"
        similarity: float = 0.8,
        style: float = 0.0,
        speed: float = 1.0,
        language: str = "",  # ISO 639-1 code sent as language_code (e.g. "ur" for the Urdu-script voice text); "" = auto
    ) -> tuple[bytes, list[TimedWord]]:
        """Returns (mp3 bytes, word timings). Word timings come from the character alignment.
        The channel's pronunciation rules are applied to the text sent; the returned words show the written form."""
        if _TAGMAP:
            text = re.sub(r"\[([a-z ]+)\]", lambda m: f"[{_TAGMAP.get(m.group(1).strip().lower(), m.group(1))}]", text, flags=re.I)
        text, back = speakable(text)
        body = {
            "text": text,
            "model_id": model_id or _MODEL or "eleven_v3",
            "voice_settings": {
                "stability": stability,
                "similarity_boost": similarity,
                "style": style,
                "use_speaker_boost": True,
                "speed": speed,
            },
        }
        if language:
            body["language_code"] = language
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
        return audio, restore_written(words_from_alignment(
            al["characters"], al["character_start_times_seconds"], al["character_end_times_seconds"]
        ), back)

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

    def image(self, prompt: str, model_id: str | None = None, aspect_ratio: str = "9:16", refs: list | None = None,
              **extra) -> tuple[bytes, str]:
        """refs: reference pictures (paths) the model edits or draws from - a real place, the reel's person, our drawn paper
        (decision 172). Sent inline (type inline_base64); gemini-3.1-flash-image takes up to 14."""
        global IMAGE_MODEL_FIRST
        body = {"model_id": model_id or IMAGE_MODEL, "prompt": prompt, "aspect_ratio": aspect_ratio, **extra}
        if refs:
            body["images"] = [ref_image(p) for p in refs[:5]]
        if not model_id and IMAGE_MODEL_FIRST:  # the preferred model, as soon as the API offers it (decision 201)
            try:
                return self._generate_media("image", {**body, "model_id": IMAGE_MODEL_FIRST}, poll_every=3, max_wait=300)
            except ElevenLabsError as e:
                if "union_tag_invalid" not in str(e):  # only "no such model"; a blocked or failed picture is not retried
                    raise
                print(f"image model {IMAGE_MODEL_FIRST} is not offered by the API yet - using {IMAGE_MODEL} for this run")
                IMAGE_MODEL_FIRST = ""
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
        keep = set(_PRON.get("spell") or []) | set(_PRON.get("spell_exact") or [])  # "words" ones are spoken as words: lowered
        # the channel's own acronyms stay as written so `speakable` can spell them (Central Asia reel, 12 Dec: "IT Park"
        # was lowered to "it Park" - spoken as the word "it" and shown small in the captions)
        return w if w.upper() in ACRONYMS or w in keep or len(w) <= 1 else w.lower()
    text = re.sub(r"\b[A-Z]{2,}\b", fix, text)
    # "US" right after a verb is the pronoun, not the country: "DM US", "FOLLOW US", "JOIN US" -> "us"
    text = re.sub(r"\b(dm|message|email|call|contact|join|follow|tell|ask|with|for|to|from|send|book|visit|help|show)\s+US\b",
                  lambda m: m.group(1) + " us", text, flags=re.I)
    # capitalise sentence starts again after lower-casing
    text = re.sub(r"(^|[.!?]\s+)([a-z])", lambda m: m.group(1) + m.group(2).upper(), text)
    return re.sub(r"\s+", " ", text).strip()


def speakable(text: str, rules: dict | None = None) -> tuple[str, dict[str, str]]:
    """Apply the channel's pronunciation rules (profile.json -> pronunciation) to the text sent to the voice.
      spell: acronyms read letter by letter ("DIFC" -> "D-I-F-C"; a plural s is kept: "SMEs" -> "S-M-Es")
      spell_exact: the same, but only in capitals - for acronyms that are also words ("IT Park", never "it")
      words: acronyms read as a word ("RAKEZ") - only their on-screen spelling is restored
      say:   [{"pattern", "replace"}] regex rewrites that keep the word count ("AED 12,500" -> "12,500 dirhams")
    Returns (text to speak, {spoken form lower-case: written form}) so captions show the written form.
    Word counts never change, so beats and captions stay aligned with the narration."""
    rules = _PRON if rules is None else rules
    back: dict[str, str] = {}
    for r in rules.get("say") or []:
        def sub(m: re.Match, r=r) -> str:
            new = m.expand(r["replace"])
            return new if len(new.split()) == len(m.group(0).split()) else m.group(0)  # never shift the timings
        text = re.sub(r["pattern"], sub, text, flags=re.I)
    exact = set(rules.get("spell_exact") or [])  # acronyms that are also English words ("IT" / "it"): capitals only
    for acro in sorted(set(rules.get("spell") or []) | exact, key=len, reverse=True):  # "FZ-LLC" before "LLC"
        def spell(m: re.Match, acro=acro) -> str:
            # spell_join "-" (default) or " " - spaces sound more natural on eleven_v4 ("A D G M"); captions are merged
            # back to "ADGM" by restore_written
            spoken = rules.get("spell_join", "-").join(re.sub(r"\W", "", acro.upper())) + m.group(1)
            back[spoken.lower()] = acro + m.group(1)
            return spoken
        text = re.sub(rf"\b{re.escape(acro)}(s?)\b", spell, text, flags=0 if acro in exact else re.I)
    for acro in rules.get("words") or []:
        back[acro.lower()] = acro
    return text, back


def restore_written(words: list["TimedWord"], back: dict[str, str]) -> list["TimedWord"]:
    """Put the written form back into the word timings (captions show "DIFC", not "D-I-F-C" or "difc")."""
    if not back:
        return words
    spaced = {k: v for k, v in back.items() if " " in k}
    if spaced:  # "A D G M" came back as 4 words: merge them into one timed word "ADGM"
        merged, i = [], 0
        while i < len(words):
            hit = None
            for key, val in sorted(spaced.items(), key=lambda kv: -len(kv[0])):
                n = len(key.split())
                parts = [re.sub(r"\W", "", w.text).lower() for w in words[i:i + n]]
                if " ".join(parts) == key:
                    trail = re.match(r"^.*?(\W*)$", words[i + n - 1].text).group(1)
                    lead = re.match(r"^(\W*)", words[i].text).group(1)
                    hit = (TimedWord(lead + val + trail, words[i].start, words[i + n - 1].end), n)
                    break
            if hit:
                merged.append(hit[0])
                i += hit[1]
            else:
                merged.append(words[i])
                i += 1
        words = merged
    out = []
    for w in words:
        m = re.match(r"^(\W*)(.*?)(\W*)$", w.text)
        lead, core, trail = m.groups()
        out.append(TimedWord(lead + back[core.lower()] + trail, w.start, w.end) if core.lower() in back else w)
    return out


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
