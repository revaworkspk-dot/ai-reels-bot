"""Photo library sync (decision 138): what goes into data/library.json and R2, with the Desk and R2 faked."""
import io
import json

from PIL import Image

from pipeline import library_sync as LS


def _jpeg(w=1200, h=800):
    buf = io.BytesIO()
    Image.new("RGB", (w, h), (120, 140, 160)).save(buf, "JPEG")
    return buf.getvalue()


def _fakes(monkeypatch, tmp_path, answer_usable=True):
    calls, put, rm = [], [], []

    def desk(op, **body):
        calls.append((op, body))
        if op == "file":
            return _jpeg(4000, 3000)
        if op == "tagged":
            return {"usable": answer_usable, "photo": {"title": body["title"], "tags": body["tags"], "about": body["about"]}}
        return {}

    monkeypatch.setattr(LS, "desk", desk)
    monkeypatch.setattr(LS, "WORK", tmp_path / "work")
    monkeypatch.setattr(LS, "look", lambda path, p: {"title": "The Gate, DIFC", "tags": ["difc", "gate"], "about": "The Gate building", "people": 0, "logo": False})
    monkeypatch.setattr(LS, "faces", lambda path: 0)
    monkeypatch.setattr(LS, "r2_put", lambda f: put.append(f.name) or f"{LS.MEDIA}/{LS.PREFIX}/{f.name}")
    monkeypatch.setattr(LS, "r2_rm", lambda names: rm.extend(names))
    return calls, put, rm


def test_new_upload_is_tagged_shrunk_and_shared(monkeypatch, tmp_path):
    calls, put, rm = _fakes(monkeypatch, tmp_path)
    p = {"id": 7, "rev": 1, "entity": "shortlist", "rights": "own", "has_file": True, "tagged": False, "usable": False, "cutout": False, "tags": []}
    changes = {"put": [], "drop": []}
    rep = LS.handle(p, changes)
    tagged = dict(calls)["tagged"]
    assert (tagged["width"], tagged["height"]) == (3000, 2250)  # shrunk to MAX_SIDE before anything else
    assert put == ["lib-7.jpg"] and rm == []
    assert rep["in_library"] is True and rep["media_url"].endswith("/library/shared/photo/lib-7.jpg")
    e = changes["put"][0]
    assert e["id"] == "lib-7" and e["kind"] == "photo" and e["path"] == "library/shared/photo/lib-7.jpg"
    assert "difc gate" in e["text"] and e["source"] == "" and e["rights"] == "own" and "cut" not in e


def test_not_usable_never_leaves_the_desk(monkeypatch, tmp_path):
    calls, put, rm = _fakes(monkeypatch, tmp_path, answer_usable=False)
    p = {"id": 8, "rev": 1, "rights": "unknown", "file_url": "https://example.org/x.jpg", "has_file": False, "tagged": False, "usable": False, "tags": []}
    monkeypatch.setattr(LS, "fetch", lambda p: _jpeg())
    changes = {"put": [], "drop": []}
    rep = LS.handle(p, changes)
    assert put == [] and changes == {"put": [], "drop": []} and rep["in_library"] is False


def test_removed_or_no_longer_usable_leaves_index_and_r2(monkeypatch, tmp_path):
    _, put, rm = _fakes(monkeypatch, tmp_path)
    changes = {"put": [], "drop": []}
    LS.handle({"id": 9, "rev": 2, "removed": True, "rights": "own"}, changes)
    LS.handle({"id": 10, "rev": 3, "rights": "own", "tagged": True, "usable": False, "in_library": True, "media_url": "x"}, changes)
    assert changes["drop"] == ["lib-9", "lib-10"] and put == []
    assert rm == ["lib-9.jpg", "lib-9-cut.png", "lib-10.jpg", "lib-10-cut.png"]


def test_edit_of_a_shared_photo_only_rewrites_its_entry(monkeypatch, tmp_path):
    calls, put, _ = _fakes(monkeypatch, tmp_path)
    p = {"id": 11, "rev": 4, "rights": "free", "licence": "CC BY-SA 4.0", "credit": "Jane", "tagged": True, "usable": True,
         "media_url": "https://media.reva-works.com/library/shared/photo/lib-11.jpg", "cutout": False, "title": "Marina", "tags": ["marina"]}
    changes = {"put": [], "drop": []}
    LS.handle(p, changes)
    assert calls == [] and put == []  # nothing downloaded or uploaded again
    assert changes["put"][0]["source"] == "Photo: Jane · CC BY-SA 4.0"


def test_apply_keeps_reel_use_counts(monkeypatch, tmp_path):
    idx, ch = tmp_path / "library.json", tmp_path / "changes.json"
    idx.write_text(json.dumps({"about": "x", "assets": [
        {"id": "abc", "kind": "photo", "used_in": ["1"]},
        {"id": "lib-1", "kind": "photo", "text": "old", "added": "2026-12-01", "used_in": ["5", "6"]},
        {"id": "lib-2", "kind": "photo", "used_in": []}]}))
    ch.write_text(json.dumps({"put": [{"id": "lib-1", "kind": "photo", "text": "new words", "added": "2026-12-10", "used_in": []}], "drop": ["lib-2"]}))
    monkeypatch.setattr(LS, "INDEX", idx)
    monkeypatch.setattr(LS, "CHANGES", ch)
    assert LS.apply() == 2
    got = {a["id"]: a for a in json.loads(idx.read_text())["assets"]}
    assert set(got) == {"abc", "lib-1"}
    assert got["lib-1"]["text"] == "new words" and got["lib-1"]["used_in"] == ["5", "6"] and got["lib-1"]["added"] == "2026-12-01"


def test_library_photos_are_found_by_the_reels(monkeypatch, tmp_path):
    from pipeline import shared_library as SL
    idx = tmp_path / "library.json"
    idx.write_text(json.dumps({"assets": [LS.entry({"id": 3, "rights": "own", "title": "The Gate, DIFC", "tags": ["difc", "gate building", "dubai"], "about": ""}, None)]}))
    monkeypatch.setattr(SL, "INDEX", idx)
    monkeypatch.setattr(SL, "NEW", tmp_path / "none.json")
    monkeypatch.setattr(SL, "channel_look", lambda: ("ai", "dark"))
    assert [a["id"] for a in SL.find("photo", "DIFC gate building")] == ["lib-3"]


def test_ads_use_only_desk_library_photos(monkeypatch, tmp_path):
    from pipeline import ad_make
    from pipeline import shared_library as SL
    idx = tmp_path / "library.json"
    lib = LS.entry({"id": 4, "rights": "free", "licence": "CC BY 4.0", "credit": "Jane", "title": "DIFC Gate", "tags": ["difc", "gate"], "about": "", "ads_ok": True}, "library/shared/photo/lib-4-cut.png")
    reel = {"id": "f00", "kind": "photo", "path": "library/shared/photo/f00.jpg", "text": "DIFC gate building", "source": "difc.ae"}
    idx.write_text(json.dumps({"assets": [reel, lib]}))
    monkeypatch.setattr(SL, "INDEX", idx)
    monkeypatch.setattr(SL, "NEW", tmp_path / "none.json")
    monkeypatch.setattr(SL, "channel_look", lambda: ("shortlist", "light"))
    got = ad_make.library("DIFC gate")
    assert [g["title"] for g in got] == ["lib-4"]
    assert got[0]["credit"] == "Photo: Jane · CC BY 4.0" and got[0]["cut"].endswith("/library/shared/photo/lib-4-cut.png")


def test_cutout_must_pass_the_ai_check(monkeypatch, tmp_path):
    from pipeline import real_assets
    _, put, _ = _fakes(monkeypatch, tmp_path)

    def fake_cut(data, out):
        p = out.with_suffix(".png")
        Image.new("RGBA", (50, 80), (10, 10, 10, 255)).save(p)
        return p, True

    monkeypatch.setattr(real_assets, "cutout", fake_cut)
    monkeypatch.setattr(LS, "cut_ok", lambda cut, subject: (False, "a parked car is still attached"))
    p = {"id": 12, "rev": 1, "rights": "own", "has_file": True, "tagged": True, "usable": True, "ads_ok": True, "cutout": True, "title": "The Gate"}
    changes = {"put": [], "drop": []}
    rep = LS.handle(p, changes)
    assert put == ["lib-12.jpg", "lib-12-cut-try.png"] and rep["cut_url"] is None and "parked car" in rep["error"]
    assert rep["cut_try_url"].endswith("lib-12-cut-try.png")  # kept for a person to look at (decision 141)
    assert "cut" not in changes["put"][0] and changes["put"][0]["ads_ok"] is True

    monkeypatch.setattr(LS, "cut_ok", lambda cut, subject: (True, "the gate alone"))
    rep = LS.handle({**p, "id": 13}, {"put": [], "drop": []})
    assert rep["cut_url"].endswith("lib-13-cut.png") and "error" not in rep


def test_cutout_used_anyway_when_a_person_says_so(monkeypatch, tmp_path):
    from pipeline import real_assets
    _, put, _ = _fakes(monkeypatch, tmp_path)

    def not_clean(data, out):  # rembg's own test fails: only the tried cut-out is kept
        Image.new("RGBA", (50, 80), (10, 10, 10, 255)).save(out.with_name(out.name + "_try.png"))
        p = out.with_name(out.name + "_photo.jpg"); p.write_bytes(data)
        return p, False

    monkeypatch.setattr(real_assets, "cutout", not_clean)
    monkeypatch.setattr(LS, "cut_ok", lambda cut, subject: (_ for _ in ()).throw(AssertionError("no AI check after a person chose")))
    p = {"id": 14, "rev": 2, "rights": "own", "has_file": True, "tagged": True, "usable": True, "ads_ok": True, "cutout": True, "title": "The Gate"}
    rep = LS.handle(p, {"put": [], "drop": []})
    assert rep["cut_url"] is None and rep["cut_try_url"].endswith("lib-14-cut-try.png") and "Use it anyway" in rep["error"]
    put.clear()
    changes = {"put": [], "drop": []}
    rep = LS.handle({**p, "media_url": "https://media.reva-works.com/library/shared/photo/lib-14.jpg", "cut_try_url": rep["cut_try_url"], "cut_anyway": True}, changes)
    assert rep["cut_url"].endswith("lib-14-cut.png") and rep["cut_try_url"] is None and "error" not in rep
    assert changes["put"][0]["cut"].endswith("lib-14-cut.png")


def test_ads_skip_logo_photos_until_confirmed(monkeypatch, tmp_path):
    from pipeline import ad_make
    from pipeline import shared_library as SL
    idx = tmp_path / "library.json"
    a = LS.entry({"id": 5, "rights": "own", "title": "DIFC sign", "tags": ["difc", "gate"], "about": "", "ads_ok": False}, None)
    b = LS.entry({"id": 6, "rights": "own", "title": "DIFC gate", "tags": ["difc", "gate"], "about": "", "ads_ok": True}, None)
    idx.write_text(json.dumps({"assets": [a, b]}))
    monkeypatch.setattr(SL, "INDEX", idx)
    monkeypatch.setattr(SL, "NEW", tmp_path / "none.json")
    monkeypatch.setattr(SL, "channel_look", lambda: ("shortlist", "light"))
    assert [g["title"] for g in ad_make.library("DIFC gate")] == ["lib-6"]
    assert {x["id"] for x in SL.find("photo", "DIFC gate")} == {"lib-5", "lib-6"}  # reels may use both


def test_a_web_page_link_is_explained(monkeypatch):
    import requests

    class R:
        status_code, content, headers = 200, b"<html></html>", {"content-type": "text/html; charset=utf-8"}

    monkeypatch.setattr(requests, "get", lambda *a, **k: R())
    try:
        LS.fetch({"id": 3, "file_url": "https://app.envato.com/search/photos/x"})
        raise AssertionError("should refuse")
    except RuntimeError as e:
        assert "web page, not a photo" in str(e)


def test_photos_to_download_go_back_to_the_desk(monkeypatch, tmp_path):
    from pipeline import envato_find
    calls, _, _ = _fakes(monkeypatch, tmp_path)
    monkeypatch.setattr(envato_find, "pick", lambda subject, purpose, work, **kw: [
        {"id": "ABC1234", "page": "https://elements.envato.com/difc-gate-ABC1234", "title": "The Gate", "thumb": "https://imgs.search.brave.com/a.jpg", "why": "Gate front", "via": "web"}]
        if "Gate" in subject else [])
    LS.wants([{"id": 1, "subject": "DIFC Gate", "purpose": "ad"}, {"id": 2, "subject": "Lagos port"}])
    sent = [b for op, b in calls if op == "picks"]
    assert sent[0] == {"id": 1, "picks": [{"id": "ABC1234", "page": "https://elements.envato.com/difc-gate-ABC1234", "title": "The Gate",
                                          "thumb": "https://imgs.search.brave.com/a.jpg", "why": "Gate front", "kind": None}]}
    assert sent[1] == {"id": 2, "picks": []}


def test_envato_pick_keeps_claudes_choice(monkeypatch, tmp_path):
    from pipeline import envato_find, claude_cli
    found = [{"id": f"ID{i}XXXX", "page": f"https://elements.envato.com/p-ID{i}XXXX", "title": f"t{i}", "thumb": f"https://imgs/{i}.jpg", "via": "web"} for i in range(1, 5)]
    monkeypatch.setattr(envato_find, "find", lambda s, count=20, **kw: found)

    class R:
        status_code = 200
        headers = {"content-type": "image/jpeg"}
        content = b"\xff\xd8x"
    monkeypatch.setattr(envato_find.requests, "get", lambda *a, **k: R())
    monkeypatch.setattr(claude_cli, "run_agent", lambda *a, **k: {"picks": [{"n": 3, "why": "best"}, {"n": 3, "why": "again"}, {"n": 9, "why": "no such"}, {"n": 1, "why": "ok"}]})
    got = envato_find.pick("DIFC Gate", "ad", tmp_path)
    assert [g["id"] for g in got] == ["ID3XXXX", "ID1XXXX"] and got[0]["why"] == "best"


def test_team_videos_come_first_long_enough_and_once_per_reel(monkeypatch, tmp_path):
    """Decision 165: the Desk Library's videos are kind 'video', reels only, found by their words; clips under 3 s are
    skipped and one clip is never used twice in a reel."""
    from pipeline import real_assets as R
    from pipeline import shared_library as SL
    p = {"id": 7, "rights": "bought", "licence": "Envato Elements", "title": "Dubai Marina at dusk", "tags": ["dubai marina", "boats", "dusk"], "about": ""}
    v = LS.video_entry(p, 12.34, 1920, 1080)
    assert (v["kind"], v["path"], v["poster"], v["landscape"], v["ads_ok"], v["duration"]) == \
        ("video", "library/shared/video/lib-7.mp4", "library/shared/video/lib-7.jpg", True, False, 12.3)
    short = {**LS.video_entry({**p, "id": 8}, 2.0, 1080, 1920)}
    idx = tmp_path / "library.json"
    idx.write_text(json.dumps({"assets": [short, v]}))
    monkeypatch.setattr(SL, "INDEX", idx)
    monkeypatch.setattr(SL, "NEW", tmp_path / "none.json")
    monkeypatch.setattr(SL, "channel_look", lambda: ("shortlist", "light"))
    monkeypatch.setattr(SL, "mark_used", lambda rec: None)
    monkeypatch.setattr(SL, "fetch", lambda rec, out: out.with_suffix(".mp4"))
    used: set = set()
    got = R.library_video("Dubai Marina boats", tmp_path / "beat2", used)
    assert got == {"src": "beat2.mp4", "landscape": True, "source": "", "library": "lib-7"}
    assert R.library_video("Dubai Marina boats", tmp_path / "beat5", used) is None  # once per reel; the 2 s clip is too short
    assert R.library_video("free zone licence", tmp_path / "beat6", set()) is None


def test_envato_finds_videos_or_photos(monkeypatch):
    """Owner, 11 Dec: Ask can want videos; video search keeps stock footage and drops templates and music."""
    from pipeline import envato_find as E
    res = {"web": [{"url": "https://elements.envato.com/dubai-marina-aerial-4k-ABC1234", "title": "Dubai Marina aerial 4K - Envato Elements"},
                   {"url": "https://elements.envato.com/dubai-promo-template-DEF5678", "title": "Dubai Promo Template | Envato"},
                   {"url": "https://elements.envato.com/dubai-marina-at-dusk-GHI9012", "title": "Dubai Marina at dusk"}], "images": []}
    asked = []
    monkeypatch.setattr(E, "_brave", lambda kind, q, count: (asked.append(q), res[kind])[1])
    vids = E.find("Dubai Marina", kind="video", shape="vertical")
    assert [v["id"] for v in vids] == ["ABC1234"] and vids[0]["kind"] == "video" and "stock video" in asked[0] and "vertical" in asked[0]
    photos = E.find("Dubai Marina")
    assert [p["id"] for p in photos] == ["GHI9012"] and photos[0]["kind"] == "photo"
    assert {x["id"] for x in E.find("Dubai Marina", kind="both")} == {"ABC1234", "GHI9012"}
