// Marketing: channels, the content calendar, campaigns with attribution, AI planning and drafting, and the bridge to the reels bots.
// Nothing here posts by itself: a post goes out only through an approved "post.publish" step, and a reel is only made or published
// through "reel.make" / "reel.publish". Sending is the kernel outbox's job (src/connectors.js); this file only queues items.
import { STUDIO_SCHEMA, take, listReels, oneReel, perform, proposal as studioProposal, scoutPlan } from "./marketing-studio.js";
const PLATFORMS = ["instagram", "facebook", "linkedin", "tiktok", "youtube", "whatsapp"];
const KINDS = ["reel", "carousel", "image", "text"];
const STATUSES = ["idea", "draft", "approved", "scheduled", "posted", "failed"];
const CONTENT = ["hook", "caption", "hashtags", "script", "channels", "kind", "assets"];
const RESULTS = ["views", "likes", "comments", "shares", "saves", "leads"];
// The reels bots (repository root, .github/workflows). Inputs are the workflows' own workflow_dispatch inputs.
const REEL_MAKE = "make-reel.yml", REEL_PUBLISH = "publish.yml", REEL_MODES = ["script", "voice", "full"];
const DEFAULTS = {
  shortlist: { pillars: ["Gulf magnet", "Setup nuances", "Wealth structuring", "Culture facts"], reel_channel: "shortlist",
    voice: "Calm, precise and practical. Plain English, short sentences. One useful fact per post. No hype, no guarantees, no legal or tax promises." },
  atc: { pillars: ["Trade corridors", "How an introduction works", "Market notes", "From the desk"], reel_channel: "",
    voice: "We are an introducer: we connect verified trade counterparties and step back. Factual and modest. Never name a partner, never use a founder's name or photo." },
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
  return { entity, pillars: list(get("pillars", d.pillars)), voice: String(get("voice", d.voice) || ""), posts_per_week: Math.max(0, Math.min(30, +get("posts_per_week", 5) || 0)),
    reel_channel: String(get("reel_channel", d.reel_channel) || ""), banned_words: list(get("banned_words", [])), fixed_rules: (BANNED[entity] || []).length ? ["financing", "loans", "lending", "capital"] : [] };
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
/** Queue an approved post: connected channels get an outbox item, manual ones wait as "ready to post". */
function publishPost(kit, post) {
  if (!["approved", "failed"].includes(post.status)) kit.fail(409, post.status === "posted" || post.status === "scheduled" ? "This post is already on its way out" : "Approve the post first");
  const flags = wording(kit, post.entity, post);
  if (flags.length) kit.fail(400, flags.join("; "));
  const want = channelsOf(kit, post);
  if (!want.length) kit.fail(400, "Choose at least one channel for this post");
  const rows = kit.sql.all("SELECT * FROM mkt_channels WHERE entity = ?", post.entity), camp = post.campaign_id && kit.sql.all("SELECT * FROM mkt_campaigns WHERE id = ?", post.campaign_id)[0];
  const delivery = []; let bot = null;
  for (const platform of want) {
    const ch = rows.find((r) => r.platform === platform), live = ch?.status === "connected" && kit.REGISTRY.CONNECTORS[ch.connector];
    if (live && ch.connector === "github.dispatch" && post.kind === "reel" && post.reel_id) { // the reels bot publishes a finished reel to its own accounts in one run
      bot ??= kit.outbox.add("github.dispatch", { entity: post.entity, title: `Publish reel ${post.reel_id}`, area: "marketing", ref_type: "post", ref_id: post.id,
        payload: { workflow: REEL_PUBLISH, inputs: { run_id: String(post.reel_id), when: "now", channel: reelChannel(kit, post.entity) } } });
      delivery.push({ platform, via: "github.dispatch", outbox_id: bot, done: false });
    } else if (live && ch.connector !== "github.dispatch") {
      const id = kit.outbox.add(ch.connector, { entity: post.entity, title: `${platform}: ${post.title}`, area: "marketing", ref_type: "post", ref_id: post.id,
        payload: { post_id: post.id, entity: post.entity, platform, handle: ch.handle || null, kind: post.kind, text: postText(post), hook: post.hook || null, caption: post.caption || null, hashtags: post.hashtags || null,
          assets: list(post.assets), link: camp ? utm(kit, camp, platform) : null, planned: post.planned_date ? `${post.planned_date}T${post.planned_time || "09:00"}` : null } });
      delivery.push({ platform, via: ch.connector, outbox_id: id, done: false });
    } else delivery.push({ platform, via: "manual", done: false });
  }
  setPost(kit, post, { status: "scheduled", delivery: JSON.stringify(delivery), fail_reason: null }, "publish");
  return { post_id: post.id, queued: delivery.filter((d) => d.outbox_id).length, manual: delivery.filter((d) => d.via === "manual").map((d) => d.platform) };
}
/** Catch up with the outbox: sent items tick their channel off, a failed one fails the post. */
function sync(kit) {
  for (const post of kit.sql.all(`SELECT * FROM mkt_posts WHERE status = 'scheduled' AND entity IN (${marks(kit.mine)})`, ...kit.mine)) {
    const delivery = kit.parse(post.delivery, []) || []; let changed = false, failed = null;
    for (const d of delivery) { if (!d.outbox_id || d.done) continue;
      const o = kit.sql.all("SELECT status, error FROM outbox WHERE id = ?", d.outbox_id)[0];
      if (o?.status === "sent") { d.done = true; changed = true; } else if (!o || o.status === "failed") failed = o?.error || "The queued item is gone"; }
    if (failed) setPost(kit, post, { status: "failed", fail_reason: String(failed).slice(0, 500), delivery: JSON.stringify(delivery) }, "fail");
    else if (delivery.length && delivery.every((d) => d.done)) setPost(kit, post, { status: "posted", posted_at: kit.now(), delivery: JSON.stringify(delivery) }, "posted");
    else if (changed) setPost(kit, post, { delivery: JSON.stringify(delivery) }, "sync");
  }
}

// ---------- the reels bots ----------
const reelChannel = (kit, entity) => { const c = conf(kit, entity).reel_channel; return /^[a-z0-9_-]{1,40}$/.test(c) ? c : kit.fail(400, "No reels bot channel is set for this entity yet. An owner can add it under Marketing, Channels."); };
const creditsNote = (mode) => mode === "script" ? "This run only writes and fact-checks a script, so it does not spend voice credits itself. Voicing it later in the bot will spend ElevenLabs voice credits."
  : "This will spend ElevenLabs voice credits (paid): the bot voices the script" + (mode === "full" ? ", then makes the pictures and renders the video." : " and stops at the voice preview.");
function reelPlan(kit, entity, body) {
  const post = body.post_id ? rawPost(kit, body.post_id, entity) : null, mode = REEL_MODES.includes(body.mode) ? body.mode : "full";
  const topic = String(body.topic || post?.hook || post?.title || "").replace(/\s+/g, " ").trim().slice(0, 300), focus = String(body.focus || post?.pillar || "").replace(/\s+/g, " ").trim().slice(0, 120);
  return { post, mode, topic, focus, channel: reelChannel(kit, entity) };
}
const makeProposal = (kit, entity, body) => { const r = reelPlan(kit, entity, body);
  return { entity, kind: "reel.make", title: `Make a reel: ${r.topic || "the bot picks today's best topic"}`, text: r.topic,
    body: `Starts the reels bot (${REEL_MAKE}, channel "${r.channel}", mode ${r.mode}).\n${creditsNote(r.mode)}\nThe bot's own approval steps (script, voice, video) still apply. Nothing is published by this step.`,
    payload: { post_id: r.post?.id ?? null, mode: r.mode, topic: r.topic, focus: r.focus }, dedupe: body.dedupe || `reel.make:${entity}:${r.post?.id ?? slug(r.topic)}:${r.mode}`, quiet_days: 1 }; };
function makeReel(kit, payload, proposal) {
  if (kit.system) kit.fail(409, "Making a reel spends voice credits, so a person must approve it each time.");
  const r = reelPlan(kit, proposal.entity, payload);
  const id = kit.outbox.add("github.dispatch", { entity: proposal.entity, title: `Make a reel: ${r.topic || "bot's pick"}`, area: "marketing", ref_type: r.post ? "post" : null, ref_id: r.post?.id,
    payload: { workflow: REEL_MAKE, inputs: { channel: r.channel, mode: r.mode, topic: r.topic, focus: r.focus } } });
  if (r.post) setPost(kit, r.post, { reel_requested_at: kit.now() }, "reel-make");
  return { outbox_id: id, post_id: r.post?.id ?? null, workflow: REEL_MAKE, mode: r.mode };
}
function publishReel(kit, payload, proposal) {
  const post = payload.post_id ? rawPost(kit, payload.post_id, proposal.entity) : null, run = String(payload.run_id || post?.reel_id || "").trim(), when = String(payload.when || "now");
  if (!/^[\w.-]{1,80}$/.test(run)) kit.fail(400, "The reel's run id from the bot is needed first");
  if (!/^[a-z_]{2,30}$/.test(when)) kit.fail(400, "When must be now or one of the bot's posting slots");
  if (post) { const flags = wording(kit, post.entity, post); if (flags.length) kit.fail(400, flags.join("; ")); }
  const id = kit.outbox.add("github.dispatch", { entity: proposal.entity, title: `Publish reel ${run} (${when.replace(/_/g, " ")})`, area: "marketing", ref_type: post ? "post" : null, ref_id: post?.id,
    payload: { workflow: REEL_PUBLISH, inputs: { run_id: run, when, channel: reelChannel(kit, proposal.entity) } } });
  if (post && ["idea", "draft", "approved", "failed"].includes(post.status)) setPost(kit, post, { status: "scheduled", reel_id: run, fail_reason: null,
    delivery: JSON.stringify(channelsOf(kit, post).map((platform) => ({ platform, via: "github.dispatch", outbox_id: id, done: false }))) }, "reel-publish");
  return { outbox_id: id, post_id: post?.id ?? null, workflow: REEL_PUBLISH, when };
}
const publishReelProposal = (kit, entity, body) => { const post = body.post_id ? rawPost(kit, body.post_id, entity) : null, run = String(body.run_id || post?.reel_id || "");
  return { entity, kind: "reel.publish", title: `Publish reel ${run}${post ? `: ${post.title}` : ""}`, text: post ? postText(post) : "",
    body: `Starts the reels bot's publishing run (${REEL_PUBLISH}) for reel ${run}, ${body.when && body.when !== "now" ? `at the "${String(body.when).replace(/_/g, " ")}" slot` : "now"}. It goes to every account the bot is connected to.`,
    payload: { post_id: post?.id ?? null, run_id: run, when: body.when || "now" }, dedupe: `reel.publish:${entity}:${run}` }; };
/** A person with the say-so does it at once (their click is the approval); anyone else leaves it in Approvals. */
const decide = (kit, proposal, run) => kit.can("owner", "manager") ? { done: run(kit, { ...proposal.payload, entity: proposal.entity }, proposal) } : { proposal: kit.act(proposal), waiting: true };

// ---------- AI ----------
const FIRM = { shortlist: "Shortlist, a business-setup firm in Dubai (company formation, visas, structuring, compliance). Website: shortlist.ae.",
  atc: "Africa Trade Connect (ATC), a desk that introduces verified trade counterparties to each other. It is an introducer only. Website: atc.shortlist.ae." };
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
const draftProps = { hook: str("The first line or first three seconds: one short sentence that stops the scroll"), caption: str("The caption, ready to paste, without hashtags"),
  hashtags: { type: "array", items: { type: "string" }, description: "5 to 10 hashtags, each starting with #" }, script: str("For a reel: a 30 to 45 second voiceover script (about 80 to 120 words), one line per beat. Empty text for other kinds.") };
const tags = (v) => list(v).map((t) => "#" + t.replace(/^#+/, "").replace(/\s+/g, "")).join(" ");

const AI = {
  "content.plan": {
    build(kit, job) {
      const c = conf(kit, job.entity), week = job.input.week_start, n = Math.max(1, Math.min(14, +job.input.count || c.posts_per_week || 5));
      const have = kit.sql.all("SELECT title, pillar, planned_date FROM mkt_posts WHERE entity = ? AND planned_date BETWEEN ? AND ?", job.entity, week, kit.addDays(week, 6));
      const chans = kit.sql.all("SELECT platform FROM mkt_channels WHERE entity = ? AND status != 'paused'", job.entity).map((r) => r.platform);
      return { system: brief(kit, job.entity) + `\nPlan a week of post ideas. Spread them over the pillars and the days, lean towards what has performed, and do not repeat an idea that is already planned.`,
        content: [{ type: "text", text: `Week starting Monday ${week}. Give exactly ${n} ideas.\nChannels in use: ${(chans.length ? chans : PLATFORMS).join(", ")}.\n${performance(kit, job.entity)}\n` +
          (have.length ? `Already planned that week:\n${have.map((p) => `- ${p.planned_date}: ${p.title} (${p.pillar || "no pillar"})`).join("\n")}` : "Nothing is planned for that week yet.") }],
        schema: { type: "object", additionalProperties: false, required: ["ideas"], properties: { ideas: { type: "array", items: { type: "object", additionalProperties: false, required: ["title", "pillar", "kind", "channels", "hook", "day", "why"],
          properties: { title: str("A short working title for the team"), pillar: { type: "string", enum: c.pillars.length ? c.pillars : ["General"] }, kind: { type: "string", enum: KINDS },
            channels: { type: "array", items: { type: "string", enum: PLATFORMS } }, hook: draftProps.hook, day: { type: "integer", description: "1 = Monday to 7 = Sunday" }, why: str("One sentence on why this idea, for the team") } } } } } };
    },
    apply(kit, job, out) {
      const week = job.input.week_start, ids = [], flagged = [];
      for (const i of (out.ideas || []).slice(0, 14)) {
        const p = kit.create("posts", { entity: job.entity, title: String(i.title || i.hook || "Idea").slice(0, 200), pillar: i.pillar, kind: KINDS.includes(i.kind) ? i.kind : "text", channels: (i.channels || []).filter((c) => PLATFORMS.includes(c)),
          hook: i.hook, planned_date: kit.addDays(week, Math.max(1, Math.min(7, Math.round(+i.day) || 1)) - 1), status: "idea", notes: i.why });
        ids.push(p.id); if (p.flags?.length) flagged.push(p.id);
      }
      return { created: ids.length, post_ids: ids, flagged, week_start: week };
    },
  },
  "content.draft": {
    build(kit, job) {
      const p = rawPost(kit, job.input.post_id, job.entity);
      return { system: brief(kit, job.entity) + `\nWrite one post. Keep the hook under 12 words. A reel script is spoken: 30 to 45 seconds, no stage directions, ending on one clear next step.`,
        content: [{ type: "text", text: `Working title: ${p.title}\nKind: ${p.kind}\nChannels: ${channelsOf(kit, p).join(", ") || "not chosen yet"}\nPillar: ${p.pillar || "none"}\n` +
          `${p.hook ? `Hook idea: ${p.hook}\n` : ""}${p.caption ? `Current caption (improve it): ${p.caption}\n` : ""}${p.notes ? `Notes from the team: ${String(p.notes).slice(0, 1500)}\n` : ""}${job.input.note ? `Asked for: ${String(job.input.note).slice(0, 1000)}\n` : ""}${performance(kit, job.entity)}` }],
        schema: { type: "object", additionalProperties: false, required: Object.keys(draftProps), properties: draftProps } };
    },
    apply(kit, job, out) {
      const p = rawPost(kit, job.input.post_id, job.entity);
      if (!["idea", "draft"].includes(p.status)) return { skipped: "the post was already approved" };
      const rec = kit.update("posts", p.id, { hook: out.hook, caption: out.caption, hashtags: tags(out.hashtags), script: p.kind === "reel" ? out.script : "", status: "draft" });
      return { post_id: p.id, status: rec.status, flags: rec.flags || [] };
    },
  },
  "content.repurpose": {
    build(kit, job) {
      const p = rawPost(kit, job.input.post_id, job.entity), to = list(job.input.channels).filter((c) => PLATFORMS.includes(c));
      return { system: brief(kit, job.entity) + `\nRework one post for other channels. Keep the facts, change the shape: LinkedIn is longer and professional, Instagram and TikTok are short and visual, WhatsApp status is one or two lines, YouTube Shorts needs a spoken script.`,
        content: [{ type: "text", text: `Original (${p.kind}, for ${channelsOf(kit, p).join(", ") || "no channel"}):\nHook: ${p.hook || ""}\nCaption: ${p.caption || ""}\nHashtags: ${p.hashtags || ""}\nScript: ${p.script || ""}\n\nWrite one version for each of: ${to.join(", ")}.` }],
        schema: { type: "object", additionalProperties: false, required: ["versions"], properties: { versions: { type: "array", items: { type: "object", additionalProperties: false, required: ["channel", "kind", ...Object.keys(draftProps)],
          properties: { channel: { type: "string", enum: to.length ? to : PLATFORMS }, kind: { type: "string", enum: KINDS }, ...draftProps } } } } } };
    },
    apply(kit, job, out) {
      const p = rawPost(kit, job.input.post_id, job.entity), ids = [];
      for (const v of (out.versions || []).filter((v) => PLATFORMS.includes(v.channel)).slice(0, PLATFORMS.length)) ids.push(kit.create("posts", { entity: p.entity, title: `${p.title} (${v.channel})`.slice(0, 200), channels: [v.channel],
        kind: KINDS.includes(v.kind) ? v.kind : p.kind, pillar: p.pillar, campaign_id: p.campaign_id, hook: v.hook, caption: v.caption, hashtags: tags(v.hashtags), script: v.script, status: "draft", source_post_id: p.id }).id);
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
  { id: "publisher", name: "Publisher", about: "Finds approved posts whose planned day has come and puts each one in Approvals to be posted. Also ticks off posts the connections have sent.",
    run: (kit) => { sync(kit); return kit.sql.all(`SELECT * FROM mkt_posts WHERE status = 'approved' AND planned_date IS NOT NULL AND planned_date <= ? AND entity IN (${marks(kit.mine)}) ORDER BY planned_date, id`, kit.today, ...kit.mine)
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
        .map((p) => ({ entity, kind: "task.create", title: `Log the results for "${p.title}"`, payload: { title: `Log the results for "${p.title}"`, due: kit.today, ref_type: "post", ref_id: p.id, notes: "Views, likes, comments and leads: Marketing, Posts, open the post, Results." }, dedupe: `post-results:${p.id}`, quiet_days: 30 }));
    }) },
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
CREATE UNIQUE INDEX IF NOT EXISTS mkt_campaigns_code ON mkt_campaigns (entity, code);` + STUDIO_SCHEMA,

  resources: {
    channels: { table: "mkt_channels", fields: ["entity", "platform", "handle", "url", "status", "connector", "notes"], required: ["platform"], order: "entity, platform", write: ["owner", "manager"],
      enums: { platform: PLATFORMS, status: ["connected", "manual", "paused"] }, filters: ["status", "platform"], search: ["platform", "handle"],
      prepare(kit, row, before) {
        const m = { ...before, ...row };
        if (m.connector && !kit.REGISTRY.CONNECTORS[m.connector]) kit.fail(400, "Unknown connection");
        if (m.status === "connected" && !m.connector) kit.fail(400, "Choose which connection posts to this channel, or mark it as posted by hand");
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
    posts: { table: "mkt_posts", fields: ["entity", "title", "channels", "kind", "pillar", "hook", "caption", "hashtags", "script", "assets", "planned_date", "planned_time", "status", "campaign_id", "reel_id", "owner_id",
        "source_post_id", ...RESULTS, "notes"], required: ["title"], order: "planned_date IS NULL, planned_date, planned_time, id",
      enums: { kind: KINDS, status: STATUSES }, dates: ["planned_date"], numbers: ["campaign_id", "owner_id", "source_post_id", ...RESULTS], json: ["channels", "flags", "delivery"],
      filters: ["status", "kind", "campaign_id", "pillar", "reel_id", "owner_id"], search: ["title", "hook", "caption"], defaults: { status: "idea", kind: "text" },
      prepare(kit, row, before) {
        if (row.channels !== undefined && row.channels !== null) { const c = [...new Set(list(kit.parse(row.channels, null) ?? row.channels))];
          if (c.some((x) => !PLATFORMS.includes(x))) kit.fail(400, `Channels must be from: ${PLATFORMS.join(", ")}`); row.channels = JSON.stringify(c); }
        if (row.planned_time != null && !/^([01]\d|2[0-3]):[0-5]\d$/.test(row.planned_time)) kit.fail(400, "Time must look like 18:30");
        for (const f of RESULTS) if (row[f] != null && (row[f] < 0 || !Number.isInteger(row[f]))) kit.fail(400, `${f} must be a whole number`);
        if (row.reel_id != null && !/^[\w.-]{1,80}$/.test(row.reel_id)) kit.fail(400, "The reel id is the bot's run id (letters, numbers, dashes)");
        const m = { ...before, ...row }, from = before?.status ?? null;
        if (row.campaign_id != null && kit.sql.all("SELECT entity FROM mkt_campaigns WHERE id = ?", row.campaign_id)[0]?.entity !== m.entity) kit.fail(400, "That campaign belongs to the other entity or no longer exists");
        const edited = before && CONTENT.some((f) => f in row && (row[f] ?? null) !== (before[f] ?? null));
        if (edited && ["scheduled", "posted"].includes(from)) kit.fail(409, "This post is already on its way out, so its content can no longer change");
        if (row.status && row.status !== from && ["scheduled", "posted", "failed"].includes(row.status)) kit.fail(400, "Use Post now or Mark as posted: that status is set by the Desk");
        if (row.status && row.status !== from && from === "posted") kit.fail(409, "This post has already gone out");
        if (row.status && row.status !== from && from === "scheduled") { // pulling it back is fine while nothing has been handed to a connection
          if ((kit.parse(before.delivery, []) || []).some((d) => d.outbox_id || d.done)) kit.fail(409, "This post is already on its way out");
          row.delivery = null; }
        if (edited && from === "approved" && row.status === undefined) row.status = m.status = "draft"; // changed wording needs a fresh approval
        const flags = wording(kit, m.entity, m);
        row.flags = flags.length ? JSON.stringify(flags) : null;
        if (m.status === "approved" && from !== "approved") {
          if (kit.user.role !== "owner" && kit.user.role !== "manager") kit.fail(403, "Only an owner or a manager can approve a post");
          if (!String(m.caption || m.script || "").trim()) kit.fail(400, "Write the caption or the script before approving");
          if (!channelsOf(kit, m).length) kit.fail(400, "Choose at least one channel before approving");
          if (flags.length) kit.fail(400, `${flags.join("; ")}. Change the wording, then approve.`);
          row.approved_by = kit.user.id;
        }
        if (RESULTS.some((f) => row[f] != null)) row.results_at = kit.now();
        if (!before) row.origin = kit.user.role === "agent" ? "ai" : "person";
      },
      actions: {
        publish: (kit, post) => { sync(kit); const p = rawPost(kit, post.id);
          return decide(kit, { entity: p.entity, kind: "post.publish", title: `Post: ${p.title}`, text: [postText(p), p.script].filter(Boolean).join("\n"), body: postText(p).slice(0, 4000), payload: { post_id: p.id }, dedupe: `post.publish:${p.id}`, quiet_days: 0 },
            (k) => publishPost(k, p)); },
        posted(kit, post, body) { // someone posted it by hand on one channel (or on all of them)
          const p = rawPost(kit, post.id); if (p.status !== "scheduled") kit.fail(409, "Only a post that is ready to go out can be marked as posted");
          const delivery = (kit.parse(p.delivery, []) || []).map((d) => d.via === "manual" && (!body.platform || body.platform === d.platform) ? { ...d, done: true, by: kit.user.id } : d), all = delivery.every((d) => d.done);
          setPost(kit, p, { delivery: JSON.stringify(delivery), ...(all ? { status: "posted", posted_at: kit.now() } : {}) }, all ? "posted" : "sync");
          return { record: kit.get("posts", p.id) }; },
        draft: (kit, post, body) => ["idea", "draft"].includes(post.status) ? ask(kit, post, "content.draft", { note: body.note }) : kit.fail(409, "Move the post back to draft before asking for new wording"),
        repurpose(kit, post, body) { const to = list(body.channels).filter((c) => PLATFORMS.includes(c)); if (!to.length) kit.fail(400, "Choose the channels to rework it for");
          if (!String(post.caption || post.script || "").trim()) kit.fail(400, "There is nothing to rework yet: write the post first"); return ask(kit, post, "content.repurpose", { channels: to }); },
        reel: (kit, post, body) => decide(kit, makeProposal(kit, post.entity, { ...body, post_id: post.id }), makeReel),
        "reel-publish": (kit, post, body) => decide(kit, publishReelProposal(kit, post.entity, { ...body, post_id: post.id }), publishReel),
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
        kit.log("setting", "marketing", null, entity, before, conf(kit, entity), "marketing");
      }
      return kit.ok({ settings: kit.mine.map((e) => conf(kit, e)), platforms: PLATFORMS, kinds: KINDS, statuses: STATUSES, ai: kit.ai.on, reel: { make: REEL_MAKE, publish: REEL_PUBLISH, modes: REEL_MODES },
        connectors: Object.entries(kit.REGISTRY.CONNECTORS).filter(([k]) => ["github.dispatch", "social.post"].includes(k)).map(([kind, c]) => ({ kind, label: c.label })) });
    },
    /** POST { entity, week_start?, count? }: ask the AI for a week of ideas. They arrive as posts with the status "idea". */
    "marketing-plan": (kit, req) => {
      if (req.m !== "POST") kit.fail(405, "Not supported"); kit.canWrite(); noteAi(kit);
      const entity = kit.entityOf(req.body.entity), week = weekStart(kit, kit.isDate(req.body.week_start) ? req.body.week_start : kit.addDays(kit.today, 7));
      return kit.ok({ job: kit.ai.enqueue("content.plan", { entity, input: { week_start: week, count: Math.max(1, Math.min(14, +req.body.count || conf(kit, entity).posts_per_week || 5)) } }), week_start: week, ai: kit.ai.on }, 201);
    },
    /** POST { entity, text }: the wording check on its own, for the editor. */
    "marketing-check": (kit, req) => kit.ok({ flags: wording(kit, kit.entityOf(req.body.entity), { caption: String(req.body.text || ""), hashtags: String(req.body.hashtags || "") }) }),
    /** GET: reels on the calendar and what was sent to the bots. POST { entity, action: "make" | "publish", ... }: start a bot run without a post. */
    "marketing-reels": (kit, req) => {
      if (req.m === "GET") { sync(kit); const sc = kit.scope;
        return kit.ok({ posts: kit.sql.all(`SELECT * FROM mkt_posts WHERE kind = 'reel' AND entity IN (${marks(sc)}) ORDER BY COALESCE(planned_date, substr(created_at, 1, 10)) DESC, id DESC LIMIT 200`, ...sc).map((p) => ({ ...p, channels: channelsOf(kit, p), flags: kit.parse(p.flags, []) })),
          runs: kit.sql.all(`SELECT id, entity, title, payload, status, error, ref_id, created_at, sent_at FROM outbox WHERE kind = 'github.dispatch' AND area = 'marketing' AND entity IN (${marks(sc)}) ORDER BY id DESC LIMIT 60`, ...sc).map((o) => ({ ...o, payload: kit.parse(o.payload, {}) })),
          channels: kit.mine.map((e) => ({ entity: e, reel_channel: conf(kit, e).reel_channel })), workflows: { make: REEL_MAKE, publish: REEL_PUBLISH } }); }
      if (req.m !== "POST") kit.fail(405, "Not supported"); kit.canWrite();
      const entity = kit.entityOf(req.body.entity);
      return kit.ok(req.body.action === "publish" ? decide(kit, publishReelProposal(kit, entity, req.body), publishReel) : decide(kit, makeProposal(kit, entity, req.body), makeReel), 201);
    },
    /** The reels studio. GET: reels in progress and the latest topic ideas; GET /<id>: one reel's cards and storyboard.
     *  POST { card_id, action, args } presses a card's button; POST { action: "scout", entity, focus? } asks the bot for topics. */
    "marketing-studio": (kit, req) => {
      if (req.m === "GET") return kit.ok(req.id ? oneReel(kit, req.id) : { ...listReels(kit), channels: kit.mine.map((e) => ({ entity: e, reel_channel: conf(kit, e).reel_channel })) });
      if (req.m !== "POST") kit.fail(405, "Not supported"); kit.canWrite();
      const b = req.body || {};
      if (b.action === "scout") { const entity = kit.entityOf(b.entity), p = scoutPlan(reelChannel(kit, entity), b.focus);
        const run = (k) => ({ outbox: k.outbox.add("github.dispatch", { entity, title: `Reels bot: ${p.label}`, area: "marketing", payload: { workflow: p.workflow, inputs: p.inputs } }), label: p.label });
        return kit.ok(kit.can("owner", "manager") ? { done: run(kit) } : { proposal: kit.act({ entity, kind: "reel.step", title: `Reels bot: ${p.label}`, body: "Starts the reels bot's Scout. No credits.", payload: { scout: true, focus: b.focus || "" }, dedupe: `reel.scout:${entity}:${kit.today}` }), waiting: true }, 201); }
      if (kit.can("owner", "manager")) return kit.ok({ done: perform(kit, b.card_id, b.action, b.args) }, 201);
      return kit.ok({ proposal: kit.act(studioProposal(kit, b.card_id, b.action, b.args)), waiting: true }, 201);
    },
    /** GET ?post=<id>: the AI's work on one post (writing, reworking), newest first, so the screen can show it is busy. */
    "marketing-jobs": (kit, req) => {
      const post = rawPost(kit, req.q.post);
      return kit.ok({ ai: kit.ai.on, jobs: kit.sql.all("SELECT id, kind, status, error, result, attempts, created_at, done_at FROM ai_jobs WHERE ref_type = 'post' AND ref_id = ? AND entity = ? ORDER BY id DESC LIMIT 5", post.id, post.entity)
        .map((j) => ({ ...j, result: kit.parse(j.result, null) })) });
    },
    "marketing-report": (kit, req) => { noteAi(kit); sync(kit); return kit.ok(report(kit, req.q)); },
  },

  executable: {
    "post.publish": { label: "Publish a post", auto: false, run: (kit, p, pr) => publishPost(kit, rawPost(kit, p.post_id, pr.entity)) },
    "reel.make": { label: "Make a reel with the bot (spends voice credits)", auto: false, run: makeReel },
    "reel.publish": { label: "Publish a finished reel through the bot", auto: false, run: publishReel },
    "reel.step": { label: "A reels studio button (script, voice, pictures, publish)", auto: false, outward: true,
      run: (kit, p, pr) => p.scout ? { outbox: kit.outbox.add("github.dispatch", { entity: pr.entity, title: "Reels bot: find new topics", area: "marketing", payload: scoutPlan(reelChannel(kit, pr.entity), p.focus) }) }
        : perform(kit, p.card_id, p.action, p.args) },
    "content.plan.queue": { label: "Ask the AI for next week's post ideas", auto: true, run: (kit, p, pr) => ({ job: kit.ai.enqueue("content.plan", { entity: pr.entity, input: { week_start: p.week_start, count: p.count } }), week_start: p.week_start }) },
  },
  agents: AGENTS,
  ai: AI,
  connectors: {
    "github.dispatch": { label: "Reels bots (GitHub Actions)", about: "Starts the reel-making and reel-publishing runs of the bots in this repository", needs: ["GITHUB_DISPATCH_TOKEN", "GITHUB_REPO"] },
    "social.post": { label: "Social posting service", about: "Hands an approved post (text, pictures, channel) to the posting service that publishes it", needs: ["SOCIAL_POST_URL", "SOCIAL_POST_KEY"] },
  },

  tiles(kit) {
    const sc = kit.scope, sm = marks(sc), n = (s, ...a) => kit.sql.all(s, ...a)[0].n, week = weekStart(kit, kit.today);
    const ready = kit.sql.all(`SELECT delivery FROM mkt_posts WHERE status = 'scheduled' AND entity IN (${sm})`, ...sc).filter((p) => (kit.parse(p.delivery, []) || []).some((d) => d.via === "manual" && !d.done)).length;
    return [
      { label: "Posts this week", value: n(`SELECT COUNT(*) AS n FROM mkt_posts WHERE entity IN (${sm}) AND planned_date BETWEEN ? AND ?`, ...sc, week, kit.addDays(week, 6)), hint: "on the calendar", go: "#/marketing/Calendar" },
      { label: "Drafts to approve", value: n(`SELECT COUNT(*) AS n FROM mkt_posts WHERE entity IN (${sm}) AND status = 'draft'`, ...sc), hint: "written, waiting for a yes", go: "#/marketing/Posts", tone: "gold" },
      { label: "Ready to post by hand", value: ready, hint: "approved, copy and post", go: "#/marketing/Posts", tone: ready ? "red" : "" },
      { label: "Leads with a source", value: n(`SELECT COUNT(*) AS n FROM deals WHERE entity IN (${sm}) AND created_at >= ? AND (campaign_id IS NOT NULL OR reel_id IS NOT NULL OR source IS NOT NULL)`, ...sc, kit.addDays(kit.today, -30)), hint: "last 30 days", go: "#/marketing/Reports", tone: "green" },
    ];
  },
  search(kit, term, like) {
    return [...kit.sql.all(`SELECT id, title, status, entity FROM mkt_posts WHERE entity IN (${kit.marks}) AND (title LIKE ? OR hook LIKE ? OR caption LIKE ?) ORDER BY id DESC LIMIT 8`, ...kit.mine, like, like, like)
        .map((p) => ({ type: "Post", title: p.title, sub: p.status, entity: p.entity, go: `#/marketing/Posts?id=${p.id}` })),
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
    const b = post({ entity: "shortlist", title: "Sample: free zone or mainland in one picture", channels: ["linkedin"], kind: "carousel", pillar: "Setup nuances", campaign_id: c1.id, planned_date: kit.addDays(t, -4), planned_time: "09:00",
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
  hooks: { reels: (kit, body) => take(kit, body, conf) },
  exportTables: ["mkt_channels", "mkt_campaigns", "mkt_posts", "mkt_reels", "mkt_reel_cards"],
};
