# Add a new channel (copy the system to another niche)

One engine, many channels. A channel is a folder `channels/<id>/` plus a Discord channel and (optionally) its own
social keys. The AI channel (`channels/ai/`) is the reference. Nothing in `pipeline/`, `render/` or `worker/` needs
to change for a new niche.

Fastest way: in a Claude Code session run **`/newchannel <id> <one-line niche>`** - it drafts the six files below
for you to review. Or do it by hand:

A drafted channel can sit in the repo safely: `"enabled": false` in its `profile.json` keeps it out of every schedule
and out of the Discord Worker (it can still be run by hand with the workflow input `channel=<id>`).
`channels/shortlist/` is a worked second example (different look, tone, rules, sources, CTA).

## Checklist
1. **Copy** `channels/ai/` to `channels/<id>/` (`<id>`: lowercase letters/digits/underscore, e.g. `shortlist`).
   Empty `dials.json` to `{}` and `CHANGELOG.md` to its heading.
2. **Edit the 6 files**
   | File | What to change |
   |---|---|
   | `profile.json` | `id`, `name`, **`discord_channel_id`** (step 3), `discord_default: false`, delete `storage_prefix` and `secret_suffix` (they default to the id), `daily_scout_utc`, `slots` (cron + label + button + say), `voice_id` / `voice_name` / `narrator_name`, `claude_models`, `pillars` (must add up to 100, each with an emoji), `default_pillar`, `audio` (which pillars are dark, keywords, library categories), `publish` (platforms, YouTube category), `prompt_vars` (the niche-specific sentences inside the engine prompts); optional: `enabled`, `caption` (rotating CTAs, footer, per-pillar notes), `voice_test` (narrator shortlist + test line), `feedback` (wording of the revise buttons) |
   | `bible.md` | The channel bible: goal, pillars + mix, hard rules, teaching rule, narration rules, my-take style, reel structure, voice delivery |
   | `persona.md` | Who is speaking: attitude, values, catchphrases, never-dos |
   | `formats.json` | `formats` (per pillar), `hook_styles` (one entry `plain_topic`: the opening rule, decision 181), `series` (per pillar + when to use) |
   | `scout.json` | `sources` (plugins: `hn`, `hf_papers`, `hf_models`, `github`, **`rss`** `{url, name, limit, filter, breaking}`), `keywords_regex`, `spike_thresholds`, `breaking` (`enabled`, `cron`, `pillar`, `intro`), `search_hints`, `trend_hint` |
   | `look.json` | `theme` colours, `cutout_styles` per pillar, `caption_styles`, `image_style` / `image_style_dark`, `cover_textures`, `follow_line`; optional in `theme`: `displayFont` / `bodyFont` (bundled: Anton, Montserrat, Cormorant Garamond, Inter), `displayScale` / `coverScale`, `background` (`grid` or `soft`), `grain`, `scanlines`, `coverBg`; optional `transitions` / `twist_transition` |
   If the engine prompts don't fit the niche at all, add `channels/<id>/prompts/scout.md` / `writer.md` / `critic.md`
   - they replace the engine prompt for that channel only.
   A different script format (hook options, word caps, a spoken poll, parts): profile `script_fields` + `script_required`
   + `script_rules` (checked in `script_engine.format_problems`); `channels/loosegravel360/` is the worked example (decision 239).
3. **Discord**: create a channel in the server (e.g. `#shortlist`), make sure the bot can post there, copy its
   channel ID (Developer Mode → right-click → Copy Channel ID) into `profile.json` → `discord_channel_id`.
   The ID is not a secret. Commands and buttons act on the channel they are used in.
4. **Schedules**: every cron you used must also exist as a line in the workflow that runs it -
   `daily_scout_utc` → `.github/workflows/daily.yml`, slot crons → `scheduler.yml`, breaking cron → `breaking.yml`.
5. **Keys** (GitHub → Settings → Secrets → Actions) - only publishing keys are per channel; add the channel suffix
   in capitals: `YT_REFRESH_TOKEN_<ID>`, `META_PAGE_TOKEN_<ID>`, `META_PAGE_ID_<ID>`, `IG_USER_ID_<ID>`
   (optional `YT_CLIENT_ID_<ID>` / `YT_CLIENT_SECRET_<ID>`; otherwise the shared Google app is used).
   Claude, ElevenLabs, R2, Brave and the Discord bot token are shared by all channels.
6. **Check**: `python3 pipeline/profile.py check` (also part of **Actions → Check keys**) - validates every profile,
   prompt variables, crons and the Worker's channel map. Then regenerate the map:
   `python3 pipeline/profile.py worker-map > worker/src/channels.json` and push - **Deploy Discord bot** runs by itself.
7. **First run**: in the new Discord channel type `/profile`, then `/scout`. Work through one reel to the video
   before connecting publishing keys.

## What is separate per channel, what is shared
| Separate | Shared |
|---|---|
| Discord channel, topic numbers, suggested/covered history, publish queue (`state/<id>/…`, `data/<id>/covered.json`) | The bot, the Worker, all workflows |
| Reels and scripts in R2 (`reels/<id>/<run>/…`) | The R2 bucket, the music/SFX/texture `library/` |
| Voice, models, prompts, formats, look, slots, dials + changelog | ElevenLabs credits, Claude Max limits, GitHub minutes |
| Publishing accounts (`…_<ID>` secrets) | `/pause` and `/resume` (they stop scouting for every channel) |

The AI channel keeps its original names (`reels/<run>/`, `state/`, `data/covered.json`, unprefixed secrets,
`DISCORD_CHANNEL_ID` secret) so nothing that already exists had to move.

## Dials (owner controls, per channel)
`/profile` shows the channel's current settings. `/dial …` changes one; each change is committed to
`channels/<id>/dials.json`, logged in `channels/<id>/CHANGELOG.md` (when · who · before → after) and echoed in Discord.
| Command | Effect |
|---|---|
| `/dial pillar <name> <percent>` | Rebalance the mix; the other pillars rescale to 100. 0 switches a pillar off. |
| `/dial tone <premium\|energetic\|calm\|default>` | Narration tone for Writer + Critic |
| `/dial cta <text\|off>` | A call-to-action line added to every caption |
| `/dial focus <topic\|off> [scouts]` | Steers the next N scouts (default 3), then switches itself off |
| `/dial series <on\|off> <name>` | Switch a recurring series off or back on |
| `/dial sensitivity <strict\|standard>` | Strict = confirmed stories only, no sensational framing |
| `/dial reset` | Everything back to the channel defaults |
With no dials set (`dials.json` = `{}`) prompts and cards are exactly the channel defaults. Script cards show a
🎚️ line only when a dial is active.

## Not yet per channel (do these when a channel needs them)
The dark outline colour and the paper/evidence-board collage colours are still the template's; word-count limits
(80–100 words), the music genre list and the emotion list are engine-wide. A new font must be added to
`render/public/fonts` and registered in `render/src/components/Fonts.ts`.
Test a channel's scout sources without spending anything: **Actions → Breaking news watcher** → `channel=<id>`,
`dry_run=true` (lists the live signals the Scout would see).
