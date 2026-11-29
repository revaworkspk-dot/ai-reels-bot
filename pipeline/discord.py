"""Post pipeline results to the Discord #reels channel with action buttons (bot token REST API)."""
from __future__ import annotations

import os
import re

import requests

API = "https://discord.com/api/v10"
MEDIA = os.environ.get("R2_PUBLIC_BASE", "https://media.reva-works.com")


def enabled() -> bool:
    return bool(os.environ.get("DISCORD_BOT_TOKEN") and os.environ.get("DISCORD_CHANNEL_ID"))


def run_id() -> str:
    return os.environ.get("GITHUB_RUN_ID", "local")


def run_url() -> str:
    return f"{os.environ.get('GITHUB_SERVER_URL', 'https://github.com')}/{os.environ.get('GITHUB_REPOSITORY', '')}/actions/runs/{run_id()}"


def media_url(name: str) -> str:
    return f"{MEDIA}/reels/{run_id()}/{name}"


def _btn(label: str, cid: str, style: int = 2) -> dict:
    return {"type": 2, "style": style, "label": label[:80], "custom_id": cid[:100]}


def _rows(buttons: list[dict]) -> list[dict]:
    return [{"type": 1, "components": buttons[i:i + 5]} for i in range(0, len(buttons), 5)]


def post(content: str = "", embeds: list | None = None, buttons: list[dict] | None = None, file=None) -> None:
    if not enabled():
        print("[discord] not configured, skipping post")
        return
    body = {"content": content[:2000], "embeds": embeds or [], "components": _rows(buttons or []),
            "allowed_mentions": {"parse": []}}
    url = f"{API}/channels/{os.environ['DISCORD_CHANNEL_ID']}/messages"
    headers = {"Authorization": f"Bot {os.environ['DISCORD_BOT_TOKEN']}"}
    if file:
        import json as _json
        with open(file, "rb") as fh:
            r = requests.post(url, headers=headers, timeout=60, data={"payload_json": _json.dumps(body)},
                              files={"files[0]": (os.path.basename(str(file)), fh, "audio/mpeg")})
    else:
        r = requests.post(url, json=body, timeout=20, headers=headers)
    if r.status_code >= 300:
        print(f"[discord] post failed {r.status_code}: {r.text[:300]}")


GREEN = 0x39FF14
PILLAR_EMOJI = {"news": "📰", "dark_side": "🕳️", "explainer": "🧠", "conspiracy": "👁️"}


def topics(cands: list[dict]) -> None:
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
    post(content="🚨 **Breaking AI news is spiking right now.** Move fast?",
         embeds=[{"title": "🚨 Breaking", "description": "\n\n".join(lines)[:4000], "color": 0xFF3355}], buttons=btns)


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
    desc = (f"**{badge}**\n{style}" + (f"\n💬 **My take:** {tag.sub('', take).strip()}" if take else "\n💬 ⚠️ no my-take line") + (f"\n_{note[:200]}_" if note and ver != "confirmed" else "") + f"\n\n{narration}\n\n"
            f"**Caption:**\n{s.get('caption_full', s.get('caption', ''))[:500]}\n\n"
            + (f"📍 **Location tag:** {s['location']['city']}, {s['location'].get('region') or s['location']['country']}\n"
               if s.get("location") else "📍 No location tag\n")
            + f"**Shots:** {shots}\n**Words:** {words} (~{round(words / 2)}s) · **Critic:** {critic.get('verdict')}"
            f"\n\n**Sources**\n{srcs}" + (f"\n\n⚠️ {'; '.join(problems)}" if problems else ""))
    rid = run_id()
    post(embeds=[{"title": f"📝 {('#T-' + str(s['topic_id']) + ' ') if s.get('topic_id') else ''}{s['title']}", "description": desc[:4000], "color": GREEN, "url": run_url()}],
         buttons=[_btn("✅ Approve → voice preview", f"approve|{rid}", 3),
                  _btn("✏️ Weak hook", f"revise|{rid}|hook"), _btn("✏️ Too long", f"revise|{rid}|long"),
                  _btn("✏️ Check facts", f"revise|{rid}|facts"), _btn("✨ Polish", f"revise|{rid}|polish"),
                  _btn("🔄 Different topic", "rescout|0", 4)])


def voice(title: str, path, duration: float, credits: int, style: str) -> None:
    rid = run_id()
    post(content=f"🎙️ **Voice preview: {title}**\n`{duration:.0f}s · style: {style} · {credits:,} credits` - listen, then choose:",
         file=path,
         buttons=[_btn("✅ Voice good → make video", f"voiceok|{rid}", 3),
                  _btn("🔥 More energy", f"voicere|{rid}|energy"), _btn("😌 Calmer", f"voicere|{rid}|calm"),
                  _btn("🔁 Redo same", f"voicere|{rid}|same"), _btn("✏️ Polish script", f"revise|{rid}|polish")])


def reel(title: str, video_url: str, duration: float, credits: int, location: dict | None = None,
         covers: list[str] | None = None) -> None:
    rid = run_id()
    loc = f"\n📍 {location['city']}, {location.get('region') or location['country']}" if location else ""
    covers = covers or []
    embeds = [{"title": f"Cover {c.upper()}", "image": {"url": media_url(f"cover-{c}.png")}, "color": GREEN} for c in covers]
    btns = [_btn(f"🖼️ Use cover {c.upper()}", f"cover|{rid}|{c}", 1) for c in covers]
    post(content=f"🎬 **{title}**\n{video_url}\n`{duration:.0f}s · {credits:,} ElevenLabs credits`{loc}", embeds=embeds,
         buttons=btns + [_btn("🚀 Publish now", f"publish|{rid}|now", 3),
                         _btn("🗓️ US prime", f"publish|{rid}|us_prime"), _btn("🗓️ UK evening", f"publish|{rid}|uk_evening"),
                         _btn("🗓️ PK evening", f"publish|{rid}|pk_evening"),
                         _btn("🎨 Redo visuals", f"redo|{rid}"), _btn("❌ Kill", f"kill|{rid}", 4)])


def error(stage: str, msg: str) -> None:
    post(embeds=[{"title": f"⚠️ {stage} failed", "description": f"{msg[:1500]}\n\n[Open run]({run_url()})", "color": 0xFF3355}],
         buttons=[_btn("🔁 Retry", f"retry|{run_id()}", 1)])
