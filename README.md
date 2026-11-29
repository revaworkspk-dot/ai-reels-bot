# AI Reels Bot

Cloud-only bot that scouts AI topics, writes scripts, voices them with ElevenLabs (cloned voice),
edits retention-optimised vertical reels and publishes them to YouTube Shorts, Instagram, Facebook and TikTok.
Controlled from Discord. Nothing runs on a local PC.

## Architecture

```
Discord (phone/desktop)  ──taps──▶  Cloudflare Worker (interactions endpoint, state in D1/KV, videos in R2)
                                         │ repository_dispatch
                                         ▼
                              GitHub Actions (the pipeline)
   Scout ▶ Writer ▶ Critic/fact-check ▶ [approve topic/script in Discord]
   ▶ ElevenLabs voice + timestamps + visuals + SFX ▶ Editor agent (EDL JSON) ▶ Remotion render
   ▶ [approve video in Discord] ▶ publish YT / IG / FB / TikTok ▶ analytics loop
```

Claude runs inside Actions via Claude Code headless with a subscription OAuth token (`CLAUDE_CODE_OAUTH_TOKEN`).

## Status

- [x] **Editing template** (`render/`): Remotion toxic-green neon template driven by an Edit Decision List (palette per channel in `channels/<id>/look.json`; fallback `DEFAULT_THEME`, `render/src/types.ts`)
- [x] ElevenLabs client + capability check + voiced sample workflow (`pipeline/`, Actions: "ElevenLabs check + voiced sample")
- [ ] Script engine (Scout / Writer / Critic / Editor agents)
- [ ] Asset pipeline (Wikimedia Commons with license check, article screenshots, background removal)
- [ ] Cloudflare Worker + Discord approvals
- [ ] Publishers (YouTube → Instagram/Facebook → TikTok)
- [ ] Analytics feedback loop

## Editing template

`render/src/types.ts` defines the **EDL** (edit decision list): the JSON the Editor agent writes for each reel.

| Shot type | What it does |
|---|---|
| `hook` | Huge stacked headline, words slam in; `*word*` or `!`/`?` = accent colour |
| `image` | Full-bleed graded visual with `kenBurns` / `punchIn` / `pan` camera motion |
| `screenshot` | Angled article/wiki card, push-in, animated highlighter box, source pill |
| `cutout` | Background-removed person with neon outline, parallax, name lower-third |
| `vs` | Rivalry split screen with slam-in cutouts and glowing VS |
| `stat` | Big counting number with label and radiating rings |

Transitions: `glitch` (RGB split + slice displacement), `whip`, `flash` (light leak), `zoom`.
Global layers: kinetic word-by-word captions (2–3 words, active word glows, `emphasis` words in yellow),
camera shake on `hit`/`bass` cues, auto whoosh/glitch SFX on every transition, music ducking under the voice,
progress bar, film grain, scanlines, vignette and a contrast/saturation grade.

```bash
cd render
npm ci
npm run studio          # live preview/editor in the browser
npm run render:sample   # renders out/sample.mp4
```

Or run the **Render reel** workflow in GitHub Actions and download the MP4 artifact.

Sample content, sources and people in `render/public/sample` are **placeholders** (fictional publications,
abstract silhouettes, synthesised SFX). Fonts are bundled (SIL OFL) in `render/public/fonts`.

## Secrets / variables (GitHub → Settings → Secrets and variables → Actions)

| Name | Type | What |
|---|---|---|
| `ELEVENLABS_API_KEY` | Secret | ElevenLabs API key (Pro plan or above needed for image/video) |
| `ELEVENLABS_VOICE_ID` | Variable (or secret) | ID of your cloned voice. Run the check once without it to list your cloned voices. |

## Voice

Default TTS: **`eleven_v3`**, stability 0.5, similarity 0.8, style 0, speed 1.0 (picked by ear from the
"Voice test" workflow, preset D). Override with repo variables `ELEVENLABS_TTS_MODEL`, `VOICE_STABILITY`,
`VOICE_SIMILARITY`, `VOICE_STYLE`, `VOICE_SPEED`.

## Discord control

`worker/` is a Cloudflare Worker at `https://reelsbot.reva-works.com` (Discord interactions endpoint).
Deployed by the **Deploy Discord bot** workflow, which also registers slash commands and points Discord at it.

Flow in `#reels`: daily topic cards (or `/scout`, `/make <topic>`) → pick → script with **Approve / Weak hook /
Too long / Check facts / Different topic** → reel link with **Publish / Redo visuals / Kill**. `/pause`, `/resume`
toggle the daily scout (runs 8:52 AM PKT, cards arrive ~9:00 AM).

Secrets needed: `DISCORD_APP_ID`, `DISCORD_PUBLIC_KEY`, `DISCORD_BOT_TOKEN`, `DISCORD_CHANNEL_ID`,
`GH_DISPATCH_TOKEN` (fine-grained PAT: this repo, Actions read/write, Contents read), `CLOUDFLARE_API_TOKEN`
("Edit Cloudflare Workers" template, zone reva-works.com).
