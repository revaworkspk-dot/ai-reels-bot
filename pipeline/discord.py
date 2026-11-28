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


def post(content: str = "", embeds: list | None = None, buttons: list[dict] | None = None) -> None:
    if not enabled():
        print("[discord] not configured, skipping post")
        return
    body = {"content": content[:2000], "embeds": embeds or [], "components": _rows(buttons or []),
            "allowed_mentions": {"parse": []}}
    r = requests.post(f"{API}/channels/{os.environ['DISCORD_CHANNEL_ID']}/messages", json=body, timeout=20,
                      headers={"Authorization": f"Bot {os.environ['DISCORD_BOT_TOKEN']}"})
    if r.status_code >= 300:
        print(f"[discord] post failed {r.status_code}: {r.text[:300]}")


GREEN = 0x39FF14
PILLAR_EMOJI = {"news": "📰", "dark_side": "🕳️", "explainer": "🧠", "conspiracy": "👁️"}


def topics(cands: list[dict]) -> None:
    lines = [f"**{i + 1}. {PILLAR_EMOJI.get(c['pillar'], '•')} {c['title']}**  `{c['score']}`\n> {c['hook']}\n{c.get('why_now', '')[:180]}"
             for i, c in enumerate(cands)]
    btns = [_btn(f"{i + 1}. {c['title'][:60]}", f"pick|{run_id()}|{i}", 1) for i, c in enumerate(cands[:5])]
    btns.append(_btn("🔄 New topics", "rescout|0", 2))
    post(embeds=[{"title": "🔭 Today's topics", "description": "\n\n".join(lines)[:4000], "color": GREEN,
                  "url": run_url()}], buttons=btns)


def script(s: dict, critic: dict, problems: list[str]) -> None:
    tag = re.compile(r"\[([^\]]+)\]")
    narration = tag.sub(r"*[\1]*", s["narration"])
    shots = " → ".join(b["shot"] for b in s["beats"])
    srcs = "\n".join(f"[{x['title'][:70]}]({x['url']})" for x in s["sources"][:4])
    words = len(tag.sub(" ", s["narration"]).split())
    desc = (f"{narration}\n\n**Shots:** {shots}\n**Words:** {words} (~{round(words / 2)}s) · **Critic:** {critic.get('verdict')}"
            f"\n\n**Sources**\n{srcs}" + (f"\n\n⚠️ {'; '.join(problems)}" if problems else ""))
    rid = run_id()
    post(embeds=[{"title": f"📝 {s['title']}", "description": desc[:4000], "color": GREEN, "url": run_url()}],
         buttons=[_btn("✅ Approve → make reel", f"approve|{rid}", 3),
                  _btn("✏️ Weak hook", f"revise|{rid}|hook"), _btn("✏️ Too long", f"revise|{rid}|long"),
                  _btn("✏️ Check facts", f"revise|{rid}|facts"), _btn("🔄 Different topic", "rescout|0", 4)])


def reel(title: str, video_url: str, duration: float, credits: int) -> None:
    rid = run_id()
    post(content=f"🎬 **{title}**\n{video_url}\n`{duration:.0f}s · {credits:,} ElevenLabs credits`",
         buttons=[_btn("🚀 Publish", f"publish|{rid}", 3), _btn("🎨 Redo visuals", f"redo|{rid}"),
                  _btn("❌ Kill", f"kill|{rid}", 4)])


def error(stage: str, msg: str) -> None:
    post(embeds=[{"title": f"⚠️ {stage} failed", "description": f"{msg[:1500]}\n\n[Open run]({run_url()})", "color": 0xFF3355}],
         buttons=[_btn("🔁 Retry", f"retry|{run_id()}", 1)])
