// Discord interactions endpoint: verifies requests from Discord and starts GitHub Actions jobs.
// One bot, many channels: every command/button acts on the channel profile of the Discord channel it was used in
// (channels.json is generated from channels/*/profile.json by the deploy workflow; unknown channels = the default).
import MAP from "./channels.json";

// Which profile does this interaction belong to? -> {id, name, storage, slots, pillars}
export function channelOf(i, map = MAP) {
  // buttons inside a thread (storyboard) report the thread's id: the thread's parent is the channel
  const ids = [i.channel_id, i.channel?.parent_id].filter(Boolean);
  const id = Object.keys(map.channels).find((c) => map.channels[c].discord_channel_id && ids.includes(map.channels[c].discord_channel_id)) || map.default;
  return { id, ...map.channels[id] };
}
const PING = 1, COMMAND = 2, COMPONENT = 3, MODAL_SUBMIT = 5;
const MSG = 4, DEFER_UPDATE = 6, UPDATE = 7, MODAL = 9;
const EPHEMERAL = 64;

const hex = (h) => new Uint8Array(h.match(/.{1,2}/g).map((b) => parseInt(b, 16)));

async function verify(req, body, env) {
  const sig = req.headers.get("X-Signature-Ed25519");
  const ts = req.headers.get("X-Signature-Timestamp");
  if (!sig || !ts) return false;
  const key = await crypto.subtle.importKey("raw", hex(env.DISCORD_PUBLIC_KEY), { name: "Ed25519" }, false, ["verify"]);
  return crypto.subtle.verify("Ed25519", key, hex(sig), new TextEncoder().encode(ts + body));
}

const json = (obj) => { const r = new Response(JSON.stringify(obj), { headers: { "content-type": "application/json" } }); r.obj = obj; return r; };
const reply = (content, ephemeral = true) => json({ type: MSG, data: { content, flags: ephemeral ? EPHEMERAL : 0, allowed_mentions: { parse: [] } } });
const stamp = (content) => json({ type: UPDATE, data: { content, components: [] } }); // keeps the embed, removes buttons

async function gh(env, path, method = "POST", body) {
  const r = await fetch(`https://api.github.com/repos/${env.GH_REPO}${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${env.GH_DISPATCH_TOKEN}`,
      Accept: "application/vnd.github+json",
      "User-Agent": "reels-bot-worker",
      "X-GitHub-Api-Version": "2022-11-28",
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!r.ok) console.log("github", path, r.status, await r.text());
  return r.ok;
}

const dispatch = (env, wf, inputs) => gh(env, `/actions/workflows/${wf}/dispatches`, "POST", { ref: "main", inputs });

// 20 Dec (audit): a button's reply removes its buttons before GitHub has said yes. When the job does not start (a GitHub
// error, an outage, a bad token) the owner is told and, for a button, the card gets its buttons back - never stranded.
// Only a reply that UPDATEd the card (stamp) is the card itself: a reply posted as a new message must not get the
// card's buttons too (that left two sets of buttons, audit 21 Dec) - it gets the warning as a follow-up instead.
async function told(env, i, ok) {
  if (ok || !i.token || !i.application_id) return ok;
  const hook = `https://discord.com/api/v10/webhooks/${i.application_id}/${i.token}`;
  const warn = "⚠️ That did not start - GitHub refused the job. Tap again in a minute.";
  await new Promise((r) => setTimeout(r, 0)); // the interaction's own reply is decided first (i.replyType)
  try {
    if (i.message?.components?.length && i.type === 3 && i.replyType === UPDATE) {
      await fetch(`${hook}/messages/@original`, { method: "PATCH", headers: { "content-type": "application/json" },
        body: JSON.stringify({ content: `${(i.message.content || "").slice(0, 1800)}\n${warn} The buttons are back.`, components: i.message.components }) });
    } else {
      await fetch(hook, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ content: warn, allowed_mentions: { parse: [] } }) });
    }
  } catch (e) { console.log("restore failed", String(e)); }
  return ok;
}
const dispatchFor = (i) => async (env, wf, inputs) => {
  let ok = await dispatch(env, wf, inputs);
  if (!ok) ok = await dispatch(env, wf, inputs); // one more try (a GitHub hiccup)
  return told(env, i, ok);
};

// A drafted channel ("enabled": false in its profile) has a Discord channel but must not start any job yet.
const notLive = (ch) => reply(`⏳ **${ch.name}** is set up but not switched on yet. Ask Claude to take it live (narrator pick first).`);

// The publishing queue (state/<ch>/publish_queue.json, written by pipeline/publish.py): read-only here.
async function queueOf(env, ch) {
  const q = await (await fetch(`${env.MEDIA_BASE}/state/${ch.storage}publish_queue.json?t=${Date.now()}`)).json().catch(() => []);
  return Array.isArray(q) ? q.filter((x) => x && x.run) : [];
}
const bookedWhen = (x, ch) => (x.at ? whenLabel(x.at, clocksOf(ch)) : `at the next ${String((ch.slots || {})[x.slot] || x.slot || "slot").replace(/^at the next /, "")}`);

async function onCommand(i, env, ctx) {
  const dispatch = dispatchFor(i);
  const ch = channelOf(i);
  if (ch.live === false) return notLive(ch);
  // Every job is started for this Discord channel's profile; files live under reels/<storage><run>/ and state/<storage>.
  const run = (env, inputs) => dispatch(env, "make-reel.yml", { ...inputs, channel: ch.id });
  const media = (env, rid, f) => `${env.MEDIA_BASE}/reels/${ch.storage}${rid}/${f}`;
  const topicLog = `${env.MEDIA_BASE}/state/${ch.storage}topics.json?t=${Date.now()}`;
  const who = i.member?.user?.username || i.user?.username || "someone";
  const opts = Object.fromEntries((i.data.options || []).map((o) => [o.name, o.value]));
  switch (i.data.name) {
    case "scout": {
      const count = String(Math.max(3, Math.min(10, Number(opts.count) || 5)));
      ctx.waitUntil(run(env, { mode: "scout", focus: opts.focus || "", count }));
      return reply(`🔭 Scouting ${count} fresh topics${opts.focus ? ` (focus: ${opts.focus})` : ""}… cards land here in ~3-5 min.`, false);
    }
    case "make":
      ctx.waitUntil(run(env, { mode: "script", topic: opts.topic }));
      return reply(`📝 Writing a script on **${String(opts.topic || "").slice(0, 300)}${String(opts.topic || "").length > 300 ? "…" : ""}**… it lands here for approval in ~5 min.`, false);
    // /pause and /resume switch the shared schedules (daily.yml, breaking.yml) off and on: every channel at once.
    case "pause":
      ctx.waitUntil(Promise.all(["daily.yml", "breaking.yml"].map((w) => gh(env, `/actions/workflows/${w}/disable`, "PUT"))).then((oks) => told(env, i, oks.every(Boolean))));
      return reply("⏸️ Daily scouting and breaking-news alerts paused for **every channel** (the schedule is shared). Use /resume to turn them back on.", false);
    case "resume":
      ctx.waitUntil(Promise.all(["daily.yml", "breaking.yml"].map((w) => gh(env, `/actions/workflows/${w}/enable`, "PUT"))).then((oks) => told(env, i, oks.every(Boolean))));
      return reply("▶️ Daily scouting and breaking-news alerts resumed for **every channel**.", false);
    case "status":
      return reply(`Runs: https://github.com/${env.GH_REPO}/actions`);
    case "topics": {
      const want = opts.status || "suggested";
      const reg = await (await fetch(topicLog)).json().catch(() => ({ topics: [] }));
      const list = (reg.topics || []).filter((t) => want === "all" || t.status === want).slice(-15).reverse();
      if (!list.length) return reply(`No topics with status **${want}** yet.`);
      const icon = { suggested: "💡", scripted: "📝", voiced: "🎙️", made: "🎬", published: "🚀" };
      const lines = list.map((t) => `${icon[t.status] || "•"} **#T-${t.id}** ${t.title}${t.reel ? ` · [reel](${t.reel})` : ""}`);
      const buttons = want === "made"
        ? list.slice(0, 10).filter((t) => t.runs && t.runs.made).map((t) => ({ type: 2, style: 3, label: `🚀 Publish #T-${t.id}`, custom_id: `publish|${t.runs.made}|now` }))
        : list.slice(0, 10).filter((t) => t.status === "suggested").map((t) => ({ type: 2, style: 1, label: `#T-${t.id} ${t.title}`.slice(0, 80), custom_id: `pick|${t.scout_run}|${t.idx}` }));
      const rows = [];
      for (let i = 0; i < buttons.length; i += 5) rows.push({ type: 1, components: buttons.slice(i, i + 5) });
      return json({ type: MSG, data: { embeds: [{ title: `Topics: ${want}`, description: lines.join("\n").slice(0, 4000), color: 0x39ff14 }], components: rows, allowed_mentions: { parse: [] } } });
    }
    case "pick": {
      const reg = await (await fetch(topicLog)).json().catch(() => ({ topics: [] }));
      const t = (reg.topics || []).find((x) => x.id === Number(opts.number));
      if (!t) return reply(`Topic #T-${opts.number} not found.`);
      ctx.waitUntil(run(env, { mode: "script", scout_url: media(env, t.scout_run, "scout.json"), pick: String(t.idx) }));
      return reply(`📝 Writing a script for **#T-${t.id} ${t.title}**… lands here in ~5 min.`, false);
    }
    case "scheduled": {  // what is booked, soonest first; choose one to move or cancel
      const q = await queueOf(env, ch);
      if (!q.length) return reply(`Nothing is scheduled for **${ch.name}**. Book a reel with 🗓️ Pick a time on its video card.`);
      const items = [...q].sort((a, b) => (a.at || 9e12) - (b.at || 9e12));
      const lines = items.slice(0, 20).map((x, n) => `${n + 1}. **${x.title || `reel ${x.run}`}** - ${bookedWhen(x, ch)}`);
      return json({ type: MSG, data: { flags: EPHEMERAL, allowed_mentions: { parse: [] },
        content: `🗓️ **Scheduled for ${ch.name}** (${q.length})\n${lines.join("\n")}${q.length > 20 ? `\n…and ${q.length - 20} more` : ""}`.slice(0, 2000),
        components: [{ type: 1, components: [{ type: 3, custom_id: "schpick", placeholder: "Choose one to move or cancel",
          options: items.slice(0, 25).map((x) => ({ value: String(x.run), label: String(x.title || `reel ${x.run}`).slice(0, 100), description: bookedWhen(x, ch).slice(0, 100) })) }] }] } });
    }
    case "profile":
      ctx.waitUntil(dispatch(env, "dial.yml", { channel: ch.id, action: "show" }));
      return reply(`🎛️ Fetching the **${ch.name}** profile… the card lands here in ~30 s.`, false);
    case "fix": {
      // /fix at:<seconds> change:<image|photo|redo> [text] [reel]: repair ONE shot of a finished reel, keep everything else.
      const at = Number(opts.at), kind = String(opts.change || ""), text = String(opts.text || "").replace(/\s*[;\n]+\s*/g, ", ").trim().slice(0, 400);
      if (kind !== "pages" && !(at >= 0 && at < 180)) return reply("Give the second you see the problem at, e.g. `/fix at:37 change:photo text:Dubai Chamber of Commerce building`.");
      if (kind === "pages") {
        let rid0 = String(opts.reel || "").replace(/\D/g, "");
        if (!rid0) rid0 = String((await (await fetch(`${env.MEDIA_BASE}/state/${ch.storage}last_reel.json?t=${Date.now()}`)).json().catch(() => ({}))).run_id || "");
        if (!rid0) return reply("I don't know which reel to fix yet. Add `reel:` with the number from the video link.");
        ctx.waitUntil(run(env, { mode: "full", resume_run_id: rid0, recapture: "true" }));
        return reply(`🛠️ **${who}** asked to capture every web page in the reel again (free). The new video lands here in ~12 min.`, false);
      }
      if ((kind === "image" || kind === "photo") && !text) {
        return reply(kind === "image" ? "Describe the new picture in `text`, e.g. `an American port with containers at sunrise`."
          : "Give search words for the real photo in `text`, e.g. `Dubai Chamber of Commerce building`.");
      }
      let rid = String(opts.reel || "").replace(/\D/g, ""), title = "";
      if (!rid) {
        const last = await (await fetch(`${env.MEDIA_BASE}/state/${ch.storage}last_reel.json?t=${Date.now()}`)).json().catch(() => ({}));
        rid = String(last.run_id || ""), title = last.title || "";
      }
      if (!rid) return reply("I don't know which reel to fix yet. Add `reel:` with the number from the video link (…/reels/…/**46422719749**/reel.mp4).");
      const inputs = { mode: "full", resume_run_id: rid, ...(kind === "redo" ? { regen_at: String(at) } : { fix: `${at}=${kind}:${text}` }) };
      ctx.waitUntil(run(env, inputs));
      const what = { image: `a new AI picture (${text}) · ~330 credits`, photo: `a real photo of "${text}" · free`, redo: "the same idea drawn again with today's rules · ~330 credits" }[kind];
      return reply(`🛠️ **${who}** is fixing **${at}s**${title ? ` of “${title}”` : ""}: ${what}. Voice, music and the other shots stay. `
        + "The new video lands here in ~12 min - wait for it before the next `/fix`, so fixes build on each other.", false);
    }
    case "dial": {
      // /dial <sub> ...: Discord sends the subcommand as the first option, with its own options inside.
      const sub = (i.data.options || [])[0] || {};
      const o = Object.fromEntries((sub.options || []).map((x) => [x.name, x.value]));
      const args = {
        pillar: [o.name, o.percent], tone: [o.tone], cta: [o.text], focus: [o.topic, o.scouts],
        series: [o.state, o.name], sensitivity: [o.level], reset: [],
        edit: [o.style], pace: [o.pace], visuals: [o.mix], length: [o.length],
      }[sub.name];
      if (!args) return reply("Unknown dial. Try /dial pillar, tone, cta, focus, series, sensitivity, edit, pace, visuals, length or reset.");
      if (sub.name === "pillar" && !ch.pillars.includes(String(o.name).toLowerCase())) {
        return reply(`Unknown pillar \`${o.name}\`. **${ch.name}** pillars: ${ch.pillars.map((p) => `\`${p}\``).join(", ")}`);
      }
      const inputs = sub.name === "reset"
        ? { channel: ch.id, action: "reset", who }
        : { channel: ch.id, action: "set", dial: sub.name, value: String(args[0] ?? ""), value2: String(args[1] ?? ""), who };
      ctx.waitUntil(dispatch(env, "dial.yml", inputs));
      const what = sub.name === "reset" ? "resetting every dial" : `changing **${sub.name}** → ${args.filter((a) => a !== undefined).join(" ")}`;
      return reply(`🎚️ **${who}** is ${what} for **${ch.name}**… the result (and the changelog entry) lands here in ~30 s.`, false);
    }
  }
  return reply("Unknown command.");
}

// ---- 🗓️ Pick a time (decision 210): any day up to 365 days ahead, any time, shown on the channel's clocks.
// The panel is private (only the person who tapped sees it). Discord buttons carry no memory, so the picks so far
// travel in every custom_id: sp|<field>|<run>|<day YYYY-MM-DD>|<hour>|<minute>. Times are the first clock's wall time.
const MIN_AHEAD = 600, MAX_AHEAD = 365 * 86400, PICK_DAYS = 23;
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const pad = (n) => String(n).padStart(2, "0");
const clocksOf = (ch) => (ch.clocks && ch.clocks.length ? ch.clocks : [{ zone: "Asia/Karachi", label: "PK" }]);
export function wall(ts, zone) {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-GB", { timeZone: zone, year: "numeric", month: "numeric", day: "numeric",
    hour: "numeric", minute: "numeric", hourCycle: "h23", weekday: "short" }).formatToParts(new Date(ts * 1000)).map((x) => [x.type, x.value]));
  return { y: +p.year, m: +p.month, d: +p.day, h: +p.hour % 24, mi: +p.minute, wd: p.weekday };
}
/** A wall time in a zone -> UTC seconds (two passes settle the zone's offset, summer time included). */
export function toUtc(y, m, d, h, mi, zone) {
  const want = Date.UTC(y, m - 1, d, h, mi) / 1000;
  let ts = want;
  for (let k = 0; k < 3; k++) { const w = wall(ts, zone); ts += want - Date.UTC(w.y, w.m - 1, w.d, w.h, w.mi) / 1000; }
  return ts;
}
const hm = (w) => `${w.h % 12 || 12}${w.mi ? ":" + pad(w.mi) : ""} ${w.h < 12 ? "AM" : "PM"}`;
const dayOf = (w) => `${w.wd} ${w.d} ${MON[w.m - 1]}`;
const iso = (w) => `${w.y}-${pad(w.m)}-${pad(w.d)}`;
/** "Sat 14 Mar 2027, 8:30 PM Dubai · 9:30 PM PK" (the same words as pipeline/schedule.py fmt). */
export function whenLabel(ts, clocks) {
  let first = "";
  return clocks.map((c, n) => {
    const w = wall(ts, c.zone);
    if (n === 0) { first = dayOf(w); return `${first} ${w.y}, ${hm(w)} ${c.label}`; }
    return `${hm(w)} ${c.label}${dayOf(w) !== first ? ` (${dayOf(w)})` : ""}`;
  }).join(" · ");
}
const ZONE_WORDS = { pk: "Asia/Karachi", pkt: "Asia/Karachi", pakistan: "Asia/Karachi", karachi: "Asia/Karachi", lahore: "Asia/Karachi",
  dubai: "Asia/Dubai", uae: "Asia/Dubai", gst: "Asia/Dubai", "abu dhabi": "Asia/Dubai", uk: "Europe/London", london: "Europe/London",
  "new york": "America/New_York", et: "America/New_York", est: "America/New_York", edt: "America/New_York" };
/** Typed date and time -> UTC seconds, or an error. "14 Mar 2027 20:30", "14/03/2027 8:30 pm", "2027-03-14 20:30",
 *  "14 Mar 8pm" (the next 14 March), "tomorrow 9pm"; a clock word (PK, Dubai, ...) switches the clock. Day comes before month. */
export function parseTyped(text, clocks, now = Date.now() / 1000) {
  let t = ` ${String(text).toLowerCase().replace(/[,]/g, " ").replace(/\s+/g, " ").trim()} `;
  let zone = clocks[0].zone;
  for (const c of clocks) { const re = new RegExp(`\\s${c.label.toLowerCase()}(\\s+time)?\\s`); if (re.test(t)) { zone = c.zone; t = t.replace(re, " "); } }
  for (const [word, z] of Object.entries(ZONE_WORDS)) { const re = new RegExp(`\\s${word}(\\s+time)?\\s`); if (re.test(t)) { zone = z; t = t.replace(re, " "); } }
  let h = null, mi = 0;
  const cands = (t.match(/\s(\d{1,2})(?:[:.](\d{2}))?\s?(am|pm)?(?=\s)/g) || []).map((x) => x.trim());
  const tm = cands.find((x) => /:|am|pm/.test(x)) || cands.find((x) => /\./.test(x));
  if (tm) {
    const [, hh, mm, ap] = tm.match(/^(\d{1,2})(?:[:.](\d{2}))?\s?(am|pm)?$/);
    h = +hh; mi = +(mm || 0);
    if (ap === "pm" && h < 12) h += 12;
    if (ap === "am" && h === 12) h = 0;
    if (h > 23 || mi > 59) return { error: `“${tm}” is not a time` };
    t = t.replace(` ${tm} `, " ").replace(tm, " ");
  }
  const today = wall(now, zone);
  let y = null, m = null, d = null, mt;
  if (/\btoday\b/.test(t)) ({ y, m, d } = today);
  else if (/\btomorrow\b/.test(t)) ({ y, m, d } = wall(now + 86400, zone));
  else if ((mt = t.match(/\b(sun|mon|tue|wed|thu|fri|sat)[a-z]*\b/)) && !/\d{1,2}\s*[/.-]|\d\s+[a-z]{3}|[a-z]{3}\s+\d/.test(t.replace(mt[0], ""))) {
    const want = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"].indexOf(mt[1]);  // the next such day (today if its time is still ahead)
    for (let k = 0; k < 8; k++) { const w = wall(now + k * 86400, zone);
      if (["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(w.wd) === want && toUtc(w.y, w.m, w.d, h ?? 23, h === null ? 59 : mi, zone) > now) { ({ y, m, d } = w); break; } }
  }
  else if ((mt = t.match(/\b(\d{4})-(\d{1,2})-(\d{1,2})\b/))) [y, m, d] = [+mt[1], +mt[2], +mt[3]];
  else if ((mt = t.match(/\b(\d{1,2})[/.-](\d{1,2})(?:[/.-](\d{2,4}))?\b/))) [d, m, y] = [+mt[1], +mt[2], mt[3] ? +mt[3] : null];
  else if ((mt = t.match(/\b(\d{1,2})(?:st|nd|rd|th)?\s+([a-z]{3,9})(?:\s+(\d{4}))?\b/) || t.match(/\b([a-z]{3,9})\s+(\d{1,2})(?:st|nd|rd|th)?(?:\s+(\d{4}))?\b/))) {
    const [a, b] = /^\d/.test(mt[1]) ? [mt[1], mt[2]] : [mt[2], mt[1]];
    const mon = MON.findIndex((x) => b.startsWith(x.toLowerCase()));
    if (mon < 0) return { error: `“${b}” is not a month` };
    [d, m, y] = [+a, mon + 1, mt[3] ? +mt[3] : null];
  }
  if (!d || !m) return { error: "I couldn't find a date. Try `14 Mar 2027 20:30` or `14/03/2027 8:30 pm`." };
  if (y !== null && y < 100) y += 2000;
  if (m < 1 || m > 12 || d < 1 || d > 31) return { error: "That date does not exist." };
  if (y === null) { y = today.y; if (toUtc(y, m, d, 23, 59, zone) < now) y += 1; }
  const back = new Date(Date.UTC(y, m - 1, d));
  if (back.getUTCDate() !== d) return { error: "That date does not exist." };
  return { ts: toUtc(y, m, d, h ?? 0, mi, zone), timed: h !== null, day: `${y}-${pad(m)}-${pad(d)}` };
}

function pickerData(ch, run, day, h, m, note = "") {
  const clocks = clocksOf(ch), c0 = clocks[0], now = Date.now() / 1000, today = wall(now, c0.zone);
  const id = (f, dd = day, hh = h, mm = m) => `sp|${f}|${run}|${dd}|${hh}|${mm}`;
  const days = [];
  for (let k = 0; k < PICK_DAYS; k++) { const w = wall(toUtc(today.y, today.m, today.d, 12, 0, c0.zone) + k * 86400, c0.zone);
    days.push({ value: iso(w), label: `${k === 0 ? "Today · " : k === 1 ? "Tomorrow · " : ""}${dayOf(w)}${w.y !== today.y ? " " + w.y : ""}` }); }
  if (day && !days.some((o) => o.value === day)) { const [y, mo, d] = day.split("-").map(Number), w = wall(toUtc(y, mo, d, 12, 0, c0.zone), c0.zone);
    days.unshift({ value: day, label: `${dayOf(w)} ${w.y}` }); }
  days.push({ value: "other", label: "✍️ Another date (type it)…", description: "Any day up to 365 days ahead" });
  const [y, mo, d] = (day || iso(today)).split("-").map(Number);
  const hours = Array.from({ length: 24 }, (_, hh) => { const ts = toUtc(y, mo, d, hh, 0, c0.zone);
    return { value: String(hh), label: clocks.map((c) => `${hm(wall(ts, c.zone))} ${c.label}`).join(" · ") }; });
  const mins = ["0", "15", "30", "45"]; if (m !== "" && !mins.includes(String(m))) mins.push(String(m));
  const sel = (f, placeholder, options, cur) => ({ type: 1, components: [{ type: 3, custom_id: id(f), placeholder,
    options: options.map((o) => ({ ...o, default: cur !== "" && String(cur) === o.value })) }] });
  const done = day && h !== "" && m !== "";
  const ts = done ? toUtc(y, mo, d, +h, +m, c0.zone) : 0, ok = done && ts >= now + MIN_AHEAD && ts <= now + MAX_AHEAD;
  const why = done && !ok ? (ts < now + MIN_AHEAD ? "⚠️ That time has passed or is less than 10 minutes away." : "⚠️ That is more than 365 days away.") : "";
  return { flags: EPHEMERAL, allowed_mentions: { parse: [] },
    content: [`🗓️ **Pick a time** - day, hour and minutes on the **${c0.label}** clock${clocks.length > 1 ? ` (${clocks.slice(1).map((c) => c.label).join(", ")} shown alongside)` : ""}.`,
      done ? `**${whenLabel(ts, clocks)}**` : "", why, note].filter(Boolean).join("\n"),
    components: [sel("d", "Day", days, day), sel("h", "Hour", hours, h),
      sel("m", "Minutes", mins.map((x) => ({ value: x, label: `:${pad(x)}` })), m),
      { type: 1, components: [{ type: 2, style: 3, label: "✅ Book this time", custom_id: ok ? `schok|${run}|${ts}` : `schok|${run}|0`, disabled: !ok }] }] };
}
const typeModal = (run, h, m, label, day = "") => json({ type: MODAL, data: { custom_id: `spt|${run}|${h}|${m}${day ? `|${day}` : ""}`, title: "Type the date and time",
  components: [{ type: 1, components: [{ type: 4, custom_id: "text", style: 1, required: true, max_length: 60,
    label: `Date and time (${label} time)`.slice(0, 45), placeholder: "e.g. 14 Mar 2027 20:30 · 14/03/2027 8:30 pm · 2 Jan 9am PK" }] }] } });

async function onPicker(i, env, ctx, ch) {
  const dispatch = dispatchFor(i);
  const [, field, run, day0, h0, m0] = i.data.custom_id.split("|");
  const v = String(i.data.values?.[0] ?? "");
  let day = day0, h = h0, m = m0;
  if (field === "d") { if (v === "other") return typeModal(run, h, m, clocksOf(ch)[0].label, day0); day = v; }
  if (field === "h") h = v;
  if (field === "m") m = v;
  return json({ type: UPDATE, data: pickerData(ch, run, day, h, m) });
}

async function onButton(i, env, ctx) {
  const dispatch = dispatchFor(i);
  const ch = channelOf(i);
  if (ch.live === false) return notLive(ch);
  const run = (env, inputs) => dispatch(env, "make-reel.yml", { ...inputs, channel: ch.id });
  const media = (env, rid, f) => `${env.MEDIA_BASE}/reels/${ch.storage}${rid}/${f}`;
  const [action, rid, arg, extra] = i.data.custom_id.split("|");
  const who = i.member?.user?.username || i.user?.username || "someone";
  if (action === "sp") return onPicker(i, env, ctx, ch);
  switch (action) {
    case "sched":  // 🗓️ Pick a time / ↔️ Move: the private picker
      if (!/^\d{1,20}$/.test(rid)) return reply("Unknown reel.");
      return json({ type: MSG, data: pickerData(ch, rid, "", "", "") });
    case "schok": {
      const ts = Number(arg), now = Date.now() / 1000;
      if (!/^\d{1,20}$/.test(rid) || !(ts >= now + MIN_AHEAD) || ts > now + MAX_AHEAD) return json({ type: UPDATE, data: pickerData(ch, rid, "", "", "", "⚠️ That time is no longer possible - pick again.") });
      ctx.waitUntil(dispatch(env, "publish.yml", { run_id: rid, when: `at:${ts}`, channel: ch.id }));
      return json({ type: UPDATE, data: { content: `🗓️ **${who}** booked this reel for **${whenLabel(ts, clocksOf(ch))}**. The confirmation (with ↔️ Move and ❌ Cancel) lands in the channel in about a minute.`, components: [] } });
    }
    case "unsched":
      if (!/^\d{1,20}$/.test(rid)) return reply("Unknown reel.");
      ctx.waitUntil(dispatch(env, "publish.yml", { run_id: rid, when: "cancel", channel: ch.id }));
      return json({ type: UPDATE, data: { content: `${i.message?.content || ""}\n❌ **${who}** took this reel off the schedule - nothing will be posted.`.slice(0, 2000), components: [] } });
    case "schpick": {  // /scheduled: one booked reel chosen from the list
      const run = String(i.data.values?.[0] || "");
      if (!/^\d{1,20}$/.test(run)) return reply("Unknown reel.");
      const q = await queueOf(env, ch), item = q.find((x) => String(x.run) === run);
      if (!item) return reply("That reel is not booked any more.");
      return json({ type: MSG, data: { flags: EPHEMERAL, allowed_mentions: { parse: [] }, content: `🗓️ **${item.title || `reel ${run}`}**\nGoes out ${bookedWhen(item, ch)}.`,
        components: [{ type: 1, components: [{ type: 2, style: 1, label: "↔️ Move", custom_id: `sched|${run}` }, { type: 2, style: 4, label: "❌ Cancel", custom_id: `unsched|${run}` }] }] } });
    }
    case "pick":
      ctx.waitUntil(run(env, { mode: "script", scout_url: media(env, rid, "scout.json"), pick: String(arg) }));
      return stamp(`✅ **${who}** picked topic ${Number(arg) + 1}. Writing + fact-checking the script…`);
    case "rescout":
      ctx.waitUntil(run(env, { mode: "scout" }));
      return reply(`➕ **${who}** asked for more topics. Scouting fresh ones (skipping everything already shown)…`, false);
    case "hookp": {  // 🪝 Use hook n (channels with hook options, decision 239): swapped in code, nothing else rewritten, no credits
      if (!/^\d{1,20}$/.test(rid) || !/^[0-4]$/.test(arg || "")) return reply("Unknown hook.");
      ctx.waitUntil(run(env, { mode: "script", script_url: media(env, rid, "script.json"), edits: JSON.stringify({ hook: Number(arg) }) }));
      return stamp(`🪝 **${who}** picked hook ${Number(arg) + 1}. A new script card with that opening lands here in ~3 min (no credits).`);
    }
    case "approve":
      ctx.waitUntil(run(env, { mode: "voice", script_url: media(env, rid, "script.json") }));
      return stamp(`✅ **${who}** approved the script. Recording the voice preview (~2 min, ~800 credits)…`);
    case "voiceok":
      // storyboard channels: gather the pictures and post them for approval first (no render yet)
      ctx.waitUntil(run(env, { mode: "full", script_url: media(env, rid, "script.json"), voice_run: rid, ...(ch.storyboard ? { board: "make" } : {}) }));
      if (ch.storyboard) return stamp(`${arg === "prev" ? "⏪" : "✅"} **${who}** approved the voice. Gathering the pictures - each one lands in a storyboard thread for you to check before the video is made (~10 min)…`);
      return stamp(arg === "prev" ? `⏪ **${who}** chose the previous take. Generating visuals + rendering on that voice and its music (~12 min)…`
        : `✅ **${who}** approved the voice. Generating visuals + rendering on this voice (~12 min)…`);
    case "voicere":
    {
      // extra: "keep" = keep this take's music (new voice only), "new" = new voice + new music; old buttons have none -> new
      const keep = extra === "keep";
      ctx.waitUntil(run(env, { mode: "voice", script_url: media(env, rid, "script.json"), voice_style: arg,
        ...(keep ? { music_run: rid } : {}), prev_voice_run: rid }));
      const what = arg === "energy" ? "a more energetic take" : arg === "calm" ? "a calmer take" : "a fresh take";
      return stamp(`🎙️ **${who}** asked for ${what}${keep ? " (same music, ~600 credits)" : " + new music (~1,100 credits)"}. Re-recording…`);
    }
    case "revise":
      ctx.waitUntil(run(env, { mode: "script", revise_url: media(env, rid, "script.json"), feedback: arg }));
      return stamp(`✏️ **${who}** requested changes (${arg}). Rewriting…`);
    case "redo":
      // keep the approved voice + music (saved with this reel) - only the pictures, stickers and covers are redone
      ctx.waitUntil(run(env, { mode: "full", script_url: media(env, rid, "script.json"), voice_run: rid, ...(ch.storyboard ? { board: "make" } : {}) }));
      if (ch.storyboard) return stamp(`🎨 **${who}** asked for new visuals. Same voice and music; the new pictures land in a storyboard thread for you to check before the video is made (~10 min)…`);
      return stamp(`🎨 **${who}** asked for new visuals. Same voice and music, new pictures (~25 min, uses image credits)…`);
    case "retry":
      // Start a fresh run on the latest code with the failed run's original inputs (a plain re-run reuses old code).
      ctx.waitUntil((async () => {
        const r = await fetch(media(env, rid, "inputs.json"));
        if (r.ok) {
          const inputs = Object.fromEntries(Object.entries(await r.json()).filter(([, v]) => v !== "" && v !== null).map(([k, v]) => [k, String(v)]));
          await run(env, inputs); // `run` sets channel to the one the button was tapped in
        } else {
          await gh(env, `/actions/runs/${rid}/rerun-failed-jobs`);
        }
      })());
      return stamp(`🔁 **${who}** is retrying on the latest code…`);
    case "cover":
      ctx.waitUntil(dispatch(env, "set-cover.yml", { run_id: rid, choice: arg, channel: ch.id }));
      return reply(`🖼️ **${who}** picked **Cover ${String(arg).toUpperCase()}** - it'll be the Instagram and Facebook cover when this reel is published (YouTube picks its own frame).`, false);
    case "edit": {
      // ✍️ Edit words: a text box pre-filled with the script's narration (tags included); the owner's text is used word for word
      const sc = await (await fetch(media(env, rid, "script.json"))).json().catch(() => null);
      if (!sc?.narration) return reply("I couldn't load this script - try again in a minute.");
      return json({ type: MODAL, data: { custom_id: `editm|${rid}`, title: "Edit the script (exact words)",
        components: [{ type: 1, components: [{ type: 4, custom_id: "text", style: 2, required: true, min_length: 20, max_length: 4000,
          label: "Narration - change anything", value: String(sc.narration).slice(0, 4000),
          placeholder: "Keep voice tags like [curious] [serious] [warm] where you want them" }] }] } });
    }
    // ---- storyboard: one card per shot (custom_id sb*|<board>|<shot index>)
    case "sbk":
      return json({ type: UPDATE, data: { content: `${i.message?.content || ""}\n✅ **Kept** by ${who}`.slice(0, 2000), components: [] } });
    case "sbr":
      ctx.waitUntil(run(env, { mode: "full", resume_run_id: rid, board: `shot:${arg}:redo` }));
      return json({ type: UPDATE, data: { content: `${i.message?.content || ""}\n⏳ ${who} asked for a new attempt - queued; this card updates in ~3 min (changes run one after another, none is dropped).`.slice(0, 2000) } });
    case "sbq":  // "Use <k>": one of the other real pictures on the card's contact sheet (decision 272)
      if (!/^\d{1,2}$/.test(String(extra || ""))) return reply("Nothing to do.");
      ctx.waitUntil(run(env, { mode: "full", resume_run_id: rid, board: `shot:${arg}:pick`, feedback: String(extra) }));
      return json({ type: UPDATE, data: { content: `${i.message?.content || ""}\n⏳ ${who} picked choice ${extra} - this card updates in ~3 min.`.slice(0, 2000) } });
    case "sbn":  // cover: words on the texture only
      ctx.waitUntil(run(env, { mode: "full", resume_run_id: rid, board: `shot:${arg}:nohero` }));
      return json({ type: UPDATE, data: { content: `${i.message?.content || ""}\n⏳ ${who}: cover without the cut-out - queued; this card updates in ~3 min.`.slice(0, 2000) } });
    case "sbc":
    case "sbp":
    case "sbb":  // ban: the picture is never used again, by any reel (decision 203)
      return json({ type: MODAL, data: { custom_id: `${action}m|${rid}|${arg}`,
        title: { sbc: "What should change in this shot?", sbp: "Real photo of…", sbb: "Ban this picture for good" }[action],
        components: [{ type: 1, components: [{ type: 4, custom_id: "text", style: action === "sbp" ? 1 : 2, required: true, max_length: 400,
          // Discord limits: label <= 45 chars, placeholder <= 100 (a longer label makes the box fail to open)
          label: { sbc: "What should change?", sbp: "Search words", sbb: "Which picture, and why?" }[action],
          placeholder: { sbc: "e.g. make it a document graphic: Financial Services Permission, stamp Granted",
            sbp: "e.g. Al Maryah Island Abu Dhabi", sbb: "e.g. ADGM - it shows the Galleria mall, not ADGM" }[action] }] }] } });
    case "sbw":  // 🌐 Record a website (decision 232): the page on a phone, scrolled like a person, becomes this shot's clip
      return json({ type: MODAL, data: { custom_id: `sbwm|${rid}|${arg}`, title: "Record a website",
        components: [{ type: 1, components: [{ type: 4, custom_id: "url", style: 1, required: true, max_length: 1000,
          label: "Link of the page", placeholder: "e.g. https://www.difc.ae/business" }] },
        { type: 1, components: [{ type: 4, custom_id: "focus", style: 1, required: false, max_length: 200,
          label: "Focus words (optional)", placeholder: "the line it should stop on, e.g. Innovation Licence" }] },
        { type: 1, components: [{ type: 4, custom_id: "tap", style: 1, required: false, max_length: 80,
          label: "Tap (optional)", placeholder: "a link or button to press, e.g. Apply now (forms are never sent)" }] }] } });
    case "sbgo":
      ctx.waitUntil(run(env, { mode: "full", resume_run_id: rid, board: "render" }));
      return stamp(`🎬 **${who}** is rendering the video from the storyboard (~10 min). It lands in the channel as usual.`);
    // ---- articles made from reels (article.yml, decision 218): the card has Approve / Change / Skip, then Go live
    case "artok":
      if (!/^\d{1,20}$/.test(rid)) return reply("Unknown article.");
      ctx.waitUntil(dispatch(env, "article.yml", { channel: ch.id, run_id: rid, mode: "approve" }));
      return stamp(`✅ **${who}** approved the article. Adding it to the website and the preview (~5 min)…`);
    case "artch":
      if (!/^\d{1,20}$/.test(rid)) return reply("Unknown article.");
      return json({ type: MODAL, data: { custom_id: `artchm|${rid}`, title: "What should change?",
        components: [{ type: 1, components: [{ type: 4, custom_id: "text", style: 2, required: true, max_length: 1000,
          label: "Your change (the rest is kept)", placeholder: "e.g. lead with the fees table; drop the logo; shorter intro" }] }] } });
    case "artskip":
      return stamp(`⏭️ **${who}** skipped this article. Nothing goes on the website.`);
    case "artrv":  // ✅ Reviewed by Sara: her name and the date go on the live guide (decision 248)
      if (!/^\d{1,20}$/.test(rid)) return reply("Unknown article.");
      ctx.waitUntil(dispatch(env, "article.yml", { channel: ch.id, run_id: rid, mode: "reviewed" }));
      return stamp(`✅ **${who}** marked the article as reviewed. Updating the live page (~4 min)…`);
    case "artlive":
      if (!/^\d{1,20}$/.test(rid)) return reply("Unknown article.");
      ctx.waitUntil(dispatch(env, "article.yml", { channel: ch.id, run_id: rid, mode: "live" }));
      return stamp(`🌐 **${who}** is publishing the website live (~3 min).`);
    // ---- question guides bank (guide-bank.yml, decision 314): one card per drafted question; custom_id gb*|<question number>
    case "gbpub":
    case "gbrv":
    case "gbskip": {
      if (!/^\d{1,3}$/.test(rid)) return reply("Unknown guide.");
      const mode = { gbpub: "publish", gbrv: "reviewed", gbskip: "skip" }[action];
      ctx.waitUntil(dispatch(env, "guide-bank.yml", { channel: ch.id, mode, items: rid }));
      return stamp({ publish: `🌐 **${who}** is publishing guide #${rid} on the website (~5 min).`,
        reviewed: `✅ **${who}** marked guide #${rid} as reviewed. The reviewer's name and the date go on the page, then it goes live (~5 min).`,
        skip: `⏭️ **${who}** skipped guide #${rid}. Nothing goes on the website.` }[mode]);
    }
    case "gbreel":  // the one step with ElevenLabs credits: the voice preview of the stored, checked reel script
      if (!/^\d{1,3}$/.test(rid)) return reply("Unknown guide.");
      ctx.waitUntil(run(env, { mode: "voice", script_url: `${env.MEDIA_BASE}/state/${ch.storage}guide-bank/${rid.padStart(3, "0")}/script.json` }));
      return stamp(`🎙️ **${who}** is making the reel for guide #${rid}. Recording the voice preview (~2 min, ~800 credits)…`);
    case "gbch":
      if (!/^\d{1,3}$/.test(rid)) return reply("Unknown guide.");
      return json({ type: MODAL, data: { custom_id: `gbchm|${rid}`, title: "What should change in this guide?",
        components: [{ type: 1, components: [{ type: 4, custom_id: "text", style: 2, required: true, max_length: 1000,
          label: "Your change (the rest is kept)", placeholder: "e.g. add the Abu Dhabi rule; shorter intro; a fees table" }] }] } });
    // ---- backlink drafts (backlinks.yml, decision 260): the bot only drafts; a person posts by hand
    case "blcopy": {  // 📋 Copy text: the draft alone, privately, so a long-press / select-all copies exactly it
      const text = String(i.message?.embeds?.[0]?.description || "").trim();
      return reply(text ? text.slice(0, 2000) : "This card has no draft text.");
    }
    case "licom": {  // 📋 Copy comment on a LinkedIn pack (decision 262): the first-comment text alone, privately
      const field = (i.message?.embeds?.[0]?.fields || []).find((f) => f.name === "First comment");
      return reply(field?.value ? String(field.value).slice(0, 2000) : "This card has no comment text.");
    }
    case "blok":
      return stamp(`✅ **${who}** posted this by hand.`); // backlink drafts and LinkedIn packs
    case "blskip":
      return stamp(`⏭️ **${who}** skipped this one.`);
    case "kill": {
      if (/^\d{1,20}$/.test(rid)) {  // a booked reel is taken off the schedule too (nothing is posted)
        ctx.waitUntil((async () => {
          if ((await queueOf(env, ch)).some((x) => String(x.run) === rid)) await dispatch(env, "publish.yml", { run_id: rid, when: "cancel", channel: ch.id });
        })());
      }
      return stamp(`❌ **${who}** killed this reel.`);
    }
    case "publish": {
      if (!/^\d{1,20}$/.test(rid)) return reply("Unknown reel.");
      const when = arg || "now";
      ctx.waitUntil(dispatch(env, "publish.yml", { run_id: rid, when, channel: ch.id }));
      const label = { now: "now", ...ch.slots }[when] || when;
      // the publish buttons go (a second tap would start a second job); the card's other buttons stay
      const rows = (i.message?.components || []).map((row) => ({ ...row, components: (row.components || []).filter((c) => !String(c.custom_id || "").startsWith("publish|")) }))
        .filter((row) => row.components.length);
      return json({ type: UPDATE, data: { content: `${i.message?.content || ""}\n🚀 **${who}** is publishing this reel ${label} to YouTube, Instagram and Facebook. Links will be posted here.`.trim().slice(0, 2000), components: rows } });
    }
  }
  return reply("Unknown button.");
}

/** A public http(s) page address, or "" (decision 232). */
export function recordLink(v) {
  let u = String(v || "").trim();
  if (u && !/^https?:\/\//i.test(u)) u = `https://${u}`;
  let p; try { p = new URL(u); } catch { return ""; }
  const h = p.hostname.toLowerCase();
  if (!/^https?:$/.test(p.protocol) || !h.includes(".") || u.length > 1000 || /\s/.test(u) || p.username || p.password) return "";
  if (h === "localhost" || /\.(local|internal|localhost)$/.test(h) || /^\[|^(10|127|0)\.|^192\.168\.|^169\.254\.|^172\.(1[6-9]|2\d|3[01])\./.test(h)) return "";
  return p.href;
}

async function onModal(i, env, ctx) {
  const dispatch = dispatchFor(i);
  const ch = channelOf(i);
  if (ch.live === false) return notLive(ch);
  const [action, rid, arg] = i.data.custom_id.split("|");
  const who = i.member?.user?.username || i.user?.username || "someone";
  const raw = String(i.data.components?.[0]?.components?.[0]?.value || "");
  if (action === "spt") {  // 🗓️ typed date (and maybe time) -> back to the picker with it filled in
    const clocks = clocksOf(ch), got = parseTyped(raw, clocks);
    const [, , h0, m0, day0] = i.data.custom_id.split("|");
    const keepDay = /^\d{4}-\d{2}-\d{2}$/.test(day0 || "") ? day0 : "";
    if (got.error) return json({ type: UPDATE, data: pickerData(ch, rid, keepDay, h0 || "", m0 || "", `⚠️ ${got.error}`) });
    if (!got.timed) return json({ type: UPDATE, data: pickerData(ch, rid, got.day, h0 || "", m0 || "") });  // the day as typed
    const w = wall(got.ts, clocks[0].zone);  // a typed time on another clock: the first clock's day and hour
    return json({ type: UPDATE, data: pickerData(ch, rid, iso(w), String(w.h), String(w.mi)) });
  }
  if (action === "editm") {  // exact words: one line, nothing else rewritten
    const narration = raw.replace(/\s+/g, " ").trim().slice(0, 4000);
    if (narration.length < 20) return reply("That script is empty - nothing changed.");
    ctx.waitUntil(dispatch(env, "make-reel.yml", { mode: "script", script_url: `${env.MEDIA_BASE}/reels/${ch.storage}${rid}/script.json`,
      edits: JSON.stringify({ narration }), channel: ch.id }));
    return reply(`✍️ **${who}** edited the script. A new card with exactly these words lands here in ~3 min - nothing else is rewritten.`, false);
  }
  if (action === "artchm") {  // ✏️ Change on an article card: redraft with the owner's comment
    const fb = raw.replace(/\s+/g, " ").trim().slice(0, 1000);
    if (!fb || !/^\d{1,20}$/.test(rid)) return reply("Nothing to change.");
    ctx.waitUntil(dispatch(env, "article.yml", { channel: ch.id, run_id: rid, mode: "change", feedback: fb }));
    return json({ type: UPDATE, data: { content: `${i.message?.content || ""}\n✏️ ${who}: “${fb.slice(0, 300)}” - a new draft lands here in ~10 min.`.slice(0, 2000), components: [] } });
  }
  if (action === "gbchm") {  // ✏️ Change on a guide bank card: the guide is written again with the owner's comment (reel script kept)
    const fb = raw.replace(/\s+/g, " ").trim().slice(0, 1000);
    if (!fb || !/^\d{1,3}$/.test(rid)) return reply("Nothing to change.");
    ctx.waitUntil(dispatch(env, "guide-bank.yml", { channel: ch.id, mode: "change", items: rid, feedback: fb }));
    return json({ type: UPDATE, data: { content: `${i.message?.content || ""}\n✏️ ${who}: “${fb.slice(0, 300)}” - a new draft of guide #${rid} lands here in ~30 min.`.slice(0, 2000), components: [] } });
  }
  if (action === "sbwm") {  // 🌐 Record a website: only a public http(s) link; the bot checks it again and never gets past a sign-in
    const url = recordLink(raw), focus = String(i.data.components?.[1]?.components?.[0]?.value || "").replace(/\s+/g, " ").trim().slice(0, 200),
      tap = String(i.data.components?.[2]?.components?.[0]?.value || "").replace(/\s+/g, " ").trim().slice(0, 80);
    if (!url || !/^\d{1,20}$/.test(rid) || !/^\d{1,3}$/.test(arg || "")) return reply("That is not a public web address - paste the full link, e.g. https://www.difc.ae/business");
    ctx.waitUntil(dispatch(env, "make-reel.yml", { mode: "full", resume_run_id: rid, board: `shot:${arg}:record`,
      feedback: JSON.stringify({ record_url: url, ...(focus ? { focus } : {}), ...(tap ? { tap } : {}) }), channel: ch.id }));
    return json({ type: UPDATE, data: { content: `${i.message?.content || ""}\n⏳ ${who}: recording ${new URL(url).hostname.replace(/^www\./, "")}${focus ? ` (stops on “${focus}”)` : ""}${tap ? ` (taps “${tap}”)` : ""} - queued; this card updates in ~4 min.`.slice(0, 2000) } });
  }
  const text = raw.replace(/\s*[\n;]+\s*/g, " ").trim().slice(0, 400);
  if (!text || !["sbcm", "sbpm", "sbbm"].includes(action)) return reply("Nothing to do.");
  const kind = { sbcm: "comment", sbpm: "photo", sbbm: "ban" }[action];
  ctx.waitUntil(dispatch(env, "make-reel.yml", { mode: "full", resume_run_id: rid, board: `shot:${arg}:${kind}`, feedback: text, channel: ch.id }));
  return json({ type: UPDATE, data: { content: `${i.message?.content || ""}\n⏳ ${who}: “${text}” - queued; this card updates in ~3 min (changes run one after another, none is dropped).`.slice(0, 2000) } });
}

const remember = (i, res) => { i.replyType = res?.obj?.type; return res; };

export default {
  async fetch(req, env, ctx) {
    if (req.method !== "POST") return new Response("reels-bot ok");
    const body = await req.text();
    if (!(await verify(req, body, env))) return new Response("bad signature", { status: 401 });
    const i = JSON.parse(body);
    if (i.type === PING) return json({ type: 1 });
    if (i.type === COMMAND) return onCommand(i, env, ctx);
    if (i.type === COMPONENT) return remember(i, await onButton(i, env, ctx));
    if (i.type === MODAL_SUBMIT) return remember(i, await onModal(i, env, ctx));
    return json({ type: DEFER_UPDATE });
  },
};
