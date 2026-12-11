"""Redo must change something (owner, 11 Dec: "redo brings the same back")."""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from pipeline import reedit  # noqa: E402


def test_redo_that_finds_nothing_asks_claude_again_with_what_failed(monkeypatch):
    calls = []

    def fake(edl, script, spec, feedback, failed=""):
        calls.append((spec, failed))
        return {"_note": "no real photo fits"} if not failed else {"3": "new visual"}
    monkeypatch.setattr(reedit, "_apply_shot", fake)
    assert reedit.apply_shot({}, {}, "shot:3:redo", "") == {"3": "new visual"}
    assert calls == [("shot:3:redo", ""), ("shot:3:redo", "no real photo fits")]
    calls.clear()
    assert reedit.apply_shot({}, {}, "3:photo", "x") == {"_note": "no real photo fits"} and calls == [("3:photo", "")]  # only Redo


def test_new_search_skips_the_shots_own_picture_and_the_cover(tmp_path, monkeypatch):
    from PIL import Image
    monkeypatch.setattr(reedit, "PUB", tmp_path)
    for name, colour in (("cover.png", "red"), ("a.png", "blue"), ("b.png", "green"), ("c.png", "white"), ("far.png", "black")):
        im = Image.new("RGB", (64, 64), colour)
        im.paste(Image.new("RGB", (32, 64), "grey"), (0, 0) if name != "a.png" else (32, 0))
        im.save(tmp_path / name)
    edl = {"shots": [{"type": "cover", "src": "cover.png"}, {"src": "far.png"}, {"src": "a.png"}, {"src": "b.png"}, {"src": "c.png"}]}
    used = reedit.used_photos(edl, but=3)
    want = {reedit.R.dhash((tmp_path / n).read_bytes()) for n in ("cover.png", "a.png", "b.png", "c.png")}
    assert want <= used


# --- decision 176: every Redo re-engages Claude and never sends the same prompt or scene again ----------------------

P0 = ("Bright Dubai advisory office in daylight, two Emirati and expatriate professionals at a desk reviewing a printed "
      "ownership diagram of boxes and lines, Dubai Marina towers visible through floor-to-ceiling window, realistic "
      "editorial photo, no text, no logos")


def _board_env(tmp_path, monkeypatch, shots, beats, board=None):
    import json
    for d in ("work", "gen", "pub"):
        (tmp_path / d).mkdir(exist_ok=True)
    monkeypatch.setattr(reedit, "WORK", tmp_path / "work")
    monkeypatch.setattr(reedit, "GEN", tmp_path / "gen")
    monkeypatch.setattr(reedit, "PUB", tmp_path / "pub")
    monkeypatch.setattr(reedit.mr, "ElevenLabs", lambda: None)
    (tmp_path / "work" / "board_prev.json").write_text(json.dumps(board or {"order": list(range(len(shots)))}))
    edl = {"shots": shots, "words": [{"text": "Your", "start": 0.0, "end": 0.3}, {"text": "shareholders", "start": 0.4, "end": 1.0}]}
    return edl, {"title": "Who owns your company", "beats": beats}


def _fake_claude(monkeypatch, answers, tasks):
    import pipeline.claude_cli as cc

    def run(role, task, schema, **kw):
        tasks.append(task)
        return answers.pop(0)
    monkeypatch.setattr(cc, "run_agent", run)


def _fake_images(monkeypatch, made):
    from pipeline import assets

    def ai_image(el, prompt, out, **kw):
        made.append((prompt, kw))
        return {"src": out.name + ".png", "credits": 330}
    monkeypatch.setattr(assets, "ai_image", ai_image)


def _shots(n=3):
    return [{"type": "image", "src": f"gen/beat{k}.png", "start": float(k), "end": k + 1.0} for k in range(n)]


def test_ai_image_redo_always_rewrites_the_prompt(tmp_path, monkeypatch):
    edl, script = _board_env(tmp_path, monkeypatch, _shots(), [{"visual_prompt": "Dubai Creek abra at dawn"}, {"visual_prompt": P0},
                                                               {"visual_prompt": "Notary stamping a contract, close-up"}])
    tasks, made = [], []
    lazy = {"action": "image", "text": P0 + ". A clearly different take: seen from street level", "note": "new angle"}
    fresh = {"action": "image", "text": "Close-up of a UAE trade licence renewal counter, hands passing an ID card across glass",
             "note": "the counter, not a desk meeting"}
    _fake_claude(monkeypatch, [lazy, fresh], tasks)
    _fake_images(monkeypatch, made)
    out = reedit.apply_shot(edl, script, "shot:1:redo", "")
    assert "1" in out and "Redo" in out["1"]
    assert [p for p, _ in made] == [fresh["text"]]  # ONE picture, from the rewritten prompt
    assert made[0][1].get("reuse") is False and "refs" not in made[0][1]  # no library reuse, no reference picture
    assert P0 in tasks[0] and "Dubai Creek abra" in tasks[0]  # it saw the current prompt and the neighbour's
    assert "REJECTED" in tasks[1]
    import json
    rec = json.loads((tmp_path / "work" / "attempt.json").read_text())["1"]
    assert rec == {"action": "image", "text": fresh["text"], "before": P0}


def test_redo_never_spends_on_a_near_identical_prompt(tmp_path, monkeypatch):
    edl, script = _board_env(tmp_path, monkeypatch, _shots(), [{"visual_prompt": "x"}, {"visual_prompt": P0}, {"visual_prompt": "y"}])
    tasks, made = [], []
    lazy = {"action": "image", "text": P0 + ", wider view", "note": ""}
    _fake_claude(monkeypatch, [dict(lazy), dict(lazy)], tasks)
    _fake_images(monkeypatch, made)
    out = reedit.apply_shot(edl, script, "shot:1:redo", "")
    assert made == [] and set(out) == {"_note"} and len(tasks) == 2  # asked once more, then nothing generated


def test_redo_rejects_the_neighbours_scene(tmp_path, monkeypatch):
    # board 48722008404: shots 7 and 8 were made from the identical prompt
    edl, script = _board_env(tmp_path, monkeypatch, _shots(), [{"visual_prompt": P0}, {"visual_prompt": "Dubai Frame at dusk"},
                                                               {"visual_prompt": "z"}])
    tasks, made = [], []
    _fake_claude(monkeypatch, [{"action": "image", "text": P0, "note": ""},
                               {"action": "image", "text": "Aerial view of Jebel Ali free zone warehouses at noon", "note": ""}], tasks)
    _fake_images(monkeypatch, made)
    reedit.apply_shot(edl, script, "shot:1:redo", "")
    assert [p for p, _ in made] == ["Aerial view of Jebel Ali free zone warehouses at noon"]


def test_photo_redo_never_returns_the_same_photo(tmp_path, monkeypatch):
    from PIL import Image
    shots = [{"type": "photo", "src": f"gen/beat{k}.png", "start": float(k), "end": k + 1.0} for k in range(3)]
    edl, script = _board_env(tmp_path, monkeypatch, shots, [{"query": "Dubai Marina"}, {"query": "DIFC gate building"}, {"query": "Burj Khalifa"}])
    (tmp_path / "pub" / "gen").mkdir()
    for k, c in enumerate(("red", "blue", "green")):
        im = Image.new("RGB", (64, 64), c)
        im.paste(Image.new("RGB", (16, 64), "white"), (16 * k, 0))
        im.save(tmp_path / "pub" / "gen" / f"beat{k}.png")
    own = reedit.R.dhash((tmp_path / "pub" / "gen" / "beat1.png").read_bytes())
    tasks, seen = [], []
    _fake_claude(monkeypatch, [{"action": "photo", "text": "DIFC gate building", "note": ""},  # the same search: rejected
                               {"action": "photo", "text": "Dubai courts building entrance", "note": "the court"}], tasks)

    def real_photo(q, domain, out, used=None, line=""):
        seen.append((q, set(used)))
        return {"src": "new.png", "cut": False, "source": "commons"}
    monkeypatch.setattr(reedit.R, "real_photo", real_photo)
    out = reedit.apply_shot(edl, script, "shot:1:redo", "")
    assert "1" in out and edl["shots"][1]["src"] == "gen/new.png"
    assert [q for q, _ in seen] == ["Dubai courts building entrance"] and own in seen[0][1]


def test_repeated_redos_each_differ_from_every_earlier_attempt(tmp_path, monkeypatch):
    import json
    edl, script = _board_env(tmp_path, monkeypatch, _shots(), [{"visual_prompt": "Dubai Creek abra at dawn"}, {"visual_prompt": P0},
                                                               {"visual_prompt": "Notary stamping a contract, close-up"}])
    p1 = "Empty boardroom chair with a nameplate reading nominee, harsh side light"
    p2 = "Two hands signing a share transfer form on a wooden table, overhead shot"
    p3 = "Corporate registry archive shelves with labelled binders, long corridor view"
    # a lazy Claude keeps drifting back to the earlier pictures: each time the guard sends it back once
    answers = [{"action": "image", "text": P0 + " from a higher vantage point", "note": ""}, {"action": "image", "text": p1, "note": ""},
               {"action": "image", "text": p1 + " at night", "note": ""}, {"action": "image", "text": p2, "note": ""},
               {"action": "image", "text": P0, "note": ""}, {"action": "image", "text": p3, "note": ""}]
    tasks, made = [], []
    _fake_claude(monkeypatch, answers, tasks)
    _fake_images(monkeypatch, made)
    board = json.loads((tmp_path / "work" / "board_prev.json").read_text())
    for _ in range(3):
        assert "1" in reedit.apply_shot(edl, script, "shot:1:redo", "")
        rec = json.loads((tmp_path / "work" / "attempt.json").read_text())["1"]  # what storyboard.update keeps per shot
        board.setdefault("tried", {}).setdefault("1", []).append({**rec, "src": edl["shots"][1]["src"], "checker_after": "looks fine"})
        (tmp_path / "work" / "board_prev.json").write_text(json.dumps(board))
    sent = [p for p, _ in made]
    assert sent == [p1, p2, p3]
    for k, p in enumerate(sent):
        for q in [P0] + sent[:k]:
            assert reedit.similarity(p, q) < reedit.TOO_SIMILAR
    assert p1 in tasks[-1] and p2 in tasks[-1]  # the last Redo saw every earlier prompt


def test_storyboard_keeps_each_attempt_in_the_board_history(tmp_path, monkeypatch):
    import json
    from pipeline import storyboard as sb
    work, gen = tmp_path / "work", tmp_path / "gen"
    work.mkdir(), gen.mkdir()
    monkeypatch.setattr(sb, "WORK", work)
    monkeypatch.setattr(sb, "GEN", gen)
    monkeypatch.setenv("BOARD_ID", "1")
    edl = {"shots": [{"type": "image", "src": "gen/beat1_redo0.png", "start": 0, "end": 2}], "words": []}
    (gen / "edl.json").write_text(json.dumps(edl))
    (work / "script.json").write_text("{}")
    (work / "changed.json").write_text(json.dumps({"0": "Redo: a new scene"}))
    (work / "attempt.json").write_text(json.dumps({"0": {"action": "image", "text": "new prompt", "before": "old prompt"}}))
    (work / "board_prev.json").write_text(json.dumps({"cards": {"0": "m"}, "order": [0], "thread": "t"}))
    monkeypatch.setattr(sb, "stills", lambda edl, idx: {})
    monkeypatch.setattr(sb, "_api", lambda *a, **k: {})
    monkeypatch.setattr(sb, "move_render_to_bottom", lambda *a: None)
    monkeypatch.setattr(sb, "card", lambda *a, **k: ("", []))
    monkeypatch.setattr(sb.desk, "note", lambda *a, **k: None)
    monkeypatch.setattr(sb.discord, "run_id", lambda: "9")
    sb.update()
    row = json.loads((work / "board.json").read_text())["tried"]["0"][-1]
    assert row["text"] == "new prompt" and row["before"] == "old prompt" and row["src"] == "gen/beat1_redo0.png"
