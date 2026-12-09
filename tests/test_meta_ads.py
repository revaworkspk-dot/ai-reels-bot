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
