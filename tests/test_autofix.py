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


def _update_env(tmp_path, monkeypatch, verdicts, shot="shot:1:redo", old_notes=None):
    work, gen = tmp_path / "work", tmp_path / "gen"
    work.mkdir(exist_ok=True)
    gen.mkdir(exist_ok=True)
    monkeypatch.setattr(sb, "WORK", work)
    monkeypatch.setattr(sb, "GEN", gen)
    monkeypatch.setenv("BOARD_ID", "1")
    monkeypatch.setenv("SHOT", shot)
    edl = {"shots": [{"type": "image", "src": f"gen/b{k}.jpg", "start": 2 * k, "end": 2 * k + 2} for k in range(3)], "words": []}
    (gen / "edl.json").write_text(json.dumps(edl))
    (work / "script.json").write_text("{}")
    (work / "changed.json").write_text(json.dumps({"1": "Redo: a graphic"}))
    (work / "board_prev.json").write_text(json.dumps({"cards": {"0": "m0", "1": "m1", "2": "m2"}, "order": [0, 1, 2], "thread": "t",
                                                       "notes": old_notes or {}}))
    seen = {"context": [], "patched": []}
    monkeypatch.setattr(sb, "stills", lambda edl, idx: {i: tmp_path / f"s{i}.png" for i in idx})

    def review(edl, script, files, context=None):
        seen["context"].append(sorted(context or []))
        return {i: verdicts.get(i, "") for i in files if i not in (context or set())}
    monkeypatch.setattr(sb, "review", review)
    monkeypatch.setattr(sb, "_api", lambda m, path, *a, **k: seen["patched"].append(path) or {})
    monkeypatch.setattr(sb, "move_render_to_bottom", lambda *a: None)
    monkeypatch.setattr(sb, "card", lambda *a, **k: ("", []))
    monkeypatch.setattr(sb.desk, "note", lambda *a, **k: None)
    monkeypatch.setattr(sb.discord, "run_id", lambda: "9")
    monkeypatch.setattr(sb, "auto_fix", lambda *a, **k: {})
    return work, seen


def test_a_neighbours_stale_note_is_checked_again_after_a_change(tmp_path, monkeypatch):
    work, seen = _update_env(tmp_path, monkeypatch, {1: ""}, old_notes={"2": "the same metro as shot 2, right after it"})
    sb.update()
    assert seen["context"] == [[0]]  # shot 2 had a note: checked in full; clean shot 0 only for context
    notes = json.loads((work / "board.json").read_text())["notes"]
    assert "2" not in notes  # the repetition note is gone with the repeated picture
    assert "/channels/t/messages/m2" in seen["patched"]


def test_the_storyboard_step_knows_a_redo_and_retries_it(tmp_path, monkeypatch):
    work, seen = _update_env(tmp_path, monkeypatch, {1: "still wrong"})
    called = []
    monkeypatch.setattr(sb, "auto_fix", lambda *a, **k: called.append(k.get("rounds")) or {})
    sb.update()
    assert called == [sb.AUTO_ROUNDS - 1]
    work, seen = _update_env(tmp_path, monkeypatch, {1: "still wrong"}, shot="shot:1:upload")
    called.clear()
    monkeypatch.setattr(sb, "auto_fix", lambda *a, **k: called.append(1) or {})
    sb.update()
    assert called == []  # the owner's own upload is never retried
