# Shortlist question guides bank (decision 314)

100 real UAE questions, written ahead as website guides plus reel scripts, published one tap at a time.

## Where things are

- Questions: `channels/shortlist/guide-bank.json` (n, question, who asks, subject, service/everyday, specialist, nearby guides).
- Code: `pipeline/guide_bank.py`. Prompts: `pipeline/prompts/guide.md` (writer), `pipeline/prompts/guide_critic.md` (critic).
- Workflow: `guide-bank.yml`. Settings: profile `guide_bank`, roles `guide` / `guide_critic` in `claude_models` and `claude_effort`.
- Drafts: R2 `state/shortlist/guide-bank/<nnn>/` (article.json, <slug>.md, script.json, critic.json, status.json) and
  `state/shortlist/guide-bank/index.json` (every question and where it stands).

## Running a batch

Actions > Guide bank > Run workflow: mode `draft`, items `next:10` (or exact numbers such as `11-20` or `7`).
From Claude: `env -u GH_TOKEN gh api -X POST repos/revaworkspk-dot/ai-reels-bot/actions/workflows/guide-bank.yml/dispatches -f ref=main -f 'inputs[mode]=draft' -f 'inputs[items]=next:10'`.
One question runs at a time, on high effort with a research budget of about 20 searches and page reads per step (decision 315).
The writer's draft is saved before the critic runs; if the critic does not finish, the card says "Not fact-checked" and
Change runs the check again. Batch 1 on max effort, three at a time, timed out on every question and saved nothing.
No ElevenLabs credits are spent by a batch.

## Per question (Discord #shortlist and Desk > Marketing > Studio)

| Button | What happens | Credits |
|---|---|---|
| 🌐 Publish article | Into the site, build check, commit, live (~5 min). Not offered for specialist topics. | none |
| ✅ Reviewed by Sara, publish | Specialist topics (wills, inheritance, tax, immigration, family law): her name and the date go on the page, then live. | none |
| 🎙️ Make reel | Voice preview with music from the stored script, then the usual voice / pictures / video / publish steps. When the reel is published it plays on its guide. | ~800 for the voice preview, then the usual |
| ✏️ Change | The guide is written again with your comment (reel script kept). | none |
| ⏭️ Skip | Marked skipped. | none |

## Order

Questions 1-14 are wills and succession (the gap competitors leave), 15-28 DIFC/ADGM structures, then setup, tax, banking,
visas (to 70), then everyday rules (71-100). `next:10` follows this order.
