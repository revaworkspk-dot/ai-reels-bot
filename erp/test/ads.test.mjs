// Marketing > Ads (read-only Meta ads): the sync arrives at /hooks/ads, the report sets Meta's numbers against the Desk's leads
// and wins, a Meta campaign links to a Desk campaign (its spend then counts there), and the Ads guard leaves tasks for a person.
import test from "node:test";
import assert from "node:assert/strict";
import { world, days } from "./helper.mjs";
import { handleHook } from "../src/core.js";

const setup = () => { const w = world(); const hook = (body) => handleHook(w.sql, "ads", body, w.opts).data; return { ...w, hook }; };
const ACC = { id: "4242", name: "Sample ads", currency: "AED", timezone: "Asia/Dubai", status: 1, amount_spent: 900, spend_cap: null };
const items = [
  { level: "campaign", id: "11", name: "Sample Leads Spring-27 Dubai", status: "ACTIVE", objective: "OUTCOME_LEADS", daily_budget: 50, spend_total: 640.5 },
  { level: "campaign", id: "12", name: "Sample awareness", status: "PAUSED", spend_total: 100 },
  { level: "adset", id: "21", campaign_id: "11", name: "Sample set", status: "ACTIVE" },
  { level: "ad", id: "31", campaign_id: "11", adset_id: "21", name: "Sample ad A", status: "ACTIVE", thumb: "https://example.com/a.jpg", text: "Sample first line" },
  { level: "ad", id: "32", campaign_id: "11", adset_id: "21", name: "Sample ad B", status: "ACTIVE", thumb: "javascript:alert(1)" },
];
const day = (ad, n, v) => ({ ad_id: ad, campaign_id: "11", date: days(-n), spend: 0, impressions: 0, reach: 0, clicks: 0, link_clicks: 0, leads: 0, messages: 0, video_3s: 0, thruplays: 0, ...v });
const sync = (hook, daily, extra = {}) => hook({ channel: "shortlist", part: 1, parts: 1, account: ACC, items, since: days(-37), until: days(0),
  week: [{ ad_id: "31", reach_7d: 500, frequency_7d: 1.6, impressions_7d: 800, link_clicks_7d: 12 }], daily, ...extra });

test("the sync files the account, campaigns, ads and days; the report adds them up against the Desk's leads", () => {
  const { owner, call, hook, sql } = setup();
  assert.match(hook({ channel: "nobody", account: ACC }).ignored, /No entity/);
  assert.match(hook({ channel: "shortlist", part: 2, parts: 2, account: { id: "4242" }, daily: [] }).ignored, /first part/);
  const camp = call(owner, "POST", "campaigns", { entity: "shortlist", name: "Sample spring", code: "spring-27" }).record;
  const out = sync(hook, [day("31", 1, { spend: 100, impressions: 4000, reach: 3000, clicks: 90, link_clicks: 60, leads: 3, messages: 1, video_3s: 1200, thruplays: 300 }),
    day("32", 1, { spend: 50.25, impressions: 1000, link_clicks: 5 }), day("31", 40, { spend: 999 }), { ad_id: "x", date: "bad" }]);
  assert.deepEqual(out, { entity: "shortlist", items: 5, days: 3 });
  // the Meta campaign's name carries the Desk campaign's tracking code: linked, and its lifetime spend becomes the campaign's "spent"
  assert.equal(call(owner, "GET", `campaigns/${camp.id}`).record.spent, 640.5);
  assert.equal(sql.all("SELECT thumb FROM mkt_ad_items WHERE meta_id = '32'")[0].thumb, null); // only https pictures
  const deal = call(owner, "POST", "deals", { pipeline: "shortlist-sales", title: "Sample lead from an ad", campaign_id: camp.id, value: 9000 }).deal;
  call(owner, "POST", "deals", { pipeline: "shortlist-sales", title: "Sample second", campaign_id: camp.id });
  call(owner, "POST", `deals/${deal.id}/move`, { stage: "Paid" });
  const r = call(owner, "GET", "marketing-ads", null, { days: 30 });
  assert.equal(r.accounts.length, 1); assert.equal(r.accounts[0].month_spend >= 0, true);
  const t = r.totals;
  assert.deepEqual([t.spend, t.impressions, t.link_clicks, t.leads, t.messages, t.results, t.cost_per_result, t.desk_leads, t.won, t.won_value, t.cost_per_desk_lead, t.cost_per_client, t.return_per_spend],
    [150.25, 5000, 65, 3, 1, 4, 37.56, 2, 1, 9000, 75.13, 150.25, 59.9]); // the day 40 days ago is outside the 30 days
  assert.equal(t.ctr, 0.013);
  const a = r.by_ad.find((x) => x.meta_id === "31");
  assert.deepEqual([a.name, a.hook_rate, a.hold_rate, a.cost_per_result, a.frequency_7d, a.thumb], ["Sample ad A", 0.3, 0.25, 25, 1.6, "https://example.com/a.jpg"]);
  const c = r.by_campaign;
  assert.deepEqual(c.map((x) => [x.name, x.spend, x.desk_campaign, x.linked_by]), [["Sample Leads Spring-27 Dubai", 150.25, "Sample spring", "auto"]]); // the paused campaign with no spend is left out
  assert.equal(r.daily.length, 30); assert.equal(r.daily.at(-2).spend, 150.25);
  // a later sync with Meta's corrected numbers replaces the days in its window; an ad deleted at Meta is kept but marked removed
  sync(hook, [day("31", 1, { spend: 80, impressions: 4000 })], { items: items.filter((i) => i.id !== "32") });
  const r2 = call(owner, "GET", "marketing-ads", null, { days: 30 });
  assert.equal(r2.totals.spend, 80);
  assert.equal(sql.all("SELECT status FROM mkt_ad_items WHERE meta_id = '32'")[0].status, "REMOVED");
});

test("linking by hand, the entity fences and who may link", () => {
  const { owner, call, hook, person, refuses } = setup();
  sync(hook, [day("31", 1, { spend: 10, impressions: 100 })]);
  const mine = call(owner, "POST", "campaigns", { entity: "shortlist", name: "Sample other" }).record;
  const theirs = call(owner, "POST", "campaigns", { entity: "atc", name: "Sample ATC" }).record;
  refuses(400, () => call(owner, "POST", "marketing-ads", { meta_id: "11", campaign_id: theirs.id }));
  refuses(400, () => call(owner, "POST", "marketing-ads", { meta_id: "31", campaign_id: mine.id })); // an ad, not a campaign
  call(owner, "POST", "marketing-ads", { meta_id: "11", campaign_id: mine.id });
  assert.equal(call(owner, "GET", `campaigns/${mine.id}`).record.spent, 640.5);
  call(owner, "POST", "marketing-ads", { meta_id: "11", campaign_id: null });
  assert.equal(call(owner, "GET", `campaigns/${mine.id}`).record.spent, 0);
  sync(hook, [day("31", 1, { spend: 10, impressions: 100 })]);
  assert.equal(call(owner, "GET", "marketing-ads", null, { days: 7 }).by_campaign[0].desk_campaign_id, null); // unlinked by a person: the sync leaves it
  const sam = person("Sam", { areas: ["marketing"], entities: ["shortlist"] });
  refuses(403, () => call(sam, "POST", "marketing-ads", { meta_id: "11", campaign_id: mine.id }));
  const ana = person("Ana", { role: "manager", areas: ["marketing"], entities: ["atc"] });
  assert.deepEqual(call(ana, "GET", "marketing-ads").accounts, []);
  refuses(400, () => call(ana, "POST", "marketing-ads", { meta_id: "11", campaign_id: null }));
  // an account already filed for one entity is never moved to the other by a sync
  call(owner, "PUT", "marketing-settings", { entity: "atc", reel_channel: "atc" });
  assert.match(hook({ channel: "atc", part: 1, account: ACC, items: [], daily: [] }).ignored, /other entity/);
});

test("the Ads guard: budget, ads with no results, and numbers that stopped updating", () => {
  const { owner, call, hook, sql, agents } = setup();
  call(owner, "PUT", "marketing-settings", { entity: "shortlist", ads_monthly_budget: 150, ads_target_cpl: 40 });
  assert.equal(call(owner, "GET", "marketing-settings").settings.find((s) => s.entity === "shortlist").ads_monthly_budget, 150);
  const today = days(0), first = today.slice(0, 8) + "01", d = (n) => (days(-n) >= first ? n : 0); // keep this month's spend inside the month
  sync(hook, [day("32", d(1), { spend: 130, impressions: 3000, link_clicks: 20 }), day("31", d(2), { spend: 10, impressions: 500, leads: 1 })]);
  agents("ads-guard");
  let tasks = sql.all("SELECT title FROM tasks ORDER BY id").map((t) => t.title);
  assert.ok(tasks.some((t) => /80% of this month's budget/.test(t)), tasks.join(" | "));
  assert.ok(tasks.some((t) => /Sample ad B" spent AED 130 in 7 days with no leads/.test(t)), tasks.join(" | "));
  assert.ok(!tasks.some((t) => /not updated/.test(t)));
  const n = tasks.length;
  agents("ads-guard"); // the same findings are not filed twice
  assert.equal(sql.all("SELECT COUNT(*) AS n FROM tasks")[0].n, n);
  sql.run("UPDATE mkt_ad_accounts SET synced_at = '2020-01-01T00:00:00.000Z'");
  agents("ads-guard");
  tasks = sql.all("SELECT title FROM tasks ORDER BY id").map((t) => t.title);
  assert.ok(tasks.some((t) => /not updated for a day/.test(t)));
  const tile = call(owner, "GET", "dashboard").sections.find((s) => s.id === "marketing").tiles.find((t) => t.label === "Ad spend this month");
  assert.match(tile.value, /^AED /); assert.match(tile.hint, /of AED 150 budget/);
  call(owner, "PUT", "marketing-settings", { entity: "shortlist", ads_monthly_budget: "" });
  assert.equal(call(owner, "GET", "marketing-settings").settings.find((s) => s.entity === "shortlist").ads_monthly_budget, null);
});
