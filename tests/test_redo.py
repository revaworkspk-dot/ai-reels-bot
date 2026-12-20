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
    want = {reedit.R.dhash((tmp_path / n).read_bytes()) for n in ("cover.png", "far.png", "a.png", "b.png", "c.png")}  # the whole reel (decision 183)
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


# --- decision 177: a changed picture's file is named after the SHOT, never read as a beat ----------------------------

def _split_reel():
    """Beat 0 was cut in two (cover + its picture), so every later shot index is one ahead of its beat."""
    beats = [{"text": "Hook", "visual_prompt": "PROMPT-0"}, {"text": "One", "visual_prompt": "PROMPT-1", "domain": "one.ae"},
             {"text": "Two", "visual_prompt": "PROMPT-2", "domain": "two.ae", "url": "https://two.ae/x"},
             {"text": "Three", "visual_prompt": "PROMPT-3", "domain": "three.ae", "url": "https://three.ae/x"}]
    shots = [{"type": "cover", "start": 0, "end": 2}, {"type": "image", "src": "gen/beat0.jpg", "start": 2, "end": 4},
             {"type": "image", "src": "gen/beat1.jpg", "start": 4, "end": 6}, {"type": "image", "src": "gen/beat2.jpg", "start": 6, "end": 8},
             {"type": "image", "src": "gen/beat3.jpg", "start": 8, "end": 10}]
    return shots, beats


def test_beat_index_reads_only_original_pictures():
    from pipeline.build_edl import beat_index
    assert beat_index({"src": "gen/beat2.jpg"}) == 2 and beat_index({"src": "gen/beat12a.png"}) == 12
    assert beat_index({"src": "gen/beat4_1.png"}) == 4  # a collage item of beat 4
    for changed in ("gen/beat3_fix.jpg", "gen/beat3_redo2.png", "gen/beat3_redo.png", "gen/beat3_fixlogo.svg", "gen/beat3_page.png"):
        assert beat_index({"src": changed}) is None, changed
    assert beat_index({"src": "gen/beat3_fix.jpg", "beat": 2}) == 2  # carried by the change
    assert beat_index({"type": "document"}) is None


def test_a_changed_shot_keeps_its_own_beat_not_the_beat_with_its_shot_number(tmp_path, monkeypatch):
    shots, beats = _split_reel()
    edl, script = _board_env(tmp_path, monkeypatch, shots, beats)
    assert reedit._beat_of(edl["shots"][3], script)["domain"] == "two.ae"
    reedit._set_picture(edl, 3, {"type": "photo", "src": "gen/beat3_fix.jpg"})  # shot 3 shows beat 2
    assert edl["shots"][3]["beat"] == 2
    assert reedit._beat_of(edl["shots"][3], script)["domain"] == "two.ae"  # was three.ae: the file name's 3 read as a beat
    # a picture changed before this fix carries no beat: nothing is better than another beat's site or highlight
    assert reedit._beat_of({"type": "photo", "src": "gen/beat3_fix.jpg"}, script) == {}


def test_a_changed_card_shows_the_instruction_that_made_it(tmp_path, monkeypatch):
    import json
    from pipeline import storyboard
    shots, beats = _split_reel()
    edl, script = _board_env(tmp_path, monkeypatch, shots, beats)
    monkeypatch.setattr(storyboard, "WORK", tmp_path / "work")
    assert "PROMPT-2" in storyboard.describe(3, edl, script)[1]  # untouched: its own beat's prompt
    reedit._set_picture(edl, 3, {"type": "image", "src": "gen/beat3_redo1.png"})
    (tmp_path / "work" / "attempt.json").write_text(json.dumps({"3": {"action": "image", "text": "NEW PROMPT"}}))
    what = storyboard.describe(3, edl, script)[1]
    assert "NEW PROMPT" in what and "PROMPT-3" not in what and "PROMPT-2" not in what
    (tmp_path / "work" / "attempt.json").unlink()  # a later run: the board's history row for this picture
    (tmp_path / "work" / "board_prev.json").write_text(json.dumps({"tried": {"3": [
        {"text": "OLDER", "src": "gen/beat3_redo0.png"}, {"text": "FROM HISTORY", "src": "gen/beat3_redo1.png"}]}}))
    assert "FROM HISTORY" in storyboard.describe(3, edl, script)[1]
    (tmp_path / "work" / "board_prev.json").write_text("{}")  # no record at all: no prompt rather than a wrong one
    assert "PROMPT" not in storyboard.describe(3, edl, script)[1]


def test_a_storyboard_change_never_adds_a_shot(monkeypatch):
    look = {"hook_seconds": 2.6, "max_shot_seconds": 4.0}

    def reel():  # a long web page shot was just changed to a photo: long enough to be cut in two
        return {"shots": [{"type": "photo", "src": "gen/beat0_fix.jpg", "start": 0.0, "end": 9.0},
                          {"type": "image", "src": "gen/beat1.jpg", "start": 9.0, "end": 11.0}],
                "words": [{"text": "w", "start": t / 2, "end": t / 2 + 0.3} for t in range(22)]}
    monkeypatch.setenv("SHOT", "shot:0:photo")
    edl = reel()
    assert reedit.split_now(edl, look) == 0 and len(edl["shots"]) == 2  # card 2's button still means shot 1
    monkeypatch.delenv("SHOT")
    edl = reel()
    assert reedit.split_now(edl, look) == 1 and len(edl["shots"]) == 3  # the render run makes the cut


def test_set_shot_builds_a_collage_from_named_library_photos_only(tmp_path, monkeypatch):
    """Owner, 11 Dec: "bring DIFC back" - shot:<i>:set takes library ids only; a missing or banned id changes nothing."""
    import json
    from pipeline import shared_library as SL
    lib = [{"id": "lib-2", "kind": "photo", "path": "library/shared/photo/lib-2.jpg"},
           {"id": "lib-21", "kind": "photo", "path": "library/shared/photo/lib-21.jpg"}]
    monkeypatch.setattr(SL, "load", lambda: lib)
    monkeypatch.setattr(SL, "mark_used", lambda a: None)

    def fetch(a, out):
        p = out.with_suffix(".jpg")
        p.write_bytes(b"x")
        return p
    monkeypatch.setattr(SL, "fetch", fetch)
    monkeypatch.setattr(reedit, "GEN", tmp_path)
    monkeypatch.setattr(reedit, "_record", lambda *a: None)
    edl = {"shots": [{"start": 0, "end": 3, "type": "photo", "src": "gen/old.jpg"}]}
    spec = {"type": "collage", "elements": [{"lib": "lib-2", "label": "DIFC"}, {"lib": "lib-21", "label": "ADGM"}]}
    out = reedit.set_shot(edl, 0, json.dumps(spec))
    sh = edl["shots"][0]
    assert sh["type"] == "collage" and [e["label"] for e in sh["elements"]] == ["DIFC", "ADGM"]
    assert sh["elements"][1]["src"] == "gen/beat0_set1.jpg" and "src" not in sh and "0" in out
    bad = reedit.set_shot(edl, 0, json.dumps({"type": "photo", "lib": "https://example.org/x.jpg"}))
    assert "_note" in bad and edl["shots"][0]["type"] == "collage"


def test_set_shot_person_puts_the_real_portrait_on_a_board_shot(tmp_path, monkeypatch):
    """Medici board, 12 Dec: Giovanni di Bicci's portrait failed to download, the shot became an AI picture; the
    board can now name the person and get the real portrait back (free). No usable portrait changes nothing."""
    import json
    from pipeline import assets as A
    from pipeline import real_assets as R
    monkeypatch.setattr(reedit, "GEN", tmp_path)
    monkeypatch.setattr(reedit, "_record", lambda *a: None)
    monkeypatch.setattr(R, "single_subject", lambda p, max_ratio=1.15: True)
    monkeypatch.setattr(A, "person_photo", lambda name, out, **k: {"src": "beat3_setperson.png", "source": "Wikimedia Commons · PD"})
    edl = {"shots": [{"start": 0, "end": 3, "type": "image", "src": "gen/beat3.png", "motion": "kenBurns"}]}
    out = reedit.set_shot(edl, 0, json.dumps({"type": "person", "name": "Giovanni di Bicci de' Medici", "role": "Founder"}))
    sh = edl["shots"][0]
    assert sh["type"] == "cutout" and sh["src"] == "gen/beat3_setperson.png" and "motion" not in sh and "0" in out
    monkeypatch.setattr(A, "person_photo", lambda name, out, **k: None)
    assert "_note" in reedit.set_shot(edl, 0, json.dumps({"type": "person", "name": "Nobody"}))


def test_image_bytes_skips_an_html_error_page(monkeypatch):
    """Wikimedia's rate-limit page reached rembg as 'cannot identify image file' (Medici reel, 12 Dec)."""
    from pipeline import assets as A

    class Resp:
        def __init__(self, ct, ok=True):
            self.ok, self.status_code, self.headers, self.content = ok, 200 if ok else 429, {"content-type": ct}, b"IMG"
    calls = []
    monkeypatch.setattr(A.requests, "get", lambda url, **k: calls.append(url) or (Resp("text/html", ok=False) if "thumb" in url else Resp("image/jpeg")))
    monkeypatch.setattr("time.sleep", lambda s: None)
    assert A._image_bytes(["https://x/thumb.jpg", "https://x/full.jpg"]) == b"IMG" and calls[-1].endswith("full.jpg")


def test_story_from_history_never_gets_the_modern_document_graphic():
    """Owner, 11 Dec: a Redo drew a 2026 Dubai certificate for a widow of 200 BC (decision 205)."""
    old = {"title": "A family foundation, 2,200 years old: Epikteta of Thera", "narration": "Around 200 BC on Thera..."}
    now = {"title": "Golden visa for parents", "narration": "Dubai now lets residents sponsor parents."}
    doc = {"action": "graphic", "graphic": {"kind": "document", "doc_title": "Rulebook"}}
    assert reedit.past_story(old) and not reedit.past_story(now)
    assert reedit.period_clash(old, doc) and not reedit.period_clash(now, doc)
    assert not reedit.period_clash(old, {"action": "image", "text": "a marble slab on ancient Thera"})
    assert "SET IN THE PAST" in reedit.period_rules(old) and reedit.period_rules(now) == ""


# --- 15 Dec: "Upload my photo" and Undo on one storyboard shot ---------------------------------------------------------

def _board(tmp_path, monkeypatch):
    from PIL import Image
    gen, work = tmp_path / "gen", tmp_path / "work"
    gen.mkdir(), work.mkdir()
    monkeypatch.setattr(reedit, "PUB", tmp_path)
    monkeypatch.setattr(reedit, "GEN", gen)
    monkeypatch.setattr(reedit, "WORK", work)
    for name, colour in (("beat2.png", "blue"), ("beat5.png", "green"), ("photo.webp", "red")):
        Image.new("RGB", (90, 160), colour).save(gen / name)
    return {"shots": [{"type": "cover", "start": 0, "end": 2.4, "cover": {"text": "FREE ZONES"}},
                      {"type": "image", "src": "gen/beat2.png", "start": 2.4, "end": 5, "beat": 1},
                      {"type": "image", "src": "gen/beat2.png", "start": 5, "end": 7, "beat": 1},  # a twin cut of the same picture
                      {"type": "image", "src": "gen/beat5.png", "start": 7, "end": 9, "beat": 2}], "words": []}


def test_upload_puts_the_owners_photo_on_one_shot_and_undo_puts_the_old_one_back(tmp_path, monkeypatch):
    edl = _board(tmp_path, monkeypatch)
    old_bytes = (tmp_path / "gen" / "beat2.png").read_bytes()
    asked = []

    def fake_photo(pid, out):
        asked.append(pid)
        from pipeline import images
        return images.write((tmp_path / "gen" / "photo.webp").read_bytes(), out)  # the Desk sent a WebP
    monkeypatch.setattr(reedit, "desk_photo", fake_photo)
    out = reedit.apply_shot(edl, {}, "shot:1:upload", '{"desk_photo": 42}')
    assert out == {"1": "your photo"} and asked == [42]
    assert edl["shots"][1]["src"] == edl["shots"][2]["src"] == "gen/beat1_fixup1.jpg"  # the twin cut changes with it
    assert edl["shots"][1]["type"] == "photo" and (tmp_path / "gen" / "beat1_fixup1.jpg").exists()
    assert edl["shots"][3]["src"] == "gen/beat5.png"  # other shots untouched
    (tmp_path / "gen" / "beat2.png").write_bytes(b"overwritten by a later change")  # Undo must bring back the old file too
    assert reedit.apply_shot(edl, {}, "shot:1:undo", "") == {"1": "back to the previous picture"}
    assert edl["shots"][1]["src"] == edl["shots"][2]["src"] == "gen/beat2.png" and edl["shots"][1]["type"] == "image"
    assert (tmp_path / "gen" / "beat2.png").read_bytes() == old_bytes
    assert edl["shots"][1]["start"] == 2.4 and edl["shots"][2]["start"] == 5
    assert set(reedit.apply_shot(edl, {}, "shot:1:undo", "")) == {"_note"}  # nothing more to undo


def test_a_change_that_did_nothing_leaves_nothing_to_undo(tmp_path, monkeypatch):
    edl = _board(tmp_path, monkeypatch)
    monkeypatch.setattr(reedit, "_apply_shot", lambda *a, **k: {"_note": "no real photo found"})
    assert set(reedit.apply_shot(edl, {}, "shot:3:photo", "x")) == {"_note"}
    assert set(reedit.apply_shot(edl, {}, "shot:3:undo", "")) == {"_note"}


def test_undo_steps_back_through_several_changes(tmp_path, monkeypatch):
    edl = _board(tmp_path, monkeypatch)
    n = iter(range(1, 9))

    def change(edl_, script, spec, feedback, failed=""):
        k = next(n)
        (tmp_path / "gen" / f"beat3_fix{k}.png").write_bytes((tmp_path / "gen" / "beat5.png").read_bytes())
        edl_["shots"][3]["src"] = f"gen/beat3_fix{k}.png"
        return {"3": f"change {k}"}
    monkeypatch.setattr(reedit, "_apply_shot", change)
    reedit.apply_shot(edl, {}, "shot:3:comment", "a")
    reedit.apply_shot(edl, {}, "shot:3:comment", "b")
    assert edl["shots"][3]["src"] == "gen/beat3_fix2.png"
    reedit.apply_shot(edl, {}, "shot:3:undo", "")
    assert edl["shots"][3]["src"] == "gen/beat3_fix1.png"
    reedit.apply_shot(edl, {}, "shot:3:undo", "")
    assert edl["shots"][3]["src"] == "gen/beat5.png"


def test_cover_upload_and_undo_change_only_the_backdrop(tmp_path, monkeypatch):
    import json
    edl = _board(tmp_path, monkeypatch)
    gen = tmp_path / "gen"
    for lay in ("a", "b"):
        (gen / f"cover-{lay}.json").write_text(json.dumps({"text": "FREE ZONES", "texture": "gen/marble.png"}))
    monkeypatch.setattr(reedit, "desk_photo", lambda pid, out: (out.with_suffix(".jpg").write_bytes(b"x"), out.with_suffix(".jpg"))[1])
    assert "your photo" in reedit.fix_cover_part(edl, "upload", "7")
    c = json.loads((gen / "cover-b.json").read_text())
    assert c["texture"] == "gen/cover_upload.jpg" and c["texture_prev"] == "gen/marble.png" and c["text"] == "FREE ZONES"
    assert "back to" in reedit.fix_cover_part(edl, "undo", "")
    c = json.loads((gen / "cover-a.json").read_text())
    assert c["texture"] == "gen/marble.png" and "texture_prev" not in c
    assert "nothing to undo" in reedit.fix_cover_part(edl, "undo", "")


# --- 16 Dec: "Upload photo or video" - the owner's own clip on one storyboard shot ---------------------------------------

def _probe(p):
    import json
    import subprocess
    j = json.loads(subprocess.run(["ffprobe", "-v", "error", "-show_entries", "stream=codec_type,width,height:format=duration",
                                   "-of", "json", str(p)], capture_output=True, text=True).stdout)
    v = [s for s in j["streams"] if s["codec_type"] == "video"][0]
    return v["width"], v["height"], float(j["format"]["duration"]), [s["codec_type"] for s in j["streams"]]


def _clip(path, w, h, secs):
    import subprocess
    subprocess.run(["ffmpeg", "-y", "-v", "error", "-f", "lavfi", "-i", f"testsrc=size={w}x{h}:rate=25:duration={secs}",
                    "-f", "lavfi", "-i", f"sine=duration={secs}", "-shortest", "-c:v", "libx264", "-pix_fmt", "yuv420p", str(path)], check=True)
    return path


def test_fit_clip_crops_to_9_16_mutes_and_trims_or_loops(tmp_path):
    import shutil
    if not shutil.which("ffmpeg"):
        import pytest
        pytest.skip("no ffmpeg")
    land = reedit.fit_clip(_clip(tmp_path / "land.mp4", 640, 360, 6), tmp_path / "a", 2.5)  # landscape, longer: trimmed
    w, h, d, kinds = _probe(land)
    assert (w, h) == (1080, 1920) and abs(d - 2.5) < 0.2 and kinds == ["video"]  # no sound: the reel has its own
    port = reedit.fit_clip(_clip(tmp_path / "port.mp4", 360, 640, 1), tmp_path / "b", 3.2)  # portrait, shorter: looped
    w, h, d, _ = _probe(port)
    assert (w, h) == (1080, 1920) and abs(d - 3.2) < 0.2


def test_upload_puts_the_owners_video_on_a_shot_and_undo_brings_the_picture_back(tmp_path, monkeypatch):
    edl = _board(tmp_path, monkeypatch)
    edl["shots"][1]["motion"] = "kenBurns"
    asked = []

    def fake_video(pid, out, seconds):
        asked.append((pid, round(seconds, 2)))
        p = out.with_suffix(".mp4")
        p.write_bytes(b"mp4")
        return p
    monkeypatch.setattr(reedit, "desk_video", fake_video)
    assert reedit.apply_shot(edl, {}, "shot:1:upload", '{"desk_video": 77}') == {"1": "your video"}
    assert asked == [(77, 5.1)]  # the shot with its twin cut (2.4-7 s) plus a little spare
    sh = edl["shots"][1]
    assert sh["type"] == "video" and sh["src"] == "gen/beat1_fixup1.mp4" and sh["landscape"] is False and "motion" not in sh
    assert edl["shots"][2]["src"] == sh["src"] and edl["shots"][3]["src"] == "gen/beat5.png"
    assert "clipFrom" not in sh and edl["shots"][2]["clipFrom"] == 2.6  # the twin cut continues the clip
    assert reedit.apply_shot(edl, {}, "shot:1:undo", "") == {"1": "back to the previous picture"}
    assert edl["shots"][1]["type"] == "image" and edl["shots"][1]["src"] == "gen/beat2.png" and edl["shots"][1]["motion"] == "kenBurns"


def test_the_cover_shot_refuses_a_video(tmp_path, monkeypatch):
    edl = _board(tmp_path, monkeypatch)
    monkeypatch.setattr(reedit, "desk_video", lambda *a: (_ for _ in ()).throw(AssertionError("must not fetch")))
    out = reedit.apply_shot(edl, {}, "shot:0:upload", '{"desk_video": 5}')
    assert set(out) == {"_note"} and "photo" in out["_note"]
    assert set(reedit.apply_shot(edl, {}, "shot:0:undo", "")) == {"_note"}  # nothing was changed, so nothing to undo
