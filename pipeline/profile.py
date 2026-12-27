"""Channel profiles: one engine, many channels. Everything niche-specific lives in channels/<id>/.

  profile.json  identity, schedule, slots, voice, models, pillars, storage/secret names, prompt variables
  bible.md      the channel bible (pillars, rules, structure, delivery) - prepended to every agent prompt
  persona.md    the creator persona (Writer + Critic)
  formats.json  formats / hook styles / series that rotate between reels
  scout.json    trend sources, keyword filter, spike thresholds, search hints
  look.json     renderer theme, cut-out styles, caption styles, image style, cover textures
  dials.json    owner dials set from Discord (/dial ...); {} = channel defaults
  prompts/<role>.md   optional: replaces the engine prompt pipeline/prompts/<role>.md for this channel

The active channel comes from env CHANNEL (default "ai"). Standard library only, so workflows can call the CLI
before installing anything:

  python3 pipeline/profile.py env            # R2_REELS / R2_STATE / COVERED_FILE / SECRET_SUFFIX lines for $GITHUB_ENV
  python3 pipeline/profile.py list           # channel ids
  python3 pipeline/profile.py due scout "<cron>"      # channels whose daily scout runs on this cron ("" = all)
  python3 pipeline/profile.py due breaking "<cron>"   # channels whose breaking watcher runs on this cron
  python3 pipeline/profile.py due-slots "<cron>"      # "channel:slot:secret_suffix" for posting slots on this cron
  python3 pipeline/profile.py worker-map     # JSON for the Discord Worker (worker/src/channels.json)
  python3 pipeline/profile.py check          # validate every profile + that workflow crons cover every profile
"""
from __future__ import annotations

import json
import os
import re
import sys
from functools import lru_cache
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CHANNELS = Path(os.environ.get("CHANNELS_DIR") or ROOT / "channels")  # CHANNELS_DIR: tests only
PROMPTS = Path(__file__).resolve().parent / "prompts"
DEFAULT_CHANNEL = "ai"
ID_RE = re.compile(r"^[a-z][a-z0-9_]{0,30}$")
VAR_RE = re.compile(r"\{\{(\w+)\}\}")


class ProfileError(RuntimeError):
    pass


def channel_id() -> str:
    return (os.environ.get("CHANNEL") or DEFAULT_CHANNEL).strip().lower()


def list_channels() -> list[str]:
    return sorted(d.name for d in CHANNELS.iterdir() if (d / "profile.json").exists())


def _json(path: Path, default=None):
    if not path.exists():
        if default is None:
            raise ProfileError(f"missing {path}")
        return default
    try:
        return json.loads(path.read_text())
    except json.JSONDecodeError as e:
        raise ProfileError(f"{path} is not valid JSON: {e}") from e


@lru_cache(maxsize=None)
def _load(cid: str) -> dict:
    if not ID_RE.match(cid):
        raise ProfileError(f"bad channel id '{cid}' (lowercase letters, digits, underscore)")
    d = CHANNELS / cid
    if not (d / "profile.json").exists():
        raise ProfileError(f"unknown channel '{cid}' - available: {', '.join(list_channels())}")
    p = _json(d / "profile.json")
    if p.get("id") != cid:
        raise ProfileError(f"channels/{cid}/profile.json has id '{p.get('id')}'")
    p["dir"] = str(d)
    p["formats"] = _json(d / "formats.json")
    p["scout"] = _json(d / "scout.json")
    p["look"] = _json(d / "look.json")
    p["dials"] = _json(d / "dials.json", {})
    pillars = p.get("pillars") or {}
    if not pillars or sum(v["percent"] for v in pillars.values()) != 100:
        raise ProfileError(f"channels/{cid}/profile.json: pillars must add up to 100")
    if p.get("default_pillar", next(iter(pillars))) not in pillars:
        raise ProfileError(f"channels/{cid}/profile.json: default_pillar is not a pillar")
    for name, slot in (p.get("slots") or {}).items():
        if not ID_RE.match(name) or not slot.get("cron") or not slot.get("label"):
            raise ProfileError(f"channels/{cid}/profile.json: slot '{name}' needs an id-like name, cron and label")
    return p


def load(cid: str | None = None) -> dict:
    """The merged profile of a channel (default: the active one)."""
    return _load(cid or channel_id())


# ---------------------------------------------------------------- storage / state names
def storage_prefix(p: dict | None = None) -> str:
    """'' for the original AI channel (keeps today's paths), '<id>/' for every other channel."""
    p = p or load()
    pre = p.get("storage_prefix", p["id"])
    return f"{pre.strip('/')}/" if pre else ""


def reels_prefix(p: dict | None = None) -> str:
    return ("reels/" + storage_prefix(p)).rstrip("/")


def state_prefix(p: dict | None = None) -> str:
    return ("state/" + storage_prefix(p)).rstrip("/")


def covered_file(p: dict | None = None) -> Path:
    p = p or load()
    return ROOT / "data" / storage_prefix(p) / "covered.json"


def secret_suffix(p: dict | None = None) -> str:
    """'' = unprefixed secret names (AI channel); otherwise '_<SUFFIX>' appended to per-channel secret names."""
    p = p or load()
    s = p.get("secret_suffix", p["id"]).strip("_").upper()
    return f"_{s}" if s else ""


def pillar_mix(p: dict | None = None) -> dict[str, int]:
    """Effective pillar mix: the pillar dial if set, else the profile defaults."""
    p = p or load()
    return dict((p.get("dials") or {}).get("pillars") or {k: v["percent"] for k, v in p["pillars"].items()})


# ---------------------------------------------------------------- prompts
# "website clip" visuals (decision 233): channels with "website_clips": true may ask for a recorded scroll of a page;
# other channels get empty text, so their prompts stay exactly as they were.
CLIP_RULES = {False: {"website_clip_rule": "", "critic_clip_rule": ""}, True: {
    "website_clip_rule": ("\n  WEBSITE CLIP: set `clip: true` on a `website` or `screenshot` beat to show the page as a short phone "
                          "recording scrolling like a person instead of a still - only for an official list, register, portal, fee "
                          "table or announcement that the viewer gains from SEEING (rows of approved providers, a fee schedule, a "
                          "portal's service list). `url` must be one of your sources and a public page (no sign-in); `focus` = 2-6 "
                          "words copied from that page where the scroll should stop (e.g. the table heading). Optional `tap` = the exact "
                          "words of the page's link or button the viewer would press (e.g. \"Apply now\") when the line says to apply or "
                          "start there: the clip shows a finger tap on it and opens the next public page (forms are never sent). At most 2 clips per "
                          "reel; a plain claim stays a still `website`/`screenshot` with its `highlight_text`."),
    "critic_clip_rule": (" a `clip: true` beat must be an official list, register, portal, fee table or announcement whose page "
                         "shows the line while scrolling, its `url` one of the sources, its `focus` words really on that page, at "
                         "most 2 per reel - otherwise remove `clip`;")}}


# real logos on AI pictures as an overlay card (decision 236): channels with "logo_overlays": true; empty elsewhere.
LOGO_RULES = {False: {"logo_overlay_rule": "", "critic_logo_rule": ""}, True: {
    "logo_overlay_rule": (" LOGO OVERLAY: when the line is about one named organisation (a company, free zone, regulator or "
                          "authority) and the beat is an AI picture, you may set `logo_overlay` to its exact name: the real logo is "
                          "laid on top of the picture as a small card - never written into `visual_prompt`, which still has no "
                          "logos. Ministries and authorities are fine, their logo carrying the UAE falcon included; never a bare "
                          "state emblem or coat of arms, a ruler or a royal court. At most 3 per reel."),
    "critic_logo_rule": (" a `logo_overlay` must name exactly the organisation the line is about (never its parent or a similar "
                         "name), only on an AI-picture beat, never a bare state emblem, a royal or ruler mark (an authority's own "
                         "logo with the falcon is fine), at most 3 per reel - "
                         "otherwise remove it;")}}


# national flags overlay (decision 281): channels with "flags": true; empty elsewhere.
FLAG_RULES = {False: {"flag_rule": "", "critic_flag_rule": ""}, True: {
    "flag_rule": (" FLAGS: when a line names one or two countries as its subject (two countries linked - moving from Pakistan "
                  "to the UAE, a treaty, flights, money sent home - or one country's own rule or number), set `flags` to their "
                  "codes in the order the line names them (ae UAE, pk Pakistan, sa, qa, om, kw, bh, gb, us, in, cn, tr, eg, bd, ca, "
                  "au, de, my, sg): the real flags are laid on the picture. The FIRST beat of a reel about two countries gets "
                  "both. At most 2 beats per reel. Never for a city or emirate, never on a page capture, map or chart beat, "
                  "never next to war, crime, protest, religion or politics, and never write a flag into `visual_prompt`."),
    "critic_flag_rule": (" `flags` only where the line names those countries as its subject, codes in the order named, at most "
                         "2 beats, never on a page/map/chart beat or next to war, crime, protest, religion or politics - "
                         "otherwise remove them; add both flags to the first beat of a reel about two countries if missing;")}}


def length_rules(p: dict) -> dict:
    """Narration length wording for the engine writer/critic prompts. Engine default 80-100 words; a channel's own
    `narration_words` [min, max] gets the lax Brick & Mortar Global rule (never cut facts or context; decision 253)."""
    nw = p.get("narration_words")
    if not nw:
        return {"narration_length": "Keep the narration to 80–100 spoken words (tags don't count). Split it into 7–10 BEATS.",
                "critic_length": "80–100 spoken words (hard max 105)", "critic_beats": "7–11 beats"}
    lo, hi = nw[:2]
    return {"narration_length": (f"The narration is {lo}-{hi} spoken words (tags don't count) - as long as the story needs: never "
                                 "drop a fact, a step of the argument or the context to make it shorter; cut only filler and "
                                 "repeats. Split it into 7-14 BEATS."),
            "critic_length": (f"{lo}-{hi} spoken words - never cut a fact, a step of the argument or the context to shorten "
                              "the reel, only filler and repeats"),
            "critic_beats": "7-14 beats"}


def _prompt_vars(p: dict) -> dict:
    if str(ROOT) not in sys.path:  # profile.py also runs as a plain script in workflows
        sys.path.insert(0, str(ROOT))
    from pipeline import voice_rules
    return {**CLIP_RULES[bool(p.get("website_clips"))], **LOGO_RULES[bool(p.get("logo_overlays"))], **FLAG_RULES[bool(p.get("flags"))], **length_rules(p),
            **{k: v for k, v in p["scout"].items() if isinstance(v, str)},
            **{k: v for k, v in p.items() if isinstance(v, str)}, **(p.get("prompt_vars") or {}),
            "banned_phrases": voice_rules.prompt_text()}  # engine-wide, one list (voice_rules.py)


def render(text: str, p: dict) -> str:
    vars_ = _prompt_vars(p)

    def sub(m: re.Match) -> str:
        if m.group(1) not in vars_:
            raise ProfileError(f"channel '{p['id']}': prompt variable {{{{{m.group(1)}}}}} is not set "
                               f"(add it to prompt_vars in channels/{p['id']}/profile.json)")
        return vars_[m.group(1)]
    return VAR_RE.sub(sub, text)


def role_prompt(role: str, p: dict | None = None) -> str:
    p = p or load()
    own = Path(p["dir"]) / "prompts" / f"{role}.md"
    return render((own if own.exists() else PROMPTS / f"{role}.md").read_text(), p)


def system_prompt(role: str, p: dict | None = None) -> str:
    """Bible + role prompt (+ persona for Writer/Critic) (+ owner dials, only when any dial is set)."""
    from pipeline import dials  # local import: dials imports this module
    p = p or load()
    d = Path(p["dir"])
    system = (d / "bible.md").read_text() + "\n\n" + role_prompt(role, p)
    if (d / "persona.md").exists() and role in ("writer", "critic"):
        system += "\n\n" + (d / "persona.md").read_text()
    block = dials.prompt_block(p, role)
    return system + ("\n\n" + block if block else "")


# ---------------------------------------------------------------- schedules / worker
def live(p: dict) -> bool:
    """`"enabled": false` in profile.json = a drafted channel: nothing is scheduled for it and it is not in the Worker map,
    but it can still be run by hand (workflow input channel=<id>)."""
    return p.get("enabled", True)


def due(kind: str, cron: str = "") -> list[str]:
    out = []
    for cid in list_channels():
        p = load(cid)
        if not live(p):
            continue
        if kind == "scout":
            c = p.get("daily_scout_utc", "")
        else:
            b = p["scout"].get("breaking") or {}
            c = b.get("cron", "") if b.get("enabled") else ""
        if c and (not cron or c == cron):
            out.append(cid)
    return out


def due_slots(cron: str) -> list[tuple[str, str]]:
    """(channel, slot) pairs whose posting slot fires on this cron."""
    return [(cid, name) for cid in list_channels() if live(load(cid))
            for name, s in (load(cid).get("slots") or {}).items() if s["cron"] == cron]


def worker_map() -> dict:
    """What the Discord Worker needs: which Discord channel is which profile, storage prefix, slots, pillars."""
    chans, default = {}, None
    for cid in list_channels():
        p = load(cid)
        if not live(p) and not p.get("discord_channel_id"):
            continue  # a draft without a Discord channel is unknown to the Worker
        chans[cid] = {"live": live(p), "name": p["name"], "discord_channel_id": p.get("discord_channel_id", ""), "storage": storage_prefix(p),
                      "slots": {k: v.get("say") or v["label"] for k, v in (p.get("slots") or {}).items()},
                      "pillars": list(p["pillars"]), **({"storyboard": True} if p.get("storyboard") else {}),
                      **({"clocks": p["clocks"]} if p.get("clocks") else {})}
        if p.get("discord_default"):
            default = cid
    return {"default": default or DEFAULT_CHANNEL, "channels": chans}


def check() -> list[str]:
    problems = []
    wf = ROOT / ".github" / "workflows"
    texts = {n: (wf / n).read_text() for n in ("daily.yml", "breaking.yml", "scheduler.yml")}
    defaults = 0
    for cid in list_channels():
        try:
            p = load(cid)
            for role in ("scout", "writer", "critic"):
                system_prompt(role, p)
        except ProfileError as e:
            problems.append(str(e))
            continue
        defaults += bool(p.get("discord_default"))
        if not live(p):  # drafted channel: files must be valid, schedules and Discord come at go-live
            continue
        if not p.get("discord_default") and not p.get("discord_channel_id"):
            problems.append(f"{cid}: set discord_channel_id in profile.json (only the default channel may leave it blank)")
        need = [("daily.yml", p.get("daily_scout_utc"))] + [("scheduler.yml", s["cron"]) for s in (p.get("slots") or {}).values()]
        b = p["scout"].get("breaking") or {}
        if b.get("enabled"):
            need.append(("breaking.yml", b.get("cron")))
        for name, cron in need:
            if cron and f"cron: '{cron}'" not in texts[name]:
                problems.append(f"{cid}: cron '{cron}' is not in .github/workflows/{name} - add a `- cron: '{cron}'` line")
    if defaults != 1:
        problems.append(f"exactly one channel must have discord_default: true (found {defaults})")
    committed = ROOT / "worker" / "src" / "channels.json"
    if not committed.exists() or json.loads(committed.read_text()) != worker_map():
        problems.append("worker/src/channels.json is out of date - run: python3 pipeline/profile.py worker-map > worker/src/channels.json")
    return problems


def main(argv: list[str]) -> int:
    cmd = argv[0] if argv else "env"
    if cmd == "env":
        p = load()
        print(f"CHANNEL={p['id']}\nR2_REELS={reels_prefix(p)}\nR2_STATE={state_prefix(p)}\n"
              f"COVERED_FILE={covered_file(p).relative_to(ROOT)}\nSECRET_SUFFIX={secret_suffix(p)}")
    elif cmd == "list":
        print(" ".join(list_channels()))
    elif cmd == "due":
        print(" ".join(due(argv[1], argv[2] if len(argv) > 2 else "")))
    elif cmd == "due-slots":
        print(" ".join(f"{c}:{s}:{secret_suffix(load(c))}" for c, s in due_slots(argv[1] if len(argv) > 1 else "")))
    elif cmd == "worker-map":
        print(json.dumps(worker_map(), indent=2, ensure_ascii=False))
    elif cmd == "check":
        problems = check()
        print("\n".join(problems) or f"profiles OK: {', '.join(list_channels())}")
        return 1 if problems else 0
    else:
        print(__doc__)
        return 2
    return 0


if __name__ == "__main__":
    sys.path.insert(0, str(ROOT))
    try:
        sys.exit(main(sys.argv[1:]))
    except ProfileError as e:
        print(f"profile error: {e}", file=sys.stderr)
        sys.exit(1)
