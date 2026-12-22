"""Storyboard: approve every picture in Discord BEFORE the video is rendered.

After "Voice good" (channels with `"storyboard": true` in profile.json) the job gathers the pictures as usual but does
not render. Instead it posts a thread under the reel with one card per shot: a still of the real frame (captions,
stickers and all), the line it plays under, where the picture comes from, and the frame checker's note. Buttons:
  ✅ Keep · 🔁 Redo · ✏️ Redo with my comment · 📷 Real photo instead · 🚫 Ban picture      (+ one 🎬 Render message at the end)
Each change runs a short job (no render) that resumes from the board's latest run, changes that one shot and edits its
card in place. 🎬 Render makes the video from the latest version.

  python pipeline/storyboard.py post      after media_stage (board = this run)
  python pipeline/storyboard.py update    after a shot change (env BOARD_ID = the board, SHOT = "i:kind")
State: work/board.json -> R2 state/<ch>/boards/<board>.json  {board, latest, thread, cards: {shot: message id}, final}
"""
from __future__ import annotations

import json
import os
import subprocess
import sys
import time
from pathlib import Path

import requests

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from pipeline import desk, discord, profile  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
GEN = ROOT / "render" / "public" / "gen"
WORK = ROOT / "work"
STILLS = WORK / "board"
SKIP = ("outro", "takeaway")
ICON = {"image": "🎨 AI picture", "hook": "🎨 AI picture", "photo": "📷 real photo", "website": "🌐 web page",
        "screenshot": "📰 article", "logo": "🏷️ logo", "logovs": "🏷️ logos", "cutout": "🧍 person", "vs": "🆚 versus",
        "collage": "🧩 collage", "stat": "🔢 number", "checklist": "☑️ checklist graphic", "steps": "🪜 steps graphic",
        "compare": "⚖️ comparison graphic", "document": "📄 document graphic", "video": "🎞️ clip", "cover": "🖼️ cover (same design as the thumbnail)"}


def board_shots(edl: dict) -> list[int]:
    """Shot indexes that get a card: every shot except the closing cards; a split shot's second half is shown with
    its first half (one card per picture)."""
    out, prev = [], None
    for i, s in enumerate(edl["shots"]):
        if s.get("type") in SKIP or s["end"] - s["start"] < 0.4:
            continue
        if prev is not None and s.get("src") and s.get("src") == edl["shots"][prev].get("src"):
            continue
        out.append(i)
        prev = i
    return out


def made_by(i: int, s: dict) -> str | None:
    """None for a shot that still shows its original picture. For a picture a storyboard change made: the instruction
    of that change ('' when no record of it is left) - the board's history row for this very picture, else the change
    this run just made (`work/attempt.json`). The file of a changed picture is named after the SHOT index, so it says
    nothing about the beat (decision 177: a changed card showed another beat's prompt)."""
    from pipeline.build_edl import _CHANGED
    src = str(s.get("src") or "")
    if not (_CHANGED.match(src.split("/")[-1]) or (isinstance(s.get("beat"), int) and src)):
        return None

    def load(name: str) -> dict:
        try:
            return json.loads((WORK / name).read_text())
        except (OSError, ValueError):
            return {}
    for r in reversed((load("board_prev.json").get("tried") or {}).get(str(i)) or []):
        if r.get("src") == src:
            return str(r.get("text") or "")
    return str((load("attempt.json").get(str(i)) or {}).get("text") or "")


def describe(i: int, edl: dict, script: dict) -> tuple[str, str]:
    """(line spoken during the shot, where the picture comes from)."""
    s = edl["shots"][i]
    end = s["end"]
    j = i + 1
    while j < len(edl["shots"]) and edl["shots"][j].get("src") and edl["shots"][j].get("src") == s.get("src"):
        end = edl["shots"][j]["end"]
        j += 1
    line = " ".join(w["text"] for w in edl.get("words") or [] if s["start"] <= w["start"] < end)
    src = ICON.get(s.get("type"), s.get("type", "shot"))
    from pipeline.build_edl import beat_index
    made = made_by(i, s)  # a changed picture: the instruction of that change, never a beat read off its file name
    n, beats = (None if made is not None else beat_index(s)), script.get("beats") or []
    b = beats[n] if n is not None and 0 <= n < len(beats) else {}
    prompt = made if made is not None else b.get("visual_prompt")
    if s.get("type") in ("image", "hook") and prompt:
        src += f" - prompt: _{prompt[:1500]}_"  # the whole prompt (owner, 12 Dec: no length limit)
    elif s.get("type") in ("website", "screenshot"):
        hl = s.get("highlight") if made is not None else b.get("highlight_text")
        src += f" - {s.get('url') or b.get('url', '')}" + (f" · highlight: _{str(hl)[:120]}_" if hl and isinstance(hl, str) else "")
    elif s.get("type") == "photo":
        src += f" - {s.get('source') or made or b.get('query', '')}"
    elif s.get("type") == "video" and s.get("source"):
        src += f" - {s['source']}"
    elif s.get("type") == "logo":
        src += f" - {s.get('name', '')}"
    return line, src


def stills(edl: dict, idx: list[int]) -> dict[int, Path]:
    """Real frames from the renderer (one bundle, fast): the moment a viewer sees, captions and stickers included."""
    STILLS.mkdir(parents=True, exist_ok=True)
    jobs, out = [], {}
    for i in idx:
        s = edl["shots"][i]
        at = s["start"] + min(max((s["end"] - s["start"]) * 0.6, 0.4), s["end"] - s["start"] - 0.1)
        p = STILLS / f"shot{i:02d}.png"
        jobs.append({"props": edl, "frame": int(at * 30), "out": str(p.resolve()), "scale": 0.5})
        out[i] = p
    (STILLS / "jobs.json").write_text(json.dumps(jobs))
    subprocess.run(["node", "scripts/stills.mjs", str((STILLS / "jobs.json").resolve())], cwd=ROOT / "render", check=True)
    return {i: p for i, p in out.items() if p.exists()}


def review(edl: dict, script: dict, files: dict[int, Path], context: set | None = None) -> dict[int, str]:
    """The frame checker on the stills (before any render). {shot index: note}. Never fails the board."""
    try:
        from pipeline import frame_review as fr
        from pipeline.claude_cli import run_agent
        if profile.load().get("frame_review") is False:
            return {}
        shots = []
        for n, (i, f) in enumerate(files.items(), 1):
            s = edl["shots"][i]
            line, _ = describe(i, edl, script)
            shots.append({"n": n, "i": i, "type": s.get("type"), "start": s["start"], "end": s["end"], "file": str(f.resolve()),
                          "line": line or "(no voice)", "text": s.get("text") or (s.get("cover") or {}).get("text") or "",
                          "context": i in (context or set())})
        out = run_agent("checker", fr.task_text(profile.load(), script, shots), fr.SCHEMA, tools="Read", timeout=600,
                        system=fr.SYSTEM, add_dirs=(str(STILLS.resolve()),), max_turns=len(shots) + 6)
        by_n = {s["n"]: s["i"] for s in shots}
        notes: dict[int, str] = {}
        for n in out.get("notes") or []:
            if n.get("shot") in by_n and by_n[n["shot"]] not in (context or set()):
                notes[by_n[n["shot"]]] = str(n.get("issue", "")).strip()
        return notes
    except Exception as e:  # noqa: BLE001
        print(f"storyboard review skipped: {str(e)[:200]}")
        return {}


AUTO_ROUNDS = 3       # owner, 16 Dec: "at least 3 attempts on its own before handing me the storyboard"
AUTO_MOST = 6         # flagged shots fixed per round (the rest wait for the owner)
AUTO_BUDGET = 25 * 60  # seconds: no new try starts after this (the run has a 75-minute limit)
AUTO_KINDS = ("redo", "ban")  # after an owner's press: only the bot's own pictures are retried, never an upload, recording or set


def auto_fix(edl: dict, script: dict, idx: list[int], files: dict, notes: dict, order: list[int] | None = None,
             rounds: int = AUTO_ROUNDS) -> dict[int, list[str]]:
    """Shots the checker flagged are redone by the bot itself, up to AUTO_ROUNDS times, before the owner sees them
    (decision 235). Each try is a full Redo (reedit, decision 176): Claude opens the flagged frame and its neighbours,
    reads the checker's comment and every earlier try, and writes a fresh instruction - a new AI prompt, photo search,
    page or graphic, never the same one. The new picture is checked again; a shot stops at the first clean check, when
    no new picture can be made, or after AUTO_ROUNDS. `notes` and `files` are updated in place; returns what was tried."""
    if profile.load().get("frame_review") is False or os.environ.get("BOARD_AUTOFIX", "1") == "0":
        return {}
    from pipeline import reedit
    order = order or idx
    prev = WORK / "board_prev.json"
    saved = prev.read_text() if prev.exists() else None
    state = json.loads(saved) if saved else {}
    state.setdefault("tried", {})
    done: dict[int, list[str]] = {}
    stuck: set[int] = set()
    t0 = time.monotonic()
    try:
        for rnd in range(1, rounds + 1):
            flagged = [i for i in idx if notes.get(i) and i not in stuck and edl["shots"][i].get("type") != "cover"][:AUTO_MOST]
            if not flagged:
                break
            state["notes"] = {str(i): notes[i] for i in flagged}  # the Redo reads the checker's comment from here
            prev.write_text(json.dumps(state))
            changed = []
            for i in flagged:
                if time.monotonic() - t0 > AUTO_BUDGET:
                    print(f"[storyboard] auto-fix: time budget used - shot {i} waits for the owner")
                    break
                (WORK / "attempt.json").unlink(missing_ok=True)
                try:
                    out = reedit.apply_shot(edl, script, f"shot:{i}:redo", "")
                except Exception as e:  # noqa: BLE001 - one bad try must not lose the board
                    out = {"_note": f"failed ({type(e).__name__}: {str(e)[:80]})"}
                if str(i) not in out:
                    stuck.add(i)
                    done.setdefault(i, []).append(f"try {rnd}: no new picture ({str(out.get('_note', ''))[:120]})")
                    continue
                changed.append(i)
                done.setdefault(i, []).append(f"try {rnd}: {str(out[str(i)])[:160]}")
                att = json.loads((WORK / "attempt.json").read_text()).get(str(i), {}) if (WORK / "attempt.json").exists() else {}
                state["tried"].setdefault(str(i), []).append({"change": str(out[str(i)])[:300], "src": edl["shots"][i].get("src") or "",
                                                              "auto": rnd, **{k: v for k, v in att.items() if k in ("action", "text", "before")}})
            if not changed:
                break
            ctx = sorted({o for i in changed for o in order[max(0, order.index(i) - 1):order.index(i) + 2] if i in order} - set(changed))
            files.update(stills(edl, sorted(set(changed) | set(ctx))))
            again = review(edl, script, {j: files[j] for j in set(changed) | set(ctx) if j in files}, context=set(ctx))
            for i in changed:
                notes[i] = again.get(i, "")
                state["tried"][str(i)][-1]["checker_after"] = notes[i] or "looks fine"
                print(f"[storyboard] auto-fix shot {i} try {rnd}: {'still flagged - ' + notes[i] if notes[i] else 'looks fine now'}")
    finally:
        (WORK / "attempt.json").unlink(missing_ok=True)
        if saved is None:
            prev.unlink(missing_ok=True)
        else:
            prev.write_text(saved)
    auto_fix.tried = state["tried"]
    return done


def card(board: str, i: int, n: int, edl: dict, script: dict, note: str = "", changed: str = "") -> tuple[str, list]:
    s = edl["shots"][i]
    line, src = describe(i, edl, script)
    text = (f"**Shot {n}** · {s['start']:.1f}s · {src}\n> {line or '(no voice)'}"
            + (f"\n⚠️ **Checker:** {note}" if note else "\n✅ Checker: looks fine")
            + (f"\n🔄 {changed}" if changed else ""))
    if s.get("type") in ("cover",):  # words + hero cut-out + texture: change the parts, not a picture
        return text[:2000], [discord._btn("✅ Keep", f"sbk|{board}|{i}", 3), discord._btn("🔁 New cut-out", f"sbr|{board}|{i}"),
                             discord._btn("✏️ Change with my comment", f"sbc|{board}|{i}", 1),
                             discord._btn("🖼️ No cut-out", f"sbn|{board}|{i}")]
    from pipeline import photo_hunt as PH
    found = PH.for_shot(s)  # decision 272: other real photos and page screenshots the hunt kept for this shot
    if found:
        text = f"{text}\n{PH.describe(s)}"
    return text[:2000], [discord._btn("✅ Keep", f"sbk|{board}|{i}", 3), discord._btn("🔁 Redo", f"sbr|{board}|{i}"),
                         discord._btn("✏️ Redo with my comment", f"sbc|{board}|{i}", 1),
                         discord._btn("📷 Real photo instead", f"sbp|{board}|{i}"),
                         discord._btn("🚫 Ban picture", f"sbb|{board}|{i}", 4),  # never used again (decision 203)
                         discord._btn("🌐 Record a website", f"sbw|{board}|{i}")] + \
        [discord._btn(f"Use {k}", f"sbq|{board}|{i}|{k}") for k in range(1, len(found[:10]) + 1)]  # pick from the contact sheet


def attach(i: int, files: dict, edl: dict) -> list[Path]:
    """The card's pictures: the still, plus the contact sheet of other real pictures when the hunt kept some (decision 272)."""
    from pipeline import photo_hunt as PH
    out = [files[i]] if i in files else []
    s = edl["shots"][i]
    if s.get("type") != "cover" and (sh := PH.sheet(s, STILLS / f"alts_shot{i:02d}.png")):
        out.append(sh)
    return out


def preview_clip(i: int, s: dict) -> str:
    """A video shot's moving preview for the Desk card (16 Dec): a light 540x960 copy, at most 15 s, no sound, next to
    the still in <run>/board/. '' when the shot is not a video or the copy fails (the still is shown alone)."""
    src = GEN.parent / str(s.get("src") or "")
    if s.get("type") != "video" or not str(s.get("src") or "").endswith(".mp4") or not src.is_file():
        return ""
    STILLS.mkdir(parents=True, exist_ok=True)
    out = STILLS / f"shot{i:02d}.mp4"
    cmd = ["ffmpeg", "-y", "-v", "error", "-i", str(src), "-t", "15", "-an", "-vf",
           "scale=540:960:force_original_aspect_ratio=increase,crop=540:960,fps=30,format=yuv420p",
           "-c:v", "libx264", "-preset", "veryfast", "-crf", "28", "-movflags", "+faststart", str(out)]
    try:
        ok = subprocess.run(cmd, check=False, timeout=120).returncode == 0 and out.is_file()
    except (OSError, subprocess.SubprocessError):
        ok = False
    return f"board/{out.name}" if ok else ""


def alt_fields(i: int, s: dict) -> dict:
    """For the Desk card: the contact sheet (uploaded with the stills to <run>/board/) and what each choice is."""
    from pipeline import photo_hunt as PH
    found = [] if s.get("type") == "cover" else PH.for_shot(s)
    if not found or not (STILLS / f"alts_shot{i:02d}.png").exists() and not PH.sheet(s, STILLS / f"alts_shot{i:02d}.png"):
        return {}
    return {"sheet": f"board/alts_shot{i:02d}.png",
            "alts": [{"k": k + 1, "type": a["type"], "source": a.get("source", "")} for k, a in enumerate(found[:10])]}


def desk_shots(edl: dict, script: dict, idx: list[int], order: list[int], files: dict, notes: dict, changed: dict | None = None) -> list[dict]:
    """The shots for the Desk's storyboard card; stills are uploaded by the workflow to <run>/board/shotNN.png."""
    out = []
    for i in idx:
        s = edl["shots"][i]
        line, src = describe(i, edl, script)
        out.append({"i": i, "n": order.index(i) + 1 if i in order else i + 1, "start": round(s["start"], 1), "type": s.get("type"),
                    "line": line, "source": src, "note": notes.get(i, ""), "still": f"board/{files[i].name}" if i in files else "",
                    "cover": s.get("type") == "cover", "changed": (changed or {}).get(str(i), ""), "clip": preview_clip(i, s),
                    **alt_fields(i, s)})
    return out


def _api(method: str, path: str, body: dict, files: list[Path] = ()) -> dict:
    """One Discord call. A 429 (rate limit) waits the time Discord asks and tries again, up to 6 times (20 Dec: a
    dropped 429 lost the board's 🎬 Render button and the owner was stuck)."""
    import time
    r = None
    for _ in range(6):
        try:
            r = _api_once(method, path, body, files)
        except (requests.ConnectionError, requests.Timeout) as e:  # network blip: try again
            print(f"[storyboard] {method} {path} network error: {type(e).__name__}")
            r = None
            time.sleep(3)
            continue
        if r.status_code != 429 and r.status_code < 500:
            break
        try:
            wait = float((r.json() or {}).get("retry_after", 2))
        except ValueError:
            wait = float(r.headers.get("Retry-After", 2) or 2)
        print(f"[storyboard] {method} {path} -> {r.status_code} - waiting {wait:.1f}s")
        time.sleep(min(max(wait, 0.3), 30) + 0.2)
    if r is None:
        print(f"[storyboard] {method} {path} -> network error")
        return {}
    if r.status_code >= 300:
        print(f"[storyboard] {method} {path} -> {r.status_code}: {r.text[:300]}")
        return {}
    return r.json() if r.text else {}


def _api_once(method: str, path: str, body: dict, files: list[Path] = ()):
    url = f"{discord.API}{path}"
    headers = {"Authorization": f"Bot {os.environ['DISCORD_BOT_TOKEN']}"}
    if files:
        body = {**body, "attachments": [{"id": k, "filename": p.name} for k, p in enumerate(files)]}
        handles = [open(p, "rb") for p in files]
        try:
            r = requests.request(method, url, headers=headers, timeout=90, data={"payload_json": json.dumps(body)},
                                 files={f"files[{k}]": (p.name, h, "image/png") for k, (p, h) in enumerate(zip(files, handles))})
        finally:
            for h in handles:
                h.close()
    else:
        r = requests.request(method, url, headers=headers, json=body, timeout=30)
    return r


def _msg(content: str, buttons: list) -> dict:
    return {"content": content, "components": discord._rows(buttons), "allowed_mentions": {"parse": []}}


def render_message(board: str, state: dict) -> dict:
    n = state.get("changes", 0)
    return _msg("🎬 When the pictures look right, render the video (~10 min)."
                + (f"\n🔄 {n} shot change(s) so far - the latest version of every card is used." if n else ""),
                [discord._btn("🎬 Render the video", f"sbgo|{board}", 3)])


def move_render_to_bottom(board: str, state: dict) -> None:
    """Keep the 🎬 Render button as the last message of the thread: delete the old one, post a fresh one."""
    if state.get("final"):
        _api("DELETE", f"/channels/{state['thread']}/messages/{state['final']}", {})
    state["final"] = _api("POST", f"/channels/{state['thread']}/messages", render_message(board, state)).get("id", "")


def post() -> int:
    edl = json.loads((GEN / "edl.json").read_text())
    script = json.loads((WORK / "script.json").read_text())
    board = discord.run_id()
    idx = board_shots(edl)
    files = stills(edl, idx)
    notes = review(edl, script, files)
    auto = auto_fix(edl, script, idx, files, notes)  # decision 235: up to 3 tries of its own on every flagged shot
    if auto:
        (GEN / "edl.json").write_text(json.dumps(edl, indent=2))
    fixed = {str(i): f"tried {len(t)} new picture(s) on its own - " + ("looks fine now" if not notes.get(i) else "still flagged")
             for i, t in auto.items()}
    state = {"board": board, "latest": board, "title": script.get("title", ""), "cards": {}, "order": idx,
             "notes": {str(i): t for i, t in notes.items() if t},  # the checker's issues: Redo fixes exactly these (decision 167)
             "tried": getattr(auto_fix, "tried", {}) if auto else {}}
    desk.note("storyboard", board=board, title=state["title"], kind="post", shots=desk_shots(edl, script, idx, idx, files, notes, fixed))
    if not discord.enabled():
        print("[storyboard] Discord not configured")
        (WORK / "board.json").write_text(json.dumps(state))
        return 0
    head = _api("POST", f"/channels/{discord.channel()}/messages", _msg(
        f"🎞️ **Storyboard: {state['title']}**\n{len(idx)} shots to check before the video is made. Open the thread 👇 "
        f"- keep, redo, or tell me what to change on each picture, then tap 🎬 Render.", []))
    thread = _api("POST", f"/channels/{discord.channel()}/messages/{head.get('id')}/threads",
                  {"name": f"Storyboard · {state['title']}"[:95], "auto_archive_duration": 1440}) if head.get("id") else {}
    where = thread.get("id") or discord.channel()
    state["thread"] = where
    for n, i in enumerate(idx, 1):
        text, btns = card(board, i, n, edl, script, notes.get(i, ""), fixed.get(str(i), ""))
        m = _api("POST", f"/channels/{where}/messages", _msg(text, btns), attach(i, files, edl))
        state["cards"][str(i)] = m.get("id", "")
    flagged = sum(1 for i in idx if notes.get(i))
    fin = _api("POST", f"/channels/{where}/messages", _msg(
        f"🎬 When the pictures look right, render the video (~10 min).\n⚠️ {flagged} shot(s) flagged by the checker." if flagged
        else "🎬 When the pictures look right, render the video (~10 min).", [discord._btn("🎬 Render the video", f"sbgo|{board}", 3)]))
    state["final"] = fin.get("id", "")
    (WORK / "board.json").write_text(json.dumps(state))
    return 0


def update() -> int:
    """After a shot change: refresh the cards of the shots whose picture changed, point the board at this run."""
    board = os.environ["BOARD_ID"]
    state = json.loads((WORK / "board_prev.json").read_text())
    edl = json.loads((GEN / "edl.json").read_text())
    script = json.loads((WORK / "script.json").read_text())
    changed = json.loads((WORK / "changed.json").read_text()) if (WORK / "changed.json").exists() else {}
    state["latest"] = discord.run_id()
    idx = [int(k) for k in changed if k in state.get("cards", {})]
    order = state.get("order") or [int(k) for k in state["cards"]]
    # the shots either side are shown to the checker too, so a new picture that repeats its neighbour is caught (11 Dec)
    ctx = sorted({o for i in idx for o in order[max(0, order.index(i) - 1):order.index(i) + 2] if i in order} - set(idx))
    files = stills(edl, sorted(set(idx) | set(ctx), key=lambda x: (order.index(x) if x in order else x))) if idx else {}
    # a neighbour that had a note is checked again in full: its note may be about the picture that just changed
    # ("the same metro as shot 10" after shot 10 became a graphic - 16 Dec); a clean neighbour stays context only
    recheck = [j for j in ctx if (state.get("notes") or {}).get(str(j))]
    notes = review(edl, script, files, context=set(ctx) - set(recheck)) if files else {}
    first = dict(notes)  # what the checker said about the owner's own press, before any try of the bot's
    kind = (os.environ.get("SHOT", "").removeprefix("shot:").split(":") + ["", ""])[1]
    auto = auto_fix(edl, script, idx, files, notes, order, rounds=AUTO_ROUNDS - 1) if kind in AUTO_KINDS and idx else {}
    if auto:  # the owner's Redo counts as the first try: two more of the bot's own when the checker still flags it
        (GEN / "edl.json").write_text(json.dumps(edl, indent=2))
        state["tried"] = getattr(auto_fix, "tried", state.get("tried", {}))
        for i, t in auto.items():
            changed[str(i)] = f"{changed.get(str(i), '')}; then tried {len(t)} more on its own - " + ("looks fine now" if not notes.get(i) else "still flagged")
    for i in idx:
        text, btns = card(board, i, order.index(i) + 1 if i in order else i + 1, edl, script, notes.get(i, ""), changed[str(i)])
        _api("PATCH", f"/channels/{state['thread']}/messages/{state['cards'][str(i)]}", _msg(text, btns), attach(i, files, edl))
    state["changes"] = state.get("changes", 0) + len(idx)
    kept = state.setdefault("notes", {})
    tried = state.setdefault("tried", {})
    attempt = json.loads((WORK / "attempt.json").read_text()) if (WORK / "attempt.json").exists() else {}
    for i in idx:  # a changed shot's new check replaces its old one; what was tried is remembered so Redo never goes in circles
        row = {"change": str(changed.get(str(i), ""))[:300], "checker_after": first.get(i, "") or "looks fine"}
        row.update({k: v for k, v in (attempt.get(str(i)) or {}).items() if k in ("action", "text", "before")})
        row["src"] = edl["shots"][i].get("src") or ""  # with `text`: the instruction behind the picture now shown (decision 176)
        rows = tried.setdefault(str(i), [])
        n_auto = len(auto.get(i, []))  # the owner's press came first, the bot's own tries after it
        rows.insert(len(rows) - n_auto if n_auto else len(rows), row)
        tried[str(i)] = rows[-10:]
        kept.pop(str(i), None)
        if notes.get(i):
            kept[str(i)] = notes[i]
    desk.note("storyboard", board=board, title=state.get("title", ""), kind="update", shots=desk_shots(edl, script, idx, order, files, notes, changed),
              message="" if idx else (changed.get("_note") or "Nothing could be changed - try a comment or real-photo search words."))
    if not idx:  # nothing could be changed: say so on the card that was asked about
        shot = os.environ.get("SHOT", "").removeprefix("shot:").split(":")[0]
        if shot in state.get("cards", {}):
            _api("POST", f"/channels/{state['thread']}/messages", _msg(
                f"⚠️ Shot {order.index(int(shot)) + 1 if int(shot) in order else shot}: "
                + (changed.get("_note") or "nothing could be changed - try ✏️ with a comment or 📷 with search words."), []))
    for j in recheck:  # neighbours re-checked: their card shows the new verdict
        new = notes.get(j, "")
        if new == kept.get(str(j), ""):
            continue
        kept.pop(str(j), None)
        if new:
            kept[str(j)] = new
        if str(j) in state.get("cards", {}):
            text, btns = card(board, j, order.index(j) + 1 if j in order else j + 1, edl, script, new, "")
            _api("PATCH", f"/channels/{state['thread']}/messages/{state['cards'][str(j)]}", _msg(text, btns), attach(j, files, edl))
        desk.note("storyboard", board=board, title=state.get("title", ""), kind="update", shots=desk_shots(edl, script, [j], order, files, notes))
    move_render_to_bottom(board, state)  # last, so the 🎬 Render button is always the newest message
    (WORK / "board.json").write_text(json.dumps(state))
    return 0


def check() -> int:
    """Claude looks at every shot of the board as it stands now and reports (free): printed to the run log and posted
    in the storyboard thread. Changes nothing."""
    state = json.loads((WORK / "board_prev.json").read_text())
    edl = json.loads((GEN / "edl.json").read_text())
    script = json.loads((WORK / "script.json").read_text())
    order = state.get("order") or board_shots(edl)
    files = stills(edl, order)
    notes = review(edl, script, files)
    lines = []
    for n, i in enumerate(order, 1):
        line, what = describe(i, edl, script)
        verdict = f"⚠️ {notes[i]}" if notes.get(i) else "✅ ok"
        lines.append(f"Shot {n} ({edl['shots'][i].get('type')}): {verdict}")
        print(f"board check shot {n} [{edl['shots'][i].get('type')}] '{(line or '')[:70]}': {verdict}")
    print(f"board check: {sum(1 for i in order if notes.get(i))} of {len(order)} shot(s) flagged")
    if discord.enabled() and state.get("thread"):
        _api("POST", f"/channels/{state['thread']}/messages", _msg("🔎 **Picture check (all shots)**\n" + "\n".join(lines)[:1800], []))
    (WORK / "board.json").write_text(json.dumps(state))
    return 0


if __name__ == "__main__":
    sys.exit({"post": post, "check": check}.get((sys.argv[1:2] or [""])[0], update)())
