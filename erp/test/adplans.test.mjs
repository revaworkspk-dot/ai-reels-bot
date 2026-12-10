// Marketing > Ads, phases B and C: campaigns drafted in the Desk, made in Meta paused, started only by an owner under the month's cap,
// paused by the Desk when the cap is reached; Meta form leads and WhatsApp ad chats become deals with their campaign; Conversions API events.
import test from "node:test";
import assert from "node:assert/strict";
import { world, days } from "./helper.mjs";
import { handleHook } from "../src/core.js";

const setup = () => { const w = world(); const hook = (body) => handleHook(w.sql, "ads", body, w.opts).data; return { ...w, hook }; };
const ACC = { id: "4242", name: "Sample ads", currency: "AED", timezone: "Asia/Dubai", status: 1, amount_spent: 0 };
const draft = (extra = {}) => ({ entity: "shortlist", name: "Sample foundations", goal: "whatsapp", daily_budget: 50, end_date: days(0),
  image_url: "https://example.com/sample-ad.png", primary_text: "Sample text for an ad.", headline: "Sample headline", ...extra });
/** The workflow's round trip for the orders waiting: pull, then report each one done with these Meta ids. */
const carryOut = (hook, ids = {}) => { const { jobs } = hook({ channel: "shortlist", op: "pull" }); hook({ channel: "shortlist", op: "results", results: jobs.map((j) => ({ id: j.id, ok: true, ids: j.action === "create" ? ids : undefined })) }); return jobs; };

test("a campaign is drafted, made in Meta paused, and only an owner can start it, under the month's cap", () => {
  const { owner, call, hook, sql, person, refuses } = setup();
  assert.equal(call(owner, "GET", "marketing-settings").settings.find((s) => s.entity === "shortlist").ads_monthly_budget, 1000); // decision 146
  assert.equal(call(owner, "GET", "marketing-settings").settings.find((s) => s.entity === "atc").ads_monthly_budget, 500);
  const sam = person("Sam", { areas: ["marketing"], entities: ["shortlist"] });
  const mia = person("Mia", { role: "manager", areas: ["marketing"], entities: ["shortlist"] });
  refuses(403, () => call(sam, "POST", "marketing-ad-plans", draft()));
  refuses(400, () => call(mia, "POST", "marketing-ad-plans", draft({ daily_budget: 2 })));
  refuses(400, () => call(mia, "POST", "marketing-ad-plans", draft({ age_min: 40, age_max: 30 })));
  refuses(400, () => call(mia, "POST", "marketing-ad-plans", draft({ image_url: "http://example.com/a.png" })));
  const p = call(mia, "POST", "marketing-ad-plans", draft({ image_url: "" })).plan;
  assert.deepEqual([p.status, p.countries, p.age_min, p.age_max, p.code], ["draft", ["AE"], 28, 55, "sample-foundations-ad"]); // UAE, 28-55 by default
  assert.equal(call(owner, "GET", `campaigns/${p.desk_campaign_id}`).record.code, "sample-foundations-ad");
  refuses(400, () => call(mia, "POST", `marketing-ad-plans/${p.id}/make`)); // no picture yet
  call(mia, "PUT", `marketing-ad-plans/${p.id}`, { image_url: "https://example.com/sample-ad.png" });
  const made = call(mia, "POST", `marketing-ad-plans/${p.id}/make`).plan;
  assert.equal(made.status, "creating");
  const out = sql.all("SELECT * FROM outbox WHERE kind = 'github.dispatch' AND ref_type = 'ad-order'");
  assert.equal(out.length, 1); assert.deepEqual(JSON.parse(out[0].payload), { workflow: "meta-ads-sync.yml", inputs: { channel: "shortlist", mode: "act" } });
  refuses(400, () => call(mia, "POST", `marketing-ad-plans/${p.id}/make`)); // already on its way

  const { jobs } = hook({ channel: "shortlist", op: "pull" });
  assert.equal(jobs.length, 1);
  const j = jobs[0];
  assert.deepEqual([j.action, j.name, j.goal, j.countries, j.age_min, j.age_max, j.daily_budget, j.end], ["create", "Sample foundations [sample-foundations-ad]", "whatsapp", ["AE"], 28, 55, 50, days(0)]);
  assert.equal(hook({ channel: "shortlist", op: "pull" }).jobs.length, 0); // handed out once
  // Meta made the campaign and the ad set, then refused the ad: the plan says so, and a retry carries on from the ad
  hook({ channel: "shortlist", op: "results", results: [{ id: j.id, ok: false, error: "Sample: the picture is too small", ids: { campaign: "901", adset: "902" } }] });
  let plan = call(owner, "GET", "marketing-ad-plans").plans[0];
  assert.deepEqual([plan.status, plan.error, plan.meta_campaign_id, plan.meta_adset_id, plan.meta_ad_id], ["failed", "Sample: the picture is too small", "901", "902", null]);
  call(mia, "POST", `marketing-ad-plans/${p.id}/make`);
  const retry = hook({ channel: "shortlist", op: "pull" }).jobs[0];
  assert.deepEqual(retry.have, { campaign: "901", adset: "902", ad: null });
  hook({ channel: "shortlist", op: "results", results: [{ id: retry.id, ok: true, ids: { campaign: "901", adset: "902", ad: "903" } }] });
  plan = call(owner, "GET", "marketing-ad-plans").plans[0];
  assert.equal(plan.status, "paused");
  refuses(400, () => call(mia, "PUT", `marketing-ad-plans/${p.id}`, { daily_budget: 60 })); // made in Meta: change it there

  // Go live: owners only, and never over what is left of the month's cap
  refuses(403, () => call(mia, "POST", `marketing-ad-plans/${p.id}/live`));
  call(owner, "PUT", "marketing-settings", { entity: "shortlist", ads_monthly_budget: 40 });
  assert.throws(() => call(owner, "POST", `marketing-ad-plans/${p.id}/live`), /Over this month's cap/);
  call(owner, "PUT", "marketing-settings", { entity: "shortlist", ads_monthly_budget: 1000 });
  const live = call(owner, "POST", `marketing-ad-plans/${p.id}/live`);
  assert.equal(live.plan.status, "going_live"); assert.equal(live.plan.spend_cap, 1000); // Meta's own limit: what is left of the cap
  assert.deepEqual([live.room.committed, live.room.left], [50, 950]);
  const go = hook({ channel: "shortlist", op: "pull" }).jobs[0];
  assert.deepEqual([go.action, go.campaign, go.adset, go.ad, go.spend_cap], ["live", "901", "902", "903", 1000]);
  hook({ channel: "shortlist", op: "results", results: [{ id: go.id, ok: true }] });
  assert.equal(call(owner, "GET", "marketing-ad-plans").plans[0].status, "live");
  // a second campaign must fit in what the first one leaves
  const p2 = call(mia, "POST", "marketing-ad-plans", draft({ name: "Sample second", daily_budget: 960 })).plan;
  call(mia, "POST", `marketing-ad-plans/${p2.id}/make`); carryOut(hook, { campaign: "911", adset: "912", ad: "913" });
  assert.throws(() => call(owner, "POST", `marketing-ad-plans/${p2.id}/live`), /950 is left/);
  // history shows who started the spending
  assert.ok(sql.all("SELECT * FROM events WHERE action = 'ad-go-live'").length === 1);
  // a draft not yet in Meta can be deleted; one made in Meta cannot
  const p3 = call(mia, "POST", "marketing-ad-plans", draft({ name: "Sample third" })).plan;
  call(mia, "POST", `marketing-ad-plans/${p3.id}/delete`);
  refuses(400, () => call(mia, "POST", `marketing-ad-plans/${p2.id}/delete`));
  // the other company's people see none of it
  const ana = person("Ana", { role: "manager", areas: ["marketing"], entities: ["atc"] });
  assert.equal(call(ana, "GET", "marketing-ad-plans").plans.length, 0);
  refuses(404, () => call(ana, "POST", `marketing-ad-plans/${p.id}/pause`));
});

test("when a month's spend reaches the cap, the Desk pauses its campaigns and tells the owners", () => {
  const { owner, call, hook, sql } = setup();
  const p = call(owner, "POST", "marketing-ad-plans", draft()).plan;
  call(owner, "POST", `marketing-ad-plans/${p.id}/make`); carryOut(hook, { campaign: "901", adset: "902", ad: "903" });
  call(owner, "POST", `marketing-ad-plans/${p.id}/live`); carryOut(hook);
  const items = [{ level: "campaign", id: "901", name: "Sample foundations [sample-foundations-ad]", status: "ACTIVE", spend_total: 1000 },
    { level: "ad", id: "903", campaign_id: "901", adset_id: "902", name: "Sample ad", status: "ACTIVE" }];
  const sync = (spend) => hook({ channel: "shortlist", part: 1, parts: 1, account: ACC, items, since: days(-37), until: days(0),
    daily: [{ ad_id: "903", campaign_id: "901", date: days(0), spend, impressions: 1000 }] });
  sync(400);
  assert.equal(call(owner, "GET", "marketing-ad-plans").plans[0].status, "live");
  assert.equal(call(owner, "GET", `campaigns/${p.desk_campaign_id}`).record.spent, 1000); // linked by the tracking code in the Meta name
  sync(1000);
  const plan = call(owner, "GET", "marketing-ad-plans").plans[0];
  assert.equal(plan.status, "pausing");
  const pause = hook({ channel: "shortlist", op: "pull" }).jobs;
  assert.deepEqual(pause.map((j) => [j.action, j.campaign]), [["pause", "901"]]);
  assert.ok(sql.all("SELECT title FROM tasks").some((t) => /Ads paused: this month's cap of AED 1000 is reached/.test(t.title)));
  hook({ channel: "shortlist", op: "results", results: [{ id: pause[0].id, ok: true }] });
  assert.equal(call(owner, "GET", "marketing-ad-plans").plans[0].status, "paused");
  sync(1000); // no second task, no second order
  assert.equal(sql.all("SELECT COUNT(*) AS n FROM tasks WHERE title LIKE 'Ads paused%'")[0].n, 1);
  assert.equal(hook({ channel: "shortlist", op: "pull" }).jobs.length, 0);
  assert.throws(() => call(owner, "POST", `marketing-ad-plans/${p.id}/live`), /Over this month's cap/); // nothing left this month
  // paused by hand in Ads Manager: the Desk follows
  call(owner, "PUT", "marketing-settings", { entity: "shortlist", ads_monthly_budget: 5000 });
  call(owner, "POST", `marketing-ad-plans/${p.id}/live`); carryOut(hook);
  hook({ channel: "shortlist", part: 1, parts: 1, account: ACC, items: [{ ...items[0], status: "PAUSED" }, items[1]], since: days(-37), until: days(0), daily: [] });
  assert.equal(call(owner, "GET", "marketing-ad-plans").plans[0].status, "paused");
  // a pause Meta refused leaves a task to do it by hand
  call(owner, "POST", `marketing-ad-plans/${p.id}/pause`);
  const j = hook({ channel: "shortlist", op: "pull" }).jobs[0];
  hook({ channel: "shortlist", op: "results", results: [{ id: j.id, ok: false, error: "Sample refusal" }] });
  assert.ok(sql.all("SELECT title FROM tasks").some((t) => /Meta did not pause/.test(t.title)));
});

test("Meta form leads and WhatsApp ad chats become deals with their campaign, and their Conversions API events are queued", () => {
  const { owner, call, hook, sql } = setup();
  const camp = call(owner, "POST", "campaigns", { entity: "shortlist", name: "Sample spring", code: "spring-27" }).record;
  hook({ channel: "shortlist", part: 1, parts: 1, account: ACC, since: days(-37), until: days(0), daily: [],
    items: [{ level: "campaign", id: "11", name: "Sample Spring-27", status: "ACTIVE" }, { level: "ad", id: "31", campaign_id: "11", name: "Sample ad", status: "ACTIVE" }] });
  const leads = [{ id: "7001", form_id: "55", ad_id: "31", campaign_id: "11", fields: { full_name: "Sample Person", email: "sample.person@example.com", phone_number: "+971500000001", which_service: "Sample service" } },
    { id: "7002", form_id: "55", fields: { full_name: "Sample No Contact" } }];
  assert.deepEqual(hook({ channel: "shortlist", op: "leads", leads }), { entity: "shortlist", leads: 2, known: 0 });
  assert.deepEqual(hook({ channel: "shortlist", op: "leads", leads }), { entity: "shortlist", leads: 0, known: 2 }); // never twice
  const deal = sql.all("SELECT * FROM deals WHERE source = 'meta form'");
  assert.equal(deal.length, 1); assert.equal(deal[0].campaign_id, camp.id); assert.match(deal[0].notes, /which service: Sample service/);
  // a WhatsApp chat that started from ad 31 (the webhook keeps the ad and the click id)
  const t = new Date().toISOString();
  sql.run("INSERT INTO wa_leads (phone, entity, name, source, mode, history, created_at, updated_at) VALUES ('971500000002', 'shortlist', 'Sample Chat', 'whatsapp ad: Sample', 'ai', '[]', ?, ?)", t, t);
  const wl = sql.all("SELECT id FROM wa_leads WHERE phone = '971500000002'")[0].id;
  sql.run("INSERT INTO wa_lead_msgs (lead_id, dir, text, referral, status, at) VALUES (?, 'in', 'Hello', ?, 'done', ?)", wl, JSON.stringify({ source_type: "ad", source_id: "31", ctwa_clid: "sample-click-1" }), t);
  const chatDeal = call(owner, "POST", "deals", { pipeline: "shortlist-sales", title: "Sample chat lead" }).deal;
  sql.run("UPDATE wa_leads SET deal_id = ? WHERE id = ?", chatDeal.id, wl);
  hook({ channel: "shortlist", part: 1, parts: 1, account: ACC, since: days(-37), until: days(0), daily: [],
    items: [{ level: "campaign", id: "11", name: "Sample Spring-27", status: "ACTIVE" }, { level: "ad", id: "31", campaign_id: "11", name: "Sample ad", status: "ACTIVE" }] });
  assert.equal(call(owner, "GET", `deals/${chatDeal.id}`).deal.campaign_id, camp.id);
  // events: a Lead for each, then a Purchase when the form lead is won
  let ev = hook({ channel: "shortlist", op: "pull" }).events;
  assert.deepEqual(ev.map((e) => [e.event, e.source, e.payload.lead_id || e.payload.ctwa_clid]).sort(), [["Lead", "form", "7001"], ["Lead", "whatsapp", "sample-click-1"]]);
  hook({ channel: "shortlist", op: "events", done: ev.map((e) => ({ id: e.id, ok: true })) });
  call(owner, "POST", `deals/${deal[0].id}/move`, { stage: "Paid" });
  sql.run("UPDATE deals SET value = 9000 WHERE id = ?", deal[0].id);
  ev = hook({ channel: "shortlist", op: "pull" }).events;
  assert.deepEqual(ev.map((e) => [e.event, e.payload.value, e.payload.currency]), [["Purchase", 9000, "AED"]]);
  assert.equal(hook({ channel: "nobody", op: "pull" }).ignored.length > 0, true);
});
