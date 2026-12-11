---
description: Draft a new channel profile (the 6 files in channels/<id>/) from a one-line niche
argument-hint: <id> <one-line niche, audience, goal>
---
Create a new channel profile for this reels engine. Arguments: `$ARGUMENTS` (first word = channel id, rest = niche).

1. Read `docs/NEW_CHANNEL.md`, `docs/DECISIONS.md` and every file in `channels/ai/` (the reference channel).
   If `docs/channels/<id>*.md` exists, it is the owner's spec for this channel - follow it over your own ideas.
2. Copy `channels/ai/` to `channels/<id>/`, then rewrite the six files for the niche:
   - `profile.json`: id, name, `discord_default: false`, remove `storage_prefix` and `secret_suffix`, leave
     `discord_channel_id` as `""` with a note that the owner must fill it, pillars (sum 100, emoji each),
     default_pillar, slots for the audience's time zones (cron in UTC + label + button + say), audio mapping,
     publish platforms, and **every** key in `prompt_vars` rewritten for the niche. Keep the AI voice/models unless
     the spec names others.
   - `bible.md`: same sections as the AI bible, rewritten: goal, pillars + mix, hard rules (use the spec's legal /
     cultural limits), teaching rule, narration rules, my-take style, structure, voice delivery.
   - `persona.md`, `formats.json` (formats per pillar, one `plain_topic` opening rule under `hook_styles` (decision 181), series).
   - `scout.json`: pick sources (`rss` feeds for niche outlets; keep `hn`/`github` only if relevant),
     `keywords_regex`, thresholds, breaking watcher (off unless the niche has real breaking news), `search_hints`,
     `trend_hint`.
   - `look.json`: theme colours (from the spec/brand), cut-out style per pillar, caption styles, image styles,
     cover textures that suit the niche, follow line.
   - `dials.json` = `{}`, `CHANGELOG.md` = heading only.
3. Add any new cron to `.github/workflows/daily.yml`, `scheduler.yml`, `breaking.yml`.
4. Run `python3 pipeline/profile.py check`, regenerate `worker/src/channels.json`
   (`python3 pipeline/profile.py worker-map > worker/src/channels.json`) and run `python -m pytest tests -q`
   (the AI channel must stay unchanged).
5. Do NOT spend ElevenLabs credits and do NOT push to `main` until the owner has reviewed the drafted files.
   Tell the owner what still needs them: the Discord channel id, publishing keys (`…_<ID>` secrets), a voice choice.
