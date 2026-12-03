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

let calls = [];
globalThis.fetch = async (url, init = {}) => {
  calls.push({ url: String(url), body: init.body ? JSON.parse(init.body) : null });
  if (String(url).includes("topics.json")) return new Response(JSON.stringify({ topics: [{ id: 142, title: "T", status: "suggested", scout_run: "55", idx: 2 }] }));
  if (String(url).includes("last_reel.json")) return new Response(JSON.stringify({ run_id: "777", title: "Reel T" }));
  if (String(url).includes("script.json")) return new Response(JSON.stringify({ narration: "[curious] Old words here for the test script." }));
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
console.log("worker ok");
