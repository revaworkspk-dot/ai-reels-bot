"""Decision 284 (owner, 22 Dec): no format lock - every beat picks its visual from its own words, and a Redo can change
the visual's kind and content (the "UAE LLC share classes" board drew "Investor: Profit / Founders: Voting" under
"sab se aham hai" three times)."""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from pipeline import reedit  # noqa: E402


def _w(text, t):
    return {"text": text, "start": t, "end": t + 0.25}


WORDS = [_w(x, k * 0.3) for k, x in enumerate(
    "Investor dhoond rahe Pakistani founders: chalti company ki shart sab se aham hai. Ab mainland LLC".split())]


def _edl():
    return {"words": WORDS, "shots": [
        {"type": "compare", "start": 0.0, "end": 2.0, "left": {"title": "Approved", "rows": ["21 December"]},
         "right": {"title": "Start date", "rows": ["Not announced"]}},
        {"type": "image", "src": "gen/beat3_redo0.png", "start": 2.0, "end": 2.65},
        {"type": "compare", "start": 2.65, "end": 3.6, "left": {"title": "Investor", "rows": ["Profit"]},
         "right": {"title": "Founders", "rows": ["Voting"]}},
        {"type": "photo", "src": "gen/beat3.jpg", "start": 3.6, "end": 9.0},
    ]}


def test_a_split_shot_hears_its_whole_sentence():
    edl = _edl()
    assert reedit.full_sentence(edl, 2) == ("Investor dhoond rahe Pakistani founders: chalti company ki shart sab se aham hai.")


def test_context_tells_the_planner_the_sentence_the_narration_the_length_and_used_graphics():
    edl = _edl()
    script = {"narration": "Chalti company ko 75 percent capital ke maalik approve karein.", "beats": []}
    ctx = reedit.visual_context(edl, script, 2, "sab se aham hai.")
    assert "chalti company ki shart sab se aham hai." in ctx and "75 percent" in ctx
    assert "Too short for a checklist" in ctx and "compare (shot 1)" in ctx


def test_redo_graphics_are_checked_in_code():
    edl = _edl()
    compare = {"action": "graphic", "graphic": {"kind": "compare", "left": {"title": "a"}, "right": {"title": "b"}}}
    assert "needs 3 seconds" in reedit.graphic_problem(edl, 2, compare)       # 0.95 s shot
    assert reedit.graphic_problem(edl, 3, {"action": "graphic", "graphic": {"kind": "compare"}}).startswith("the reel already has a compare")
    stat = {"action": "graphic", "graphic": {"kind": "stat", "value": 75, "suffix": "%", "label": "shareholders ki manzoori"}}
    assert reedit.graphic_problem(edl, 2, stat) == ""
    # the checker said the words don't match: the same kind again is refused
    assert "change the kind" in reedit.graphic_problem(edl, 2, stat, {"action": "stat"}, "voice says X, graphic shows Y")
    assert reedit.graphic_problem(edl, 2, {"action": "photo", "text": "x"}) == ""


def test_a_stat_card_replaces_a_mismatched_comparison(tmp_path, monkeypatch):
    monkeypatch.setattr(reedit, "WORK", tmp_path)
    edl = _edl()
    out = reedit._card_graphic(edl, 2, {"shot": "stat", "value": 75, "suffix": "%", "label": "shareholders ki manzoori"}, "")
    sh = edl["shots"][2]
    assert sh["type"] == "stat" and sh["value"] == 75 and sh["label"] == "shareholders ki manzoori"
    assert "left" not in sh and "right" not in sh and "src" not in sh
    assert "75% shareholders ki manzoori" in out["2"]


def test_a_statement_card_states_the_point(tmp_path, monkeypatch):
    monkeypatch.setattr(reedit, "WORK", tmp_path)
    edl = _edl()
    reedit._card_graphic(edl, 0, {"shot": "statement", "quote": "Chalti company: 75% shareholders ki manzoori"}, "")
    sh = edl["shots"][0]
    assert sh["type"] == "screenshot" and sh["statement"] and sh["quote"].startswith("Chalti company")
    assert reedit._kind_of(sh) == "statement" and "left" not in sh


def test_redo_rejects_a_graphic_the_reel_already_has_and_asks_again(tmp_path, monkeypatch):
    import json
    import pipeline.claude_cli as cc
    (tmp_path / "board").mkdir()
    (tmp_path / "board_prev.json").write_text(json.dumps({"order": [0, 1, 2, 3]}))
    monkeypatch.setattr(reedit, "WORK", tmp_path)
    answers = [{"action": "graphic", "text": "", "note": "table", "graphic": {"kind": "compare", "left": {"title": "a"}, "right": {"title": "b"}}},
               {"action": "graphic", "text": "", "note": "stat", "graphic": {"kind": "stat", "value": 75, "suffix": "%", "label": "shareholders ki manzoori"}}]
    tasks = []
    monkeypatch.setattr(cc, "run_agent", lambda role, task, schema, **kw: (tasks.append(task), answers.pop(0))[1])
    out = reedit.redo_plan(_edl(), {"title": "UAE LLC", "narration": "x"}, 2, "sab se aham hai.", "voice says the condition matters most")
    assert out["graphic"]["kind"] == "stat"
    assert "REJECTED" in tasks[1] and "change the KIND of visual" in tasks[0]


def test_only_per_line_channels_get_the_per_beat_rules(monkeypatch):
    from pipeline import script_engine as se
    monkeypatch.setitem(se.PROFILE, "beat_visuals", "per_line")
    assert se.per_beat()
    monkeypatch.setitem(se.PROFILE, "beat_visuals", "")
    assert not se.per_beat()
    import json
    for ch, want in (("shortlist", "per_line"), ("brickandmortarglobal", "per_line"), ("ai", None)):
        prof = json.loads((Path(__file__).resolve().parent.parent / "channels" / ch / "profile.json").read_text())
        assert prof.get("beat_visuals") == want
