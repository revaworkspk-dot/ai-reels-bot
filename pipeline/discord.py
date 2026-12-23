"""Post pipeline results to the channel's Discord channel with action buttons (bot token REST API).

Which Discord channel: `discord_channel_id` in channels/<id>/profile.json; the default (AI) channel leaves that blank
and keeps using the DISCORD_CHANNEL_ID secret. Buttons carry only the run id - the Worker knows the channel from
the Discord channel the button is tapped in."""
from __future__ import annotations

import os
import re

import requests

from pipeline import desk, dials, profile

API = "https://discord.com/api/v10"
MEDIA = os.environ.get("R2_PUBLIC_BASE", "https://media.reva-works.com")
PROFILE = profile.load()
REELS = f"{MEDIA}/{profile.reels_prefix(PROFILE)}"  # .../reels (AI channel) or .../reels/<channel>
STATE = f"{MEDIA}/{profile.state_prefix(PROFILE)}"


def channel() -> str:
    """Discord channel to post in. Only the default channel may fall back to the DISCORD_CHANNEL_ID secret,
    so a new channel can never post into the AI channel by accident."""
    return PROFILE.get("discord_channel_id") or (os.environ.get("DISCORD_CHANNEL_ID", "") if PROFILE.get("discord_default") else "")


def enabled() -> bool:
    return bool(os.environ.get("DISCORD_BOT_TOKEN") and channel())


def run_id() -> str:
    return os.environ.get("GITHUB_RUN_ID", "local")


def run_url() -> str:
    return f"{os.environ.get('GITHUB_SERVER_URL', 'https://github.com')}/{os.environ.get('GITHUB_REPOSITORY', '')}/actions/runs/{run_id()}"


def media_url(name: str) -> str:
    return f"{REELS}/{run_id()}/{name}"


def _btn(label: str, cid: str, style: int = 2) -> dict:
    return {"type": 2, "style": style, "label": label[:80], "custom_id": cid[:100]}


def _rows(buttons: list[dict]) -> list[dict]:
    return [{"type": 1, "components": buttons[i:i + 5]} for i in range(0, len(buttons), 5)]


def post(content: str = "", embeds: list | None = None, buttons: list[dict] | None = None, file=None,
         files: list | None = None) -> None:
    """files: extra attachments [(path, mime)]; embeds can show them with image.url = attachment://<file name>."""
    if not enabled():
        print("[discord] not configured, skipping post")
        return
    body = {"content": content[:2000], "embeds": embeds or [], "components": _rows(buttons or []),
            "allowed_mentions": {"parse": []}}
    url = f"{API}/channels/{channel()}/messages"
    headers = {"Authorization": f"Bot {os.environ['DISCORD_BOT_TOKEN']}"}
    attach = ([(file, "audio/mpeg")] if file else []) + list(files or [])
    import time
    for _ in range(6):  # a 429 (rate limit) waits what Discord asks and tries again (20 Dec: a lost card stuck the owner)
        try:
            if attach:
                import json as _json
                handles = [open(p, "rb") for p, _ in attach]
                try:
                    r = requests.post(url, headers=headers, timeout=90, data={"payload_json": _json.dumps(body)},
                                      files={f"files[{i}]": (os.path.basename(str(p)), h, mime)
                                             for i, ((p, mime), h) in enumerate(zip(attach, handles))})
                finally:
                    for h in handles:
                        h.close()
            else:
                r = requests.post(url, json=body, timeout=20, headers=headers)
        except (requests.ConnectionError, requests.Timeout) as e:  # a network blip: try again, never fail the run on it
            print(f"[discord] post network error: {type(e).__name__}")
            r = None
            time.sleep(3)
            continue
        if r.status_code != 429 and r.status_code < 500:
            break
        try:
            wait = float((r.json() or {}).get("retry_after", 2))
        except ValueError:
            wait = 2.0
        time.sleep(min(max(wait, 0.3), 30) + 0.2)
    if r is None:
        print("[discord] post failed: network")
        return
    if r.status_code >= 300:
        print(f"[discord] post failed {r.status_code}: {r.text[:300]}")


GREEN = int(PROFILE["look"]["theme"]["primary"].lstrip("#"), 16)  # embed colour = the channel's primary colour
RED, AMBER = 0xFF3355, 0xFFB020  # failed / partly done
PILLAR_EMOJI = {k: v.get("emoji", "•") for k, v in PROFILE["pillars"].items()}


def topics(cands: list[dict]) -> None:
    desk.note("topics", topics=[{k: c.get(k) for k in ("id", "title", "hook", "pillar", "score", "signal", "why_now")} for c in cands[:10]])
    lines = [f"**#T-{c.get('id', i + 1)} {PILLAR_EMOJI.get(c['pillar'], '•')} {c['title']}**  `{c['score']}`\n> {c['hook']}\n"
             + (f"🔥 {c['signal'][:120]}\n" if c.get("signal") else "") + f"{c.get('why_now', '')[:160]}"
             for i, c in enumerate(cands)]
    btns = [_btn(f"#T-{c.get('id', i + 1)} {c['title'][:55]}", f"pick|{run_id()}|{i}", 1) for i, c in enumerate(cands[:10])]
    btns.append(_btn("➕ More topics", "rescout|0", 2))
    post(embeds=[{"title": "🔭 Today's topics", "description": "\n\n".join(lines)[:4000], "color": GREEN,
                  "url": run_url()}], buttons=btns)


def breaking(cands: list[dict]) -> None:
    lines = [f"**#T-{c.get('id', i + 1)} {c['title']}**\n🔥 {c['signal']}\n<{c['sources'][0]['url']}>" for i, c in enumerate(cands)]
    btns = [_btn(f"🎬 Make reel: #T-{c.get('id', i + 1)}", f"pick|{run_id()}|{i}", 4) for i, c in enumerate(cands)]
    post(content=(PROFILE["scout"].get("breaking") or {}).get("intro") or "🚨 **Breaking news is spiking right now.** Move fast?",
         embeds=[{"title": "🚨 Breaking", "description": "\n\n".join(lines)[:4000], "color": 0xFF3355}], buttons=btns)


def desk_script(s: dict, critic: dict, problems: list[str], style: str = "", take: str | None = None, words: int | None = None) -> dict:
    """The script card as the Desk gets it (also used to replay an older card into the Studio: pipeline/desk.py replay)."""
    tag = re.compile(r"\[([^\]]+)\]")
    take = next((b["text"] for b in s["beats"] if b.get("my_take")), "") if take is None else take
    words = len(tag.sub(" ", s["narration"]).split()) if words is None else words
    return dict(title=s.get("title"), topic_id=s.get("topic_id"), verification=critic.get("verification", "confirmed"),
                verification_note=critic.get("verification_note", ""), style=style, my_take=tag.sub("", take).strip(),
                lesson=s.get("lesson"), narration=s["narration"], caption=s.get("caption_full", s.get("caption", "")),
                location=s.get("location"), shots=[b.get("shot") for b in s["beats"]], words=words, verdict=critic.get("verdict"),
                sources=[{"title": x.get("title"), "url": x.get("url")} for x in s["sources"][:6]], problems=problems,
                **({k: s[k] for k in ("hook_options", "hook", "outro", "poll", "part", "part_total", "next_parts") if k in s}))


def script(s: dict, critic: dict, problems: list[str]) -> None:
    tag = re.compile(r"\[([^\]]+)\]")
    narration = tag.sub(r"*[\1]*", s["narration"])
    shots = " → ".join(b["shot"] for b in s["beats"])
    srcs = "\n".join(f"[{x['title'][:70]}]({x['url']})" for x in s["sources"][:4])
    words = len(tag.sub(" ", s["narration"]).split())
    ver = critic.get("verification", "confirmed")
    badge = {"confirmed": "✅ Confirmed by multiple sources", "single_source": "⚠️ Single source - consider another topic",
             "disputed": "❌ Disputed - sources contradict it"}.get(ver, ver)
    note = critic.get("verification_note", "")
    take = next((b["text"] for b in s["beats"] if b.get("my_take")), "")
    style = f"🎛️ {s.get('format', '?')} · hook: {s.get('hook_style', '?')} · captions: {s.get('caption_style', '?')}" + (
        f" · 📺 {s['series']}" if s.get("series") else "")
    au = s.get("audio") or {}
    if au:
        style += f"\n🎵 {au.get('energy', '?')} · {au.get('genre', '?')} · {au.get('mood', '')}"
    stk = [f"{x.get('query')} on “{x.get('word')}” ({x.get('sfx')})" for b in s["beats"] for x in (b.get("stickers") or [])]
    style += "\n🐄 Stickers: " + ("; ".join(stk) if stk else "none")
    if s.get("lesson"):
        style += f"\n🎓 **Lesson:** {s['lesson']}"
    if dials.active(profile.load()):  # only when the owner changed a dial - shows what steered this script
        style += "\n🎚️ **Dials:** " + " · ".join(dials.active(profile.load()))[:300]
    fmt = format_lines(s)  # channels with hook options / poll / parts (decision 239); "" for AI and Shortlist
    desc = (f"**{badge}**\n{style}" + fmt + (f"\n💬 **My take:** {tag.sub('', take).strip()}" if take else "\n💬 ⚠️ no my-take line") + (f"\n_{note[:200]}_" if note and ver != "confirmed" else "") + f"\n\n{narration}\n\n"
            f"**Caption:**\n{s.get('caption_full', s.get('caption', ''))[:500]}\n\n"
            + (f"📍 **Location tag:** {s['location']['city']}, {_place_area(s['location'])}\n"
               if s.get("location") else "📍 No location tag\n")
            + f"**Shots:** {shots}\n**Words:** {words} (~{round(words / 2)}s) · **Critic:** {critic.get('verdict')}"
            f"\n\n**Sources**\n{srcs}")
    warn = f"\n\n⚠️ {'; '.join(problems)}"[:1000] if problems else ""
    if len(desc) + len(warn) > 4000:  # a long card is cut in the middle, never the warning line at the end (audit 21 Dec)
        desc = desc[:4000 - len(warn) - 2] + " …"
    desc += warn
    rid = run_id()
    desk.note("script", **desk_script(s, critic, problems, style=style, take=take, words=words))
    post(embeds=[{"title": f"📝 {('#T-' + str(s['topic_id']) + ' ') if s.get('topic_id') else ''}{s['title']}", "description": desc[:4000], "color": GREEN, "url": run_url()}],
         buttons=[_btn("✅ Approve → voice preview", f"approve|{rid}", 3),
                  _btn("✏️ Weak hook", f"revise|{rid}|hook"), _btn("✏️ Too long", f"revise|{rid}|long"),
                  _btn("✏️ Check facts", f"revise|{rid}|facts"), _btn("✨ Polish", f"revise|{rid}|polish"),
                  _btn("✍️ Edit words", f"edit|{rid}", 1),
                  _btn("🔄 Different topic", "rescout|0", 4)]
         # the owner picks another hook option: applied word for word in code (make-reel edits {"hook": i}, decision 239)
         # every option but the one spoken now, so the first one can be picked again after another (audit 21 Dec)
         + [_btn(f"🪝 Use hook {i + 1}", f"hookp|{rid}|{i}") for i, o in enumerate(s.get("hook_options") or [])
            if o.strip() != (s.get("hook") or "").strip()][:4])


def format_lines(s: dict) -> str:
    """Script-card lines for a channel's own format: hook options (▶️ = spoken now), the poll the owner adds by hand,
    part n/N and the planned later parts. Empty when the script has none of these fields."""
    out = ""
    if s.get("hook_options"):
        out += "\n🪝 **Hook options** (▶️ = in the script now):\n" + "\n".join(
            f"{'▶️' if o.strip() == (s.get('hook') or '').strip() else f'{i + 1}.'} {o}" for i, o in enumerate(s["hook_options"]))
    if (s.get("poll") or {}).get("question"):
        out += f"\n🗳️ **Poll** (add the sticker by hand): {s['poll']['question']}\n" + " · ".join(
            f"▫️ {o}" for o in s["poll"].get("options") or [])
    if s.get("part_total"):
        out += f"\n📚 **Part {s.get('part') or 1}/{s['part_total']}**" + (
            "".join(f"\n   ↳ {n[:140]}" for n in (s.get("next_parts") or [])[:4]))
    if s.get("outro"):
        out += f"\n🔚 **Outro:** {s['outro']}"
    cast = PROFILE.get("cast") or {}
    if s.get("format") == "interview" and cast:  # who says each line (owner, 23 Dec 2026)
        names = {k: (cast.get(k) or {}).get("name", k).split()[0] for k in ("host", "guest")}
        out += "\n🎙️ **Interview**\n" + "\n".join(
            f"**{names.get(b.get('speaker'), names['guest'])}:** {b.get('text', '')}"
            + (f"  ·  🟥 {b['fact']}" if b.get("fact") else "") for b in s.get("beats") or [])
    return out


def voice(title: str, path, duration: float, credits: int, style: str, note: str = "", prev: str = "") -> None:
    rid = run_id()
    desk.note("voice", title=title, audio=os.path.basename(str(path)), duration=round(duration, 1), credits=credits, style=style, music=note, prev=prev,
              storyboard=bool(PROFILE.get("storyboard")))
    note = f"\n🎵 {note}" if note else ""
    post(content=f"🎙️ **Voice preview: {title}**\n`{duration:.0f}s · style: {style} · {credits:,} credits`{note}\nListen, then choose:",
         file=path,
         buttons=[_btn("✅ Voice good → make video", f"voiceok|{rid}", 3),
                  _btn("🔥 More energy", f"voicere|{rid}|energy|keep"), _btn("😌 Calmer", f"voicere|{rid}|calm|keep"),
                  _btn("🎙️ Redo voice", f"voicere|{rid}|same|keep"), _btn("🎙️🎵 Redo voice + music", f"voicere|{rid}|same|new"),
                  _btn("✏️ Polish script", f"revise|{rid}|polish")]
         # a retake keeps a way back: make the video on the take it replaced (that take's own voice + music)
         + ([_btn("⏪ Use the previous take → make video", f"voiceok|{prev}|prev")] if prev else []))


def _place_area(loc: dict) -> str:
    """Region, or the country when the region is the city itself ("Dubai, United Arab Emirates", not "Dubai, Dubai")."""
    r = loc.get("region") or ""
    return r if r and r.lower() != str(loc.get("city", "")).lower() else loc.get("country", "")


def reel(title: str, video_url: str, duration: float, credits: int, location: dict | None = None,
         covers: list[str] | None = None, qa: list[str] | None = None) -> None:
    rid = run_id()
    desk.note("reel", title=title, video="reel.mp4", duration=round(duration, 1), credits=credits, location=location, covers=covers or [], qa=qa or [],
              slots={k: v.get("label") or k for k, v in (PROFILE.get("slots") or {}).items()})
    loc = f"\n📍 {location['city']}, {_place_area(location)}" if location else ""
    covers = covers or []
    # covers are attached as small JPEGs (a link alone sometimes shows as an empty card in Discord)
    files, embeds = [], []
    for c in covers:
        jpg = _cover_jpg(c)
        if jpg:
            files.append((jpg, "image/jpeg"))
            embeds.append({"title": f"Cover {c.upper()}", "image": {"url": f"attachment://{jpg.name}"}, "color": GREEN})
        else:
            embeds.append({"title": f"Cover {c.upper()}", "image": {"url": media_url(f"cover-{c}.png")}, "color": GREEN})
    btns = [_btn(f"🖼️ Use cover {c.upper()}", f"cover|{rid}|{c}", 1) for c in covers]
    if qa:  # pre-publish checks (pipeline/qa.py): what to look at before publishing
        embeds = [{"title": "🔍 Check before publishing", "description": "\n".join(f"• {n}" for n in qa)[:4000],
                   "color": 0xFFB020,
                   "footer": {"text": "Fix one shot: /fix at:<second> change:<new AI picture | real photo | redo> - voice, music and the other shots stay"}}] + embeds
    post(content=f"🎬 **{title}**\n{video_url}\n`{duration:.0f}s · {credits:,} ElevenLabs credits`{loc}", embeds=embeds,
         buttons=btns + [_btn("🚀 Publish now", f"publish|{rid}|now", 3)]
         + [_btn(s.get("button") or f"🗓️ {s['label']}", f"publish|{rid}|{name}") for name, s in (PROFILE.get("slots") or {}).items()]
         + [_btn("🗓️ Pick a time", f"sched|{rid}")]
         + [_btn("🎨 Redo visuals", f"redo|{rid}"), _btn("❌ Kill", f"kill|{rid}", 4)], files=files)


def _cover_jpg(c: str):
    from pathlib import Path
    src = Path(__file__).resolve().parent.parent / "render" / "out" / f"cover-{c}.png"
    if not src.exists():
        return None
    try:
        from PIL import Image
        out = src.with_name(f"cover-{c}-preview.jpg")
        im = Image.open(src).convert("RGB")
        im.thumbnail((720, 1280))
        im.save(out, quality=85)
        return out
    except Exception as e:  # noqa: BLE001
        print(f"[discord] cover preview failed: {e}")
        return None


def caption(title: str, text: str) -> None:
    """The full platform caption as its own message, ready to long-press and copy (for posting by hand)."""
    if not text:
        return
    body = text.strip()[:1900]
    desk.note("caption", title=title, text=text.strip()[:5000])
    # Two messages (owner, 20 Dec: a reel went out with "📋 **Caption · ..." at the top - a long-press copies the whole
    # message): a label, then the caption alone, so Copy Text gives exactly what goes on the post.
    post(content=f"📋 Caption for **{title[:80]}** - long-press the next message and Copy Text:")
    post(content=body[:2000])


def error(stage: str, msg: str) -> None:
    desk.note("error", what=stage, message=msg[:1500])
    post(embeds=[{"title": f"⚠️ {stage} failed", "description": f"{msg[:1500]}\n\n[Open run]({run_url()})", "color": 0xFF3355}],
         buttons=[_btn("🔁 Retry", f"retry|{run_id()}", 1)])
