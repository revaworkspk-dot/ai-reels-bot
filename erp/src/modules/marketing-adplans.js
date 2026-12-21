// Marketing > Ads, phases B and C (decisions 145-147): the Desk drafts Meta campaigns, has them made in Meta PAUSED, and only an
// owner's Go live starts spending, under each company's monthly cap. The Desk never holds the Meta key: every change is an order
// (mkt_ad_jobs) that the GitHub workflow meta-ads-sync.yml (pipeline/meta_ads.py, key ERP_META_ADS_TOKEN) collects from /hooks/ads,
// carries out, and reports back. Double lock (decision 147): Go live checks the cap here, and the Meta campaign's own spending limit
// is set to what is left of the month's cap. When a month's spend reaches the cap, the Desk orders every campaign it started for
// that company paused and tells the owners. Pausing never spends money, so owners and managers may pause.
// Phase B: Meta lead-form leads arrive as deals (source "meta form"), WhatsApp chats from an ad get the ad's campaign, and the
// Conversions API events (a lead, a client won) are queued here for the workflow to send to Meta's dataset.
import { handle, houseUser } from "../core.js"; // used only for Meta form leads, so they go through the same intake as website enquiries

const clip = (v, n = 200) => (v == null ? "" : String(v).trim().slice(0, n));
const id = (v) => (/^\d{1,25}$/.test(String(v ?? "")) ? String(v) : null);
const money = (v) => (v !== null && v !== "" && Number.isFinite(+v) ? Math.round(+v * 100) / 100 : null);
const isDay = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v || ""));
const slug = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const parse = (v, d) => { try { return v == null ? d : JSON.parse(v); } catch { return d; } };
const EVENT_DAYS = 7; // Meta takes events up to 7 days old

export const GOALS = { whatsapp: "Chats on WhatsApp", form: "Meta lead form" };
export const PLAN_STATUS = { draft: "Draft", creating: "Being made in Meta", paused: "Ready, paused", going_live: "Going live", live: "Live", pausing: "Pausing", failed: "Problem" };
export const DEFAULT_AUDIENCE = { countries: ["AE"], age_min: 28, age_max: 55 }; // decision 146
export const DEFAULT_CAPS = { shortlist: 1000, atc: 500 }; // decision 146, AED a month: filled in once, then Marketing > Settings rules
const MIN_DAILY = 5; // Meta's floor for a daily budget is about AED 4-5

export const ADPLANS_SCHEMA = `
CREATE TABLE IF NOT EXISTS mkt_ad_plans (id INTEGER PRIMARY KEY AUTOINCREMENT, entity TEXT NOT NULL, name TEXT NOT NULL, desk_campaign_id INTEGER, goal TEXT NOT NULL,
  countries TEXT, age_min INTEGER, age_max INTEGER, daily_budget REAL NOT NULL, start_date TEXT, end_date TEXT NOT NULL, image_url TEXT, primary_text TEXT, headline TEXT,
  form_id TEXT, status TEXT NOT NULL DEFAULT 'draft', meta_campaign_id TEXT, meta_adset_id TEXT, meta_ad_id TEXT, spend_cap REAL, error TEXT, created_by INTEGER,
  live_by INTEGER, live_at TEXT, created_at TEXT, updated_at TEXT);
CREATE INDEX IF NOT EXISTS mkt_ad_plans_entity ON mkt_ad_plans (entity, status);
CREATE TABLE IF NOT EXISTS mkt_ad_jobs (id INTEGER PRIMARY KEY AUTOINCREMENT, entity TEXT NOT NULL, plan_id INTEGER NOT NULL, action TEXT NOT NULL, payload TEXT,
  status TEXT NOT NULL DEFAULT 'queued', result TEXT, created_by INTEGER, sent_at TEXT, created_at TEXT, updated_at TEXT);
CREATE INDEX IF NOT EXISTS mkt_ad_jobs_status ON mkt_ad_jobs (status, entity);
CREATE TABLE IF NOT EXISTS mkt_ad_events (id INTEGER PRIMARY KEY AUTOINCREMENT, entity TEXT NOT NULL, deal_id INTEGER NOT NULL, event TEXT NOT NULL, source TEXT NOT NULL,
  payload TEXT, status TEXT NOT NULL DEFAULT 'queued', error TEXT, created_at TEXT, updated_at TEXT);
CREATE UNIQUE INDEX IF NOT EXISTS mkt_ad_events_one ON mkt_ad_events (deal_id, event);
CREATE TABLE IF NOT EXISTS mkt_ad_form_leads (id INTEGER PRIMARY KEY AUTOINCREMENT, entity TEXT NOT NULL, lead_id TEXT NOT NULL, form_id TEXT, ad_meta_id TEXT,
  campaign_meta_id TEXT, deal_id INTEGER, created_at TEXT, updated_at TEXT);
CREATE UNIQUE INDEX IF NOT EXISTS mkt_ad_form_leads_one ON mkt_ad_form_leads (lead_id);`;
export const ADPLANS_TABLES = ["mkt_ad_plans", "mkt_ad_jobs", "mkt_ad_events", "mkt_ad_form_leads"];

/** The monthly caps of decision 146, written once into Marketing > Settings (a person can change them there after). */
export function seedCaps(sql) {
  const put = (entity, key, value, t) => sql.run("INSERT INTO settings (entity, key, value, updated_at) VALUES (?,?,?,?) ON CONFLICT (entity, key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at",
    entity, key, JSON.stringify(value), t);
  for (const [entity, cap] of Object.entries(DEFAULT_CAPS)) {
    if (sql.all("SELECT 1 FROM settings WHERE entity = ? AND key = 'marketing.ads_cap_seeded'", entity).length) continue;
    const t = new Date().toISOString(), has = sql.all("SELECT value FROM settings WHERE entity = ? AND key = 'marketing.ads_monthly_budget'", entity)[0];
    if (!has || has.value == null || has.value === "null") put(entity, "marketing.ads_monthly_budget", cap, t);
    put(entity, "marketing.ads_cap_seeded", t, t);
  }
}

// ---------- money: what is left of a month's cap ----------
const monthEnd = (kit) => { const [y, m] = kit.today.split("-").map(Number); return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10); };
const daysLeft = (kit, p) => { const from = p.start_date && p.start_date > kit.today ? p.start_date : kit.today, to = [p.end_date, monthEnd(kit)].sort()[0];
  return to < from ? 0 : Math.round((Date.parse(to) - Date.parse(from)) / 864e5) + 1; };
const cap = (kit, entity) => money(kit.setting(entity, "marketing.ads_monthly_budget", null));
const monthSpend = (kit, entity) => kit.round2(kit.sql.all("SELECT COALESCE(SUM(spend), 0) AS s FROM mkt_ad_daily WHERE entity = ? AND date >= ?", entity, kit.today.slice(0, 8) + "01")[0].s);
const campaignSpend = (kit, metaId) => (metaId ? money(kit.sql.all("SELECT spend_total FROM mkt_ad_items WHERE meta_id = ?", metaId)[0]?.spend_total) || 0 : 0);

/** This month for one company: the cap, what Meta says was spent, and what live campaigns are still set to spend. */
export function room(kit, entity, except = null) {
  const c = cap(kit, entity), spent = monthSpend(kit, entity);
  const live = kit.sql.all("SELECT * FROM mkt_ad_plans WHERE entity = ? AND status IN ('live', 'going_live', 'pausing') AND id != ?", entity, except ?? 0); // pausing: still spending until Meta confirms
  const committed = kit.round2(live.reduce((n, p) => n + p.daily_budget * daysLeft(kit, p), 0));
  return { cap: c, spent, committed, left: c == null ? null : kit.round2(Math.max(0, c - spent - committed)) };
}

// ---------- orders for the GitHub workflow ----------
function order(kit, plan, action, payload) {
  const t = kit.now();
  if (["live", "pause"].includes(action)) // the newest order wins: an older "go live" (or "pause") still waiting is never sent again after it
    kit.sql.run("UPDATE mkt_ad_jobs SET status = 'superseded', updated_at = ? WHERE plan_id = ? AND action IN ('live', 'pause') AND status IN ('queued', 'sent')", t, plan.id);
  kit.sql.run("INSERT INTO mkt_ad_jobs (entity, plan_id, action, payload, created_by, created_at, updated_at) VALUES (?,?,?,?,?,?,?)", plan.entity, plan.id, action, JSON.stringify(payload), kit.user.id, t, t);
  const channel = kit.setting(plan.entity, "marketing.reel_channel", "") || plan.entity;
  // start the workflow now (it also runs every 3 hours, so nothing is lost when GitHub cannot be reached)
  const waiting = kit.sql.all("SELECT 1 FROM outbox WHERE kind = 'github.dispatch' AND status = 'queued' AND ref_type = 'ad-order' AND entity = ? LIMIT 1", plan.entity).length;
  if (!waiting && kit.REGISTRY.CONNECTORS["github.dispatch"]) kit.outbox.add("github.dispatch", { entity: plan.entity, title: `Meta ads: ${action} "${plan.name}"`, area: "marketing", ref_type: "ad-order", ref_id: plan.id,
    payload: { workflow: "meta-ads-sync.yml", inputs: { channel, mode: "act" } } });
}
const setPlan = (kit, p, set) => { const cols = Object.keys(set); kit.sql.run(`UPDATE mkt_ad_plans SET ${cols.map((c) => `${c} = ?`).join(", ")}, updated_at = ? WHERE id = ?`, ...Object.values(set), kit.now(), p.id);
  return kit.sql.all("SELECT * FROM mkt_ad_plans WHERE id = ?", p.id)[0]; };

const createPayload = (p) => ({ name: metaName(p), goal: p.goal, countries: parse(p.countries, DEFAULT_AUDIENCE.countries), age_min: p.age_min, age_max: p.age_max, daily_budget: p.daily_budget,
  start: p.start_date, end: p.end_date, image_url: p.image_url, text: p.primary_text, headline: p.headline, form_id: p.form_id || null,
  have: { campaign: p.meta_campaign_id, adset: p.meta_adset_id, ad: p.meta_ad_id } }); // a retry carries on where the last try stopped
function metaName(p) { return `${p.name} [${p.code || ""}]`.replace(/ \[\]$/, ""); }

// ---------- the plans: drafted by owners and managers ----------
function readPlan(kit, b, before = {}) {
  const goal = b.goal ?? before.goal ?? "whatsapp";
  if (!GOALS[goal]) kit.fail(400, "The goal is chats on WhatsApp or a Meta lead form");
  const name = clip(b.name ?? before.name, 120); if (!name) kit.fail(400, "Give the campaign a name");
  const daily = money(b.daily_budget ?? before.daily_budget); if (!(daily >= MIN_DAILY && daily <= 100000)) kit.fail(400, `The daily budget is at least ${MIN_DAILY} a day`);
  const start = clip(b.start_date ?? before.start_date, 10) || kit.today, end = clip(b.end_date ?? before.end_date, 10) || monthEnd(kit);
  if (!isDay(start) || !isDay(end) || end < start) kit.fail(400, "Check the dates: the last day comes on or after the first");
  if (end < kit.today) kit.fail(400, "The last day has already passed");
  const ageMin = Math.round(+(b.age_min ?? before.age_min ?? DEFAULT_AUDIENCE.age_min)), ageMax = Math.round(+(b.age_max ?? before.age_max ?? DEFAULT_AUDIENCE.age_max));
  if (!(ageMin >= 18 && ageMax <= 65 && ageMin <= ageMax)) kit.fail(400, "Ages run from 18 to 65");
  const raw = b.countries ?? parse(before.countries, null) ?? DEFAULT_AUDIENCE.countries, countries = (Array.isArray(raw) ? raw : String(raw).split(/[\s,]+/)).map((c) => String(c).trim().toUpperCase()).filter(Boolean);
  if (!countries.length || countries.length > 25 || countries.some((c) => !/^[A-Z]{2}$/.test(c))) kit.fail(400, "Countries are two-letter codes, e.g. AE");
  const image = clip(b.image_url ?? before.image_url, 1000); if (image && !/^https:\/\/[^\s]+$/.test(image)) kit.fail(400, "The picture is a web address starting with https://");
  const form = clip(b.form_id ?? before.form_id, 25); if (goal === "form" && form && !id(form)) kit.fail(400, "The lead form id is the number Meta shows for the form");
  return { name, goal, daily_budget: daily, start_date: start, end_date: end, age_min: ageMin, age_max: ageMax, countries: JSON.stringify(countries), image_url: image || null,
    primary_text: clip(b.primary_text ?? before.primary_text, 2000) || null, headline: clip(b.headline ?? before.headline, 120) || null, form_id: goal === "form" ? form || null : null };
}

function newCode(kit, entity, name) {
  const base = (slug(name).slice(0, 24) || "ad") + "-ad";
  for (let n = 1; n < 500; n++) { const code = n === 1 ? base : `${base}-${n}`; if (!kit.sql.all("SELECT 1 FROM mkt_campaigns WHERE entity = ? AND code = ?", entity, code).length) return code; }
  return `${base}-${Date.now()}`;
}

const shape = (kit, p) => ({ ...p, countries: parse(p.countries, []), status_label: PLAN_STATUS[p.status] || p.status, goal_label: GOALS[p.goal] || p.goal,
  code: kit.sql.all("SELECT code FROM mkt_campaigns WHERE id = ?", p.desk_campaign_id ?? 0)[0]?.code || null, created_by_name: p.created_by ? kit.userName(p.created_by) : null,
  live_by_name: p.live_by ? kit.userName(p.live_by) : null, spent: campaignSpend(kit, p.meta_campaign_id),
  orders: kit.sql.all("SELECT id, action, status, result, created_at, updated_at FROM mkt_ad_jobs WHERE plan_id = ? ORDER BY id DESC LIMIT 5", p.id).map((j) => ({ ...j, result: parse(j.result, null) })) });

/** /api/marketing-ad-plans[/id[/action]]: GET the plans and each company's room; POST a draft; PUT a draft; POST /id/make|live|pause|delete. */
export function plansRoute(kit, req) {
  const sc = kit.scope, marks = sc.map(() => "?").join(",") || "''";
  if (req.m === "GET" && !req.id) {
    const plans = kit.sql.all(`SELECT * FROM mkt_ad_plans WHERE entity IN (${marks}) ORDER BY CASE status WHEN 'live' THEN 0 WHEN 'going_live' THEN 1 WHEN 'paused' THEN 2 ELSE 3 END, id DESC`, ...sc);
    return kit.ok({ plans: plans.map((p) => shape(kit, p)), rooms: Object.fromEntries(sc.map((e) => [e, room(kit, e)])), goals: GOALS, defaults: { ...DEFAULT_AUDIENCE, end_date: monthEnd(kit) },
      can_go_live: kit.can("owner"), can_draft: kit.can("owner", "manager") });
  }
  kit.canWrite(["owner", "manager"]);
  const plan = req.id ? kit.sql.all("SELECT * FROM mkt_ad_plans WHERE id = ?", +req.id)[0] : null;
  if (req.id && (!plan || !kit.mine.includes(plan.entity))) kit.fail(404, "No such ad campaign");
  if (req.m === "POST" && !req.id) {
    const entity = kit.entityOf(req.body.entity), v = readPlan(kit, req.body), t = kit.now();
    const desk = kit.create("campaigns", { entity, name: v.name, code: newCode(kit, entity, v.name) });
    kit.sql.run(`INSERT INTO mkt_ad_plans (${Object.keys(v).join(", ")}, entity, desk_campaign_id, status, created_by, created_at, updated_at) VALUES (${Object.keys(v).map(() => "?").join(",")},?,?,?,?,?,?)`,
      ...Object.values(v), entity, desk.id, "draft", kit.user.id, t, t);
    const p = kit.sql.all("SELECT * FROM mkt_ad_plans WHERE id = last_insert_rowid()")[0];
    kit.log("ad-plan", "marketing", p.id, entity, null, { name: p.name, goal: p.goal, daily_budget: p.daily_budget, end_date: p.end_date }, "marketing");
    return kit.ok({ plan: shape(kit, p) }, 201);
  }
  if (req.m === "PUT" && plan && !req.sub) {
    if (!["draft", "failed", "paused"].includes(plan.status)) kit.fail(400, "Pause the campaign before changing it");
    if (plan.status === "paused" || plan.meta_campaign_id) kit.fail(400, "This campaign is already made in Meta: change it in Ads Manager, or make a new one");
    const v = readPlan(kit, req.body, plan), p = setPlan(kit, plan, v);
    kit.log("ad-plan-edit", "marketing", p.id, p.entity, { daily_budget: plan.daily_budget, end_date: plan.end_date }, { daily_budget: p.daily_budget, end_date: p.end_date }, "marketing");
    return kit.ok({ plan: shape(kit, p) });
  }
  if (req.m !== "POST" || !plan) kit.fail(405, "Not supported");
  const sub = req.sub;
  if (sub === "delete") {
    if (plan.meta_campaign_id || !["draft", "failed"].includes(plan.status)) kit.fail(400, "Only a draft that is not in Meta yet can be deleted; pause the others");
    kit.sql.run("DELETE FROM mkt_ad_jobs WHERE plan_id = ?", plan.id); kit.sql.run("DELETE FROM mkt_ad_plans WHERE id = ?", plan.id);
    kit.log("ad-plan-delete", "marketing", plan.id, plan.entity, { name: plan.name }, null, "marketing");
    return kit.ok({ deleted: plan.id });
  }
  if (sub === "make") { // make it in Meta, everything PAUSED: costs nothing
    if (!["draft", "failed"].includes(plan.status) || (plan.status === "failed" && plan.meta_ad_id)) kit.fail(400, "This campaign is already made in Meta");
    if (!plan.image_url) kit.fail(400, "Add the picture's web address first (from Studio or the Library)");
    if (!plan.primary_text) kit.fail(400, "Add the ad's text first");
    if (plan.goal === "form" && !plan.form_id) kit.fail(400, "Add the Meta lead form's id first");
    const p = setPlan(kit, plan, { status: "creating", error: null });
    order(kit, { ...p, code: shape(kit, p).code }, "create", createPayload({ ...p, code: shape(kit, p).code }));
    kit.log("ad-plan-make", "marketing", p.id, p.entity, { status: plan.status }, { status: "creating", spends: false }, "marketing");
    return kit.ok({ plan: shape(kit, p) });
  }
  if (sub === "live") { // the only door to spending: owners only, under the month's cap (decision 146)
    if (!kit.can("owner")) kit.fail(403, "Only an owner can start spending on ads");
    if (plan.status !== "paused" || !plan.meta_campaign_id || !plan.meta_adset_id || !plan.meta_ad_id) kit.fail(400, "The campaign must be made in Meta and paused first");
    if (plan.end_date < kit.today) kit.fail(400, "The last day has passed: make a new campaign");
    const r = room(kit, plan.entity, plan.id), need = kit.round2(plan.daily_budget * daysLeft(kit, plan)), cur = "AED";
    if (r.cap == null) kit.fail(400, "Set this company's monthly ad budget first (Marketing, Settings): it is the cap");
    if (need > r.left) kit.fail(400, `Over this month's cap: ${cur} ${r.cap} cap, ${cur} ${r.spent} spent, ${cur} ${r.committed} set aside for live campaigns, so ${cur} ${r.left} is left; this campaign needs ${cur} ${need} to the end of ${plan.end_date < monthEnd(kit) ? plan.end_date : "the month"}. Lower its daily budget or end it sooner.`);
    const spendCap = kit.round2(campaignSpend(kit, plan.meta_campaign_id) + r.left); // Meta's own lock: never more than what is left of the cap
    const p = setPlan(kit, plan, { status: "going_live", spend_cap: spendCap, live_by: kit.user.id, live_at: kit.now(), error: null });
    order(kit, p, "live", { campaign: p.meta_campaign_id, adset: p.meta_adset_id, ad: p.meta_ad_id, spend_cap: spendCap, end: p.end_date });
    kit.log("ad-go-live", "marketing", p.id, p.entity, { status: "paused" }, { status: "going_live", daily_budget: p.daily_budget, spend_cap: spendCap, month_cap: r.cap, month_spent: r.spent }, "marketing");
    return kit.ok({ plan: shape(kit, p), room: room(kit, p.entity) });
  }
  if (sub === "pause") return kit.ok({ plan: shape(kit, pausePlan(kit, plan, "a person")) });
  kit.fail(404, "Not found");
}

function pausePlan(kit, plan, why) {
  if (!["live", "going_live", "paused", "failed"].includes(plan.status) || !plan.meta_campaign_id) kit.fail(400, "This campaign is not running in Meta");
  const p = setPlan(kit, plan, { status: "pausing" });
  order(kit, p, "pause", { campaign: p.meta_campaign_id });
  kit.log("ad-pause", "marketing", p.id, p.entity, { status: plan.status }, { status: "pausing", why }, "marketing");
  return p;
}

// ---------- after each sync: the cap, plans' state as Meta sees it, and where ad leads came from ----------
/** Called after the first part of a sync for one company. */
export function afterSync(kit, entity) {
  // 1. what Meta says about the campaigns the Desk made
  for (const p of kit.sql.all("SELECT * FROM mkt_ad_plans WHERE entity = ? AND status IN ('live', 'paused') AND meta_campaign_id IS NOT NULL", entity)) {
    const m = kit.sql.all("SELECT status FROM mkt_ad_items WHERE meta_id = ?", p.meta_campaign_id)[0];
    if (p.status === "live" && m && /PAUSED|ARCHIVED|DELETED|REMOVED/.test(m.status || "")) setPlan(kit, p, { status: "paused" }); // paused in Ads Manager, or by Meta's spending limit
  }
  // 2. the cap (decision 147): reached -> pause everything the Desk started for this company, and tell the owners
  const r = room(kit, entity), live = kit.sql.all("SELECT * FROM mkt_ad_plans WHERE entity = ? AND status IN ('live', 'going_live')", entity);
  if (r.cap != null && r.spent >= r.cap && live.length) {
    for (const p of live) pausePlan(kit, p, "monthly cap reached");
    const title = `Ads paused: this month's cap of AED ${r.cap} is reached`, notes = `AED ${r.spent} spent this month. The Desk paused ${live.length} campaign(s): ${live.map((p) => p.name).join(", ")}. To spend more, raise the monthly ad budget in Marketing, Settings, then tap Go live again.`;
    kit.act({ entity, kind: "task.create", title, body: notes, payload: { title, due: kit.today, notes }, dedupe: `ads-cap:${entity}:${kit.today.slice(0, 7)}`, quiet_days: 31 });
  }
  linkAdChats(kit, entity);
}

const hasTable = (kit, t) => kit.sql.all("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?", t).length > 0;
/** A WhatsApp chat that started from an ad: its deal gets that ad's Desk campaign. Returns what each ad chat carries for the Conversions API. */
function adChats(kit, entity) {
  if (!hasTable(kit, "wa_leads") || !hasTable(kit, "wa_lead_msgs")) return [];
  return kit.sql.all(`SELECT l.deal_id, m.referral FROM wa_leads l JOIN wa_lead_msgs m ON m.lead_id = l.id WHERE l.entity = ? AND l.deal_id IS NOT NULL AND m.referral IS NOT NULL
    AND m.id = (SELECT MIN(id) FROM wa_lead_msgs WHERE lead_id = l.id AND referral IS NOT NULL)`, entity).map((r) => ({ deal_id: r.deal_id, ...parse(r.referral, {}) }));
}
function linkAdChats(kit, entity) {
  for (const c of adChats(kit, entity)) {
    const ad = id(c.source_id) && kit.sql.all("SELECT campaign_meta_id FROM mkt_ad_items WHERE meta_id = ?", c.source_id)[0];
    const camp = ad && kit.sql.all("SELECT desk_campaign_id FROM mkt_ad_items WHERE meta_id = ?", ad.campaign_meta_id)[0]?.desk_campaign_id;
    if (camp) kit.sql.run("UPDATE deals SET campaign_id = ?, updated_at = ? WHERE id = ? AND campaign_id IS NULL", camp, kit.now(), c.deal_id);
  }
}

// ---------- the Conversions API queue ----------
/** Deals that came from an ad: a Lead event when they arrive, a Purchase event when they are won (sent by the workflow). */
function queueEvents(kit, entity) {
  const since = kit.addDays(kit.today, -(EVENT_DAYS - 1)), t = kit.now(), PIPES = kit.PIPELINES;
  const won = (d) => { const p = PIPES[d.pipeline]; return p && d.stage === (p.won || p.closed?.[0]); };
  const add = (d, event, source, payload) => kit.sql.run("INSERT OR IGNORE INTO mkt_ad_events (entity, deal_id, event, source, payload, created_at, updated_at) VALUES (?,?,?,?,?,?,?)",
    entity, d.id, event, source, JSON.stringify(payload), t, t);
  const origins = [
    ...adChats(kit, entity).filter((c) => c.ctwa_clid).map((c) => ({ deal_id: c.deal_id, source: "whatsapp", key: { ctwa_clid: String(c.ctwa_clid).slice(0, 500) } })),
    ...kit.sql.all("SELECT deal_id, lead_id FROM mkt_ad_form_leads WHERE entity = ? AND deal_id IS NOT NULL", entity).map((f) => ({ deal_id: f.deal_id, source: "form", key: { lead_id: f.lead_id } })),
  ];
  for (const o of origins) {
    const d = kit.sql.all("SELECT id, pipeline, stage, value, created_at, closed_at FROM deals WHERE id = ?", o.deal_id)[0]; if (!d) continue;
    if (String(d.created_at).slice(0, 10) >= since) add(d, "Lead", o.source, { ...o.key, at: d.created_at });
    if (won(d) && String(d.closed_at || d.created_at).slice(0, 10) >= since) add(d, "Purchase", o.source, { ...o.key, at: d.closed_at || t, value: money(d.value) || 0, currency: "AED" });
  }
  kit.sql.run("UPDATE mkt_ad_events SET status = 'expired', updated_at = ? WHERE entity = ? AND status = 'queued' AND substr(created_at, 1, 10) < ?", t, entity, since);
}

// ---------- the workflow's calls (/hooks/ads with op) ----------
/** { op: "pull" } -> orders and events to send; { op: "results", results } ; { op: "events", done } ; { op: "leads", leads }. */
export function adOps(kit, entity, body) {
  const t = kit.now();
  if (body.op === "pull") {
    queueEvents(kit, entity);
    const jobs = kit.sql.all("SELECT * FROM mkt_ad_jobs WHERE entity = ? AND (status = 'queued' OR (status = 'sent' AND sent_at < ?)) ORDER BY id LIMIT 20", entity, new Date(Date.now() - 30 * 60e3).toISOString());
    for (const j of jobs) kit.sql.run("UPDATE mkt_ad_jobs SET status = 'sent', sent_at = ?, updated_at = ? WHERE id = ?", t, t, j.id);
    const events = kit.sql.all("SELECT id, deal_id, event, source, payload FROM mkt_ad_events WHERE entity = ? AND status = 'queued' ORDER BY id LIMIT 200", entity).map((e) => ({ ...e, payload: parse(e.payload, {}) }));
    const forms = kit.sql.all("SELECT DISTINCT form_id FROM mkt_ad_plans WHERE entity = ? AND goal = 'form' AND form_id IS NOT NULL", entity).map((r) => r.form_id);
    return { entity, jobs: jobs.map((j) => ({ id: j.id, action: j.action, ...parse(j.payload, {}) })), events, forms };
  }
  if (body.op === "results") {
    let n = 0;
    for (const r of (Array.isArray(body.results) ? body.results : []).slice(0, 50)) {
      const j = kit.sql.all("SELECT * FROM mkt_ad_jobs WHERE id = ? AND entity = ?", +r.id, entity)[0]; if (!j) continue;
      const plan = kit.sql.all("SELECT * FROM mkt_ad_plans WHERE id = ?", j.plan_id)[0], ok = r.ok === true, err = ok ? null : clip(r.error, 300) || "Meta did not say why";
      kit.sql.run("UPDATE mkt_ad_jobs SET status = ?, result = ?, updated_at = ? WHERE id = ?", j.status === "superseded" ? "superseded" : ok ? "done" : "failed", JSON.stringify({ ok, error: err, ids: r.ids || null }), t, j.id); n++;
      if (!plan) continue;
      const ids = r.ids || {}, keep = { meta_campaign_id: id(ids.campaign) || plan.meta_campaign_id, meta_adset_id: id(ids.adset) || plan.meta_adset_id, meta_ad_id: id(ids.ad) || plan.meta_ad_id };
      if (j.status === "superseded") { setPlan(kit, plan, keep); continue; } // a later order (e.g. pause) decides the plan's state, not this late answer
      const next = j.action === "create" ? (ok ? "paused" : "failed") : j.action === "live" ? (ok ? "live" : "paused") : ok ? "paused" : plan.status === "pausing" ? "live" : plan.status;
      setPlan(kit, plan, { ...keep, status: next, error: err });
      kit.log(`ad-${j.action}-${ok ? "done" : "failed"}`, "marketing", plan.id, entity, { status: plan.status }, { status: next, error: err, ...keep }, "marketing");
      if (!ok && j.action === "pause") { const title = `Meta did not pause "${plan.name}"`, notes = `${err}. Pause it by hand in Ads Manager: https://adsmanager.facebook.com/adsmanager/manage/campaigns`;
        kit.act({ entity, kind: "task.create", title, body: notes, payload: { title, due: kit.today, notes }, dedupe: `ads-pause-failed:${plan.id}:${kit.today}`, quiet_days: 1 }); }
    }
    return { entity, results: n };
  }
  if (body.op === "events") {
    let n = 0;
    for (const e of (Array.isArray(body.done) ? body.done : []).slice(0, 500)) {
      kit.sql.run("UPDATE mkt_ad_events SET status = ?, error = ?, updated_at = ? WHERE id = ? AND entity = ?", e.ok ? "sent" : "failed", e.ok ? null : clip(e.error, 300), t, +e.id, entity); n++;
    }
    return { entity, events: n };
  }
  if (body.op === "leads") return { entity, ...takeFormLeads(kit, entity, body.leads) };
  return { ignored: "Unknown op" };
}

const FIELD = (fd, ...names) => { for (const n of names) { const v = fd[n]; if (v) return clip(Array.isArray(v) ? v[0] : v, 200); } return ""; };
/** Meta lead-form answers become a contact and a deal (source "meta form"), through the same intake as the website's form. */
function takeFormLeads(kit, entity, leads) {
  let added = 0, known = 0;
  const user = houseUser(kit.sql, "meta-forms", "Meta lead forms");
  for (const l of (Array.isArray(leads) ? leads : []).slice(0, 500)) {
    const lid = id(l?.id); if (!lid) continue;
    if (kit.sql.all("SELECT 1 FROM mkt_ad_form_leads WHERE lead_id = ?", lid).length) { known++; continue; }
    const fd = l.fields && typeof l.fields === "object" ? l.fields : {};
    const name = FIELD(fd, "full_name", "name") || [FIELD(fd, "first_name"), FIELD(fd, "last_name")].filter(Boolean).join(" ") || "Meta form lead";
    const camp = id(l.campaign_id) && kit.sql.all("SELECT desk_campaign_id FROM mkt_ad_items WHERE meta_id = ?", l.campaign_id)[0]?.desk_campaign_id;
    const other = Object.entries(fd).filter(([k]) => !/^(full_name|name|first_name|last_name|email|phone_number|phone)$/.test(k)).map(([k, v]) => `${k.replace(/_/g, " ")}: ${clip(Array.isArray(v) ? v.join(", ") : v, 300)}`);
    let deal = null;
    try {
      deal = handle(kit.sql, user, { method: "POST", path: "/api/lead-intake", query: {}, body: { entity, name, email: FIELD(fd, "email"), phone: FIELD(fd, "phone_number", "phone"),
        source: "meta form", campaign_id: camp || undefined, consent: false, message: ["Filled in a Meta lead form.", ...other].join("\n").slice(0, 2000) } }, { system: true, env: kit.env, test: kit.test }).data;
    } catch (e) { if (!(e && e.status)) throw e; } // a lead with neither phone nor email: kept as seen, nothing to file
    kit.sql.run("INSERT INTO mkt_ad_form_leads (entity, lead_id, form_id, ad_meta_id, campaign_meta_id, deal_id, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?)",
      entity, lid, id(l.form_id), id(l.ad_id), id(l.campaign_id), deal?.deal_id ?? null, kit.now(), kit.now());
    added++;
  }
  return { leads: added, known };
}
