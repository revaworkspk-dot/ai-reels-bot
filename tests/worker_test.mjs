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
// a footage channel (decision 216): /footage, ✂️ Re-cut and Retry go to footage.yml
map.channels.sales = { live: true, name: "Sales", discord_channel_id: "4242", storage: "sales/", slots: { pk_evening: "at the next Pakistan evening slot" }, pillars: ["property"], footage: true };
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
  if (String(url).includes("/reels/sales/") && String(url).includes("inputs.json"))
    return new Response(JSON.stringify({ workflow: "footage", channel: "sales", urls: "", note: "shorter", resume_run_id: "901", stray: "x" }));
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
// --- 🎞️ footage mode (decision 216)
{
  const FT = "4242", SIGNED = "https://cdn.discordapp.com/attachments/1/2/talk.mp4?ex=abc&is=def&hm=secret";
  const footage = (options, resolved, channel_id = FT) => ({ ...cmd("footage", options, channel_id), data: { name: "footage", options, resolved: { attachments: resolved } } });
  const atts = { a1: { id: "a1", filename: "talk.mp4", content_type: "video/mp4", url: SIGNED },
    a2: { id: "a2", filename: "IMG_0042.MOV", url: "https://cdn.discordapp.com/attachments/1/3/IMG_0042.MOV?ex=1" },
    a3: { id: "a3", filename: "price-list.pdf", content_type: "application/pdf", url: "https://cdn.discordapp.com/attachments/1/4/price-list.pdf" } };
  const logs = [], log0 = console.log;
  console.log = (...a) => logs.push(a.join(" "));
  r = await send(footage([{ name: "clip1", value: "a1" }, { name: "clip2", value: "a2" },
    { name: "link", value: " https://drive.google.com/file/d/XYZ/view?usp=sharing  https://www.dropbox.com/s/k/walk.mp4?dl=0 " },
    { name: "note", value: "keep under 40s,\n title: 5 marla plots ready" }], atts));
  console.log = log0;
  assert.deepEqual(dispatched(r), [{ wf: "footage.yml", ref: "main", inputs: { channel: "sales",
    urls: [SIGNED, atts.a2.url, "https://drive.google.com/file/d/XYZ/view?usp=sharing", "https://www.dropbox.com/s/k/walk.mp4?dl=0"].join("\n"),
    note: "keep under 40s, title: 5 marla plots ready" } }]);
  assert.equal(r.json.data.flags, 0); assert.match(r.json.data.content, /Got 4 clips/);
  assert.ok(!r.json.data.content.includes("cdn.discordapp.com") && !logs.some((l) => l.includes("cdn.discordapp.com")), "signed URLs never shown or logged");
  // a link alone is enough (big files): clip1 is optional in commands.json
  r = await send(footage([{ name: "link", value: "https://drive.google.com/file/d/XYZ/view" }], {}));
  assert.deepEqual(dispatched(r)[0].inputs, { channel: "sales", urls: "https://drive.google.com/file/d/XYZ/view", note: "" });
  assert.match(r.json.data.content, /Got 1 clip…/);
  // only in a footage channel
  r = await send(footage([{ name: "clip1", value: "a1" }], atts, "123"));
  assert.equal(dispatched(r).length, 0); assert.equal(r.json.data.flags, 64);
  assert.equal(r.json.data.content, "Use /footage in your sales channel.");
  // not a video / not a web link / nothing at all
  r = await send(footage([{ name: "clip1", value: "a1" }, { name: "clip2", value: "a3" }], atts));
  assert.equal(dispatched(r).length, 0); assert.match(r.json.data.content, /`price-list.pdf` is not a video/); assert.equal(r.json.data.flags, 64);
  r = await send(footage([{ name: "link", value: "drive.google.com/file/d/XYZ" }], {}));
  assert.equal(dispatched(r).length, 0); assert.match(r.json.data.content, /web links only/);
  r = await send(footage([], {}));
  assert.equal(dispatched(r).length, 0); assert.match(r.json.data.content, /at least one clip/);
  const cmdDef = JSON.parse(readFileSync(join(root, "worker/commands.json"), "utf8")).find((c) => c.name === "footage");
  assert.deepEqual(cmdDef.options.map((o) => [o.name, o.type]), [["clip1", 11], ["clip2", 11], ["clip3", 11], ["clip4", 11], ["link", 3], ["note", 3]]);
  assert.ok(cmdDef.description.length <= 100 && /link/.test(cmdDef.description));
  // ✂️ Re-cut: a box for the change, then footage.yml re-edits from the saved transcript
  r = await send(btn("recut|901", FT));
  assert.equal(r.json.type, 9); assert.equal(r.json.data.custom_id, "recutm|901");
  { const t = r.json.data.components[0].components[0];
    assert.ok(r.json.data.title.length <= 45 && t.label.length <= 45 && t.placeholder.length <= 100 && t.style === 2 && t.required); }
  r = await send({ type: 5, channel_id: FT, member: { user: { username: "fahad" } },
    data: { custom_id: "recutm|901", components: [{ type: 1, components: [{ custom_id: "text", value: "drop the prices part,\nmake it shorter" }] }] } });
  assert.deepEqual(dispatched(r), [{ wf: "footage.yml", ref: "main", inputs: { channel: "sales", resume_run_id: "901", note: "drop the prices part, make it shorter" } }]);
  assert.match(r.json.data.content, /re-cut/);
  // 🔁 Retry of a footage run -> footage.yml with only its own inputs; publish + kill work as on any reel
  r = await send(btn("retry|902", FT));
  assert.equal(r.calls[0].url, "https://m/reels/sales/902/inputs.json");
  assert.deepEqual(dispatched(r), [{ wf: "footage.yml", ref: "main", inputs: { note: "shorter", resume_run_id: "901", channel: "sales" } }]);
  r = await send(btn("publish|902|pk_evening", FT));
  assert.deepEqual(dispatched(r)[0].inputs, { run_id: "902", when: "pk_evening", channel: "sales" });
  for (const name of ["scout", "make", "fix"]) {  // no Scout / Writer / make-reel /fix in a footage channel
    r = await send(cmd(name, [], FT));
    assert.equal(dispatched(r).length, 0); assert.match(r.json.data.content, /\/footage/);
  }
  r = await send(btn("kill|902", FT));
  assert.equal(dispatched(r).length, 0); assert.match(r.json.data.content, /killed this reel/);
}
console.log("worker ok");
