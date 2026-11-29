# AI Reels Bot: architecture and compute (handover)

A fully cloud-run bot that finds AI topics, writes fact-checked scripts, voices them with the owner's cloned voice,
edits retention-optimised vertical reels, and is controlled from Discord. **Nothing runs on a local PC.**
Repo: `revaworkspk-dot/ai-reels-bot` (private).

## 1. Compute and who pays

| Layer | Service | Billing | Notes |
|---|---|---|---|
| Brain (Scout, Writer, Critic) | **Claude Code CLI, headless** (`claude -p --output-format json --json-schema …`) inside GitHub Actions | **Claude Max subscription** via `CLAUDE_CODE_OAUTH_TOKEN` (from `claude setup-token`). **No Anthropic API key, no pay-per-use.** | Draws on Max usage limits. About 3 agent runs per reel. Tools: WebSearch and WebFetch only. |
| Voice | **ElevenLabs `eleven_v3`**, cloned voice, TTS with timestamps | ElevenLabs **Pro** monthly credits | About 1 credit/char, about 800 credits per reel. Word timings drive captions and cuts. |
| AI images | ElevenLabs Image API → `gemini-3.1-flash-image` (9:16) | Pro credits | About 300 credits per image. |
| AI video (optional, hook only) | ElevenLabs Video API → `veo-3.1-fast-generate-001`, 6s, 720p | Pro credits | **3,636 credits per 6s clip (measured)**. Max 1 per reel. |
| Real visuals | Playwright screenshots (auto-highlight of the cited sentence); Wikimedia Commons photos (license-checked) + `rembg` background removal | Free | Every image carries a source credit on screen. |
| Editing and render | **Remotion 4** (React video), toxic-green neon template, driven by an Edit Decision List (EDL) JSON | Free | Rendered on GitHub Actions (2-core private runner, about 7 min per 40s reel). |
| Jobs / orchestration | **GitHub Actions** | Free tier (2,000 min/month private) | About 15–20 runner-min per reel. |
| Control panel | **Discord bot** → **Cloudflare Worker** at `reelsbot.reva-works.com` | Cloudflare free tier | Worker verifies Discord signatures (Ed25519) and dispatches GitHub workflows with a fine-grained PAT. |
| Storage / delivery | **Cloudflare R2** bucket `ai-reels-media`, public at `media.reva-works.com` | Free tier (10 GB) | 30-day auto-delete. Every result is a link; no ZIP downloads. |

**Measured cost per finished reel:** about **2,700 ElevenLabs credits** (voice + about 6 images, no AI video), about 40s long,
about 11 min from approval to link. **Extra money spent beyond the existing Claude Max + ElevenLabs Pro subscriptions: $0.**

## 2. Flow (all from Discord `#reels`)

```
09:00 PKT daily (or /scout, /make <topic>)
  → 🔭 topic cards (Scout: 5–6 candidates, scored on novelty/curiosity/visual/breadth)
  → tap a topic → 📝 script (Writer) fact-checked by Critic, with sources
       [✅ Approve → voice] [✏️ Weak hook] [✏️ Too long] [✏️ Check facts] [🔄 Different topic]
  → 🎙️ voice-only preview (audio in Discord, about 800 credits)
       [✅ Voice good → make video] [🔥 More energy] [😌 Calmer] [🔁 Redo] [✏️ Edit script]
  → 🎬 visuals + render on the approved voice → link at media.reva-works.com
       [🚀 Publish (next build)] [🎨 Redo visuals] [❌ Kill]
Failures post ⚠️ with a [🔁 Retry] button. /pause and /resume toggle the daily scout.
```

Approval gates exist so credits are only spent after a human OK: script (free) → voice (cheap) → visuals (bulk).

## 3. Repo map

| Path | What |
|---|---|
| `channels/<id>/` | Channel profile: `profile.json`, `bible.md` (pillars, rules, reel structure, v3 delivery tags), `persona.md`, `formats.json`, `scout.json`, `look.json`, `dials.json` + `CHANGELOG.md` (see `docs/NEW_CHANNEL.md`) |
| `pipeline/profile.py`, `dials.py` | Loads the active channel (env `CHANNEL`); owner dials (`/profile`, `/dial`) |
| `pipeline/prompts/` | Engine role prompts (Scout / Writer / Critic) with `{{variables}}` filled from the channel profile |
| `pipeline/claude_cli.py`, `schemas.py`, `script_engine.py` | Headless Claude runner with JSON-schema-validated output; agent stages |
| `pipeline/elevenlabs_client.py` | TTS with timestamps, SFX, music, image/video (async flows API) |
| `pipeline/assets.py` | AI image/video, web screenshots + highlight, Wikimedia photos + cutout |
| `pipeline/build_edl.py` | Deterministic "editor": beats + word timings → shots, transitions, SFX cues, caption emphasis |
| `pipeline/make_reel.py` | Orchestrator, modes `scout`, `script`, `voice`, `full` (+ revise, pick, resume) |
| `pipeline/discord.py`, `notify.py` | Posts cards, scripts, voice previews, reels and errors with buttons |
| `render/` | Remotion template (shot types: hook, image, video, screenshot, cutout, vs, stat; kinetic captions; grain/grade) |
| `worker/` | Cloudflare Worker (Discord interactions → GitHub workflow_dispatch) |
| `.github/workflows/` | `make-reel`, `daily`, `deploy-bot`, `check-keys`, `voice-test`, `generate-clip`, `render-sample` |

## 4. Secrets (GitHub → Settings → Secrets → Actions; values never in code or chat)

`CLAUDE_CODE_OAUTH_TOKEN`, `ELEVENLABS_API_KEY`, `ELEVENLABS_VOICE_ID` (variable), `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`,
`R2_SECRET_ACCESS_KEY`, `DISCORD_APP_ID`, `DISCORD_PUBLIC_KEY`, `DISCORD_BOT_TOKEN`, `DISCORD_CHANNEL_ID`,
`GH_DISPATCH_TOKEN` (fine-grained PAT: this repo, Actions R/W, Contents R), `CLOUDFLARE_API_TOKEN`
(Zone: DNS Edit + Workers Routes Edit on reva-works.com; Account: Workers Scripts Edit + Account Settings Read;
User: Memberships Read + User Details Read). Run **Actions → Check keys** to verify all of them without revealing values.

## 5. Content rules (enforced in prompts + Critic)

Pillars: news 35%, dark side 25%, explainer 20%, conspiracy 20% (framed as *theory vs reality*). Every claim needs a source;
no invented quotes about real people; no AI images of real people; religion blocked; politics allowed when AI-related.
Reels are 40–50s (80–100 spoken words), with hook ≤10 words, open loop, twist, payoff, and a line that loops back to the hook.

## 6. Lessons that apply to any bot built on this stack

- **Design for the human's view first:** every output is a link or a Discord message, never a manual download.
- **Gate spending:** do free steps (Claude) first, cheap steps (voice) next, and expensive steps (images/video) only after approval.
- **Never lose paid work:** generated media is saved before rendering; `resume_run_id` re-renders without new credits.
- **Claude in CI on a subscription:** `npm i -g @anthropic-ai/claude-code`, set `CLAUDE_CODE_OAUTH_TOKEN`, call
  `claude -p … --output-format json --json-schema '<schema>' --tools WebSearch,WebFetch`, and read `structured_output`.
  The token starts `sk-ant-oat01-` (not the browser auth code).
- **GitHub private runners have 2 cores**, so don't hard-code render concurrency.
- **Cloudflare custom domains fail if the hostname already has DNS records**, so pick an unused subdomain.
- **Check keys with a workflow** that tests each one against its service, instead of guessing.

## 7. Next

Publishing (YouTube Shorts first, then Instagram/Facebook via Meta Graph API, then TikTok), a one-time ElevenLabs
music + SFX library, and an analytics loop that feeds view/retention data back into the Scout.
