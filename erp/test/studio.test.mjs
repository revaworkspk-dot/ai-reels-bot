// Marketing > Studio: the reels bot's cards come in through /hooks/reels and every button starts the same bot run as in Discord.
import test from "node:test";
import assert from "node:assert/strict";
import { world } from "./helper.mjs";
import { handleHook } from "../src/core.js";
import { verifyGithubToken, _resetKeys } from "../src/oidc.js";
import { atLabel } from "../src/modules/marketing-studio.js";

const B = "https://media.reva-works.com/reels/shortlist/";
const setup = () => { const w = world(); const hook = (body) => handleHook(w.sql, "reels", body, w.opts).data;
  const outbox = () => w.sql.all("SELECT * FROM outbox ORDER BY id DESC LIMIT 1").map((o) => ({ ...JSON.parse(o.payload), status: o.status }))[0];
  return { ...w, hook, outbox }; };
const ev = (stage, run, data = {}) => ({ stage, run_id: String(run), base: B + run, at: "2026-12-09T10:00:00Z", ...data });

test("cards from the bot become one reel per topic, and each button starts the same run as Discord", () => {
  const { owner, call, hook, outbox } = setup();
  assert.equal(hook({ channel: "shortlist", run_id: "100", inputs: { mode: "scout", channel: "shortlist" }, events: [ev("topics", 100, { topics: [{ title: "Free zones" }, { title: "Golden visa" }] })] }).taken, 1);
  let s = call(owner, "GET", "marketing-studio");
  assert.equal(s.topics.length, 1); assert.equal(s.reels.length, 0);
  const topics = s.topics[0];
  call(owner, "POST", "marketing-studio", { card_id: topics.id, action: "pick", args: { i: 1 } });
  assert.deepEqual(outbox(), { workflow: "make-reel.yml", inputs: { mode: "script", scout_url: B + "100/scout.json", pick: "1", channel: "shortlist" }, status: "queued" });

  // the script run, started by that pick
  hook({ channel: "shortlist", run_id: "101", inputs: { mode: "script", scout_url: B + "100/scout.json", pick: "1" }, events: [ev("script", 101, { title: "Golden visa", narration: "[curious] Did you know..." })] });
  s = call(owner, "GET", "marketing-studio");
  assert.equal(s.reels.length, 1); assert.equal(s.reels[0].stage, "script"); assert.equal(s.reels[0].title, "Golden visa");
  assert.ok(s.topics[0].acted.some((a) => a.what === "pick:1"));
  const reelId = s.reels[0].id; let r = call(owner, "GET", `marketing-studio/${reelId}`);
  const script = r.cards.at(-1);
  const done = call(owner, "POST", "marketing-studio", { card_id: script.id, action: "approve" }).done;
  assert.match(done.note, /800/);
  assert.deepEqual(outbox().inputs, { mode: "voice", script_url: B + "101/script.json", channel: "shortlist" });
  assert.throws(() => call(owner, "POST", "marketing-studio", { card_id: script.id, action: "approve" }), /moved on/); // pressed once only

  // voice preview, then voice good on a storyboard channel
  hook({ channel: "shortlist", run_id: "102", inputs: { mode: "voice", script_url: B + "101/script.json" }, events: [ev("voice", 102, { title: "Golden visa", audio: "voice_mix.mp3", storyboard: true })] });
  r = call(owner, "GET", `marketing-studio/${reelId}`);
  assert.equal(r.cards.length, 2); assert.equal(r.cards[0].state, "done"); assert.equal(r.reel.stage, "voice");
  const voice = r.cards.at(-1);
  call(owner, "POST", "marketing-studio", { card_id: voice.id, action: "retake", args: { style: "energy", music: "keep" } });
  assert.deepEqual(outbox().inputs, { mode: "voice", script_url: B + "102/script.json", voice_style: "energy", music_run: "102", prev_voice_run: "102", channel: "shortlist" });

  // the retake (103) carries prev = 102; "use the previous take" goes back to 102
  hook({ channel: "shortlist", run_id: "103", inputs: { mode: "voice", script_url: B + "102/script.json", prev_voice_run: "102" }, events: [ev("voice", 103, { audio: "voice_mix.mp3", prev: "102", storyboard: true })] });
  r = call(owner, "GET", `marketing-studio/${reelId}`);
  call(owner, "POST", "marketing-studio", { card_id: r.cards.at(-1).id, action: "voice-ok", args: { prev: true } });
  assert.deepEqual(outbox().inputs, { mode: "full", script_url: B + "102/script.json", voice_run: "102", board: "make", channel: "shortlist" });

  // storyboard: post, a change to one shot, render
  hook({ channel: "shortlist", run_id: "104", inputs: { mode: "full", script_url: B + "102/script.json", voice_run: "102", board: "make" },
    events: [ev("storyboard", 104, { board: "104", kind: "post", shots: [{ i: 0, n: 1, still: "board/shot00.png", type: "cover", cover: true }, { i: 3, n: 2, still: "board/shot03.png", type: "image", note: "Looks off" }] })] });
  r = call(owner, "GET", `marketing-studio/${reelId}`);
  assert.equal(r.board.shots.length, 2); assert.equal(r.board.shots[1].still, B + "104/board/shot03.png");
  call(owner, "POST", "marketing-studio", { card_id: r.board.card_id, action: "shot", args: { i: 3, n: 2, do: "comment", text: "a document graphic;\nstamp Granted" } });
  assert.deepEqual(outbox().inputs, { mode: "full", resume_run_id: "104", board: "shot:3:comment", feedback: "a document graphic stamp Granted", channel: "shortlist" });
  assert.throws(() => call(owner, "POST", "marketing-studio", { card_id: r.board.card_id, action: "shot", args: { i: 3, do: "photo" } }), /search words/);
  hook({ channel: "shortlist", run_id: "105", inputs: { mode: "full", resume_run_id: "104", board: "shot:3:comment" },
    events: [ev("storyboard", 105, { board: "104", kind: "update", shots: [{ i: 3, n: 2, still: "board/shot03.png", changed: "new picture" }] })] });
  r = call(owner, "GET", `marketing-studio/${reelId}`);
  assert.equal(r.board.shots[1].still, B + "105/board/shot03.png"); assert.equal(r.board.shots[1].changed, "new picture"); assert.equal(r.board.shots[0].still, B + "104/board/shot00.png");
  call(owner, "POST", "marketing-studio", { card_id: r.board.card_id, action: "render" });
  assert.deepEqual(outbox().inputs, { mode: "full", resume_run_id: "104", board: "render", channel: "shortlist" });

  // the video, its caption, publishing at a slot, the publish result
  hook({ channel: "shortlist", run_id: "106", inputs: { mode: "full", resume_run_id: "104", board: "render" }, events: [
    ev("reel", 106, { title: "Golden visa", video: "reel.mp4", covers: ["a", "b"], slots: { uae_evening: "UAE evening" } }), ev("caption", 106, { text: "Caption #sample" })] });
  r = call(owner, "GET", `marketing-studio/${reelId}`);
  assert.equal(r.reel.stage, "reel"); assert.equal(r.reel.reel_run, "106");
  const reel = r.cards.find((c) => c.stage === "reel");
  call(owner, "POST", "marketing-studio", { card_id: reel.id, action: "cover", args: { c: "b" } });
  assert.deepEqual(outbox(), { workflow: "set-cover.yml", inputs: { run_id: "106", choice: "b", channel: "shortlist" }, status: "queued" });
  assert.throws(() => call(owner, "POST", "marketing-studio", { card_id: reel.id, action: "publish", args: { when: "us_prime" } }), /posting slots/);
  call(owner, "POST", "marketing-studio", { card_id: reel.id, action: "publish", args: { when: "uae_evening" } });
  assert.deepEqual(outbox(), { workflow: "publish.yml", inputs: { run_id: "106", when: "uae_evening", channel: "shortlist" }, status: "queued" });
  // decision 210: an exact time, 10 minutes to 365 days ahead; a scheduled card can be moved or cancelled
  const soon = Math.round(Date.now() / 1000) + 86400;
  assert.throws(() => call(owner, "POST", "marketing-studio", { card_id: reel.id, action: "publish", args: { when: `at:${soon - 86400}` } }), /10 minutes/);
  assert.throws(() => call(owner, "POST", "marketing-studio", { card_id: reel.id, action: "publish", args: { when: `at:${soon + 366 * 86400}` } }), /365 days/);
  call(owner, "POST", "marketing-studio", { card_id: reel.id, action: "publish", args: { when: `at:${soon}` } });
  assert.deepEqual(outbox(), { workflow: "publish.yml", inputs: { run_id: "106", when: `at:${soon}`, channel: "shortlist" }, status: "queued" });
  hook({ channel: "shortlist", run_id: "901", inputs: { run_id: "106", when: `at:${soon}` }, events: [ev("scheduled", 901, { reel: "106", title: "Golden visa", publish_at: soon, at_label: "Sat 12 Dec 2026, 2 PM Dubai · 3 PM PK" })] });
  const booked = call(owner, "GET", `marketing-studio/${reelId}`).cards.find((c) => c.stage === "scheduled");
  assert.equal(booked.data.at_label, "Sat 12 Dec 2026, 2 PM Dubai · 3 PM PK");
  call(owner, "POST", "marketing-studio", { card_id: booked.id, action: "publish", args: { when: `at:${soon + 3600}` } });
  assert.deepEqual(outbox().inputs, { run_id: "106", when: `at:${soon + 3600}`, channel: "shortlist" });
  hook({ channel: "shortlist", run_id: "902", inputs: { run_id: "106", when: "cancel" }, events: [ev("scheduled", 902, { reel: "106", title: "Golden visa", cancelled: true })] });
  const sched = call(owner, "GET", `marketing-studio/${reelId}`).cards.filter((c) => c.stage === "scheduled");
  assert.deepEqual(sched.map((c) => c.state), ["done", "open"]);
  assert.throws(() => call(owner, "POST", "marketing-studio", { card_id: sched[1].id, action: "unschedule" }), /Nothing booked/);
  call(owner, "POST", "marketing-studio", { card_id: booked.id, action: "unschedule" });
  assert.deepEqual(outbox().inputs, { run_id: "106", when: "cancel", channel: "shortlist" });
  assert.match(atLabel(1773505800), /^Sat 14 Mar 2026, 8:30 PM Dubai \/ 9:30 PM PK$/);
  hook({ channel: "shortlist", run_id: "900", inputs: { run_id: "106", when: "now" }, events: [ev("published", 900, { reel: "106", results: [{ platform: "Instagram Reels", url: "https://instagram.com/p/x" }] })] });
  r = call(owner, "GET", `marketing-studio/${reelId}`);
  assert.equal(r.reel.status, "published"); assert.equal(r.reel.stage, "reel"); assert.equal(r.cards.at(-1).stage, "published");
  assert.equal(call(owner, "GET", "marketing-studio").reels.length, 1);
});

test("someone who is not an owner or manager files a reel step for approval; errors can be retried with their saved settings", () => {
  const { owner, call, person, hook, outbox } = setup();
  hook({ channel: "shortlist", run_id: "200", inputs: { mode: "script", topic: "VAT" }, events: [ev("script", 200, { title: "VAT" })] });
  const sam = person("Sam", { areas: "marketing" });
  const reel = call(owner, "GET", "marketing-studio").reels[0], card = call(owner, "GET", `marketing-studio/${reel.id}`).cards[0];
  const asked = call(sam, "POST", "marketing-studio", { card_id: card.id, action: "approve" });
  assert.equal(asked.waiting, true); assert.equal(asked.proposal.kind, "reel.step"); assert.equal(outbox(), undefined);
  call(owner, "POST", `proposals/${asked.proposal.id}/approve`);
  assert.equal(outbox().inputs.mode, "voice");
  // a failed run carries its inputs, so Retry starts it again on the latest code
  hook({ channel: "shortlist", run_id: "201", workflow: "Make reel", inputs: { mode: "voice", script_url: B + "200/script.json", revoice: "False", ai_video: "True" }, events: [ev("error", 201, { what: "Make reel (voice)", message: "See the run log" })] });
  const err = call(owner, "GET", `marketing-studio/${reel.id}`).cards.at(-1);
  assert.equal(err.stage, "error"); assert.equal(err.inputs, undefined); // the saved settings are not sent to the screen
  call(owner, "POST", "marketing-studio", { card_id: err.id, action: "retry" });
  assert.deepEqual(outbox().inputs, { mode: "voice", script_url: B + "200/script.json", revoice: "false", ai_video: "true", channel: "shortlist" }); // GitHub refuses "True"/"False" (422)
  // the scout button
  call(owner, "POST", "marketing-studio", { action: "scout", entity: "shortlist", focus: "free zones" });
  assert.deepEqual(outbox().inputs, { mode: "scout", channel: "shortlist", focus: "free zones" });
  assert.throws(() => call(owner, "POST", "marketing-studio", { action: "scout", entity: "atc" }), /No reels bot channel/);
});

test("the hook ignores channels no entity uses, foreign media addresses, repeats; entity fences hold", () => {
  const { owner, call, person, hook } = setup();
  assert.match(hook({ channel: "ai", run_id: "1", events: [ev("script", 1)] }).ignored, /No entity/);
  assert.equal(hook({ channel: "shortlist", run_id: "2", events: [{ ...ev("script", 2), base: "https://evil.example/reels/2" }, { ...ev("video", 2) }] }).taken, 0);
  const batch = { channel: "shortlist", run_id: "3", inputs: {}, events: [ev("script", 3, { title: "Once" })] };
  assert.equal(hook(batch).taken, 1); assert.equal(hook(batch).taken, 0);
  const ana = person("Ana", { areas: "marketing", entities: ["atc"] });
  assert.equal(call(ana, "GET", "marketing-studio").reels.length, 0);
  const id = call(owner, "GET", "marketing-studio").reels[0].id;
  assert.throws(() => call(ana, "GET", `marketing-studio/${id}`), /not in the studio/);
});

test("LooseGravel360 (decision 239): its cards land on the third entity, seen only by people who work on it", () => {
  const { owner, call, hook, outbox, sql } = setup(), LG = "https://media.reva-works.com/reels/loosegravel360/";
  const out = hook({ channel: "loosegravel360", run_id: "500", inputs: { mode: "script", topic: "Karakoram Highway closure" },
    events: [{ stage: "script", run_id: "500", base: LG + "500", title: "KKH band", narration: "Karakoram Highway aaj band hai.", hook_options: ["Karakoram Highway aaj band hai", "Attabad ke paas landslide, KKH band", "Hunza se China ka raasta band"] }] });
  assert.equal(out.taken, 1); assert.equal(out.entity, "loosegravel360");
  assert.equal(call(owner, "GET", "marketing-studio").reels.length, 0); // the owner was made before the entity existed: shortlist + atc only
  call(owner, "PATCH", `users/${owner.id}`, { entities: ["shortlist", "atc", "loosegravel360"] });
  const lg = sql.all("SELECT * FROM users WHERE id = ?", owner.id)[0];
  assert.deepEqual(call(lg, "GET", "me").entities, ["shortlist", "atc", "loosegravel360"]);
  const s = call(lg, "GET", "marketing-studio");
  assert.equal(s.reels.length, 1); assert.equal(s.reels[0].entity, "loosegravel360");
  const card = call(lg, "GET", `marketing-studio/${s.reels[0].id}`).cards.at(-1);
  assert.equal(card.data.hook_options.length, 3);
  call(lg, "POST", "marketing-studio", { card_id: card.id, action: "hook", args: { i: 2 } }); // another hook, word for word, no credits
  assert.deepEqual(outbox().inputs, { mode: "script", script_url: LG + "500/script.json", edits: '{"hook":2}', channel: "loosegravel360" });
  hook({ channel: "loosegravel360", run_id: "501", inputs: { mode: "script", script_url: LG + "500/script.json" },
    events: [{ stage: "script", run_id: "501", base: LG + "501", title: "KKH band", hook: "Hunza se China ka raasta band", hook_options: ["Hunza se China ka raasta band", "Karakoram Highway aaj band hai"] }] });
  const card2 = call(lg, "GET", `marketing-studio/${s.reels[0].id}`).cards.at(-1);
  assert.throws(() => call(lg, "POST", "marketing-studio", { card_id: card2.id, action: "hook", args: { i: 3 } }), /hook options/);
  assert.throws(() => call(lg, "POST", "marketing-studio", { card_id: card2.id, action: "hook", args: { i: 0 } }), /hook options/);
  call(lg, "POST", "marketing-studio", { card_id: card2.id, action: "approve" });
  assert.deepEqual(outbox().inputs, { mode: "voice", script_url: LG + "501/script.json", channel: "loosegravel360" });
  assert.equal(call(lg, "GET", "marketing-settings").settings.find((c) => c.entity === "loosegravel360").posts_per_week, 0); // reels only: no weekly post target
});

test("Brick & Mortar Global (decision 244): its cards land on the fourth entity, seen only by people who work on it", () => {
  const { owner, call, hook, outbox, sql } = setup(), BM = "https://media.reva-works.com/reels/brickandmortarglobal/";
  const out = hook({ channel: "brickandmortarglobal", run_id: "700", inputs: { mode: "script", topic: "Greater Islamabad plan" },
    events: [{ stage: "script", run_id: "700", base: BM + "700", title: "Greater Islamabad plan aur airport side", narration: "Islamabad ka naya Greater plan." }] });
  assert.equal(out.taken, 1); assert.equal(out.entity, "brickandmortarglobal");
  assert.equal(call(owner, "GET", "marketing-studio").reels.length, 0); // made before the entity existed: tick it in Works on
  call(owner, "PATCH", `users/${owner.id}`, { entities: ["shortlist", "atc", "brickandmortarglobal"] });
  const me = sql.all("SELECT * FROM users WHERE id = ?", owner.id)[0];
  const s = call(me, "GET", "marketing-studio");
  assert.equal(s.reels.length, 1); assert.equal(s.reels[0].entity, "brickandmortarglobal");
  const card = call(me, "GET", `marketing-studio/${s.reels[0].id}`).cards.at(-1);
  call(me, "POST", "marketing-studio", { card_id: card.id, action: "approve" });
  assert.deepEqual(outbox().inputs, { mode: "voice", script_url: BM + "700/script.json", channel: "brickandmortarglobal" });
  assert.equal(call(me, "GET", "marketing-settings").settings.find((c) => c.entity === "brickandmortarglobal").posts_per_week, 0);
});

test("GitHub identity tokens: only GitHub's signature, for this host and this repository, unexpired", async () => {
  const { publicKey, privateKey } = await crypto.subtle.generateKey({ name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" }, true, ["sign", "verify"]);
  const jwk = { ...(await crypto.subtle.exportKey("jwk", publicKey)), kid: "k1" };
  const enc = (o) => Buffer.from(JSON.stringify(o)).toString("base64url"), now = Math.floor(Date.now() / 1000);
  const sign = async (claims, kid = "k1") => { const h = enc({ alg: "RS256", kid }), p = enc(claims);
    return `${h}.${p}.${Buffer.from(await crypto.subtle.sign("RSASSA-PKCS1-v1_5", privateKey, new TextEncoder().encode(`${h}.${p}`))).toString("base64url")}`; };
  const good = { iss: "https://token.actions.githubusercontent.com", aud: "desk.shortlist.ae", repository: "revaworkspk-dot/ai-reels-bot", exp: now + 300 };
  const opts = { audience: "desk.shortlist.ae", repository: "revaworkspk-dot/ai-reels-bot", fetchJwks: async () => ({ ok: true, json: async () => ({ keys: [jwk] }) }) };
  _resetKeys();
  assert.equal((await verifyGithubToken(await sign(good), opts)).repository, "revaworkspk-dot/ai-reels-bot");
  for (const [bad, why] of [[{ ...good, aud: "other.host" }, /audience/], [{ ...good, repository: "someone/fork" }, /repository/], [{ ...good, exp: now - 600 }, /expired/], [{ ...good, iss: "https://evil" }, /issuer/]])
    await assert.rejects(verifyGithubToken(await sign(bad), opts), why);
  const t = await sign(good); await assert.rejects(verifyGithubToken(t.slice(0, -4) + "AAAA", opts), /signature/);
  await assert.rejects(verifyGithubToken(await sign(good, "k9"), opts), /unknown signing key/);
  await assert.rejects(verifyGithubToken("nope", opts), /not a token/);
});

test("a post shows the AI's work on it: queued, then done, newest first; other entities' posts stay fenced", async () => {
  const { owner, call, person, ai } = setup();
  const p = call(owner, "POST", "posts", { entity: "shortlist", title: "Sample idea", kind: "text", channels: ["linkedin"] }).record;
  assert.deepEqual(call(owner, "GET", "marketing-jobs", undefined, { post: p.id }).jobs, []);
  call(owner, "POST", `posts/${p.id}/draft`, {});
  let j = call(owner, "GET", "marketing-jobs", undefined, { post: p.id }).jobs;
  assert.equal(j.length, 1); assert.equal(j[0].status, "queued"); assert.equal(j[0].kind, "content.draft");
  await ai(() => ({ hook: "Sample hook", caption: "Sample caption", hashtags: ["#sample"], script: "" }));
  j = call(owner, "GET", "marketing-jobs", undefined, { post: p.id }).jobs;
  assert.equal(j[0].status, "done"); assert.equal(j[0].result.post_id, p.id);
  const ana = person("Ana", { areas: "marketing", entities: ["atc"] });
  assert.throws(() => call(ana, "GET", "marketing-jobs", undefined, { post: p.id }), /no longer exists/);
});

test("working now: a button press shows until the bot's next card arrives", () => {
  const { owner, call, hook } = setup();
  call(owner, "POST", "marketing-studio", { action: "scout", entity: "shortlist" });
  assert.deepEqual(call(owner, "GET", "marketing-studio").working.map((w) => w.label), ["Find new topics"]);
  hook({ channel: "shortlist", run_id: "300", inputs: { mode: "scout" }, events: [ev("topics", 300, { topics: [{ title: "Sample A" }] })] });
  assert.equal(call(owner, "GET", "marketing-studio").working.length, 0);
  const t = call(owner, "GET", "marketing-studio").topics[0];
  call(owner, "POST", "marketing-studio", { card_id: t.id, action: "pick", args: { i: 0 } });
  assert.equal(call(owner, "GET", "marketing-studio").working[0].label, "Picked: Sample A");
  hook({ channel: "shortlist", run_id: "301", inputs: { scout_url: B + "300/scout.json", pick: "0" }, events: [ev("script", 301, { title: "Sample A" })] });
  const s = call(owner, "GET", "marketing-studio"); assert.equal(s.working.length, 0);
  const r = call(owner, "GET", `marketing-studio/${s.reels[0].id}`);
  call(owner, "POST", "marketing-studio", { card_id: r.cards[0].id, action: "approve" });
  const w = call(owner, "GET", `marketing-studio/${s.reels[0].id}`).working;
  assert.equal(w.length, 1); assert.equal(w[0].reel_id, s.reels[0].id); assert.match(w[0].label, /voice preview/);
  hook({ channel: "shortlist", run_id: "302", inputs: { script_url: B + "301/script.json" }, events: [ev("voice", 302, { audio: "voice_mix.mp3" })] });
  assert.equal(call(owner, "GET", `marketing-studio/${s.reels[0].id}`).working.length, 0);
});

test("Remove on a topic idea (decision 162) marks it on the card and starts no bot run", () => {
  const { owner, call, hook, sql } = setup();
  hook({ channel: "shortlist", run_id: "300", inputs: { mode: "scout", channel: "shortlist" }, events: [ev("topics", 300, { topics: [{ title: "Free zones" }, { title: "Golden visa" }] })] });
  const t = call(owner, "GET", "marketing-studio").topics[0], runs = sql.all("SELECT COUNT(*) AS n FROM outbox")[0].n;
  const r = call(owner, "POST", "marketing-studio", { card_id: t.id, action: "drop", args: { i: 0 } }).done;
  assert.equal(r.outbox, null); assert.equal(r.label, "Removed: Free zones");
  assert.equal(sql.all("SELECT COUNT(*) AS n FROM outbox")[0].n, runs);
  const after = call(owner, "GET", "marketing-studio").topics[0];
  assert.ok(after.acted.some((a) => a.what === "drop:0")); assert.equal(after.state, "open");
  call(owner, "POST", "marketing-studio", { card_id: t.id, action: "pick", args: { i: 1 } }); // the others can still be picked
});

test("Redo on a flagged storyboard shot carries the checker's note to the bot (decision 167)", () => {
  const { owner, call, hook, outbox } = setup();
  hook({ channel: "shortlist", run_id: "400", inputs: { mode: "full", board: "make" }, events: [ev("storyboard", 400, { kind: "post", board: "400",
    shots: [{ i: 2, n: 3, note: "Dubai photo covers the Hong Kong label" }, { i: 4, n: 5, note: "" }] })] });
  const reel = call(owner, "GET", "marketing-studio").reels[0], board = call(owner, "GET", `marketing-studio/${reel.id}`).board;
  call(owner, "POST", "marketing-studio", { card_id: board.card_id, action: "shot", args: { i: 2, n: 3, do: "redo" } });
  assert.deepEqual(outbox().inputs, { mode: "full", resume_run_id: "400", board: "shot:2:redo", feedback: "Dubai photo covers the Hong Kong label", channel: "shortlist" });
  call(owner, "POST", "marketing-studio", { card_id: board.card_id, action: "shot", args: { i: 4, n: 5, do: "redo" } });
  assert.equal(outbox().inputs.feedback, undefined);
});

test("Create (decision 169): a reel from the team's own subject skips the Scout; a post is written by the AI from the brief", async () => {
  const { owner, call, hook, outbox, person, ai, sql } = setup();
  const brief = "what are SPVs, with 3 examples of their uses";
  // a reel: the bot's script run for exactly this subject, no Scout, no voice credits
  const r = call(owner, "POST", "marketing-create", { entity: "shortlist", kind: "reel", brief });
  assert.equal(r.done.label, `Write a reel: ${brief}`);
  assert.deepEqual(outbox(), { workflow: "make-reel.yml", inputs: { mode: "script", channel: "shortlist", topic: brief }, status: "queued" });
  let s = call(owner, "GET", "marketing-studio");
  assert.equal(s.working.length, 1); assert.match(s.working[0].label, /Write a reel/);
  hook({ channel: "shortlist", run_id: "501", inputs: { mode: "script", channel: "shortlist", topic: brief }, events: [ev("script", 501, { title: "SPVs in three uses", narration: "[curious] An SPV..." })] });
  s = call(owner, "GET", "marketing-studio");
  assert.equal(s.working.length, 0, "the script card answers the run");
  assert.equal(s.reels.length, 1); assert.equal(s.reels[0].brief, brief); assert.equal(s.reels[0].stage, "script"); assert.equal(s.reels[0].title, "SPVs in three uses");
  // a rewrite of that script stays the same reel and keeps the brief
  hook({ channel: "shortlist", run_id: "502", inputs: { mode: "script", revise_url: B + "501/script.json", feedback: "polish" }, events: [ev("script", 502, { title: "SPVs" })] });
  s = call(owner, "GET", "marketing-studio"); assert.equal(s.reels.length, 1); assert.equal(s.reels[0].brief, brief);
  assert.throws(() => call(owner, "POST", "marketing-create", { entity: "atc", kind: "reel", brief }), /No reels bot channel/);
  assert.throws(() => call(owner, "POST", "marketing-create", { entity: "shortlist", kind: "reel", brief: "" }), /Write the subject/);
  assert.throws(() => call(owner, "POST", "marketing-create", { entity: "shortlist", kind: "story", brief }), /Choose the format/);

  // staff: the reel waits in Approvals; approving it starts the same run
  const sam = person("Sam");
  const before = sql.all("SELECT COUNT(*) AS n FROM outbox")[0].n;
  const w = call(sam, "POST", "marketing-create", { entity: "shortlist", kind: "reel", brief: "golden visa for founders" });
  assert.equal(w.waiting, true); assert.equal(sql.all("SELECT COUNT(*) AS n FROM outbox")[0].n, before);
  call(owner, "POST", `proposals/${w.proposal.id}/approve`, {});
  assert.deepEqual(outbox(), { workflow: "make-reel.yml", inputs: { mode: "script", channel: "shortlist", topic: "golden visa for founders" }, status: "queued" });

  // a carousel: a post made from the brief, written by the AI (slides and a working title), then the usual gates
  const c = call(sam, "POST", "marketing-create", { entity: "shortlist", kind: "carousel", brief, channels: ["instagram", "linkedin"] });
  let post = call(owner, "GET", `posts/${c.post_id}`).record;
  assert.equal(post.kind, "carousel"); assert.equal(post.status, "idea"); assert.deepEqual(post.channels, ["instagram", "linkedin"]); assert.match(post.notes, /Brief: what are SPVs/);
  assert.deepEqual(call(owner, "GET", "marketing-studio").writing, [c.post_id]);
  let asked = "";
  await ai((req) => { asked = req.content[0].text; return { title: "SPVs: three uses", hook: "One company, one job.", caption: "An SPV holds one asset.", hashtags: ["#spv"], script: "",
    slides: [{ headline: "What is an SPV", body: "", photo_words: "" }, { headline: "1. Property", body: "Hold one building.", photo_words: "Dubai towers" }, { headline: "2. Joint ventures", body: "Ring-fence a deal.", photo_words: "" }, { headline: "3. IP", body: "Hold a brand.", photo_words: "" }] }; });
  assert.match(asked, /follow it exactly.*what are SPVs, with 3 examples/);
  post = call(owner, "GET", `posts/${c.post_id}`).record;
  assert.equal(post.status, "draft"); assert.equal(post.title, "SPVs: three uses"); assert.equal(post.slides.length, 4);
  assert.deepEqual(call(owner, "GET", "marketing-studio").writing, []);
  assert.throws(() => call(sam, "PATCH", `posts/${c.post_id}`, { status: "approved" }), /owner or a manager/);
  // no channels given: the company's own channels
  const t = call(owner, "POST", "marketing-create", { entity: "shortlist", kind: "text", brief: "three costs people forget" });
  assert.ok(Array.isArray(call(owner, "GET", `posts/${t.post_id}`).record.channels));
});

test("Upload my photo (15 Dec): the photo goes to the Library as the uploader's own and the bot puts it on that one shot; Undo goes back", () => {
  const { owner, call, hook, outbox, sql } = setup();
  const JPG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]);
  const up = (mime, name) => call(owner, "POST", "upload", undefined, undefined, { bytes: JPG, mime, filename: name }).blob;
  hook({ channel: "shortlist", run_id: "600", inputs: { mode: "full", board: "make" }, events: [ev("storyboard", 600, { kind: "post", board: "600", title: "Free zones",
    shots: [{ i: 0, n: 1, cover: true }, { i: 2, n: 2, line: "DIFC opened in 2004" }] })] });
  const reel = call(owner, "GET", "marketing-studio").reels[0], board = call(owner, "GET", `marketing-studio/${reel.id}`).board;
  const webp = up("image/webp", "gate.webp");
  const done = call(owner, "POST", "marketing-studio", { card_id: board.card_id, action: "shot", args: { i: 2, n: 2, do: "upload", blob_id: webp.id, line: "DIFC opened in 2004" } }).done;
  assert.match(done.label, /Shot 2: your photo/); assert.match(done.note, /Library/);
  const photo = sql.all("SELECT * FROM mkt_photos WHERE blob_id = ?", webp.id)[0];
  assert.equal(photo.rights, "own"); assert.equal(photo.source, "studio"); assert.equal(photo.entity, "shortlist"); assert.match(photo.notes, /DIFC opened in 2004/);
  assert.deepEqual(outbox().inputs, { mode: "full", resume_run_id: "600", board: "shot:2:upload", feedback: JSON.stringify({ desk_photo: photo.id }), channel: "shortlist" });
  assert.equal(sql.all("SELECT 1 FROM outbox WHERE ref_type = 'photo'").length, 1); // the library sync is asked to tag it
  // the same upload pressed again is one library photo
  call(owner, "POST", "marketing-studio", { card_id: board.card_id, action: "shot", args: { i: 0, n: 1, do: "upload", blob_id: webp.id } });
  assert.equal(sql.all("SELECT 1 FROM mkt_photos WHERE blob_id = ?", webp.id).length, 1);
  assert.equal(outbox().inputs.board, "shot:0:upload");
  // only photos
  const pdf = up("application/pdf", "a.pdf");
  assert.throws(() => call(owner, "POST", "marketing-studio", { card_id: board.card_id, action: "shot", args: { i: 2, do: "upload", blob_id: pdf.id } }), /JPG, PNG or WebP/);
  assert.throws(() => call(owner, "POST", "marketing-studio", { card_id: board.card_id, action: "shot", args: { i: 2, do: "upload" } }), /Upload the photo first/);
  // Undo: no text needed, no credits
  const u = call(owner, "POST", "marketing-studio", { card_id: board.card_id, action: "shot", args: { i: 2, n: 2, do: "undo" } }).done;
  assert.match(u.label, /back to the previous picture/);
  assert.deepEqual(outbox().inputs, { mode: "full", resume_run_id: "600", board: "shot:2:undo", channel: "shortlist" });
});

test("Upload photo or video (16 Dec): a video goes to the Library as the uploader's own video and the bot fits it to that one shot; the cover refuses it; the card shows its preview", () => {
  const { owner, call, hook, outbox, sql } = setup();
  hook({ channel: "shortlist", run_id: "650", inputs: { mode: "full", board: "make" }, events: [ev("storyboard", 650, { kind: "post", board: "650", title: "Free zones",
    shots: [{ i: 0, n: 1, cover: true, type: "cover", still: "board/shot00.png" }, { i: 3, n: 2, line: "DIFC opened in 2004", type: "image", still: "board/shot03.png" }] })] });
  const reel = call(owner, "GET", "marketing-studio").reels[0], board = call(owner, "GET", `marketing-studio/${reel.id}`).board;
  const key = "library-video/0b0a6c1e-3f7d-4a59-9d0e-1c2b3a4d5e6f.mp4";
  call(owner, "POST", "marketing-library", { op: "video-in", key, mime: "video/mp4", size: 1234, name: "walk.mp4" }); // what the Worker does after streaming it into desk-media
  const done = call(owner, "POST", "marketing-studio", { card_id: board.card_id, action: "shot", args: { i: 3, n: 2, do: "upload", video_key: key, line: "DIFC opened in 2004" } }).done;
  assert.match(done.label, /Shot 2: your video/); assert.match(done.note, /muted/);
  const v = sql.all("SELECT * FROM mkt_photos WHERE video_key = ?", key)[0];
  assert.equal(v.kind, "video"); assert.equal(v.rights, "own"); assert.equal(v.source, "studio"); assert.match(v.notes, /DIFC opened in 2004/);
  assert.equal(sql.all("SELECT photo_id FROM mkt_video_in WHERE key = ?", key)[0].photo_id, v.id);
  assert.deepEqual(outbox().inputs, { mode: "full", resume_run_id: "650", board: "shot:3:upload", feedback: JSON.stringify({ desk_video: v.id }), channel: "shortlist" });
  // pressed again: still one library video
  call(owner, "POST", "marketing-studio", { card_id: board.card_id, action: "shot", args: { i: 3, n: 2, do: "upload", video_key: key } });
  assert.equal(sql.all("SELECT 1 FROM mkt_photos WHERE video_key = ?", key).length, 1);
  // covers stay photos; a key nobody uploaded is refused
  assert.throws(() => call(owner, "POST", "marketing-studio", { card_id: board.card_id, action: "shot", args: { i: 0, do: "upload", video_key: key } }), /cover takes a photo/);
  assert.throws(() => call(owner, "POST", "marketing-studio", { card_id: board.card_id, action: "shot", args: { i: 3, do: "upload", video_key: "library-video/1b0a6c1e-3f7d-4a59-9d0e-1c2b3a4d5e6f.mp4" } }), /Upload the video first/);
  // the bot answers with the new still and a moving preview; Undo's answer (a still, no clip) drops the preview
  hook({ channel: "shortlist", run_id: "651", inputs: { mode: "full", resume_run_id: "650", board: "shot:3:upload" }, events: [ev("storyboard", 651, { kind: "update", board: "650",
    shots: [{ i: 3, n: 2, type: "video", still: "board/shot03.png", clip: "board/shot03.mp4", changed: "your video" }] })] });
  let shot = call(owner, "GET", `marketing-studio/${reel.id}`).board.shots.find((s) => s.i === 3);
  assert.match(shot.clip, /\/651\/board\/shot03\.mp4$/); assert.match(shot.still, /\/651\/board\/shot03\.png$/);
  hook({ channel: "shortlist", run_id: "652", inputs: { mode: "full", resume_run_id: "650", board: "shot:3:undo" }, events: [ev("storyboard", 652, { kind: "update", board: "650",
    shots: [{ i: 3, n: 2, type: "image", still: "board/shot03.png", clip: "", changed: "back to the previous picture" }] })] });
  shot = call(owner, "GET", `marketing-studio/${reel.id}`).board.shots.find((s) => s.i === 3);
  assert.equal(shot.clip, ""); assert.match(shot.still, /\/652\//);
});

test("Record a website (decision 232): a link (and focus words) starts the bot on that one shot; the cover and non-public links are refused", () => {
  const { owner, call, hook, outbox } = setup();
  hook({ channel: "shortlist", run_id: "660", inputs: { mode: "full", board: "make" }, events: [ev("storyboard", 660, { kind: "post", board: "660", title: "Free zones",
    shots: [{ i: 0, n: 1, cover: true, type: "cover", still: "board/shot00.png" }, { i: 4, n: 3, line: "DIFC has an innovation licence", type: "image", still: "board/shot04.png" }] })] });
  const reel = call(owner, "GET", "marketing-studio").reels[0], board = call(owner, "GET", `marketing-studio/${reel.id}`).board;
  const done = call(owner, "POST", "marketing-studio", { card_id: board.card_id, action: "shot", args: { i: 4, n: 3, do: "record", url: "www.difc.ae/business", focus: "  Innovation  Licence " } }).done;
  assert.match(done.label, /Shot 3: record difc\.ae/); assert.match(done.note, /No credits/); assert.match(done.note, /sign-in/);
  assert.deepEqual(outbox().inputs, { mode: "full", resume_run_id: "660", board: "shot:4:record",
    feedback: JSON.stringify({ record_url: "https://www.difc.ae/business", focus: "Innovation Licence" }), channel: "shortlist" });
  call(owner, "POST", "marketing-studio", { card_id: board.card_id, action: "shot", args: { i: 4, n: 3, do: "record", url: "https://u.ae/x", tap: " Apply  now " } });
  assert.deepEqual(JSON.parse(outbox().inputs.feedback), { record_url: "https://u.ae/x", tap: "Apply now" });
  for (const bad of ["", "not a link", "http://127.0.0.1/", "http://localhost/x", "ftp://difc.ae/x", "https://a:b@difc.ae/"])
    assert.throws(() => call(owner, "POST", "marketing-studio", { card_id: board.card_id, action: "shot", args: { i: 4, do: "record", url: bad } }), /link of the page|not a public website/, bad);
  assert.throws(() => call(owner, "POST", "marketing-studio", { card_id: board.card_id, action: "shot", args: { i: 0, do: "record", url: "https://difc.ae" } }), /cover takes a photo/);
});

test("Upload my photo for the covers: both covers get it behind the words (the video is made again); Undo only after an upload", () => {
  const { owner, call, hook, outbox, sql } = setup();
  const png = call(owner, "POST", "upload", undefined, undefined, { bytes: new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2]), mime: "image/png", filename: "me.png" }).blob;
  hook({ channel: "shortlist", run_id: "700", inputs: { mode: "full" }, events: [ev("reel", 700, { title: "Golden visa", video: "reel.mp4", covers: ["a", "b"] })] });
  const reel = call(owner, "GET", "marketing-studio").reels[0], card = call(owner, "GET", `marketing-studio/${reel.id}`).cards.at(-1);
  assert.throws(() => call(owner, "POST", "marketing-studio", { card_id: card.id, action: "cover-undo" }), /no photo of yours/);
  call(owner, "POST", "marketing-studio", { card_id: card.id, action: "cover-photo", args: { blob_id: png.id } });
  const id = sql.all("SELECT id FROM mkt_photos WHERE blob_id = ?", png.id)[0].id;
  assert.deepEqual(outbox().inputs, { mode: "full", resume_run_id: "700", fix: `cover=upload:${id}`, channel: "shortlist" });
  // the new video's card knows its covers carry the owner's photo, so Undo is offered there
  hook({ channel: "shortlist", run_id: "701", inputs: { mode: "full", resume_run_id: "700", fix: `cover=upload:${id}` }, events: [ev("reel", 701, { title: "Golden visa", video: "reel.mp4", covers: ["a", "b"] })] });
  const next = call(owner, "GET", `marketing-studio/${reel.id}`).cards.at(-1);
  assert.equal(next.data.cover_upload, true);
  call(owner, "POST", "marketing-studio", { card_id: next.id, action: "cover-undo" });
  assert.deepEqual(outbox().inputs, { mode: "full", resume_run_id: "701", fix: "cover=undo:", channel: "shortlist" });
});

test("backlink drafts (decision 260): one Studio item per day, Posted / Skip only mark the card, then the day is done", () => {
  const { owner, call, hook } = setup();
  const d = (n) => ev("backlink", 300, { title: "Backlink drafts · 21 Dec", kind: n ? "journo" : "question", url: `https://www.linkedin.com/posts/x-${n}`, platform: "LinkedIn", question: "Free zone or mainland?", draft: "The answer first. ".repeat(10) });
  assert.equal(hook({ channel: "shortlist", run_id: "300", inputs: {}, events: [d(0), d(1)] }).taken, 2);
  let s = call(owner, "GET", "marketing-studio");
  const item = s.reels.find((r) => r.stage === "backlink");
  assert.ok(item); assert.equal(item.title, "Backlink drafts · 21 Dec"); assert.equal(item.status, "open");
  let r = call(owner, "GET", `marketing-studio/${item.id}`);
  assert.equal(r.cards.length, 2); assert.ok(r.cards.every((c) => c.state === "open"));
  const before = call(owner, "GET", "marketing-studio").working?.length || 0;
  assert.equal(call(owner, "POST", "marketing-studio", { card_id: r.cards[0].id, action: "posted" }).done.outbox, null, "Posted starts no bot run");
  assert.throws(() => call(owner, "POST", "marketing-studio", { card_id: r.cards[1].id, action: "approve" }), /does not belong/);
  assert.equal(call(owner, "GET", `marketing-studio/${item.id}`).reel.status, "open");
  call(owner, "POST", "marketing-studio", { card_id: r.cards[1].id, action: "skip" });
  r = call(owner, "GET", `marketing-studio/${item.id}`);
  assert.equal(r.reel.status, "done"); assert.ok(r.cards.every((c) => c.state === "done"));
  assert.equal(call(owner, "GET", "marketing-studio").working?.length || 0, before);
});

test("LinkedIn pack (decision 262) lands on the reel's own page, keeps its stage, and Posted is a Desk-only mark", () => {
  const { owner, call, hook } = setup();
  hook({ channel: "shortlist", run_id: "400", inputs: { mode: "full" }, events: [ev("reel", 400, { title: "Corporate tax deadline", video: "reel.mp4" })] });
  const reel = call(owner, "GET", "marketing-studio").reels[0];
  hook({ channel: "shortlist", run_id: "401", inputs: { run_id: "400" }, events: [ev("linkedin", 401, { reel: "400", title: "Corporate tax deadline", post: "UAE corporate tax: the date that matters.", comment: "Full guide: https://shortlist.ae/guides/x/", video: B + "400/reel.mp4" })] });
  const s = call(owner, "GET", "marketing-studio");
  assert.equal(s.reels.length, 1, "no new Studio item");
  const r = call(owner, "GET", `marketing-studio/${reel.id}`);
  assert.equal(r.reel.stage, "reel");
  const pack = r.cards.find((c) => c.stage === "linkedin");
  assert.ok(pack); assert.equal(pack.data.comment, "Full guide: https://shortlist.ae/guides/x/");
  assert.equal(call(owner, "POST", "marketing-studio", { card_id: pack.id, action: "posted" }).done.outbox, null);
  assert.equal(call(owner, "GET", `marketing-studio/${reel.id}`).cards.find((c) => c.stage === "linkedin").state, "done");
});

test("guide bank (decision 314): one item per question; Publish, Reviewed, Change, Skip start guide-bank.yml; Make reel is the voice preview", () => {
  const { owner, call, hook, outbox } = setup();
  const S = "https://media.reva-works.com/state/shortlist/guide-bank/";
  const card = (n, extra = {}) => ev("guide", 500, { n, title: `Guide ${n}`, q: `Question ${n}?`, hub: "Wills and succession", reviewer: "Sara", status: "drafted",
    md: `${S}00${n}/x.md`, script_url: `${S}00${n}/script.json`, narration: "[warm] Words.", ...extra });
  hook({ channel: "shortlist", run_id: "500", inputs: { mode: "draft", items: "next:10" }, events: [card(1, { specialist: true }), card(2)] });
  let s = call(owner, "GET", "marketing-studio");
  const items = s.reels.filter((r) => r.stage === "guide");
  assert.equal(items.length, 2, "one Studio item per question, not one per run");
  const one = (n) => call(owner, "GET", `marketing-studio/${items.find((r) => r.thread === `guide:${n}`).id}`).cards.at(-1);
  assert.throws(() => call(owner, "POST", "marketing-studio", { card_id: one(1).id, action: "guide-publish" }), /Reviewed/);
  call(owner, "POST", "marketing-studio", { card_id: one(2).id, action: "guide-reel" });
  assert.deepEqual(outbox().inputs, { mode: "voice", script_url: `${S}002/script.json`, channel: "shortlist" });
  call(owner, "POST", "marketing-studio", { card_id: one(2).id, action: "guide-publish" });
  assert.deepEqual(outbox(), { workflow: "guide-bank.yml", inputs: { channel: "shortlist", items: "2", mode: "publish" }, status: "queued" });
  const c1 = one(1);
  assert.throws(() => call(owner, "POST", "marketing-studio", { card_id: c1.id, action: "guide-change", args: { text: " " } }), /what should change/);
  call(owner, "POST", "marketing-studio", { card_id: c1.id, action: "guide-change", args: { text: "Add the\nAbu Dhabi rule" } });
  assert.deepEqual(outbox().inputs, { channel: "shortlist", items: "1", mode: "change", feedback: "Add the Abu Dhabi rule" });
  // the new draft (another run) lands in the same item and closes the old card; Reviewed then publishes it
  hook({ channel: "shortlist", run_id: "501", inputs: { mode: "change", items: "1" }, events: [card(1, { specialist: true, run_id: "501", base: B + "501" })] });
  const cards = call(owner, "GET", `marketing-studio/${items.find((r) => r.thread === "guide:1").id}`).cards;
  assert.equal(cards.length, 2); assert.equal(cards[0].state, "done");
  call(owner, "POST", "marketing-studio", { card_id: cards[1].id, action: "guide-reviewed" });
  assert.deepEqual(outbox().inputs, { channel: "shortlist", items: "1", mode: "reviewed" });
  // published: the item is done; a script URL that is not the bank's is refused
  hook({ channel: "shortlist", run_id: "502", inputs: { mode: "reviewed", items: "1" }, events: [ev("guide", 502, { n: 1, title: "Guide 1", status: "published", live: "https://shortlist.ae/guides/x/", script_url: "https://evil.example/script.json" })] });
  s = call(owner, "GET", "marketing-studio");
  const it = s.reels.find((r) => r.thread === "guide:1");
  assert.equal(it.status, "done");
  const last = call(owner, "GET", `marketing-studio/${it.id}`).cards.at(-1);
  assert.throws(() => call(owner, "POST", "marketing-studio", { card_id: last.id, action: "guide-reel" }), /no reel script/);
  assert.throws(() => call(owner, "POST", "marketing-studio", { card_id: last.id, action: "guide-publish" }), /already on the website/);
});
