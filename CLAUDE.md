# AI Reels Bot - working notes for Claude sessions

Read this first. It records decisions and conventions so any new session continues seamlessly.
Architecture/compute detail: `docs/ARCHITECTURE.md`. Publishing keys: `docs/PUBLISHING_SETUP.md`.
All owner decisions with reasons: `docs/DECISIONS.md` (keep it updated). Adding a channel: `docs/NEW_CHANNEL.md`.
Problems seen in real reels and their fixes (engine vs channel): `docs/LESSONS.md` - add a row for every fix.
Per-reel QA/frame-review notes accumulate in R2 `state/<channel>/lessons.jsonl` (read via a workflow log).

## What this is
A **public** repo (owner opened it on 2026-12-03 for 4-core runners + unlimited minutes - decision 105; keys stay in GitHub Secrets, never commit one) cloud-only bot that makes retention-optimised
AI-topic Shorts/Reels, controlled from Discord `#reels` (server "Reva Reels"). Owner is in Pakistan (PKT).
Nothing runs on the owner's PC. English only for now (multilingual parked for later).

## Stack (all cloud)
- GitHub Actions (public repo: 4-core runners, unlimited free minutes) runs every job. Renders use `--concurrency=$(nproc)`.
  Run logs are public: never print secrets, tokens or unpublished private data in a log.
- Claude Code headless on the owner's **Max subscription** via `CLAUDE_CODE_OAUTH_TOKEN` (no API key).
  Models per agent in `channels/<id>/profile.json` → `claude_models`, effort per agent in `claude_effort` (`--effort`; empty = CLI default).
  AI: **opus** for scout, writer, critic. Shortlist: **Opus 5.5**, writer + critic **high**, scout + checker **medium** (decision 217; was Fable 5.2, decision 212).
  Side-by-side test of two setups: `model-compare.yml` (nothing published).
- ElevenLabs Pro (credits): voice `eleven_v3`, **Titan** library voice (`channels/ai/profile.json`), images
  (`gemini-3.1-flash-image`), optional Veo video, per-reel composed music + SFX.
- Remotion 4 template in `render/` (toxic-green neon look), driven by an EDL JSON.
- Cloudflare: Worker `reelsbot.reva-works.com` (Discord interactions → GitHub dispatch), R2 bucket `ai-reels-media`
  public at `media.reva-works.com` (reels/<run_id>/..., library/, state/).
- Brave Search (official-site images). **No stock in reels**: Pixabay and Pexels are removed from the reel pipeline on purpose (stock broke the feel; decision 178) - except Pixabay real-place footage on Brick & Mortar Global (`stock_video`, decision 255).

## Channel profiles (one engine, many channels)
- Everything niche-specific lives in `channels/<id>/`: `profile.json` (identity, schedule, slots, voice, models,
  pillars, prompt variables), `bible.md`, `persona.md`, `formats.json`, `scout.json` (trend sources/keywords/
  thresholds), `look.json` (theme, styles), `dials.json` + `CHANGELOG.md` (owner dials). `pipeline/profile.py` loads it;
  env `CHANNEL` picks the channel (default `ai`); every workflow has a `channel` input.
- `pipeline/prompts/{scout,writer,critic}.md` are engine prompts with `{{variables}}` filled from the profile.
- The **AI channel keeps the original names**: R2 `reels/<run>/` + `state/`, `data/covered.json`, unprefixed secrets,
  `DISCORD_CHANNEL_ID` secret. Other channels: `reels/<id>/<run>/`, `state/<id>/`, `data/<id>/covered.json`,
  `discord_channel_id` in their profile, publishing secrets with `_<ID>` suffix.
- The Worker maps Discord channel → profile via `worker/src/channels.json` (generated: `python3 pipeline/profile.py
  worker-map`); commands/buttons act on the channel they're used in.
- **Dials**: `/profile`, `/dial pillar|tone|cta|focus|series|sensitivity|edit|pace|visuals|length|reset` → workflow `dial.yml` commits
  `dials.json` + changelog line and echoes in Discord. Empty dials = channel defaults (prompts unchanged).
  Edit styles (crisp/newsroom/punchy/explainer/documentary) live in `pipeline/build_edl.py`; a channel maps formats to them in
  `look.json` → `edit_styles` (+ `hook_seconds`, `max_shot_seconds`); AI has none set, so its edit is unchanged.
- **Before pushing any engine change run `python -m pytest tests -q` and `node tests/worker_test.mjs`** -
  `tests/golden/ai.json` pins the AI channel's prompts, schemas, Discord cards, storage paths and EDL. If a change
  to the AI channel is intended, re-capture with `python tests/golden_capture.py > tests/golden/ai.json` and say so.

## Flow (Discord)
Scout (9 AM PKT daily, `/scout [focus] [count]`, ➕ More topics, breaking-news alerts every 3h) → topic cards with
permanent numbers **#T-101…** → pick → script card (verification badge ✅/⚠️/❌, format/hook/captions/series,
my-take, 🎵 emotion, 🐄 stickers, 📍 location) → ✅ Approve → **voice preview with composed music** →
✅ Voice good → (Shortlist cards and buttons also in the Desk, Marketing > Studio: `pipeline/desk.py`, decision 134; Studio's **Create** takes a format + a typed subject and writes the reel script (make-reel `mode=script`, `topic`, no Scout) or the post (AI) straight away, and shows reels and posts in one list: Needs you / Being made / Ideas / Done - decision 169) → (channels with `"storyboard": true`, i.e. Shortlist: a Discord thread with one card per shot - Keep / Redo / Redo with my comment / Real photo / 🚫 Ban picture (never used again, `data/library.json` → `banned`, decision 203); in the Studio also Upload photo or video (saved to the Library; a video is fitted to the shot, muted, 9:16 - decision 230; covers take photos only), Record a website (a link + focus words: the page scrolled like a person on a phone becomes the shot's clip, filed in the Library; bot walls and sign-ins are never bypassed - `pipeline/webrec.py`, decision 232; at least 5.5 s, scrolls into lists, focus words a stop; Shortlist's writer can also mark `clip: true` beats that are recorded automatically - decision 233; optional Tap = a link/button pressed with a drawn finger tap, a public next page opens, forms never sent - decision 234; test any page with `test-webrec.yml`; also 🌐 in Discord) and Undo on every shot and on the covers (decision 216); flagged shots are redone by the bot up to 3 times (fresh instruction from the checker's comment) before the board is posted - decision 235; then 🎬 Render; `pipeline/storyboard.py`, workflow input `board`) → video (covers A/B) → 🚀 Publish now / 🗓️ US prime / UK evening / PK evening / **🗓️ Pick a time** (any day and time up to 365 days ahead, both clocks; `/scheduled` to move or cancel; fired by `publish-timer.yml` every 5 min - GitHub can be late; decision 210).
`/topics [status]`, `/pick <n>`, `/pause`, `/resume`, `/status`, `/profile`, `/dial …`, `/scheduled`. `/fix at:<s> change:<image|photo|redo> [text] [reel]` repairs one shot of the latest reel (R2 `state/<ch>/last_reel.json`). Retry re-runs with saved inputs on latest code.
Owner's exact wording - from Discord via the ✍️ Edit words button on a script card, or pasted here (a whole script or word-for-word replacements) - is applied in code: make-reel `mode=script`, `script_url=<reel>/script.json`, `edits={"replace":[["old","new"]]}` or `{"narration":"..."}` - never send exact edits as `feedback` (the writer/critic rewrite other lines).

## Owner's decisions (keep these)
- Approval gates at topic, script, voice, video. Owner approves; nothing publishes without a tap.
- Narration is clean and confident: **no hedges / "according to"** in voiceover. Sources go in the caption only (never on screen - decision #73).
  Shaky stories are flagged to the owner (⚠️ single source), not hedged in the script.
- One first-person **"my take"** line per reel (persona in `channels/ai/persona.md`).
- **Every reel teaches**: one concrete `lesson`, closing **SAVE THIS** takeaway card, share line + comment prompt in
  the caption — designed for saves, sends, comments, rewatches and follows.
- Rotate formats / caption styles / series (`channels/<id>/formats.json`) to avoid "repetitive content". **No hook styles** (decision 181): the first beat says plainly what the reel is about in at most 6 spoken words, no teasing; cover words name the same topic; the opening card cuts after `hook_seconds` (AI 2.4 s, Shortlist 2.6 s).
- ≥50% **real-world shots**; real brands/people/products always get real visuals (a person from history with no surviving likeness is
  an imagined, realistic portrait, one face across the reel - decision 205); AI images only for abstract
  ideas, **literal and realistic** (editorial photo style, no horror clichés); real logos may sit on AI pictures only as an overlay card (`logo_overlay`, Shortlist, never state/emirate/royal emblems - decision 236); metaphors → **stickers** (verified cut-outs from `library/stickers`, one per listed item, smart placement - decision #43) with
  matching sounds (mickey-mousing). Critic checks visual matching per beat.
- Music is **composed per reel**, matched to the story's **emotion** (ominous/tense/melancholic/eerie/curious/hype/
  triumphant); dark findings never get upbeat dance music; drop lands on the twist; audible from second one.
- SFX generated per reel; whoosh quiet and on ~half the cuts; effects duck under the voice.
- Real-world assets: logos (Simple Icons → Wikipedia → Commons (every name word in the file name) → Wikidata P154 → the body's own home page → Brave image search with the channel's `logo_search_hint`; website/search logos pass a Claude logo check; plain newest logo; test with `test-real-assets.yml` input `logos`), website captures in a browser
  frame with bot-wall detection → Internet Archive → skip, license-checked Wikimedia/Openverse photos.
- Covers A/B: real B&W cut-out + AI texture library + 2–4 huge words; first beat matches the cover.
- Location tag only for a genuine place in the story (Shortlist: always the UAE, decision 293). Posting slots: US prime / UK evening / PK evening.
- **Quality before credits** (owner, 11 Dec, decision 182: "Economist-level quality matters"): no rule saves ElevenLabs credits at the cost of the reel. Every reel gets its own composed music (the library is only a fallback), a long shot gets a second picture instead of the same one re-animated, and Claude may spend on tests that improve quality without asking first. A paid call that fails is fixed before it is run again (a bug guard, not thrift).
- Keys only in GitHub Secrets (never in chat). This session cannot read/write Secrets or Variables;
  non-secret settings live in `channels/<id>/profile.json` so Claude can change them.

## Status / next
- **Halt switches (decision 237, all OFF again since 17 Dec, decision 238)**: shortlist.ae offline = `shortlist-site-live.yml`
  site = halt (back: site = live); Desk email = `erp-deploy.yml` mode = secure, email = halt / on; ATC CRM email = reva-bot
  `atc-crm-deploy.yml` email = halt / on; shortlist.ae Zoho mail at DNS = `shortlist-mail-dns.yml` action = halt / restore.
  Use only on the owner's word.
- Publishing code done (YouTube, Instagram, Facebook); **waiting for owner's keys** (see PUBLISHING_SETUP.md).
  YouTube uploads stay private until the project passes Google's API audit.
- **Channel profiles + dials are done** (`docs/MULTI_CHANNEL_PLAN.md` executed; see "Channel profiles" above).
- **Channel #2 Shortlist Consultancy (Dubai/Gulf) is LIVE** in `channels/shortlist/` (Discord `#shortlist`): UAE-safe
  bible, "From our desk" persona, house brand "the leader page" (decision 159), RSS scout sources, rotating CTA + disclaimers.
  **English, UAE audience again since 23 Dec** (decision 293, undoes 251/252): founders, SMEs, investors, expats and families in the UAE; main slot UAE evening. **Location tag always the UAE** (profile `location_default`, `pipeline/location.py`: the story's emirate, else Dubai; card, Instagram, Facebook, YouTube).
  Voice: **the owner's own English clone** `7fG9SDkQA4X1OmQsITpL` (Roman Urdu in the Urdu voice `rSAaQhkx92qTjJud85i6` ran 20-23 Dec; the Roman Urdu long-form pilot keeps that voice via its own `voice`; alternatives in `docs/channels/shortlist-voices.md`).
  Discord `#shortlist` is connected. Look: **house brand "the leader page"** since 10 Dec (decision 163): white paper, ink, red #C8001E, Source Serif 4 + Source Sans 3, the red Shortlist. tab on the cover and end slate; the S. icon is the favicon of shortlist.ae, the Desk and its extension, social profile files in `brand/shortlist/social/` (decision 168; changes only via `social-brand.yml` after the owner's yes) - renderer light mode (`render/src/light.ts`, theme.mode, theme.tab/hotText); older looks archived in `docs/channels/shortlist-previous-looks.json` (Swiss, decision 104; dark navy).
  Editorial pass 11 Dec (decision 190): reels - large straight photo frame, bigger graphics, one caption strip with the spoken word in red, sentence-case headline panel; carousels - one big thing per inside slide (photo, chart, red figure or point number), SAVE THIS never cuts a line. Calm pass (decision 191): collages are a straight framed grid, no wobble or bounce on any piece. Squared maths-pad paper (decision 192) behind white reel graphics and on photo-less carousel slides. Type rules (decision 193): serif 600 never bold, reading text regular, captions and labels 600, bold only for small capitals. Frame-gap fixes (decision 197): page shots bright with the line as a large quote, sparse graphics sized to content, squared paper behind every shot, collage pieces of one kind, "Picture rhythm" rule in the bible.
  **Website lead WhatsApp = +971 50 566 3645, the Meta number with the Desk bot** (decision 266, 21 Dec; was 052 845 5919 from decision 258): `SITE.whatsapp` / `SITE.waPhone` / `SITE.waText`, ATC site. Shortlist caption footer: "📱 WhatsApp / Call: +971 50 566 3645".
  **Waiting for the owner**: first reel review, Meta keys (`…_SHORTLIST`). UAE Media Council licensing is settled (owner, 22 Dec, decision 268: never ask again). Go-live checklist at the top of `docs/channels/shortlist-dubai.md`.
- **Channel #3 LooseGravel360 (northern Pakistan travel, Roman Urdu) - phase 1 built, drafted** (`enabled: false`, decision 239):
  `channels/loosegravel360/` (own writer/critic/scout prompts), script card with hook options / poll / part n/N, Desk entity
  LooseGravel360 (Studio only). Opt-in engine settings `script_rules` / `script_required` / caption `poll_first_line`.
  **Waiting for the owner**: the `#loosegravel360` Discord channel id (go-live steps in `docs/channels/loosegravel360.md`); then phase 2 (voice).
- **Channel #4 Brick & Mortar Global (real estate on the map, Roman Urdu) - LIVE in Discord, script cards only** (decision 240):
  `channels/brickandmortarglobal/` (own writer/critic/scout prompts), Discord `#brickandmortarglobal`, storyboard on. Voice = owner's
  cloned Urdu voice through the Urdu-script voice step (`pipeline/urdu_voice.py`, decision 241; test: `voice-test.yml` mode=urdu); owner approved the voice test 17 Dec, `voice_ready: true`. Map shots on (decision 242).
  First reel "Islamabad ka naya Greater plan" written 17 Dec (script card in Discord). On the Desk Studio too (decision 244). Status: `docs/channels/brickandmortarglobal.md`.
- **Shortlist website redesign**: plan approved 7 Dec in `docs/channels/shortlist-website-plan.md`; phases 1-2 built in `sites/shortlist/` (Astro, 35 pages). **LIVE on shortlist.ae since 7 Dec 2026** (owner's go; Cloudflare Pages project `shortlistwebsite`, rollback = older deployment in Cloudflare; full Privacy Policy live since 9 Dec at /privacy-policy/ (also served at /privacy, and /data-deletion/ for Meta's data-deletion URL; source `src/content/pages/privacy-policy.json` + `data-deletion.json`, rewrites in `public/_redirects`); full Terms of Use live since 9 Dec at /terms-of-use/ (also /terms), source `terms-of-use.json`; www.shortlist.ae answered 522 at go-live; since 21 Dec it 301s to shortlist.ae via a zone Single Redirect, www detached from the Pages project - `shortlist-www-redirect.yml` apply/remove/list; key check: `cloudflare-key-check.yml`). **SEO / AI answers (decision 218)**: robots.txt, sitemap.xml, llms.txt, schema.org graph per page, `seo_title` per page, guide `faqs`; DIFC/ADGM-led wording, new /structuring/difc-adgm/, DMCC removed, one address on the site: the registered office Al Shmookh Business Center, One UAQ, UAQ Free Trade Zone, Umm Al Quwain (decision 301; JLT removed 26 Dec); **live since 15 Dec**; audit, owner steps (Search Console, Bing, Maps video verification with a Shortlist sign) and plans in `docs/channels/shortlist-seo.md`. 6 sourced guides live 15 Dec; published government fees (DIFC, ADGM) on /structuring/difc-adgm/; captions and Studio posts link to the matching page (decision 221, `pipeline/site_links.py`, profile `caption.site_links`). **Reels become articles** (decision 223): publishing or booking a Shortlist reel starts `article.yml` -> since decision 224 published straight away without review (`article.auto_publish`; the Approve/Change/Skip card returns if it is set to false); all past reels done in one go by `article-batch.yml` (`pipeline/article.py`, profile `article`). Guides show true Published / Updated dates, no backdating (decision 225); a monthly fact re-check (`article-recheck.yml`, 2nd of the month, `pipeline/recheck.py`) corrects changed fees and rules and moves `updated` only then (decision 226). One repo for both brands (plan section 9); **ATC site moved to `sites/atc/` on 7 Dec** (source of truth now on main; deploy `atc-deploy.yml`; **LIVE on atc.shortlist.ae since 7 Dec 2026**, visible to search). Website stock footage/photos: `atc-stock.yml` with input `site` = atc | shortlist (Pixabay is for the websites only - the owner asked for stock hero footage on the Shortlist site; reels stay no-stock). Look (since 10 Dec, decision 160): the house brand "the leader page" - red Shortlist. tab hanging from the header, Source Serif 4 600 headlines + Source Sans 3 text (self-hosted, `public/fonts/`), white paper, red kickers, ink footer, Dubai film fading into white (was Bodoni Moda + Hanken navy/gold; owner rejected Inter / generic or AI-looking visuals; real place photos + drawn diagrams only). Branch `africa-trade-connect` keeps only the ATC explainer sources and raw clips (own "Sash" brand, public-wording rules in the private handover). CRM route changed 7 Dec: one CRM, two pipelines, extending the ATC CRM (private `reva-bot`, branch `atc-crm`) - plan in `docs/channels/crm-two-pipelines-plan.md`, now phase 1 of the **custom ERP** for both entities and all departments, automated through AI agents that draft while people approve; ledger in Zoho Books (`docs/erp-plan.md`, approved). **ERP phases 0-1 are built in `erp/`** ("Desk": locked core, named-people sign-in via Cloudflare Access, roles, history, approvals inbox, and the three pipelines ATC / Shortlist sales / Shortlist delivery; `cd erp && npm test`). Go-live is by hand-started workflows using the secret `CLOUDFLARE_API_TOKEN_SHORTLIST` (Shortlist's own Cloudflare account): `shortlist-site-live.yml` (shortlist.ae), `erp-deploy.yml` (desk.shortlist.ae + Access; also needs `ERP_OWNER_EMAILS`), `atc-deploy.yml` (atc.shortlist.ae); owner steps in `docs/go-live-keys.md`. **The Desk is LIVE behind Cloudflare Access sign-in since 8 Dec 2026** (deploy only with mode `secure`; test mode is off; no backups yet). Publishing from Claude's sandbox does not work (the proxy rewrites the upload token) - always publish through the workflows. Shortlist site preview: workflow `shortlist-site-deploy.yml` → shortlist-preview.reva-works.com (noindex).
- **Desk WhatsApp** (decision 265, 21 Dec): +971 50 566 3645; staff (Desk record number or secret `ERP_WHATSAPP_STAFF`) get the Desk
  assistant; anyone else gets one written acknowledgement per conversation + advisors alerted, no AI (decision 290; setting `whatsapp.lead_ai` = on brings back the lead AI on Sonnet 5.5 medium, decision 287). Check: `whatsapp-check.yml`.
  **Sales > Leads** (decision 307, 28 Dec): triage list + lead sheet (stage bar, Outcome + Save, the WhatsApp chat with a reply box), "Follow up unanswered chats" = template `whatsapp.template.lead_followup` after a count + cost confirm; audit `docs/channels/desk-sales-audit.md`. "Send intro on my WhatsApp" (decision 308) opens the adviser's own WhatsApp with the intro typed in and logs who picked the lead.
  Alerts (24 Dec fix): go to the Sales > WhatsApp support list (else the entity's owners), name the Meta ad when the lead came from one; an alert WhatsApp refuses,
  Meta reports undelivered, or a person with no number becomes an email + a Desk task (`rescueAlerts`, `wa_out.rescued_at`); `whatsapp-check.yml` shows `alert_people` / `alerts_7d`.
- **Desk: annual accounts and corporate tax** (decision 246, 18 Dec): Clients > Accounts and tax + a section on each client sheet; Excel
  (.xlsx) accepted everywhere; bank / auditor share links at `/s/<token>`; CT rules in `erp/src/modules/annual.js` wait for the owners' FTA check.
- **Question guides bank** (decision 314, 30 Dec): 100 UAE questions (70 services / 30 everyday) in `channels/shortlist/guide-bank.json`;
  `guide-bank.yml` mode draft, items `next:10` writes guide + independent critic + reel script per question on high effort, one question at a time (Claude only; max effort timed out and burned the allowance, decision 315),
  saved on R2 `state/shortlist/guide-bank/<nnn>/`, one card each in Discord + Desk: Publish / Reviewed by Sara, publish (specialist topics) /
  Make reel (the only step with ElevenLabs credits) / Change / Skip. `pipeline/guide_bank.py`, `docs/channels/shortlist-guide-bank.md`.
- **Shortlist backlinks** (decision 260): built, then **parked** 21 Dec (decision 262: Reddit refused API keys; `backlinks.enabled: false`).
  `backlinks.yml` + `pipeline/backlinks.py` draft answers to public questions; posted BY HAND only, never log in to LinkedIn.
  Listings tracker: `docs/channels/shortlist-backlinks.md`.
- **Shortlist LinkedIn pack** (decision 262): after each reel goes through publishing, `linkedin-pack.yml` (`pipeline/linkedin_pack.py`)
  makes a card (Discord + the reel's Desk page) for business-topic reels: MP4 to download, English post, guide link for the first
  comment. Sara posts by hand as native video, then the page reshares - never Instagram links on LinkedIn.
- **Shortlist CRM**: advice only so far in `docs/channels/shortlist-crm.md`, click-by-click setup in `shortlist-crm-setup.md` (Zoho recommended; owner chose the free-edition start, section 7; nothing bought or built - each phase needs the owner's go).
- **Real-picture hunt** (decision 272, Shortlist `photo_hunt`): many more real photos per shot (press offices, Commons, Openverse, 12 Claude checks),
  real news/official article screenshots from the bot's own browser when no photo fits (headline + lead photo, ads blanked), and a numbered
  contact sheet of other real pictures with Use 1..6 on every storyboard card (Discord `sbq`, Desk `do: pick`). `pipeline/photo_hunt.py`.
- **Long-form videos** (decisions 269-278): YouTube explainers, 16:9, from an owner-approved script file in `longform/<channel>/`
  (pilot: `longform/shortlist/pilot.json`, readable copy `pilot-script.md`, fact check `pilot-factcheck.md`). Build: workflow
  `longform.yml` (`pipeline/longform.py`, renderer `Long` / `LongThumb` in `render/src/Long.tsx`, maps `MapShotWide`); results in
  Discord + R2 `<reels>/longform/<run>/`; the owner uploads by hand. Every script is fact-checked against official pages, news and
  newer announcements before review (decision 275). Shortlist: counts rounded down with "se zyada" (274), map fly-ins with a ring on
  named places (276), Pakistan lines show Pakistan (277).
  **The edit follows the voice** (decision 285): script shots carry `at` words, cards build on the spoken line (`on`, `side` pictures),
  `words` / `split` / `image` (AI illustration) shots; every build posts review sheets (`pipeline/longform_review.py`, R2 `<run>/review/`);
  re-run with `reuse_voice` to keep voice, music and pictures. Shots may carry `logo` (real logo card, used freely - decision 286); illustrations show invented people as the shot needs. `stock` = Pixabay subject footage beside place `video` (decision 288: show what the line says, not skylines). Words screens lie over a dimmed picture, never bare dark; logos the finder cannot get live in `brand/<channel>/logos/`, `plate` = name card where the logo is an emblem (decision 291). Audit: `docs/channels/shortlist-longform-audit.md`.
  `media.reva-works.com` IS reachable from Claude's sandbox for downloads (checked 22 Dec).
- **Speaker badge** (decision 282, 22 Dec): **ON for Shortlist** - the founder's still photo (name on it, no title) at one fixed size
  top-left (206x267 at 40,150, 20% under the reference, owner 22 Dec) with a waveform of the voice's real loudness, all reel except cover, SAVE THIS and end slate; layouts start
  below it (`SpeakerSafe`), AI pictures keep the corner calm; `look.json -> speaker` (off: `enabled: false`); `render/src/components/SpeakerBadge.tsx`.
  Post anything to a channel's Discord: `discord-note.yml`. No AI face; other talking-head options parked.
- **Interview reels** (decision 296, 23 Dec): Shortlist topic `Interview: <question>` -> Fahad asks, Sara answers (profile `cast`,
  two voices joined), two portrait cards over a Pixabay Dubai skyline (stock for this format only), the guest's picture or fact
  card in the middle (`render/src/components/Interview.tsx`, `make_reel.speak_cast` / `apply_interview`).
- **Shortlist Discussions** (decision 297, 23 Dec): a separate engine, its own rules (`docs/channels/shortlist-discussions.md`):
  Fahad opens with an anonymised query and asks follow-ups, Sara explains, 2-3 min vertical. Scripts `discussions/<ch>/*.json`;
  `discussion.yml` step card (no credits) / tone (intro + first follow-up voiced first); `pipeline/discussion.py`, `two_voice.py`.
- **Map shots** (decision 242, owner approved 17 Dec): `mapshot/` + `pipeline/mapshot.py`; channels opt in with profile
  `map_shots` (Brick & Mortar Global on); a photo beat's `map` (outline / route / pins) becomes an OpenStreetMap clip.
  OpenStreetMap only (no Earth Studio, no Google 3D tiles). Test renders: `poc-map-flights.yml`.
  **Earth Studio look** (decision 264, 21 Dec): profile `"map_style": "satellite"` (Brick & Mortar on) - satellite fly-in from high up,
  tilt + slow orbit, glowing ring round the place, flat + half resolution + local tile cache (`mapshot/tile-cache.mjs`), ~3 min a clip;
  test set `sat` in `poc-map-flights.yml`. EOX licence for commercial use still to confirm.
  **Toy 3D look** (decision 303, 27 Dec, owner chose it for Shortlist + Brick & Mortar): profile `"map_style": "toy"` - close shots land on
  OSM buildings as clay blocks, toy trees, the district's OSM boundary as a glowing fence in the channel colour, slow tilted orbit;
  wide areas and routes still fly in by satellite; test set `toy` in `poc-map-flights.yml`.
- Parked: multilingual channels (Hindi/Urdu + Spanish first), public "engine" repo, analytics loop, TikTok.

## Conventions
- Questions for the owner: always ask them as a quiz (the multiple-choice question tool), never as plain text (owner, 10 Dec).
- Owner guidance: when telling the owner to open a page on any website (Meta, Cloudflare, GitHub, the Desk), always give the direct link (owner, 8 Dec).
- **Photo library (Desk, Marketing > Library, decision 138)**: owners add photos (upload, link, Find on Commons/Openverse) and videos (MP4/MOV/WebM up to 95 MB into the Desk bucket `desk-media`, decision 165; reels use matching clips first, never ads) with one rights tap; `library-sync.yml` (`pipeline/library_sync.py`) tags them, cuts out on request and puts usable ones in `data/library.json` as `lib-<id>` - reels and `ad_make.py` use them first. Plan: `docs/channels/library-plan.md`. AI pictures the reels make are filed there too, under "AI pictures (generated)", never as real photos (decision 245, `pipeline/generated.py`, past ones: `library-generated.yml`).
- **Envato Elements (decision 140)**: the bot never downloads from Envato. `pipeline/envato_find.py` (workflow `envato-find.yml`) finds Elements photo pages through Brave; a person downloads; the Chrome extension `extension/desk-library/` (zip: `scripts/build-extension.sh`, commit the zip) sends the file to the Desk Library as Bought, licence code optional.
- **Asset library**: before generating any image/SFX/music, search `python pipeline/library.py find <words>` (index
  `brand/<channel>/library/index.json`, files in R2 `library/<channel>/`). Add new assets via `library-ingest.yml` (decision 114).
- Commit with attribution lines; push to `main` (the bot itself also commits `data/covered.json` → always
  `git fetch && git rebase origin/main` before pushing).
- Trigger workflows with `env -u GH_TOKEN gh api -X POST repos/revaworkspk-dot/ai-reels-bot/actions/workflows/<wf>/dispatches`.
- `media.reva-works.com` and GitHub artifact storage are not reachable from Claude's sandbox; read results via run logs.
- Test renderer changes locally with `REMOTION_BROWSER_EXECUTABLE=/opt/pw-browsers/chromium_headless_shell-1243/chrome-headless-shell-linux64/chrome-headless-shell npx remotion still ...`.
