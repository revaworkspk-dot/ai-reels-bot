// Marketing > Ads: Meta ad spend and results (phase A), and campaigns made from the Desk (phase C, decisions 145-147). The numbers
// come from Meta every 3 hours (GitHub workflow "Meta ads sync"). Owners and managers draft a campaign and have it made in Meta,
// paused: that costs nothing. Only an owner's Go live starts spending, and never beyond what is left of the company's monthly cap.
// A Meta campaign can be linked to a Desk campaign, so the leads and wins in the Desk are counted against the real spend.
import { $, api, scoped, head, tiles, table, bars, section, tag, etag, btn, ask, act, can, note, when, day, money, setParams, ENTITY } from "/ui.js";

const pct = (r) => (r == null ? "" : `${(r * 100).toFixed(r < 0.1 ? 2 : 1)}%`);
const n = (v) => (v == null ? "" : Number(v).toLocaleString("en-GB"));
const STATUS = { ACTIVE: ["Running", "green"], PAUSED: ["Paused", ""], CAMPAIGN_PAUSED: ["Paused", ""], ADSET_PAUSED: ["Paused", ""], ARCHIVED: ["Archived", ""],
  REMOVED: ["Removed", "late"], DELETED: ["Removed", "late"], IN_PROCESS: ["Starting", "gold"], WITH_ISSUES: ["Has issues", "late"], DISAPPROVED: ["Not approved", "late"], PENDING_REVIEW: ["In review", "gold"] };
const status = (s) => (s ? tag(...(STATUS[s] || [String(s).toLowerCase().replace(/_/g, " "), ""])) : "");
const OBJECTIVE = { OUTCOME_LEADS: "Leads", OUTCOME_ENGAGEMENT: "Engagement", OUTCOME_TRAFFIC: "Website visits", OUTCOME_AWARENESS: "Awareness", OUTCOME_SALES: "Sales", MESSAGES: "Chats" };
const manager = (id) => `https://adsmanager.facebook.com/adsmanager/manage/campaigns?act=${encodeURIComponent(id)}`;
const select = (opts, value) => $("select", {}, ...opts.map(([v, t]) => $("option", { value: v, textContent: t, selected: String(v) === String(value ?? "") })));

function linkDialog(c, r) {
  const mine = r.desk_campaigns.filter((d) => d.entity === c.entity);
  ask(`Link: ${c.name}`, [{ key: "campaign_id", label: "Desk campaign", options: [{ value: "", label: "Not linked" }, ...mine.map((d) => ({ value: String(d.id), label: d.name }))], value: c.desk_campaign_id ? String(c.desk_campaign_id) : "",
    hint: "Its Meta spend then counts as the Desk campaign's spend, and leads with that campaign count against it. Tip: put the Desk campaign's tracking code in the Meta campaign name and it links by itself." }],
  (v) => api("POST", "marketing-ads", { meta_id: c.meta_id, campaign_id: v.campaign_id ? +v.campaign_id : null }));
}

const PLAN_TONE = { live: "green", going_live: "gold", creating: "gold", pausing: "gold", failed: "late" };
function planDialog(pl, d, plan = null) {
  const v = plan || {}, ents = Object.keys(pl.rooms);
  ask(plan ? `Change: ${plan.name}` : "New Meta campaign", [
    ...(plan ? [] : [{ key: "entity", label: "Company", options: ents.map((e) => ({ value: e, label: ENTITY[e] || e })), value: ents[0] }]),
    { key: "name", label: "Name", value: v.name || "", required: true, hint: "Shown in Ads Manager with the Desk's tracking code, so its leads and spend link by themselves." },
    { key: "goal", label: "Goal", options: Object.entries(pl.goals).map(([value, label]) => ({ value, label })), value: v.goal || "whatsapp" },
    { key: "daily_budget", label: "Daily budget (AED)", type: "number", value: v.daily_budget ?? 50, required: true },
    { key: "start_date", label: "First day", type: "date", value: v.start_date || "" },
    { key: "end_date", label: "Last day", type: "date", value: v.end_date || d.end_date, required: true, hint: "Go live checks the month's cap up to this day, or to the month's end." },
    { key: "countries", label: "Countries", value: (v.countries || d.countries).join(", "), hint: "Two-letter codes: AE is the UAE." },
    { key: "age_min", label: "Youngest", type: "number", value: v.age_min ?? d.age_min }, { key: "age_max", label: "Oldest", type: "number", value: v.age_max ?? d.age_max },
    { key: "image_url", label: "Picture (web address)", value: v.image_url || "", placeholder: "https://…", hint: "The ad picture from Studio or the Library." },
    { key: "primary_text", label: "Ad text", type: "textarea", value: v.primary_text || "" },
    { key: "headline", label: "Headline", value: v.headline || "" },
    { key: "form_id", label: "Meta lead form id (lead-form goal only)", value: v.form_id || "" }],
  (x) => api(plan ? "PUT" : "POST", plan ? `marketing-ad-plans/${plan.id}` : "marketing-ad-plans", x), { wide: true, save: plan ? "Save" : "Save draft" });
}
function plansSection(pl) {
  if (!pl.can_draft && !pl.plans.length) return null;
  const cur = "AED", rooms = Object.entries(pl.rooms);
  const go = (p, what) => act(() => api("POST", `marketing-ad-plans/${p.id}/${what}`));
  const golive = (p) => { const r = pl.rooms[p.entity];
    if (confirm(`Start spending on "${p.name}"?\n\n${cur} ${p.daily_budget} a day until ${p.end_date}. This month: ${cur} ${r.spent} spent, ${cur} ${r.left ?? "?"} left of the ${cur} ${r.cap ?? "?"} cap. Meta will also stop it at that limit.`)) go(p, "live")(); };
  const buttons = (p) => [
    ["draft", "failed"].includes(p.status) && !p.meta_ad_id && pl.can_draft ? btn("Change", () => planDialog(pl, pl.defaults, p), "ghost small") : null,
    ["draft", "failed"].includes(p.status) && pl.can_draft ? btn(p.status === "failed" ? "Try again" : "Make in Meta (paused)", go(p, "make"), "small") : null,
    p.status === "paused" && pl.can_go_live ? btn("Go live", () => golive(p), "small") : null,
    ["live", "going_live"].includes(p.status) && pl.can_draft ? btn("Pause", go(p, "pause"), "small") : null,
    ["draft", "failed"].includes(p.status) && !p.meta_campaign_id && pl.can_draft ? btn("Delete", () => confirm(`Delete the draft "${p.name}"?`) && go(p, "delete")(), "ghost small") : null];
  return section("Campaigns made from the Desk",
    tiles(rooms.map(([e, r]) => ({ label: `${ENTITY[e] || e}: left this month`, value: r.cap == null ? "no cap set" : money(r.left, cur),
      hint: r.cap == null ? "set the monthly ad budget in Settings" : `cap ${money(r.cap, cur)}, spent ${money(r.spent, cur)}${r.committed ? `, booked ${money(r.committed, cur)}` : ""}`, tone: r.cap != null && r.left <= 0 ? "red" : undefined }))),
    pl.can_draft && $("div", { className: "a" }, btn("New campaign", () => planDialog(pl, pl.defaults))),
    table([{ label: "Campaign", get: (p) => $("span", {}, $("b", { textContent: p.name }), $("small", { textContent: ` ${p.goal_label}${p.code ? ` · ${p.code}` : ""}` })), copy: false },
      { label: "Company", get: (p) => etag(p.entity) }, { label: "Status", get: (p) => [tag(p.status_label, PLAN_TONE[p.status] || ""), p.error ? $("small", { textContent: ` ${p.error}` }) : null] },
      { label: "Per day", get: (p) => money(p.daily_budget, cur), num: true }, { label: "Until", get: (p) => day(p.end_date) },
      { label: "Audience", get: (p) => `${p.countries.join(", ")}, ${p.age_min}-${p.age_max}` }, { label: "Spent", get: (p) => money(p.spent, cur), num: true },
      { label: "Started by", get: (p) => (p.live_by_name ? `${p.live_by_name}, ${when(p.live_at)}` : "") },
      { label: "", get: (p) => $("span", { className: "a" }, ...buttons(p).filter(Boolean)), copy: false }], pl.plans, { empty: "No campaign made from the Desk yet." }),
    note("Make in Meta creates the campaign paused: nothing is spent. Only an owner can tap Go live, and only within what is left of this month's cap; Meta's own spending limit is set to the same amount. When a month's spend reaches the cap, the Desk pauses its campaigns and leaves the owners a task."));
}

export async function adsTab({ params }) {
  const days = +params.days || 30, [r, pl] = await Promise.all([api("GET", scoped(`marketing-ads?days=${days}`)), api("GET", scoped("marketing-ad-plans"))]), t = r.totals, cur = r.accounts[0]?.currency || "AED";
  const period = select([["7", "Last 7 days"], ["", "Last 30 days"], ["90", "Last 90 days"]], params.days || "");
  period.ariaLabel = "Period"; period.onchange = () => setParams({ days: period.value });
  if (!r.accounts.length) return [head("Ads", period),
    note("No ad account is connected yet. Once the Meta ads sync runs (every 3 hours), spend and results for each campaign and ad appear here, with the leads and clients they brought in the Desk."),
    plansSection(pl)];
  const boss = can("owner", "manager");
  return [head("Ads", period),
    ...r.accounts.map((a) => section(`${ENTITY[a.entity] || a.entity}: ${a.name || "Meta ad account"}`,
      tiles([{ label: "Spent this month", value: money(a.month_spend, a.currency), hint: a.ads_monthly_budget ? `of ${money(a.ads_monthly_budget, a.currency)} budget (${pct(a.budget_used)})` : "set a monthly budget in Settings",
          tone: a.budget_used >= 1 ? "red" : a.budget_used >= 0.8 ? "gold" : undefined },
        { label: "Target per result", value: a.ads_target_cpl ? money(a.ads_target_cpl, a.currency) : "not set", hint: "Marketing, Settings" }]),
      note(`Numbers from Meta, last updated ${a.synced_at ? when(a.synced_at) : "never"}. Campaigns made elsewhere are changed in Meta's Ads Manager.`),
      $("div", { className: "a" }, btn("Open Ads Manager", () => window.open(manager(a.account_id), "_blank", "noopener"), "ghost small")))),
    plansSection(pl),
    tiles([{ label: "Spent", value: money(t.spend, cur), hint: `${days} days` }, { label: "Results", value: n(t.results), hint: `${n(t.leads)} form leads, ${n(t.messages)} chats`, tone: "green" },
      { label: "Cost per result", value: t.cost_per_result != null ? money(t.cost_per_result, cur) : "n/a" },
      { label: "Leads in the Desk", value: n(t.desk_leads), hint: t.cost_per_desk_lead != null ? `${money(t.cost_per_desk_lead, cur)} each` : "from linked campaigns" },
      { label: "Clients won", value: n(t.won), hint: t.won ? `${money(t.won_value, cur)}, ${money(t.cost_per_client, cur)} each` : "from linked campaigns", tone: t.won ? "green" : undefined },
      { label: "Return", value: t.return_per_spend != null ? `${t.return_per_spend}x` : "n/a", hint: "won value per 1 spent" },
      { label: "Seen", value: n(t.impressions), hint: `click rate ${pct(t.ctr) || "n/a"}, ${t.cpm != null ? money(t.cpm, cur) : "n/a"} per 1,000` }]),
    section("Spend per day, last 14 days", bars(r.daily.slice(-14).map((d) => ({ label: day(d.date).replace(/ \d{4}$/, ""), value: d.spend, note: d.results ? `${d.results} result(s)` : "" })), { unit: `${cur} ` })),
    section("Campaigns", table([{ label: "Campaign", get: (c) => c.name, copy: false }, { label: "Entity", get: (c) => etag(c.entity) }, { label: "Status", get: (c) => status(c.status) },
      { label: "Goal", get: (c) => OBJECTIVE[c.objective] || (c.objective ? String(c.objective).toLowerCase().replace(/_/g, " ") : "") },
      { label: "Spent", get: (c) => money(c.spend, cur), num: true }, { label: "Results", get: (c) => n(c.results), num: true }, { label: "Per result", get: (c) => (c.cost_per_result != null ? money(c.cost_per_result, cur) : ""), num: true },
      { label: "Desk leads", get: (c) => n(c.desk_leads), num: true }, { label: "Won", get: (c) => (c.won ? `${c.won} (${money(c.won_value, cur)})` : ""), num: true },
      { label: "Desk campaign", get: (c) => c.desk_campaign || (boss ? "Link" : ""), copy: false }], r.by_campaign,
      { onRow: boss ? (c) => linkDialog(c, r) : null, empty: "No campaign spent anything in this period." }),
      boss && note("Open a campaign to link it to a Desk campaign: its spend then counts there, against the leads and clients it brought.")),
    section("Ads: what works", table([{ label: "Ad", get: (a) => $("span", { className: "ad-cell" }, a.thumb ? $("img", { src: a.thumb, alt: "", loading: "lazy", referrerPolicy: "no-referrer", width: 44, height: 44 }) : null,
        $("span", {}, $("b", { textContent: a.name }), a.campaign ? $("small", { textContent: ` ${a.campaign}` }) : null)), copy: false },
      { label: "Status", get: (a) => [status(a.status), a.tired ? tag("Tired", "late") : null] }, { label: "Spent", get: (a) => money(a.spend, cur), num: true },
      { label: "Stop rate", get: (a) => pct(a.hook_rate), num: true }, { label: "Watch rate", get: (a) => pct(a.hold_rate), num: true }, { label: "Click rate", get: (a) => pct(a.ctr), num: true },
      { label: "Results", get: (a) => n(a.results), num: true }, { label: "Per result", get: (a) => (a.cost_per_result != null ? money(a.cost_per_result, cur) : ""), num: true },
      { label: "Seen per person", get: (a) => (a.frequency_7d != null ? `${a.frequency_7d}x` : ""), num: true }], r.by_ad, { empty: "No ad spent anything in this period." }),
      note("Stop rate: of the people shown a video ad, how many watched 3 seconds (the hook). Watch rate: of those, how many watched most of it. Seen per person: times each person saw it this week; above 3.5 with falling clicks it is marked Tired.")),
    note("The Ads guard checks the numbers each morning and leaves a task when spend nears the monthly budget, an ad spends with no results, or an ad looks tired.")];
}
