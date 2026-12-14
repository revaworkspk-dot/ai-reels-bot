# Footage mode: your own clips, edited automatically

Decision 216. You film yourself talking to camera on your phone, drop the clips in Discord, and the bot edits them into
a reel: it cuts the ums, long pauses and retakes, adds captions on every word, a short title, calm music and an end card
with your name and WhatsApp, then posts a preview with the usual Publish buttons. **Nothing is written for you and
nothing is posted without your tap.**

The first footage channel is `channels/sales/` (personal sales brand, Mumtaz City Islamabad). It is **drafted**
(`"enabled": false`) until the go-live steps at the bottom are done.

## How to use it
1. In your sales channel in Discord type **`/footage`** and attach up to 4 clips (`clip1` … `clip4`; MP4, MOV, M4V or
   WebM), in the order they should play.
2. **Big files**: Discord caps uploads (10 MB without Nitro). Put the clip on Google Drive or Dropbox, set sharing to
   "anyone with the link", and paste the link(s) in **`link`** (several links: separate them with spaces). You can mix
   attachments and links; up to 8 clips per reel.
3. Optional **`note`**: anything the edit should know, e.g. `keep under 40s, title: 5 marla plots ready`.
4. The bot answers "🎞️ Got N clips… editing now". The preview lands in the same channel in about 8-12 minutes.
5. On the preview card:
   - **🚀 Publish now / 🗓️ PK evening / 🗓️ UAE evening / 🗓️ Pick a time**: the same as every reel.
   - **✂️ Re-cut**: a box opens - write what should change (`drop the part about prices, make it shorter, title:
     Possession ready plots`). The same clips and transcript are reused (no new download or speech-to-text), so a
     re-cut is quicker and costs only the music.
   - **❌ Kill**: forget this one.
   - If a run fails, the error card has **🔁 Retry** (same clips, latest code).

`/scout`, `/make`, `/pick`, `/topics` and `/fix` are switched off in a footage channel (they belong to the AI-written reels).

## What the check lines on the card mean
- **Claims to check** (⚠️): every place where you mention a price, an approval (NOC, RDA, CDA), possession, a return or
  profit, a percentage, lakh/crore, an installment or booking, and the words are not on your official list
  (`channels/sales/claims.json`). The bot **never** changes or cuts what you said because of a claim - it only shows you
  where to look, with the second it happens. You decide: publish, re-cut it out, or record again.
- **Cut summary**: how much of the raw footage was kept, and what was cut (pauses, ums, retakes).
- **👁️ notes**: Claude looked at one frame per shot of the finished video and flags what a viewer would notice (a
  caption covering your face, a black frame, a title cut off).

## The claims list (`channels/sales/claims.json`)
- `allowed_numbers`: exact figures you may say, from the official price list - e.g. `"5 marla"`, `"PKR 45 lakh"`,
  `"4 years"`.
- `allowed_claims`: approved sentences - e.g. `"NOC approved by RDA"`.
- `watch_words`: the words that trigger a check.
Both allowed lists are **empty on purpose** until you send the official price list and the approved claims, so for now
every claim is flagged. Send them to Claude (or edit the file) and the flags drop to the ones that are really off-list.

## Privacy
- Your raw clips and the cut-down clips are kept **only in the GitHub run's artifact for 14 days** (needed for ✂️ Re-cut
  and Retry) and are never copied to the public media bucket. Note: this repo is public, so a run's artifacts can be
  downloaded by any signed-in GitHub user who finds the run - do not film anything you would not post.
- The clip links (Discord attachment links are signed; Drive/Dropbox links are private) are read from the run's event
  file, masked in the log, never printed and never written to the public `inputs.json`; they travel in the artifact.
- Public in R2 (`reels/sales/<run>/`): the finished `reel.mp4`, `script.json` (title + caption), `edl.json`, `voice.mp3`
  (the edited audio), `words.json` and `inputs.json` (without links).

## How it works (for Claude sessions)
- Discord `/footage` → Worker (`worker/src/index.js`, only in channels whose Worker map entry has `footage: true`, i.e.
  the profile has a `footage` block) → workflow **`footage.yml`** inputs `channel`, `urls` (newline-separated), `note`.
- ✂️ Re-cut (`recut|<run>` → modal `recutm|<run>`) → `footage.yml` with `resume_run_id` + `note`: the job downloads
  that run's `reel` artifact and copies only `work/footage/` (clips, transcript.json, plan.json) and
  `work/footage_urls.txt`.
- 🔁 Retry reads `reels/<ch>/<run>/inputs.json`; `"workflow": "footage"` sends it to `footage.yml` (only `urls`, `note`,
  `resume_run_id`, `channel`). A fresh run saves its own id as `resume_run_id`, so Retry picks up whatever it had
  already downloaded/transcribed, and the links from its artifact.
- `pipeline/footage.py make` (env `CHANNEL`, `FOOTAGE_URLS`, `FOOTAGE_NOTE`, `ELEVENLABS_API_KEY`,
  `CLAUDE_CODE_OAUTH_TOKEN`, `GITHUB_RUN_ID`; skips download + speech-to-text when `work/footage/transcript.json`
  exists) → Remotion render (`--concurrency=$(nproc)`) → frame review (`pipeline/frame_review.py`, never blocks) →
  R2 → `pipeline/footage.py notify` (card + caption) → Desk.
- Settings: `channels/sales/profile.json` → `footage` (`stt_model`, `language` (null = detect), `max_seconds`,
  `min_seconds`, `pause_keep`, `outro`, `music_query`, `claims_file`). Publishing (`publish.py`) needs from
  `script.json`: `title` (required), `caption_full` (or `caption` + `hashtags`), optional `location`, `pillar`,
  `topic_id`; a cover is optional (`cover.png` / `cover-a.png` in the reel folder).

## Going live (checklist)
1. Create the Discord channel (e.g. `#sales`) in the server, make sure the bot can post there, copy its channel ID
   (Developer Mode → right-click → Copy Channel ID).
2. `channels/sales/profile.json`: `discord_channel_id` = that ID, `"enabled": true`; fill in `footage.outro`
   (your name, role, WhatsApp number).
3. `python3 pipeline/profile.py worker-map > worker/src/channels.json` and `python3 pipeline/profile.py check`, run the
   tests, push → **Deploy Discord bot** runs by itself (it also registers `/footage`).
4. Fill `channels/sales/claims.json` from the official price list and approved claims.
5. Publishing keys in GitHub → Settings → Secrets → Actions (https://github.com/revaworkspk-dot/ai-reels-bot/settings/secrets/actions):
   `META_PAGE_TOKEN_SALES`, `META_PAGE_ID_SALES`, `IG_USER_ID_SALES`, later `YT_REFRESH_TOKEN_SALES`
   (see `docs/PUBLISHING_SETUP.md`). Optional: `ELEVENLABS_API_KEY_SALES` (own credit tracking).
6. First run: `/footage` with one short clip; check the card before connecting the keys.

## Next phases (not built)
- **Phase 2 - walkthrough b-roll + screenshots**: clips of you walking the site (plots, gate, roads, model house) placed
  over the talking head where you mention them (matched from the transcript), and screenshots (price list, map,
  payment plan) shown as full-screen inserts at the second you talk about them.
- **Phase 3 - text behind the person**: the title sits behind you (a person-segmentation model cuts you out frame by
  frame, the text goes between the background and you), plus subtle zoom-ins on key lines.
