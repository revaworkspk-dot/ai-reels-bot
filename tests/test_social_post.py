"""Studio posts (decision 149): carousel slides and Facebook / Instagram posting, with Meta and the Desk faked."""
import io
import sys
from pathlib import Path

from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from pipeline import post_slides, social_post  # noqa: E402


class Resp:
    def __init__(self, data=None, status=200, content=b""):
        self._d, self.status_code, self.content = data, status, content or (b"{}" if data is not None else b"")

    def json(self):
        return self._d


class FakeMeta:
    """Records Graph calls and answers like Meta does."""

    def __init__(self, fail_on=None):
        self.calls, self.n, self.fail_on = [], 0, fail_on

    def _answer(self, method, url, data):
        path = url.split("/v23.0/", 1)[1]
        self.calls.append((method, path, data))
        if self.fail_on and self.fail_on in path:
            return Resp({"error": {"message": "Sample refusal"}}, 400)
        self.n += 1
        if path.endswith("/media_publish"):
            return Resp({"id": "ig-post"})
        if path.endswith("/media") or path.endswith("/photos"):
            return Resp({"id": f"c{self.n}", "post_id": "page_photo"})
        if path.endswith("/feed"):
            return Resp({"id": "page_feed"})
        if method == "GET" and "fields" in data and data["fields"] == "status_code":
            return Resp({"status_code": "FINISHED"})
        if method == "GET" and data.get("fields") == "permalink":
            return Resp({"permalink": "https://www.instagram.com/p/sample/"})
        if method == "GET" and data.get("fields") == "permalink_url":
            return Resp({"permalink_url": "https://www.facebook.com/sample"})
        if method == "GET" and data.get("fields") == "access_token,instagram_business_account":
            return Resp({"access_token": "page-token", "instagram_business_account": {"id": "ig1"}})
        if path.startswith("me/accounts"):
            return Resp({"data": [{"id": "page1"}]})
        return Resp({})

    def get(self, url, params=None, timeout=None):
        return self._answer("GET", url, params or {})

    def post(self, url, data=None, timeout=None):
        return self._answer("POST", url, data or {})


def test_instagram_carousel_and_single_picture():
    s = FakeMeta()
    meta = social_post.Meta(s, "key")
    page, tok, ig = social_post.page_and_ig(meta, {"meta_ads": {"page": ""}})
    assert (page, tok, ig) == ("page1", "page-token", "ig1")
    out = social_post.post_instagram(meta, ig, tok, "Sample caption", ["https://m/a.jpg", "https://m/b.jpg"])
    assert out["url"] == "https://www.instagram.com/p/sample/"
    made = [c for c in s.calls if c[0] == "POST" and c[1] == "ig1/media"]
    assert [c[2].get("is_carousel_item") for c in made[:2]] == ["true", "true"]
    assert made[2][2]["media_type"] == "CAROUSEL" and made[2][2]["children"].count(",") == 1
    assert all(c[2]["access_token"] == "page-token" for c in s.calls if c[1].startswith("ig1"))
    s.calls.clear()
    social_post.post_instagram(meta, ig, tok, "x", ["https://m/a.jpg"])
    assert [c[1] for c in s.calls if c[0] == "POST"] == ["ig1/media", "ig1/media_publish"]


def test_facebook_text_picture_and_album():
    s = FakeMeta()
    meta = social_post.Meta(s, "key")
    assert social_post.post_facebook(meta, "page1", "t", "Words", [], "https://shortlist.ae/?utm_source=facebook")["url"] == "https://www.facebook.com/sample"
    feed = [c for c in s.calls if c[1] == "page1/feed"][0][2]
    assert feed["link"].startswith("https://shortlist.ae/") and feed["message"] == "Words"
    s.calls.clear()
    social_post.post_facebook(meta, "page1", "t", "Words", ["https://m/a.jpg", "https://m/b.jpg"], None)
    photos = [c for c in s.calls if c[1] == "page1/photos"]
    assert len(photos) == 2 and all(c[2]["published"] == "false" for c in photos)
    assert '"media_fbid"' in [c for c in s.calls if c[1] == "page1/feed"][0][2]["attached_media"]


def test_meta_refusal_is_a_short_message():
    meta = social_post.Meta(FakeMeta(fail_on="media"), "key")
    try:
        social_post.post_instagram(meta, "ig1", "t", "x", ["https://m/a.jpg"])
        raise AssertionError("should fail")
    except RuntimeError as e:
        assert str(e) == "Sample refusal"


def test_instagram_needs_an_account_and_a_picture():
    meta = social_post.Meta(FakeMeta(), "key")
    for ig, pics, words in (("", ["https://m/a.jpg"], "no Instagram account"), ("ig1", [], "needs a picture")):
        try:
            social_post.post_instagram(meta, ig, "t", "x", pics)
            raise AssertionError("should fail")
        except RuntimeError as e:
            assert words in str(e)


def test_pictures_become_instagram_safe_jpegs(tmp_path):
    for size, want in (((1000, 2000), 0.8), ((3000, 1000), 1.91), ((2000, 1500), 2000 / 1500)):
        buf = io.BytesIO()
        Image.new("RGBA", size, (10, 20, 30, 255)).save(buf, "PNG")
        out = Image.open(social_post.instagram_jpeg(buf.getvalue(), tmp_path / "x.jpg"))
        assert out.format == "JPEG" and out.mode == "RGB" and out.width <= 1440
        assert abs(out.width / out.height - want) < 0.01


def test_slides_are_made_from_library_photos_only(tmp_path, monkeypatch):
    lib = [{"id": "lib-1", "kind": "photo", "path": "library/shared/photo/lib-1.jpg", "text": "dubai marina skyline towers"},
           {"id": "web-2", "kind": "photo", "path": "x.jpg", "text": "dubai free zone office building"}]
    from pipeline import shared_library as SL
    monkeypatch.setattr(SL, "load", lambda: lib)
    pic = tmp_path / "pic.jpg"
    Image.new("RGB", (1600, 1200), "#556677").save(pic)
    fetched = []
    order = {"post_id": 7, "title": "Sample", "slides": [{"headline": "Cover", "body": "", "photo": "Dubai Marina skyline"},
                                                          {"headline": "Two", "body": "Text.", "photo": "dubai free zone office"},
                                                          {"headline": "Three", "body": "Save it.", "photo": "lib-1"},
                                                          {"headline": "Save this", "body": "The SAVE THIS card: type only.", "photo": "lib-1"}]}
    files = post_slides.make(order, tmp_path / "out", fetch=lambda a, p: (fetched.append(a["id"]), pic)[1])
    assert [f.name for f in files] == ["slide-1.jpg", "slide-2.jpg", "slide-3.jpg", "slide-4.jpg"]
    assert fetched == ["lib-1", "lib-1"]  # the web photo is never used; an exact lib id may repeat
    assert all(Image.open(f).size == (1080, 1350) for f in files)
    try:
        post_slides.make({"slides": [{"headline": "Only one"}]}, tmp_path / "o2")
        raise AssertionError("should fail")
    except ValueError:
        pass


def test_main_reports_every_result_to_the_desk(tmp_path, monkeypatch):
    sent = []

    class FakeDesk:
        def __init__(self, s, url, channel):
            assert url == "https://desk.shortlist.ae/hooks/posts" and channel == "shortlist"

        def __call__(self, op, **body):
            sent.append((op, body))
            return {"slides": [], "posts": [{"post_id": 3, "platform": "facebook", "text": "Hi", "images": ["https://m/a.png"]},
                                            {"post_id": 3, "platform": "instagram", "text": "Hi", "images": ["https://m/a.png"]}]} if op == "orders" else {}

    class Session(FakeMeta):
        def get(self, url, params=None, timeout=None):
            if url.startswith("https://m/"):
                buf = io.BytesIO()
                Image.new("RGB", (800, 800)).save(buf, "PNG")
                return Resp(None, 200, buf.getvalue())
            return super().get(url, params, timeout)

    monkeypatch.setenv("CHANNEL", "shortlist")
    monkeypatch.setenv("ERP_META_ADS_TOKEN", "key")
    monkeypatch.setattr(social_post, "Desk", FakeDesk)
    monkeypatch.setattr(social_post.requests, "Session", Session)
    monkeypatch.setattr(social_post, "WORK", tmp_path)
    uploads = []
    monkeypatch.setattr(social_post, "upload", lambda prefix, files: (uploads.append(prefix), [f"https://media.reva-works.com/{prefix}/{f.name}" for f in files])[1])
    assert social_post.main() == 0
    assert [(op, b.get("platform")) for op, b in sent] == [("orders", None), ("posted", "facebook"), ("posted", "instagram")]
    assert len(uploads) == 1  # the pictures are put on R2 once per post


def test_workflow_and_hook_names_match():
    wf = (Path(__file__).resolve().parent.parent / ".github" / "workflows" / "social-post.yml").read_text()
    assert "pipeline/social_post.py" in wf and "id-token: write" in wf and "ERP_META_ADS_TOKEN" in wf
    assert social_post.hook_url({"desk": {"url": "https://desk.shortlist.ae/hooks/reels"}}) == "https://desk.shortlist.ae/hooks/posts"


def test_the_channels_own_publishing_keys_come_first(monkeypatch, tmp_path):
    sent = []

    class FakeDesk:
        def __init__(self, *a):
            pass

        def __call__(self, op, **body):
            sent.append((op, body))
            return {"posts": [{"post_id": 4, "platform": "facebook", "text": "Hi", "images": []}]} if op == "orders" else {}

    s = FakeMeta()
    monkeypatch.setenv("CHANNEL", "shortlist")
    for k, v in (("META_PAGE_TOKEN", "own-page-token"), ("META_PAGE_ID", "own-page"), ("IG_USER_ID", "own-ig"), ("ERP_META_ADS_TOKEN", "desk-key")):
        monkeypatch.setenv(k, v)
    monkeypatch.setattr(social_post, "Desk", FakeDesk)
    monkeypatch.setattr(social_post.requests, "Session", lambda: s)
    monkeypatch.setattr(social_post, "WORK", tmp_path)
    assert social_post.main() == 0
    assert [c[1] for c in s.calls if c[0] == "POST"] == ["own-page/feed"]  # no page lookup with the Desk key
    assert all(c[2]["access_token"] == "own-page-token" for c in s.calls)
    assert sent[-1][0] == "posted"

def test_slide_pictures_library_first_then_approved_ai_only(tmp_path, monkeypatch):
    lib = [{"id": "lib-1", "kind": "photo", "path": "a.jpg", "text": "dubai marina skyline towers", "rights": "free", "credit": "Sample credit"},
           {"id": "0123456789ab", "kind": "image", "path": "b.jpg", "text": "paperwork"}]
    from pipeline import shared_library as SL
    monkeypatch.setattr(SL, "load", lambda: lib)
    pic = tmp_path / "pic.jpg"
    Image.new("RGB", (1600, 1200), "#556677").save(pic)
    made = []

    def ai_maker(s, out):
        made.append(s["headline"])
        return pic, "fedcba987654"
    order = {"post_id": 7, "title": "Sample", "ai": [3, 4], "slides": [
        {"headline": "Cover", "photo": "Dubai Marina skyline"},     # Library
        {"headline": "Two", "photo": "visa paperwork"},             # no photo, AI not approved: text
        {"headline": "Three", "photo": "deadline"},                 # AI approved
        {"headline": "Four", "photo": "ai:0123456789ab"},          # an AI picture made before: reused, nothing spent
        {"headline": "Save this", "photo": "deadline"}]}           # the SAVE THIS card: never a picture
    report = []
    files = post_slides.make(order, tmp_path / "out", fetch=lambda a, p: pic, ai_maker=ai_maker, report=report)
    assert len(files) == 5
    assert [(r["n"], r["source"], r.get("id")) for r in report] == [(1, "lib-1", None), (2, "text", None), (3, "ai", "fedcba987654"), (4, "ai", "0123456789ab"), (5, "text", None)]
    assert made == ["Three"]
    report = []
    post_slides.make({**order, "ai": []}, tmp_path / "o2", fetch=lambda a, p: pic, ai_maker=ai_maker, report=report)
    assert [r["source"] for r in report] == ["lib-1", "text", "text", "ai", "text"] and made == ["Three"]  # no approval: no AI

    def broken(s, out):
        raise RuntimeError("Sample")
    report = []
    post_slides.make(order, tmp_path / "o3", fetch=lambda a, p: pic, ai_maker=broken, report=report)
    assert report[2]["source"] == "text"  # a failed paid call is never retried: a text slide


def test_workflow_has_the_keys_for_approved_ai_pictures():
    wf = (Path(__file__).resolve().parent.parent / ".github" / "workflows" / "social-post.yml").read_text()
    assert "ELEVENLABS_API_KEY" in wf and "add-mask" in wf and "CLAUDE_CODE_OAUTH_TOKEN" in wf and "shared_library.py merge" in wf


def test_a_library_photo_that_does_not_fit_is_not_forced(tmp_path, monkeypatch):
    lib = [{"id": "lib-7", "kind": "photo", "path": "a.jpg", "text": "citi bank tower london company formation"},
           {"id": "lib-2", "kind": "photo", "path": "b.jpg", "text": "difc gate company formation dubai"}]
    from pipeline import shared_library as SL
    monkeypatch.setattr(SL, "load", lambda: lib)
    pic = tmp_path / "pic.jpg"
    Image.new("RGB", (1600, 1200), "#556677").save(pic)
    order = {"post_id": 1, "title": "Sample", "ai": [1], "slides": [
        {"headline": "A clear route to formation", "photo": "company formation"},
        {"headline": "Inside", "photo": "lib-7"},
        {"headline": "Save this", "photo": "lib-7"}]}
    report, checked = [], []
    post_slides.make(order, tmp_path / "out", fetch=lambda a, p: pic, report=report,
                     fits=lambda p, s: (checked.append(s["headline"]), False)[1], ai_maker=lambda s, out: (pic, "aaaaaaaaaaaa"))
    assert [r["source"] for r in report] == ["ai", "lib-7", "text"]  # word matches turned down -> AI; an exact id is trusted; SAVE THIS stays type
    assert checked == ["A clear route to formation", "A clear route to formation"]


def test_save_this_card_is_a_numbered_checklist():
    assert post_slides.steps_of({"steps": ["Start with your situation", "Compare options", "Get advice"]}) == ["Start with your situation", "Compare options", "Get advice"]
    got = post_slides.steps_of({"body": "Start with your own situation. Compare the options, and get advice before you commit. shortlist.ae"})
    assert got == ["Start with your own situation", "Compare the options", "Get advice before you commit"]
    im = post_slides.slide(3, 4, {"headline": "Ask which setup fits", "steps": got}, None)
    assert im.size == (1080, 1350)


def test_reference_pictures_same_person_and_inline_format(tmp_path, monkeypatch):
    """Decision 172: the first person picture is the reference for later person shots; refs go inline as JPEG."""
    from pipeline import refs, elevenlabs_client as E
    monkeypatch.setattr(refs, "library_place", lambda text, out: None)
    r = refs.Reel()
    first = tmp_path / "p1.png"
    Image.new("RGB", (2400, 1200), "#123456").save(first)
    assert r.for_shot("a businessman signing papers in Dubai", "line", tmp_path) == ([], "")
    r.made("a businessman signing papers in Dubai", first)
    got, extra = r.for_shot("the same man on a balcony over the marina", "line", tmp_path)
    assert got == [first] and "same face" in extra
    assert r.for_shot("an empty office tower at night", "line", tmp_path) == ([], "")
    assert r.for_shot("a crowd of officials at a signing", "line", tmp_path) == ([], "")
    ref = E.ref_image(first)
    assert ref["type"] == "inline_base64" and ref["mime_type"] == "image/jpeg"
    import base64
    im = Image.open(io.BytesIO(base64.b64decode(ref["content_base64"])))
    assert max(im.size) == 1600


def test_document_beat_becomes_renderer_props():
    from pipeline import refs
    shot = refs.shot_from_beat({"doc_title": "Title deed", "stamp": "Registered", "doc_kind": "title_deed", "headline": "x"})
    assert shot["docKind"] == "title_deed" and shot["stamp"] == "Registered" and shot["title"] == "x" and shot["docSeed"]


def test_inside_slides_carry_one_big_thing():
    # written for the slide, else a figure in its own words, else the point's number (owner, 11 Dec)
    assert post_slides.big_of(2, {"headline": "Tax", "body": "Profit under AED 375,000 is taxed at zero."}) == {"figure": "AED 375,000"}
    assert post_slides.big_of(2, {"headline": "Visas are per person", "body": "Each partner needs one."}) == {"numeral": "2"}
    bars = [{"label": "Full will", "value": 10000, "text": "AED 10,000"}, {"label": "Property will", "value": 7500, "text": "AED 7,500"}]
    assert post_slides.big_of(1, {"headline": "x", "big": {"bars": bars}}) == {"bars": bars}
    for s in ({"headline": "Fees", "body": "Two wills.", "big": {"bars": bars}}, {"headline": "Visas are per person", "body": "Each partner needs one."}):
        assert post_slides.slide(1, 4, s, None).size == (1080, 1350)


def test_save_this_never_cuts_a_line():
    long = "A bank that will not open the account decides more than the licence does in the end"
    assert post_slides.steps_of({"steps": [long, "Then the zone", "Ask us"]})[0] == long


def test_figures_not_in_the_post_are_dropped(monkeypatch):
    from pipeline import claude_cli
    order = {"slides": [{"headline": "Cover"}, {"headline": "Tax", "body": "Profit under AED 375,000 is taxed at zero."},
                        {"headline": "Visas", "body": "Each partner needs one."}, {"headline": "Save", "body": "Do it."}]}
    monkeypatch.setenv("CLAUDE_CODE_OAUTH_TOKEN", "x")
    monkeypatch.setattr(claude_cli, "run_agent", lambda *a, **k: {"slides": [
        {"n": 2, "figure": "AED 375,000", "label": "tax threshold"}, {"n": 3, "figure": "AED 4,000", "label": "invented"}]})
    social_post.save_big(order)
    assert order["slides"][1]["big"] == {"figure": "AED 375,000", "label": "tax threshold"}
    assert "big" not in order["slides"][2]
