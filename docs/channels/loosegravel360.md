# LooseGravel360 - channel status

Channel #3: the owner's motorcycle + 360-camera travel channel about Pakistan's northern areas (@loosegravel360).
Spec: `docs/channels/loosegravel360-brief.md` · plan: `docs/channels/loosegravel360-plan.md` · decision 239.
Files: `channels/loosegravel360/` (profile, bible, persona, formats, scout, look draft, own writer / critic / scout prompts).

## Status (17 Dec 2026)
- **Phase 1 (script) built.** Drafted: `"enabled": false` - not scheduled, not in the Discord Worker. It can be run by
  hand: **Actions -> Make reel** with `channel = loosegravel360`, `mode = script`, `topic = <a northern news topic>`
  (no ElevenLabs credits). Without a Discord channel id the script card is in the run log (summary) and in the Desk.
- Desk: entity **LooseGravel360**, Marketing > Studio. To see it, an owner ticks it on their own login:
  https://desk.shortlist.ae/#/admin/Team -> your name -> **Works on** -> LooseGravel360.
- Phases 2-6 (voice, look + render, publishing, growth loop, autopilot): not started - see the plan.

## Go-live checklist (Discord)
1. Owner: create `#loosegravel360` in the Reva Reels server, let the bot post there, copy the channel id
   (Developer Mode -> right-click -> Copy Channel ID).
2. Claude: `discord_channel_id` = that id and `"enabled": true` in `channels/loosegravel360/profile.json`; add
   `- cron: '41 3 * * *'` to `.github/workflows/daily.yml` and `- cron: '7 16 * * *'` to `scheduler.yml`;
   `python3 pipeline/profile.py worker-map > worker/src/channels.json`; `python3 pipeline/profile.py check`.
3. In `#loosegravel360`: `/profile`, then `/scout`.

## The script card
Verification badge, format, 🎵 emotion, **🪝 hook options** (▶️ = the one spoken now; 🪝 Use hook n swaps in another,
word for word, no credits), **🗳️ poll** question + 2-4 options (add the Instagram poll sticker by hand), **📚 Part n/N**
with the planned later parts, **🔚 outro**, the full caption (poll question first, AI disclosure, sources, at most 5
hashtags), sources. Buttons as on the other channels plus the hook buttons. Approve -> voice preview does nothing paid until phase 2
(`"voice_ready": false` in the profile stops voice and video runs before any ElevenLabs call).

Rules checked in code after the critic (`channels/loosegravel360/profile.json` -> `script_rules`): hook at most 12
words stating the fact (no question), 3-5 options; hook + body at most 80 words; outro at most 16 words, 24 with the
poll; poll question at most 10 words then "Neeche vote karein."; 2-4 options of at most 25 characters; part / part_total;
Wikipedia at most once and never alone; at most 5 hashtags; no engagement bait.

## Publishing secrets (phase 4, GitHub -> Settings -> Secrets -> Actions)
Its own Meta app and keys (brief section 7: one bot per handle, no shared limits):
| Secret | What |
|---|---|
| `META_PAGE_TOKEN_LOOSEGRAVEL360` | Page access token of the LooseGravel360 Facebook page (Instagram posts go through it) |
| `META_PAGE_ID_LOOSEGRAVEL360` | That Facebook page's id |
| `IG_USER_ID_LOOSEGRAVEL360` | The Instagram business account id linked to the page |
| `YT_REFRESH_TOKEN_LOOSEGRAVEL360` | YouTube refresh token for @loosegravel360 |
| `YT_CLIENT_ID_LOOSEGRAVEL360`, `YT_CLIENT_SECRET_LOOSEGRAVEL360` | optional: its own Google Cloud app (else the shared one) |
Step-by-step: `docs/PUBLISHING_SETUP.md`. Keys only in GitHub Secrets, never in chat or files.

## Shared with the other channels
Claude (Max subscription), ElevenLabs (shared account - the owner's Urdu voice must be added to it in phase 2), R2,
Brave, the Discord bot.
