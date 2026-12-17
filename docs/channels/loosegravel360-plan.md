# LooseGravel360 - gap list and build plan (17 Dec 2026)

Owner's brief (the spec): `docs/channels/loosegravel360-brief.md`. Channel id: `loosegravel360`.
Status: **phase 1 built 17 Dec (decision 239)**, channel drafted (`enabled: false`) until the Discord channel id arrives. Status page: `docs/channels/loosegravel360.md`.

## Gap list (per stage)

| Stage | Our engine already does | LooseGravel360 needs that we lack | Where ours is better |
|---|---|---|---|
| Topic sourcing | Scout with RSS sources, pillars with %, breaking alerts, topic cards #T-… | Mood list as pillars weighted to news + history; strict northern-areas geography; crime-safety/debate never auto-picked | Cloud schedule, no PC; permanent topic numbers; covered-history stops repeats |
| Script | Writer + Critic, sources, verification badge ✅/⚠️/❌, series, my-take, lesson | Roman Urdu; 3-5 hook options to choose from; hook ≤12 words, hook+body ≤80 words; separate outro ≤16/24 words; poll question + "Neeche vote karein"; `part` / `part_total`; Wikipedia max once | Critic fact-checks every line; ✍️ Edit words applies your exact wording in code |
| Language | English only (engine-wide) | Roman Urdu script → Urdu-script voice text, word for word (English words stay Latin), "Loose Gravel Three Sixty", spelled-out digit mixes, diacritics only where needed | - |
| Voice | Owner's cloned voice, eleven_v4, word timestamps, voice preview gate | Language code `ur`; pronunciation memory (a fix applies to every later reel); gentle EQ (−3 dB at 5-6 kHz) + de-esser | Voice is a separate cheap gate before any images |
| Visuals | Real-first: logos, website captures, Wikimedia/Openverse photos, AI images last; vision checks; storyboard Keep/Redo per shot; ban picture; upload your own photo/video | News-article lead photo first, then Wikipedia, Commons, news-page crop (no licence filter, channel-only setting); duplicate-photo detection; named-person vision check; AI-face rules; "AI illustration" label; ≤2 four-second animated scenes with a daily cap | Per-shot Redo with your comment; shots auto-redone up to 3 times before you see them |
| Evidence cards | Playwright screenshot with the cited sentence highlighted, bot-wall detection, Internet Archive fallback | The approved look: page as rounded white card, blurred dimmed scene, ~2× zoom to the sentence, yellow marker wipe in time with the voice, "Source: Dawn" in lime | Highlighting the sentence already works; the card look is new renderer work |
| Render | Remotion 4, 1080×1920, word-timed captions with the active word coloured, end slate, Ken Burns, composed music + SFX ducked under the voice, loudness normalised | Lime/charcoal theme; logo watermark top-right; credit strip; Roman Urdu captions ~3 words lower third; 2 s end card; rubab / frame-drum music with no vocals | Music composed per reel matched to emotion; 4-core cloud render |
| Caption | Caption, hashtags, sources, rotating CTA per channel | First line = poll question ("Part n/N · " for series); AI-disclosure line; "Photo: …" credits; ≤5 hashtags incl. one location | - |
| Posting | Instagram, Facebook, YouTube (synthetic flag set); slots; Publish now / Pick a time up to 365 days; never on the hour | 21:0x PKT daily slot; YouTube only after Instagram succeeds; Facebook off; 720p copy for Instagram, 1080p for YouTube; never double-post | Posting runs in the cloud on a timer, so laptop sleep can't miss a post |
| Engagement | Nothing for reels | Comment watch for 7 days, reply drafts with Send / Edit / Skip; insights at +24 h / +72 h / +7 d; follows per day; removed-reel log | - |
| Review / approval | Discord gates topic → script → voice → video; Desk Studio shows the same cards; Retry re-runs saved inputs | Autopilot option with a quality gate on hook + first scene, pause on failures, daily digest | Buttons answer first and work in the background; paid steps saved to R2 before the next step (no double paid calls); one run per reel at a time |

Notes
- **Instagram poll**: Instagram's API cannot add a poll sticker to a reel. The bot puts the 2-4 options on the video card; you add the poll in the app (about 10 s), or we skip it.
- **LLM spend**: Claude runs on your Max subscription, so there is no per-reel LLM bill; a $50 cap is not needed. An ElevenLabs credit cap per day is still built (phase 2).
- **Keys**: go in GitHub Secrets (not `.env`); this session never sees them.
- **AI and Shortlist stay unchanged**: every new feature is a channel setting that is off for them; `tests/golden/ai.json` must not change.

## Build phases (each tested with one real reel)

| Phase | What | Test | You create |
|---|---|---|---|
| 1. Script | `channels/loosegravel360/` (profile, bible, persona, formats, scout sources for northern news, look draft), Roman Urdu writer + critic, hook options, word caps, outro, poll, parts; Discord channel; Desk entity "LooseGravel360" (reels only) | Script card in Discord + Desk, no credits | A Discord channel in Reva Reels and its id |
| 2. Voice | Roman Urdu → Urdu-script conversion, `ur`, pronunciation memory, EQ + de-esser, daily credit cap | Voice preview (~1,000 credits) | Your Urdu voice in our ElevenLabs account |
| 3. Look + render | Lime/charcoal theme, watermark, AI label, credit strip, Roman Urdu captions, end card, news-photo priority + duplicate check + named-person check, evidence card look, northern music, optional 4 s animations | One full reel (~3,000 credits) | `logo.png` |
| 4. Publishing | Instagram first (720p), then YouTube (1080p, synthetic flag), Facebook off; caption block; 21:0x PKT slot | One reel posted by your tap | Meta app + Instagram/Facebook tokens; Google Cloud project for YouTube |
| 5. Growth loop | Insights +24 h/+72 h/+7 d, comment reply drafts (Send/Edit/Skip), removal log, daily digest | Replies drafted on a live reel | Comment + insights permissions on the same Meta app |
| 6. Autopilot (optional) | Bot picks, builds and posts at the slot; holds weak reels; pauses on failures or caps | One week trial | - |

Retiring the PC bot: switch it off once the cloud channel's first reel is approved and posted (you have already dropped it).
Secrets list (phase 4): `META_PAGE_TOKEN_LOOSEGRAVEL360`, `META_PAGE_ID_LOOSEGRAVEL360`, `IG_USER_ID_LOOSEGRAVEL360`, `YT_REFRESH_TOKEN_LOOSEGRAVEL360` (+ optional `YT_CLIENT_ID_…`/`YT_CLIENT_SECRET_…`).
Storage: R2 `reels/loosegravel360/<run>/`, `state/loosegravel360/`, `data/loosegravel360/covered.json`.
