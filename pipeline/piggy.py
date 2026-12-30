"""Piggy Check (owner, 29 Dec 2026): the silent money format, made into a postable reel.

python -m pipeline.piggy build <props.json>
  composed music (ElevenLabs, per reel) + coin / whoosh / ending sounds laid on the animation's own timeline,
  renders render/ composition PiggyCheck with these props, adds the sound, a cover frame and a script.json that
  pipeline/publish.py reads (title, caption_full, hashtags, duration). Output in work/piggy/.
Nothing is published here: the workflow uploads to R2 reels/<channel>/<run>/ and posts the link to the channel's Discord;
publish.yml then posts it like any reel.
"""
from __future__ import annotations

import json
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
from pipeline import profile  # noqa: E402

WORK = ROOT / "work" / "piggy"
INTRO, PAY, STEP, OUTRO = 1.0, 2.6, 2.3, 5.0   # keep in step with render/src/PiggyReel.tsx
EMOJI = {"key": "🏠", "school": "🎒", "car": "🚗", "food": "🛒", "bill": "💡", "card": "🩺", "receipt": "🧾", "bag": "🛍️"}


def timeline(p: dict) -> dict:
    n = len(p["costs"])
    end = INTRO + PAY + n * STEP
    return {"pay": INTRO, "costs": [INTRO + PAY + i * STEP for i in range(n)], "end": end, "total": end + OUTRO}


def money(cur: str, n: float) -> str:
    s = f"{round(abs(n)):,}"
    return f"{cur}{s}" if len(cur) == 1 or cur[-1] in "$£€" else f"{cur} {s}"


def caption(p: dict, prof: dict) -> tuple[str, str, list[str]]:
    cur, total = p["currency"], p["total"]
    kept = total - sum(c["a"] for c in p["costs"])
    per = p.get("per", "fils of every dirham")
    title = p.get("postTitle") or p["title"].replace("\n", " ")
    lines = [f"{title} 💰", "", p.get("intro", "Where a typical month goes:")]
    for c in p["costs"]:
        lines.append(f"{EMOJI.get(c.get('icon'), '•')} {c['k']}: {money(cur, c['a'])}")
    n = round(abs(kept) / total * 100)
    one = {"paisas": "paisa", "cents": "cent", "halalas": "halala", "pence": "penny"}
    w, _, rest = per.partition(" ")
    per_n = f"{one[w]} {rest}" if n == 1 and w in one else per
    lines.append(f"💰 {'Saved' if kept > 0 else 'Short'}: {money(cur, kept)} ({n} {per_n})")
    lines += ["", p.get("passLine") if kept > 0 else p.get("failLine", ""), p.get("captionNote", ""),
              "", p.get("question", "Would your wallet smile? Tell us your city and salary in the comments, and send this to "
                                    "someone planning a move."), ""]
    cap = prof.get("caption") or {}
    rot = cap.get("cta_rotation") or []
    if rot:
        lines.append(rot[0])
    if cap.get("footer"):
        lines += ["", cap["footer"]]
    tags = p.get("hashtags") or ["#WalletCheck", "#Dubai", "#UAE", "#CostOfLiving", "#Budget", "#Shortlist"]
    text = "\n".join(l for l in lines if l is not None).strip()
    text = "\n".join(x for i, x in enumerate(text.split("\n")) if not (x == "" and i and text.split("\n")[i - 1] == ""))
    return title, f"{text}\n\n{' '.join(tags)}", tags


def sounds(p: dict, tl: dict) -> Path | None:
    """Composed music + effects on the animation's timeline. Returns the mixed audio or None (then the reel is silent)."""
    from pipeline.elevenlabs_client import ElevenLabs
    el = ElevenLabs()
    kept = p["total"] - sum(c["a"] for c in p["costs"])
    scraped = 0 < kept < 0.1 * p["total"]  # the 'just scraped by' wallet, same rule as render/src/PiggyReel.tsx
    total = tl["total"]
    mood = p.get("music") or (
        "Playful, bright and satisfying instrumental for a money explainer short: pizzicato strings, marimba, glockenspiel, "
        "soft claps and a warm bouncy bass, a catchy hook from the very first second, light and curious, a small lift every "
        "few seconds, " + ("a hesitant, slightly nervous ending in the last five seconds, unresolved, with a small comic pause" if scraped else
                           "a happy, sparkling rise in the last five seconds ending on a clean final hit" if kept > 0 else
                           "slowing and deflating in the last five seconds, ending on a soft sad note") + ". No vocals.")
    music = WORK / "music.mp3"
    music.write_bytes(el.music(mood, length_ms=int((total + 1) * 1000)))
    fx = {
        "pour": ("a cascade of gold coins dropping one after another into a leather wallet, crisp satisfying clinks", 2.2),
        "clink": ("three small coins clinking out of a leather wallet, bright and crisp", 1.0),
        "whoosh": ("a soft quick whoosh of an object sliding past the camera", 0.6),
        "end": (("a short nervous comic gulp and a single small coin wobbling to a stop", 2.0) if scraped else
                ("a magical sparkling success chime with a soft coin jingle", 2.5) if kept > 0 else
                ("a gentle comic sad trombone wah wah", 2.5)),
    }
    files = {}
    for k, (text, secs) in fx.items():
        out = WORK / f"sfx-{k}.mp3"
        try:
            out.write_bytes(el.sound_effect(text, duration_seconds=secs))
            files[k] = out
        except Exception as e:  # noqa: BLE001 - a missing effect leaves the music and other effects
            print(f"sound {k} failed: {e}")
    cues = [("pour", tl["pay"] + 0.2, 0.9)]
    for t in tl["costs"]:
        cues += [("whoosh", t + 0.02, 0.6), ("clink", t + 0.45, 0.8), ("whoosh", t + 1.85, 0.35)]
    cues.append(("end", tl["end"] + 0.1, 0.9))
    inputs, chains, k = ["-i", str(music)], ["[0:a]volume=0.55,afade=t=out:st=%.2f:d=1.5[m]" % (total - 1.6)], 1
    labels = ["[m]"]
    for name, at, vol in cues:
        if name not in files:
            continue
        inputs += ["-i", str(files[name])]
        ms = int(at * 1000)
        chains.append(f"[{k}:a]volume={vol},adelay={ms}|{ms}[s{k}]")
        labels.append(f"[s{k}]")
        k += 1
    mix = WORK / "audio.m4a"
    chains.append("".join(labels) + f"amix=inputs={len(labels)}:normalize=0,atrim=0:{total:.2f},alimiter=limit=0.95[o]")
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", *inputs, "-filter_complex", ";".join(chains), "-map", "[o]",
                    "-c:a", "aac", "-b:a", "192k", str(mix)], check=True)
    return mix


def skyline(p: dict) -> None:
    """A faint AI-drawn silhouette of the city (owner, 29 Dec): people see the place at a glance. Light grey on white,
    laid over the marble with multiply in the renderer."""
    if p.get("skyline") or not (p.get("skyline_landmarks") or p.get("skyline_from")):
        return
    data = None
    if p.get("skyline_from"):  # an earlier drawing the owner has seen
        import requests
        r = requests.get(p["skyline_from"], timeout=60)
        data = r.content if r.ok else None
    if data is None:
        data = draw_skyline(p)
    if data is None:
        return
    out = ROOT / "render" / "public" / "gen" / "piggy" / "skyline.png"
    out.parent.mkdir(parents=True, exist_ok=True)
    (WORK / "skyline.png").write_bytes(data)
    ink(data, out)
    p["skyline"] = "gen/piggy/skyline.png"
    print("skyline: ready")


def ink(data: bytes, out: Path, colour=(28, 36, 52)) -> None:
    """Grey-on-white drawing -> the brand ink with transparency (the darker the grey, the more solid)."""
    import io
    from PIL import Image, ImageOps
    g = ImageOps.grayscale(Image.open(io.BytesIO(data)))
    im = Image.new("RGBA", g.size, colour + (0,))
    im.putalpha(g.point(lambda v: max(0, min(255, int((250 - v) * 255 / 80)))))
    im.save(out)


def draw_skyline(p: dict) -> bytes | None:
    from pipeline.elevenlabs_client import ElevenLabs
    prompt = (f"A minimal flat silhouette of the {p['city']} skyline as one continuous panorama: {p['skyline_landmarks']}. "
              "Single solid mid-grey tone, solid shapes with no windows, no detail, no outlines, on a plain pure white "
              "background, flat ground line at the bottom, calm sky, no text, no people, no logos, no sun, no clouds. "
              "Clean vector illustration. The landmarks are large, tall and easy to recognise, spread across the whole width.")
    try:
        data, _ = ElevenLabs().image(prompt, aspect_ratio="16:9")
    except Exception as e:  # noqa: BLE001 - the reel works without it
        print(f"::warning::skyline failed ({e}) - no city silhouette")
        return None
    return data


def audio_from(run_url: str) -> Path | None:
    """Reuse the sound of an earlier build of the same reel (same timeline): no new music credits."""
    import requests
    r = requests.get(f"{run_url.rstrip('/')}/reel.mp4", timeout=120)
    if not r.ok:
        return None
    src = WORK / "old.mp4"
    src.write_bytes(r.content)
    out = WORK / "audio.m4a"
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", str(src), "-vn", "-c:a", "copy", str(out)], check=True)
    print("sound: reused from the earlier build")
    return out


def build(props_path: str, reuse: str = "") -> None:
    WORK.mkdir(parents=True, exist_ok=True)
    p = json.loads(Path(props_path).read_text())
    skyline(p)
    prof = profile.load()
    tl = timeline(p)
    props = WORK / "props.json"
    props.write_text(json.dumps(p))
    rd = ROOT / "render"
    silent = WORK / "silent.mp4"
    subprocess.run(["npx", "remotion", "render", "src/index.ts", "PiggyCheck", str(silent), f"--props={props}",
                    "--concurrency=100%"], cwd=rd, check=True)
    subprocess.run(["npx", "remotion", "still", "src/index.ts", "PiggyCheck", str(WORK / "cover.png"), f"--props={props}",
                    f"--frame={int((INTRO + 1.3) * 30)}"], cwd=rd, check=True)
    audio = audio_from(reuse) if reuse else None
    try:
        audio = audio or sounds(p, tl)
    except Exception as e:  # noqa: BLE001
        print(f"::warning::sound failed ({e}) - the reel is silent")
    reel = WORK / "reel.mp4"
    if audio:
        subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", str(silent), "-i", str(audio), "-map", "0:v", "-map", "1:a",
                        "-c:v", "copy", "-c:a", "copy", "-shortest", "-movflags", "+faststart", str(reel)], check=True)
    else:
        silent.replace(reel)
    title, cap, tags = caption(p, prof)
    (WORK / "script.json").write_text(json.dumps({
        "title": title, "caption_full": cap, "caption": cap, "hashtags": tags, "duration": round(tl["total"], 2),
        "format": "piggy_check", "pillar": p.get("pillar", "personal_family"), "topic": title, "lesson": p.get("passLine", ""),
    }, indent=2, ensure_ascii=False))
    print(f"built {reel} ({tl['total']:.1f}s, sound: {'yes' if audio else 'no'})")


if __name__ == "__main__":
    if len(sys.argv) >= 3 and sys.argv[1] == "build":
        build(sys.argv[2], sys.argv[3] if len(sys.argv) > 3 else "")
    else:
        print(__doc__)
