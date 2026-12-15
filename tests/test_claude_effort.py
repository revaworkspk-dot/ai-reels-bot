"""Per-role effort (decision 217): profile claude_effort -> --effort; empty -> no flag; compare overrides via env."""
import json
import types

from pipeline import claude_cli as C


def _capture(monkeypatch, prof):
    seen = []

    def run(cmd, **kw):
        seen.append(cmd)
        return types.SimpleNamespace(returncode=0, stderr="", stdout=json.dumps(
            {"structured_output": {"ok": True}, "modelUsage": {"m": {"outputTokens": 2000}}, "total_cost_usd": 0.5}))
    monkeypatch.setattr(C.subprocess, "run", run)
    monkeypatch.setattr(C.profile, "load", lambda: prof)
    monkeypatch.setenv("CLAUDE_CODE_OAUTH_TOKEN", "x")
    for k in ("CLAUDE_MODEL", "CLAUDE_MODELS_JSON", "CLAUDE_EFFORT_JSON"):
        monkeypatch.delenv(k, raising=False)
    return seen


def _flag(cmd, name):
    return cmd[cmd.index(name) + 1] if name in cmd else None


def test_effort_from_profile(monkeypatch):
    seen = _capture(monkeypatch, {"claude_models": {"writer": "claude-opus-5-5"}, "claude_effort": {"writer": "medium", "note": "x"}})
    C.run_agent("writer", "t", {}, system="s")
    C.run_agent("critic", "t", {}, system="s")
    assert _flag(seen[0], "--effort") == "medium" and _flag(seen[0], "--model") == "claude-opus-5-5"
    assert "--effort" not in seen[1]
    assert C.USAGE[-2]["effort"] == "medium" and C.USAGE[-2]["tokens_out"] == 2000


def test_no_effort_setting_means_no_flag(monkeypatch):
    seen = _capture(monkeypatch, {"claude_models": {"scout": "opus"}})
    C.run_agent("scout", "t", {}, system="s")
    assert "--effort" not in seen[0]


def test_env_override_for_side_by_side(monkeypatch):
    seen = _capture(monkeypatch, {"claude_models": {"scout": "claude-fable-5-2"}})
    monkeypatch.setenv("CLAUDE_MODELS_JSON", json.dumps({"scout": "claude-opus-5-5"}))
    monkeypatch.setenv("CLAUDE_EFFORT_JSON", json.dumps({"scout": "medium"}))
    C.run_agent("scout", "t", {}, system="s")
    assert _flag(seen[0], "--model") == "claude-opus-5-5" and _flag(seen[0], "--effort") == "medium"
