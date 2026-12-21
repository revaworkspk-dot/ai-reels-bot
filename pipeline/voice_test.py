"""Voice tuning: reads the same lines with several model/setting presets so you can pick by ear.

Mode "voices" compares the channel's shortlisted narrators (profile.json -> voice_test: candidates, line, stability);
each library voice is first added to the account (free). Costs about one credit per character per voice."""
from __future__ import annotations

import os
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from pipeline import profile  # noqa: E402
from pipeline.elevenlabs_client import ElevenLabs, clean_for_tts  # noqa: E402

_VT = profile.load().get("voice_test") or {}

LINE = _VT.get("line") or (
    "[shocked] This AI learned to cheat… and nobody taught it how! "
    "Researchers gave it one goal: win the race. [whispers] Instead, it found a loophole. "
    "[excited] And farmed points. Forever."
)

CANDIDATES = _VT.get("candidates") or {  # ElevenLabs library voices shortlisted for the channel
    "1_Liam_viral": "VCgLBmBjldJmfphyB8sZ",
    "2_Haven_Sands": "x8xv0H8Ako6Iw3cKXLoC",
    "3_Titan": "dtSEyYGNJqjrtBArPCVZ",
    "4_Marcus": "y0s2ExEMuum3muUnA6Zd",
    "5_Liam_premade": "TX3LPaxmHKxFdv7VOQHJ",
}
STABILITY = _VT.get("stability", 0.0)  # eleven_v3: 0.0 Creative, 0.5 Natural, 1.0 Robust

PRESETS = {
    "A_natural_v2": dict(model_id="eleven_multilingual_v2", stability=0.55, similarity=0.8, style=0.0, speed=1.0),
    "B_steady_v2": dict(model_id="eleven_multilingual_v2", stability=0.75, similarity=0.9, style=0.0, speed=1.0),
    "C_energetic_v2": dict(model_id="eleven_multilingual_v2", stability=0.45, similarity=0.85, style=0.15, speed=1.05),
    "D_expressive_v3": dict(model_id="eleven_v3", stability=0.5, similarity=0.8, style=0.0, speed=1.0),
    "E_fast_turbo": dict(model_id="eleven_turbo_v2_5", stability=0.55, similarity=0.85, style=0.0, speed=1.0),
}


def ensure_voice(el: ElevenLabs, vid: str, name: str) -> None:
    """Library voices must be in the account before the API can speak with them (adding is free)."""
    try:
        el._req("GET", f"v1/voices/{vid}")
        return
    except Exception:  # noqa: BLE001 - not in the account yet
        pass
    for query in (name.split(" ")[0], name):
        found = el._req("GET", "v1/shared-voices", params={"search": query, "page_size": 100}).json().get("voices", [])
        match = next((v for v in found if v.get("voice_id") == vid), None)
        if match:
            el._req("POST", f"v1/voices/add/{match['public_owner_id']}/{vid}", json={"new_name": name})
            return
    raise RuntimeError(f"{vid} not found in the Voice Library search for '{name}'")


def compare_voices(el: ElevenLabs, text: str, out: Path) -> list[str]:
    rows = []
    for name, vid in CANDIDATES.items():
        try:
            ensure_voice(el, vid, name.split("_", 1)[-1].replace("_", " "))
            audio, words = el.tts_with_timestamps(text, vid, model_id="eleven_v3", stability=STABILITY)
            (out / f"{name}.mp3").write_bytes(audio)
            rows.append(f"| {name}.mp3 | `{vid}` | ✅ {words[-1].end:.1f}s |")
        except Exception as e:  # noqa: BLE001
            rows.append(f"| {name}.mp3 | `{vid}` | ❌ {str(e)[:120]} |")
    return rows


URDU_LINE = ("Islamabad ka naya Greater plan. Hukumat soch rahi hai ke capital ko 906 se 3,600 square kilometre tak "
             "barhaya jaye. Is mein Rawalpindi, Fateh Jang, Murree aur Haripur ke kuch hisse shamil hain.")


def urdu_test(el, voice: str, out: Path) -> int:
    """Voice a Roman Urdu line the way a reel will (Urdu-script text, language ur), save urdu.mp3 and post the link to the
    channel's Discord channel so the owner can listen on the phone."""
    import json
    from pipeline import urdu_voice as UV
    from pipeline.make_reel import VOICE_STYLES
    c = profile.load()
    line = os.environ.get("VOICE_TEST_LINE") or URDU_LINE
    audio, words, sent = UV.speak(el, line, voice, VOICE_STYLES["default"], c.get("pronunciation_ur"), language="ur")
    (out / "urdu.mp3").write_bytes(audio)
    (out / "urdu_words.json").write_text(json.dumps([w.__dict__ for w in words], ensure_ascii=False))
    timing = " · ".join(f"{w.text} {w.start:.1f}s" for w in words[:8])
    report = (f"## Urdu voice test - {c['name']}\n\nModel {c.get('tts_model')} · voice {voice} · {words[-1].end:.1f}s · "
              f"~{len(sent)} credits\n\nRoman (captions): _{line}_\n\nSent to the voice: {sent}\n\nCaption timing: {timing}\n")
    print(report)
    if os.environ.get("GITHUB_STEP_SUMMARY"):
        Path(os.environ["GITHUB_STEP_SUMMARY"]).write_text(report)
    if os.environ.get("DISCORD_BOT_TOKEN") and c.get("discord_channel_id"):
        import requests
        url = f"https://media.reva-works.com/voice-tests/{os.environ.get('RUN', '')}/urdu.mp3"
        msg = (f"🎙️ **Urdu voice test** ({c.get('voice_name', voice)}, {words[-1].end:.1f}s)\n_{line}_\n\n"
               f"Sent to the voice:\n{sent}\n\n{url}\nGood / wrong words? Reply in chat - fixes go into pronunciation_ur.")
        r = requests.post(f"https://discord.com/api/v10/channels/{c['discord_channel_id']}/messages",
                          headers={"Authorization": f"Bot {os.environ['DISCORD_BOT_TOKEN']}"},
                          json={"content": msg[:2000], "allowed_mentions": {"parse": []}}, timeout=20)
        print("discord", r.status_code)
    return 0


def languages_test(el, out: Path) -> int:
    """Corridor voices (owner, 21 Dec 2026): each language's line read by its candidates (profile voice_test.languages),
    on the channel's tts_model with that language code; a table in the run summary and the links in the channel's Discord."""
    c = profile.load()
    langs = {k: v for k, v in (_VT.get("languages") or {}).items() if k != "notes"}
    rows, links = [], []
    base = f"https://media.reva-works.com/voice-tests/{os.environ.get('RUN', '')}"
    for lang, spec in langs.items():
        line = clean_for_tts(spec["line"])
        for name, vid in spec["candidates"].items():
            try:
                ensure_voice(el, vid, name.split("_", 1)[-1].replace("_", " "))
                audio, words = el.tts_with_timestamps(line, vid, stability=STABILITY or 0.5, language=lang)
                (out / f"{name}.mp3").write_bytes(audio)
                rows.append(f"| {name}.mp3 | `{vid}` | {lang} | ✅ {words[-1].end:.1f}s · ~{len(line)} credits |")
                links.append(f"**{name}** ({words[-1].end:.1f}s): {base}/{name}.mp3")
            except Exception as e:  # noqa: BLE001 - report every voice
                rows.append(f"| {name}.mp3 | `{vid}` | {lang} | ❌ {str(e)[:120]} |")
    report = "\n".join([f"## Corridor voice test - {c['name']} (model {c.get('tts_model')})", "",
                        *[f"- {k}: _{v['line']}_" for k, v in langs.items()], "",
                        "| File | Voice ID | Language | Result |", "|---|---|---|---|", *rows]) + "\n"
    print(report)
    if os.environ.get("GITHUB_STEP_SUMMARY"):
        Path(os.environ["GITHUB_STEP_SUMMARY"]).write_text(report)
    if links and os.environ.get("DISCORD_BOT_TOKEN") and c.get("discord_channel_id"):
        import requests
        msg = ("🎙️ **Corridor voice test** - the Shortlist line in Russian and Mandarin. Pick one per language by ear:\n"
               + "\n".join(links))
        r = requests.post(f"https://discord.com/api/v10/channels/{c['discord_channel_id']}/messages",
                          headers={"Authorization": f"Bot {os.environ['DISCORD_BOT_TOKEN']}"},
                          json={"content": msg[:2000], "allowed_mentions": {"parse": []}}, timeout=20)
        print("discord", r.status_code)
    return 0 if links else 1


def main() -> int:
    el = ElevenLabs()
    voice = os.environ.get("ELEVENLABS_VOICE_ID", "")
    text = clean_for_tts(os.environ.get("VOICE_TEST_LINE") or LINE)
    out = Path("voice-test")
    out.mkdir(exist_ok=True)
    if os.environ.get("VOICE_TEST_MODE") == "reel":  # voice only: a past reel's script with the channel's CURRENT voice
        import json
        import subprocess
        from pipeline.make_reel import VOICE_STYLES
        script = json.loads(Path("resume/work/script.json").read_text())
        audio, words = el.tts_with_timestamps(clean_for_tts(script["narration"]), voice, **VOICE_STYLES["default"])
        (out / "reel_voice.mp3").write_bytes(audio)
        music = Path("resume/render/public/gen/music.mp3")
        note = ""
        import shutil
        if music.exists() and shutil.which("ffmpeg"):  # same bed as the voice preview: music looped under the voice, voice on top
            subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", str(out / "reel_voice.mp3"), "-stream_loop", "-1",
                            "-i", str(music), "-filter_complex",
                            "[1:a]volume=0.18[m];[0:a][m]amix=inputs=2:duration=first:normalize=0[a]", "-map", "[a]",
                            str(out / "reel_voice_music.mp3")], check=True)
            note = " + reel_voice_music.mp3"
        c = profile.load()
        report = (f"## Reel voice - {script.get('title', '')}\n\nModel {c.get('tts_model')} · settings {VOICE_STYLES['default']}"
                  f" · {words[-1].end:.1f}s\n\nFiles: reel_voice.mp3{note}\n")
        print(report)
        if os.environ.get("GITHUB_STEP_SUMMARY"):
            Path(os.environ["GITHUB_STEP_SUMMARY"]).write_text(report)
        return 0
    if os.environ.get("VOICE_TEST_MODE") == "urdu":  # decision 241: a Roman Urdu line through the Urdu-script voice step
        return urdu_test(el, voice, out)
    if os.environ.get("VOICE_TEST_MODE") == "languages":  # corridor voices: each language's line by its candidates
        return languages_test(el, out)
    if os.environ.get("VOICE_TEST_MODE") == "tones":  # same voice, different delivery (tags, speed, stability)
        tones = {k: v for k, v in (_VT.get("tones") or {}).items() if k != "notes"}
        rows = []
        import pipeline.elevenlabs_client as _ec
        base_pron = dict(_ec._PRON)
        for name, t in tones.items():
            _ec._PRON = {**base_pron, **(t.get("pronunciation") or {})}  # e.g. {"spell_join": " "} to test acronyms
            try:
                audio, words = el.tts_with_timestamps(clean_for_tts(t["line"]), voice, model_id=t.get("model", ""),
                                                      stability=t.get("stability", 0.5), speed=t.get("speed", 1.0),
                                                      similarity=t.get("similarity", 0.8))
                (out / f"{name}.mp3").write_bytes(audio)
                rows.append(f"| {name}.mp3 | {t.get('model') or 'channel model'} · speed {t.get('speed', 1.0)} · stability {t.get('stability', 0.5)} | ✅ {words[-1].end:.1f}s |")
            except Exception as e:  # noqa: BLE001
                rows.append(f"| {name}.mp3 | - | ❌ {str(e)[:120]} |")
        report = "\n".join([f"## Tone test - {profile.load()['name']} (voice {voice})", "", "| File | Settings | Result |",
                            "|---|---|---|", *rows]) + "\n"
        print(report)
        if os.environ.get("GITHUB_STEP_SUMMARY"):
            Path(os.environ["GITHUB_STEP_SUMMARY"]).write_text(report)
        return 0
    if os.environ.get("VOICE_TEST_MODE") == "voices":
        rows = compare_voices(el, text, out)
        report = "\n".join([f"## Voice comparison - {profile.load()['name']} (eleven_v3, stability {STABILITY})", "", f"Line: _{text}_", "",
                             "| File | Voice ID | Result |", "|---|---|---|", *rows]) + "\n"
        print(report)
        if os.environ.get("GITHUB_STEP_SUMMARY"):
            Path(os.environ["GITHUB_STEP_SUMMARY"]).write_text(report)
        return 0
    lines = ["## Voice test", "", f"Line: _{text}_", "", "| File | Model | Settings | Result |", "|---|---|---|---|"]
    for name, p in PRESETS.items():
        try:
            audio, words = el.tts_with_timestamps(text, voice, **p)
            (out / f"{name}.mp3").write_bytes(audio)
            res = f"✅ {words[-1].end:.1f}s"
        except Exception as e:  # noqa: BLE001 - report every preset
            res = f"❌ {str(e)[:120]}"
        settings = ", ".join(f"{k}={v}" for k, v in p.items() if k != "model_id")
        lines.append(f"| {name}.mp3 | {p['model_id']} | {settings} | {res} |")
    report = "\n".join(lines) + "\n"
    print(report)
    if os.environ.get("GITHUB_STEP_SUMMARY"):
        Path(os.environ["GITHUB_STEP_SUMMARY"]).write_text(report)
    return 0


if __name__ == "__main__":
    sys.exit(main())
