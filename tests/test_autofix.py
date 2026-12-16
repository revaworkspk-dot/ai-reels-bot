"""Decision 235: the storyboard redoes checker-flagged shots on its own (up to 3 tries) before the owner sees them."""
import json

from pipeline import reedit, storyboard as sb


def _env(tmp_path, monkeypatch, verdicts):
    work = tmp_path / "work"
    work.mkdir()
    monkeypatch.setattr(sb, "WORK", work)
    monkeypatch.setattr(sb, "STILLS", work / "board")
    monkeypatch.setattr(sb.profile, "load", lambda: {"frame_review": True})
    monkeypatch.setattr(sb, "stills", lambda edl, idx: {i: tmp_path / f"s{i}.png" for i in idx})
    seen = {"notes": [], "calls": []}

    def apply_shot(edl, script, spec, feedback):
        i = int(spec.split(":")[1])
        seen["notes"].append(json.loads((work / "board_prev.json").read_text())["notes"].get(str(i)))  # the Redo reads the checker
        seen["calls"].append(spec)
        edl["shots"][i]["src"] = f"gen/beat{i}_redo{len(seen['calls'])}.jpg"
        (work / "attempt.json").write_text(json.dumps({str(i): {"action": "image", "text": f"prompt {len(seen['calls'])}"}}))
        return {str(i): f"Redo (fixing the checker): new picture {len(seen['calls'])}"}
    monkeypatch.setattr(reedit, "apply_shot", apply_shot)
    monkeypatch.setattr(sb, "review", lambda edl, script, files, context=None: {i: verdicts[i].pop(0) for i in files if i in verdicts and verdicts[i]})
    edl = {"shots": [{"type": "cover", "start": 0, "end": 2}, {"type": "image", "src": "gen/beat1.jpg", "start": 2, "end": 5},
                     {"type": "image", "src": "gen/beat2.jpg", "start": 5, "end": 8}]}
    return edl, seen, work


def test_a_flagged_shot_is_redone_until_the_checker_is_happy(tmp_path, monkeypatch):
    edl, seen, work = _env(tmp_path, monkeypatch, {1: ["still shows a gavel", ""]})
    notes = {1: "a gavel instead of the DIFC court", 2: ""}
    done = sb.auto_fix(edl, {}, [0, 1, 2], {}, notes)
    assert seen["calls"] == ["shot:1:redo", "shot:1:redo"]  # two tries: the second came back clean
    assert seen["notes"] == ["a gavel instead of the DIFC court", "still shows a gavel"]  # each try is told the latest comment
    assert notes[1] == "" and len(done[1]) == 2
    tried = sb.auto_fix.tried["1"]
    assert [r["checker_after"] for r in tried] == ["still shows a gavel", "looks fine"] and tried[0]["text"] == "prompt 1"
    assert not (work / "board_prev.json").exists() and not (work / "attempt.json").exists()


def test_at_most_three_tries_then_the_owner_decides(tmp_path, monkeypatch):
    edl, seen, _ = _env(tmp_path, monkeypatch, {2: ["bad", "bad", "bad", "bad"]})
    notes = {2: "bad"}
    done = sb.auto_fix(edl, {}, [0, 1, 2], {}, notes)
    assert seen["calls"] == ["shot:2:redo"] * 3 and notes[2] == "bad" and len(done[2]) == 3


def test_covers_and_a_shot_that_cannot_change_are_left_alone(tmp_path, monkeypatch):
    edl, seen, _ = _env(tmp_path, monkeypatch, {})
    monkeypatch.setattr(reedit, "apply_shot", lambda *a: seen["calls"].append(a[2]) or {"_note": "no new idea"})
    notes = {0: "cover words cut", 1: "wrong place"}
    done = sb.auto_fix(edl, {}, [0, 1, 2], {}, notes)
    assert seen["calls"] == ["shot:1:redo"] and "no new picture" in done[1][0] and notes[1] == "wrong place"


def test_it_can_be_switched_off(tmp_path, monkeypatch):
    edl, seen, _ = _env(tmp_path, monkeypatch, {})
    monkeypatch.setenv("BOARD_AUTOFIX", "0")
    assert sb.auto_fix(edl, {}, [1], {}, {1: "bad"}) == {} and seen["calls"] == []
