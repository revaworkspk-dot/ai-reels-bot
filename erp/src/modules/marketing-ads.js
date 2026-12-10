// Marketing > Ads (decision 134, phase A: read-only). The bot workflow meta-ads-sync.yml (pipeline/meta_ads.py) reads each
// channel's Meta ad account every 3 hours and sends the numbers to /hooks/ads, signed with GitHub's identity token.
// This file only reads; campaigns made, started and paused from the Desk are in marketing-adplans.js (phases B and C). The Ads guard
// leaves tasks for a person (spend near the monthly budget, ads spending with no results, tired ads, numbers not updating).
// A Meta campaign is linked to a Desk campaign (by its tracking code in the Meta name, or by hand), so the Desk campaign's
// "spent" comes from Meta and its cost per lead and per client is real.

const LEVELS = ["campaign", "adset", "ad"];
const clip = (v, n) => (v == null || v === "" ? null : String(v).slice(0, n));
const id = (v) => (/^\d{1,25}$/.test(String(v ?? "")) ? String(v) : null);
const money = (v) => (Number.isFinite(+v) && v !== null && v !== "" ? Math.max(0, Math.round(+v * 100) / 100) : null);
const whole = (v) => (Number.isFinite(+v) ? Math.max(0, Math.round(+v)) : 0);
const isDay = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v || ""));
const slug = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const marks = (a) => a.map(() => "?").join(",") || "''";
const ratio = (a, b) => (b > 0 ? Math.round((a / b) * 10000) / 10000 : null);

export const ADS_SCHEMA = `
CREATE TABLE IF NOT EXISTS mkt_ad_accounts (id INTEGER PRIMARY KEY AUTOINCREMENT, entity TEXT NOT NULL, account_id TEXT NOT NULL, name TEXT, currency TEXT, timezone TEXT,
  status INTEGER, amount_spent REAL, spend_cap REAL, since TEXT, until TEXT, synced_at TEXT, created_at TEXT, updated_at TEXT);
CREATE UNIQUE INDEX IF NOT EXISTS mkt_ad_accounts_one ON mkt_ad_accounts (account_id);
CREATE TABLE IF NOT EXISTS mkt_ad_items (id INTEGER PRIMARY KEY AUTOINCREMENT, entity TEXT NOT NULL, account_id TEXT NOT NULL, level TEXT NOT NULL, meta_id TEXT NOT NULL,
  campaign_meta_id TEXT, adset_meta_id TEXT, name TEXT, status TEXT, objective TEXT, daily_budget REAL, lifetime_budget REAL, start_date TEXT, stop_date TEXT,
  spend_total REAL, thumb TEXT, text TEXT, reach_7d INTEGER, frequency_7d REAL, impressions_7d INTEGER, link_clicks_7d INTEGER, desk_campaign_id INTEGER, linked_by TEXT,
  created_at TEXT, updated_at TEXT);
CREATE UNIQUE INDEX IF NOT EXISTS mkt_ad_items_one ON mkt_ad_items (meta_id);
CREATE INDEX IF NOT EXISTS mkt_ad_items_account ON mkt_ad_items (account_id, level);
CREATE TABLE IF NOT EXISTS mkt_ad_daily (id INTEGER PRIMARY KEY AUTOINCREMENT, entity TEXT NOT NULL, account_id TEXT NOT NULL, ad_meta_id TEXT NOT NULL, campaign_meta_id TEXT,
  date TEXT NOT NULL, spend REAL NOT NULL DEFAULT 0, impressions INTEGER NOT NULL DEFAULT 0, reach INTEGER NOT NULL DEFAULT 0, clicks INTEGER NOT NULL DEFAULT 0,
  link_clicks INTEGER NOT NULL DEFAULT 0, leads INTEGER NOT NULL DEFAULT 0, messages INTEGER NOT NULL DEFAULT 0, video_3s INTEGER NOT NULL DEFAULT 0,
  thruplays INTEGER NOT NULL DEFAULT 0, created_at TEXT, updated_at TEXT);
CREATE UNIQUE INDEX IF NOT EXISTS mkt_ad_daily_one ON mkt_ad_daily (ad_meta_id, date);
CREATE INDEX IF NOT EXISTS mkt_ad_daily_date ON mkt_ad_daily (entity, date);`;
export const ADS_TABLES = ["mkt_ad_accounts", "mkt_ad_items", "mkt_ad_daily"];

/** Ads settings per entity: the monthly ad budget the Desk watches, and the cost per result the owners aim for. */
export const adsConf = (kit, entity) => ({ ads_monthly_budget: money(kit.setting(entity, "marketing.ads_monthly_budget", null)), ads_target_cpl: money(kit.setting(entity, "marketing.ads_target_cpl", null)) });

/** Link a Desk campaign's "spent" to the lifetime spend of every Meta campaign linked to it. */
function syncSpent(kit, deskIds) {
  for (const cid of new Set(deskIds.filter(Boolean))) {
    const c = kit.sql.all("SELECT * FROM mkt_campaigns WHERE id = ?", cid)[0]; if (!c) continue;
    const spent = kit.round2(kit.sql.all("SELECT COALESCE(SUM(spend_total), 0) AS s FROM mkt_ad_items WHERE level = 'campaign' AND desk_campaign_id = ?", cid)[0].s);
    if (c.spent !== spent) { kit.sql.run("UPDATE mkt_campaigns SET spent = ?, updated_at = ? WHERE id = ?", spent, kit.now(), cid);
      kit.log("ads-spent", "campaigns", cid, c.entity, { spent: c.spent }, { spent, from: "Meta ads" }, "marketing"); }
  }
}

/** A Meta campaign's name that contains a Desk campaign's tracking code links the two (the longest code wins). */
function autoLink(kit, entity, accountId) {
  const codes = kit.sql.all("SELECT id, code FROM mkt_campaigns WHERE entity = ?", entity).filter((c) => String(c.code || "").length >= 4).sort((a, b) => b.code.length - a.code.length);
  const touched = [];
  for (const m of kit.sql.all("SELECT * FROM mkt_ad_items WHERE account_id = ? AND level = 'campaign' AND desk_campaign_id IS NULL AND (linked_by IS NULL OR linked_by = 'auto')", accountId)) {
    const name = `-${slug(m.name)}-`, hit = codes.find((c) => name.includes(`-${c.code}-`));
    if (hit) { kit.sql.run("UPDATE mkt_ad_items SET desk_campaign_id = ?, linked_by = 'auto', updated_at = ? WHERE id = ?", hit.id, kit.now(), m.id); touched.push(hit.id); }
  }
  return touched;
}

/** The company whose Marketing settings name this bot channel. */
export const adsEntity = (kit, channel, conf) => { const c = clip(channel, 40); return /^[a-z0-9_-]{1,40}$/.test(c || "") ? kit.mine.find((e) => conf(kit, e).reel_channel === c) || null : null; };

/** POST /hooks/ads body (pipeline/meta_ads.py): { channel, part, parts, account: {...}, items?: [...], week?: [...], since?, until?, daily: [...] } */
export function takeAds(kit, body, conf) {
  const entity = adsEntity(kit, body.channel, conf);
  if (!entity) return { ignored: "No entity has this bot channel (Marketing > Settings, Reels bot channel)." };
  const a = body.account || {}, acc = id(a.id);
  if (!acc) return { ignored: "No ad account id." };
  const known = kit.sql.all("SELECT * FROM mkt_ad_accounts WHERE account_id = ?", acc)[0];
  if (known && known.entity !== entity) return { ignored: "This ad account belongs to the other entity." };
  const now = kit.now(), first = +body.part === 1 || !body.part;
  if (first) {
    const since = isDay(body.since) ? body.since : null, until = isDay(body.until) ? body.until : null;
    const vals = [clip(a.name, 200), clip(a.currency, 8), clip(a.timezone, 60), Number.isInteger(+a.status) ? +a.status : null, money(a.amount_spent), money(a.spend_cap), since, until, now];
    if (known) kit.sql.run("UPDATE mkt_ad_accounts SET name = ?, currency = ?, timezone = ?, status = ?, amount_spent = ?, spend_cap = ?, since = ?, until = ?, synced_at = ?, updated_at = ? WHERE id = ?", ...vals, now, known.id);
    else kit.sql.run("INSERT INTO mkt_ad_accounts (name, currency, timezone, status, amount_spent, spend_cap, since, until, synced_at, entity, account_id, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)", ...vals, entity, acc, now, now);
    if (!known) kit.log("ads-connected", "marketing", null, entity, null, { account: acc, name: clip(a.name, 200) }, "marketing");
    if (since && until) kit.sql.run("DELETE FROM mkt_ad_daily WHERE account_id = ? AND date BETWEEN ? AND ?", acc, since, until); // Meta corrects recent days: take its latest
  } else if (known) kit.sql.run("UPDATE mkt_ad_accounts SET synced_at = ?, updated_at = ? WHERE id = ?", now, now, known.id);
  else return { ignored: "The first part of this sync has not arrived." };

  let items = 0, days = 0;
  if (first && Array.isArray(body.items)) {
    const seen = [];
    for (const it of body.items.slice(0, 5000)) {
      const mid = id(it?.id); if (!mid || !LEVELS.includes(it.level)) continue;
      const other = kit.sql.all("SELECT account_id FROM mkt_ad_items WHERE meta_id = ?", mid)[0];
      if (other && other.account_id !== acc) continue;
      const v = [it.level, id(it.campaign_id), id(it.adset_id), clip(it.name, 200), clip(it.status, 30), clip(it.objective, 60), money(it.daily_budget), money(it.lifetime_budget),
        isDay(it.start) ? it.start : null, isDay(it.stop) ? it.stop : null, money(it.spend_total), /^https:\/\//.test(it.thumb || "") ? clip(it.thumb, 1000) : null, clip(it.text, 500)];
      if (other) kit.sql.run("UPDATE mkt_ad_items SET level = ?, campaign_meta_id = ?, adset_meta_id = ?, name = ?, status = ?, objective = ?, daily_budget = ?, lifetime_budget = ?, start_date = ?, stop_date = ?, spend_total = ?, thumb = ?, text = ?, reach_7d = NULL, frequency_7d = NULL, impressions_7d = NULL, link_clicks_7d = NULL, updated_at = ? WHERE meta_id = ?", ...v, now, mid);
      else kit.sql.run("INSERT INTO mkt_ad_items (level, campaign_meta_id, adset_meta_id, name, status, objective, daily_budget, lifetime_budget, start_date, stop_date, spend_total, thumb, text, entity, account_id, meta_id, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)", ...v, entity, acc, mid, now, now);
      seen.push(mid); items++;
    }
    // gone from Meta (deleted there): kept for the history, marked removed
    kit.sql.run(`UPDATE mkt_ad_items SET status = 'REMOVED', updated_at = ? WHERE account_id = ? AND meta_id NOT IN (${marks(seen)}) AND COALESCE(status, '') != 'REMOVED'`, now, acc, ...seen);
    for (const w of (Array.isArray(body.week) ? body.week : []).slice(0, 5000)) {
      const mid = id(w?.ad_id); if (!mid) continue;
      kit.sql.run("UPDATE mkt_ad_items SET reach_7d = ?, frequency_7d = ?, impressions_7d = ?, link_clicks_7d = ? WHERE meta_id = ? AND account_id = ?", whole(w.reach_7d), money(w.frequency_7d), whole(w.impressions_7d), whole(w.link_clicks_7d), mid, acc);
    }
  }
  for (const d of (Array.isArray(body.daily) ? body.daily : []).slice(0, 2000)) {
    const ad = id(d?.ad_id); if (!ad || !isDay(d.date)) continue;
    const v = [id(d.campaign_id), money(d.spend) ?? 0, whole(d.impressions), whole(d.reach), whole(d.clicks), whole(d.link_clicks), whole(d.leads), whole(d.messages), whole(d.video_3s), whole(d.thruplays)];
    kit.sql.run(`INSERT INTO mkt_ad_daily (campaign_meta_id, spend, impressions, reach, clicks, link_clicks, leads, messages, video_3s, thruplays, entity, account_id, ad_meta_id, date, created_at, updated_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT (ad_meta_id, date) DO UPDATE SET campaign_meta_id = excluded.campaign_meta_id, spend = excluded.spend, impressions = excluded.impressions,
      reach = excluded.reach, clicks = excluded.clicks, link_clicks = excluded.link_clicks, leads = excluded.leads, messages = excluded.messages, video_3s = excluded.video_3s,
      thruplays = excluded.thruplays, updated_at = excluded.updated_at`, ...v, entity, acc, ad, d.date, now, now);
    days++;
  }
  if (first) syncSpent(kit, [...autoLink(kit, entity, acc), ...kit.sql.all("SELECT DISTINCT desk_campaign_id AS c FROM mkt_ad_items WHERE account_id = ? AND desk_campaign_id IS NOT NULL", acc).map((r) => r.c)]);
  return { entity, items, days };
}

/** Link (or unlink, campaign_id null) a Meta campaign to a Desk campaign. */
export function linkCampaign(kit, metaId, campaignId) {
  const m = kit.sql.all("SELECT * FROM mkt_ad_items WHERE meta_id = ? AND level = 'campaign'", String(metaId || ""))[0];
  if (!m || !kit.mine.includes(m.entity)) kit.fail(400, "That Meta campaign is not in the Desk");
  if (campaignId != null && kit.sql.all("SELECT entity FROM mkt_campaigns WHERE id = ?", +campaignId)[0]?.entity !== m.entity) kit.fail(400, "That Desk campaign belongs to the other entity or no longer exists");
  const to = campaignId == null ? null : +campaignId;
  kit.sql.run("UPDATE mkt_ad_items SET desk_campaign_id = ?, linked_by = ?, updated_at = ? WHERE id = ?", to, to == null ? "none" : "person", kit.now(), m.id);
  kit.log("ads-link", "marketing", null, m.entity, { desk_campaign_id: m.desk_campaign_id }, { meta_campaign: m.name, desk_campaign_id: to }, "marketing");
  syncSpent(kit, [m.desk_campaign_id, to]);
  return { meta_id: m.meta_id, desk_campaign_id: to };
}

const sum = (rows, f) => rows.reduce((n, r) => n + (+r[f] || 0), 0);
function metrics(kit, rows) {
  const t = Object.fromEntries(["spend", "impressions", "reach", "clicks", "link_clicks", "leads", "messages", "video_3s", "thruplays"].map((f) => [f, sum(rows, f)]));
  t.spend = kit.round2(t.spend); const results = t.leads + t.messages;
  return { ...t, results, ctr: ratio(t.link_clicks, t.impressions), cpm: t.impressions ? kit.round2((t.spend / t.impressions) * 1000) : null,
    cost_per_result: results ? kit.round2(t.spend / results) : null, hook_rate: ratio(t.video_3s, t.impressions), hold_rate: ratio(t.thruplays, t.video_3s) };
}

/** GET /api/marketing-ads?days=30: spend and results by account, campaign and ad, against the Desk's own leads and wins. */
export function adsReport(kit, q, PIPELINES) {
  const sc = kit.scope, sm = marks(sc), days = Math.max(7, Math.min(365, +q.days || 30)), since = kit.addDays(kit.today, -(days - 1)), month = kit.today.slice(0, 8) + "01";
  const accounts = kit.sql.all(`SELECT * FROM mkt_ad_accounts WHERE entity IN (${sm}) ORDER BY entity`, ...sc);
  const from = days >= 14 ? since : kit.addDays(kit.today, -13), rows = kit.sql.all(`SELECT * FROM mkt_ad_daily WHERE entity IN (${sm}) AND date >= ?`, ...sc, from);
  const inWin = rows.filter((r) => r.date >= since), items = kit.sql.all(`SELECT * FROM mkt_ad_items WHERE entity IN (${sm})`, ...sc), byMeta = Object.fromEntries(items.map((i) => [i.meta_id, i]));
  const desk = Object.fromEntries(kit.sql.all(`SELECT id, name, code, entity FROM mkt_campaigns WHERE entity IN (${sm})`, ...sc).map((c) => [c.id, c]));
  const pipes = Object.entries(PIPELINES).filter(([, p]) => p.area === "sales"), won = Object.fromEntries(pipes.map(([k, p]) => [k, p.won || p.closed[0]]));
  const linked = [...new Set(items.filter((i) => i.level === "campaign" && i.desk_campaign_id).map((i) => i.desk_campaign_id))];
  const deals = linked.length ? kit.sql.all(`SELECT id, pipeline, stage, value, campaign_id, created_at FROM deals WHERE campaign_id IN (${marks(linked)}) AND substr(created_at, 1, 10) >= ?`, ...linked, since) : [];
  const deskOf = (cids) => { const ds = deals.filter((d) => cids.includes(d.campaign_id)), w = ds.filter((d) => d.stage === won[d.pipeline]);
    return { desk_leads: ds.length, won: w.length, won_value: kit.round2(sum(w, "value")) }; };
  const withDesk = (m, d) => ({ ...m, ...d, cost_per_desk_lead: d.desk_leads ? kit.round2(m.spend / d.desk_leads) : null, cost_per_client: d.won ? kit.round2(m.spend / d.won) : null,
    return_per_spend: m.spend ? Math.round((d.won_value / m.spend) * 100) / 100 : null });
  const last7 = kit.addDays(kit.today, -6), prev7 = kit.addDays(kit.today, -13);
  const by_campaign = [...new Set([...inWin.map((r) => r.campaign_meta_id), ...items.filter((i) => i.level === "campaign" && i.status === "ACTIVE").map((i) => i.meta_id)])].filter(Boolean).map((cid) => {
    const it = byMeta[cid] || {}, m = metrics(kit, inWin.filter((r) => r.campaign_meta_id === cid));
    return { meta_id: cid, entity: it.entity, name: it.name || `Campaign ${cid}`, status: it.status || null, objective: it.objective || null, daily_budget: it.daily_budget ?? null, lifetime_budget: it.lifetime_budget ?? null,
      spend_total: it.spend_total ?? null, desk_campaign_id: it.desk_campaign_id ?? null, desk_campaign: desk[it.desk_campaign_id]?.name || null, linked_by: it.linked_by || null,
      ...withDesk(m, deskOf(it.desk_campaign_id ? [it.desk_campaign_id] : [])) };
  }).sort((a, b) => b.spend - a.spend);
  const by_ad = [...new Set(inWin.map((r) => r.ad_meta_id))].map((aid) => {
    const it = byMeta[aid] || {}, mine = rows.filter((r) => r.ad_meta_id === aid), m = metrics(kit, mine.filter((r) => r.date >= since));
    const a = metrics(kit, mine.filter((r) => r.date >= last7)), b = metrics(kit, mine.filter((r) => r.date >= prev7 && r.date < last7));
    const tired = (it.frequency_7d ?? 0) >= 3.5 && a.ctr != null && b.ctr != null && a.ctr < b.ctr * 0.7;
    return { meta_id: aid, entity: it.entity, name: it.name || `Ad ${aid}`, status: it.status || null, thumb: it.thumb || null, text: it.text || null, campaign: byMeta[it.campaign_meta_id]?.name || null,
      frequency_7d: it.frequency_7d ?? null, ctr_7d: a.ctr, ctr_prev_7d: b.ctr, tired, ...m };
  }).sort((x, y) => y.spend - x.spend);
  const byDay = new Map(); for (let i = days - 1; i >= 0; i--) byDay.set(kit.addDays(kit.today, -i), []);
  for (const r of inWin) byDay.get(r.date)?.push(r);
  const daily = [...byDay.entries()].map(([date, rs]) => ({ date, spend: kit.round2(sum(rs, "spend")), results: sum(rs, "leads") + sum(rs, "messages") }));
  const total = withDesk(metrics(kit, inWin), deskOf(linked));
  const accs = accounts.map((x) => { const c = adsConf(kit, x.entity), spent = kit.round2(kit.sql.all("SELECT COALESCE(SUM(spend), 0) AS s FROM mkt_ad_daily WHERE entity = ? AND date >= ?", x.entity, month)[0].s);
    return { entity: x.entity, account_id: x.account_id, name: x.name, currency: x.currency || "AED", status: x.status, synced_at: x.synced_at, amount_spent: x.amount_spent,
      month_spend: kit.round2(spent), ...c, budget_used: c.ads_monthly_budget ? ratio(spent, c.ads_monthly_budget) : null }; });
  return { days, since, until: kit.today, accounts: accs, totals: total, by_campaign, by_ad, daily,
    desk_campaigns: Object.values(desk).map((c) => ({ id: c.id, name: c.name, entity: c.entity })) };
}

const STALE_HOURS = 26;
/** The Ads guard (agent): tasks for a person. It never pauses or changes an ad itself. */
export function adsGuard(kit, conf) {
  const out = [], week = kit.addDays(kit.today, -6), month = kit.today.slice(0, 8) + "01";
  for (const acc of kit.sql.all(`SELECT * FROM mkt_ad_accounts WHERE entity IN (${marks(kit.mine)})`, ...kit.mine)) {
    const e = acc.entity, c = adsConf(kit, e), cur = acc.currency || "AED", fmt = (n) => `${cur} ${Number(n).toLocaleString("en-GB", { maximumFractionDigits: 2 })}`;
    const task = (key, title, notes, quiet = 7) => out.push({ entity: e, kind: "task.create", title, body: notes, payload: { title, due: kit.today, notes }, dedupe: key, quiet_days: quiet });
    const manager = `Ads Manager: https://adsmanager.facebook.com/adsmanager/manage/campaigns?act=${acc.account_id}`;
    if (!acc.synced_at || Date.parse(acc.synced_at) < Date.now() - STALE_HOURS * 3600e3)
      task(`ads-stale:${e}:${kit.today}`, "Ad numbers have not updated for a day", `The last Meta ads sync was ${acc.synced_at || "never"}. Check the GitHub workflow "Meta ads sync" (it runs every 3 hours) and the key ERP_META_ADS_TOKEN.`, 1);
    const spent = kit.round2(kit.sql.all("SELECT COALESCE(SUM(spend), 0) AS s FROM mkt_ad_daily WHERE entity = ? AND date >= ?", e, month)[0].s);
    if (c.ads_monthly_budget) for (const [p, word] of [[1, "has reached"], [0.8, "is at 80% of"]]) if (spent >= c.ads_monthly_budget * p) {
      task(`ads-budget:${e}:${month}:${p}`, `Ad spend ${word} this month's budget`, `${fmt(spent)} spent this month; the monthly ad budget is ${fmt(c.ads_monthly_budget)}. Pause or lower budgets in ${manager}, or raise the budget in Marketing, Settings.`, 31); break; }
    const ads = kit.sql.all("SELECT * FROM mkt_ad_items WHERE account_id = ? AND level = 'ad' AND status = 'ACTIVE'", acc.account_id);
    for (const ad of ads) {
      const rs = kit.sql.all("SELECT * FROM mkt_ad_daily WHERE ad_meta_id = ? AND date >= ?", ad.meta_id, kit.addDays(kit.today, -13)), m = metrics(kit, rs.filter((r) => r.date >= week)), p = metrics(kit, rs.filter((r) => r.date < week));
      const floor = c.ads_target_cpl ? c.ads_target_cpl * 1.5 : 100;
      if (m.results === 0 && m.spend >= floor)
        task(`ads-noresult:${ad.meta_id}:${week}`, `Ad "${ad.name}" spent ${fmt(m.spend)} in 7 days with no leads or chats`, `Consider pausing it or changing the picture and first line. ${manager}`);
      else if (c.ads_target_cpl && m.results && m.cost_per_result > c.ads_target_cpl * 1.5)
        task(`ads-cpl:${ad.meta_id}:${week}`, `Ad "${ad.name}" costs ${fmt(m.cost_per_result)} per result`, `The target is ${fmt(c.ads_target_cpl)} (Marketing, Settings). ${m.results} result(s) for ${fmt(m.spend)} in 7 days. ${manager}`);
      if ((ad.frequency_7d ?? 0) >= 3.5 && m.ctr != null && p.ctr != null && m.ctr < p.ctr * 0.7)
        task(`ads-tired:${ad.meta_id}:${week}`, `Ad "${ad.name}" looks tired`, `People saw it ${ad.frequency_7d} times each this week and clicks fell from ${(p.ctr * 100).toFixed(2)}% to ${(m.ctr * 100).toFixed(2)}%. Time for a new version (Studio or a new picture). ${manager}`);
    }
  }
  return out;
}

export function adsTiles(kit) {
  const sc = kit.scope, accs = kit.sql.all(`SELECT entity, currency FROM mkt_ad_accounts WHERE entity IN (${marks(sc)})`, ...sc);
  if (!accs.length) return [];
  const month = kit.today.slice(0, 8) + "01", spent = kit.round2(kit.sql.all(`SELECT COALESCE(SUM(spend), 0) AS s FROM mkt_ad_daily WHERE entity IN (${marks(sc)}) AND date >= ?`, ...sc, month)[0].s);
  const budget = accs.reduce((n, a) => n + (adsConf(kit, a.entity).ads_monthly_budget || 0), 0), cur = accs[0].currency || "AED";
  return [{ label: "Ad spend this month", value: `${cur} ${spent.toLocaleString("en-GB")}`, hint: budget ? `of ${cur} ${budget.toLocaleString("en-GB")} budget` : "Meta ads", go: "#/marketing/Ads", tone: budget && spent >= budget * 0.8 ? "red" : undefined }];
}
