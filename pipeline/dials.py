"""Owner dials: per-channel settings changed from Discord (/profile, /dial ...), every change logged.

Dials live in channels/<id>/dials.json ({} = the channel's defaults, i.e. no change to any prompt or card) and every
change is appended to channels/<id>/CHANGELOG.md (when, who, before -> after) and echoed in Discord.

  pillars      {"news": 50, ...}            /dial pillar <name> <percent>   (the others rescale to 100)
  tone         premium | energetic | calm   /dial tone <...|default>
  cta          text                         /dial cta <text|off>
  focus        {"text", "scouts_left"}      /dial focus <topic|off> [scouts]
  series_off   ["NAME", ...]                /dial series <on|off> <name>
  sensitivity  strict | standard            /dial sensitivity <strict|standard>

CLI (used by .github/workflows/dial.yml; values via env DIAL_NAME / DIAL_VALUE / DIAL_VALUE2 / DIAL_WHO):
  python pipeline/dials.py show              # post the /profile card
  python pipeline/dials.py set | reset       # change files + write the Discord message to work/dial_msg.txt
  python pipeline/dials.py say               # post that message (after the workflow committed the change)
  python pipeline/dials.py tick-focus        # one scout used; prints "changed" when dials.json was updated
"""
from __future__ import annotations

import argparse
import json
import sys
from datetime import datetime, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from pipeline import profile  # noqa: E402

TONES = {
    "premium": "confident, premium, warm and measured - authority without hype; few exclamation marks; 3-5 delivery tags",
    "energetic": "high-energy, punchy and urgent - fast rhythm, strong punches; 5-8 delivery tags",
    "calm": "calm, clear and reassuring - explains rather than shouts; no exclamation marks; 2-4 gentle delivery tags",
}
SENSITIVITY = {
    "strict": ("STRICT - only stories whose core claim is confirmed by multiple reputable outlets or an official/primary "
               "source. Scout: do not propose single-source or disputed stories. Writer: no sensational or fear-driven "
               "framing, no speculation. Critic: remove sensational wording and flag anything not fully confirmed."),
}


class DialError(ValueError):
    pass


# Simple choice dials: name -> (choices, the default that clears the dial). edit/pace steer the editor (build_edl),
# visuals/length steer the writer + critic.
CHOICE_DIALS = {
    "edit": (("crisp", "newsroom", "punchy", "explainer", "documentary"), "auto"),
    "pace": (("fast", "relaxed"), "normal"),
    "visuals": (("real", "illustrated"), "balanced"),
    "length": (("short", "long"), "standard"),
}
VISUALS = {
    "real": "REAL-FIRST - at least 70% of beats are real-world shots (website, photo, logo, person, stat); an AI "
            "picture only when nothing real exists for that beat",
    "illustrated": "ILLUSTRATED - up to half the beats may be AI pictures when they explain the idea better; real "
                   "brands, people and places still always get real visuals",
}
LENGTH = {
    "short": "SHORT - 55-70 spoken words, 6-7 beats (about 25-30 seconds). This replaces the usual word count",
    "long": "LONG - 105-125 spoken words, 10-12 beats (about 50-58 seconds). This replaces the usual word count",
}


def _d(p: dict) -> dict:
    return p.get("dials") or {}


def mix_text(mix: dict) -> str:
    return " / ".join(f"{k} {v}" for k, v in mix.items())


def series_state(p: dict) -> dict[str, bool]:
    off = set(_d(p).get("series_off") or [])
    return {name: name not in off for name in p["formats"].get("series", {})}


def focus_text(p: dict) -> str:
    f = _d(p).get("focus") or {}
    return f.get("text", "") if f.get("scouts_left", 0) > 0 else ""


def active(p: dict) -> list[str]:
    """Short labels of the dials that differ from the channel defaults (shown on script cards)."""
    d, out = _d(p), []
    if d.get("pillars"):
        out.append("mix: " + mix_text(d["pillars"]))
    if d.get("tone"):
        out.append(f"tone: {d['tone']}")
    if d.get("sensitivity") == "strict":
        out.append("sensitivity: strict")
    if d.get("cta"):
        out.append(f"CTA: {d['cta']}")
    if focus_text(p):
        out.append(f"focus: {focus_text(p)} ({d['focus']['scouts_left']} scouts left)")
    if d.get("series_off"):
        out.append("series off: " + ", ".join(d["series_off"]))
    out += [f"{k}: {d[k]}" for k in CHOICE_DIALS if d.get(k)]
    return out


def prompt_block(p: dict, role: str) -> str:
    """Extra system-prompt section for the agents. Empty when no dial is set, so defaults change nothing."""
    d, lines = _d(p), []
    if d.get("pillars"):
        lines.append("- Pillar mix (replaces the percentages in the channel bible): "
                     + ", ".join(f"`{k}` {v}%" for k, v in d["pillars"].items())
                     + ". A pillar at 0% is switched off - never propose or write it.")
    if d.get("tone") in TONES:
        lines.append(f"- Tone: {d['tone'].upper()} - {TONES[d['tone']]}. This replaces the bible's default energy.")
    if d.get("sensitivity") in SENSITIVITY:
        lines.append(f"- Sensitivity: {SENSITIVITY[d['sensitivity']]}")
    if d.get("cta") and role in ("writer", "critic"):
        lines.append(f"- Call to action: this line is added to every caption automatically: \"{d['cta']}\". Let the "
                     "share line / last spoken line lead into it; do not repeat it in `caption`.")
    if d.get("series_off") and role in ("writer", "critic"):
        lines.append("- Series switched off (never use): " + ", ".join(d["series_off"]))
    if d.get("visuals") in VISUALS and role in ("writer", "critic"):
        lines.append(f"- Visual mix: {VISUALS[d['visuals']]}.")
    if d.get("length") in LENGTH and role in ("writer", "critic"):
        lines.append(f"- Length: {LENGTH[d['length']]}.")
    if not lines:
        return ""
    return ("# Owner dials (set by the owner from Discord - they override the channel bible where they differ)\n"
            + "\n".join(lines))


# ---------------------------------------------------------------- changes
def rebalance(mix: dict[str, int], name: str, percent: int) -> dict[str, int]:
    """Set one pillar to percent; the others keep their proportions and rescale so the total stays 100."""
    if name not in mix:
        raise DialError(f"Unknown pillar `{name}`. Pillars: {', '.join(mix)}")
    if not 0 <= percent <= 100:
        raise DialError("Percent must be between 0 and 100.")
    others = {k: v for k, v in mix.items() if k != name}
    rest, total = 100 - percent, sum(others.values())
    if not others and percent != 100:
        raise DialError("This channel has one pillar; it stays at 100.")
    scaled = {k: (v * rest / total if total else rest / len(others)) for k, v in others.items()}
    out = {k: int(scaled[k]) for k in others}
    for k in sorted(others, key=lambda k: scaled[k] - out[k], reverse=True)[: rest - sum(out.values())]:
        out[k] += 1  # hand the rounding remainder to the largest fractions
    return {k: (percent if k == name else out[k]) for k in mix}


def change(p: dict, dial: str, value: str = "", value2: str = "") -> tuple[dict, str, str, str]:
    """Returns (new dials, what, before, after). Raises DialError with a message for the owner."""
    d = json.loads(json.dumps(_d(p)))
    value, value2 = (value or "").strip(), (value2 or "").strip()
    if dial == "pillar":
        before = profile.pillar_mix(p)
        try:
            pct = int(float(value2))
        except ValueError:
            raise DialError("Give a percent, e.g. `/dial pillar news 50`.") from None
        after = rebalance(before, value.lower(), pct)
        defaults = {k: v["percent"] for k, v in p["pillars"].items()}
        d.pop("pillars", None) if after == defaults else d.__setitem__("pillars", after)
        return d, f"pillar {value.lower()}", mix_text(before), mix_text(after)
    if dial == "tone":
        v = value.lower()
        if v not in (*TONES, "default"):
            raise DialError(f"Tone must be one of: {', '.join(TONES)}, default.")
        before = d.get("tone") or "default"
        d.pop("tone", None) if v == "default" else d.__setitem__("tone", v)
        return d, "tone", before, v
    if dial == "sensitivity":
        v = value.lower()
        if v not in ("strict", "standard"):
            raise DialError("Sensitivity must be strict or standard.")
        before = d.get("sensitivity") or "standard"
        d.pop("sensitivity", None) if v == "standard" else d.__setitem__("sensitivity", v)
        return d, "sensitivity", before, v
    if dial == "cta":
        before = d.get("cta") or "off"
        off = value.lower() in ("", "off", "none")
        if len(value) > 150:
            raise DialError("Keep the CTA under 150 characters.")
        d.pop("cta", None) if off else d.__setitem__("cta", value)
        return d, "cta", before, "off" if off else value
    if dial == "focus":
        f = d.get("focus") or {}
        before = f"{f['text']} ({f['scouts_left']} scouts left)" if f.get("scouts_left", 0) > 0 else "off"
        if value.lower() in ("", "off", "none"):
            d.pop("focus", None)
            return d, "focus", before, "off"
        try:
            n = max(1, min(30, int(value2 or 3)))
        except ValueError:
            raise DialError("Scouts must be a number, e.g. `/dial focus AI and jobs 3`.") from None
        d["focus"] = {"text": value[:200], "scouts_left": n}
        return d, "focus", before, f"{value[:200]} (next {n} scouts)"
    if dial == "series":
        state = value.lower()
        names = {n.lower(): n for n in p["formats"].get("series", {})}
        if state not in ("on", "off"):
            raise DialError("Use `/dial series on <name>` or `/dial series off <name>`.")
        if value2.lower() not in names:
            raise DialError(f"Unknown series `{value2}`. Series: {', '.join(names.values()) or 'none'}")
        name = names[value2.lower()]
        off = [s for s in d.get("series_off") or [] if s != name]
        before = "off" if name in (d.get("series_off") or []) else "on"
        if state == "off":
            off.append(name)
        d.pop("series_off", None) if not off else d.__setitem__("series_off", off)
        return d, f"series {name}", before, state
    if dial in CHOICE_DIALS:
        opts, default = CHOICE_DIALS[dial]
        v = value.lower()
        if v not in (*opts, default):
            raise DialError(f"{dial.capitalize()} must be one of: {', '.join(opts)}, {default}.")
        before = d.get(dial) or default
        d.pop(dial, None) if v == default else d.__setitem__(dial, v)
        return d, dial, before, v
    raise DialError(f"Unknown dial `{dial}`. Dials: pillar, tone, cta, focus, series, sensitivity, edit, pace, visuals, length.")


def _write(p: dict, d: dict) -> None:
    (Path(p["dir"]) / "dials.json").write_text(json.dumps(d, indent=2, ensure_ascii=False) + "\n")
    profile._load.cache_clear()


def log(p: dict, who: str, what: str, before: str, after: str) -> str:
    stamp = datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M UTC")
    line = f"- {stamp} · **{who or 'someone'}** · {what}: {before} → {after}"
    f = Path(p["dir"]) / "CHANGELOG.md"
    text = f.read_text() if f.exists() else f"# {p['name']} - dial changelog\n\n"
    f.write_text(text.rstrip("\n") + "\n" + line + "\n")
    return line


def set_dial(dial: str, value: str, value2: str, who: str) -> str:
    p = profile.load()
    d, what, before, after = change(p, dial, value, value2)
    if before == after:
        return f"🎚️ **{p['name']}** · {what} is already **{after}** - nothing changed."
    _write(p, d)
    log(p, who, what, before, after)
    return f"🎚️ **{p['name']}** · **{who or 'someone'}** changed **{what}**\n> {before} → **{after}**\nLogged in the channel changelog."


def reset(who: str) -> str:
    p = profile.load()
    if not _d(p):
        return f"🎚️ **{p['name']}** · all dials are already at the channel defaults."
    before = "; ".join(active(p)) or "custom"
    _write(p, {})
    log(p, who, "reset all dials", before, "channel defaults")
    return f"🎚️ **{p['name']}** · **{who or 'someone'}** reset every dial to the channel defaults.\n> was: {before}"


def tick_focus() -> bool:
    """A scout ran: use up one focus scout. True when dials.json changed (the workflow then commits it)."""
    p = profile.load()
    d = json.loads(json.dumps(_d(p)))
    f = d.get("focus")
    if not f or f.get("scouts_left", 0) <= 0:
        return False
    f["scouts_left"] -= 1
    if f["scouts_left"] <= 0:
        d.pop("focus")
        log(p, "bot", "focus", f"{f['text']} (last scout used)", "off")
    _write(p, d)
    return True


def card(p: dict) -> dict:
    """Discord embed for /profile."""
    d = _d(p)
    mix, defaults = profile.pillar_mix(p), {k: v["percent"] for k, v in p["pillars"].items()}
    pill = "\n".join(f"{p['pillars'][k].get('emoji', '•')} `{k}` **{v}%**" + (f" (default {defaults[k]}%)" if v != defaults[k] else "")
                     for k, v in mix.items())
    series = "\n".join(f"{'🟢' if on else '⚪ off ·'} {n}" for n, on in series_state(p).items()) or "none"
    slots = " · ".join(s["label"] for s in (p.get("slots") or {}).values()) or "none"
    theme = p["look"]["theme"]
    models = p.get("claude_models") or {}
    effort = {k: v for k, v in (p.get("claude_effort") or {}).items() if v}
    log_file = Path(p["dir"]) / "CHANGELOG.md"
    recent = [l for l in (log_file.read_text().splitlines() if log_file.exists() else []) if l.startswith("- ")][-3:]
    fields = [
        {"name": "🎯 Pillar mix", "value": pill, "inline": True},
        {"name": "📺 Series", "value": series[:1000], "inline": True},
        {"name": "🎚️ Tone · sensitivity", "value": f"{d.get('tone') or 'channel default'} · {d.get('sensitivity') or 'standard'}"},
        {"name": "✂️ Edit · pace · visuals · length",
         "value": " · ".join(d.get(k) or default for k, (_, default) in CHOICE_DIALS.items())},
        {"name": "📣 CTA", "value": d.get("cta") or "off", "inline": True},
        {"name": "🔎 Focus", "value": active_focus(p), "inline": True},
        {"name": "🔭 Scout sources", "value": "\n".join(f"• {s.get('section') or s['type']}" for s in p["scout"]["sources"])[:1000] or "web search only"},
        {"name": "🎙️ Voice · models", "value": f"{p.get('voice_name', p.get('voice_id', '?'))} · {p.get('tts_model', '')}\n"
                                               + " · ".join(f"{r}: {m}" + (f" ({effort[r]})" if r in effort else "")
                                                            for r, m in models.items() if r != "note")},
        {"name": "🎨 Look", "value": f"primary {theme['primary']} · secondary {theme['secondary']} · accent {theme['accent']}\n"
                                    f"captions: {', '.join(p['look'].get('caption_styles', []))}"},
        {"name": "🗓️ Posting slots", "value": slots[:1000]},
        {"name": "🧾 Last changes", "value": ("\n".join(recent) or "No dial changes yet.")[:1000]},
    ]
    return {"title": f"🎛️ Profile: {p['name']}", "color": int(theme["primary"].lstrip("#"), 16), "fields": fields,
            "footer": {"text": "Change with /dial pillar · tone · cta · focus · series · sensitivity · edit · pace · visuals · length · reset"}}


def active_focus(p: dict) -> str:
    f = _d(p).get("focus") or {}
    return f"{f['text']} ({f['scouts_left']} scouts left)" if focus_text(p) else "off"


MSG = profile.ROOT / "work" / "dial_msg.txt"


def main() -> int:
    """Values come from env (DIAL_NAME, DIAL_VALUE, DIAL_VALUE2, DIAL_WHO) so free text is never parsed as flags."""
    import os
    ap = argparse.ArgumentParser()
    ap.add_argument("action", choices=["show", "set", "reset", "say", "tick-focus"])
    a = ap.parse_args()
    from pipeline import discord
    who = os.environ.get("DIAL_WHO", "")
    if a.action == "tick-focus":
        print("changed" if tick_focus() else "unchanged")
    elif a.action == "show":
        discord.post(embeds=[card(profile.load())])
    elif a.action == "say":  # after the workflow has committed the change
        discord.post(content=MSG.read_text() if MSG.exists() else "🎚️ Dial change failed - see the run log.")
    else:
        try:
            msg = reset(who) if a.action == "reset" else set_dial(os.environ.get("DIAL_NAME", ""), os.environ.get("DIAL_VALUE", ""),
                                                               os.environ.get("DIAL_VALUE2", ""), who)
        except DialError as e:
            msg = f"🎚️ Dial not changed: {e}"
        MSG.parent.mkdir(exist_ok=True)
        MSG.write_text(msg)
        print(msg)
    return 0


if __name__ == "__main__":
    sys.exit(main())
