import { test } from "node:test";
import assert from "node:assert/strict";
import { handleHook } from "../src/core.js";
import { world, days } from "./helper.mjs";

const monday = (iso) => { const d = new Date(iso + "T00:00:00Z"); return new Date(d - ((d.getUTCDay() + 6) % 7) * 864e5).toISOString().slice(0, 10); };
const draft = { title: "Sample post", channels: ["instagram"], kind: "image", pillar: "Setup nuances", hook: "Sample hook", caption: "Sample caption", hashtags: "#sample" };
const outboxOf = (w) => w.call(w.owner, "GET", "jobs").outbox;

test("fences: marketing is closed to other areas and to the other entity", () => {
  const { owner, call, person, refuses } = world();
  const p = call(owner, "POST", "posts", { entity: "atc", ...draft }).record;
  const hr = person("Hana", { areas: ["hr"] }), sl = person("Sam", { entities: ["shortlist"] });
  for (const path of ["posts", "campaigns", "channels", "marketing-report", "marketing-settings", "marketing-studio"]) refuses(403, () => call(hr, "GET", path));
  assert.equal(call(sl, "GET", "posts").posts.length, 0);
  refuses(404, () => call(sl, "GET", `posts/${p.id}`));
  refuses(403, () => call(sl, "POST", "posts", { entity: "atc", title: "x" }));
  refuses(403, () => call(sl, "POST", "channels", { entity: "shortlist", platform: "instagram" })); // channels are for owners and managers
  refuses(403, () => call(sl, "PUT", "marketing-settings", { entity: "shortlist", voice: "x" }));
  const camp = call(owner, "POST", "campaigns", { entity: "atc", name: "Sample ATC" }).record;
  refuses(400, () => call(owner, "POST", "posts", { entity: "shortlist", title: "x", campaign_id: camp.id })); // a campaign of the other entity
});

test("a post moves idea > draft > approved; only owners and managers approve; edits after approval need a fresh yes", () => {
  const { owner, call, person, refuses } = world();
  const sam = person("Sam"), p = call(sam, "POST", "posts", { entity: "shortlist", title: "Sample idea" }).record;
  assert.equal(p.status, "idea"); assert.equal(p.origin, "person"); assert.deepEqual(p.channels, []);
  refuses(400, () => call(owner, "PATCH", `posts/${p.id}`, { status: "approved" })); // nothing written yet
  call(sam, "PATCH", `posts/${p.id}`, { caption: "Sample caption", status: "draft" });
  refuses(400, () => call(owner, "PATCH", `posts/${p.id}`, { status: "approved" })); // no channel
  call(sam, "PATCH", `posts/${p.id}`, { channels: ["instagram", "linkedin"], planned_date: days(1), planned_time: "18:30" });
  refuses(403, () => call(sam, "PATCH", `posts/${p.id}`, { status: "approved" }));
  refuses(400, () => call(owner, "PATCH", `posts/${p.id}`, { status: "posted" })); // set by the Desk only
  refuses(400, () => call(sam, "PATCH", `posts/${p.id}`, { channels: ["myspace"] }));
  refuses(400, () => call(sam, "PATCH", `posts/${p.id}`, { planned_time: "25:00" }));
  const ok = call(owner, "PATCH", `posts/${p.id}`, { status: "approved" }).record;
  assert.equal(ok.status, "approved"); assert.equal(ok.approved_by, owner.id);
  assert.equal(call(sam, "PATCH", `posts/${p.id}`, { caption: "Sample caption, changed" }).record.status, "draft");
  assert.equal(call(sam, "PATCH", `posts/${p.id}`, { notes: "internal" }).record.status, "draft");
});

test("ATC wording: banned words are flagged and block approval and posting; owners can add words per entity", () => {
  const w = world(), { owner, call, refuses, sys } = w;
  const bad = call(owner, "POST", "posts", { entity: "atc", ...draft, caption: "We arrange trade financing and loans for importers.", hashtags: "#tradecapital" }).record;
  assert.match(bad.flags[0], /ATC wording/); assert.match(bad.flags[0], /financing/); assert.match(bad.flags[0], /loans/); assert.match(bad.flags[0], /capital/);
  refuses(400, () => call(owner, "PATCH", `posts/${bad.id}`, { status: "approved" }));
  refuses(400, () => call(owner, "POST", "posts", { entity: "atc", ...draft, script: "Working capital made simple.", status: "approved" }));
  const same = call(owner, "POST", "posts", { entity: "shortlist", ...draft, caption: "Minimum share capital explained." }).record; // the rule is ATC's only
  assert.deepEqual(same.flags, []);
  const fixed = call(owner, "PATCH", `posts/${bad.id}`, { caption: "We introduce verified importers to verified suppliers.", hashtags: "#trade" }).record;
  assert.deepEqual(fixed.flags, []); assert.equal(call(owner, "PATCH", `posts/${bad.id}`, { status: "approved" }).record.status, "approved");
  // a proposal to publish flagged wording is flagged by the kernel too and cannot run
  w.sql.run("UPDATE mkt_posts SET caption = 'Fast loans', status = 'approved' WHERE id = ?", bad.id);
  call(owner, "PUT", "settings", { entity: "*", key: "auto.post.publish", value: "auto" });
  const pr = sys().act({ entity: "atc", kind: "post.publish", title: "Post: Sample", text: "Fast loans", payload: { post_id: bad.id } });
  assert.equal(pr.status, "pending"); assert.match(pr.flags[0], /ATC wording/);
  refuses(400, () => call(owner, "POST", `proposals/${pr.id}/approve`));
  assert.equal(outboxOf(w).length, 0);
  call(owner, "PUT", "marketing-settings", { entity: "shortlist", banned_words: ["guaranteed", "cheapest"] });
  assert.match(call(owner, "POST", "posts", { entity: "shortlist", ...draft, caption: "Guaranteed approval" }).record.flags[0], /guaranteed/);
  assert.deepEqual(call(owner, "POST", "marketing-check", { entity: "atc", text: "A lending desk" }).flags.length, 1);
});

test("post.publish: waits for approval by default; channels without the Desk's connection are put up by hand and ticked off", () => {
  const w = world(), { owner, call, person, refuses, sys } = w;
  refuses(400, () => call(owner, "POST", "channels", { entity: "shortlist", platform: "linkedin", status: "connected" })); // no posting connection exists
  refuses(400, () => call(owner, "POST", "channels", { entity: "shortlist", platform: "linkedin", status: "manual", connector: "social.post" }));
  assert.equal(w.REGISTRY.CONNECTORS["social.post"], undefined);
  call(owner, "POST", "channels", { entity: "shortlist", platform: "linkedin", status: "manual", handle: "sample-page" });
  call(owner, "POST", "channels", { entity: "shortlist", platform: "instagram", status: "manual", handle: "sample-page" });
  refuses(409, () => call(owner, "POST", "channels", { entity: "shortlist", platform: "instagram" }));
  const camp = call(owner, "POST", "campaigns", { entity: "shortlist", name: "Sample Launch 2027" }).record;
  assert.equal(camp.code, "sample-launch-2027"); assert.match(camp.link, /^https:\/\/shortlist\.ae\/\?utm_source=social&utm_medium=social&utm_campaign=sample-launch-2027$/);
  const p = call(owner, "POST", "posts", { entity: "shortlist", ...draft, channels: ["linkedin", "instagram"], campaign_id: camp.id, planned_date: days(0), status: "approved" }).record;
  assert.equal(w.REGISTRY.EXEC["post.publish"].auto, false);
  const pr = sys().act({ entity: "shortlist", kind: "post.publish", title: `Post: ${p.title}`, payload: { post_id: p.id }, dedupe: `post.publish:${p.id}` });
  assert.equal(pr.status, "pending"); assert.equal(pr.area, "marketing");
  const done = call(owner, "POST", `proposals/${pr.id}/approve`).proposal;
  assert.equal(done.status, "executed"); assert.deepEqual(done.result.manual, ["linkedin", "instagram"]); assert.equal(done.result.queued, 0);
  assert.equal(outboxOf(w).length, 0); // the Desk never posts by itself
  let now = call(owner, "GET", `posts/${p.id}`).record;
  assert.equal(now.status, "scheduled"); assert.deepEqual(now.delivery.map((d) => [d.platform, d.via, d.done]), [["linkedin", "manual", false], ["instagram", "manual", false]]);
  refuses(409, () => call(owner, "PATCH", `posts/${p.id}`, { caption: "Too late" }));
  const sam = person("Sam");
  call(sam, "POST", `posts/${p.id}/posted`, { platform: "instagram" });
  assert.equal(call(owner, "GET", `posts/${p.id}`).record.status, "scheduled"); // linkedin is not up yet
  refuses(409, () => call(owner, "PATCH", `posts/${p.id}`, { status: "draft" })); // one channel already has it
  call(sam, "POST", `posts/${p.id}/posted`, { platform: "linkedin" });
  now = call(owner, "GET", `posts/${p.id}`).record;
  assert.equal(now.status, "posted"); assert.ok(now.posted_at);
  // an owner's click is the approval
  const q = call(owner, "POST", "posts", { entity: "shortlist", ...draft, channels: ["linkedin"], status: "approved" }).record;
  assert.deepEqual(call(owner, "POST", `posts/${q.id}/publish`).done.manual, ["linkedin"]);
});

test("post.publish: staff ask, an owner may let it run by itself in Autonomy, and a hand-posted post can be pulled back", () => {
  const w = world(), { owner, call, person, refuses } = w, sam = person("Sam");
  const p = call(owner, "POST", "posts", { entity: "shortlist", ...draft, status: "approved" }).record;
  const asked = call(sam, "POST", `posts/${p.id}/publish`);
  assert.equal(asked.waiting, true); assert.equal(asked.proposal.status, "pending"); assert.equal(call(owner, "GET", `posts/${p.id}`).record.status, "approved");
  refuses(403, () => call(sam, "POST", `proposals/${asked.proposal.id}/approve`));
  call(owner, "POST", `proposals/${asked.proposal.id}/approve`);
  const ready = call(owner, "GET", `posts/${p.id}`).record; // no channel record at all = post by hand
  assert.equal(ready.status, "scheduled"); assert.deepEqual(ready.delivery, [{ platform: "instagram", via: "manual", done: false }]);
  assert.equal(call(owner, "GET", "dashboard").sections.find((s) => s.id === "marketing").tiles.find((t) => t.label === "Ready to post by hand").value, 1);
  assert.equal(call(owner, "PATCH", `posts/${p.id}`, { status: "draft" }).record.status, "draft");
  refuses(409, () => call(owner, "POST", `posts/${p.id}/publish`)); // back to draft: approve first
  call(owner, "PUT", "settings", { entity: "*", key: "auto.post.publish", value: "auto" });
  call(owner, "PATCH", `posts/${p.id}`, { status: "approved" });
  const auto = call(sam, "POST", `posts/${p.id}/publish`);
  assert.equal(auto.proposal.status, "auto"); assert.equal(call(owner, "GET", `posts/${p.id}`).record.status, "scheduled");
  refuses(409, () => call(owner, "POST", `proposals/${auto.proposal.id}/undo`)); // undo must never delete the post
  assert.equal(call(sam, "POST", `posts/${p.id}/posted`, {}).record.status, "posted");
});

test("reels belong to the Studio: a reel post cannot be posted, drafted or made from the calendar, and is ticked off when the bot publishes it", () => {
  const w = world(), { owner, call, refuses, agents, sql } = w;
  assert.equal(w.REGISTRY.EXEC["reel.make"], undefined); assert.equal(w.REGISTRY.EXEC["reel.publish"], undefined); assert.equal(w.REGISTRY.EXEC["reel.step"].auto, false);
  assert.deepEqual(w.REGISTRY.CONNECTORS["github.dispatch"].needs, ["GITHUB_DISPATCH_TOKEN", "GITHUB_REPO"]);
  refuses(404, () => call(owner, "GET", "marketing-reels"));
  const p = call(owner, "POST", "posts", { entity: "shortlist", ...draft, kind: "reel", reel_id: "20270110", channels: ["instagram"], caption: "Sample", planned_date: days(-1), status: "approved" }).record;
  refuses(409, () => call(owner, "POST", `posts/${p.id}/publish`));
  refuses(405, () => call(owner, "POST", `posts/${p.id}/reel`, { mode: "full" }));
  refuses(409, () => call(owner, "POST", `posts/${p.id}/draft`, {}));
  agents("publisher");
  assert.equal(sql.all("SELECT COUNT(*) AS n FROM proposals WHERE kind = 'post.publish'")[0].n, 0); // the publisher leaves reels to the Studio
  refuses(400, () => call(owner, "PUT", "marketing-settings", { entity: "atc", reel_channel: "Not A Folder" }));
  // the bot reports the reel published: the linked calendar post is posted, with the links
  handleHook(sql, "reels", { channel: "shortlist", run_id: "20270199", inputs: { run_id: "20270110", when: "now" },
    events: [{ stage: "published", run_id: "20270199", base: "https://media.reva-works.com/reels/shortlist/20270199", reel: "20270110", results: [{ platform: "Instagram Reels", url: "https://instagram.com/p/x" }] }] }, w.opts);
  const now = call(owner, "GET", `posts/${p.id}`).record;
  assert.equal(now.status, "posted"); assert.equal(now.delivery[0].url, "https://instagram.com/p/x");
  // decision 150: WhatsApp Status has no API, so the published reel leaves one task to share it from a phone
  const wa = () => sql.all("SELECT title, notes FROM tasks WHERE title LIKE '%WhatsApp Status%'");
  assert.equal(wa().length, 1); assert.match(wa()[0].notes, /Share to WhatsApp Status/);
  handleHook(sql, "reels", { channel: "shortlist", run_id: "20270200", inputs: { run_id: "20270110", when: "now" },
    events: [{ stage: "published", run_id: "20270200", base: "https://media.reva-works.com/reels/shortlist/20270200", reel: "20270110", results: [{ platform: "Facebook Reels", url: "https://facebook.com/r/x" }] }] }, w.opts);
  assert.equal(wa().length, 1); // a later publishing run of the same reel does not ask again
});

test("an owner can empty Marketing to start afresh; settings, channels and campaigns with leads stay", () => {
  const w = world(), { owner, call, person, refuses, sql } = w, sam = person("Sam");
  call(owner, "PUT", "marketing-settings", { entity: "shortlist", posts_per_week: 2 });
  call(owner, "POST", "channels", { entity: "shortlist", platform: "instagram", handle: "@sample" });
  call(owner, "POST", "posts", { entity: "shortlist", ...draft });
  call(owner, "POST", "posts", { entity: "atc", ...draft });
  const keep = call(owner, "POST", "campaigns", { entity: "shortlist", name: "Sample with a lead" }).record;
  call(owner, "POST", "campaigns", { entity: "shortlist", name: "Sample without leads" });
  call(owner, "POST", "deals", { pipeline: "shortlist-sales", title: "Sample lead", campaign_id: keep.id });
  handleHook(sql, "reels", { channel: "shortlist", run_id: "5", inputs: {}, events: [{ stage: "topics", run_id: "5", base: "https://media.reva-works.com/reels/shortlist/5", topics: [{ title: "x" }] }] }, w.opts);
  refuses(403, () => call(sam, "POST", "marketing-reset", { confirm: "START AFRESH" }));
  refuses(400, () => call(owner, "POST", "marketing-reset", { entity: "shortlist", confirm: "yes" }));
  const r = call(owner, "POST", "marketing-reset", { entity: "shortlist", confirm: "START AFRESH" });
  assert.deepEqual([r.posts, r.cards, r.campaigns, r.campaigns_kept], [1, 1, 1, 1]);
  assert.equal(call(owner, "GET", "posts").posts.length, 1); // ATC's post is untouched
  assert.deepEqual(call(owner, "GET", "campaigns").campaigns.map((c) => c.name), ["Sample with a lead"]);
  assert.equal(call(owner, "GET", "marketing-studio").topics.length, 0);
  assert.equal(call(owner, "GET", "channels").channels.length, 1);
  assert.equal(call(owner, "GET", "marketing-settings").settings.find((s) => s.entity === "shortlist").posts_per_week, 2);
});

test("content.plan: a week of ideas arrives as idea posts in the entity's pillars, flagged where the wording is wrong", async () => {
  const { owner, call, ai, refuses, person } = world();
  call(owner, "PUT", "marketing-settings", { entity: "atc", pillars: "Corridors\nMarket notes", voice: "Modest and factual.", posts_per_week: 3 });
  const conf = call(owner, "GET", "marketing-settings").settings.find((s) => s.entity === "atc");
  assert.deepEqual(conf.pillars, ["Corridors", "Market notes"]); assert.equal(conf.posts_per_week, 3);
  refuses(403, () => call(person("Rae", { role: "readonly" }), "POST", "marketing-plan", { entity: "atc" }));
  const out = call(owner, "POST", "marketing-plan", { entity: "atc", week_start: "2027-03-03" });
  assert.equal(out.week_start, "2027-03-01");
  await ai((req) => {
    assert.match(req.system, /introducer only/); assert.match(req.system, /Modest and factual/); assert.match(req.system, /never write "financing"/);
    assert.match(req.content[0].text, /exactly 3 ideas/); assert.deepEqual(req.schema.properties.ideas.items.properties.pillar.enum, ["Corridors", "Market notes"]);
    return { ideas: [{ title: "Sample: Lagos to Dubai", pillar: "Corridors", kind: "text", channels: ["linkedin"], hook: "Sample hook", day: 1, why: "Sample reason" },
      { title: "Sample: bad idea", pillar: "Market notes", kind: "reel", channels: ["instagram", "nowhere"], hook: "Cheap loans for traders", day: 9, why: "Sample" }] };
  });
  const posts = call(owner, "GET", "posts", null, { entity: "atc" }).posts;
  assert.deepEqual(posts.map((p) => [p.status, p.origin, p.planned_date]), [["idea", "ai", "2027-03-01"], ["idea", "ai", "2027-03-07"]]);
  assert.deepEqual(posts[1].channels, ["instagram"]); assert.match(posts[1].flags[0], /loans/); assert.deepEqual(posts[0].flags, []);
  assert.equal(call(owner, "GET", "jobs").outbox.length, 0); // nothing goes out
});

test("content.draft and content.repurpose: the AI writes drafts; a person still approves", async () => {
  const { owner, call, ai, refuses } = world();
  const p = call(owner, "POST", "posts", { entity: "shortlist", title: "Sample: three costs", kind: "image", channels: ["instagram"], pillar: "Setup nuances" }).record;
  refuses(400, () => call(owner, "POST", `posts/${p.id}/repurpose`, { channels: ["linkedin"] })); // nothing to rework yet
  call(owner, "POST", `posts/${p.id}/draft`, { note: "Keep it short" });
  await ai((req) => { assert.match(req.system, /Shortlist/); assert.match(req.content[0].text, /Sample: three costs/); assert.match(req.content[0].text, /Keep it short/);
    return { hook: "Three costs nobody mentions.", caption: "Sample caption.", hashtags: ["dubai", "#setup"], script: "Sample line one.\nSample line two." }; });
  const d = call(owner, "GET", `posts/${p.id}`).record;
  assert.equal(d.status, "draft"); assert.equal(d.hashtags, "#dubai #setup"); assert.ok(!d.script); // only reels have a script, and reels are written in the Studio assert.equal(d.approved_by, null);
  refuses(400, () => call(owner, "POST", `posts/${p.id}/repurpose`, { channels: ["fax"] }));
  call(owner, "POST", `posts/${p.id}/repurpose`, { channels: ["linkedin", "whatsapp"] });
  await ai((req) => { assert.match(req.content[0].text, /linkedin, whatsapp/);
    return { versions: [{ channel: "linkedin", kind: "text", hook: "Sample", caption: "Longer sample.", hashtags: ["#uae"], script: "" }, { channel: "whatsapp", kind: "image", hook: "Sample", caption: "Short sample.", hashtags: [], script: "" }] }; });
  const made = call(owner, "GET", "posts").posts.filter((x) => x.source_post_id === p.id);
  assert.deepEqual(made.map((x) => [x.status, x.channels[0], x.origin, x.pillar]).sort(), [["draft", "linkedin", "ai", "Setup nuances"], ["draft", "whatsapp", "ai", "Setup nuances"]]);
  call(owner, "PATCH", `posts/${p.id}`, { status: "approved" });
  refuses(409, () => call(owner, "POST", `posts/${p.id}/draft`, {})); // approved wording is not rewritten behind anyone's back
});

test("content-planner: short weeks get an AI plan when the AI is on, a task when it is not", async () => {
  const on = world(), week = monday(days(7));
  on.call(on.owner, "PUT", "marketing-settings", { entity: "atc", posts_per_week: 0 });
  on.call(on.owner, "PUT", "marketing-settings", { entity: "shortlist", posts_per_week: 3 }); // also records that the AI is connected
  on.call(on.owner, "POST", "posts", { entity: "shortlist", title: "Sample planned", planned_date: week });
  assert.deepEqual(on.agents("content-planner").map((r) => [r.done, r.proposed, r.error]), [[1, 0, null]]);
  await on.ai((req) => { assert.match(req.content[0].text, /exactly 2 ideas/); return { ideas: [{ title: "Sample A", pillar: "Gulf magnet", kind: "image", channels: ["instagram"], hook: "Sample", day: 2, why: "Sample" },
    { title: "Sample B", pillar: "Culture facts", kind: "text", channels: ["linkedin"], hook: "Sample", day: 4, why: "Sample" }] }; });
  assert.equal(on.call(on.owner, "GET", "posts").posts.filter((p) => p.status === "idea" && p.origin === "ai").length, 2);
  assert.deepEqual(on.agents("content-planner").map((r) => [r.done, r.proposed, r.skipped]), [[0, 0, 0]]); // the week is full now
  const off = world({ aiOn: false });
  off.call(off.owner, "GET", "marketing-settings");
  assert.equal(off.agents("content-planner")[0].done, 2); // one task per entity
  const tasks = off.call(off.owner, "GET", "tasks").tasks;
  assert.equal(tasks.length, 2); assert.match(tasks[0].title, /Plan 5 more post\(s\) for the week of/);
  assert.equal(off.agents("content-planner")[0].skipped, 2); // raised once a week
});

test("publisher: approved posts that are due are proposed for posting, never posted by the agent", () => {
  const w = world(), { owner, call, agents } = w;
  const due = call(owner, "POST", "posts", { entity: "shortlist", ...draft, planned_date: days(0), status: "approved" }).record;
  call(owner, "POST", "posts", { entity: "shortlist", ...draft, title: "Sample later", planned_date: days(3), status: "approved" });
  call(owner, "POST", "posts", { entity: "shortlist", ...draft, title: "Sample draft", planned_date: days(-1), status: "draft" });
  assert.deepEqual(agents("publisher").map((r) => [r.proposed, r.done]), [[1, 0]]);
  const [pr] = call(owner, "GET", "proposals").proposals;
  assert.equal(pr.kind, "post.publish"); assert.equal(pr.payload.post_id, due.id); assert.match(pr.body, /Sample caption/);
  assert.equal(call(owner, "GET", `posts/${due.id}`).record.status, "approved"); assert.equal(outboxOf(w).length, 0);
  assert.equal(agents("publisher")[0].skipped, 1); // not raised twice
  call(owner, "POST", `proposals/${pr.id}/approve`);
  assert.equal(call(owner, "GET", `posts/${due.id}`).record.status, "scheduled");
});

test("performance: a weekly digest goes into the history once, and posts without results after 3 days get a task", () => {
  const { owner, call, agents, sql } = world();
  const old = call(owner, "POST", "posts", { entity: "shortlist", ...draft, title: "Sample old" }).record, fresh = call(owner, "POST", "posts", { entity: "shortlist", ...draft, title: "Sample fresh" }).record;
  sql.run("UPDATE mkt_posts SET status = 'posted', posted_at = ? WHERE id = ?", days(-4) + "T10:00:00.000Z", old.id);
  sql.run("UPDATE mkt_posts SET status = 'posted', posted_at = ? WHERE id = ?", days(-1) + "T10:00:00.000Z", fresh.id);
  assert.deepEqual(agents("performance").map((r) => [r.done, r.error]), [[1, null]]);
  const tasks = call(owner, "GET", "tasks").tasks;
  assert.equal(tasks.length, 1); assert.match(tasks[0].title, /Sample old/); assert.equal(tasks[0].ref_type, "post"); assert.equal(tasks[0].ref_id, old.id);
  const digests = () => call(owner, "GET", "events", null, { action: "digest" }).events;
  assert.equal(digests().length, 2); assert.equal(digests()[0].resource, "marketing"); assert.ok("posted" in digests()[0].after);
  const saved = call(owner, "PATCH", `posts/${old.id}`, { views: 1200, likes: 40, leads: 2 }).record; // results can be logged after posting
  assert.ok(saved.results_at); assert.equal(saved.status, "posted");
  agents("performance");
  assert.equal(digests().length, 2); assert.equal(call(owner, "GET", "tasks").tasks.length, 1);
});

test("attribution and reports: leads and won value per campaign, source and reel; cost per lead; best pillars", () => {
  const { owner, call, sql, refuses } = world();
  const camp = call(owner, "POST", "campaigns", { entity: "shortlist", name: "Sample spring", code: "Spring 27", budget: 1000, spent: 300.456 }).record;
  assert.equal(camp.code, "spring-27"); assert.equal(camp.spent, 300.46); assert.equal(camp.currency, "AED");
  refuses(409, () => call(owner, "POST", "campaigns", { entity: "shortlist", name: "Another", code: "spring-27" }));
  refuses(400, () => call(owner, "POST", "campaigns", { entity: "shortlist", name: "Bad", budget: -5 }));
  refuses(400, () => call(owner, "POST", "campaigns", { entity: "shortlist", name: "Bad", start_date: "2027-02-01", end_date: "2027-01-01" }));
  const other = call(owner, "POST", "campaigns", { entity: "shortlist", name: "Sample quiet", budget: 500 }).record;
  const post = call(owner, "POST", "posts", { entity: "shortlist", ...draft, kind: "reel", pillar: "Gulf magnet", campaign_id: camp.id, reel_id: "sample-reel-7" }).record;
  sql.run("UPDATE mkt_posts SET status = 'posted', posted_at = ?, views = 900, likes = 30 WHERE id = ?", days(-2) + "T10:00:00.000Z", post.id);
  const deal = (b) => call(owner, "POST", "deals", { pipeline: "shortlist-sales", ...b }).deal;
  const a = deal({ title: "Sample A", source: "instagram", campaign_id: camp.id, value: 5000 });
  const b = deal({ title: "Sample B", source: "spring-27", value: 2000 }); // the tracking code as source links the campaign
  const c = deal({ title: "Sample C", source: "instagram", reel_id: "sample-reel-7", value: 1500 }); // a lead from a reel inherits its pillar and campaign
  deal({ title: "Sample D" });
  assert.equal(call(owner, "GET", `deals/${b.id}`).deal.campaign_id, camp.id);
  assert.equal(call(owner, "GET", `deals/${c.id}`).deal.pillar, "Gulf magnet"); assert.equal(call(owner, "GET", `deals/${c.id}`).deal.campaign_id, camp.id);
  call(owner, "POST", `deals/${a.id}/move`, { stage: "Paid" }); call(owner, "POST", `deals/${c.id}/move`, { stage: "Lost", lost_reason: "Sample" });
  call(owner, "POST", "deals", { pipeline: "atc", title: "Sample ATC", source: "linkedin" });
  const r = call(owner, "GET", "marketing-report", null, { entity: "shortlist" });
  assert.deepEqual(r.by_campaign.map((x) => [x.name, x.leads, x.won, x.won_value, x.cost_per_lead, x.posts, x.views]), [["Sample quiet", 0, 0, 0, null, 0, 0], ["Sample spring", 3, 1, 5000, 100.15, 1, 900]]);
  assert.equal(r.by_campaign.find((x) => x.id === other.id).cost_is_budget, true);
  assert.deepEqual(r.by_source.map((x) => [x.source, x.leads, x.won, x.won_value]), [["instagram", 2, 1, 5000], ["spring-27", 1, 0, 0], ["(not recorded)", 1, 0, 0]]);
  assert.deepEqual(r.by_reel.map((x) => [x.reel_id, x.title, x.leads]), [["sample-reel-7", "Sample post", 1]]);
  assert.deepEqual(r.totals, { leads: 4, won: 1, won_value: 5000, posted: 1, spent: 300.46, cost_per_lead: 100.15 });
  assert.deepEqual(r.pillars.map((x) => [x.pillar, x.posts, x.avg_views, x.leads]), [["Gulf magnet", 1, 900, 1]]);
  assert.equal(r.posts_per_week.reduce((n, x) => n + x.posted, 0), 1); assert.equal(r.posts_per_week.length, 9);
  assert.equal(call(owner, "GET", "marketing-report").totals.leads, 5); // both entities
  refuses(409, () => call(owner, "DELETE", `campaigns/${camp.id}`)); // leads are linked
  call(owner, "DELETE", `campaigns/${other.id}`);
});

test("seed, tiles, search and export", () => {
  const { owner, call } = world();
  call(owner, "POST", "seed");
  const posts = call(owner, "GET", "posts").posts;
  assert.ok(posts.length >= 6); assert.ok(posts.every((p) => p.title.startsWith("Sample")));
  assert.ok(posts.some((p) => p.entity === "atc" && p.flags.length)); assert.ok(posts.some((p) => p.status === "posted" && p.views));
  assert.ok(call(owner, "GET", "channels").channels.every((c) => c.handle.startsWith("sample-") && c.status === "manual"));
  assert.equal(call(owner, "GET", "campaigns").campaigns.length, 2);
  const tiles = call(owner, "GET", "dashboard").sections.find((s) => s.id === "marketing").tiles;
  assert.deepEqual(tiles.map((t) => t.label), ["Posts this week", "Drafts to approve", "Ready to post by hand", "Leads with a source"]);
  assert.equal(tiles[1].value, 3);
  assert.equal(call(owner, "GET", "dashboard", null, { entity: "atc" }).sections.find((s) => s.id === "marketing").tiles[1].value, 2);
  const found = call(owner, "GET", "search", null, { q: "golden visa" }).results;
  assert.ok(found.some((x) => x.type === "Post" && x.go.startsWith("#/marketing/Studio?post=")));
  assert.ok(call(owner, "GET", "search", null, { q: "sample-freezone" }).results.some((x) => x.type === "Campaign"));
  const ex = call(owner, "GET", "export");
  assert.ok(ex.mkt_posts.length && ex.mkt_campaigns.length && ex.mkt_channels.length);
  assert.ok(call(owner, "GET", "marketing-report").by_reel.some((x) => x.reel_id === "sample-reel-001"));
});

test("Facebook and Instagram go out through the workflow (decision 149): orders handed out once, results tick each channel off, a retry keeps what went out", () => {
  const w = world(), { owner, call, person, refuses } = w, hook = (body) => handleHook(w.sql, "posts", { channel: "shortlist", ...body }, w.opts).data;
  refuses(400, () => call(owner, "POST", "channels", { entity: "shortlist", platform: "linkedin", status: "connected", connector: "meta.post" })); // Meta platforms only
  refuses(400, () => call(owner, "POST", "channels", { entity: "atc", platform: "facebook", status: "connected", connector: "meta.post" })); // ATC has no bot channel
  for (const platform of ["facebook", "instagram"]) call(owner, "POST", "channels", { entity: "shortlist", platform, status: "connected", connector: "meta.post" });
  call(owner, "POST", "channels", { entity: "shortlist", platform: "linkedin", status: "manual" });
  let p = call(owner, "POST", "posts", { entity: "shortlist", ...draft, channels: ["facebook", "instagram", "linkedin"], status: "approved" }).record;
  refuses(400, () => call(owner, "POST", `posts/${p.id}/publish`)); // Instagram needs a picture
  call(owner, "PATCH", `posts/${p.id}`, { assets: "https://media.reva-works.com/library/shortlist/sample.jpg" });
  call(owner, "PATCH", `posts/${p.id}`, { status: "approved" });
  const r = call(owner, "POST", `posts/${p.id}/publish`).done;
  assert.deepEqual([r.bot, r.manual], [["facebook", "instagram"], ["linkedin"]]);
  const runs = outboxOf(w).filter((o) => o.kind === "github.dispatch");
  assert.equal(runs.length, 1); assert.deepEqual(runs[0].payload, { workflow: "social-post.yml", inputs: { channel: "shortlist" } });
  const { posts, slides } = hook({ op: "orders" });
  assert.equal(slides.length, 0); assert.deepEqual(posts.map((x) => x.platform), ["facebook", "instagram"]);
  assert.deepEqual(posts[0].images, ["https://media.reva-works.com/library/shortlist/sample.jpg"]); assert.equal(posts[0].text, "Sample hook\n\nSample caption\n\n#sample");
  assert.equal(hook({ op: "orders" }).posts.length, 0); // handed out once
  refuses(409, () => call(owner, "PATCH", `posts/${p.id}`, { status: "draft" })); // the bot has it
  call(person("Sam"), "POST", `posts/${p.id}/posted`, { platform: "linkedin" }); // put up by hand
  hook({ op: "posted", post_id: p.id, platform: "facebook", url: "https://www.facebook.com/sample", id: "1" });
  hook({ op: "post_failed", post_id: p.id, platform: "instagram", error: "Sample: the picture is too small" });
  p = call(owner, "GET", `posts/${p.id}`).record;
  assert.equal(p.status, "failed"); assert.match(p.fail_reason, /instagram: Sample/);
  assert.deepEqual(call(owner, "POST", `posts/${p.id}/publish`).done.bot, ["instagram"]); // try again: only what has not gone out
  assert.deepEqual(hook({ op: "orders" }).posts.map((x) => x.platform), ["instagram"]);
  hook({ op: "posted", post_id: p.id, platform: "instagram", url: "https://www.instagram.com/p/sample" });
  p = call(owner, "GET", `posts/${p.id}`).record;
  assert.equal(p.status, "posted"); assert.deepEqual(p.delivery.map((d) => [d.platform, d.via, d.done]), [["facebook", "meta", true], ["instagram", "meta", true], ["linkedin", "manual", true]]);
  assert.equal(p.delivery[0].url, "https://www.facebook.com/sample");
  assert.ok(handleHook(w.sql, "posts", { channel: "nope", op: "orders" }, w.opts).data.ignored);
});

test("carousel slides (decision 149): typed or written by the AI, made by the workflow, then they are the post's pictures", async () => {
  const w = world(), { owner, call, refuses, ai } = w, hook = (body) => handleHook(w.sql, "posts", { channel: "shortlist", ...body }, w.opts).data;
  call(owner, "POST", "channels", { entity: "shortlist", platform: "instagram", status: "connected", connector: "meta.post" });
  let p = call(owner, "POST", "posts", { entity: "shortlist", ...draft, kind: "carousel", slides: "Three costs nobody mentions\n\nThe licence\nRenewed every year.\nPhoto: Dubai free zone office\n\nThe visa\nPer person." }).record;
  assert.deepEqual(p.slides.map((x) => [x.headline, x.body, x.photo]), [["Three costs nobody mentions", "", ""], ["The licence", "Renewed every year.", "Dubai free zone office"], ["The visa", "Per person.", ""]]);
  refuses(400, () => call(owner, "PATCH", `posts/${p.id}`, { status: "approved" })); // decision 164: no approval before the slides are made
  w.sql.run("UPDATE mkt_posts SET status = 'approved' WHERE id = ?", p.id); // one approved that way before the rule
  refuses(400, () => call(owner, "POST", `posts/${p.id}/publish`)); // no slides made yet
  assert.equal(call(owner, "POST", `posts/${p.id}/slides`).queued, 3); // Make the slides works on it again...
  assert.equal(call(owner, "GET", `posts/${p.id}`).record.status, "draft"); // ...and it needs approving again once they are made
  const { slides } = hook({ op: "orders" });
  assert.equal(slides.length, 1); assert.equal(slides[0].slides[1].photo, "Dubai free zone office");
  assert.equal(hook({ op: "orders" }).slides.length, 0);
  assert.throws(() => hook({ op: "slides", post_id: p.id, assets: ["https://example.com/a.jpg", "https://example.com/b.jpg"] })); // only our own R2 files
  const urls = [1, 2, 3].map((i) => `https://media.reva-works.com/posts/shortlist/${p.id}/slide-${i}.jpg`);
  hook({ op: "slides", post_id: p.id, assets: urls });
  p = call(owner, "GET", `posts/${p.id}`).record;
  assert.equal(p.slides_state, "ready"); assert.equal(p.assets, urls.join("\n")); assert.equal(p.status, "draft");
  call(owner, "PATCH", `posts/${p.id}`, { status: "approved" });
  assert.deepEqual(call(owner, "POST", `posts/${p.id}/publish`).done.bot, ["instagram"]);
  assert.deepEqual(hook({ op: "orders" }).posts[0].images, urls);
  // the AI writes a carousel's slides with its words
  const q = call(owner, "POST", "posts", { entity: "shortlist", title: "Sample: four visas", kind: "carousel", channels: ["instagram"] }).record;
  call(owner, "POST", `posts/${q.id}/draft`, {});
  await ai((req) => { assert.ok(req.schema.required.includes("slides"));
    return { hook: "Four visas.", caption: "Sample.", hashtags: [], script: "", slides: [{ headline: "Four visas", body: "", photo_words: "" }, { headline: "Golden", body: "Ten years.", photo_words: "Dubai skyline" }] }; });
  assert.deepEqual(call(owner, "GET", `posts/${q.id}`).record.slides.map((x) => x.photo), ["", "Dubai skyline"]);
});


test("slide pictures (decision 152): the workflow reports what each slide got; AI pictures only on an owner's or manager's say, slide by slide, never re-spent by themselves", () => {
  const w = world(), { owner, call, refuses, person } = w, hook = (body) => handleHook(w.sql, "posts", { channel: "shortlist", ...body }, w.opts).data;
  let p = call(owner, "POST", "posts", { entity: "shortlist", ...draft, kind: "carousel", slides: "Why the Gulf\nPhoto: Dubai skyline\n\nThe paperwork\nOne form.\nPhoto: paperwork stack\n\nSave this\nThree steps." }).record;
  call(owner, "POST", `posts/${p.id}/slides`);
  assert.deepEqual(hook({ op: "orders" }).slides[0].ai, []);
  const urls = [1, 2, 3].map((i) => `https://media.reva-works.com/posts/shortlist/${p.id}/slide-${i}.jpg`);
  hook({ op: "slides", post_id: p.id, assets: urls, report: [{ n: 1, source: "lib-2", want: "Dubai skyline" }, { n: 2, source: "text", want: "paperwork stack" }, { n: 3, source: "web-9" }, { n: 9, source: "lib-1" }] });
  p = call(owner, "GET", `posts/${p.id}`).record;
  assert.deepEqual(p.slides_report.map((r) => [r.n, r.source]), [[1, "lib-2"], [2, "text"], [3, "text"]]); // only Library ids, AI or text; slide numbers in range
  refuses(400, () => call(owner, "POST", `posts/${p.id}/slides`, { ai: [2] })); // the credits must be confirmed
  refuses(400, () => call(owner, "POST", `posts/${p.id}/slides`, { ai: [7], credits_ok: true })); // no such slide
  refuses(403, () => call(person("Sam"), "POST", `posts/${p.id}/slides`, { ai: [2], credits_ok: true })); // owners and managers only
  const r = call(owner, "POST", `posts/${p.id}/slides`, { ai: [2, 2], credits_ok: true });
  assert.equal(r.ai, 1); assert.equal(r.credits, 330);
  refuses(409, () => call(owner, "POST", `posts/${p.id}/slides`)); // already being made
  assert.deepEqual(hook({ op: "orders" }).slides[0].ai, [2]);
  hook({ op: "slides", post_id: p.id, assets: urls, report: [{ n: 1, source: "lib-2" }, { n: 2, source: "ai", id: "0123456789ab" }, { n: 3, source: "text" }] });
  p = call(owner, "GET", `posts/${p.id}`).record;
  assert.equal(p.slides[1].photo, "ai:0123456789ab"); // a remake reuses the paid picture, free
  assert.equal(p.slides_ai, null);
  call(owner, "POST", `posts/${p.id}/slides`, { ai: [3], credits_ok: true });
  hook({ op: "orders" }); hook({ op: "slides_failed", post_id: p.id, error: "Sample failure" });
  p = call(owner, "GET", `posts/${p.id}`).record;
  assert.equal(p.slides_state, "failed"); assert.equal(p.slides_ai, null); // a failed run is not paid for again by itself
  call(owner, "POST", `posts/${p.id}/slides`);
  assert.deepEqual(hook({ op: "orders" }).slides[0].ai, []);
});

test("a post already going out by hand can still be sent through the Desk once Facebook/Instagram are connected (owner, 10 Dec)", () => {
  const w = world(), { owner, call, refuses, person } = w, hook = (body) => handleHook(w.sql, "posts", { channel: "shortlist", ...body }, w.opts).data;
  let p = call(owner, "POST", "posts", { entity: "shortlist", ...draft, channels: ["facebook", "linkedin"], status: "approved", assets: "https://media.reva-works.com/library/shortlist/sample.jpg" }).record;
  assert.deepEqual(call(owner, "POST", `posts/${p.id}/publish`).done.manual, ["facebook", "linkedin"]); // nothing connected yet: all by hand
  refuses(400, () => call(owner, "POST", `posts/${p.id}/reroute`)); // still not connected
  call(owner, "POST", "channels", { entity: "shortlist", platform: "facebook", status: "connected", connector: "meta.post" });
  refuses(403, () => call(person("Sam"), "POST", `posts/${p.id}/reroute`));
  assert.deepEqual(call(owner, "POST", `posts/${p.id}/reroute`).bot, ["facebook"]);
  p = call(owner, "GET", `posts/${p.id}`).record;
  assert.deepEqual(p.delivery.map((d) => [d.platform, d.via]), [["facebook", "meta"], ["linkedin", "manual"]]);
  assert.deepEqual(hook({ op: "orders" }).posts.map((x) => x.platform), ["facebook"]);
});

test("New post (decision 162): a steering comment gives fresh undated ideas; removed ideas are not suggested again", async () => {
  const { owner, call, ai } = world();
  call(owner, "PUT", "marketing-settings", { entity: "atc", pillars: "Corridors\nMarket notes" });
  const gone = call(owner, "POST", "posts", { entity: "atc", title: "Sample: removed idea", status: "idea" }).record;
  call(owner, "DELETE", `posts/${gone.id}`);
  const out = call(owner, "POST", "marketing-plan", { entity: "atc", ideas: true, focus: "Sample steer: verification", kind: "carousel", count: 2 });
  assert.equal(out.week_start, null);
  await ai((req) => {
    assert.match(req.content[0].text, /exactly 2 ideas/); assert.match(req.content[0].text, /The team's steer: Sample steer: verification/);
    assert.match(req.content[0].text, /removed[\s\S]*Sample: removed idea/); assert.match(req.system, /fresh post ideas/);
    assert.deepEqual(req.schema.properties.ideas.items.properties.kind.enum, ["carousel"]);
    return { ideas: [{ title: "Sample: idea one", pillar: "Corridors", kind: "carousel", channels: ["linkedin"], hook: "Sample hook", day: 3, why: "Sample reason" }] };
  });
  const p = call(owner, "GET", "posts", null, { entity: "atc" }).posts.find((x) => x.title === "Sample: idea one");
  assert.deepEqual([p.status, p.planned_date, p.kind], ["idea", null, "carousel"]); assert.match(p.notes, /Steer: Sample steer/);
  assert.equal(call(owner, "POST", "marketing-plan", { entity: "atc", ideas: true, kind: "reel" }).week_start, null); // reels come from the Studio: kind ignored
});
