"""pipeline/meta_ads.py: turning Meta's answers into the plain rows the Desk takes (no network)."""
from datetime import date

from pipeline import meta_ads


class Fake:
    """A stand-in for requests.Session: answers by the last part of the path, follows one page of paging."""

    def __init__(self, answers):
        self.answers, self.calls = answers, []

    def get(self, url, params=None, timeout=None):
        self.calls.append((url, params))
        key = url.split("v23.0/")[-1]
        data = self.answers[key] if key in self.answers else self.answers[url]

        class R:
            def json(self_inner):
                return data
        return R()


def test_day_row_counts_leads_once_and_reads_video():
    r = meta_ads.day_row({"ad_id": "9", "campaign_id": "1", "date_start": "2026-12-08", "spend": "12.5", "impressions": "1000", "reach": "800",
                          "clicks": "30", "inline_link_clicks": "20",
                          "actions": [{"action_type": "lead", "value": "3"}, {"action_type": "onsite_conversion.lead_grouped", "value": "3"},
                                      {"action_type": "video_view", "value": "400"},
                                      {"action_type": "onsite_conversion.messaging_conversation_started_7d", "value": "2"}],
                          "video_thruplay_watched_actions": [{"action_type": "video_view", "value": "120"}]})
    assert r == {"ad_id": "9", "campaign_id": "1", "date": "2026-12-08", "spend": 12.5, "impressions": 1000, "reach": 800, "clicks": 30,
                 "link_clicks": 20, "leads": 3, "messages": 2, "video_3s": 400, "thruplays": 120}


def test_budgets_are_minor_units_and_spend_is_not():
    c = meta_ads.item("campaign", {"id": "1", "name": "Sample", "effective_status": "ACTIVE", "objective": "OUTCOME_LEADS", "daily_budget": "5000",
                                   "start_time": "2026-12-01T10:00:00+0400", "insights": {"data": [{"spend": "250.75"}]}})
    assert c["daily_budget"] == 50.0 and c["spend_total"] == 250.75 and c["campaign_id"] == "1" and c["start"] == "2026-12-01"
    a = meta_ads.item("ad", {"id": "9", "campaign_id": "1", "adset_id": "5", "status": "PAUSED", "creative": {"thumbnail_url": "https://x/t.jpg", "body": "Hello"}})
    assert a["status"] == "PAUSED" and a["thumb"] == "https://x/t.jpg" and a["text"] == "Hello" and a["spend_total"] is None


def test_collect_and_split_into_calls():
    rows = [{"ad_id": "9", "campaign_id": "1", "date_start": f"2026-11-{d:02d}", "spend": "1"} for d in range(1, 31)] * 30
    s = Fake({"act_42": {"name": "Sample", "currency": "AED", "account_status": 1, "amount_spent": "123400"},
              "act_42/campaigns": {"data": [{"id": "1", "name": "C"}], "paging": {"next": "https://next/campaigns"}},
              "https://next/campaigns": {"data": [{"id": "2", "name": "D"}]},
              "act_42/adsets": {"data": []}, "act_42/ads": {"data": [{"id": "9", "campaign_id": "1"}]},
              "act_42/insights": {"data": rows}})
    d = meta_ads.collect(s, "tok", "42", today=date(2026, 12, 9))
    assert d["account"]["amount_spent"] == 1234.0 and d["since"] == "2026-11-02" and d["until"] == "2026-12-09"
    assert [i["id"] for i in d["items"]] == ["1", "2", "9"]
    b = meta_ads.bodies("shortlist", d)
    assert len(b) == 3 and b[0]["parts"] == 3 and "items" in b[0] and "items" not in b[1] and b[1]["account"] == {"id": "42"}
    assert sum(len(x["daily"]) for x in b) == 900


def test_hook_address_follows_the_desk():
    assert meta_ads.hook_url({"desk": {"url": "https://desk.example/hooks/reels"}}) == "https://desk.example/hooks/ads"
    assert meta_ads.hook_url({}) == ""


def test_meta_error_is_short_and_has_no_key():
    s = Fake({"act_42": {"error": {"message": "Invalid OAuth access token."}}})
    try:
        meta_ads.collect(s, "SECRET", "42")
        raise AssertionError("should fail")
    except RuntimeError as e:
        assert "SECRET" not in str(e) and "Invalid OAuth" in str(e)


class Graph:
    """A stand-in Graph API for the Desk's orders: records every write, gives each new object an id, fails on request."""

    def __init__(self, fail_on=None):
        self.posts, self.fail_on, self.n = [], fail_on, 100

    def post(self, url, data=None, timeout=None):
        path = url.split("v23.0/")[-1]
        self.posts.append((path, {k: v for k, v in (data or {}).items() if k != "access_token"}))
        self.n += 1
        out = {"error": {"message": "Sample refusal"}} if self.fail_on and path.endswith(self.fail_on) else \
            {"images": {"bytes": {"hash": "h1"}}} if path.endswith("adimages") else {"id": str(self.n), "success": True}

        class R:
            content = b"x"

            def json(self_inner):
                return out
        return R()

    def get(self, url, params=None, timeout=None):
        class R:
            status_code, content = 200, b"\x89PNG sample"

            def json(self_inner):
                return {}
        return R()


def job(**k):
    return {"id": 1, "action": "create", "name": "Sample [sample-ad]", "goal": "whatsapp", "countries": ["AE"], "age_min": 28, "age_max": 55,
            "daily_budget": 50, "start": "2026-12-10", "end": "2026-12-31", "image_url": "https://example.com/a.png", "text": "Sample", "headline": "Sample",
            "have": {}, **k}


def test_make_creates_everything_paused_for_whatsapp():
    g = Graph()
    out = meta_ads.make(meta_ads.Meta(g, "t", "42"), job(), "777", "https://example.com", "2026-12-10")
    assert out["ok"] and set(out["ids"]) == {"campaign", "adset", "ad"}
    by = {p.split("/")[-1]: d for p, d in g.posts}
    assert by["campaigns"]["status"] == "PAUSED" and by["campaigns"]["objective"] == "OUTCOME_ENGAGEMENT"
    s = by["adsets"]
    assert s["status"] == "PAUSED" and s["daily_budget"] == 5000 and s["destination_type"] == "WHATSAPP" and "start_time" not in s
    assert '"countries": ["AE"]' in s["targeting"] and '"age_min": 28' in s["targeting"] and s["end_time"] == "2026-12-31T23:59:00+0400"
    assert by["ads"]["status"] == "PAUSED" and "WHATSAPP_MESSAGE" in by["adcreatives"]["object_story_spec"]
    assert not any(d.get("status") == "ACTIVE" for _, d in g.posts)


def test_make_reports_what_it_made_before_a_refusal_and_a_retry_carries_on():
    g = Graph(fail_on="adcreatives")
    out = meta_ads.make(meta_ads.Meta(g, "t", "42"), job(), "777", "https://example.com", "2026-12-10")
    assert not out["ok"] and out["error"] == "Sample refusal" and set(out["ids"]) == {"campaign", "adset"}
    g2 = Graph()
    meta_ads.make(meta_ads.Meta(g2, "t", "42"), job(have=out["ids"]), "777", "https://example.com", "2026-12-10")
    assert [p.split("/")[-1] for p, _ in g2.posts] == ["adimages", "adcreatives", "ads"]


def test_go_live_sets_the_spending_limit_first_and_refuses_without_one():
    g = Graph()
    assert meta_ads.go_live(meta_ads.Meta(g, "t", "42"), {"campaign": "1", "adset": "2", "ad": "3", "spend_cap": 950})["ok"]
    assert g.posts[0] == ("1", {"spend_cap": 95000}) and [p for p, d in g.posts[1:]] == ["3", "2", "1"]
    g = Graph()
    assert not meta_ads.go_live(meta_ads.Meta(g, "t", "42"), {"campaign": "1", "adset": "2", "ad": "3", "spend_cap": 0})["ok"] and g.posts == []
    g = Graph(fail_on="2")  # the ad set refused: the campaign is paused again
    assert not meta_ads.go_live(meta_ads.Meta(g, "t", "42"), {"campaign": "1", "adset": "2", "ad": "3", "spend_cap": 10})["ok"]
    assert g.posts[-1] == ("1", {"status": "PAUSED"})


def test_conversions_api_events():
    g = Graph()
    ev = [{"id": 1, "event": "Lead", "source": "form", "payload": {"lead_id": "7001", "at": "2026-12-10T08:00:00Z"}},
          {"id": 2, "event": "Purchase", "source": "whatsapp", "payload": {"ctwa_clid": "c1", "value": 9000, "currency": "AED"}}]
    assert meta_ads.capi(meta_ads.Meta(g, "t", "42"), ev, "555", "", "Sample") == [{"id": 1, "ok": True}]  # WhatsApp waits for meta_ads.waba
    done = meta_ads.capi(meta_ads.Meta(g, "t", "42"), ev, "555", "888", "Sample")
    assert [d["ok"] for d in done] == [True, True]
    import json
    sent = [json.loads(d["data"])[0] for p, d in g.posts if p == "555/events"]
    assert sent[0]["action_source"] == "system_generated" and sent[0]["user_data"] == {"lead_id": 7001}
    w = sent[-1]
    assert w["event_name"] == "Purchase" and w["action_source"] == "business_messaging" and w["user_data"]["ctwa_clid"] == "c1" and w["custom_data"]["value"] == 9000


def test_static_ads_use_the_house_brand(tmp_path):
    """Decision 179: no Bodoni / Hanken / navy / gold left in the ad layouts; every layout draws and hangs the tab."""
    from pathlib import Path
    from PIL import Image
    from pipeline import ad_layouts as L
    text = Path(L.__file__).read_text().lower()
    for old in ("bodoni-moda", "hanken-grotesk", "(15, 30, 61)", "(176, 141, 87)", "logo-navy", "logo-white"):
        assert old not in text, old
    assert L.RED == (200, 0, 30) and L.INK == (18, 18, 18) and L.PAPER == (255, 255, 255)
    photo = tmp_path / "p.jpg"
    Image.new("RGB", (1200, 1500), (90, 120, 150)).save(photo)
    idea = {"headline": "Open your Dubai company *without* the guesswork", "sub": "One place.", "cta": "Talk to Shortlist",
            "backdrop": "DIFC", "kicker": "Company set-up", "body": "Clear steps, fixed fees."}
    for lay in L.LAYOUTS:
        out = L.compose(photo, idea, lay, tmp_path / f"{lay}.jpg")
        assert out and Image.open(out).size == (L.W, L.H), lay
        box = Image.open(out).convert("RGB").crop((L.PAD + 20, 0, L.PAD + 200, 60))  # the red tab hangs from the top edge
        r, g, b = (sum(px[k] for px in box.getdata()) / (box.width * box.height) for k in range(3))
        assert r > 170 and g < 110 and b < 120, (lay, (r, g, b))
