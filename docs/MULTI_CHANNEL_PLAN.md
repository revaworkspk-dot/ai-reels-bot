# Plan: channel profiles (copy the system to other content types)

> **Status: executed (Nov 2026), steps 1–9.** How it works now: "Channel profiles" in `CLAUDE.md`; how to add a
> channel: `docs/NEW_CHANNEL.md`; what changed from this plan and why: decisions 43–48 in `docs/DECISIONS.md`
> (AI keeps un-namespaced paths; Discord channel id in `profile.json` instead of a `DISCORD_CHANNEL_ID_<CH>` secret;
> `caption_styles` and the music overrides live where the plan put them). Step 10 (client template repo) is still later.

Goal: run several niches (AI today; later e.g. finance, football, health) from **one engine**, each with its own
identity, Discord channel, schedule and social accounts — and later produce a clean template repo for clients.

## Target layout
```
channels/
  ai/
    profile.json   {"id": "ai", "name": "...", "discord_channel_id_secret": "DISCORD_CHANNEL_ID",
                    "daily_scout_utc": "52 3 * * *", "slots": {...}, "publish_secret_prefix": "" ,
                    "claude_models": {...}, "voice_id": "...", "tts_model": "eleven_v3", "music_pool": [...]}
    bible.md       (today: pipeline/prompts/channel.md - pillars, rules, structure, delivery)
    persona.md     (today: config/persona.md)
    formats.json   (today: config/formats.json)
    scout.json     {"sources": ["hn", "hf_papers", "hf_models", "github"], "keywords_regex": "...",
                    "spike_thresholds": {...}, "search_hints": "AI labs, arXiv, ..."}
    look.json      {"theme": {...colours...}, "cutout_styles": {...pillar->paper/neon...}, "caption_styles": [...],
                    "music_profiles_override": {...}}
pipeline/prompts/   scout.md, writer.md, critic.md stay generic (engine), referencing "the channel bible".
```

## Steps (for a fresh Claude session)
1. Create `channels/ai/` by **moving** today's niche-specific content: `pipeline/prompts/channel.md` → `bible.md`,
   `config/persona.md`, `config/formats.json`, theme colours from `render/src/types.ts` DEFAULT_THEME,
   trend sources/keywords/thresholds from `pipeline/trends.py`, voice/model/music settings from `config/channel.json`.
2. Add `pipeline/profile.py`: `load(channel_id)` → merged profile; selected by env `CHANNEL` (default `ai`).
   Replace every direct read of those files/constants with the profile.
3. Make the scout generic: `trends.py` sources become plugins chosen by `scout.json` (keep HN/HF/GitHub;
   add room for RSS feeds per niche). Keywords regex + spike thresholds from the profile.
4. Pass `theme` + styles into the EDL (`edl.theme`) so the renderer needs no code change per channel.
5. Workflows: add `channel` input to make-reel / publish / scheduler / breaking; `daily.yml` loops over profiles
   (or one cron per profile). R2 paths and state files namespaced: `reels/<channel>/<run>/`, `state/<channel>/...`.
6. Secrets per channel: `DISCORD_CHANNEL_ID_<CH>`, `YT_REFRESH_TOKEN_<CH>`, `META_PAGE_TOKEN_<CH>`, ... resolved
   by prefix from `profile.json` (AI keeps today's unprefixed names for compatibility).
7. Discord Worker: map each Discord channel id → profile; commands act on the channel they're typed in.
8. Add `docs/NEW_CHANNEL.md`: checklist (copy `channels/ai`, edit 6 files, create Discord channel, add keys,
   run Check keys) + a `/newchannel` helper prompt Claude can use to draft the 6 files from a one-line niche.
9. Regression: run one AI reel end-to-end (script → voice → video) and diff behaviour vs before.
10. Later (Reva Works clients): template repo = engine + `channels/example/` with generic prompts, no AI playbook.

## Non-goals for this refactor
No behaviour change for the AI channel; no new features; multilingual stays parked (but profiles make it easy:
a language is just another profile with `language`, voice and fonts).
