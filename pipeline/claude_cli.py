"""Run Claude Code headless (on the Max subscription via CLAUDE_CODE_OAUTH_TOKEN) and get validated JSON back."""
from __future__ import annotations

import json
import os
import re
import subprocess

from pipeline import profile


class ClaudeError(RuntimeError):
    pass


HELPER = "claude-opus-5-5"  # the model for Claude Code's helper calls (web-page reading, background work); see _run
USAGE: list[dict] = []  # one row per finished call (role, model, effort, seconds, tokens, cost) - read by model_compare.py


def setting(key: str) -> dict:
    """Per-role map from the channel profile: `claude_models` or `claude_effort` (decision 217). A side-by-side test
    overrides either map for one run with env CLAUDE_MODELS_JSON / CLAUDE_EFFORT_JSON (pipeline/model_compare.py)."""
    m = dict(profile.load().get(key) or {})
    env = os.environ.get({"claude_models": "CLAUDE_MODELS_JSON", "claude_effort": "CLAUDE_EFFORT_JSON"}[key])
    if env:
        m = json.loads(env)
    return {k: v for k, v in m.items() if k != "note" and v}


def run_agent(role: str, task: str, schema: dict, tools: str = "WebSearch,WebFetch", timeout: int = 900,
              system: str | None = None, add_dirs: tuple[str, ...] = (), max_turns: int = 40) -> dict:
    """system=None -> channel bible + engine role prompt (+ persona, + owner dials) of the active channel.
    Pass `system` for small utility agents (e.g. vision checks)."""
    if system is None:
        system = profile.system_prompt(role, profile.load())
    try:
        return _run(role, task, schema, tools, timeout, system, add_dirs, max_turns)
    except ClaudeError as e:
        # a model the subscription does not serve (yet) must not stop a reel: once, the same call on Opus (decision 212)
        if os.environ.get("CLAUDE_MODEL") or not re.search(r"model|not.?found|not available|invalid|unsupported|access", str(e), re.I):
            raise
        tried = setting("claude_models").get(role)
        if not tried or tried in ("opus", HELPER):
            raise
        print(f"[claude] {role}: model {tried} refused ({str(e)[:160]}) - this call runs on opus")
        os.environ["CLAUDE_MODEL"], os.environ["CLAUDE_HELPER_MODEL"] = "opus", HELPER
        try:
            return _run(role, task, schema, tools, timeout, system, add_dirs, max_turns)
        finally:
            os.environ.pop("CLAUDE_MODEL", None)
            os.environ.pop("CLAUDE_HELPER_MODEL", None)


def _run(role: str, task: str, schema: dict, tools: str, timeout: int, system: str, add_dirs: tuple[str, ...],
         max_turns: int) -> dict:
    cmd = [
        "claude", "-p", task,
        "--output-format", "json",
        "--json-schema", json.dumps(schema),
        "--append-system-prompt", system,
        "--tools", tools,
        "--allowedTools", tools,
        "--max-turns", str(max_turns),
    ]
    for d in add_dirs:
        cmd += ["--add-dir", d]
    model = os.environ.get("CLAUDE_MODEL") or setting("claude_models").get(role)
    if model:
        cmd += ["--model", model]
    # thinking effort per role (decision 217): low / medium / high / xhigh / max; empty = the CLI's default, as before
    effort = setting("claude_effort").get(role)
    if effort:
        cmd += ["--effort", effort]
    if not os.environ.get("CLAUDE_CODE_OAUTH_TOKEN") and not os.environ.get("ANTHROPIC_API_KEY"):
        raise ClaudeError("CLAUDE_CODE_OAUTH_TOKEN secret is missing or empty in GitHub (Settings > Secrets > Actions)")
    # Everything on the same Opus model (owner, 11 Dec, decision 202): Claude Code hands fetched web pages and other
    # background work to its small "Haiku" model, so the sources a script is checked against were read by Haiku. These
    # settings point that helper, and any sub-agent, at HELPER (a full model name is required for them).
    helper = os.environ.get("CLAUDE_HELPER_MODEL") or setting("claude_models").get("helper") or HELPER
    env = {**os.environ, "ANTHROPIC_DEFAULT_HAIKU_MODEL": helper, "CLAUDE_CODE_SUBAGENT_MODEL": helper,
           "CLAUDE_CODE_SUBAGENT_MODEL_FORCE": "1"}
    p = subprocess.run(cmd, capture_output=True, text=True, timeout=timeout, env=env)
    try:
        early = json.loads(p.stdout)
        if early.get("is_error"):
            msg = early.get("result", "")[:800]
            if "401" in msg or "authenticate" in msg.lower():
                t = os.environ.get("CLAUDE_CODE_OAUTH_TOKEN", "")
                msg += (
                    f"\nToken shape check (value not shown): length={len(t)}, "
                    f"starts_with_sk-ant-oat01={t.startswith('sk-ant-oat01-')}, "
                    f"has_whitespace_or_newline={any(c.isspace() for c in t)}, "
                    f"has_quotes={chr(34) in t or chr(39) in t}. Expected: ~108 chars, True, False, False."
                )
            raise ClaudeError(f"{role}: {msg}")
    except json.JSONDecodeError:
        pass
    if p.returncode != 0:
        raise ClaudeError(f"{role} failed ({p.returncode}): {p.stderr[-1500:] or p.stdout[-1500:]}")
    try:
        out = json.loads(p.stdout)
    except json.JSONDecodeError as e:
        raise ClaudeError(f"{role}: non-JSON output: {p.stdout[-800:]}") from e
    if out.get("is_error"):
        raise ClaudeError(f"{role}: {out.get('result', '')[:800]}")
    # each model with what it read / wrote (owner, 11 Dec: "see what Haiku is doing"): Claude Code's web tools hand the
    # pages they fetch to its small model, so a second name here shows how much of the reading that model did
    def _use(u: dict) -> str:
        if not isinstance(u, dict):
            return ""
        read = sum(int(u.get(k) or 0) for k in ("inputTokens", "cacheReadInputTokens", "cacheCreationInputTokens"))
        return f" ({read // 1000}k in / {int(u.get('outputTokens') or 0) // 1000}k out" + (f", {u['webSearchRequests']} searches" if u.get("webSearchRequests") else "") + ")"
    models = ", ".join(f"{m}{_use(u)}" for m, u in (out.get("modelUsage") or {}).items()) or "?"
    cost = out.get("total_cost_usd")
    print(f"[claude] {role}: model {models} · {out.get('num_turns', '?')} turns · {out.get('duration_ms', 0) // 1000}s"
          + (f" · effort {effort}" if effort else "") + (f" · ${cost:.2f} list price" if isinstance(cost, (int, float)) else ""))
    mu = out.get("modelUsage") or {}
    USAGE.append({"role": role, "model": model or "default", "effort": effort or "default",
                  "seconds": round((out.get("duration_ms") or 0) / 1000), "turns": out.get("num_turns"),
                  "cost_usd": cost if isinstance(cost, (int, float)) else None,
                  "tokens_in": sum(int(u.get(k) or 0) for u in mu.values() if isinstance(u, dict)
                                   for k in ("inputTokens", "cacheReadInputTokens", "cacheCreationInputTokens")),
                  "tokens_out": sum(int(u.get("outputTokens") or 0) for u in mu.values() if isinstance(u, dict))})
    data = out.get("structured_output")
    if data is None:
        txt = (out.get("result") or "").strip().removeprefix("```json").removesuffix("```")
        data = json.loads(txt)
    return data
