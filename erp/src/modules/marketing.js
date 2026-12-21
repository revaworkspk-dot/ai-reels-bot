// Marketing: channels, the content calendar, campaigns with attribution, AI planning and drafting, and the reels studio.
// Studio is the one place to make and publish (decision 148): reels through the reels bot (marketing-studio.js, "reel.step"),
// text and picture posts here, written with the AI, approved, then put up by hand and ticked off (no posting service exists).
// A calendar post of the kind "reel" just links to a Studio reel and is ticked off when the bot reports it published.
import { STUDIO_SCHEMA, STUDIO_COLUMNS, take, listReels, oneReel, perform, proposal as studioProposal, scoutPlan, createPlan } from "./marketing-studio.js";
import { ADS_SCHEMA, ADS_TABLES, adsConf, takeAds, adsEntity, linkCampaign, adsReport, adsGuard, adsTiles } from "./marketing-ads.js";
import { ADPLANS_SCHEMA, ADPLANS_TABLES, plansRoute, adOps, afterSync, seedCaps } from "./marketing-adplans.js";
import { LIBRARY_SCHEMA, LIBRARY_TABLES, LIBRARY_COLUMNS, libraryRoute, libraryHook } from "./marketing-library.js";
import { META, META_CONNECTOR, POSTS_COLUMNS, AI_PICTURE_CREDITS, parseSlides, assetsOf, metaChannels, metaProblems, dispatch, postsHook } from "./marketing-posts.js";
const PLATFORMS = ["instagram", "facebook", "linkedin", "tiktok", "youtube", "whatsapp"];
const KINDS = ["reel", "carousel", "image", "text"], POST_KINDS = KINDS.filter((k) => k !== "reel"); // reels come from the Studio (decision 148); carousels: Make the slides (decision 149)
const STATUSES = ["idea", "draft", "approved", "scheduled", "posted", "failed"];
const CONTENT = ["hook", "caption", "hashtags", "script", "channels", "kind", "assets", "slides"];
const RESULTS = ["views", "likes", "comments", "shares", "saves", "leads"];
const DEFAULTS = {
  shortlist: { pillars: ["Gulf magnet", "Setup nuances", "Wealth structuring", "Culture facts"], reel_channel: "shortlist",
    voice: "Calm, precise and practical. Plain English, short sentences. One useful fact per post. No hype, no guarantees, no legal or tax promises." },
  atc: { pillars: ["Trade corridors", "How an introduction works", "Market notes", "From the desk"], reel_channel: "",
    voice: "We are an introducer: we connect verified trade counterparties and step back. Factual and modest. Never name a partner, never use a founder's name or photo." },
  // decision 239: LooseGravel360 (northern Pakistan travel reels), reels only for now: Studio cards from the bot channel "loosegravel360"
  loosegravel360: { pillars: ["News", "History", "Roads and weather", "Mountaineering", "Legends", "People"], reel_channel: "loosegravel360", posts_per_week: 0,
    voice: "A well-travelled friend from the north, in casual Roman Urdu with English words. Real places and facts, one thing learnt per reel. Neutral on Gilgit-Baltistan and Kashmir status. No bait." },
  // decision 244: Brick & Mortar Global (real estate on the map, Roman Urdu), reels only: Studio cards from the bot channel "brickandmortarglobal"
  brickandmortarglobal: { pillars: ["Plans and news", "Projects", "Infrastructure", "Buyer guide", "Overseas"], reel_channel: "brickandmortarglobal", posts_per_week: 0,
    voice: "A property friend from Islamabad in casual Roman Urdu with English property words. Shows new projects and roads on the map, bullish about growth areas, no project or developer favoured. Real facts only." },
};
// Words that must never appear in anything ATC shows the public. Owners can add more per entity (setting marketing.banned_words).
const BANNED = { atc: ["financ\\w*", "loans?", "lend\\w*", "capital", "credit facilit\\w*"] };

const weekStart = (kit, date) => kit.addDays(date, -((new Date(date + "T00:00:00Z").getUTCDay() + 6) % 7));
const slug = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40);
const norm = (s) => String(s || "").toLowerCase().replace(/[_-]+/g, " ").trim();
const esc = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const list = (v) => (Array.isArray(v) ? v : String(v || "").split(/[\n,]/)).map((x) => String(x).trim()).filter(Boolean);
const marks = (a) => a.map(() => "?").join(",") || "''";

function conf(kit, entity) {
  const d = DEFAULTS[entity], get = (k, f) => kit.setting(entity, `marketing.${k}`, f);
  return { entity, pillars: list(get("pillars", d.pillars)), voice: String(get("voice", d.voice) || ""), posts_per_week: Math.max(0, Math.min(30, +get("posts_per_week", d.posts_per_week ?? 5) || 0)),
    reel_channel: String(get("reel_channel", d.reel_channel) || ""), banned_words: list(get("banned_words", [])), fixed_rules: (BANNED[entity] || []).length ? ["financing", "loans", "lending", "capital"] : [], ...adsConf(kit, entity) };
}
/** The wording check: returns warnings for anything outward (hook, caption, hashtags, script). Empty list = clean. */
function wording(kit, entity, p) {
  const words = [...(BANNED[entity] || []), ...conf(kit, entity).banned_words.map(esc)];
  if (!words.length) return [];
  const text = [p.hook, p.caption, p.script].filter(Boolean).join(" \n "), tags = String(p.hashtags || "");
  const hit = [...(text.match(new RegExp(`\\b(${words.join("|")})\\b`, "gi")) || []), ...(tags.match(new RegExp(`(${words.join("|")})`, "gi")) || [])];
  return hit.length ? [`${entity === "atc" ? "ATC wording" : "Wording"}: avoid "${[...new Set(hit.map((h) => h.toLowerCase()))].join('", "')}"`] : [];
}
const channelsOf = (kit, p) => (Array.isArray(p.channels) ? p.channels : kit.parse(p.channels, []) || []);
const postText = (p) => [p.hook, p.caption, p.hashtags].filter(Boolean).join("\n\n");
const rawPost = (kit, id, entity) => { const p = kit.sql.all("SELECT * FROM mkt_posts WHERE id = ?", +id)[0]; if (!p || (entity && p.entity !== entity) || !kit.mine.includes(p.entity)) kit.fail(400, "That post no longer exists"); return p; };
/** Status changes the system makes itself (queued, posted, failed) skip the people-only rules but still land in the history. */
function setPost(kit, post, set, action) {
  const cols = Object.keys(set);
  kit.sql.run(`UPDATE mkt_posts SET ${cols.map((c) => `${c} = ?`).join(", ")}, updated_at = ? WHERE id = ?`, ...Object.values(set), kit.now(), post.id);
  kit.log(action, "posts", post.id, post.entity, { status: post.status }, set, "marketing");
}
const noteAi = (kit) => { if (!kit.system && kit.setting("*", "marketing.ai_on", null) !== kit.ai.on) kit.setSetting("*", "marketing.ai_on", kit.ai.on); };
const site = (kit, entity) => String(kit.setting(entity, "company.website", entity === "atc" ? "https://atc.shortlist.ae" : "https://shortlist.ae")).replace(/\/$/, "");
const utm = (kit, c, source) => `${site(kit, c.entity)}/?utm_source=${encodeURIComponent(source || c.source || "social")}&utm_medium=social&utm_campaign=${encodeURIComponent(c.code)}`;

// ---------- posting ----------
/** An approved post goes out: Facebook and Instagram channels set to "By the Desk" are posted by the workflow
 *  social-post.yml (decision 149); every other channel (LinkedIn, WhatsApp, ...) is put up by hand and ticked off here.
 *  Trying again after a failure keeps the channels that already have it. Reels are published from the Studio by the reels bot. */
function publishPost(kit, post) {
  if (post.kind === "reel") kit.fail(409, "Reels are published from Marketing, Studio. This post is ticked off when the bot reports it published.");
  if (!["approved", "failed"].includes(post.status)) kit.fail(409, post.status === "posted" || post.status === "scheduled" ? "This post is already on its way out" : "Approve the post first");
  const flags = wording(kit, post.entity, post);
  if (flags.length) kit.fail(400, flags.join("; "));
  const want = channelsOf(kit, post);
  if (!want.length) kit.fail(400, "Choose at least one channel for this post");
  const had = Object.fromEntries((kit.parse(post.delivery, []) || []).filter((d) => d.done).map((d) => [d.platform, d]));
  const bot = metaChannels(kit, post.entity, want.filter((pl) => !had[pl])), problems = bot.length ? metaProblems(post, bot) : [];
  if (problems.length) kit.fail(400, problems.join(". "));
  const channel = bot.length ? conf(kit, post.entity).reel_channel : "";
  if (bot.length && !/^[a-z0-9_-]{1,40}$/.test(channel)) kit.fail(400, "Facebook and Instagram posting needs the reels bot channel (Marketing, Settings)");
  const delivery = want.map((platform) => had[platform] || { platform, via: bot.includes(platform) ? "meta" : "manual", done: false });
  setPost(kit, post, { status: "scheduled", delivery: JSON.stringify(delivery), fail_reason: null }, "publish");
  if (bot.length) dispatch(kit, post.entity, channel, `post "${post.title}" to ${bot.join(" and ")}`);
  return { post_id: post.id, queued: bot.length, bot, manual: delivery.filter((d) => d.via === "manual" && !d.done).map((d) => d.platform) };
}

// ---------- the reels bots ----------
const reelChannel = (kit, entity) => { const c = conf(kit, entity).reel_channel; return /^[a-z0-9_-]{1,40}$/.test(c) ? c : kit.fail(400, "No reels bot channel is set for this entity yet. An owner can add it under Marketing, Channels."); };
/** A person with the say-so does it at once (their click is the approval); anyone else leaves it in Approvals. */
const decide = (kit, proposal, run) => kit.can("owner", "manager") ? { done: run(kit, { ...proposal.payload, entity: proposal.entity }, proposal) } : { proposal: kit.act(proposal), waiting: true };

// ---------- AI ----------
const FIRM = { shortlist: "Shortlist, a business-setup firm in Dubai (company formation, visas, structuring, compliance). Website: shortlist.ae.",
  atc: "Africa Trade Connect (ATC), a desk that introduces verified trade counterparties to each other. It is an introducer only. Website: atc.shortlist.ae.",
  loosegravel360: "LooseGravel360, a motorcycle and 360-camera travel channel about Pakistan's northern areas (Gilgit-Baltistan, Chitral, Swat, Kaghan-Naran, upper KP, AJK). Handle @loosegravel360.",
  brickandmortarglobal: "Brick & Mortar Global, a real-estate reels channel that shows new projects, developments and roads on the map - Islamabad, Rawalpindi and the new airport corridor first. Handle @brickandmortarglobal." };
function brief(kit, entity) {
  const c = conf(kit, entity);
  return `You write social media content for ${FIRM[entity]}\nBrand voice: ${c.voice}\nContent pillars: ${c.pillars.join("; ")}.\n` +
    `Rules: plain English, no emoji, no invented facts, figures, client names or testimonials, no guarantees. Never name a partner or a person.` +
    (entity === "atc" ? ` ATC wording is strict: never write "financing", "finance", "loans", "lending" or "capital" in any form, including hashtags; ATC introduces parties and nothing more.` : "") +
    (c.banned_words.length ? ` Never use these words: ${c.banned_words.join(", ")}.` : "") + `\nA person reviews everything before it is posted.`;
}
function performance(kit, entity) {
  const top = kit.sql.all("SELECT title, hook, pillar, kind, views, likes, comments, leads FROM mkt_posts WHERE entity = ? AND status = 'posted' AND views IS NOT NULL ORDER BY COALESCE(leads, 0) DESC, views DESC LIMIT 6", entity);
  const leads = kit.sql.all("SELECT pillar, COUNT(*) AS n FROM deals WHERE entity = ? AND pillar IS NOT NULL AND created_at >= ? GROUP BY pillar ORDER BY n DESC LIMIT 6", entity, kit.addDays(kit.today, -90));
  return (top.length ? `Best posts so far:\n${top.map((p) => `- [${p.pillar || "no pillar"}, ${p.kind}] "${p.hook || p.title}": ${p.views} views, ${p.likes ?? 0} likes, ${p.comments ?? 0} comments, ${p.leads ?? 0} leads`).join("\n")}` : "No results have been logged yet.") +
    (leads.length ? `\nLeads by pillar, last 90 days: ${leads.map((l) => `${l.pillar} ${l.n}`).join(", ")}.` : "");
}
const str = (description) => ({ type: "string", description });
const SLIDES = { type: "array", description: "For a carousel: 4 to 8 slides (the first is the cover: a short promise; the last: one takeaway to save). Empty for other kinds.",
  items: { type: "object", additionalProperties: false, required: ["headline", "body", "photo_words"], properties: { headline: str("At most 8 words"), body: str("At most 30 words; empty on the cover"),
    photo_words: str("2 to 4 plain words for a real photo of a UAE place or thing that fits (e.g. 'Dubai Marina skyline'); empty for a text-only slide") } } };
const draftProps = { hook: str("The first line or first three seconds: one short sentence that stops the scroll"), caption: str("The caption, ready to paste, without hashtags"),
  hashtags: { type: "array", items: { type: "string" }, description: "5 to 10 hashtags, each starting with #" }, script: str("For a reel: a 30 to 45 second voiceover script (about 80 to 120 words), one line per beat. Empty text for other kinds.") };
const tags = (v) => list(v).map((t) => "#" + t.replace(/^#+/, "").replace(/\s+/g, "")).join(" ");

const AI = {
  "content.plan": {
    build(kit, job) {
      // Two shapes: a week of dated ideas (Plan a week), or fresh ideas steered by a comment (New post: no dates; decision 162).
      const c = conf(kit, job.entity), week = job.input.week_start || null, n = Math.max(1, Math.min(14, +job.input.count || c.posts_per_week || 5));
      const focus = String(job.input.focus || "").trim().slice(0, 500), kind = POST_KINDS.includes(job.input.kind) ? job.input.kind : null;
      const have = week ? kit.sql.all("SELECT title, pillar, planned_date FROM mkt_posts WHERE entity = ? AND planned_date BETWEEN ? AND ?", job.entity, week, kit.addDays(week, 6))
        : kit.sql.all("SELECT title, pillar, planned_date FROM mkt_posts WHERE entity = ? AND kind != 'reel' AND (status IN ('idea', 'draft', 'approved', 'scheduled') OR created_at >= ?) ORDER BY id DESC LIMIT 60", job.entity, kit.addDays(kit.today, -60));
      const removed = kit.sql.all("SELECT before FROM events WHERE resource = 'posts' AND action = 'delete' AND entity = ? AND at >= ? ORDER BY id DESC LIMIT 40", job.entity, kit.addDays(kit.today, -120))
        .map((e) => (kit.parse(e.before, {}) || {}).title).filter(Boolean);
      const chans = kit.sql.all("SELECT platform FROM mkt_channels WHERE entity = ? AND status != 'paused'", job.entity).map((r) => r.platform);
      const ask = week ? `Plan a week of post ideas. Spread them over the pillars and the days, lean towards what has performed, and do not repeat an idea that is already planned.`
        : `Suggest fresh post ideas for the team to choose from. Each must be clearly different from the others and from every idea listed as already planned or removed.${focus ? " Follow the team's steer closely." : " Spread them over the pillars and lean towards what has performed."}`;
      return { system: brief(kit, job.entity) + "\n" + ask,
        content: [{ type: "text", text: `${week ? `Week starting Monday ${week}. ` : ""}Give exactly ${n} ideas.\n${focus ? `The team's steer: ${focus}\n` : ""}${kind ? `Every idea is a ${kind} post.\n` : ""}Channels in use: ${(chans.length ? chans : PLATFORMS).join(", ")}.\n${performance(kit, job.entity)}\n` +
          (have.length ? `Already planned${week ? " that week" : " or recently made"}:\n${have.map((p) => `- ${p.planned_date ? p.planned_date + ": " : ""}${p.title} (${p.pillar || "no pillar"})`).join("\n")}` : `Nothing is planned${week ? " for that week" : ""} yet.`) +
          (removed.length ? `\nIdeas the team removed (do not suggest them or close variants again):\n${removed.map((t) => `- ${t}`).join("\n")}` : "") }],
        schema: { type: "object", additionalProperties: false, required: ["ideas"], properties: { ideas: { type: "array", items: { type: "object", additionalProperties: false, required: ["title", "pillar", "kind", "channels", "hook", "day", "why"],
          properties: { title: str("A short working title for the team"), pillar: { type: "string", enum: c.pillars.length ? c.pillars : ["General"] }, kind: { type: "string", enum: kind ? [kind] : POST_KINDS },
            channels: { type: "array", items: { type: "string", enum: PLATFORMS } }, hook: draftProps.hook, day: { type: "integer", description: week ? "1 = Monday to 7 = Sunday" : "Any number: these ideas are not dated" }, why: str("One sentence on why this idea, for the team") } } } } } };
    },
    apply(kit, job, out) {
      const week = job.input.week_start || null, ids = [], flagged = [], focus = String(job.input.focus || "").trim().slice(0, 200);
      for (const i of (out.ideas || []).slice(0, 14)) {
        const p = kit.create("posts", { entity: job.entity, title: String(i.title || i.hook || "Idea").slice(0, 200), pillar: i.pillar, kind: POST_KINDS.includes(i.kind) ? i.kind : "text", channels: (i.channels || []).filter((c) => PLATFORMS.includes(c)),
          hook: i.hook, planned_date: week ? kit.addDays(week, Math.max(1, Math.min(7, Math.round(+i.day) || 1)) - 1) : null, status: "idea", notes: [i.why, focus && `Steer: ${focus}`].filter(Boolean).join("\n") });
        ids.push(p.id); if (p.flags?.length) flagged.push(p.id);
      }
      return { created: ids.length, post_ids: ids, flagged, week_start: week };
    },
  },
  "content.draft": {
    build(kit, job) {
      const p = rawPost(kit, job.input.post_id, job.entity);
      const told = job.input.brief ? `The team's brief (follow it exactly: if it asks for three examples, give three, each concrete): ${String(job.input.note || "").slice(0, 1000)}\n` : "";
      return { system: brief(kit, job.entity) + `\nWrite one post. Keep the hook under 12 words. A reel script is spoken: 30 to 45 seconds, no stage directions, ending on one clear next step.`,
        content: [{ type: "text", text: `Working title: ${p.title}\nKind: ${p.kind}\nChannels: ${channelsOf(kit, p).join(", ") || "not chosen yet"}\nPillar: ${p.pillar || "none"}\n` +
          `${p.hook ? `Hook idea: ${p.hook}\n` : ""}${p.caption ? `Current caption (improve it): ${p.caption}\n` : ""}${p.notes ? `Notes from the team: ${String(p.notes).slice(0, 1500)}\n` : ""}${told || (job.input.note ? `Asked for: ${String(job.input.note).slice(0, 1000)}\n` : "")}${performance(kit, job.entity)}` }],
        schema: { type: "object", additionalProperties: false, required: [...Object.keys(draftProps), "slides", "title"], properties: { ...draftProps, slides: SLIDES, title: str("A short working title for the team, at most 8 words") } } };
    },
    apply(kit, job, out) {
      const p = rawPost(kit, job.input.post_id, job.entity);
      if (!["idea", "draft"].includes(p.status)) return { skipped: "the post was already approved" };
      const rec = kit.update("posts", p.id, { hook: out.hook, caption: out.caption, hashtags: tags(out.hashtags), script: p.kind === "reel" ? out.script : "", status: "draft",
        ...(job.input.brief && String(out.title || "").trim() ? { title: String(out.title).trim().slice(0, 200) } : {}), // Create (decision 169): the brief was only a stand-in title
        ...(p.kind === "carousel" ? { slides: parseSlides(out.slides || []) } : {}) });
      return { post_id: p.id, status: rec.status, flags: rec.flags || [] };
    },
  },
  "content.repurpose": {
    build(kit, job) {
      const p = rawPost(kit, job.input.post_id, job.entity), to = list(job.input.channels).filter((c) => PLATFORMS.includes(c));
      return { system: brief(kit, job.entity) + `\nRework one post for other channels. Keep the facts, change the shape: LinkedIn is longer and professional, Instagram and TikTok are short and visual, WhatsApp status is one or two lines, YouTube Shorts needs a spoken script.`,
        content: [{ type: "text", text: `Original (${p.kind}, for ${channelsOf(kit, p).join(", ") || "no channel"}):\nHook: ${p.hook || ""}\nCaption: ${p.caption || ""}\nHashtags: ${p.hashtags || ""}\nScript: ${p.script || ""}\n\nWrite one version for each of: ${to.join(", ")}.` }],
        schema: { type: "object", additionalProperties: false, required: ["versions"], properties: { versions: { type: "array", items: { type: "object", additionalProperties: false, required: ["channel", "kind", ...Object.keys(draftProps)],
          properties: { channel: { type: "string", enum: to.length ? to : PLATFORMS }, kind: { type: "string", enum: POST_KINDS }, ...draftProps } } } } } };
    },
    apply(kit, job, out) {
      const p = rawPost(kit, job.input.post_id, job.entity), ids = [];
      for (const v of (out.versions || []).filter((v) => PLATFORMS.includes(v.channel)).slice(0, PLATFORMS.length)) ids.push(kit.create("posts", { entity: p.entity, title: `${p.title} (${v.channel})`.slice(0, 200), channels: [v.channel],
        kind: POST_KINDS.includes(v.kind) ? v.kind : "text", pillar: p.pillar, campaign_id: p.campaign_id, hook: v.hook, caption: v.caption, hashtags: tags(v.hashtags), script: v.script, status: "draft", source_post_id: p.id }).id);
      return { created: ids.length, post_ids: ids, from: p.id };
    },
  },
};

// ---------- reports ----------
function report(kit, q) {
  const sc = kit.scope, sm = marks(sc), days = Math.max(7, Math.min(730, +q.days || 90)), since = kit.addDays(kit.today, -days);
  const pipes = Object.entries(kit.PIPELINES).filter(([, p]) => p.area === "sales"), won = Object.fromEntries(pipes.map(([k, p]) => [k, p.won || p.closed[0]])), pm = marks(pipes);
  const deals = kit.sql.all(`SELECT id, entity, pipeline, stage, value, source, reel_id, pillar, campaign_id, created_at FROM deals WHERE entity IN (${sm}) AND pipeline IN (${pm})`, ...sc, ...pipes.map(([k]) => k));
  const posts = kit.sql.all(`SELECT * FROM mkt_posts WHERE entity IN (${sm})`, ...sc), campaigns = kit.sql.all(`SELECT * FROM mkt_campaigns WHERE entity IN (${sm}) ORDER BY start_date DESC, id DESC`, ...sc);
  const tally = (rows, key) => { const m = new Map(); for (const d of rows) { const k = key(d); if (k == null || k === "") continue; const r = m.get(k) || { key: k, leads: 0, won: 0, won_value: 0 }; r.leads++;
    if (d.stage === won[d.pipeline]) { r.won++; r.won_value = kit.round2(r.won_value + (+d.value || 0)); } m.set(k, r); } return [...m.values()].sort((a, b) => b.leads - a.leads); };
  const recent = deals.filter((d) => d.created_at.slice(0, 10) >= since);
  const by_campaign = campaigns.map((c) => { const t = tally(deals.filter((d) => d.campaign_id === c.id), () => c.id)[0] || { leads: 0, won: 0, won_value: 0 }, mine = posts.filter((p) => p.campaign_id === c.id);
    const cost = c.spent ?? c.budget ?? null;
    return { id: c.id, entity: c.entity, name: c.name, code: c.code, status: c.status, budget: c.budget, spent: c.spent, currency: c.currency || kit.setting(c.entity, "company.currency", "AED"), posts: mine.length, views: mine.reduce((n, p) => n + (+p.views || 0), 0),
      leads: t.leads, won: t.won, won_value: t.won_value, cost_per_lead: cost != null && t.leads ? kit.round2(cost / t.leads) : null, cost_is_budget: c.spent == null && c.budget != null }; });
  const weeks = []; for (let i = 7; i >= -1; i--) { const w = kit.addDays(weekStart(kit, kit.today), -7 * i); weeks.push({ week: w, posted: 0, planned: 0 }); }
  for (const p of posts) { const d = (p.posted_at || "").slice(0, 10) || p.planned_date; if (!d) continue; const w = weeks.find((x) => x.week === weekStart(kit, d)); if (w) w[p.status === "posted" ? "posted" : "planned"]++; }
  const pillars = new Map(), pk = (name) => { const k = norm(name) || "no pillar"; if (!pillars.has(k)) pillars.set(k, { pillar: name || "No pillar", posts: 0, views: 0, engagement: 0, leads: 0 }); return pillars.get(k); };
  for (const p of posts.filter((x) => x.status === "posted")) { const r = pk(p.pillar); r.posts++; r.views += +p.views || 0; r.engagement += (+p.likes || 0) + (+p.comments || 0) + (+p.shares || 0) + (+p.saves || 0); }
  const reelPillar = Object.fromEntries(posts.filter((p) => p.reel_id).map((p) => [p.reel_id, p]));
  for (const d of deals) { const name = d.pillar || reelPillar[d.reel_id]?.pillar; if (name) pk(name).leads++; }
  const spend = by_campaign.reduce((n, c) => n + (+c.spent || 0), 0), cl = by_campaign.reduce((n, c) => n + c.leads, 0);
  return { days, since, totals: { leads: recent.length, won: recent.filter((d) => d.stage === won[d.pipeline]).length, won_value: kit.round2(recent.filter((d) => d.stage === won[d.pipeline]).reduce((n, d) => n + (+d.value || 0), 0)),
      posted: posts.filter((p) => p.status === "posted" && (p.posted_at || "").slice(0, 10) >= since).length, spent: kit.round2(spend), cost_per_lead: cl && spend ? kit.round2(spend / cl) : null },
    posts_per_week: weeks, by_source: tally(recent, (d) => d.source || "(not recorded)").map((r) => ({ source: r.key, ...r })), by_campaign,
    by_reel: tally(deals, (d) => d.reel_id).map((r) => ({ reel_id: r.key, title: reelPillar[r.key]?.title || null, post_id: reelPillar[r.key]?.id || null, ...r })),
    pillars: [...pillars.values()].map((r) => ({ ...r, avg_views: r.posts ? Math.round(r.views / r.posts) : 0 })).sort((a, b) => b.leads - a.leads || b.avg_views - a.avg_views) };
}

// ---------- agents ----------
const each = (kit, fn) => kit.mine.flatMap((entity) => fn(entity) || []);
const AGENTS = [
  { id: "content-planner", name: "Content planner", about: "Each week, checks that next week has enough planned posts per entity. Short of the target, it asks the AI for ideas (or leaves a task when the AI is not connected).",
    run: (kit) => each(kit, (entity) => {
      const c = conf(kit, entity), week = kit.addDays(weekStart(kit, kit.today), 7);
      const have = kit.sql.all("SELECT COUNT(*) AS n FROM mkt_posts WHERE entity = ? AND status != 'failed' AND planned_date BETWEEN ? AND ?", entity, week, kit.addDays(week, 6))[0].n, missing = c.posts_per_week - have;
      if (missing <= 0) return [];
      const say = `Next week (from ${week}) has ${have} planned post(s); the target is ${c.posts_per_week}.`;
      return kit.setting("*", "marketing.ai_on", false)
        ? [{ entity, kind: "content.plan.queue", title: `Ask the AI for ${missing} post idea(s) for the week of ${week}`, body: `${say} The ideas arrive on the calendar as ideas; nothing is posted.`, payload: { week_start: week, count: missing }, dedupe: `content-plan:${entity}:${week}` }]
        : [{ entity, kind: "task.create", title: `Plan ${missing} more post(s) for the week of ${week}`, body: say, payload: { title: `Plan ${missing} more post(s) for the week of ${week}`, due: kit.addDays(week, -3) < kit.today ? kit.today : kit.addDays(week, -3), notes: say }, dedupe: `content-plan:${entity}:${week}` }];
    }) },
  { id: "publisher", name: "Publisher", about: "Finds approved posts whose planned day has come and puts each one in Approvals, so a person marks it ready and puts it up by hand.",
    run: (kit) => { return kit.sql.all(`SELECT * FROM mkt_posts WHERE status = 'approved' AND kind != 'reel' AND planned_date IS NOT NULL AND planned_date <= ? AND entity IN (${marks(kit.mine)}) ORDER BY planned_date, id`, kit.today, ...kit.mine)
      .map((p) => ({ entity: p.entity, kind: "post.publish", title: `Post: ${p.title}`, text: [postText(p), p.script].filter(Boolean).join("\n"),
        body: `Planned for ${p.planned_date}${p.planned_time ? " " + p.planned_time : ""} on ${channelsOf(kit, p).join(", ") || "no channel yet"}.\n\n${postText(p)}`.slice(0, 4000), payload: { post_id: p.id }, dedupe: `post.publish:${p.id}`, quiet_days: 2 })); } },
  { id: "performance", name: "Performance watcher", about: "Writes a weekly marketing digest into the history, and leaves a task for every post that has no results logged three days after it went out.",
    run: (kit) => each(kit, (entity) => {
      const week = weekStart(kit, kit.today);
      if (!kit.sql.all("SELECT 1 FROM events WHERE action = 'digest' AND resource = 'marketing' AND entity = ? AND at >= ? LIMIT 1", entity, week).length) {
        const from = kit.addDays(week, -7), n = (s, ...a) => kit.sql.all(s, ...a)[0];
        const p = n("SELECT COUNT(*) AS posted, COALESCE(SUM(views), 0) AS views, COALESCE(SUM(leads), 0) AS leads_logged FROM mkt_posts WHERE entity = ? AND status = 'posted' AND posted_at >= ? AND posted_at < ?", entity, from, week);
        const best = n("SELECT title, views FROM mkt_posts WHERE entity = ? AND status = 'posted' AND posted_at >= ? AND posted_at < ? ORDER BY views DESC LIMIT 1", entity, from, week);
        const leads = n("SELECT COUNT(*) AS n FROM deals WHERE entity = ? AND created_at >= ? AND created_at < ? AND (campaign_id IS NOT NULL OR reel_id IS NOT NULL OR source IS NOT NULL)", entity, from, week).n;
        kit.log("digest", "marketing", null, entity, null, { week_of: from, ...p, leads_with_a_source: leads, best_post: best?.title || null, planned_this_week: n("SELECT COUNT(*) AS n FROM mkt_posts WHERE entity = ? AND planned_date BETWEEN ? AND ?", entity, week, kit.addDays(week, 6)).n }, "marketing");
      }
      return kit.sql.all("SELECT * FROM mkt_posts WHERE entity = ? AND status = 'posted' AND results_at IS NULL AND posted_at <= ? ORDER BY posted_at", entity, kit.addDays(kit.today, -3) + "T23:59:59Z")
        .map((p) => ({ entity, kind: "task.create", title: `Log the results for "${p.title}"`, payload: { title: `Log the results for "${p.title}"`, due: kit.today, ref_type: "post", ref_id: p.id, notes: "Views, likes, comments and leads: Marketing, Studio, open the post, Log results." }, dedupe: `post-results:${p.id}`, quiet_days: 30 }));
    }) },
  { id: "ads-guard", name: "Ads guard", about: "Watches the Meta ad numbers each day: spend near this month's ad budget, ads spending with no leads or chats, ads costing far above the target per result, tired ads, and numbers that stopped updating. It leaves a task for a person; it never pauses or changes an ad.",
    run: (kit) => adsGuard(kit, conf) },
];

// ---------- the module ----------
const ask = (kit, post, kind, input) => ({ job: kit.ai.enqueue(kind, { entity: post.entity, input: { post_id: post.id, ...input }, ref_type: "post", ref_id: post.id }), ai: kit.ai.on });

export default {
  id: "marketing", label: "Marketing", area: "marketing",
  schema: `
CREATE TABLE IF NOT EXISTS mkt_channels (id INTEGER PRIMARY KEY AUTOINCREMENT, entity TEXT NOT NULL, platform TEXT NOT NULL, handle TEXT, url TEXT, status TEXT NOT NULL DEFAULT 'manual',
  connector TEXT, notes TEXT, created_at TEXT, updated_at TEXT);
CREATE TABLE IF NOT EXISTS mkt_campaigns (id INTEGER PRIMARY KEY AUTOINCREMENT, entity TEXT NOT NULL, name TEXT NOT NULL, goal TEXT, code TEXT NOT NULL, source TEXT, budget REAL, spent REAL, currency TEXT,
  start_date TEXT, end_date TEXT, status TEXT NOT NULL DEFAULT 'planned', notes TEXT, created_at TEXT, updated_at TEXT);
CREATE TABLE IF NOT EXISTS mkt_posts (id INTEGER PRIMARY KEY AUTOINCREMENT, entity TEXT NOT NULL, title TEXT NOT NULL, channels TEXT, kind TEXT NOT NULL DEFAULT 'text', pillar TEXT, hook TEXT, caption TEXT,
  hashtags TEXT, script TEXT, assets TEXT, planned_date TEXT, planned_time TEXT, status TEXT NOT NULL DEFAULT 'idea', campaign_id INTEGER, reel_id TEXT, owner_id INTEGER, source_post_id INTEGER, origin TEXT,
  views INTEGER, likes INTEGER, comments INTEGER, shares INTEGER, saves INTEGER, leads INTEGER, results_at TEXT, flags TEXT, delivery TEXT, fail_reason TEXT, approved_by INTEGER, posted_at TEXT,
  reel_requested_at TEXT, notes TEXT, created_at TEXT, updated_at TEXT);
CREATE INDEX IF NOT EXISTS mkt_posts_plan ON mkt_posts (entity, planned_date);
CREATE INDEX IF NOT EXISTS mkt_posts_status ON mkt_posts (status, planned_date);
CREATE UNIQUE INDEX IF NOT EXISTS mkt_channels_one ON mkt_channels (entity, platform);
CREATE UNIQUE INDEX IF NOT EXISTS mkt_campaigns_code ON mkt_campaigns (entity, code);` + STUDIO_SCHEMA + ADS_SCHEMA + ADPLANS_SCHEMA + LIBRARY_SCHEMA,

  resources: {
    channels: { table: "mkt_channels", fields: ["entity", "platform", "handle", "url", "status", "connector", "notes"], required: ["platform"], order: "entity, platform", write: ["owner", "manager"],
      enums: { platform: PLATFORMS, status: ["connected", "manual", "paused"] }, filters: ["status", "platform"], search: ["platform", "handle"],
      prepare(kit, row, before) {
        const m = { ...before, ...row };
        if (m.connector && m.connector !== META_CONNECTOR) kit.fail(400, "Unknown connection");
        if (m.status === "connected" && (m.connector !== META_CONNECTOR || !META.includes(m.platform))) kit.fail(400, "Only Facebook and Instagram can be posted by the Desk (connection: Facebook and Instagram). Other channels are put up by hand");
        if (m.status === "connected" && !/^[a-z0-9_-]{1,40}$/.test(conf(kit, m.entity).reel_channel)) kit.fail(400, "Set the reels bot channel for this entity first (Marketing, Settings): the posting workflow runs under it");
        if (m.url && !/^https:\/\//.test(m.url)) kit.fail(400, "The page address must start with https://");
        if (kit.sql.all("SELECT 1 FROM mkt_channels WHERE entity = ? AND platform = ? AND id != ?", m.entity, m.platform, before?.id ?? 0).length) kit.fail(409, "That channel is already listed for this entity");
      } },
    campaigns: { table: "mkt_campaigns", fields: ["entity", "name", "goal", "code", "source", "budget", "spent", "currency", "start_date", "end_date", "status", "notes"], required: ["name"], order: "status = 'ended', start_date DESC, id DESC",
      enums: { status: ["planned", "live", "ended"] }, dates: ["start_date", "end_date"], numbers: ["budget", "spent"], filters: ["status"], search: ["name", "code"],
      prepare(kit, row, before) {
        const m = { ...before, ...row };
        if (row.code !== undefined || !before) row.code = slug(row.code || m.name) || kit.fail(400, "The tracking code needs letters or numbers");
        for (const f of ["budget", "spent"]) if (row[f] != null) { if (row[f] < 0) kit.fail(400, `${f} cannot be negative`); row[f] = kit.round2(row[f]); }
        if (m.start_date && m.end_date && m.end_date < m.start_date) kit.fail(400, "The end date is before the start date");
        if (!before) row.currency ??= kit.setting(m.entity, "company.currency", "AED");
        if (kit.sql.all("SELECT 1 FROM mkt_campaigns WHERE entity = ? AND code = ? AND id != ?", m.entity, row.code ?? m.code, before?.id ?? 0).length) kit.fail(409, "Another campaign already uses that tracking code");
      },
      beforeDelete(kit, rec) { if (kit.sql.all("SELECT 1 FROM deals WHERE campaign_id = ? LIMIT 1", rec.id).length) kit.fail(409, "Leads are linked to this campaign. Mark it as ended instead.");
        kit.sql.run("UPDATE mkt_posts SET campaign_id = NULL WHERE campaign_id = ?", rec.id); },
      shape: (rec, kit) => ({ ...rec, link: utm(kit, rec) }) },
    posts: { table: "mkt_posts", fields: ["entity", "title", "channels", "kind", "pillar", "hook", "caption", "hashtags", "script", "assets", "slides", "planned_date", "planned_time", "status", "campaign_id", "reel_id", "owner_id",
        "source_post_id", ...RESULTS, "notes"], required: ["title"], order: "planned_date IS NULL, planned_date, planned_time, id",
      enums: { kind: KINDS, status: STATUSES }, dates: ["planned_date"], numbers: ["campaign_id", "owner_id", "source_post_id", ...RESULTS], json: ["channels", "flags", "delivery", "slides", "slides_report", "slides_ai"],
      filters: ["status", "kind", "campaign_id", "pillar", "reel_id", "owner_id"], search: ["title", "hook", "caption"], defaults: { status: "idea", kind: "text" },
      prepare(kit, row, before) {
        if (row.channels !== undefined && row.channels !== null) { const c = [...new Set(list(kit.parse(row.channels, null) ?? row.channels))];
          if (c.some((x) => !PLATFORMS.includes(x))) kit.fail(400, `Channels must be from: ${PLATFORMS.join(", ")}`); row.channels = JSON.stringify(c); }
        if (row.planned_time != null && !/^([01]\d|2[0-3]):[0-5]\d$/.test(row.planned_time)) kit.fail(400, "Time must look like 18:30");
        for (const f of RESULTS) if (row[f] != null && (row[f] < 0 || !Number.isInteger(row[f]))) kit.fail(400, `${f} must be a whole number`);
        if (row.reel_id != null && !/^[\w.-]{1,80}$/.test(row.reel_id)) kit.fail(400, "The reel id is the bot's run id (letters, numbers, dashes)");
        const m = { ...before, ...row }, from = before?.status ?? null;
        if (row.slides !== undefined) { const sl = parseSlides(row.slides); row.slides = sl.length ? JSON.stringify(sl) : null; }
        if (row.campaign_id != null && kit.sql.all("SELECT entity FROM mkt_campaigns WHERE id = ?", row.campaign_id)[0]?.entity !== m.entity) kit.fail(400, "That campaign belongs to the other entity or no longer exists");
        const edited = before && CONTENT.some((f) => f in row && (row[f] ?? null) !== (before[f] ?? null));
        if (edited && ["scheduled", "posted"].includes(from)) kit.fail(409, "This post is already marked ready to post, so its content can no longer change");
        if (row.status && row.status !== from && ["scheduled", "posted", "failed"].includes(row.status)) kit.fail(400, "Use Ready to post or Mark as posted: that status is set by the Desk");
        if (row.status && row.status !== from && from === "posted") kit.fail(409, "This post has already gone out");
        if (row.status && row.status !== from && from === "scheduled") { // pulling it back is fine while nothing has been handed to a connection
          if ((kit.parse(before.delivery, []) || []).some((d) => d.done || d.via === "meta")) kit.fail(409, "This post is already on its way out");
          row.delivery = null; }
        if (edited && ["approved", "failed"].includes(from) && row.status === undefined) row.status = m.status = "draft"; // changed wording needs a fresh approval (a failed post too: no retry of new words without one)
        const flags = wording(kit, m.entity, m);
        row.flags = flags.length ? JSON.stringify(flags) : null;
        if (m.status === "approved" && from !== "approved") {
          if (kit.user.role !== "owner" && kit.user.role !== "manager") kit.fail(403, "Only an owner or a manager can approve a post");
          if (!String(m.caption || m.script || "").trim()) kit.fail(400, "Write the caption or the script before approving");
          if (!channelsOf(kit, m).length) kit.fail(400, "Choose at least one channel before approving");
          if (flags.length) kit.fail(400, `${flags.join("; ")}. Change the wording, then approve.`);
          if (m.kind === "carousel" && !assetsOf(m).length) kit.fail(400, "Make the slides first (Make the slides), look at them, then approve"); // decision 164
          row.approved_by = kit.user.id;
        }
        if (RESULTS.some((f) => row[f] != null)) row.results_at = kit.now();
        if (!before) row.origin = kit.user.role === "agent" ? "ai" : "person";
      },
      actions: {
        publish: (kit, post) => { const p = rawPost(kit, post.id);
          return decide(kit, { entity: p.entity, kind: "post.publish", title: `Post: ${p.title}`, text: [postText(p), p.script].filter(Boolean).join("\n"), body: postText(p).slice(0, 4000), payload: { post_id: p.id }, dedupe: `post.publish:${p.id}`, quiet_days: 0 },
            (k) => publishPost(k, p)); },
        posted(kit, post, body) { // someone posted it by hand on one channel (or on all of them)
          const p = rawPost(kit, post.id); if (p.status !== "scheduled") kit.fail(409, "Only a post that is ready to go out can be marked as posted");
          const delivery = (kit.parse(p.delivery, []) || []).map((d) => !d.done && (!body.platform || body.platform === d.platform) ? { ...d, done: true, by: kit.user.id } : d), all = delivery.every((d) => d.done);
          setPost(kit, p, { delivery: JSON.stringify(delivery), ...(all ? { status: "posted", posted_at: kit.now() } : {}) }, all ? "posted" : "sync");
          return { record: kit.get("posts", p.id) }; },
        draft: (kit, post, body) => post.kind === "reel" ? kit.fail(409, "Reel scripts are written by the reels bot in Marketing, Studio") : ["idea", "draft"].includes(post.status) ? ask(kit, post, "content.draft", { note: body.note }) : kit.fail(409, "Move the post back to draft before asking for new wording"),
        slides(kit, post, body) { // decision 149: the workflow makes the carousel's slides from the slide texts and Library photos
          const p = rawPost(kit, post.id); if (p.kind !== "carousel") kit.fail(400, "Only a carousel has slides");
          const unmade = p.status === "approved" && !assetsOf(p).length; // approved before its slides existed (decision 164): make them, approve again
          if (!["idea", "draft"].includes(p.status) && !unmade) kit.fail(409, "Move the post back to draft before making new slides (they need a fresh approval)");
          const n = parseSlides(p.slides).length; if (n < 2) kit.fail(400, "Write at least 2 slides first (Change, Slides), or let the AI write the post");
          const channel = conf(kit, p.entity).reel_channel; if (!/^[a-z0-9_-]{1,40}$/.test(channel)) kit.fail(400, "Making slides needs the reels bot channel (Marketing, Settings)");
          if (["queued", "making"].includes(p.slides_state)) kit.fail(409, "The slides are already being made");
          // decision 152: AI pictures spend ElevenLabs credits, so only an owner or manager can ask for them, slide by slide
          const ai = [...new Set((Array.isArray(body?.ai) ? body.ai : []).map((x) => Math.round(+x)))].filter((x) => x >= 1 && x <= n).sort((a, b) => a - b);
          if (Array.isArray(body?.ai) && body.ai.length && !ai.length) kit.fail(400, "Choose the slides that should get an AI picture");
          if (ai.length) { kit.canWrite(["owner", "manager"]); if (body.credits_ok !== true) kit.fail(400, "Confirm the ElevenLabs credits first"); }
          setPost(kit, p, { slides_state: "queued", slides_error: null, slides_ai: ai.length ? JSON.stringify(ai) : null, ...(unmade ? { status: "draft", approved_by: null } : {}) }, ai.length ? "slides_ai" : "slides_ask");
          return { queued: n, ai: ai.length, credits: ai.length * AI_PICTURE_CREDITS, outbox: dispatch(kit, p.entity, channel, `make the slides of "${p.title}"`) }; },
        reroute(kit, post) { // a post already going out by hand on Facebook/Instagram: send those through the Desk after all
          kit.canWrite(["owner", "manager"]); const p = rawPost(kit, post.id);
          if (p.status !== "scheduled") kit.fail(409, "Only a post that is going out can be sent through the Desk");
          const delivery = kit.parse(p.delivery, []) || [], pend = delivery.filter((d) => !d.done && d.via === "manual").map((d) => d.platform);
          const bot = metaChannels(kit, p.entity, pend);
          if (!bot.length) kit.fail(400, "Facebook and Instagram are not set to By the Desk yet (Marketing, Settings, Channels)");
          const problems = metaProblems(p, bot); if (problems.length) kit.fail(400, problems.join(". "));
          const channel = conf(kit, p.entity).reel_channel; if (!/^[a-z0-9_-]{1,40}$/.test(channel)) kit.fail(400, "Facebook and Instagram posting needs the reels bot channel (Marketing, Settings)");
          for (const d of delivery) if (!d.done && bot.includes(d.platform)) { d.via = "meta"; delete d.error; delete d.sending; }
          setPost(kit, p, { delivery: JSON.stringify(delivery) }, "reroute");
          return { bot, outbox: dispatch(kit, p.entity, channel, `post "${p.title}" to ${bot.join(" and ")}`) }; },
        repurpose(kit, post, body) { const to = list(body.channels).filter((c) => PLATFORMS.includes(c)); if (!to.length) kit.fail(400, "Choose the channels to rework it for");
          if (!String(post.caption || post.script || "").trim()) kit.fail(400, "There is nothing to rework yet: write the post first"); return ask(kit, post, "content.repurpose", { channels: to }); },
      },
      shape: (rec) => ({ ...rec, channels: rec.channels || [], flags: rec.flags || [], delivery: rec.delivery || [] }) },
  },

  routes: {
    /** Per-entity marketing settings (pillars, brand voice, weekly target, the reels bot channel, extra banned words). Owners and managers change them. */
    "marketing-settings": (kit, req) => {
      noteAi(kit);
      if (req.m !== "GET") {
        kit.canWrite(["owner", "manager"]);
        const entity = kit.entityOf(req.body.entity), before = conf(kit, entity), b = req.body;
        if (b.pillars !== undefined) kit.setSetting(entity, "marketing.pillars", list(b.pillars).map((p) => p.slice(0, 60)).slice(0, 12));
        if (b.voice !== undefined) kit.setSetting(entity, "marketing.voice", String(b.voice).slice(0, 2000));
        if (b.posts_per_week !== undefined) kit.setSetting(entity, "marketing.posts_per_week", Math.max(0, Math.min(30, Math.round(+b.posts_per_week) || 0)));
        if (b.reel_channel !== undefined) { if (b.reel_channel && !/^[a-z0-9_-]{1,40}$/.test(b.reel_channel)) kit.fail(400, "The reels bot channel is its folder name, e.g. shortlist"); kit.setSetting(entity, "marketing.reel_channel", b.reel_channel || ""); }
        if (b.banned_words !== undefined) kit.setSetting(entity, "marketing.banned_words", list(b.banned_words).map((w) => w.toLowerCase().slice(0, 40)).slice(0, 60));
        for (const k of ["ads_monthly_budget", "ads_target_cpl"]) if (b[k] !== undefined) { const v = b[k] === "" || b[k] == null ? null : +b[k];
          if (v != null && !(v >= 0 && v < 1e9)) kit.fail(400, "Enter an amount, or leave it empty"); kit.setSetting(entity, `marketing.${k}`, v == null ? null : kit.round2(v)); }
        kit.log("setting", "marketing", null, entity, before, conf(kit, entity), "marketing");
      }
      return kit.ok({ settings: kit.mine.map((e) => conf(kit, e)), platforms: PLATFORMS, kinds: KINDS, post_kinds: POST_KINDS, statuses: STATUSES, ai: kit.ai.on, meta_platforms: META, meta_connector: META_CONNECTOR });
    },
    /** POST { entity, week_start?, count?, ideas?, focus?, kind? }: ask the AI for a week of ideas, or (ideas: true, from New post) fresh undated ideas
     *  steered by a comment. They arrive as posts with the status "idea". */
    "marketing-plan": (kit, req) => {
      if (req.m !== "POST") kit.fail(405, "Not supported"); kit.canWrite(); noteAi(kit);
      const entity = kit.entityOf(req.body.entity), ideas = req.body.ideas === true || req.body.ideas === "true";
      const week = ideas ? null : weekStart(kit, kit.isDate(req.body.week_start) ? req.body.week_start : kit.addDays(kit.today, 7));
      const kind = POST_KINDS.includes(req.body.kind) && req.body.kind !== "reel" ? req.body.kind : null, focus = String(req.body.focus || "").trim().slice(0, 500);
      const count = Math.max(1, Math.min(14, +req.body.count || (ideas ? 5 : conf(kit, entity).posts_per_week || 5)));
      return kit.ok({ job: kit.ai.enqueue("content.plan", { entity, input: { week_start: week, count, ...(focus ? { focus } : {}), ...(kind ? { kind } : {}) } }), week_start: week, ai: kit.ai.on }, 201);
    },
    /** POST { entity, text }: the wording check on its own, for the editor. */
    "marketing-check": (kit, req) => kit.ok({ flags: wording(kit, kit.entityOf(req.body.entity), { caption: String(req.body.text || ""), hashtags: String(req.body.hashtags || "") }) }),
    /** POST { entity?, confirm: "START AFRESH" }, owners only: empties Marketing (posts, campaigns without leads, the Studio's reels and
     *  topic cards) for one entity or every entity the owner has, withdraws its waiting approvals and bot runs. Settings and channels stay. */
    "marketing-reset": (kit, req) => {
      if (req.m !== "POST") kit.fail(405, "Not supported");
      if (kit.user.role !== "owner") kit.fail(403, "Only an owner can empty Marketing");
      if (req.body?.confirm !== "START AFRESH") kit.fail(400, 'Type START AFRESH to confirm');
      const ents = req.body.entity ? [kit.entityOf(req.body.entity)] : kit.mine, m = marks(ents), now = kit.now(), n = (q) => kit.sql.all(q, ...ents)[0].n;
      const out = { posts: n(`SELECT COUNT(*) AS n FROM mkt_posts WHERE entity IN (${m})`), reels: n(`SELECT COUNT(*) AS n FROM mkt_reels WHERE entity IN (${m})`),
        cards: n(`SELECT COUNT(*) AS n FROM mkt_reel_cards WHERE entity IN (${m})`),
        campaigns: n(`SELECT COUNT(*) AS n FROM mkt_campaigns c WHERE entity IN (${m}) AND NOT EXISTS (SELECT 1 FROM deals d WHERE d.campaign_id = c.id)`),
        campaigns_kept: n(`SELECT COUNT(*) AS n FROM mkt_campaigns c WHERE entity IN (${m}) AND EXISTS (SELECT 1 FROM deals d WHERE d.campaign_id = c.id)`),
        approvals: n(`SELECT COUNT(*) AS n FROM proposals WHERE status = 'pending' AND area = 'marketing' AND entity IN (${m})`),
        runs: n(`SELECT COUNT(*) AS n FROM outbox WHERE status = 'queued' AND area = 'marketing' AND entity IN (${m})`) };
      kit.sql.run(`DELETE FROM mkt_posts WHERE entity IN (${m})`, ...ents);
      kit.sql.run(`DELETE FROM mkt_reel_cards WHERE entity IN (${m})`, ...ents);
      kit.sql.run(`DELETE FROM mkt_reels WHERE entity IN (${m})`, ...ents);
      kit.sql.run(`DELETE FROM mkt_campaigns WHERE entity IN (${m}) AND NOT EXISTS (SELECT 1 FROM deals d WHERE d.campaign_id = mkt_campaigns.id)`, ...ents);
      kit.sql.run(`UPDATE proposals SET status = 'rejected', decided_by = ?, decided_at = ?, decision_note = 'Marketing started afresh', updated_at = ? WHERE status = 'pending' AND area = 'marketing' AND entity IN (${m})`, kit.user.id, now, now, ...ents);
      kit.sql.run(`UPDATE outbox SET status = 'failed', error = 'Cancelled: Marketing started afresh' WHERE status = 'queued' AND area = 'marketing' AND entity IN (${m})`, ...ents);
      kit.sql.run(`UPDATE ai_jobs SET status = 'failed', error = 'Cancelled: Marketing started afresh', done_at = ? WHERE status = 'queued' AND kind LIKE 'content.%' AND entity IN (${m})`, now, ...ents);
      for (const e of ents) kit.log("reset", "marketing", null, e, null, out, "marketing");
      return kit.ok(out);
    },
    /** The reels studio. GET: reels in progress and the latest topic ideas; GET /<id>: one reel's cards and storyboard.
     *  POST { card_id, action, args } presses a card's button; POST { action: "scout", entity, focus? } asks the bot for topics. */
    "marketing-studio": (kit, req) => {
      if (req.m === "GET") return kit.ok(req.id ? oneReel(kit, req.id) : { ...listReels(kit), channels: kit.mine.map((e) => ({ entity: e, reel_channel: conf(kit, e).reel_channel })),
        writing: kit.sql.all(`SELECT DISTINCT ref_id FROM ai_jobs WHERE ref_type = 'post' AND status IN ('queued', 'running') AND kind LIKE 'content.%' AND entity IN (${marks(kit.scope)})`, ...kit.scope).map((j) => j.ref_id) });
      if (req.m !== "POST") kit.fail(405, "Not supported"); kit.canWrite();
      const b = req.body || {};
      if (b.action === "scout") { const entity = kit.entityOf(b.entity), p = scoutPlan(reelChannel(kit, entity), b.focus);
        const run = (k) => ({ outbox: k.outbox.add("github.dispatch", { entity, title: `Reels bot: ${p.label}`, area: "marketing", payload: { workflow: p.workflow, inputs: p.inputs } }), label: p.label });
        return kit.ok(kit.can("owner", "manager") ? { done: run(kit) } : { proposal: kit.act({ entity, kind: "reel.step", title: `Reels bot: ${p.label}`, body: "Starts the reels bot's Scout. No credits.", payload: { scout: true, focus: b.focus || "" }, dedupe: `reel.scout:${entity}:${kit.today}` }), waiting: true }, 201); }
      if (kit.can("owner", "manager")) return kit.ok({ done: perform(kit, b.card_id, b.action, b.args) }, 201);
      return kit.ok({ proposal: kit.act(studioProposal(kit, b.card_id, b.action, b.args)), waiting: true }, 201);
    },
    /** Studio's Create (decision 169). POST { entity, kind, brief, channels?, pillar? }: a reel starts the reels bot's script run for exactly
     *  this subject (no Scout; owners and managers at once, anyone else's waits in Approvals); a carousel, image or text post is made
     *  as a post and the AI writes it from the brief. Every approval gate after this stays as it was. */
    "marketing-create": (kit, req) => {
      if (req.m !== "POST") kit.fail(405, "Not supported"); kit.canWrite();
      const b = req.body || {}, entity = kit.entityOf(b.entity), kind = String(b.kind || ""), text = String(b.brief || "").replace(/\s+/g, " ").trim();
      if (!KINDS.includes(kind)) kit.fail(400, `Choose the format: ${KINDS.join(", ")}`);
      if (text.length < 3) kit.fail(400, "Write the subject, e.g. what are SPVs, with 3 examples of their uses");
      if (text.length > 500) kit.fail(400, "Keep the subject under 500 characters");
      if (kind === "reel") {
        const p = createPlan(reelChannel(kit, entity), text), run = (k) => ({ outbox: k.outbox.add("github.dispatch", { entity, title: `Reels bot: ${p.label}`, area: "marketing", payload: { workflow: p.workflow, inputs: p.inputs } }), label: p.label });
        return kit.ok(kit.can("owner", "manager") ? { kind, done: run(kit) } : { kind, proposal: kit.act({ entity, kind: "reel.step", title: `Reels bot: ${p.label}`,
          body: "Starts the reels bot: it writes and fact-checks a script for this subject. No voice credits until the script is approved.", payload: { create: true, brief: text }, dedupe: `reel.create:${entity}:${text.slice(0, 120)}` }), waiting: true }, 201);
      }
      const want = list(b.channels).filter((c) => PLATFORMS.includes(c)), pillars = conf(kit, entity).pillars;
      const channels = want.length ? want : [...new Set(kit.sql.all("SELECT platform FROM mkt_channels WHERE entity = ? AND status != 'paused'", entity).map((r) => r.platform))];
      const post = kit.create("posts", { entity, kind, title: text.slice(0, 200), pillar: pillars.includes(b.pillar) ? b.pillar : null, channels, status: "idea", notes: `Brief: ${text}` });
      return kit.ok({ kind, post_id: post.id, ...ask(kit, post, "content.draft", { note: text, brief: true }) }, 201);
    },
    /** GET ?post=<id>: the AI's work on one post (writing, reworking), newest first, so the screen can show it is busy. */
    "marketing-jobs": (kit, req) => {
      const post = rawPost(kit, req.q.post);
      return kit.ok({ ai: kit.ai.on, jobs: kit.sql.all("SELECT id, kind, status, error, result, attempts, created_at, done_at FROM ai_jobs WHERE ref_type = 'post' AND ref_id = ? AND entity = ? ORDER BY id DESC LIMIT 5", post.id, post.entity)
        .map((j) => ({ ...j, result: kit.parse(j.result, null) })) });
    },
    /** The photo library (decision 138): GET list (?q, entity, rights, show=usable|blocked), GET /<id>, /<id>/file, /<id>/licence;
     *  POST add (upload blob_id or file_url), PATCH /<id>, POST /<id>/clear (owners and managers), POST /<id>/retry, DELETE /<id>. */
    "marketing-library": libraryRoute,
    "marketing-report": (kit, req) => { noteAi(kit); return kit.ok(report(kit, req.q)); },
    /** Meta ads, read-only. GET ?days=30: spend and results by campaign and ad, against the Desk's leads and wins.
     *  POST { meta_id, campaign_id|null }: link a Meta campaign to a Desk campaign (its spend then counts there). */
    "marketing-ads": (kit, req) => {
      if (req.m === "GET") return kit.ok(adsReport(kit, req.q, kit.PIPELINES));
      if (req.m !== "POST") kit.fail(405, "Not supported"); kit.canWrite(["owner", "manager"]);
      return kit.ok(linkCampaign(kit, req.body.meta_id, req.body.campaign_id ?? null));
    },
    /** Meta campaigns made from the Desk (phase C): GET plans and each company's room under its cap; POST a draft; PUT a draft;
     *  POST /id/make (made in Meta, paused), /id/live (owners only, under the cap), /id/pause, /id/delete. */
    "marketing-ad-plans": (kit, req) => plansRoute(kit, req),
  },

  executable: {
    "post.publish": { label: "Mark a post ready to put up by hand", auto: false, run: (kit, p, pr) => publishPost(kit, rawPost(kit, p.post_id, pr.entity)) },
    "reel.step": { label: "A reels studio button (script, voice, pictures, publish)", auto: false, outward: true,
      run: (kit, p, pr) => p.scout ? { outbox: kit.outbox.add("github.dispatch", { entity: pr.entity, title: "Reels bot: find new topics", area: "marketing", payload: scoutPlan(reelChannel(kit, pr.entity), p.focus) }) }
        : p.create ? (({ label, ...payload }) => ({ outbox: kit.outbox.add("github.dispatch", { entity: pr.entity, title: `Reels bot: ${label}`, area: "marketing", payload }) }))(createPlan(reelChannel(kit, pr.entity), p.brief))
        : perform(kit, p.card_id, p.action, p.args) },
    "content.plan.queue": { label: "Ask the AI for next week's post ideas", auto: true, run: (kit, p, pr) => ({ job: kit.ai.enqueue("content.plan", { entity: pr.entity, input: { week_start: p.week_start, count: p.count } }), week_start: p.week_start }) },
  },
  agents: AGENTS,
  ai: AI,
  connectors: {
    "github.dispatch": { label: "Reels bots (GitHub Actions)", about: "Starts the reel-making and reel-publishing runs of the bots in this repository", needs: ["GITHUB_DISPATCH_TOKEN", "GITHUB_REPO"] },
    [META_CONNECTOR]: { label: "Facebook and Instagram", about: "Approved posts on Facebook and Instagram go out through the workflow social-post.yml with the company's publishing keys (GitHub secrets, the ones its reels use)", needs: ["GITHUB_DISPATCH_TOKEN", "GITHUB_REPO"] },
  },

  tiles(kit) {
    const sc = kit.scope, sm = marks(sc), n = (s, ...a) => kit.sql.all(s, ...a)[0].n, week = weekStart(kit, kit.today);
    const ready = kit.sql.all(`SELECT delivery FROM mkt_posts WHERE status = 'scheduled' AND entity IN (${sm})`, ...sc).filter((p) => (kit.parse(p.delivery, []) || []).some((d) => d.via !== "meta" && !d.done)).length;
    return [
      { label: "Posts this week", value: n(`SELECT COUNT(*) AS n FROM mkt_posts WHERE entity IN (${sm}) AND planned_date BETWEEN ? AND ?`, ...sc, week, kit.addDays(week, 6)), hint: "on the calendar", go: "#/marketing/Calendar" },
      { label: "Drafts to approve", value: n(`SELECT COUNT(*) AS n FROM mkt_posts WHERE entity IN (${sm}) AND status = 'draft'`, ...sc), hint: "written, waiting for a yes", go: "#/marketing/Studio", tone: "gold" },
      { label: "Ready to post by hand", value: ready, hint: "approved, copy and post", go: "#/marketing/Studio", tone: ready ? "red" : "" },
      { label: "Leads with a source", value: n(`SELECT COUNT(*) AS n FROM deals WHERE entity IN (${sm}) AND created_at >= ? AND (campaign_id IS NOT NULL OR reel_id IS NOT NULL OR source IS NOT NULL)`, ...sc, kit.addDays(kit.today, -30)), hint: "last 30 days", go: "#/marketing/Reports", tone: "green" },
      ...adsTiles(kit),
    ];
  },
  search(kit, term, like) {
    return [...kit.sql.all(`SELECT id, title, status, entity FROM mkt_posts WHERE entity IN (${kit.marks}) AND (title LIKE ? OR hook LIKE ? OR caption LIKE ?) ORDER BY id DESC LIMIT 8`, ...kit.mine, like, like, like)
        .map((p) => ({ type: "Post", title: p.title, sub: p.status, entity: p.entity, go: `#/marketing/Studio?post=${p.id}` })),
      ...kit.sql.all(`SELECT id, name, code, entity FROM mkt_campaigns WHERE entity IN (${kit.marks}) AND (name LIKE ? OR code LIKE ?) LIMIT 5`, ...kit.mine, like, like)
        .map((c) => ({ type: "Campaign", title: c.name, sub: c.code, entity: c.entity, go: `#/marketing/Campaigns?id=${c.id}` }))];
  },
  /** A new lead whose source is a campaign's tracking code is linked to that campaign; a lead from a reel inherits the reel's pillar. */
  onDeal(kit, deal, before) {
    if (before) return;
    const set = {};
    if (!deal.campaign_id && deal.source) { const c = kit.sql.all("SELECT id FROM mkt_campaigns WHERE entity = ? AND code = ?", deal.entity, slug(deal.source))[0]; if (c) set.campaign_id = c.id; }
    if (deal.reel_id) { const p = kit.sql.all("SELECT pillar, campaign_id FROM mkt_posts WHERE entity = ? AND reel_id = ? LIMIT 1", deal.entity, deal.reel_id)[0];
      if (p?.pillar && !deal.pillar) set.pillar = p.pillar; if (p?.campaign_id && !deal.campaign_id && !set.campaign_id) set.campaign_id = p.campaign_id; }
    const cols = Object.keys(set);
    if (cols.length) kit.sql.run(`UPDATE deals SET ${cols.map((c) => `${c} = ?`).join(", ")} WHERE id = ?`, ...Object.values(set), deal.id);
  },
  seed(kit) {
    const t = kit.today, at = (id, set) => kit.sql.run(`UPDATE mkt_posts SET ${Object.keys(set).map((c) => `${c} = ?`).join(", ")} WHERE id = ?`, ...Object.values(set), id);
    for (const [entity, platform, status] of [["shortlist", "instagram", "manual"], ["shortlist", "linkedin", "manual"], ["shortlist", "youtube", "manual"], ["atc", "linkedin", "manual"], ["atc", "whatsapp", "manual"]])
      kit.create("channels", { entity, platform, status, handle: `sample-${entity}-${platform}`, notes: "Sample channel: replace with the real page." });
    const c1 = kit.create("campaigns", { entity: "shortlist", name: "Sample: free zone or mainland", goal: "20 consultation requests", code: "sample-freezone", source: "instagram", budget: 3000, spent: 1200, start_date: kit.addDays(t, -20), end_date: kit.addDays(t, 25), status: "live" });
    const c2 = kit.create("campaigns", { entity: "atc", name: "Sample: corridor notes", goal: "10 qualified introductions", code: "sample-corridors", source: "linkedin", budget: 1500, start_date: kit.addDays(t, -5), end_date: kit.addDays(t, 40), status: "live" });
    const post = (b) => kit.create("posts", b);
    const a = post({ entity: "shortlist", title: "Sample: three costs people forget", channels: ["instagram", "youtube"], kind: "reel", pillar: "Setup nuances", campaign_id: c1.id, planned_date: kit.addDays(t, -9), planned_time: "18:30",
      hook: "Three costs nobody mentions when you set up in Dubai.", caption: "Sample caption: the licence fee is only the start. Save this before you budget.", hashtags: "#sample #dubaibusiness #companysetup", script: "Sample script. Cost one: the establishment card. Cost two: the medical and ID for each visa. Cost three: the office requirement. Save this, and ask us for the full list." });
    at(a.id, { status: "posted", posted_at: kit.addDays(t, -9) + "T14:30:00.000Z", reel_id: "sample-reel-001", views: 4200, likes: 180, comments: 14, shares: 22, saves: 95, leads: 3, results_at: kit.now(), delivery: JSON.stringify([{ platform: "instagram", via: "manual", done: true }, { platform: "youtube", via: "manual", done: true }]) });
    const b = post({ entity: "shortlist", title: "Sample: free zone or mainland in one picture", channels: ["linkedin"], kind: "image", pillar: "Setup nuances", campaign_id: c1.id, planned_date: kit.addDays(t, -4), planned_time: "09:00",
      hook: "Free zone or mainland? One question decides it.", caption: "Sample caption: who are your customers, and where are they? Start there.", hashtags: "#sample #uae" });
    at(b.id, { status: "posted", posted_at: kit.addDays(t, -4) + "T05:00:00.000Z", delivery: JSON.stringify([{ platform: "linkedin", via: "manual", done: true }]) });
    post({ entity: "shortlist", title: "Sample: what a golden visa does not cover", channels: ["instagram"], kind: "reel", pillar: "Gulf magnet", planned_date: kit.addDays(t, 2), planned_time: "18:30", status: "draft",
      hook: "A golden visa is not a licence to trade.", caption: "Sample caption: residence and business are two separate things.", hashtags: "#sample #goldenvisa", script: "Sample script. A golden visa lets you live here. It does not let your company trade. Here is the difference in thirty seconds." });
    post({ entity: "shortlist", title: "Sample: a day at a free zone counter", channels: ["instagram", "whatsapp"], kind: "image", pillar: "Culture facts", planned_date: kit.addDays(t, 5), status: "idea" });
    post({ entity: "atc", title: "Sample: what an introduction is, and is not", channels: ["linkedin"], kind: "text", pillar: "How an introduction works", campaign_id: c2.id, planned_date: kit.addDays(t, 1), planned_time: "10:00", status: "draft",
      hook: "We introduce. We do not sit in the middle.", caption: "Sample caption: a verified buyer meets a verified supplier. After the introduction the two sides deal directly.", hashtags: "#sample #trade #africa" });
    post({ entity: "atc", title: "Sample: flagged wording example", channels: ["linkedin"], kind: "text", pillar: "Market notes", planned_date: kit.addDays(t, 6), status: "draft",
      hook: "Sample only: this draft is flagged on purpose.", caption: "Sample caption that wrongly mentions trade financing, so the wording check stops it from being approved.", hashtags: "#sample" });
    kit.createDeal({ pipeline: "shortlist-sales", title: "Sample lead from a reel", source: "instagram", reel_id: "sample-reel-001", campaign_id: c1.id, value: 8500 });
  },
  hooks: { reels: (kit, body) => take(kit, body, conf), ads: (kit, body) => {
    if (!body.op) { const out = takeAds(kit, body, conf); if (out.entity && (!body.parts || +body.part === +body.parts)) afterSync(kit, out.entity); return out; }
    const entity = adsEntity(kit, body.channel, conf); return entity ? adOps(kit, entity, body) : { ignored: "No entity has this bot channel (Marketing > Settings, Reels bot channel)." };
  }, library: (kit, body) => libraryHook(kit, body, (ch) => adsEntity(kit, ch, conf)), posts: (kit, body) => postsHook(kit, body, { entityOf: (ch) => adsEntity(kit, ch, conf), setPost, utm, textFor: (p) => postText(p) }) },
  exportTables: ["mkt_channels", "mkt_campaigns", "mkt_posts", "mkt_reels", "mkt_reel_cards", ...ADS_TABLES, ...ADPLANS_TABLES, ...LIBRARY_TABLES],
  backfill: seedCaps, // decision 146: the monthly ad caps, written once
  columns: { ...LIBRARY_COLUMNS, ...POSTS_COLUMNS, ...STUDIO_COLUMNS }, // 10 Dec: the tried cut-out and the person's call on it
};
