"""Workflow files GitHub would reject: a broken file makes every run of it fail instantly (0 jobs)."""
import re
from pathlib import Path

import yaml

WF = Path(__file__).resolve().parent.parent / ".github" / "workflows"


def _exprs(node):
    if isinstance(node, dict):
        for k, v in node.items():
            if k == "if" and isinstance(v, str):
                yield v
            yield from _exprs(v)
    elif isinstance(node, list):
        for v in node:
            yield from _exprs(v)
    elif isinstance(node, str):
        yield from re.findall(r"\$\{\{(.*?)\}\}", node)


def test_workflow_expressions_have_balanced_quotes_and_brackets():
    for f in sorted(WF.glob("*.yml")):
        d = yaml.safe_load(f.read_text())
        assert isinstance(d, dict) and d.get("jobs"), f"{f.name}: not a workflow"
        for e in _exprs(d):
            assert e.count("'") % 2 == 0, f"{f.name}: unbalanced quote in expression: {e}"
            assert e.count("(") == e.count(")"), f"{f.name}: unbalanced brackets in expression: {e}"


def test_dispatch_inputs_within_github_limit():
    for f in sorted(WF.glob("*.yml")):
        d = yaml.safe_load(f.read_text())
        inputs = ((d.get(True) or d.get("on") or {}).get("workflow_dispatch") or {}) or {}
        inputs = inputs.get("inputs") or {} if isinstance(inputs, dict) else {}
        assert len(inputs) <= 25, f"{f.name}: {len(inputs)} inputs (GitHub allows 25)"
