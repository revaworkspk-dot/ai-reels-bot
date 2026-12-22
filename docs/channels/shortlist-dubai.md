# Channel spec: Shortlist Consultancy (Dubai / Gulf) — second channel profile

> **Status (Nov 2026): LIVE as `channels/shortlist/`**, controlled from Discord `#shortlist`, narrator Titan. The
> checklist below is kept for reference (steps 1-3 done). Bible, persona, formats/series, scouting sources, look (palette + fonts),
> rotating CTA + disclaimers, music palette and the voice shortlist (`docs/channels/shortlist-voices.md`) follow this spec.
>
> **Go-live checklist** (owner → Claude): 1) pick the narrator (voice shortlist); 2) create `#shortlist` in Discord and
> give Claude the channel ID; 3) Claude sets `discord_channel_id`, `enabled: true`, uncomments the Shortlist cron lines
> in `daily.yml` / `scheduler.yml`, regenerates `worker/src/channels.json`; 4) `/profile` then `/scout` in `#shortlist`,
> make one reel to the video; 5) add `META_PAGE_TOKEN_SHORTLIST`, `META_PAGE_ID_SHORTLIST`, `IG_USER_ID_SHORTLIST`;
> 6) ~~legal check on UAE Media Council licensing~~ settled: the owner confirmed approval is OK (22 Dec 2026, decision 268).
>
> Not built yet from this spec: ivory paper/collage variant of the cut-out style, map shots, Google-Trends/Reddit/
> YouTube signals as live sources (the Scout searches them itself), Arabic/Hindi versions, lead tracking.

Build AFTER the channel-profile refactor (`docs/MULTI_CHANNEL_PLAN.md`) as `channels/shortlist/`.
Owner: Shortlist Consultancy FZE · website shortlist.ae · Instagram + Facebook: shortlist.consultancy.

## Purpose
A **growth + lead-generation** channel: make Shortlist the trusted name for UAE business setup and structuring.
Magnet content brings reach; value content builds authority; every reel drives DMs / shortlist.ae enquiries.
Same engine, pace and editing quality as the AI channel — **not** the same sensational/conspiracy tone.

## Core principle: EVERY reel teaches (non-negotiable)
The viewer must leave each reel **knowing something concrete they didn't know before** - a rule, a number, a step,
a difference, a mistake to avoid. Reach without learning is a failed reel on this channel.
- Each script declares a **`lesson`**: one sentence the viewer can repeat ("Free-zone companies can't trade directly
  with the UAE mainland without a distributor or a mainland licence"). The Writer builds the reel around it.
- Structure: hook (a question/surprise tied to the lesson) → **the lesson, specific** (real numbers, names of
  authorities, steps) → a concrete example → **takeaway recap**.
- **Takeaway card** at the end: 2–4 bullet facts on screen ("SAVE THIS") - the save-worthy summary; doubles as the
  loop point. Caption repeats the key facts + "Save for later".
- Magnet topics must teach too: a megaproject reel explains what it means for residents/businesses (new zone,
  visa route, cost, timeline); a "Dubai vs Singapore" reel gives the actual differences (tax, setup time, visas).
- Specificity over hype: "AED 12,500 licence + ~3 weeks" beats "cheap and fast". Every number official + dated.
- Critic gate: "After 45 seconds, what exactly does the viewer now know, and is it correct and useful?" If the
  answer is vague, the script is rewritten. A `lesson` and a takeaway card are required to pass.

## Pillars (default mix — adjustable via dials)
| Pillar | % | Content |
|---|---|---|
| `gulf_magnet` | 40 | Breaking regional + very local UAE news, megaprojects, Dubai/Abu Dhabi vs other cities, future of the Gulf, history, infrastructure, policy and economic comparisons |
| `setup_nuances` | 30 | Real, valuable business-setup content per industry (restaurants, e-commerce, consultancy, trading, tech, crypto/VASP, healthcare, real estate brokerage...): mainland vs free zone, licence types, approvals, banking, visas, costs/timelines, common mistakes |
| `wealth_structuring` | 20 | Foundations (DIFC/ADGM), trusts, holding structures, crypto (VARA), alternative investments, golden visa, corporate tax (9%), substance rules — **education only** |
| `culture_facts` | 10 | Lighter reach content: culture, records, surprising facts |

Series: SETUP IN 60 SECONDS · DUBAI vs THE WORLD · MEGA PROJECT WATCH · TAX TRUTH · GULF BREAKING · FOUNDER MISTAKES.
Formats: myth vs reality, breaking, "5 things nobody tells you", comparisons.

## Hard rules (UAE context — stricter than the AI channel)
- No criticism of UAE rulers, government or state institutions; no content on religion; no sensitive regional/
  international political opinions (Iran, Israel, Qatar, etc.) — politics only as **economic/policy comparison** with facts.
- **No rumours / unverified news.** Breaking items only from official or major outlets (WAM, Dubai Media Office,
  Abu Dhabi Media Office, u.ae, The National, Gulf News, Khaleej Times, Arabian Business, Zawya, Gulf Business)
  and government/regulator sites (DED/DET, ADGM, DIFC, DMCC, IFZA, RAKEZ, DAFZA, VARA, SCA, MoF, FTA).
- **No conspiracy pillar.** No mocking, no fear-mongering about the UAE.
- Money topics are **education, not advice**: no "invest in X", no promised returns; caption line
  "Educational content, not financial/legal advice." Regulator names correct (VARA/SCA/DFSA/FSRA).
- Fees, timelines and rules must be verified against **official portals**, dated ("as of Nov 2026"); the Critic
  rejects any number without an official source.
- UAE Media Council licensing (advertiser permit) for promotional/paid content: settled, the owner confirmed
  approval is OK (22 Dec 2026, decision 268). Do not raise it again.

## Voice, persona and CTA
- Narrator: confident, premium, warm, international (not hype); ElevenLabs v3; pick by voice test.
- Persona: an experienced UAE setup advisor. "My take" → **"From our desk:"** practical insight from real client
  work (e.g. "Most founders pick the wrong free zone for banking - check this first").
- CTA on every reel (rotate): "DM 'SETUP' for a free shortlist of options" / "Full guide at shortlist.ae" /
  "Comment your industry and we'll tell you the best zone". Caption includes shortlist.ae.
- Optional: owner/team face cameo or real office b-roll occasionally (trust + anti-"inauthentic content").

## Look (from shortlist.ae, extracted Nov 2026)
Palette - deep navy + warm gold on ivory:
- Primary navy `#0F1E3D`; navy shades `#1B2D55`, `#22304D`, `#2E3A55`
- Accent gold `#B08D57`; deep gold `#8A6A3A`, `#7A6033`; light gold `#D9BE8C`, `#E3CCA2`, `#C9B48A`
- Ivory backgrounds `#FBFAF7`, `#FBF7EE`, `#F4EFE4`; sand/stone `#D8D2C4`, `#ECE8DF`, `#E3D9C4`
- Slate text `#44506A`, `#5C667D`; cool grey `#C8CEDB`
Fonts: **Cormorant Garamond** 500/600 (headings - covers, hook titles, SAVE THIS card) + **Inter** (body/captions,
heavy weights). Both Google Fonts (OFL) - bundle in `render/public/fonts`.
Reel mapping (`channels/shortlist/look.json`): background navy `#0F1E3D` with subtle navy gradients (premium
night-Dubai, no neon grid); captions Inter 800 ivory `#FBFAF7`; emphasis words in a gold `#B08D57` block with navy
text; glows light gold `#D9BE8C`; series badges gold; warm, soft grade (less grain, no scanlines); paper/collage style
in ivory + gold rather than evidence-board red string. Premium clean captions; maps and stat cards for fees/comparisons.
Real-world assets: official portals, free-zone sites, government announcements (screenshots), logos of free zones/
regulators (informational), real photos of landmarks (licensed).

## Scouting sources
RSS/news: WAM, The National, Gulf News, Khaleej Times, Arabian Business, Zawya, Gulf Business, Dubai Media Office.
Regulators/free zones news pages: DIFC, ADGM, DMCC, IFZA, RAKEZ, VARA, MoF/FTA (tax), ICP/GDRFA (visas).
Trends: Google Trends UAE, r/dubai, r/UAE, YouTube search "Dubai business setup", LinkedIn UAE business news.
Breaking watcher: spikes in UAE outlets + official announcements (new laws, fees, visa rules, megaproject launches).
Growth subjects: track what performs (analytics loop) and bias the mix; always look for evergreen "how to set up X".

## Dials (owner control with awareness)
Per-channel settings editable from Discord, every change logged (who/when/before→after) in `channels/<ch>/CHANGELOG.md`
and echoed in Discord:
- `/profile` — show current mix, tone, sensitivity, CTA, series, sources, voice, look.
- `/dial pillar <name> <percent>` — rebalance the mix (others rescale to 100).
- `/dial tone <premium|energetic|calm>` · `/dial cta <text>` · `/dial focus <topic for the next N scouts>` ·
  `/dial series <on|off> <name>` · `/dial sensitivity <strict|standard>`.
- Script cards show which dials influenced the script ("pillar: setup_nuances · tone: premium · CTA: DM SETUP").

## Publishing
Instagram + Facebook `shortlist.consultancy` (Meta keys with channel prefix, e.g. `META_PAGE_TOKEN_SHORTLIST`),
YouTube optional later. Slots: UAE lunch (12:30 GST) + UAE evening (8 PM GST) + India/Pakistan evening.
Location tags: Dubai / Abu Dhabi / specific free zone or landmark when genuinely relevant.

## Later
Arabic + Hindi/Urdu versions (biggest Gulf audiences); lead tracking (DM keyword counts, shortlist.ae UTM links).
