// Discord interactions endpoint: verifies requests from Discord and starts GitHub Actions jobs.
const PING = 1, COMMAND = 2, COMPONENT = 3;
const MSG = 4, DEFER_UPDATE = 6, UPDATE = 7;
const EPHEMERAL = 64;

const hex = (h) => new Uint8Array(h.match(/.{1,2}/g).map((b) => parseInt(b, 16)));

async function verify(req, body, env) {
  const sig = req.headers.get("X-Signature-Ed25519");
  const ts = req.headers.get("X-Signature-Timestamp");
  if (!sig || !ts) return false;
  const key = await crypto.subtle.importKey("raw", hex(env.DISCORD_PUBLIC_KEY), { name: "Ed25519" }, false, ["verify"]);
  return crypto.subtle.verify("Ed25519", key, hex(sig), new TextEncoder().encode(ts + body));
}

const json = (obj) => new Response(JSON.stringify(obj), { headers: { "content-type": "application/json" } });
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

const run = (env, inputs) => gh(env, "/actions/workflows/make-reel.yml/dispatches", "POST", { ref: "main", inputs });
const media = (env, rid, f) => `${env.MEDIA_BASE}/reels/${rid}/${f}`;

async function onCommand(i, env, ctx) {
  const opts = Object.fromEntries((i.data.options || []).map((o) => [o.name, o.value]));
  switch (i.data.name) {
    case "scout": {
      const count = String(Math.max(3, Math.min(10, Number(opts.count) || 5)));
      ctx.waitUntil(run(env, { mode: "scout", focus: opts.focus || "", count }));
      return reply(`🔭 Scouting ${count} fresh topics${opts.focus ? ` (focus: ${opts.focus})` : ""}… cards land here in ~3-5 min.`, false);
    }
    case "make":
      ctx.waitUntil(run(env, { mode: "script", topic: opts.topic }));
      return reply(`📝 Writing a script on **${opts.topic}**… it lands here for approval in ~5 min.`, false);
    case "pause":
      ctx.waitUntil(Promise.all(["daily.yml", "breaking.yml"].map((w) => gh(env, `/actions/workflows/${w}/disable`, "PUT"))));
      return reply("⏸️ Daily scouting and breaking-news alerts paused. Use /resume to turn them back on.", false);
    case "resume":
      ctx.waitUntil(Promise.all(["daily.yml", "breaking.yml"].map((w) => gh(env, `/actions/workflows/${w}/enable`, "PUT"))));
      return reply("▶️ Daily scouting and breaking-news alerts resumed.", false);
    case "status":
      return reply(`Runs: https://github.com/${env.GH_REPO}/actions`);
    case "topics": {
      const want = opts.status || "suggested";
      const reg = await (await fetch(`${env.MEDIA_BASE}/state/topics.json?t=${Date.now()}`)).json().catch(() => ({ topics: [] }));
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
      const reg = await (await fetch(`${env.MEDIA_BASE}/state/topics.json?t=${Date.now()}`)).json().catch(() => ({ topics: [] }));
      const t = (reg.topics || []).find((x) => x.id === Number(opts.number));
      if (!t) return reply(`Topic #T-${opts.number} not found.`);
      ctx.waitUntil(run(env, { mode: "script", scout_url: media(env, t.scout_run, "scout.json"), pick: String(t.idx) }));
      return reply(`📝 Writing a script for **#T-${t.id} ${t.title}**… lands here in ~5 min.`, false);
    }
  }
  return reply("Unknown command.");
}

async function onButton(i, env, ctx) {
  const [action, rid, arg] = i.data.custom_id.split("|");
  const who = i.member?.user?.username || i.user?.username || "someone";
  switch (action) {
    case "pick":
      ctx.waitUntil(run(env, { mode: "script", scout_url: media(env, rid, "scout.json"), pick: String(arg) }));
      return stamp(`✅ **${who}** picked topic ${Number(arg) + 1}. Writing + fact-checking the script…`);
    case "rescout":
      ctx.waitUntil(run(env, { mode: "scout" }));
      return reply(`➕ **${who}** asked for more topics. Scouting fresh ones (skipping everything already shown)…`, false);
    case "approve":
      ctx.waitUntil(run(env, { mode: "voice", script_url: media(env, rid, "script.json") }));
      return stamp(`✅ **${who}** approved the script. Recording the voice preview (~2 min, ~800 credits)…`);
    case "voiceok":
      ctx.waitUntil(run(env, { mode: "full", script_url: media(env, rid, "script.json"), voice_run: rid }));
      return stamp(`✅ **${who}** approved the voice. Generating visuals + rendering on this voice (~12 min)…`);
    case "voicere":
      ctx.waitUntil(run(env, { mode: "voice", script_url: media(env, rid, "script.json"), voice_style: arg }));
      return stamp(`🎙️ **${who}** asked for a ${arg === "same" ? "fresh" : arg} take. Re-recording…`);
    case "revise":
      ctx.waitUntil(run(env, { mode: "script", revise_url: media(env, rid, "script.json"), feedback: arg }));
      return stamp(`✏️ **${who}** requested changes (${arg}). Rewriting…`);
    case "redo":
      ctx.waitUntil(run(env, { mode: "full", script_url: media(env, rid, "script.json") }));
      return stamp(`🎨 **${who}** asked for new visuals. Re-generating (uses credits)…`);
    case "retry":
      // Start a fresh run on the latest code with the failed run's original inputs (a plain re-run reuses old code).
      ctx.waitUntil((async () => {
        const r = await fetch(media(env, rid, "inputs.json"));
        if (r.ok) {
          const inputs = Object.fromEntries(Object.entries(await r.json()).filter(([, v]) => v !== "" && v !== null).map(([k, v]) => [k, String(v)]));
          await run(env, inputs);
        } else {
          await gh(env, `/actions/runs/${rid}/rerun-failed-jobs`);
        }
      })());
      return stamp(`🔁 **${who}** is retrying on the latest code…`);
    case "cover":
      ctx.waitUntil(gh(env, "/actions/workflows/set-cover.yml/dispatches", "POST", { ref: "main", inputs: { run_id: rid, choice: arg } }));
      return reply(`🖼️ **${who}** picked **Cover ${String(arg).toUpperCase()}** - it'll be used when this reel is published.`, false);
    case "kill":
      return stamp(`❌ **${who}** killed this reel.`);
    case "publish": {
      const when = arg || "now";
      ctx.waitUntil(gh(env, "/actions/workflows/publish.yml/dispatches", "POST", { ref: "main", inputs: { run_id: rid, when } }));
      const label = { now: "now", us_prime: "at the next US prime-time slot", uk_evening: "at the next UK evening slot", pk_evening: "at the next Pakistan evening slot" }[when] || when;
      return reply(`🚀 **${who}** is publishing this reel ${label} to YouTube, Instagram and Facebook. Links will be posted here.`, false);
    }
  }
  return reply("Unknown button.");
}

export default {
  async fetch(req, env, ctx) {
    if (req.method !== "POST") return new Response("reels-bot ok");
    const body = await req.text();
    if (!(await verify(req, body, env))) return new Response("bad signature", { status: 401 });
    const i = JSON.parse(body);
    if (i.type === PING) return json({ type: 1 });
    if (i.type === COMMAND) return onCommand(i, env, ctx);
    if (i.type === COMPONENT) return onButton(i, env, ctx);
    return json({ type: DEFER_UPDATE });
  },
};
