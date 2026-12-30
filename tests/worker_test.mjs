// Worker test without Cloudflare: signs fake Discord interactions with a throwaway key, fakes GitHub/R2 fetches.
// Run: node tests/worker_test.mjs
import assert from "node:assert/strict";
import { readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { webcrypto as crypto } from "node:crypto";

const root = new URL("..", import.meta.url).pathname;
const map = JSON.parse(readFileSync(join(root, "worker/src/channels.json"), "utf8"));
// a second channel, to prove routing + namespacing
map.channels.demo = { name: "Demo", discord_channel_id: "999", storage: "demo/", slots: { lunch: "at the next lunch slot" }, pillars: ["a", "b"] };
const src = readFileSync(join(root, "worker/src/index.js"), "utf8").replace('import MAP from "./channels.json";', `const MAP = ${JSON.stringify(map)};`);
const file = join(mkdtempSync(join(process.env.TMPDIR || tmpdir(), "worker-")), "index.mjs");
writeFileSync(file, src);
const worker = (await import(file)).default;

const keys = await crypto.subtle.generateKey({ name: "Ed25519" }, true, ["sign", "verify"]);
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
const env = { DISCORD_PUBLIC_KEY: hex(await crypto.subtle.exportKey("raw", keys.publicKey)), GH_REPO: "o/r", GH_DISPATCH_TOKEN: "t", MEDIA_BASE: "https://m" };

let calls = [], queue = [];
globalThis.fetch = async (url, init = {}) => {
  calls.push({ url: String(url), body: init.body ? JSON.parse(init.body) : null });
  if (String(url).includes("topics.json")) return new Response(JSON.stringify({ topics: [{ id: 142, title: "T", status: "suggested", scout_run: "55", idx: 2 }] }));
  if (String(url).includes("last_reel.json")) return new Response(JSON.stringify({ run_id: "777", title: "Reel T" }));
  if (String(url).includes("script.json")) return new Response(JSON.stringify({ narration: "[curious] Old words here for the test script." }));
  if (String(url).includes("publish_queue.json")) return new Response(JSON.stringify(queue));
  if (String(url).includes("inputs.json")) return new Response(JSON.stringify({ mode: "voice", channel: "ai", topic: "", script_url: "u" }));
  return new Response("{}", { status: 200 });
};

async function send(interaction, sign = true) {
  calls = [];
  const body = JSON.stringify(interaction), ts = "1700000000", pending = [];
  const sig = hex(await crypto.subtle.sign("Ed25519", keys.privateKey, new TextEncoder().encode(ts + body)));
  const req = new Request("https://x", { method: "POST", body, headers: { "X-Signature-Ed25519": sign ? sig : "00".repeat(64), "X-Signature-Timestamp": ts } });
  const res = await worker.fetch(req, env, { waitUntil: (p) => pending.push(p) });
  await Promise.all(pending);
  return { status: res.status, json: res.status === 200 ? await res.json() : null, calls };
}
const cmd = (name, options, channel_id = "123") => ({ type: 2, channel_id, member: { user: { username: "fahad" } }, data: { name, options } });
const btn = (custom_id, channel_id = "123") => ({ type: 3, channel_id, member: { user: { username: "fahad" } }, data: { custom_id } });
const dispatched = (r) => r.calls.filter((c) => c.url.includes("/dispatches")).map((c) => ({ wf: c.url.split("/workflows/")[1].split("/")[0], ...c.body }));

assert.equal((await send({ type: 1 }, false)).status, 401, "bad signature rejected");
assert.deepEqual((await send({ type: 1 })).json, { type: 1 });

// --- AI channel (any Discord channel that is not mapped): same dispatches as before + channel: ai
let r = await send(cmd("scout", [{ name: "focus", value: "jobs" }]));
assert.deepEqual(dispatched(r), [{ wf: "make-reel.yml", ref: "main", inputs: { mode: "scout", focus: "jobs", count: "5", channel: "ai" } }]);
r = await send(btn("pick|777|1"));
assert.deepEqual(dispatched(r)[0].inputs, { mode: "script", scout_url: "https://m/reels/777/scout.json", pick: "1", channel: "ai" });
r = await send(btn("approve|777"));
assert.deepEqual(dispatched(r)[0].inputs, { mode: "voice", script_url: "https://m/reels/777/script.json", channel: "ai" });
r = await send(btn("voiceok|777"));
assert.deepEqual(dispatched(r)[0].inputs, { mode: "full", script_url: "https://m/reels/777/script.json", voice_run: "777", channel: "ai" });
r = await send(btn("voicere|777|same|new"));
assert.deepEqual(dispatched(r)[0].inputs, { mode: "voice", script_url: "https://m/reels/777/script.json", voice_style: "same", prev_voice_run: "777", channel: "ai" });
r = await send(btn("voiceok|700|prev"));
assert.deepEqual(dispatched(r)[0].inputs, { mode: "full", script_url: "https://m/reels/700/script.json", voice_run: "700", channel: "ai" });
assert.match(r.json.data.content, /previous take/);
r = await send(btn("redo|777"));
assert.deepEqual(dispatched(r)[0].inputs, { mode: "full", script_url: "https://m/reels/777/script.json", voice_run: "777", channel: "ai" });
r = await send(btn("publish|777|uk_evening"));
assert.deepEqual(dispatched(r)[0], { wf: "publish.yml", ref: "main", inputs: { run_id: "777", when: "uk_evening", channel: "ai" } });
assert.match(r.json.data.content, /at the next UK evening slot to YouTube, Instagram and Facebook/);
r = await send(btn("cover|777|b"));
assert.deepEqual(dispatched(r)[0], { wf: "set-cover.yml", ref: "main", inputs: { run_id: "777", choice: "b", channel: "ai" } });
r = await send(btn("retry|777"));
assert.equal(r.calls[0].url, "https://m/reels/777/inputs.json");
assert.deepEqual(dispatched(r)[0].inputs, { mode: "voice", channel: "ai", script_url: "u" });
r = await send(cmd("pick", [{ name: "number", value: 142 }]));
assert.ok(r.calls[0].url.startsWith("https://m/state/topics.json?"));
assert.deepEqual(dispatched(r)[0].inputs, { mode: "script", scout_url: "https://m/reels/55/scout.json", pick: "2", channel: "ai" });

// --- second channel: routed by Discord channel id, namespaced storage, own slots
r = await send(btn("approve|888", "999"));
assert.deepEqual(dispatched(r)[0].inputs, { mode: "voice", script_url: "https://m/reels/demo/888/script.json", channel: "demo" });
r = await send(btn("hookp|888|2", "999"));  // 🪝 Use hook 3 (decision 239): an exact edit, no credits
assert.deepEqual(dispatched(r)[0].inputs, { mode: "script", script_url: "https://m/reels/demo/888/script.json", edits: '{"hook":2}', channel: "demo" });
assert.match(r.json.data.content, /picked hook 3/);
r = await send(btn("hookp|888|9", "999"));
assert.equal(dispatched(r).length, 0, "a hook number that cannot exist starts nothing");
r = await send(cmd("topics", [], "999"));
assert.ok(r.calls[0].url.startsWith("https://m/state/demo/topics.json?"));
r = await send(btn("publish|888|lunch", "999"));
assert.equal(dispatched(r)[0].inputs.channel, "demo");
assert.match(r.json.data.content, /at the next lunch slot/);

// --- dials
r = await send(cmd("profile"));
assert.deepEqual(dispatched(r), [{ wf: "dial.yml", ref: "main", inputs: { channel: "ai", action: "show" } }]);
r = await send(cmd("dial", [{ name: "pillar", type: 1, options: [{ name: "name", value: "news" }, { name: "percent", value: 50 }] }]));
assert.deepEqual(dispatched(r)[0].inputs, { channel: "ai", action: "set", dial: "pillar", value: "news", value2: "50", who: "fahad" });
r = await send(cmd("dial", [{ name: "pillar", type: 1, options: [{ name: "name", value: "sports" }, { name: "percent", value: 50 }] }]));
assert.equal(dispatched(r).length, 0, "unknown pillar is refused without starting a job");
assert.match(r.json.data.content, /Unknown pillar/);
r = await send(cmd("dial", [{ name: "cta", type: 1, options: [{ name: "text", value: "DM 'SETUP'" }] }], "999"));
assert.deepEqual(dispatched(r)[0].inputs, { channel: "demo", action: "set", dial: "cta", value: "DM 'SETUP'", value2: "", who: "fahad" });
r = await send(cmd("dial", [{ name: "series", type: 1, options: [{ name: "state", value: "off" }, { name: "name", value: "AI vs JOBS" }] }]));
assert.deepEqual(dispatched(r)[0].inputs, { channel: "ai", action: "set", dial: "series", value: "off", value2: "AI vs JOBS", who: "fahad" });
r = await send(cmd("dial", [{ name: "reset", type: 1 }]));
assert.deepEqual(dispatched(r)[0].inputs, { channel: "ai", action: "reset", who: "fahad" });
// --- a drafted channel answers politely and starts nothing (and never falls through to the AI channel)
map.channels.draft = { live: false, name: "Draft", discord_channel_id: "555", storage: "draft/", slots: {}, pillars: [] };
// --- /fix: one shot of the latest reel
r = await send(cmd("fix", [{ name: "at", value: 37 }, { name: "change", value: "photo" }, { name: "text", value: "Dubai Chamber; building" }]));
assert.deepEqual(dispatched(r)[0], { wf: "make-reel.yml", ref: "main", inputs: { mode: "full", resume_run_id: "777", fix: "37=photo:Dubai Chamber, building", channel: "ai" } });
assert.match(r.json.data.content, /Reel T/);
r = await send(cmd("fix", [{ name: "at", value: 12 }, { name: "change", value: "redo" }, { name: "reel", value: "run 4642" }]));
assert.deepEqual(dispatched(r)[0].inputs, { mode: "full", resume_run_id: "4642", regen_at: "12", channel: "ai" });
r = await send(cmd("fix", [{ name: "at", value: 0 }, { name: "change", value: "pages" }]));
assert.deepEqual(dispatched(r)[0].inputs, { mode: "full", resume_run_id: "777", recapture: "true", channel: "ai" });
r = await send(cmd("fix", [{ name: "at", value: 12 }, { name: "change", value: "image" }]));
assert.equal(dispatched(r).length, 0);
// --- storyboard
r = await send(btn("sbr|900|3"));
assert.deepEqual(dispatched(r)[0].inputs, { mode: "full", resume_run_id: "900", board: "shot:3:redo", channel: "ai" });
r = await send(btn("sbc|900|3"));
assert.equal(r.json.type, 9);
assert.equal(r.json.data.custom_id, "sbcm|900|3");
for (const a of ["sbc", "sbp"]) {  // Discord rejects a modal whose title/label/placeholder is too long
  const m = (await send(btn(`${a}|900|3`))).json.data, t = m.components[0].components[0];
  assert.ok(m.title.length <= 45 && t.label.length <= 45 && (t.placeholder || "").length <= 100, `${a} modal too long`);
}
r = await send({ type: 5, channel_id: "123", member: { user: { username: "fahad" } }, message: { content: "Shot 2" },
  data: { custom_id: "sbcm|900|3", components: [{ type: 1, components: [{ custom_id: "text", value: "make him American;\nno passport" }] }] } });
assert.deepEqual(dispatched(r)[0].inputs, { mode: "full", resume_run_id: "900", board: "shot:3:comment", feedback: "make him American no passport", channel: "ai" });
assert.equal(r.json.type, 7);
// a button inside the storyboard thread: the thread's parent decides the channel
r = await send({ ...btn("sbr|900|3", "thread-1"), channel: { id: "thread-1", parent_id: "999", type: 11 } });
assert.equal(dispatched(r)[0].inputs.channel, "demo");
r = await send(btn("sbn|900|0"));
assert.deepEqual(dispatched(r)[0].inputs, { mode: "full", resume_run_id: "900", board: "shot:0:nohero", channel: "ai" });
r = await send(btn("sbgo|900"));
assert.deepEqual(dispatched(r)[0].inputs, { mode: "full", resume_run_id: "900", board: "render", channel: "ai" });
r = await send(btn("sbk|900|3"));
assert.equal(dispatched(r).length, 0);
// 🌐 Record a website (decision 232): a two-field box; only a public link is sent, with the focus words
{ const m = (await send(btn("sbw|900|3"))).json;
  assert.equal(m.type, 9); assert.equal(m.data.custom_id, "sbwm|900|3"); assert.ok(m.data.title.length <= 45);
  for (const row of m.data.components) { const t = row.components[0]; assert.ok(t.label.length <= 45 && (t.placeholder || "").length <= 100, "sbw modal too long"); } }
const recModal = (url, focus) => ({ type: 5, channel_id: "123", member: { user: { username: "fahad" } }, message: { content: "Shot 2" },
  data: { custom_id: "sbwm|900|3", components: [{ type: 1, components: [{ custom_id: "url", value: url }] }, { type: 1, components: [{ custom_id: "focus", value: focus }] }] } });
r = await send(recModal("www.difc.ae/business", "  Innovation   Licence "));
assert.deepEqual(dispatched(r)[0].inputs, { mode: "full", resume_run_id: "900", board: "shot:3:record",
  feedback: JSON.stringify({ record_url: "https://www.difc.ae/business", focus: "Innovation Licence" }), channel: "ai" });
assert.match(r.json.data.content, /recording difc\.ae/);
{ const m = { ...recModal("u.ae/x", ""), data: { custom_id: "sbwm|900|3", components: [...recModal("u.ae/x", "").data.components, { type: 1, components: [{ custom_id: "tap", value: " Apply  now " }] }] } };
  r = await send(m); assert.deepEqual(JSON.parse(dispatched(r)[0].inputs.feedback), { record_url: "https://u.ae/x", tap: "Apply now" }); }
r = await send(recModal("https://www.difc.ae/", ""));
assert.equal(JSON.parse(dispatched(r)[0].inputs.feedback).focus, undefined);
for (const bad of ["http://127.0.0.1/admin", "file:///etc/passwd", "not a link", "http://localhost:8080", "https://user:pw@site.com/"]) {
  r = await send(recModal(bad, ""));
  assert.equal(dispatched(r).length, 0, bad);
}
// --- ✍️ Edit words: pre-filled box, exact words dispatched
r = await send(btn("edit|777"));
assert.equal(r.json.type, 9);
{ const t = r.json.data.components[0].components[0];
  assert.equal(t.value, "[curious] Old words here for the test script.");
  assert.ok(r.json.data.title.length <= 45 && t.label.length <= 45 && t.placeholder.length <= 100); }
r = await send({ type: 5, channel_id: "123", member: { user: { username: "fahad" } },
  data: { custom_id: "editm|777", components: [{ type: 1, components: [{ custom_id: "text", value: "[warm] New\nexact   words for the reel." }] }] } });
assert.deepEqual(dispatched(r)[0].inputs, { mode: "script", script_url: "https://m/reels/777/script.json",
  edits: JSON.stringify({ narration: "[warm] New exact words for the reel." }), channel: "ai" });
writeFileSync(file.replace("index.mjs", "index2.mjs"), readFileSync(join(root, "worker/src/index.js"), "utf8").replace('import MAP from "./channels.json";', `const MAP = ${JSON.stringify(map)};`));
const worker2 = (await import(file.replace("index.mjs", "index2.mjs"))).default;
{
  calls = [];
  const body = JSON.stringify(cmd("scout", [], "555")), ts = "1700000000", pending = [];
  const sig = hex(await crypto.subtle.sign("Ed25519", keys.privateKey, new TextEncoder().encode(ts + body)));
  const res = await worker2.fetch(new Request("https://x", { method: "POST", body, headers: { "X-Signature-Ed25519": sig, "X-Signature-Timestamp": ts } }), env, { waitUntil: (p) => pending.push(p) });
  await Promise.all(pending);
  assert.match((await res.json()).data.content, /not switched on yet/);
  assert.equal(calls.length, 0);
}
// --- 🗓️ Pick a time (decision 210): picker panel, typed dates, booking, move/cancel, /scheduled
{
  const W = await import(file), SL = "1576571926720159924";
  const DXB = map.channels.shortlist.clocks;
  assert.equal(DXB[0].label, "Dubai");
  assert.equal(W.whenLabel(1773505800, DXB), "Sat 14 Mar 2026, 8:30 PM Dubai · 9:30 PM PK");
  assert.equal(W.toUtc(2026, 3, 14, 20, 30, "Asia/Dubai"), 1773505800);
  assert.equal(W.toUtc(2026, 7, 4, 20, 0, "America/New_York"), Date.UTC(2026, 6, 5, 0, 0) / 1000, "summer time handled");
  const now = Date.UTC(2026, 11, 11, 10, 0) / 1000;  // Fri 11 Dec 2026, 2 PM Dubai
  const at = (y, m, d, h, mi, z = "Asia/Dubai") => W.toUtc(y, m, d, h, mi, z);
  for (const [text, want] of [["14 Mar 2027 20:30", at(2027, 3, 14, 20, 30)], ["14/03/2027 8:30 pm", at(2027, 3, 14, 20, 30)],
    ["2027-03-14 20:30", at(2027, 3, 14, 20, 30)], ["14 Mar 8pm", at(2027, 3, 14, 20, 0)], ["march 14, 2027 9am PK", at(2027, 3, 14, 9, 0, "Asia/Karachi")],
    ["tomorrow 9pm", at(2026, 12, 12, 21, 0)], ["25 dec", at(2026, 12, 25, 0, 0)], ["fri 8pm", at(2026, 12, 11, 20, 0)], ["fri 11am", at(2026, 12, 18, 11, 0)],
    ["2 jan 9:15 pakistan", at(2027, 1, 2, 9, 15, "Asia/Karachi")]]) {
    assert.equal(W.parseTyped(text, DXB, now).ts, want, text);
  }
  assert.ok(W.parseTyped("31 feb 2027 9pm", DXB, now).error && W.parseTyped("whenever", DXB, now).error);
  assert.equal(W.parseTyped("14 Mar 2027", DXB, now).timed, false);

  // the reel card button opens a private picker; selects keep the picks in their custom_ids
  r = await send(btn("sched|888", SL));
  let d = r.json.data;
  assert.equal(r.json.type, 4); assert.equal(d.flags, 64);
  assert.equal(d.components.length, 4);
  const opts = (n) => d.components[n].components[0].options;
  assert.ok(opts(0).length <= 25 && opts(0).at(-1).value === "other" && opts(0)[0].label.startsWith("Today"));
  assert.equal(opts(1).length, 24); assert.match(opts(1)[20].label, /^8 PM Dubai · 9 PM PK$/);
  assert.equal(d.components[3].components[0].disabled, true);
  for (const c of d.components.flat()) for (const x of c.components) assert.ok(x.custom_id.length <= 100);
  const pickDay = opts(0)[3].value;
  const sel = (custom_id, v) => ({ type: 3, channel_id: SL, member: { user: { username: "fahad" } }, data: { custom_id, values: [v] } });
  r = await send(sel(d.components[0].components[0].custom_id, pickDay)); d = r.json.data;
  r = await send(sel(d.components[1].components[0].custom_id, "20")); d = r.json.data;
  r = await send(sel(d.components[2].components[0].custom_id, "30")); d = r.json.data;
  assert.equal(r.json.type, 7);
  const book = d.components[3].components[0];
  assert.equal(book.disabled, false);
  const [y, mo, dd] = pickDay.split("-").map(Number), ts = W.toUtc(y, mo, dd, 20, 30, "Asia/Dubai");
  assert.equal(book.custom_id, `schok|888|${ts}`);
  assert.match(d.content, /8:30 PM Dubai · 9:30 PM PK/);
  assert.equal(opts(0).find((o) => o.default).value, pickDay);
  r = await send(btn(book.custom_id, SL));
  assert.deepEqual(dispatched(r)[0].inputs, { run_id: "888", when: `at:${ts}`, channel: "shortlist" });
  assert.equal(r.json.type, 7); assert.match(r.json.data.content, /booked this reel/);
  // a stale or forged time is refused
  r = await send(btn("schok|888|1000", SL));
  assert.equal(dispatched(r).length, 0); assert.match(r.json.data.content, /no longer possible/);
  // "Another date" opens the typing box; the typed date fills the picker (time kept when none typed)
  r = await send(sel("sp|d|888||20|30", "other"));
  assert.equal(r.json.type, 9); assert.equal(r.json.data.custom_id, "spt|888|20|30");
  assert.ok(r.json.data.components[0].components[0].label.length <= 45);
  const typed = (v) => ({ type: 5, channel_id: SL, member: { user: { username: "fahad" } }, data: { custom_id: "spt|888|20|30", components: [{ type: 1, components: [{ custom_id: "text", value: v }] }] } });
  const far = new Date(Date.now() + 200 * 86400e3), [fy, fm, fd] = [far.getUTCFullYear(), far.getUTCMonth() + 1, far.getUTCDate()];
  const farText = `${fd}/${String(fm).padStart(2, "0")}/${fy}`, farIso = `${fy}-${String(fm).padStart(2, "0")}-${String(fd).padStart(2, "0")}`;
  r = await send(typed(farText)); d = r.json.data;
  assert.equal(r.json.type, 7); assert.equal(opts(0).find((o) => o.default).value, farIso);
  assert.equal(d.components[3].components[0].custom_id, `schok|888|${W.toUtc(fy, fm, fd, 20, 30, "Asia/Dubai")}`);
  r = await send(typed(`${farText} 9:45 pm PK`)); d = r.json.data;
  assert.equal(d.components[3].components[0].custom_id, `schok|888|${W.toUtc(fy, fm, fd, 21, 45, "Asia/Karachi")}`);
  r = await send(typed(`3 Jun ${fy + 2}`));
  assert.match(r.json.data.content, /more than 365 days/); assert.equal(r.json.data.components[3].components[0].disabled, true);
  r = await send(typed("soon-ish"));
  assert.match(r.json.data.content, /couldn't find a date/);

  // cancel + /scheduled
  r = await send({ ...btn("unsched|888", SL), message: { content: "🗓️ Scheduled: Golden visa" } });
  assert.deepEqual(dispatched(r)[0].inputs, { run_id: "888", when: "cancel", channel: "shortlist" });
  assert.equal(r.json.data.components.length, 0);
  queue = [];
  r = await send(cmd("scheduled", [], SL));
  assert.match(r.json.data.content, /Nothing is scheduled/);
  queue = [{ run: "1", slot: "uae_lunch" }, { run: "2", at: 1893456000, title: "Golden visa" }];
  r = await send(cmd("scheduled", [], SL));
  assert.match(r.json.data.content, /1\. \*\*Golden visa\*\* - .*Dubai · .*PK\n2\. \*\*reel 1\*\* - at the next UAE lunch slot/);
  r = await send(sel("schpick", "2"));
  assert.deepEqual(r.json.data.components[0].components.map((b) => b.custom_id), ["sched|2", "unsched|2"]);
  queue = [];
}

// --- articles made from reels (article.yml): Approve / Change (modal) / Skip / Go live, on the channel tapped in
{
  let a = await send(btn("artok|888", "999"));
  assert.deepEqual(dispatched(a), [{ wf: "article.yml", ref: "main", inputs: { channel: "demo", run_id: "888", mode: "approve" } }]);
  a = await send(btn("artch|888", "999"));
  assert.equal(a.json.type, 9, "Change opens a text box");
  assert.equal(a.json.data.custom_id, "artchm|888");
  a = await send({ type: 5, channel_id: "999", member: { user: { username: "fahad" } }, message: { content: "Article" },
    data: { custom_id: "artchm|888", components: [{ type: 1, components: [{ custom_id: "text", value: "Lead with the fees table" }] }] } });
  assert.deepEqual(dispatched(a), [{ wf: "article.yml", ref: "main", inputs: { channel: "demo", run_id: "888", mode: "change", feedback: "Lead with the fees table" } }]);
  a = await send(btn("artskip|888", "999"));
  assert.equal(dispatched(a).length, 0, "Skip starts nothing");
  a = await send(btn("artlive|888", "999"));
  assert.deepEqual(dispatched(a)[0].inputs, { channel: "demo", run_id: "888", mode: "live" });
  a = await send(btn("artrv|888", "999"));
  assert.deepEqual(dispatched(a)[0].inputs, { channel: "demo", run_id: "888", mode: "reviewed" });
  a = await send(btn("artok|../x", "999"));
  assert.equal(dispatched(a).length, 0, "bad run id refused");
}
// --- question guides bank (guide-bank.yml, decision 314): Publish / Reviewed / Skip / Change (modal) / Make reel (credits)
{
  let a = await send(btn("gbpub|7", "999"));
  assert.deepEqual(dispatched(a), [{ wf: "guide-bank.yml", ref: "main", inputs: { channel: "demo", mode: "publish", items: "7" } }]);
  a = await send(btn("gbrv|12", "999"));
  assert.deepEqual(dispatched(a)[0].inputs, { channel: "demo", mode: "reviewed", items: "12" });
  a = await send(btn("gbskip|12", "999"));
  assert.deepEqual(dispatched(a)[0].inputs, { channel: "demo", mode: "skip", items: "12" });
  a = await send(btn("gbreel|7", "999"));
  assert.deepEqual(dispatched(a), [{ wf: "make-reel.yml", ref: "main", inputs: { mode: "voice", script_url: "https://m/state/demo/guide-bank/007/script.json", channel: "demo" } }]);
  assert.match(a.json.data.content, /credits/);
  a = await send(btn("gbch|7", "999"));
  assert.equal(a.json.type, 9, "Change opens a text box");
  assert.equal(a.json.data.custom_id, "gbchm|7");
  a = await send({ type: 5, channel_id: "999", member: { user: { username: "fahad" } }, message: { content: "Guide" },
    data: { custom_id: "gbchm|7", components: [{ type: 1, components: [{ custom_id: "text", value: "Add the Abu Dhabi rule" }] }] } });
  assert.deepEqual(dispatched(a), [{ wf: "guide-bank.yml", ref: "main", inputs: { channel: "demo", mode: "change", items: "7", feedback: "Add the Abu Dhabi rule" } }]);
  a = await send(btn("gbpub|../x", "999"));
  assert.equal(dispatched(a).length, 0, "bad question number refused");
  a = await send(btn("gbreel|1234", "999"));
  assert.equal(dispatched(a).length, 0, "question numbers have at most 3 digits");
}
{ // backlink drafts (decision 260): Copy text answers privately with the draft alone; Posted / Skip start nothing
  let a = await send({ ...btn("blcopy", "999"), message: { content: "", embeds: [{ description: "The answer to post.\n\nMore detail: https://shortlist.ae/guides/x/" }] } });
  assert.equal(a.json.type, 4); assert.equal(a.json.data.flags, 64);
  assert.equal(a.json.data.content, "The answer to post.\n\nMore detail: https://shortlist.ae/guides/x/");
  assert.equal(dispatched(a).length, 0, "Copy starts nothing");
  a = await send(btn("blok", "999"));
  assert.equal(a.json.type, 7); assert.deepEqual(a.json.data.components, []); assert.match(a.json.data.content, /posted this by hand/);
  assert.equal(dispatched(a).length, 0, "Posted starts nothing");
  a = await send({ ...btn("licom", "999"), message: { content: "", embeds: [{ description: "post", fields: [{ name: "How", value: "x" }, { name: "First comment", value: "Full guide with the official sources: https://shortlist.ae/guides/x/" }] }] } });
  assert.equal(a.json.data.flags, 64); assert.equal(a.json.data.content, "Full guide with the official sources: https://shortlist.ae/guides/x/");
  assert.equal(dispatched(a).length, 0, "Copy comment starts nothing");
  a = await send(btn("blskip", "999"));
  assert.match(a.json.data.content, /skipped/); assert.equal(dispatched(a).length, 0);
}
// --- audit 21 Dec: functional fixes
{
  const SL = "1576571926720159924";
  const card = { content: "🎬 Reel", components: [{ type: 1, components: [{ type: 2, custom_id: "cover|888|a" }, { type: 2, custom_id: "publish|888|now" }, { type: 2, custom_id: "publish|888|uk_evening" }] },
    { type: 1, components: [{ type: 2, custom_id: "redo|888" }, { type: 2, custom_id: "kill|888" }] }] };
  // a publish tap takes the publish buttons off the card (no second job from a double tap); other buttons stay
  let a = await send({ ...btn("publish|888|now", SL), message: card });
  assert.equal(a.json.type, 7);
  assert.deepEqual(a.json.data.components.flatMap((r) => r.components.map((c) => c.custom_id)), ["cover|888|a", "redo|888", "kill|888"]);
  assert.match(a.json.data.content, /is publishing this reel now/);
  a = await send(btn("publish|../x|now", SL));
  assert.equal(dispatched(a).length, 0, "bad run id refused");
  // Kill takes a booked reel off the schedule; an unbooked one starts nothing
  queue = [{ run: "888", at: 1893456000 }];
  a = await send(btn("kill|888", SL));
  assert.deepEqual(dispatched(a), [{ wf: "publish.yml", ref: "main", inputs: { run_id: "888", when: "cancel", channel: "shortlist" } }]);
  queue = [];
  a = await send(btn("kill|888", SL));
  assert.equal(dispatched(a).length, 0);
  // Redo visuals on a storyboard channel goes through the storyboard again; the AI channel is unchanged
  a = await send(btn("redo|888", SL));
  assert.deepEqual(dispatched(a)[0].inputs, { mode: "full", script_url: "https://m/reels/shortlist/888/script.json", voice_run: "888", board: "make", channel: "shortlist" });
  assert.match(a.json.data.content, /storyboard/);
  // a typed date with a PK clock word and no time stays that day on a Dubai-first channel
  const far = new Date(Date.now() + 100 * 86400e3), [fy, fm, fd] = [far.getUTCFullYear(), far.getUTCMonth() + 1, far.getUTCDate()];
  const farIso = `${fy}-${String(fm).padStart(2, "0")}-${String(fd).padStart(2, "0")}`;
  const typed = (v, id = "spt|888||") => ({ type: 5, channel_id: SL, member: { user: { username: "fahad" } }, data: { custom_id: id, components: [{ type: 1, components: [{ custom_id: "text", value: v }] }] } });
  a = await send(typed(`${fd}/${fm}/${fy} PK`));
  assert.equal(a.json.data.components[0].components[0].options.find((o) => o.default).value, farIso);
  // a typing error keeps the day picked before
  a = await send(sel2(SL, "sp|d|888|2027-01-05|20|30", "other"));
  assert.equal(a.json.data.custom_id, "spt|888|20|30|2027-01-05");
  a = await send(typed("soon-ish", "spt|888|20|30|2027-01-05"));
  assert.match(a.json.data.content, /couldn't find a date/);
  assert.equal(a.json.data.components[0].components[0].options.find((o) => o.default)?.value, "2027-01-05");
  // a long /make topic does not break the reply (Discord's limit is 2000 characters)
  a = await send(cmd("make", [{ name: "topic", value: "x".repeat(2500) }]));
  assert.ok(a.json.data.content.length < 2000);
  assert.equal(dispatched(a)[0].inputs.topic.length, 2500);
  // /pause says it is every channel
  a = await send(cmd("pause", [], SL));
  assert.match(a.json.data.content, /every channel/);
  // GitHub refused: a reply posted as a new message does not get the card's buttons (no duplicate buttons)
  const ok = globalThis.fetch;
  globalThis.fetch = async (url, init = {}) => (String(url).includes("/dispatches") ? (calls.push({ url: String(url), body: JSON.parse(init.body) }), new Response("no", { status: 500 }))
    : (calls.push({ url: String(url), method: init.method, body: init.body ? JSON.parse(init.body) : null }), new Response("{}")));
  a = await send({ ...btn("rescout|0", SL), token: "tok", application_id: "app", message: card });
  let hooks = a.calls.filter((c) => c.url.includes("/webhooks/"));
  assert.equal(hooks.length, 1); assert.equal(hooks[0].method, "POST"); assert.equal(hooks[0].body.components, undefined);
  a = await send({ ...btn("approve|888", SL), token: "tok", application_id: "app", message: card });
  hooks = a.calls.filter((c) => c.url.includes("/webhooks/"));
  assert.equal(hooks.length, 1); assert.equal(hooks[0].method, "PATCH"); assert.equal(hooks[0].body.components.length, 2, "a stamped card gets its buttons back");
  globalThis.fetch = ok;
}
function sel2(channel_id, custom_id, v) { return { type: 3, channel_id, member: { user: { username: "fahad" } }, data: { custom_id, values: [v] } }; }
console.log("worker ok");
