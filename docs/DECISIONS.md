# Decisions log

Each entry: **decision** — why — (rejected alternatives). Newest last. Keep this updated when the owner decides something.

## Platform & infrastructure
1. **Everything runs in the cloud; nothing on the owner's PC** — owner wants zero local dependency. (Rejected: local Windows box, local Claude.)
2. **GitHub Actions does all work; Cloudflare Worker is the always-on Discord listener; R2 holds media** — free tiers, no servers. (Rejected: VPS, Railway/Fly.)
3. **Repo stays private** — the playbook (prompts, persona, formats, sound design) must not be copied; logs/drafts stay hidden. If minutes run out, buy GitHub Pro / minutes. (Rejected: public repo for free minutes; "GitHub fame" goal scratched.)
4. **Every result is a link or a Discord message — no ZIP downloads** (friction removed at the source).
5. **Never lose paid work** — media saved before render; resume/redo reuse voice + music; Retry re-runs with saved inputs on the latest code.
6. **Jobs run in parallel**; credits counted per item (shared balance double-counts).
7. **Heaviness accepted** — ~15 keys / ~14 workflows / ~3.5k credits per reel is fine for the quality. (Owner declined lightening.)

## Control & workflow
8. **Discord is the control panel**; approval gates at **topic → script → voice → video → publish**. Nothing publishes without a tap.
9. **Voice preview before video** (with the composed music mixed in) — a bad take costs ~900 credits, not a whole reel.
10. **Daily scout 9 AM PKT** + manual `/scout` + ➕ More topics + **breaking-news watcher every 3 h** (no Claude, no credits).
11. **Topics never repeat for 3 days**; **permanent topic numbers #T-101…** with status log; `/topics`, `/pick`.
12. **Ask before spending ElevenLabs credits on tests.**

## Models & voice
13. **Claude via Max subscription token** (Claude Code headless), no API key / pay-per-use.
14. **Opus for scout, writer and critic** (owner choice; quality over limits).
15. **Voice: ElevenLabs `eleven_v3`**; owner's clone sounded bad → **Titan (library voice)** for now; owner will re-clone with hype energy later. Voice settings in `channels/ai/profile.json` (not GitHub variables, which Claude can't edit).

## Content rules
16. Pillars: news 35 / dark side 25 / explainer 20 / conspiracy 20 (**theory vs reality** framing). Politics allowed (AI-related), **religion blocked**.
17. Every factual claim sourced; no invented quotes; no AI images of real people.
18. **Narration is clean — no hedges, no "according to"**; attribution on screen + "Sources:" line in the caption. Shaky stories flagged to the owner (✅/⚠️/❌ verification badge), not hedged in the voiceover. Claims framed as claims only when the story *is* a claim ("OpenAI claims…").
19. **One "my take" line per reel** from `channels/ai/persona.md` — fights "inauthentic content" and builds a persona.
20. **Rotate formats, hook styles, caption styles, recurring series** — avoids repetitive-content flags.
21. Reels **40–50 s, 80–100 spoken words** (v3 speaks ~115–120 wpm).

## Visuals
22. Toxic-green neon look (brighter grade); Remotion template with kinetic captions, transitions, grain.
23. **≥50% real-world shots**; real brands/people/products/places always get real visuals.
24. Logos neon-tinted (Simple Icons → Wikipedia → Commons, plain newest version). Website captures in a browser frame; bot walls detected → Internet Archive → skip.
25. **Pixabay removed** (generic stock broke the feel); no stock b-roll. Pexels optional.
26. **Show what is said**: AI images literal + realistic editorial style (no horror clichés); metaphors become **stickers** (pop-in cut-outs with matching sounds — "visual punchlines" + mickey-mousing). Critic checks visual matching per beat.
27. Paper cut-out / evidence-board style for dark side + conspiracy; neon for news + explainers.
28. **Covers A/B** (real B&W cut-out + AI texture library + 2–4 huge words + series badge); first beat matches the cover.

## Audio
29. **Music composed per reel** (ElevenLabs composition plan timed to the voice: hook → groove → drop on the twist → seamless loop), **matched to the emotion of the finding**; dark findings never get upbeat music; audible from second one (levelled). Library = fallback only.
30. **SFX generated per reel** in a story texture + 0–2 stingers; whoosh quiet, on ~half the cuts; effects duck under the voice.

## Publishing & growth
31. YouTube Shorts + Instagram Reels + Facebook Reels first (TikTok later). AI-content disclosure on YouTube.
32. **Location tag only for a genuine place in the story** (no city-hopping for reach).
33. **Schedule slots**: US prime / UK evening / PK evening; Instagram scheduling via our own slot queue.
34. **English first**; multilingual (Hindi/Urdu + Spanish first) parked.
35. Distinctiveness > volume: 1–2 quality reels/day; own voice clone + my-take + series.

## Next
36. **Channel profiles** so the system can be copied to other niches — see `docs/MULTI_CHANNEL_PLAN.md`.
37. **Channel #2: Shortlist Consultancy (Dubai/Gulf)** — growth + lead-gen for shortlist.ae; magnet 40 / setup 30 /
    wealth 20 / culture 10; same engine and pace, **no sensational/conspiracy tone** (UAE media law); money topics
    education-only; every number verified on official portals; CTA on every reel. Spec: `docs/channels/shortlist-dubai.md`.
38. **Owner-visible dials per channel** (`/profile`, `/dial ...`) with a changelog so angle changes are deliberate and traceable.
39. **Shortlist channel: every reel teaches** — each script has one concrete `lesson`, specific facts (official,
    dated numbers), an example and an on-screen **takeaway card** ("SAVE THIS"); the Critic rejects reels where the
    viewer learns nothing specific. Drives saves (growth) and trust (leads).
40. **AI channel also teaches + targets high-value growth signals** — every script has a concrete `lesson`, 2–4
    `takeaways` on a closing **SAVE THIS** card (saves + rewatch, loops to the hook), a `share_line` (sends) and a
    `comment_prompt` (comments) in the caption, plus a follow prompt. Critic rejects reels that teach nothing concrete.
41. **Map flights instead of automating Google Earth Studio** (no API; manual tool) — automatic stylised map
    zooms/routes in the template (OSM-based, cached per place) + owner-rendered Earth Studio hero clips in a
    library for recurring landmarks (with Google attribution). Plan: `docs/MAP_FLIGHTS.md`.
42. **Map flights: OpenStreetMap-only, proof of concept first** — owner accepts the feature only if the PoC looks good
    (smooth, sharp, on-brand, fast, free). No Earth Studio/manual clips; no Google 3D tiles.
43. **Stickers: verified clean cut-outs, one per spoken item, smart placement** — "matches" pulled a Matchbox Toys
    factory photo (first search hit, no check) and it covered the hook text. Now: sticker library in R2
    (`library/stickers/`) → AI-generated isolated object (paid once, cached) → search only if Claude confirms the image
    shows the object; no clean cut-out = no sticker (never a framed photo). Spoken lists get one sticker per item,
    popping on its word, in a row, staying until the beat ends. Placement (`pipeline/sticker_layout.py`) never covers
    captions/badges/unread text or faces; text may be covered once read, or when the Writer marks `placement: "on"`
    (covering is the joke). No stickers on the hook beat. Voice tags are stripped from all on-screen text.

## Channel profiles (refactor done, Nov 2026)
44. **One engine, channel folders** — everything niche-specific moved to `channels/<id>/` (profile, bible, persona,
    formats, scout, look, dials); engine prompts keep `{{variables}}` filled per channel; a channel may replace a whole
    engine prompt with `channels/<id>/prompts/<role>.md`. (Rejected: a copy of the repo per niche — fixes would not
    reach every channel.)
45. **The AI channel keeps its original storage and secret names** (`reels/<run>/`, `state/`, `data/covered.json`,
    unprefixed secrets) — no migration, old Discord buttons keep working, zero risk to the live channel. Only new
    channels are namespaced (`reels/<id>/…`, `state/<id>/…`, `…_<ID>` secrets). (Rejected: moving AI to `reels/ai/…`.)
46. **A new channel's Discord channel id lives in its `profile.json`, not in a secret** — it is not sensitive, the
    Worker needs it to route commands, and Claude can edit it. Only the default (AI) channel may fall back to the
    `DISCORD_CHANNEL_ID` secret, so a new channel can never post into `#reels` by mistake. Publishing keys stay
    secrets with a `_<ID>` suffix. (Changed from the plan's `DISCORD_CHANNEL_ID_<CH>` secret.)
47. **Dials are stored in the repo and change prompts only when set** — `/dial …` commits `dials.json` + a changelog
    line; with no dials the agents' prompts are byte-identical to the channel defaults. `/dial focus` counts down
    scouts; `/dial cta` is appended to captions by code (not left to the Writer); `/pause`/`/resume` stay global.
48. **A golden test guards the AI channel** — `tests/golden/ai.json` (captured before the refactor) pins prompts,
    schemas, models, Discord cards, storage paths and the EDL; engine changes must keep it green or re-capture on purpose.
49. **Scheduler minutes stay flat** — the slot scheduler publishes the AI queue itself and starts a separate publish
    job for another channel only when that channel has something queued.

## Channel #2 build (Shortlist, Nov 2026)
50. **Shortlist is committed as a draft channel (`"enabled": false`)** — no scout, no slots, not in the Discord Worker,
    no extra GitHub minutes until the owner supplies a Discord channel and picks a narrator. Its cron lines sit
    commented in `daily.yml` / `scheduler.yml`.
51. **UAE rules live in the bible + Critic variables, not in a dial** — strictness is this channel's default, so
    `/dial sensitivity` cannot loosen it by accident. "My take" becomes **"From our desk:"** (we, not I).
52. **CTA and disclaimers are added to captions by code** (rotating CTA, footer `shortlist.ae`, "Educational content,
    not financial/legal advice." on money pillars) — never left to the Writer. `/dial cta` overrides the rotation.
53. **Look is theme-driven**: fonts (Cormorant Garamond + Inter bundled, OFL), calm background, low grain, no scanlines,
    no glitch cuts are options in `look.json`; the AI channel's frames are pixel-identical to before.
54. **Scout sources are Google-News RSS queries restricted to official and major UAE outlets** plus two outlet feeds —
    stable URLs, covers WAM / media offices / regulators. The breaking watcher only alerts on fresh *official* items.
55. **Narrator: shortlist of 7 library voices, owner picks by ear**; free previews first, paid like-for-like test only
    after the owner's OK. Provisional voice: Patrick International Narration.
56. **Shortlist narrator = Titan** (same library voice as the AI channel) — owner's choice; no paid voice test run.
    Premium tone comes from the Shortlist bible's delivery rules. (Supersedes the provisional pick in 55.)
57. **`#shortlist` lives in the Reva Reels server** (created by the owner; the bot has no Manage Channels permission).
58. **Shortlist switched on and everything merged to `main`** (owner: "merge and switch on") — daily scout 8:47 AM
    Dubai, slots UAE lunch / UAE evening / India-Pakistan evening, breaking watcher on official announcements.
44. **Voice retakes: More energy really adds energy; Redo voice vs Redo voice + music** — "More energy" set v3
    stability to 0 (Creative), which made takes random and whispery, i.e. calmer. Now energy = energetic voice tags
    swapped into the text ([whispers]/[mysterious] → [urgent]/[excited]) on Natural stability. Voice-card buttons:
    More energy / Calmer / 🎙️ Redo voice keep the current music (~600 credits instead of ~1,100); 🎙️🎵 Redo voice +
    music composes new music. If a retake is >4 s longer/shorter, the music is re-composed automatically (card says so).
59. **Per-channel pronunciation rules** (`profile.json -> pronunciation`) — Titan read "DIFC"/"ADGM" as words (the
    text cleaner lower-cased unknown all-caps words). Shortlist now spells regulator/free-zone acronyms letter by letter,
    keeps word-like ones (RAKEZ, VARA…), says "AED 12,500" as "12,500 dirhams"; captions keep the written form and word
    counts never change. AI channel unchanged (no rules).
60. **Pre-publish QA on every reel** (`pipeline/qa.py`, free, runs before the render) — predicts what a viewer would
    notice and lists it on the video card ("🔍 Check before publishing"): words on screen the voice doesn't say, plain
    text slides, visuals that fell back, numbers on screen not in the voiceover, <50% real shots. Prompted by a
    "DIFC VS ADGM" slide while the voice said "and". Every bug the owner catches also becomes a test.
61. **Missing logos fall back to real photos, not text** — acronym brands (DIFC, ADGM) now find their logo via the
    full Wikipedia name; if still missing: real photo(s) of the brand, and only as a last resort the names as text,
    joined the way the line says them ("&" unless the line says vs/versus/against).
62. **Stickers never cover text** (changes #43's "may be covered once read") — the frame review flagged a title half
    hidden by a sticker and article lines covered. Headlines, titles, stats, names and website/screenshot pages are
    off-limits for the whole shot; only `placement: "on"` (covering is the joke) may cover. No space -> smaller -> dropped.
63. **Frame-review fixes**: one series badge on the cover (the overlay badge waits until the cover is gone); collage
    elements are never wider than their slot (a wide logo was cut off at the left edge); Shortlist AI images must be
    literal UAE scenes of the line - no generic stock, Western settings or symbolic law books/gavels.
64. **Shortlist ends on a brand end slate, not the SAVE THIS card** (owner) — the last picture blurs to navy, the
    "S." icon lands and opens into the Shortlist wordmark, then the reel's own `cta_hook` ("Moving your DIFC firm onto
    the mainland?") and "Talk to Shortlist · shortlist.ae", with a sonic logo (generated once, cached at
    `library/brand/shortlist/sting.mp3`) while the reel's music fades out. The last spoken line is a bridge to it.
    No "DM us SETUP", no keywords, no "link in bio". Takeaways stay in the caption. AI channel unchanged.
65. **Highlighted text must be readable** (owner: the zoom left the highlight far away and tiny) — website captures are
    taken at 2x pixels, the highlight box is the exact phrase (not its whole paragraph), and after the highlighter
    starts the page zooms (up to 3.2x) onto the phrase and straightens, inside the browser frame. Both channels.
66. **Redo visuals keeps the approved voice and music** (it re-recorded both before) — only pictures, stickers, SFX
    and covers are regenerated; saves ~1,000 credits per redo and never replaces a take the owner approved.
67. **Logos with a solid background are cleaned** — logos are drawn white, so an opaque logo became a white rectangle
    (seen on a Shortlist cover). Plain backgrounds are keyed out; busy ones are skipped (next candidate / fallback).
68. **Old reels can be re-edited for free** — Make reel with `resume_run_id` now re-applies the channel's current
    rules to the saved media (ending: SAVE THIS -> brand slate, logos re-cleaned, caption rebuilt, QA) and renders.
    No new voice/music/pictures; doesn't add a second "covered" entry; never overwrites newer topic state.
69. **Solid-badge logos** (white text on a coloured block) keep their lettering instead of becoming a blank white box;
    logos that would still render blank are skipped.
70. **No glowing white boxes** — stickers that are a plain rectangle (failed cut-out, blank card) are rejected,
    including bad copies already in the sticker library; re-edits drop them from old reels.
71. **Collage slots have fixed widths** — elements and their labels never leave the frame or run over the neighbour;
    long labels wrap and shrink; long stat labels wrap.
72. **Shortlist AI images: no foreign documents** — passports/IDs closed and generic, no country name/emblem/flag,
    people match the story's setting. Re-edits can regenerate a single bad picture (`regen_at`, ~330 credits each).
73. **Sources in the caption only, never on screen** (owner, Nov 30 2026; changes #18's on-screen attribution) — no
    "SOURCE …" tags on pictures and no "CAPTURED … / VIA INTERNET ARCHIVE" line under web pages, on both channels.
    The caption's "Sources:" line is the attribution; web captures still show the real page and address bar.
74. **Shortlist palette: champagne navy** (owner pick from the palette mock-ups) — navy lifted to #4A6290/#22345E,
    champagne gold #F3E3BE/#E9D29E, brightness 1.14. Other options stay in `channels/shortlist/palettes.json`.
75. **Document stickers are always generic** (a library "passport" sticker was a British passport in a China story) —
    passports/IDs/visas/flags get their own library key (`*_generic`), a prompt with no country name/emblem/flag, and
    the sticker checker rejects country-specific ones unless the line names that country. Re-edit `regen_at` removes a
    sticker that is on screen at that moment.
76. **Varied cut-out entrances** — cut-outs, photos and collages arrive with slide up / roll in / drop in / swing in
    (rotating, per channel in look.json `entries`), and a hard "slam" (bang) only on twist beats. Re-edits add them too.
77. **Targeted re-edit fixes** (`fix` input): "35=image:<prompt>" replaces one picture with the owner's prompt (~330
    credits), "39=photo:<search>" swaps in a real photo (free); the end slate background follows the new last picture.
    The Shortlist "people match the story" rule means the story's subject (Chinese founders here), not locals.
78. **Covers are attached to the video card** (small JPEG previews) instead of linked - a link alone sometimes showed
    as an empty "Cover A/B" card. Re-edits re-place stickers on a replaced picture (a sticker had landed on a face);
    QA counts numbers said in words ("six thousand six hundred fifty" = 6650).
79. **Lessons are recorded centrally** — `docs/LESSONS.md` lists every problem seen in real reels, its fix and
    whether it is engine-wide (all channels) or channel-only; every reel's QA + frame-review notes are appended to
    `state/<channel>/lessons.jsonl` in R2 so recurring problems can be turned into rules.
80. **Shortlist voice = the owner's own clone** `7fG9SDkQA4X1OmQsITpL` (owner, Nov 30 2026; supersedes #55 Titan).
    The AI channel stays on Titan. Re-edits can re-voice a finished reel (`revoice`): new take with the channel's
    current voice, cuts/stickers/SFX/captions re-fitted to the new timing, pictures and music kept (~1 credit/char).
81. **Owner answers (Nov 30 2026)**: #T-106 left as is; Shortlist covers = "soft bright"; weekly quality digest on
    Mondays (Claude groups the week's QA/frame-review notes per channel into top recurring issues + suggested fixes,
    posted to Discord); the end slate gets a WhatsApp/phone line (`look.json -> outro.contact`) once the owner sends it.
82. **Shortlist contact: +971 50 566 3645** (WhatsApp / call; corrected by the owner 7 Dec 2026, was +971 52 845 5919) — on the end slate under shortlist.ae and as a caption line.
83. **From the first weekly digest (owner: "build"), both channels**: exact-name rule for real shots (no parent/sister
    organisations), AI pictures never draw official documents (fake text) - removed from prompts and forbidden in the
    style, critic swaps them; website captures centre the highlighted phrase and drop a highlight that would touch an
    edge. Golden re-captured on purpose (writer/critic wording, AI image prompt suffix).
84. **AI pictures may show passports/IDs again** (owner: the red Chinese passport was good; supersedes the document
    ban in #83) — the rule is only that a document belongs to the story's own country, named in the prompt, closed.
85. **Shortlist delivery: energetic, confident, credible** (owner: his voice sounded asleep under the calm rules
    written to tame Titan) — 5–7 tags incl. [excited]/[emphatic], 2–3 "!", short punchy lines; channel voice speed 1.1
    (`profile.json -> voice_settings`). Tone is tested on short clips first (Voice test, mode=tones) before whole reels.
86. **Shortlist voice model = eleven_v4, voice defaults, calmer tags** (owner: "the voice works great now but too
    energetic"). ElevenLabs history showed the owner's well-performing other bot uses eleven_v4 with the voice's own
    settings (stability 0.5, similarity 0.75, speed 1.0); Shortlist had inherited eleven_v3 from the AI channel. On v4
    the energetic tags of #85 overshoot, so delivery is now 2–4 calm tags (confident/curious/serious/warm), at most
    one "!". Supersedes the tag/speed part of #85. Model is per channel (profile `tts_model`); AI stays on v3.
    Optional own key per channel: secret ELEVENLABS_API_KEY_SHORTLIST, used only if it is a real sk_ key.
87. **People in AI pictures reflect the nationality of who each beat is about** (owner: Chinese people appeared in a
    US-office shot after the China reel). Cause: an example in Shortlist's image_style was appended to every prompt.
    Same for passports: image_style now says no passports/IDs/flags unless the prompt asks. Examples never go into image_style; the critic makes each people-prompt name its own nationality. AI golden
    re-captured for the critic rule (intended).
88. **No 6-second opening** (owner: "the first slide remains 6 seconds"). Shortlist: the hook card lasts ~2.6s, then
    cuts to the same picture with a new camera move; any other picture over 4s is split the same way; the hook beat
    is ≤8 spoken words. Per channel in look.json (hook_seconds, max_shot_seconds); re-edits apply it too (free).
89. **Editing review (owner: natural crisp look, more styles, more Discord control)**: five named edit styles in the
    engine (crisp, newsroom, punchy, explainer, documentary - cut rhythm, hook length, max shot length, camera moves).
    Shortlist picks by format (breaking→newsroom, myth/countdown→punchy, comparison/before-after→crisp,
    nobody-tells-you→explainer, story→documentary; default crisp). New dials: `/dial edit`, `/dial pace`,
    `/dial visuals` (real/balanced/illustrated), `/dial length` (short/standard/long). Critic (engine, AI golden
    re-captured): named real events never get invented AI people; pictures show the place the line says; AI prompts
    never ask for readable writing. Shortlist image style: no signs/labels/maps with writing, natural not glossy.
90. **`/fix` in Discord + readable page shots** (owner: "build the /fix command and the other two").
    `/fix at:<second> change:<image|photo|redo> [text] [reel]` re-edits the channel's latest reel (run id kept in R2
    `state/<ch>/last_reel.json`) and replaces one shot; one fix at a time so fixes build on each other. Page shots
    (website/article) now always stay inside the frame (push-in capped), wide pages are captured at their own width,
    the highlighted phrase gets a spotlight (the rest dims), light text on photos gets a frame instead of a colour wash,
    and a phrase that is unreadable on its own background is shown without a highlight. Applies to both channels
    (renderer); AI golden re-captured for the new footer on the check card.
91. **Voice retakes keep a way back** (owner preferred the older take after "Redo voice + music"): every re-recorded
    voice preview has "⏪ Use the previous take → make video", which renders on the replaced take's own voice + music.
92. **Dead page shots fixed at the capture** (owner: "the frames are dead"). Pop-ups/backdrops removed before every
    capture, fade-ins waited for, one retry; no-highlight pages glide. Free page re-capture: `/fix change:pages`
    (workflow input `recapture`). Acronyms expanded in photo/logo searches via profile `search_aliases`.
93. **Money is "dirhams", never AED** (owner). Shortlist bible: narration, screen, stat slides, covers all say
    "dirhams"; voice safety net rewrites any AED form; stat slides drop an AED prefix (look.json currency_words).
94. **Owner's quiz answers (Nov 30)**: acronyms - test "A D G M" (spaces) in one clip before changing reels; lists
    become picture sequences + checker rejects pages that don't show what is said; storyboard = one card per shot
    in a Discord thread; Claude-made graphics = plan + mock frames first; Shortlist own ElevenLabs key skipped.
95. **Spoken lists are never one still picture** (owner: "ADGM premises could have been an office cut-out"). Writer:
    every list of 2+ concrete things gets one sticker per item on its word (max 4 a line, on top of the 2-4 metaphor
    stickers; up to 10 a reel). Writer + critic: a website/screenshot must visibly state the line (no generic landing
    or application page, highlight = the exact backing sentence). Engine prompts - AI golden re-captured.
96. **Storyboard before render (Shortlist)** (owner: "each frame should fall to my discord separately… once all frames
    are accepted we can render"). After Voice good: pictures are gathered, then a thread under the reel gets one card per
    shot (real still incl. captions/stickers, the line, the source/prompt, the frame checker's note) with ✅ Keep /
    🔁 Redo / ✏️ Redo with my comment (Claude turns the comment into a prompt, photo search, logo or page) / 📷 Real
    photo; each change is a short no-render job that resumes from the board's latest run (serialised per board; pointer
    in R2 state/<ch>/boards/<board>.json) and edits its card; 🎬 Render makes the video. Profile flag `storyboard`.
97. **Designed graphics, free (Shortlist)** (owner approved the mock frames; "build a reel to find out"). New shot types
    drawn in code in the channel look: `checklist` (items tick in on their words), `steps`, `compare` (recommended side
    filled), `document` (stamp lands on its word, no fake text). Profile flag `graphics`; schema adds them only for
    channels that opt in, so the AI channel is unchanged. Bible: use instead of AI pictures for information lines, max
    3 a reel, never beat 0 or two in a row. Acronyms stay hyphenated (owner: spaces sounded the same - leave it).
98. **Storyboard comment can make a graphic** (owner: "add the document graphic option to the comment box"). ✏️ Redo
    with my comment can now turn a shot into a document (stamp + seal), checklist, steps or comparison graphic - free.
    A split shot keeps its numbering (later halves continue the same graphic via `offset`, no cut).
99. **Owner's exact words, applied in code** (owner: "we should literally be able to paste a whole script… exact word
    for word replacements"). In the Claude session: workflow make-reel, mode script, `script_url` + `edits` JSON -
    `{"replace": [["old", "new"]]}` (each old text must appear exactly once) or `{"narration": "<full script with
    [tags]>"}`. No writer/critic rewrites words; beats are patched in place, or re-split around the locked words.
100. **One reel never shows the same photo twice** (owner: "three repetitive cards"). Real-photo searches skip images
    already used in the reel (URL + 64-bit perceptual hash), and 🔁 Redo on a real-photo card returns the next
    different photo from that shot's search (free).
101. **Storyboard taps are queued, never dropped; Render stays at the bottom** (owner: "fix both and render").
102. **✍️ Edit words button on every script card** (owner: "how do I use your version from Discord"). Opens a text box
    pre-filled with the narration (tags included); the submitted text becomes the script word for word (same `edits`
    path as the Claude session). Both channels - AI golden re-captured for the extra button.
103. **Cover card in the storyboard can be changed** (owner: "why does checker give no option to redo this"). Buttons:
    🔁 New cut-out (a different hero object, never paper), ✏️ Change with my comment (words / cut-out / backdrop),
    🖼️ No cut-out (words on the backdrop). The first beat and the A/B cover images change together. New reels never
    use a sheet of paper/document as the cover hero (it reads as an empty white panel).
104. **Shortlist look = Swiss editorial (light)** (owner: "too dark… brighten the channel"; quiz: Swiss editorial,
    light backgrounds, bright real Dubai photo behind the cover words, serif for cover words only). Renderer light
    mode (theme.mode = "light", src/light.ts): white/grey paper, ink text, navy #1E3A8A + amber #E8B04B, no glows,
    grain or vignette, captions on white chips, bold sans titles (headFont body), cover = bright real photo of
    `cover.place` with the words on a white card, light end slate with a dark logo. Old champagne-navy theme kept in
    look.json -> previous_theme_dark. AI channel unchanged (no mode set). Long stat numbers now shrink to fit (all channels).
105. **Repository made public** (owner, 2026-12-03: "lets open our repos for better processing"), reversing the earlier
    "never open the repo" rule after the risks were explained (playbook + run logs + history become public). Before:
    full-history scan found no committed keys; no workflow can be triggered by outsiders (only dispatch/schedule/push).
    Gains: 4-core GitHub runners (renders use all cores) and unlimited Actions minutes. Rule from now on: never commit
    a key, never print one in a log.
106. **Shortlist writes for the ear** (owner: "seven hundred dirhams vague", "no one would know ORN and BRN… speak the
    whole words, acronyms on screen"). Bible: no prices unless the cost is the story; practical HOW instead (system,
    ID, where to apply); every fact a full sentence; no spoken Myth/Reality/First-Second labels; little-known acronyms
    spoken in full and shown short on screen only; no empty recaps; critic's "heard once" test. Polish may never add
    numbers, labels or acronyms.
107. **Honest publish results + photos checked by Claude + no stuck installs** (owner: "lets fix these three and park
    the reel", 2026-12-04). Publish: Discord title says 🚀 Published / ⚠️ Partly published / ❌ Not published, each
    failed platform with a plain reason (expired key, missing permission, limit, processing), a 🔁 Try again button
    that only re-posts the failed platforms (published.json in R2 remembers what is live, so nothing posts twice), and
    the GitHub job goes red. Real photos: Claude (checker model, Max subscription, ~4s) looks at each candidate before
    use and skips another place/event/kind of thing, maps, posters, pages of text (up to 4 per search; none left -> the
    usual AI picture; checker down -> accept as before). apt installs capped at 4 min with retries
    (`scripts/apt-install.sh`) after a 47-minute hang.
108. **Faster renders: sticker outlines as one SVG filter** (owner: "fix these three"). Measured on 4 CPU cores: the
    white cut-out border was 8-10 chained CSS drop-shadows whose cost grows exponentially (a photo cut-out: 397s per
    60 frames dark, 129s light). Now one SVG filter (`render/src/components/Outline.tsx`, same ~10px border + shadow /
    glow): 57s / 21s; stickers 216 -> 35s dark, 103 -> 20s light. Same look (before/after stills compared). Not done
    (changes the look, owner's call): dark-theme film grain + colour filter (~3 min per AI reel).
109. **Scripts sound like a person, not a template** (owner: "a lot of pointless before and number one and after…
    not really human"; quiz: delete the formats AND add the rule, both channels, ban AI phrases). `countdown` and
    `before_after` formats removed from both channels (their briefs asked for "number one…" / "how it was vs now");
    AI explainer pillar now rotates story / investigation / myth-reality, Shortlist culture_facts adds myth-reality
    and nobody-tells-you. Engine writer + critic (check 14): never speak the structure (number one, first/second,
    step one, before/after, then/now, myth/reality labels) and no stock AI phrases ("here's the thing", "but here's
    the twist", "let that sink in", "the result?", "buckle up"…); order and contrasts go on screen instead.
110. **The story picks the format; a free check backs up the human-voice rule** (owner: "put in all the solutions you
    proposed", follow-up to 109). The format used to be drawn at random before the writer saw the story, forcing a
    shape onto it; now the writer gets every format that fits the pillar (recently used ones marked, so rotation only
    breaks ties) and chooses the one that matches the story's real shape, and critic check 8 now asks "does the
    format fit" instead of "was the requested format followed". AI format briefs no longer quote template lines the
    model copied ("It started with…", "This just happened."). `script_engine.signposts` counts spoken structure and
    stock phrases in code (free); a hit goes back to the critic once with the exact phrases, like the other
    structural checks. Engine change: Shortlist gets the format choice and the check too.
111. **One list of banned "AI template" phrases** (owner: "yes do the one list change"). `pipeline/voice_rules.py`
    holds each phrase once (spoken example + pattern). The Writer and Critic prompts get the examples as
    {{banned_phrases}}; the free code check (script_engine.signposts) runs the same patterns. Add a new phrase in
    one row there; a test checks prompts and code use the same list.
112. **No double sign-off; one "Question? Answer." at most** (owner, on the Smart Gates card: "the last two statements
    are repeating"). Shortlist bible: the "From our desk" tip and the closing bridge must say different things, else
    they merge into ONE closing line (max 22 words, my_take). Engine (voice_rules.py, both channels): after the hook,
    at most one short rhetorical "Question? Answer." pair ("Unsure? Scan…"); prompts list it, code check sends a
    script with more back to the critic.
113. **Round numbers, short sentences - every channel** (owner: "over twelve million should be fine… numbers should
    be rounded… succinct and compact… push to all bots"). Engine Writer + Critic: numbers said the way a person says
    them ("over twelve million", "nearly a quarter of a million") unless the exact figure is the point (fee, date,
    deadline, law/vote count); stat cards show the same rounded number; exact figures in the caption only. Cut
    filler and repeats. Free code check (voice_rules.precise_numbers): decimals, "twelve point two", 3+ significant
    digits ("241,000") send the script back to the critic once.
114. **Asset library per channel, files in R2** (owner, 2026-12-04: "build the library, files in R2"). Every generated
    image, cut-out, prop, SFX and music track is kept at `library/<channel>/...` in R2 with an index in
    `brand/<channel>/library/index.json` (desc, tags, character, model, credits, used_in, source flow). Search it first
    (`python pipeline/library.py find ...`) and only pay for what is missing. Files reach R2 through a temporary
    `library-ingest-*` branch that `library-ingest.yml` uploads and then deletes, so they don't stay in the public repo.
115. **Mind Onion reel format approved** (owner, 2026-12-04: "pretty much in love with the format", reel 4 "Decode
    what relapse says"). 3-Second Test + Decoder series: hook quote on screen from frame 0, the "Peel it:" sticker
    peel with an onion-skin underside revealing a PEELED card, one science beat, one 60-second step, a seamless loop
    with no end card. Paper-craft parallax, layout C (bottom 40% for text, smart placement), a new image every ~2.5s,
    Recraft v4.1 Flash with the library searched first, Christopher at 1.2x. Spec in `docs/channels/mindonion.md`,
    prototype code in `brand/mindonion/compositor/`. Still made in a Claude session; port to the engine + Discord
    after a few more reels.
116. **🔁 Redo on a web page finds a different page, else a photo** (owner: "the redos really didn't work"; quiz:
    other page, then photo). Claude (Max subscription, free) looks for another official page (same organisation or
    the authority, never a consultancy/blog) that states the line, with a verbatim highlight; the same URL is never
    accepted. None found -> a real photo of the place/organisation it names. Also: Wikimedia thumbnails are fetched
    full size, and the photo check now demands a named building be the clear main subject (no district aerials,
    construction sites, other towers) and rejects event photos unless the line is about the event.
117. **Image model per channel; Shortlist tries Recraft v4.1 flash** (owner, 2026-12-05: "let's create a whole reel
    with recraft and compare cost with old reels"). profile.json `image_model` + `image_credits` (default
    gemini-3.1-flash-image, 330). ElevenLabs app quotes per picture: gemini-3.1-flash 406, flash-lite 206, krea-2-medium
    182, seedream-4 152, recraft-v4.1-flash 48 (owner's psychology channel pays ~40). Test reel: repatriation of capital
    from the UAE. Revert by deleting the two keys.
118. **Stickers: free search before paid AI; every verified cut-out cached** (owner, 2026-12-06: "yes make the sticker
    swap"). Order: R2 sticker library -> Openverse/Commons cut-out (clean + Claude-verified, free) -> AI generation
    (one paid image). Free finds are cached in library/stickers too, so each object is paid for at most once.
119. **Shared asset library across channels** (owner, 2026-12-06: "share assets where applicable between channels";
    quiz: share real photos + composed music; build it). `pipeline/shared_library.py`, index `data/library.json`
    (committed by each run like covered.json), files in R2 `library/shared/<kind>/`. Real photos: every photo a
    reel uses is kept; any channel's search tries the library first (Claude still checks it against the line).
    Composed music: before composing, a track with the same emotion + genre and about the right length (0.9-1.6x) is
    reused by any channel - free, but its drop isn't timed to the new reel's twist. AI pictures: reused only within
    the same channel and look, and only if Claude says it literally fits the new line; 🔁 Redo always makes a new one
    (still added). Stickers and cover textures were already shared. The Mind Onion index (decision 114) is separate.
120. **Shortlist: mostly no spoken pitch** (owner, 2026-12-06: "should the closing always be a CTA?" - quiz answer 1).
    The brand slate + caption carry the call to action. The voice ends on the "From our desk" tip or the takeaway. A
    spoken pitch only when the topic is a service Shortlist delivers (setup, licences, structuring, new-company
    banking): one line, fresh words for that story. "That's exactly what we map for clients" (three reels running) is
    on the banned-phrase list for every channel.
121. **Stock footage is allowed for the Africa Trade Connect website only** (owner, 2026-12-06: "bring in stock for atc").
    Decision 25 (no stock in reels) is unchanged. The ATC site lives on branch + folder `africa-trade-connect`, apart
    from the engine; workflow `atc-stock.yml` (hand-started, free, Pixabay) finds and trims clips for its hero collage.
122. **Weekly digest 2026-12-07: all four fixes** (owner: "do all now"). (1) Claude looks at every web-page capture
    before use (`pipeline/pages.py`): readable on a phone, no ads / garbled lines, the highlighted sentence states the
    line with the SAME number/date/name; unfit -> another official page -> a designed graphic (free) -> a real photo ->
    the usual AI picture. (2) Claude looks at every AI shot picture (garbled lettering, broken shapes, wrong subject):
    ONE paid retry, then it is kept (owner accepted the retry cost). (3) `versus` / `logo_vs` only for a real rivalry;
    deals, partnerships and "either works" use a collage. (4) Captions never linger across a cut onto the next shot.
    Not adopted from the digest: "no AI passports" (decision 84 allows them).
123. **The Desk looks and works like Fiori (Horizon theme)** (owners, 2026-12-08: the Desk's screens must look and feel like
    SAP Fiori, current Horizon theme; colours and the old navy/gold/Bodoni look no longer matter). Built with UI5 Web
    Components (`@ui5/webcomponents`, Apache 2.0) and the `sap_horizon` theme with its 72 font, bundled into the Desk's own
    static files (`erp/ui5/`, `npm run build` -> `erp/public/ui5/`, no CDN at run time). Shell bar, side navigation,
    icon tab bar, launchpad tiles, list reports, page headers with actions, dialogs, tables, message toasts. No SAP logo
    and never the name "SAP" in the product: it stays "Desk". Printed invoices and quotes keep the company letterhead.
124. **Client bookkeeping inside the Desk, in our own ledger** (owners, 2026-12-08). Shortlist keeps its clients' books in the
    Desk (new department "Client books", its own access area apart from the firm's Accounts), in the Desk's own double-entry
    ledger, not Zoho Books, for speed and control. The firm's own accounts (Accounts department, Zoho Books CSV) stay as they are.
125. **IFRS-ready from day one** (owners, 2026-12-08). One IFRS-based standard chart of accounts for every client (1 Assets,
    2 Liabilities, 3 Equity, 4 Income, 5 Cost of sales, 6 Operating expenses) with UAE heads (VAT recoverable / payable,
    corporate tax payable, end-of-service benefit, government / visa fees). Each client is set to "Full IFRS" or "IFRS for SMEs"
    (later drives year-end steps and statement layout). The one client above AED 50m (full IFRS) moves last.
126. **The AI files each invoice / receipt under a head; it never creates heads** (owners, 2026-12-08). When nothing fits it
    proposes a new sub-head under the right group, approved in Approvals. Order of work: first a daily encrypted backup of the
    live Desk, then Client books; later bank matching, VAT201, year-end close and IFRS statements, UAE e-invoicing through an
    accredited provider, and a first-quarter parallel run.
127. **Email reminders from Ask the Desk** (owners, 2026-12-08: "schedule reminders sent to email from the chat bot... which email
    address... if anything is missed it can quiz or give multiple options"). Reminders screen + chat steps `reminder.create` (Desk
    people, runs at once) and `reminder.external` (outside addresses, waits for an owner). Once or repeating (daily, weekdays Mon-Fri,
    weekly, monthly, yearly, until a date), in Dubai or Pakistan time. Sent through Cloudflare Email Routing from desk@in.shortlist.ae
    (verified addresses only). The chat asks with tap-to-answer buttons (tool `offer_choices`) when who / when / which is missing.
128. **The Desk's AI is a worker with as few limits as possible** (owners, 2026-12-08: "we want the ai within the system to be a
    worker without limitations as much as possible"). Build every new feature so Ask the Desk, email requests and the agents can do
    it themselves (a chat step or API action for everything a person can do on a screen), with defaults instead of questions and
    tap-to-answer choices only when a fact is truly missing. Kept on purpose, and each one changeable by the owners in Automation >
    Autonomy: anything a client or the public would see waits for approval unless an owner sets that step to "Let it run"; new
    chart heads in client books wait for an owner; nothing is deleted by the AI (Undo and reversals instead); the vault's stored
    passwords never reach the AI.
129. **Client subscriptions and what clients owe Shortlist** (owners, 2026-12-08). Under each client: every subscription we buy or
    manage (email, office suite, domain, software, phone, portals) with its login email and login type (optionally linked to the vault
    login), price, cycle, renewal date, and who pays: Shortlist's card / bank or the client's card / bank, with the card's NAME only
    (a card number is refused). When Shortlist pays, each charge becomes a billable expense on Shortlist's side (goes on the client's
    next invoice) and, if the client has books, an entry in them: cost against the new head 2175 "Due to Shortlist". Shortlist itself
    stands in the clients register like a client; its own subscriptions are never recharged. "Owed to Shortlist" adds up, per client,
    charges not yet invoiced plus unpaid invoices. On each renewal date the Desk asks "was it charged?" (one tap records it).
130. **WhatsApp as another way into the Desk, staff only** (owners' brief, 2026-12-08). Staff use a dedicated Desk WhatsApp number (Meta
    WhatsApp Cloud API) like Ask the Desk and Email the Desk: the Desk knows them by the number on their Desk user and works as them;
    strangers get no answer. The assistant's choices become buttons; reminders can go by email, WhatsApp or both; the house agents'
    questions go to owners and managers and are answered with one tap. Messages the Desk starts outside Meta's 24-hour window use approved
    templates. Messages to clients on WhatsApp come later, only with the owners' go, always through Approvals.
131. **WhatsApp leads answered by AI, with a person always one tap away** (owners, 2026-12-08: "we are converting leads through AI from
    the website or ads; should always have an option to ask for a human support agent; alert two or more numbers"). One WhatsApp number
    for staff and leads. The AI sales agent replies to leads by itself, without approval per message (an exception to decision 128's
    approval rule, chosen by the owners); firm prices and quotes still go to a person. Every answer has "Talk to a person"; asking for
    one alerts everyone on the support list by WhatsApp, and staff take over in the Desk or by WhatsApp. "Stop" ends all messages.
132. **Clients get WhatsApp access to their own companies** (owners, 2026-12-09). An owner or manager approves a client contact's WhatsApp
    number on their People record, with the person's consent and a level (documents / status / full). From that number they can ask about
    every company they are on and receive everything kept on it: licence details, shareholders, beneficial owners, passports, visas,
    Emirates IDs and copies of every document ("all documents can flow freely and information related to them as well"). No PIN.
    Passwords, logins and the vault are never available. The Shortlist owner emails stay the central sign-in for the Desk itself.
    Also: a "desk_document" template so the Desk can send files outside WhatsApp's 24-hour window (option 2).
133. **The WhatsApp sales agent guides, answers fully and hands over by itself** (owners, 2026-12-09, after the first live lead test: "only
    option it gives is to speak to a real person"). The agent knows shortlist.ae's services and their options (setup: free zone, mainland,
    offshore, bank account, golden visa; structuring; wills; tax, accounting and compliance), answers questions with substance (up to about
    120 words), asks one question at a time with tappable answers (buttons, or a list of up to 10), and handles mixed or unusual cases with
    judgment. "Talk to a person" shows on the first answer only ("agent" always works). Once the service, its key facts, a name and an email
    or call time are known, it marks the lead qualified: the deal moves to Qualified and the support list is alerted to take the chat.
    No prices are given (the site publishes none). Runs at medium effort (setting whatsapp.lead_effort).
134. **Reels and ads in the Desk: Shortlist first, ATC later** (owners, 2026-12-09). The Shortlist reels bot (the engine with
    `channels/shortlist/`) is brought into the Desk's Marketing department: a reels studio replacing the Discord cards, then static
    and video ad creatives, then Meta ad placement and spend with approval. The ATC reels bot is connected later, to the ATC side of
    the Desk, as its own bot channel (the Desk's `marketing.reel_channel` for atc stays empty until then; ATC wording rules apply).
    Built 9 Dec as Marketing > Studio: the bot reports with GitHub's identity token (no shared secret); Discord stays as it was.
135. **Access: generous, except money** (owner, 2026-12-09). When setting up any account, key or permission, grant everything a
    foreseeable future feature will need while we are at it (saves the owner repeat trips through settings). The one exception is
    anything that can spend money (e.g. Meta `ads_management`, payment or billing rights, paid-plan upgrades): raise a warning and
    discuss with the owner first. Applied first to the Meta "Desk" system user and its ads key.
136. **Static ads: quality first, Shortlist look** (owner, 2026-12-09). Be liberal with ElevenLabs credits on static ad
    creatives when they truly look better (each paid batch still needs the owner's go; nothing paid is retried blindly).
    Look: website fonts (Bodoni Moda headlines, Hanken Grotesk text - Inter rejected as "typical AI"), big readable
    headline of 3-6 words, the real Shortlist logo, and the entity the ad is about (DIFC, ADGM, DMCC...) as a faint
    typographic backdrop in our own lettering - sparing, never the entity's logo (implied endorsement; Meta + UAE risk).
    People: elegant, confident, attention-getting (incl. women), never sexually suggestive (owner asked for "a bit
    provocative"; Meta rejects suggestive ads and UAE decency rules apply) - woman-led vs man-led vs place-led versions
    are A/B tested and the data decides. Layout code `pipeline/ad_layouts.py` (overlay / split / band); model test
    `ad-test.yml` (run 48366634061: 9 ads, ~2,580 credits; Seedream blocked - ElevenLabs needs to approve ByteDance models).
    Same day: the owner wants ads to look "made in Photoshop, classical, real and grounded", not modern/AI - no pill
    buttons or visible gradient fades; film grade on every photo (warm, muted, grain, vignette), hairline frame,
    spaced-capitals kicker, headline with one italic word, a short paragraph, signature block (logo, site, WhatsApp).
    Layouts `magazine` and `print` in ad_layouts.py. Photos briefed as 35mm film with quiet space for the text.
    Owner's picks (9 Dec): layout **print** (classical print page); picture model **gemini-3.1-flash-lite-image**
    (~206 credits). Text never on a face (face check); a photo with no free side makes no ad - no substitutes.
137. **Photo reuse: as often as needed** (owner, 2026-12-09: "suitable photos can and should be used as often as
    needed"). The shared library ranks the best match, then the most-used (proven) photo, and offers up to 5; a photo
    may come back later in the same reel, never on two shots in a row (`real_assets.ReelPhotos`; re-edits avoid only
    the neighbouring shots); the AI-picture reuse check judges only the fit with the new line. Unchanged: every reuse is
    still checked by Claude against its line, AI pictures stay inside their channel and look, rejected candidates stay
    out for the whole reel.
138. **Photo library in the Desk** (owner, 2026-12-09). Marketing > Library: upload, paste a link, or Find (Commons +
    Openverse, ad-safe licences only); one library for Shortlist and ATC; Claude tags every photo; cut-outs on request;
    usable photos feed the shared reel library and the static ads. **Light rights rule**: one tap - My own / Bought
    (licence attached) / Free licence (PD, CC0, CC BY, CC BY-SA, credit filled in) / Source unknown. Only "Source
    unknown" is blocked from ads and reels (kept in the Desk for mock-ups, never uploaded to the public bucket).
    Identifiable people (UAE privacy law) or an authority's logo as the main subject keep a photo out until an owner
    or manager confirms. Plan: `docs/channels/library-plan.md`.
139. **Logos: editorial yes, ads only once confirmed; cut-outs checked by Claude** (owner, 2026-12-10). The owner asked
    whether the AI could "slightly regenerate" sourced photos through ElevenLabs so copyright and logos stop mattering:
    advised against and not built (a regenerated copy of someone's photo is still a derivative work, near-copies are
    still matched by agency bots, the image services' terms need rights to the reference, and a logo is a trademark
    whoever draws it). Agreed instead: (1) logos stay in normal posts and reels when the post is about that company or
    authority (editorial; real current logo, unchanged; never implying partnership; no UAE state emblems; a post with an
    authority's logo is not boosted - boosting makes it an ad). In the Library a logo as the main subject now keeps a
    photo out of ads only (`ads_ok` in data/library.json) until an owner or manager confirms; recognisable people still
    block it everywhere. (2) Claude now looks at every finished cut-out (`vision.check_cutout`: the subject alone,
    whole, clean edges) in the library sync and in ad_make. Optional paid "Polish with AI" for photos we have rights to
    was offered, not asked for yet.
140. **Envato Elements photos: found by search, downloaded by a person, sent by the "Desk Library" extension** (owner,
    2026-12-10). The company has an Envato Elements subscription (Core). The Envato API (build.envato.com) covers the
    Market stores only, not Elements; Elements has no public download API and its terms do not allow bots, so the bot
    never downloads from Envato. Agreed instead: (1) `pipeline/envato_find.py` asks Brave Search (not Envato) for Elements
    item pages, photos only (test run 10 Dec: 79 items for 4 subjects, all with thumbnails; the DIFC Gate itself not
    found); next step "Photos to download" cards with Claude's picks. (2) A Chrome extension (`extension/desk-library/`):
    Envato downloads go to Downloads > Desk Library and a window sends them to the Desk Library as rights Bought,
    licence "Envato Elements subscription licence" - the **licence code is optional** (owner: Envato keeps it in the
    download history), plus the item page link. Published **unlisted** on the Chrome Web Store (owner's choice);
    hand install meanwhile. Listing: `docs/channels/desk-library-extension.md`.
141. **A cut-out that is not clean: the owner may use it anyway** (owner, 2026-12-10). The library sync now keeps a
    turned-down cut-out (rembg's pixel test or Claude's check) at R2 `lib-<id>-cut-try.png` (never in
    data/library.json). The photo's window in the Desk shows it on a checkerboard with **Use this cut-out anyway** (the
    next sync puts it in as `lib-<id>-cut.png` without the AI check; ads trust library cut-outs) or **Use the whole photo
    instead** (no cut-out). Photos checked before this had no kept try: **Show me the cut-out** makes it again.
142. **Photos to download** (owner, 2026-12-10). Desk > Marketing > Library > **Ask for photos**: say what the photo
    should show and what it is for. The library sync (`library-sync.yml`, now with BRAVE_API_KEY) finds Envato Elements
    photo pages through Brave (`pipeline/envato_find.py`), Claude opens the preview thumbnails and keeps up to 5 that
    really fit with a one-line reason (no pick beats a wrong pick), and the Library shows them under "Photos to
    download" with **Open on Envato**. A pick shows "In the library" once a photo with that Envato page arrives (the
    Desk Library extension saves the page). Bots asking by themselves (ads, storyboards) and Discord cards: not yet.
143. **Desk Library extension for every site** (owner, 2026-12-10; extension 1.1.0). Every image and video download, from
    any site, goes to Downloads > Desk Library while the extension is on (switchable in its button); images open the send
    window (videos are only filed: the Desk Library holds photos). Wikimedia Commons downloads get rights Free with the
    licence, author and file page read from Commons' API (licences that do not allow ads and edits fall back to Source
    unknown); other sites start as Source unknown until the person says whose it is. Right-click any image > "Send this
    image to the Desk Library". GIF/SVG/other formats are converted to PNG before upload.
145. **Meta ads_management: yes** (owner, 2026-12-10: "ads management is no problem"). The Desk's ads key may get
    `ads_management` (and the missing `pages_manage_posts`, `read_insights`) so the Desk can create ads (phase C,
    erp/STATUS.md). The plan stays: the Desk creates campaigns **paused**; nothing spends until a person taps Go live,
    under a monthly cap per company. Who may tap Go live and the cap amounts: asked, not yet answered.
146. **Meta ads phase C rules** (owner, 2026-12-10, answering decision 145's questions): only an **owner** may tap
    Go live (managers can draft paused campaigns, not start spending). Monthly caps the Desk enforces: **Shortlist
    AED 1,000, ATC AED 500** (total stays under Meta's AED 1,500 account limit). First campaign objective: **leads to
    WhatsApp** (chats go into the CRM, phase B). Starting audience: **all UAE, age 28-55**, broad interests.
147. **Meta ads phases B and C built together** (owner, 2026-12-10, quiz answers): when a company's month spend reaches its cap, the
    Desk **pauses every campaign it started** for that company and leaves the owners a task; **double lock**: Go live also sets the
    Meta campaign's own spending limit to what is left of the month's cap; the **Conversions API is built now** (events wait until
    `meta_ads.dataset` and, for WhatsApp, `meta_ads.waba` are set in the channel profile). Campaigns are made in Meta PAUSED; only an
    owner's Go live starts spending (decision 146). Code: `erp/src/modules/marketing-adplans.js`, `pipeline/meta_ads.py` (mode act).
148. **Posts folded into Studio** (owner, 2026-12-10, quiz: "Fold into Studio"; asked "is the Posts workflow broken and redundant
    outside Studio?"). Review found: Post now handed posts to a "Social posting service" (`social.post`) that was never built (no
    sender in `erp/src/connectors.js`, no `SOCIAL_POST_*` secret), so a "connected" channel would wait forever; "Carousel" posts could
    not make or carry slides (only a box for links); no LinkedIn key. Now: Marketing > **Studio** is the one place to make and publish -
    reels with the reels bot (top) and text/picture posts (below; post pages at `#/marketing/Studio?post=<id>`, old `Posts?id=` links
    redirect). The Posts tab is gone; the Calendar, Campaigns, the AI's weekly ideas, Rework, Copy and Log results stay. `social.post`
    removed; channels are "By hand" or "Paused"; **Ready to post** (was Post now) lists the channels to put it up on by hand and tick
    off. Carousel can no longer be chosen (posts made before stay). Real Facebook/Instagram posting from Studio through a workflow
    and the Meta key, and carousel slides from the Library, are possible next steps - each needs the owner's go.
149. **Studio posts: real Facebook/Instagram posting and carousels from the Library** (owner, 2026-12-10, quiz: "Both").
    Channels in Marketing > Settings can be set to **By the Desk** (Facebook and Instagram only; connector `meta.post`). An
    approved post's **Ready to post** then starts workflow `social-post.yml` (`pipeline/social_post.py`), which takes its orders
    from `/hooks/posts` (GitHub identity token, no shared secret; `erp/src/modules/marketing-posts.js`) and posts as the
    company's page and Instagram account with the channel's own publishing keys (`META_PAGE_TOKEN_SHORTLIST`, ..., the ones the
    reels use; the Desk key `ERP_META_ADS_TOKEN` is only a fallback). Every picture is re-hosted on R2 as an Instagram-safe JPEG
    (`posts/<channel>/<post>/<run>/`). Instagram needs a picture; a carousel needs 2-10. Each channel reports back with its
    link; a failure fails the post with Meta's reason and Try again re-sends only what has not gone out. LinkedIn and the rest
    stay by hand. **Carousel** is back: the AI writes 4-8 slides (or people type them: one block per slide, `Photo: <words or
    lib-id>`), **Make the slides** builds 1080x1350 JPEGs (`pipeline/post_slides.py`: Bodoni Moda + Hanken Grotesk, navy/gold,
    cover + SAVE THIS slide) from **Library photos only** (no stock, no AI); they become the post's pictures and need approval.
    Nothing is spent. Posting is always behind an owner's or manager's approval.
150. **Reels on WhatsApp Status: a share button and a reminder** (owner, 2026-12-10, quiz). Meta offers no API to post a
    WhatsApp Status (or Channel update); unofficial WhatsApp Web tools risk a ban of the business number, so none is used.
    A published reel in Marketing > Studio has **Share to WhatsApp Status**: on a phone it fetches the video through the Desk
    (`/api/reel-video`, reel MP4s on media.reva-works.com only) and opens the share sheet with the caption copied (WhatsApp ->
    My status); on a computer it opens the video to download. Each reel's first "published" report leaves one task "Put the
    reel on WhatsApp Status". The Status is that of the WhatsApp on the phone used. The Desk's number is **Cloud API only** (owner,
    10 Dec), so it has no Status of its own: reels go on the Status of the WhatsApp on the phone that shares them.
151. **The Desk runs on Dubai time** (owner, 2026-12-10, quiz: "Everything"). Every time on screen shows Asia/Dubai on any
    device (`erp/public/ui.js` `when`/`day`/`today`), and the Desk's "today" (due dates, this month's ad spend and cap, agents,
    links' expiry) turns over at midnight Dubai, not UTC (`dubaiDate()` in `erp/src/core.js`). The daily agents stay at
    03:00 UTC = 07:00 Dubai. The reels bot's schedules were not part of this (still PKT-based). Built and pushed;
    Parked at first ("not yet"); deployed on 2026-12-10 together with decision 152 (owner, quiz).
144. **Cut-outs dropped: whole photos** (owner, 2026-12-10). A test of Claude's subject box + SAM / BiRefNet against
    today's rembg cut-out on four Library photos (DIFC Gate, First National NYC, Citi, UBL; sheets at R2
    library/tests/cutout-48552635882/) failed Claude's check every time: free tools cannot cleanly cut a building out of
    a city photo (glass reflections, palms and traffic over the base, towers seen through the Gate's arch). Owner: "drop
    the push for cut-outs and use whole pictures as pictures and stickers where needed". Ads and reels use whole photos
    (the print layout needs none); reel stickers (library/stickers, decision 43) stay as they are. The Library's cut-out
    option and "Use it anyway" stay for the odd photo that cuts well; nothing asks for cut-outs by default. The guided
    code (vision.subject_box, real_assets.guided_masks) is kept but not used. DIFC Foundations ad: print layout, the
    bought Envato Gate photo from the Desk Library (spec.photos.library).
152. **Carousel slide pictures: Library first, then AI pictures the owner approves, plus Envato find** (owner, 2026-12-10,
    quiz; asked "why are the slides being made from the library photos only"). Order for each slide: (1) a Desk Library
    photo (own/bought/free, rights checked; `lib-<id>` or the `Photo:` words); (2) an **AI picture**, only for slides an
    owner or manager ticks under **AI pictures** on the post (Desk, Marketing > Studio), after a confirm that names the
    ElevenLabs credits (about 206 each, twice if Claude finds the first faulty and it is made once more). For ideas only,
    never a real place, brand or person. Realistic editorial style (channel look), Claude-checked
    (`assets.ai_image`), a picture this channel already paid for is reused free when Claude agrees it fits, the slide
    says "AI picture", and it is kept in the shared library and named on the slide as `ai:<id>`, so a remake costs
    nothing. A failed run clears the approval: a paid call is never retried by itself. (3) Otherwise a text slide.
    **Envato find** sits on every slide that came out as text: it files a "Photos to download" request (decision 142)
    and a person downloads the pick into the Library (decision 140: the bot never downloads from Envato). The run now
    reports and logs what each slide got (Library id / ai / text); the post page shows it per slide. Not chosen: free
    Commons/Openverse photos and designed no-photo slides. Code: `pipeline/post_slides.py`, `pipeline/social_post.py`,
    `social-post.yml` (now gets the ElevenLabs key, Claude, and commits `data/library.json`),
    `erp/src/modules/marketing-posts.js`, `marketing.js` (slides action), `erp/public/views/marketing.js`.
    **Changed the same day** (owner, after post 1: "it should have fallen back to ElevenLabs"; the Citi bank and ADGM
    photos were unrelated, "should not force pick from library"): a Library photo found by words is used only if Claude
    looks at it and agrees it fits that slide's point (free; up to 3 candidates). **Make the slides** asks an owner or
    manager once, ticked by default, "AI pictures where no Library photo fits" with the most it can cost: every slide
    but the SAVE THIS card may then fall back to an AI picture. Claude writes each picture as one literal, realistic
    Gulf scene (no text, logos, named landmarks or real people). Staff still make Library-only slides. The photo checks
    run for all slides at once and up to 4 AI pictures are made at once (owner asked for speed): about 2-3 minutes.
    **No credit prompt** (owner, 10 Dec, "lets not cap the spend here"): an owner's or manager's Make the slides goes
    straight to Library-photos-that-fit plus AI pictures for the rest; staff taps stay Library-only.
153. **ElevenLabs may be spent liberally in Marketing for the best results** (owner, 2026-12-10, quiz answer: "Lets spend
    on eleven labs liberally for best results across the marketing department"). Marketing work in the Desk (carousel
    slides, Studio posts, ads) may use ElevenLabs pictures without a per-use credit prompt or cap when that gives a better
    result than a text slide or a loose photo; the first use is Make the slides (decision 152: no credit box for owners
    and managers). Still kept: real places, brands and people get real photos; Claude checks every AI picture; a failed
    paid call is not retried blindly; staff (not owners or managers) do not start spending; reels and tests keep the
    old rule (ask before spending on tests). Meta ad money is not covered by this.
154. **Ideal models, not cheaper ones; Shortlist pictures on Gemini Flash** (owner, 2026-12-10: "Dont worry about using
    cheaper models we need to use ideal models for each task for best roi on viewership"). A slide test (run
    48563140919: 3 slides of post 1 on 3 models, 2,374 credits) was judged by Claude (run 48565941342): **Gemini Flash
    6/10** (most like real photographs, natural light), Flash Lite 5 (uneven), GPT Image 2 4 (glossy, posed stock look).
    Owner asked for Claude's pick: Shortlist's `image_model` is now `gemini-3.1-flash-image` (~330 credits a picture; slides,
    ads and reels). Every model's weak spot was generic office scenes, so the slide scene brief now asks for one specific,
    candid moment and bans meeting rooms, suits round a table, pointing at laptops and dress clichés. Video stays on
    Veo 3.1 Fast (owner, quiz). Claude models were already Opus everywhere. Free judge mode: slide-model-test.yml
    input judge_run.
155. **Carousel picture slides: the photo fills the slide and fades into white** (owner, 2026-12-10, quiz: look "D" of
    four mock-ups; "the opacity of the white below the text needs to be lower"). Inner slides with a picture no longer
    put the photo in a top band over solid white: the photo covers the whole 1080x1350 slide and melts into white from
    360 px above the words to ~92% white behind them (`post_slides.fade_to_paper`, FADE_TOP 620), so the words stay
    sharp. The credit / "AI picture" label sits top right with a thin outline. Cover, text slides and SAVE THIS unchanged.
156. **A thin gold hairline on every carousel slide** (owner, 2026-12-10, quiz; Claude had suggested the cover only).
    A 3 px gold (#E8B04B) frame inset 28 px on every slide (`post_slides.FRAME`), like the print ads' hairline frame;
    the photo credit / "AI picture" label moved inside it. No navy border (it shrinks the picture).
157. **The SAVE THIS slide is a numbered checklist** (owner, 2026-12-10, quiz: "why had this slide come out so bland";
    picked option C of three mock-ups). The last carousel slide: gold bookmark mark + SAVE THIS, the takeaway in big navy
    Bodoni, then 3 numbered steps (gold numerals, hairlines), "Send this to a founder who is choosing" and shortlist.ae.
    Claude writes the 3 steps (3-7 words, verb first) from the slide when the slides are made (`social_post.save_steps`,
    free); without Claude the slide's own sentences are used (`post_slides.steps_of`). Built for saves and sends.
158. **AI pictures are logged in the shared library with a full description** (owner, 2026-12-10: "needs to be a way to
    log ai images in the library once they are created with ample description to be picked up later and used"). Every
    AI picture made through `assets.ai_image` (reels, slides, mock-ups) is kept in `data/library.json` with its full scene
    brief, what it was for, and Claude's own words on what it shows (`... | for: <line> | shows: <what>`, up to 900
    characters, was 300), so word search and Claude's reuse check find it later. Mock-up pictures: `mockup-assets.yml`.
159. **House look for posts: "the leader page"** (owner, 2026-12-10, after ten editorial directions on a mock-up page,
    https://claude.ai/artifact/FnHuURdaoHbhb3SBuFP9LX; owner: "we like 1", then refined by quiz). The mark is a red
    **Shortlist.** tab: PT Serif regular, white lettering sitting low, a full stop, a white hairline inside the box and a
    faint banknote-guilloche texture (owner's pick of five textures; black-on-red, light navy and white were tried and
    dropped). The icon is the same tab with **S.**; files in `brand/shortlist/logo/`. The Economist's own lettering is
    custom and licensed only to them, so free OFL fonts are used: PT Serif (tab), Source Serif 4 (headlines), Source Sans 3
    (text) in `render/public/fonts/`. Carousel slides (`post_slides.py`): the tab hangs from the top edge (full tab on the
    cover, S. inside), red kickers and numerals, ink headlines, the photo fade (155) and checklist (157) kept, the hairline
    frame (156) now thin red, guilloche behind the SAVE THIS card and text-only covers. Texture made louder the same day
    (owner: "slightly more pronounced", then "too loud": settled halfway, `GUILLOCHE` page 34 / tab 78 out of 255, soft edges). Replaces Bodoni/Hanken navy-gold on
    posts only: reels, ads and the website are unchanged until the owner says so. Vector logo (owner asked for a sharper
    logo; an AI image model was ruled out: it cannot keep exact lettering and outputs pixels): `scripts/logo_svg.py`
    turns the PT Serif letters into outlines and writes SVG / PDF / PNG tab and icon files to `brand/shortlist/logo/`;
    icons at 16-48 px have no texture (it turns to noise). Red deepened the same day (owner: "deeper red", not darker):
    #E3120B -> **#C8001E**, full strength with less orange. Headlines thinner and sharper (owner, quiz B of five): Source
    Serif 4 **semibold**; slides saved as JPEG quality 95 with full colour detail (no chroma subsampling) so letter edges
    stay crisp, also when re-saved for Instagram.
160. **The Shortlist website moves to the house brand "the leader page"** (owner, 2026-12-10, quiz; live on shortlist.ae
    the same day after the preview). `sites/shortlist/` drops Bodoni Moda + Hanken Grotesk navy/gold for decision 159:
    white paper, the red **Shortlist.** tab (`public/brand/shortlist-tab.svg`, from `brand/shortlist/logo/`) hanging
    from the top edge of the sticky header, Source Serif 4 600 headlines, Source Sans 3 text, red sentence-case kickers,
    muted standfirsts, ink/hairline rules, self-hosted fonts in `public/fonts/` (OFL licences beside them). Owner's quiz
    picks (all Claude's recommendation): the home film stays, in natural colour, fading into white with the headline
    on the paper below; a thin white top strip of small links (ATC, WhatsApp, Team sign-in); the footer is ink #121212
    with the tab, every other dark navy section becomes white or the pale panel #E3ECF0; photos in natural colour, page
    heading photos fade into white behind the words, captions under pictures. Guilloche only behind the type-only
    enquiry band (faded at its edges) and on the tab. Diagrams redrawn in the house chart colours. New favicon/app icons
    and a 1200x630 social preview `public/brand/og.png` (og:image + Twitter card). Pages, content, URLs, `_redirects`,
    policy pages, forms and SEO unchanged. Rollback: an older deployment of `shortlistwebsite` in Cloudflare. Same evening the
    owner asked for a lighter white wash on the home film: then ("still dense white") only a
    56 px soft edge at its foot, and the headline starts on the white below it with no overlap.
    Then (owner: skyline base cut off, empty sky on top; "reduce the top bar opacity so the hero can full bleed") the film
    is framed 65% down and a little taller on wide screens, and on the home page it runs full bleed behind a see-through,
    blurred top strip and header (other pages keep the solid white bar); made clearer still on request (white 18% strip,
    26% header) and turned solid white once the film has scrolled away, so the menu stays readable over text. The last white fade at
    the film's foot was removed too (owner: "kill the white foreground at the bottom completely"): it ends on a clean edge. Then (owner: "reset all to fit the hero
    section completely and uniformly", quiz) the film box takes the film's own 16:9 shape full width, so every scene shows
    whole with no cropping and no per-scene framing; the headline starts below it. Then (owner, 11 Dec: "now that the hero is full bleed it needs text
    on the hero so there is continuity") the words sit on the film: one screen tall (16:9 up to the screen height, growing
    only if the words need it), a dark shade rising from the lower left, white kicker/headline/standfirst, "in order." white
    on a red block like the tab, red + white-outline buttons, the chapters along the film's foot; phones crop the sides. Same
    night (owner: "too much red in one frame") back to one red accent per screen: on the film only the tab is red (white
    "in order.", white kicker, white Start button, white chapter lines); the menu's Enquire and the WhatsApp card's button
    are ink on every page.
161. **WhatsApp button and pop-up on shortlist.ae** (owner, 2026-12-10: "a whats app pop up with what app icon i supply").
    A round WhatsApp button (the owner's own icon, `public/brand/whatsapp.webp`/`.png`) sits bottom right on every page;
    7 seconds into a visit a small house-style card pops out once ("Questions about your company? Message an adviser. We
    reply the same working day." + Start a chat), closable, not shown again that visit (sessionStorage). The link opens
    WhatsApp to +971 50 566 3645 with a typed hello that names the page, so the adviser knows where the visitor came from.
162. **Studio: New post starts from steered ideas; ideas can be removed** (owner, 2026-12-10: "posts should go through the
    same process where we steer the topics with a comment and then it produces fresh topics, i should also have a way of
    removing ideas for reels and posts"). New post opens a short dialog (entity, optional steer, kind, how many, default 5);
    the AI (`content.plan` with `ideas: true`) suggests fresh **undated** ideas that avoid what is planned, made in the last
    60 days, or removed in the last 120 days. They show first under "New ideas" with **Write this one** (the AI writes the
    post, as "AI: write it") and **Remove** (owners and managers; deletes the idea). The full form stays as **Write one
    myself**. Reel topic ideas in Studio get **Remove** (`drop`, a Desk-only mark on the topics card; nothing starts, no credits).
163. **Shortlist reels move to the house brand "the leader page"** (owner, 2026-12-10: "we never really pushed the new
    palette to the reels creation"; approved from stills, `docs/channels/shortlist-reel-house-brand-stills.png`).
    `channels/shortlist/look.json` theme: white paper, ink #121212, red #C8001E for every accent, Source Serif 4 headlines,
    Source Sans 3 text (both now loaded in `render/src/components/Fonts.ts`), `tab` (the red Shortlist. tab hangs from the
    cover's top edge) and `hotText` (highlighted cover and hook words in red text, not a box; thin red rule on the cover
    card). The end slate shows the red S. icon opening into the tab, in colour (`outro.keep_colour`). The old look is kept
    as `previous_theme_swiss` (decision 104). New renderer options are off unless a theme sets them: the AI channel is unchanged.
164. **A carousel is approved only after its slides are made** (owner, 2026-12-10: "where did image generation go", on an
    approved carousel with no slides). Approving a carousel with no pictures is refused ("Make the slides first"). A
    carousel already approved without pictures shows a note and Make the slides again; making them sends it back to
    draft, so the owner approves the finished slides (an approval always covers what goes out).
165. **Videos in the Desk Library, used first in reels** (owner, 2026-12-11: "when do new downloads in the library folder
    show up ... I added some videos and photos"; quiz: "Smaller first", "Video first"). Plan and design:
    `docs/channels/library-video-plan.md`. Files in Downloads > Desk Library never sync by themselves: they go in through
    Library > Add or the extension's Send window. Now Library > Add (and the extension 1.2.0) also takes **MP4, MOV and
    WebM up to 95 MB**: the Worker streams the file into the Desk's own R2 bucket `desk-media` (binding `MEDIA_IN`, made by
    `erp-deploy.yml`), the same rights tap applies, and `library-sync.yml` fetches it through `/hooks/library-video`
    (GitHub's identity token), makes a light 1080p copy without sound (at most 60 s), a still and a three-still strip
    for Claude's tags and the face count, and puts usable clips in R2 `library/shared/video/lib-<id>.mp4` + `.jpg` and
    `data/library.json` as kind `video`. Reels (`real_assets.library_video`) use a matching clip of at least 3 s
    **before** library or web photos, stock clips and AI pictures, never the same clip twice in a reel. Videos are for
    reels only, never ads.
166. **Exact figures from the sources are not "too precise"** (owner, 2026-12-11: "polish script essentially brought back
    the same script check warning"). The free number check (`voice_rules.precise_numbers`) skips a figure that one of
    the script's own sources states in its title (e.g. "0% up to 375,000" lets "three hundred seventy-five thousand"
    through): a legal threshold or a tax rate is the point and must not be rounded. Other precise numbers still get a
    warning, now on its own line instead of inside "announces its structure".
167. **Redo always gives a visibly different shot** (owner, 2026-12-11: "the redo never really does anything, almost always
    the slide comes back the same"). In the storyboard (Discord and the Desk), Redo on a collage finds new photos for its
    photo slots (people and logos stay); on a number card, checklist, steps, comparison or document graphic it puts a
    real photo of the line in its place (free; Change with a comment brings a graphic back); on an AI picture it adds a
    different take to the prompt (another angle, distance, time of day or moment), costing the usual image credits.
    Photos and web pages already came back different.
    **Same day, the owner added:** "redo should address the exact issue the checker highlights, with liberty to completely
    recreate or reimagine and redesign" and "there needs to be an AI layer". So when the frame checker flagged a shot, Redo
    goes through Claude (the same layer as Change with my comment): it gets the checker's issue and may rebuild the shot as
    any kind - a new AI picture, a real photo, a logo, a page or a designed graphic. The checker's notes are kept with the
    storyboard's state (`notes` in `state/<ch>/boards/<board>.json`), and the Desk's Redo sends the shot's note too. A shot
    the checker passed gets the plain Redo above.
168. **The Shortlist S. icon everywhere, and the house brand on the social profiles** (owner, 2026-12-10: "push favicons
    etc and also push new logo and branding to social if possible through our api connections"; quiz: the Desk and its
    extension use the Shortlist S. icon too, though the Desk also serves ATC). shortlist.ae gets a real favicon.ico
    (16/32/48 inside; it was a 32 px PNG renamed), a 16 px PNG, `site.webmanifest` with 192/512 and a round maskable 512
    icon, theme-color #C8001E and a twitter:image. The Desk (`erp/public`, also its client upload page) gets favicon +
    apple-touch-icon; the Desk Library extension (1.2.1) the S. icon and red accent instead of the navy/gold picture.
    Social files in `brand/shortlist/social/` (made by `scripts/brand_social.mjs`; round S. for circle crops, white
    leader-page banners with the tab inside each platform's safe area). Changes through our keys only by the workflow
    `social-brand.yml` (`pipeline/social_brand.py`): `check` is read-only; `facebook_picture`, `facebook_cover` and
    `whatsapp_picture` each run only after the owner's yes on that preview. Instagram (no API for the profile picture),
    YouTube (no keys; no API for the picture) and LinkedIn (no connection) are by hand: steps in the social README.
    Same day: WhatsApp photo set through the API; Facebook first refused (the Page key lacked pages_manage_metadata);
    the owner added the use case and a new never-expiring Page key, then the picture and cover were set through the API;
    shortlist.ae icons live.
169. **Studio: one Create button for every format, and one list** (owner, 2026-12-11, on the phone: "need to have a write
    script button where I put in a subject like 'what are SPVs, with 3 examples of their uses' and it creates a reel or post
    from there ... I believe the posts and reels don't need to be separate"; quiz: one form, script straight away, list
    grouped by who acts). Studio's top has **Create**: format chips (Reel, Carousel, Static image, Text post), a free-text
    subject or brief, the company, and for posts an optional pillar and channels (empty: the company's own channels).
    `POST /api/marketing-create`: a **Reel** starts `make-reel.yml` mode `script` with `topic` = the brief (no Scout; the
    writer is told to cover exactly what the brief asks for) and lands as the normal script card with its fact-check badge;
    owners and managers start it at once, anyone else's waits in Approvals (`reel.step` with `create`). The brief is kept on
    the reel (`mkt_reels.brief`) so "Working now" knows when the run has answered. A **carousel, image or text post** is made
    as a post and the AI (`content.draft` with `brief`) writes it, slides and a working title included, then it opens on its
    post page. Every gate after that is unchanged: voice credits only at Approve, posts approved by an owner or manager,
    carousels approved only with slides (164), nothing published without a tap. The two Studio sections became **one list**:
    Needs you / Being made (bot or AI working) / Ideas (reel topics and post ideas, with Make this one / Write this one /
    Remove) / Done in the last 30 days, each row with format, stage and company. **Get ideas** asks the reels bot for topics
    or the AI for post ideas (the old Find topics and New post). Write a post myself and Plan a week stay under Ideas; the
    Calendar, reel pages and post pages are unchanged.
170. **Document graphics look like the real paper, with placeholders** (owner, 2026-12-11: "why is the NOC and the set-up
    image such a basic looking contract, why can't it look more like an actual one with placeholder information"). Supersedes
    the "no fake text" part of decision 97 for drawn documents only (AI pictures still never draw documents, decision 83):
    code-drawn text is sharp, so the page now shows a letterhead (issuer from `seal`, a generic emblem - no real government
    logo), Ref and Date, the paper's name, its wording, 2-4 fields, a signature and the seal. Every name, number and date is a
    highlighted [placeholder] and a faint SPECIMEN mark sits under the text, so it reads as an example, never a real person's
    paper. The writer may give `doc_body` and `doc_fields`; otherwise a template by kind fills them.
171. **Each UAE paper drawn with its own look** (owner, 2026-12-11: "reference actual documents online and create similar
    mock-ups ... how will anyone learn which document is which"; asked for near-identical copies, quiz option C). Claude
    declined exact copies (a replica with real emblems is a forgery template) and the owner chose to go ahead with the closest
    safe version for every paper: title deed, NOC, trade licence, MOA, Emirates ID, residence visa, Ejari tenancy contract,
    plus a generic certificate (`render/src/components/Documents.tsx`). Each has the real paper's shape, colours, layout and
    Arabic + English side by side (Noto Naskh / Noto Sans Arabic, SIL OFL), photo box, chip, QR and barcode as the real one has.
    Owner's data rule: no 00000 and no "[Name]" - every person is the Arabic John Doe **Fulan Al Fulani / فلان الفلاني**,
    companies are "Al Fulan ...", and numbers are in the real format (784-YYYY-NNNNNNN-N, 201/YYYY/N/NNNNNN, plot NNN-NNNN, ...)
    but drawn at random for every reel (seed: reel run + shot). Kept: no real emblem or logo (a plain rosette instead) and a
    SPECIMEN mark on every paper. The writer may set `doc_kind`; otherwise it is read from `doc_title`.
172. **AI pictures draw from reference pictures** (owner, 2026-12-11, quiz: documents as photos, real places from the
    Library, same person throughout; small paid test ~6 pictures). The ElevenLabs image API takes up to 14 reference
    pictures with gemini-3.1-flash-image (`images`, sent inline; `pipeline/elevenlabs_client.py` `refs=`). In a reel
    (`pipeline/refs.py`, Shortlist profile `image_refs: true`; the AI channel is unchanged): the first AI picture of a person
    is the reference for every later person shot, so the reel keeps one face; a Library photo (`lib-<id>`) of the place the
    line is about, checked by Claude, is the reference so the scene is set at the real place. `document_photo` (off until
    the owner approves the test): a document shot becomes a photo of our drawn paper (Remotion `Paper` still) on a desk,
    text kept exact. Test: `ref-image-test.yml` (`pipeline/ref_image_test.py`), each picture once, no retries.
    Test result (run 48728753196, 4 pictures made, ~1,320 credits): real places (DIFC Gate, FTA centre) and the same person
    across two scenes worked and passed Claude's check; both document photos were BLOCKED by ElevenLabs moderation
    (official-looking government papers; not charged). `document_photo` stays off; never try to get around the filter.
173. **Document shots: our drawn paper lying on a real desk photo** (owner, 2026-12-11, quiz, after ElevenLabs blocked the
    document photos of decision 172). One AI picture of an EMPTY desk (`desk-photo.yml`, `pipeline/desk_photo.py`, ~330
    credits once; no paper in it, so nothing for the filter to refuse) is committed at `render/public/desk/desk-1.jpg`. The
    renderer lays the UAE paper onto it with perspective, a soft shadow and a light sheen; the stamp still lands on its word,
    the signature still writes itself, and the kicker and headline sit on a white panel. Channel profile `document_desk`
    (Shortlist: on; the AI channel: none, unchanged). Free per reel.
174. **Redo always changes the shot** (owner, 2026-12-11: "redo brings the same back ... redo never worked really").
    `pipeline/reedit.py`: a Redo that finds nothing new no longer stops with a note - Claude is asked for a clearly
    different visual for the line (new picture, real photo, page or graphic); a new photo search never returns the shot's
    own picture or the cover (it used to skip only the neighbouring shots); the first Redo of a document graphic redraws it
    in its own UAE look on the desk (decisions 171, 173) with new sample details, a second Redo picks a different visual.
175. **Board review of 11 Dec (shots 6-9)** (owner: "see this frame, evaluate"). (1) A **share register** paper
    (`share_register`: Register of Members, two individual shareholders Fulan / Fulana Al Fulani with nationality, passport
    and shares, "no shares held by a company or a nominee") - shot 6 had shown a generic certificate naming a company while
    the voice said individuals. (2) Papers on the desk are larger. (3) Repetition: shots 7-8-9 were three desk meetings (7
    and 8 from the identical prompt). The frame checker now flags a different picture of nearly the same scene as its
    neighbour, and after a change it sees the shots either side as context; Change / Redo is told what the neighbouring
    shots show and must pick a clearly different scene.
176. **Every Redo re-engages Claude** (owner, 2026-12-11: "redo brings the same back lol again, redo never worked really ...
    redo needs to re-engage AI, evaluate the scene and rewrite the prompt each time"). Board 48722008404: shots 7 and 8
    were two AI pictures from the identical prompt, and a Redo re-sent that prompt plus a random "different angle" phrase,
    so the picture came back nearly the same. Now (`pipeline/reedit.py` `redo_plan`) every Redo of every shot kind except
    the cover (own path) is one Claude decision: it opens the current still and the neighbouring cards' stills, reads the
    voice line, the instruction behind the current picture, every earlier attempt at this shot and the neighbours'
    instructions, decides what is wrong or stale (the checker's note when there is one) and writes a NEW instruction -
    free options first (real photo incl. Library / shared photos, page, logo, designed graphic), an AI picture only when it
    is clearly the best visual, with a completely new prompt. A code guard compares a new AI prompt or photo search with
    the current, every earlier and the neighbours' instructions (word overlap, house-style words left out, >= 0.5 = too
    similar) and sends it back to Claude once with that feedback; an AI prompt that still repeats is never generated (no
    credits). A free choice that finds nothing asks Claude once more, told what failed. Cost per Redo: at most one AI
    picture (~330 credits), checked by Claude, with the existing single paid retry only if the check finds a fault; a Redo
    picture uses no reference picture (decision 172) and no library reuse, since both pull it back to the old look. The
    board keeps a real per-shot history (`tried`: action, text, the instruction it replaced, src, checker verdict; last
    10) written by `storyboard.update` from `work/attempt.json`. Replaces decision 174's kind-specific Redo shortcuts
    (same-search photo, collage slot refresh, document redraw); "Real photo" and "Change with a comment" are unchanged.
177. **A changed shot is never read as a beat by its file name; a storyboard change never adds a shot** (audit for the
    owner, 2026-12-11: "look at ... any lingering old code affecting our visuals right now"). An original picture is
    named after its BEAT (`beat<beat>.jpg`); a picture made by Redo / Change / Real photo / `/fix` / recapture is named
    after the SHOT index (`beat<shot>_fix`, `_redoN`, `_page`). On Shortlist the opening is cut in two, so every later
    shot index is at least one ahead of its beat, and three old code paths read the shot number as a beat: the board
    card of a changed AI picture showed ANOTHER beat's prompt (`storyboard.describe`), a "Real photo" or page change
    searched the other beat's official site and highlight (`reedit._beat_of`), and "regenerate at second N" sent the
    other beat's prompt to the paid picture model. Now `build_edl.beat_index` reads only original names, a changed shot
    carries the beat it replaced (`beat` on the shot), and a changed card shows the instruction that made its picture
    (the board's `tried` row, else this run's `work/attempt.json`); a picture changed before this fix shows no prompt
    rather than a wrong one. Second fix: a storyboard change no longer cuts a long new picture in two
    (`reedit.split_now`) - the cut added a shot in the middle, so every later card's buttons acted on the shot before
    it; the render run makes the cuts. Removed dead code: `render/src/components/SourceTag.tsx` (sources are never on
    screen, decision 73). The AI channel is unchanged (no split shots; golden file untouched). Found in the same audit
    and left for the owner: static ads still in the old Bodoni / navy / gold look (`pipeline/ad_layouts.py`), and the
    dormant Pexels stock path in reels (`real_assets.real_photo`, `broll`; off while `PEXELS_API_KEY` is unset).
178. **No stock path left in reels; retired looks archived** (owner, 2026-12-11, quiz after the audit of decision 177).
    (1) The Pexels photo and clip search is removed from the reel pipeline (`real_assets.real_photo`, `broll`), with
    the unused `PEXELS_API_KEY` / `PIXABAY_API_KEY` lines of `make-reel.yml` - it was off only because the key was
    unset and would have switched on by itself. `broll` keeps NASA's public footage for space stories. A test fails if
    a stock site returns to the reel code. Website stock (`atc-stock.yml`, Pixabay) is untouched. (2) Shortlist's two
    retired looks moved from `look.json` to `docs/channels/shortlist-previous-looks.json` (nothing read them) and the
    look note now describes only the house brand. (3) The owner also chose: static ads move to the house brand
    (samples first), and the two merged session branches are deleted (by the owner on GitHub - Claude's sandbox
    cannot delete branches).
179. **Static ads move to the house brand "the leader page"** (owner, 2026-12-11, quiz, after seeing a sheet of six
    samples). `pipeline/ad_layouts.py`: Source Serif 4 headlines and Source Sans 3 text (was Bodoni Moda + Hanken
    Grotesk), white paper, ink fades and blocks, red #C8001E for the button, rules, kickers and the one accented
    headline word (red on paper, a red rule under it on a photo - there is no italic cut), the red Shortlist. tab
    hanging from the top edge of every layout (it counts as text for the face check), the red hairline frame on the
    classical layouts, and the S. icon in the sign-off. All seven layouts keep their structure and the face rules.
    Ads already made are not changed. The old navy/gold logo files in `brand/shortlist/ads/` are no longer read.
180. **Branch clean-up button** (owner, 2026-12-11, quiz: GitHub's delete button answered "Branch could not be
    deleted" and Claude's sandbox cannot delete branches). Hand-started workflow `branch-cleanup.yml` deletes only
    branches whose every commit is already on main; it never touches `main`, `africa-trade-connect` or
    `mockup-assets`, and with "delete" unticked it only lists. The owner starts it; Claude does not.
181. **No hook styles: the opening says plainly what the reel is about** (owner, 2026-12-11, quiz after a review of
    the openings: "should it just be what the topic is, no implicating or guessing what will be more viewed"). Both
    channels: the first beat is at most 6 spoken words (about 3 s at the voice's ~2 words a second; the old "10 words
    in 2 seconds" could not be met) and names the topic with its most concrete fact - no teasing, no bait question, no
    POV / "Did you know". The cover words name the same topic. `formats.json` -> `hook_styles` now holds one entry,
    `plain_topic`, per channel (the six rotating styles are gone; formats, captions and series still rotate, changing
    decision 20). Writer, Critic, both bibles and the "hook" / "polish" buttons say the same; `validate` flags a first
    beat over 6 words. AI channel: `hook_seconds` 2.4 - the opening cover card cuts to the first beat's own picture
    (as on Shortlist since decision 88; other AI shots are not split). Also fixed: a Critic revision dropped
    `caption_style`, so most reels fell back to "block" captions. AI test snapshot re-captured on purpose.
182. **Quality before credits; no repeated music; no re-animated slides** (owner, 2026-12-11: "we are repeating music
    and there are slides that don't change, just get a re-animation entry ... remove any rules on being conservative
    on credit spends, the Economist level quality matters"). (a) Every reel composes its own music, matched to its
    emotion and timed to its twist; the shared music library is only the fallback when composing fails (it used to be
    taken first to save credits - three Shortlist reels in a row opened on the same track). Redo voice still keeps
    the same reel's music. (b) A shot that is cut in two because it runs long (decision 88) now shows a second,
    different picture in its second half: another real photo for a photo shot, a new AI picture (another angle or a
    closer detail, ~330 credits) for an AI shot; only if neither is found does the old camera-move cut remain.
    Channels with `max_shot_seconds` (Shortlist); the AI channel is unchanged. (c) The rules "ask before spending
    ElevenLabs credits on tests" (decision 12) and "reels and tests keep the old rule" (decision 153) are withdrawn:
    credits may be spent wherever the result is better. A failing paid call is still fixed before it is run again.
    Unchanged on purpose: real photos and Claude-checked AI pictures may still come from the library (decisions 119, 137).
183. **Never the same picture twice in one reel; reuse across reels stays** (owner, 2026-12-11: "within same reel
    repetition is a problem, not in multiple reels ... DIFC building will always be the same anyway"). Changes the
    in-reel half of decision 137 (a photo could return two shots later). Now a real photo, a Library clip or a
    library AI picture is used once per reel: `ReelPhotos` no longer forgets, the cover's background photo is not one
    the reel also shows, and a Redo / fix search excludes every picture of the reel, not only the neighbours.
    Across reels nothing changes: proven photos are still preferred.
184. **Shortlist reels: no stickers, calm cuts, one caption style** (owner, 2026-12-11, quiz before the next reel:
    what inside the reel looks least like The Economist). `look.json`: `"stickers": false` (the media stage makes
    none; bible and critic rules say lists are a checklist graphic - changes decision 43 for this channel only),
    transitions are hard cuts and slow pushes only (new edit style `editorial`; `story` keeps `documentary`; no whip,
    no flash, twist = zoom), captions always `lower`. The AI channel is unchanged.
185. **Shortlist: the audience follows the topic, not "founders"** (owner, 2026-12-11: a reel about wills had a founder
    angle - "where are we getting this logic from"). Cause: the channel files named founders as the only audience
    (bible "talking to one founder", persona "on the founder's side", every example line, the "first-time founder"
    format brief, the FOUNDER MISTAKES series offered on wealth topics, the scout hint) and code added "Planning
    this for your business?" / "the right zone, licence and visas" to every caption. Now: the bible opens with "Who
    the reel is for" (decided by the topic; founders only on company-setup topics), the script has an `audience`
    field, examples cover non-founder topics, FOUNDER MISTAKES is for company-setup reels only, caption CTAs are
    neutral, and `validate` flags founder words in a reel whose audience is not founders (`audience_check`). Also
    corrected: the bible still described the retired navy/gold look and "business-setup advisory".
186. **Shortlist: a personal / family pillar, and pictures no longer default to business people** (owner, 2026-12-11,
    after decision 185). New pillar `personal_family` (15%): wills and guardianship, inheritance for expats, family
    and golden visas, residency, owning a home, personal tax residency - for individuals and families, never told
    through a company. Mix is now gulf_magnet 35 / setup_nuances 25 / wealth_structuring 15 / personal_family 15 /
    culture_facts 10 (was 40 / 30 / 20 / 10; `/dial pillar` still rescales). Formats myth_reality, nobody_tells_you,
    comparison and story accept it; no series yet. The scout's keywords and search hints cover these topics. AI
    pictures: the default "Dubai's mixed international business community" became "mixed international residents",
    dressed for the scene; the bible tells the writer to name who the people are (a family, a couple, a homeowner)
    and keeps office scenes for business lines.
187. **Series badge "Family & assets"** (owner, 2026-12-11) for the `personal_family` pillar: used when the reel is
    about an individual's or family's own affairs (wills, guardianship, inheritance, family or golden visas, owning
    a home). On the cover it shows as the red kicker "Family & assets" inside the title card (decision 163).
188. **Every spoken sentence is complete on its own** (owner, 2026-12-11, wills script: "You must be at least
    twenty-one and non-Muslim" - "does not conclude for what, sounds broken"). Writer and Critic prompts (both
    channels): a condition, number or step says what it is for; a line that leaves the listener asking "for what?"
    is fixed. AI test snapshot re-captured on purpose (prompt text only).
189. **Shortlist: a legal eligibility rule that names a faith may be said** (owner, 2026-12-11, wills script: "keep
    non-Muslim, it is the legal rule"). The no-religion rule stays; the one exception is an eligibility condition in
    the law's own words, stated once and neutrally, with no comment. Bible hard rule 2 and the critic rules say so.
190. **Shortlist visuals: the editorial pass on reels and carousel slides** (owner, 2026-12-11, quiz after seeing today's
    frames beside the benchmark "Economist level quality"; approved from before / after stills). Reels (every light look,
    i.e. Shortlist; the AI channel is unchanged): (a) a real photo sits large and straight in a thin white frame with a
    slow push - no tilted polaroid, no tape (owner picked the frame over full screen); a wide photo is cropped to the
    tall frame; (b) checklist, steps, compare and number graphics are about 1.4x larger and use the full height above
    the captions; (c) captions (`lower`) are one white strip in a fixed band (y 1420), the spoken word in red, words
    still to come in grey; a text card is one sentence-case serif headline on a solid white panel with a red rule
    (`build_edl.hook_text` keeps the writer's capitals on light looks; an ALL CAPS line becomes sentence case, known
    acronyms stay up); the series badge is straight. Carousels (`post_slides.py`, inside slides and SAVE THIS only - the
    cover belongs to the cover work): every inside slide carries one big thing - the photo (it now takes all the room
    the words leave), else a small bar chart or a large red figure, else the point's number; larger text; SAVE THIS
    fills the page and never cuts a line. The figure or chart is picked by Claude when the slides are made
    (`social_post.save_big`, free) and a number the post does not state is dropped in code. Not done, on purpose: a
    squared "math pad" texture on white areas (owner asked, Claude advised against, owner dropped it - flat white stays,
    the banknote guilloche is the only texture).
191. **Shortlist collages and motion: the calm pass** (owner, 2026-12-11: "where they are used they need to be fixed";
    approved from stills on https://claude.ai/artifact/AYskCwWqAzBd5WTo4aiAMy). Light looks only (the AI channel is
    unchanged): a collage is a tidy grid of straight white-framed pictures with a caption under each (1-4 pieces, fixed
    boxes above the caption band; a logo or cut-out sits on a pale card) - no tilted polaroids, tape, overlap or
    red-string scatter; every piece rises in with a soft fade and then stays still (no stop-motion wobble, no roll /
    drop / swing / slam); logo shots fade in without the flicker, logo-versus has a small "vs" ring instead of the red
    VS block, website windows sit straight. Completes decision 190.
192. **Shortlist: squared "maths pad" paper on white graphics** (owner, 2026-12-11: "an old classic math pad texture on
    the white slides or empty space"; first dropped on Claude's advice, then chosen by quiz from mock-ups: carousels and
    reel graphics, medium strength). Fine pale-blue lines every 27 px, a slightly darker one every fifth. Carousels
    (`post_slides.math_pad`): inside slides without a photo and the SAVE THIS card, where it replaces the banknote
    guilloche (one texture per page; changes that part of decision 159). Reels (`PaperGrid` in Background.tsx, light
    looks only): behind the checklist, steps, compare and number graphics; still and 2 px wide so video compression
    does not make it shimmer. Not on photo slides, photo frames, collages or covers. To check on the first real reel:
    that the lines stay clean after Instagram's compression.
193. **Shortlist type weights: one step lighter** (owner, 2026-12-11, on the look page: "the text is too bold at some
    places killing the Economist editorial style"; audit, then approved from pairs). Type rules for light looks (the AI
    channel is unchanged): serif headlines, step and column titles and the headline card are **semibold (600), never
    bold** - the weight the owner chose for carousels in decision 159, which reels had not followed; reading text
    (checklist rows, compare rows, step sub-lines) is **regular**; captions, labels, step numbers, the "vs" ring, the
    number-card label and the end-slate button and contact lines are **semibold**; **bold only for small capitals**
    (kickers, the series badge). The end-slate question is set in the serif. Cause found in the audit: the sans has no
    800 / 900 cut, so every "extra-bold" request fell back to the same bold and nothing was lighter than anything else.
    Also: looser headline line spacing, no halo round step circles, the person-versus shot has the small "vs" ring
    instead of the red VS block, carousel chart values semibold. Covers are not part of this (other chat).
194. **Shortlist text blocks stay solid; the caption strip is flat** (owner, 2026-12-11, asked for a view on the
    opacity of the white blocks; quiz). The headline card and the caption strip stay 100% white - no see-through or
    frosted blocks (they read as app design, let the picture run through the letters and flicker under video
    compression). The caption strip loses its drop shadow: solid white with a hairline border only, so it looks
    printed rather than like a floating button. Light looks only.
195. **Test reel in the new look, and two fixes from its frame review** (owner, 2026-12-11: "make a test reel with the
    new look" - the DIFC wills reel re-rendered free from its saved voice, music and pictures, run 48773722649; owner:
    "good, keep the look"; quiz picked two of the checker's three notes). (a) Document on a desk: the paper is a little
    smaller and higher so it ends above the caption band (the caption strip no longer hides the signature line), and
    the stamp on a plain certificate lands below the field table instead of on its labels. (b) Website capture: the
    top edge of the capture never slices a line of text - it moves just above the heading it would cut (or just below
    it), keeping the highlighted phrase inside (`real_assets.clean_top`). Left as is, on purpose: the checker's note
    that a drawn court certificate "looks like a fake official document" (owner did not pick it; decisions 170-171).
196. **Government documents: as real as is safe, so people learn the actual paper** (owner, 2026-12-11: "only for
    government documents make them look ultra real so people can learn what actual documents [are needed] for the
    processes"; quiz: redraw from real samples, SPECIMEN small and faint in a corner). Done now: the SPECIMEN mark is a
    small faint word in the bottom-left corner of every drawn paper (was a large diagonal across the page; changes
    that part of decisions 170-171); a second person on a paper (guardian, witness, spouse, landlord ...) is "Fulana Al
    Fulani", not the first person again; on a desk shot with a heading, the heading panel is compact and ends above
    the paper's letterhead. Unchanged limits: no real state emblem or authority logo (a neutral crest in its place),
    placeholder people and random real-format numbers, and no AI-generated document pictures (ElevenLabs moderation
    blocked them, decision 172; the filter is not worked around). The redraw, same day (owner opened the session's internet access; quiz: "push it as it is", "same
    closeness as the title deed"): title deed from a trustee centre's field-by-field guide (deed no./year, mortgage
    status, nature of ownership, two-column property description, owners and their shares, QR + barcode + digital-seal
    note); tenancy contract from the Land Department's own blank unified form (same sections, field names, dotted
    lines, usage tick boxes, signature boxes); trade licence to the DET structure (License Details / Members /
    Activities / Address); residence permit and Emirates ID with the authority's current name, the visa titled
    "Residence", no chip on the card front. Source honesty: only the tenancy contract was matched against an image of
    the real form; the licence, visa and Emirates ID follow Claude's knowledge of the papers (the ICP site was down)
    and the title deed a written guide - colours and exact arrangement are a best match, not a traced copy.
197. **Gaps found in the frames of "Trusts vs foundations", and their fixes** (owner, 2026-12-11: "look at the frames
    of the latest reel, tell me the gaps"; quiz: all four; then "one is the DIFC building and the other is a logo -
    when comparing, the elements need to be the same or it looks stupid"). Light looks only; the AI channel is
    unchanged. (a) Page shots (`website`, `screenshot`; new `PageShot.tsx`): the page is bright and straight - no grey
    wash, no tilt, a light browser bar - enlarged to its text column and showing the band around the highlighted line,
    and that line (`highlight_text`, sent as `quote`) is set large in a quote card under it with the site's name.
    (b) Sparse graphics: a `steps` with two steps or a `compare` with one or two rows a side gets larger type and no
    stretched empty columns; steps and compare are centred in the space above the captions. (c) One paper: the squared
    paper (decision 192) is behind every shot, not only the four graphics. (d) A collage shows one kind of thing: with
    three or more pieces of mixed kinds, the kind with the most pieces stays (`build_edl.same_kind`); logos in a grid
    are drawn at one size. (e) Channel rule "Picture rhythm" in the Shortlist bible: never more than two white-page
    shots in a row, each graphic type once per reel, at most two page shots with a short quotable `highlight_text`,
    graphics carry enough to fill the screen, a collage compares like with like.
198. **Second look at "Trusts vs foundations" (re-planned): four more fixes** (owner, 2026-12-11: "approved the card,
    look at the new frames"; quiz: all four; pushed after before / after pictures). Light looks only; the AI channel is
    unchanged. (a) A page that cannot be shown no longer falls back to an unrelated photo: its `highlight_text` is set
    large as a statement card (`page_shot` -> `{"statement"}`, a `screenshot` shot without a picture) - no quotation
    marks and no site name, since the page itself was not shown. (b) Documents: the plain certificate is a shorter page
    (860 x 900) with larger type, and every paper on the desk is drawn as large as the space under the heading allows.
    (c) Place photos are fetched whole (`real_photo(cut=False)`) and shown large in the white frame, never as a small
    cut-out on an empty page; people keep their cut-outs. (d) Bible, "Picture rhythm": every AI picture in a reel shows
    a different kind of scene, at most one of people gathered round a table, and no logos, letterheads or readable
    papers in a `visual_prompt`.
199. **Shortlist AI pictures: a photographer's brief, not a keyword list** (owner, 2026-12-11: "where are we being
    stupid, I think our prompts for images are shitty, what model are we using"). Finding: the model was not the
    problem. The writer had one line of guidance ("one cinematic vertical scene, warm natural light, premium editorial
    feel") and the bible said "LITERALLY the scene", so every picture of a reel was a family round a table with a
    closed folder and the skyline; the appended style was a comma list with a dozen "no ..." items, which the model's
    own guide says to avoid. Now: the bible has "How to write an AI picture" (one subject and one action, at most two
    people and faces never the point, three scales in a reel, full sentences in a fixed order - shot, action, place,
    framing, light, lens, finish - with two worked examples); `image_prompt_look` points the writer to it; the
    appended `image_style` is two plain sentences saying what is in the picture. Model test (ElevenLabs app, one
    picture each, same new brief, ~915 credits): the current `gemini-3.1-flash-image` (203) gave a strong editorial
    frame, `gemini-3-pro-image` (609) no better for three times the price, `gemini-nano-banana-3` (102) the most
    natural and the cheapest. The reel model stays `gemini-3.1-flash-image` until Nano Banana 3 is tried through the
    reel API at 9:16 (it has never been called from the pipeline). The AI channel is unchanged.
200. **No landscape pictures in a vertical reel** (owner, 2026-12-11: "don't end up creating landscape images, we need
    to check why the fall back is to landscape at some point"). Checked on the last two reels' saved pictures: every AI
    picture was upright (768 x 1376); the landscape ones were the real photos used as a fallback (a 3000 x 2000 and a
    5198 x 2803 panorama), which arrive in whatever shape the source has. Now: a single real photo on a light look
    is searched upright first (`real_photo(tall=True)`: anything wider than 5:4 is kept aside and used only when no
    upright or near-square photo is found), and an AI picture that comes back landscape (a reference picture can pull
    the model to the reference's shape) is cut to an upright 9:16 from its middle (`assets.upright`). Web-page captures
    stay 4:3 on purpose (they sit in the page frame); logos keep their shape.
201. **Nano Banana 3 is the owner's pick for pictures; the reel API does not offer it yet** (owner, 2026-12-11, on the
    model test: "Nano Banana 3 outcome is perfect, having a hard time seeing value in other models"). One test picture
    through the reel's own API path (generate-clip run 48793146587) was refused: 422 `union_tag_invalid`, not charged -
    the API takes gpt-image-*, gemini-2.5-flash-image, gemini-3-pro-image, gemini-3.1-flash-image,
    gemini-3.1-flash-lite-image and bytedance-seedream-5-lite / pro; `gemini-nano-banana-3` exists only in the
    ElevenLabs app. Shortlist profile `image_model_first: gemini-nano-banana-3`: every run asks for it once and, on
    "no such model", uses `image_model` (gemini-3.1-flash-image) for the rest of the run - so reels move to Nano
    Banana 3 by themselves the day the API offers it. Only that one refusal falls back; a blocked or failed picture is
    never retried on another model.
202. **Every Claude call on the same Opus model** (owner, 2026-12-11: "put everything on the same Opus model", after
    the run logs showed `claude-haiku-5-5` beside Opus in every step that used the web - the writer, the critic and the
    page check; never in the picture checks). Claude Code hands the pages it fetches, and other background work, to its
    small model, so the sources a script is checked against were being read by Haiku. `pipeline/claude_cli.py` now
    starts every call with `ANTHROPIC_DEFAULT_HAIKU_MODEL`, `CLAUDE_CODE_SUBAGENT_MODEL` (+ `_FORCE=1`) set to
    `HELPER` = `claude-opus-5-5` (override: profile `claude_models.helper` or env `CLAUDE_HELPER_MODEL`; these settings
    need a full model name). Both channels. Each "[claude]" log line now shows what every model read and wrote.
    Test: check-keys run 48806830734 (`claude_web_test`, free) fetched a page and logged Opus only. To confirm on the
    next script run: the writer's line shows no Haiku. Costs more of the Max subscription's usage, not credits.
203. **Ban a picture for good** (owner, 2026-12-11, Epikteta board 48820315556, shot 6: "remove the current adgm picture
    and ban it"; quiz: ban the Galleria photo, add a ban button). The library's "Abu Dhabi Global Market Square" photo
    (`e84d859e53b4`, from Commons) is really The Galleria mall; it was in five reels. Now: a **🚫 Ban picture** button on
    every storyboard card (Discord) and a **Ban picture** button on the Desk's storyboard (Marketing > Studio) asks
    "which picture, and why?" and runs `shot:<i>:ban`. The picture goes into `data/library.json` → `banned` with the
    sha1 of its bytes (= a library id) and its perceptual fingerprint, so no site, Library upload or resized copy
    brings it back: the library search leaves it out, `real_photo` skips it, the library never re-adds it. Then it is
    replaced: in a collage only the named piece (matched by its label) gets a new search, and is left out if nothing
    else is found; any other shot is redone. By hand: `python pipeline/shared_library.py ban <id> <why>`. The
    Galleria photo is banned. Not done (owner did not pick it): letting a small Library photo (the owner's new ADGM
    photo is 516 x 387; reels need 500 px on the short side) into a collage piece.
    Same day, owner: "bring DIFC back" (a Redo had made shot 6 one ADGM photo). New internal storyboard change
    `shot:<i>:set` (not a button): FEEDBACK is JSON naming library ids only - {"type": "collage", "elements": [{"lib":
    "lib-2", "label": "DIFC"}, {"lib": "lib-21", "label": "ADGM"}]} or {"type": "photo", "lib": "lib-21"} - so Claude can
    put the exact Library pictures the owner chose into a shot. Addresses are refused; banned pictures are refused.
    Also (owner: "we should have used an imagined image of her"): shot 10 of the Epikteta board is an imagined,
    realistic portrait of Epikteta, and a storyboard comment can now ask for "the same person as shot N" - the checker
    returns `same_person_as`, and that shot's AI picture is sent as the face reference (decision 172's SAME_PERSON).
204. **Shortlist covers carry no cut-out by default** (owner, 2026-12-11: "why is there almost always a cutout on the
    first frame"; quiz in the reels chat: no cut-out by default). Cause: the writer fills `cover.object` on nearly every
    script and `cover_assets` always turned it into a pasted cut-out (the "office desk over construction cranes" cover).
    Now `channels/shortlist/look.json` has `"cover_cutout": false`: the cover and the video's first beat are the words on
    the backdrop photo only. Two exceptions: a story about a famous person keeps that person's photo cut-out
    (`cover.person`), and the owner can still ask for a cut-out on the cover card (🔁 New cut-out / ✏️ Change with my
    comment - `reedit.apply_cover`, unchanged). The AI channel is unchanged (its covers keep the hero cut-out).
205. **Stories from history: show the person, one face, their own world** (owner, 2026-12-11, after the Epikteta of Thera
    board: "love the changes we made with real looking people, the lady came out nicely - log lessons for future reels
    and kill old conflicting rules"). The reel's imagined portraits of Epikteta (shot 1 in mourning, shot 10 older,
    shot 1 made with shot 10 as the face reference) were the owner's favourite shots. Rules now (Shortlist bible,
    "Stories from history"): a person from long ago of whom no likeness survives is shown as an imagined, realistic
    person of their own time and place, on the line that introduces them and the closing line that names them (a
    third time at most); every picture of them has the same face (the first is the reference); others in the reel are
    written as "a different woman / man / couple / family" (`refs.NOT_SAME` now also takes couple / family / people) so
    they do not get that face; pictures of the past show no modern things, pictures of today show today's UAE; no
    temples, altars or rites on screen, and a page shot's whole visible text counts (Epikteta's AGRW page mentions the
    sanctuary of the Muses round the quoted line); the caption says the portraits are imagined; a checklist and a
    compare never repeat the same rows. Old rules changed to match: engine writer prompt ("never real people" in
    `image` prompts - exception for a historical person with no likeness; AI test snapshot re-captured on purpose),
    Shortlist bible hard rule 6 ("no AI images of real people" - same exception), "AI images ... LITERALLY the UAE
    scene" (the UAE only for lines about today), "faces are never the point" (except that person), CLAUDE.md.
    The other five ancient stories found today (Epicurus's will, Lentulus and Augustus, Pliny's Comum endowment,
    Djefai-Hapi's ten contracts) follow these rules; Djefai-Hapi's is temple rites throughout, so only its contract side
    can be told.
    Same evening (owner, on the render: "this agreement when speaking about Epikteta? again weak prompts"): a Redo of
    shot 5 had chosen the `document` graphic, which draws a modern UAE paper on a Dubai desk - "Epikteta's Foundation,
    Certificate, Al Fulan Holding Ltd, 06/09/2026, FINED", Arabic heading and a coffee cup, for 200 BC. Now every Redo
    and Change of a story set in the past (`reedit.past_story`: BC / AD dates, "ancient", "twenty-two centuries",
    "2,200 years old" ...) tells the planner the period and that only lines about today show today's UAE, and a
    `document` graphic is refused and asked again (`period_clash`). The bible's "Stories from history" says the same for
    the writer and critic. Shot 5 became an AI picture of the period (a carved marble slab read out in a Thera courtyard).

206. **No single nationality stands in for "residents"** (owner, 2026-12-11, Epikteta storyboard: "why did two members
    fall back to two Indians"). Cause: the engine Critic rule said every prompt with people must name a nationality,
    so for lines about families or residents in general the Critic picked one (both AI families of the reel were
    "Indian expat"). Now a nationality is named only when the beat is about one country's people; a line about
    residents, families or investors in general names none, and the picture style's "Dubai's mixed international
    residents" decides. Same in the storyboard Redo / Change instructions (`reedit.ACTIONS`). Both channels; AI test
    snapshot re-captured on purpose (critic prompt text).
207. **The comparison card is a ruled table** (owner, 2026-12-11, on the Epikteta render: "this frame needs to be
    reworked, it's always ill aligned - reconcept it completely"). The old card was two separate boxes: when one
    column's title wrapped to three lines and the other's to two, no row lined up with its partner; the "vs" ring sat
    on the titles; the last row ran under the caption. Light looks (Shortlist) now set it the way a newspaper sets a
    comparison: one header row with both titles (serif 600, a heavy rule under each - red under a picked side, whose
    title is red too), then one band per row holding the left and right cell, so partners always share a line; hairline
    rules, a thin vertical rule between the sides, white table on the squared paper, no cards and no "vs" ring. The type
    starts large and is measured in the browser after the fonts load, shrinking until the table ends above the caption
    band (`CompareTable` in Graphics.tsx; `delayRender` holds the frame until it fits). Dark looks (AI channel) keep the
    two cards. The Look chat owns Graphics.tsx and was told first.
208. **History covers: the period behind the words, the real face when one survives** (owner, 2026-12-11, Kublai Khan
    reel run 48869774008, "Money, a history" reel 2: "just wanted to change the cover man"; quiz: Kublai's real portrait,
    then yes to the code change and a free re-edit). Both covers showed the DIFC Gate behind "Kublai Khan's paper
    money": the script had no `cover.place`, so the cover fell back to "Dubai skyline daytime", and `past_story` did not
    see "In 1260" as the past. Now: `past_story` also reads "in / by / from / until" + a year 1000-1799 (not an amount:
    "in 1500 dirhams" stays today) and "thirteenth century" / "13th-century"; a story from history searches its
    `cover.place` or `cover.object` for the cover photo, never a modern skyline (none found → the texture). The bible's
    "Stories from history" says the cover belongs to the period, and that a person whose own likeness survives gets
    `cover.person` (a cut-out of the real portrait, never an AI face). New re-edit FIX for a rendered reel's A/B covers
    (free): `cover=person:<name>` (real portrait from Wikipedia / Commons, cut out) and `cover=place:<search>` (real
    photo behind the words, never one the reel shows). First try (run 48872004837): the Yuan court portrait was
    found but its cut-out was refused as a "group shot" (a seated emperor in wide robes is wider than tall), so a named
    portrait now passes up to 1.8 x as wide as tall; the backdrop that run chose (a museum banknote under yellow light)
    was not bright, so the next try uses the site of Xanadu, Kublai's summer capital. The mistaken "new visuals" tap on the same reel (run
    48870787116) was cancelled during setup, before any picture was made.
209. **No temples or rites in a Shortlist photo; names keep their capitals; reel 3 is Stockholms Banco** (owner,
    2026-12-11, quiz after the Croesus reel was posted and the Kublai frame review). The Croesus reel went out with a
    Temple of Artemis photo that the library had saved as "Sardis Lydian city walls" (ab44ba205106): the photo check
    had no rule about religion. Now a channel can add refusals to the photo check (`profile.json` →
    `photo_check_rules`); Shortlist refuses a photo whose main subject is a temple, church, mosque, shrine, altar,
    religious statue, rite or ceremony (bible hard rule 2), library photos included; ab44ba205106 is banned. The
    Kublai first frame read "Kublai khan's": an ALL CAPS headline became sentence case word by word. Now the words the
    script writes with a capital mid-sentence (`build_edl.proper_names`) keep it, and a re-edit re-sets the title card.
    `/fix` photo swaps now give the photo check the words spoken on that shot. Kublai's two portrait shots (3 s, 34 s)
    had become AI pictures because the portrait's cut-out failed the group-shot test; a person shot now gets the same
    1.8 x allowance as the cover, and the re-edit FIX takes `<s>=person:<name>` (the real portrait, free). A finished
    reel can join a series with FIX `series=name:<SERIES>` (badge on the video and covers, free). Kublai (run 48873145076) is re-edited
    with fixes at 3 / 10 / 25 / 34 s and keeps the UAE evening slot of Sat 12 Dec only once the owner approves the new
    video. If it isn't approved in time, it moves to the next slot. The old run was taken off the queue. The "Money, a history" series badge is built for the
    series' reels from Kublai on (Croesus was already posted). Reel 3: Stockholms Banco 1661 (Palmstruch, Europe's
    first banknotes, collapse, the Riksbank), lesson "a note is a promise: ask who stands behind it"; the script is
    written only after checking whether a likeness of Palmstruch survives.

210. **Publish at any time, up to a year ahead** (owner, 2026-12-11: "a simple scheduler next to Publish now: any time of
    day, any day up to 365 days ahead"). Owner picked from three designs (quiz): **picker + type a date**, and the
    **GitHub timer** over a Cloudflare one-minute timer (told that GitHub runs are often 5-20 minutes late, sometimes
    more, and now and then skipped). Built:
    - Discord: **🗓️ Pick a time** on every video card opens a private panel - Day (today + 22 days, "✍️ Another date"
      opens a box: `14 Mar 2027 20:30`, `14/03/2027 8:30 pm`, `fri 8pm`, `tomorrow 9pm`, a clock word such as PK or
      Dubai switches the clock), Hour (all 24, both clocks on every line), Minutes (:00/:15/:30/:45, any minute when
      typed) - then **✅ Book this time**. 10 minutes to 365 days ahead. Clocks per channel in `profile.json` → `clocks`
      (Shortlist: Dubai then PK; AI: PK then New York); the first clock is the one the picker uses.
    - The confirmation and a **day-before note** (reels booked more than a day ahead) carry **↔️ Move** / **❌ Cancel**;
      `/scheduled` lists everything booked, soonest first, and opens Move / Cancel for one.
    - Desk (Studio): **Pick a time** on the video card (day, time, Dubai or Pakistan clock), Move / Cancel on the
      Scheduled card. Same queue.
    - Queue items get `at` (UTC seconds) next to the old `slot`; `publish.py --when at:<s>`, `--tick`, `--due at`.
      `.github/workflows/publish-timer.yml` runs every 5 minutes, stops in seconds when nothing is due (stdlib check
      `pipeline/schedule.py busy`), takes reels due in the next 5 minutes (a post goes out at most 5 minutes early)
      and claims each one for 30 minutes so a slow upload is never posted twice. Slot buttons and `scheduler.yml` unchanged.
    - Known limit: a reel booked many months ahead fails if a publishing key has expired by then (Meta tokens can);
      the day-before note is the moment to check.
211. **Picture prompts are full descriptions, at least 70 words, no upper limit** (owner, 2026-12-12, Stockholms Banco storyboard: shot 1
    "paper notes, each closed with a red wax seal" came out as sealed letters; "can our prompts be more elaborate
    please ... are we limiting sentence length on prompts as well"). Yes - the Shortlist bible capped AI picture
    prompts at 40-70 words. Now 70-120 words, and the main object is described as a museum catalogue would (real size,
    material, shape, how it is printed, stamped, signed or worn), a person by age, build, hair, clothes of their time
    and what their hands do, plus one "not a ..." clause when the object has a common look-alike. Redo and comment
    prompts follow the same rule (`reedit.ACTIONS`). The generator always received the whole prompt; the storyboard
    card showed only 300 characters (now 1000) and the picture checker read 400 (now 1200). Shot 1 redone with a
    full description of a 1661 Stockholms Banco note (flat laid-paper sheet, woodcut border, hand-inked amount,
    signatures, raised paper seals, a copper plate behind it). Owner, same day: "why limit prompt wording in the first
    place, what does it save us" - nothing (a picture costs the same whatever the prompt length), so there is no upper
    limit: at least 70 words, as long as the picture needs.
212. **Shortlist script models: Fable 5.2 trial** (owner, 2026-12-12: "upgrade the reel generation to fable 5.2, let
    me see what difference it makes"). `channels/shortlist/profile.json` → `claude_models`: scout, writer, critic,
    checker and the helper (web-page reading) all `claude-fable-5-2` (were Opus). Pictures, voice, music and SFX stay
    on ElevenLabs - only the thinking steps change: topic choice, script and fact check, picture prompts, photo and
    frame checks, Redo / comment instructions. If the subscription refuses the model, that one call runs on Opus and
    the log says so (`claude_cli.run_agent`), so a reel never stops. The AI channel is unchanged. The first Fable
    reel is "Money, a history" reel 4, made in a separate chat so it can be compared with reels 1-3.

213. **Bible fixes from the Central Asia script** (owner, 2026-12-12: "if the bot makes mistakes fix the bible"; run
    48996040074, the second Fable 5.2 script). Three slips, each now a bible rule: the dirhams rule covers the caption
    (other currencies converted, US dollars at the fixed 3.6725 peg, peg named once in the caption); hard rule 5 says a
    figure is said as the body it counts (IT Park's 147 residents are not "the country's" 147); the 6-word opening is
    counted in spoken words, numbers read out. Mistakes the storyboard of this reel shows get the same treatment.

214. **Real photos by their exact Commons file; no more 6-word fallback pictures** (owner, 2026-12-12, Central Asia
    storyboard run 48996890799: "redo [the mistakes] with proper prompts and fix the prompts pls, tired of seeing wrong
    images being generated"). Three of the board's real-photo shots became wrong AI pictures. Now: (1) a `photo` beat
    with `url` = a commons.wikimedia.org/wiki/File: page uses that file (free licence from Commons' own metadata, the
    usual photo check, retries when Commons is busy) before any search; (2) a fallback AI picture with no
    `visual_prompt` gets a full literal brief of the place today (`literal_prompt`, ~110 words) instead of "cinematic
    visual metaphor for: <line>"; (3) storyboard `shot:<i>:set` takes `{"type": "photo", "url": "<Commons file>"}`
    (Commons only, free); (4) bible: name the exact photo, and give shots whose photo is uncertain a full
    `visual_prompt`. Shots 0, 2 and 4 of the board are redone with the named files.

215. **Re-edit can compose new music in a named style** (owner, 2026-12-12, Central Asia reel: "revoice and create a
    regional -stan music track, let's see what comes out"). New re-edit FIX `music=style:<genre>, <style>, ...`
    (`reedit.new_music`): a newly composed ElevenLabs track fitted to the current word timings (after `revoice`, the
    new ones), the first words as the genre, the reel's emotion arc kept. Same session: the voice cleanup no longer
    lowers the channel's own spelled acronyms (IT was voiced and captioned "it"), `pronunciation.spell_exact` spells
    acronyms that are also words only in capitals.
216. **"Upload my photo" and Undo on every storyboard shot; WebP taken everywhere** (owner, 2026-12-15: "upload my own
    photo under each generated picture in the Studio, with Undo"; "Google gives WebP images"). Route (owner chose it in the
    quiz): the photo goes into the Desk Library as the uploader's own (rights own, source studio - tagged by library-sync like
    any upload, so later reels can find it), and the Desk starts make-reel with `board=shot:<i>:upload`, FEEDBACK
    `{"desk_photo": <id>}`; the bot fetches it through /hooks/library (op file, GitHub's signed identity) and puts it on that
    one shot (and its twin cuts) - the cover shot gets it behind its words. Undo = `board=shot:<i>:undo`: every storyboard
    change first saves the shot as it was (`work/undo.json` + copies of its files in `gen/undo/`, 8 steps per shot), so Undo
    puts the previous picture back and a second Undo goes one more step; other shots, voice and music never change. A change
    that did nothing leaves nothing to undo. The video's covers: "Upload my photo for the covers" (re-edit FIX
    `cover=upload:<id>`, both covers, the video is made again, no credits) and "Undo my cover photo" (`cover=undo:`) on the
    new video's card. No credits for any of it. WebP: the bot turns WebP (and GIF/BMP/TIFF) into .jpg/.png with Pillow
    wherever a picture comes in (`pipeline/images.py`: AI pictures - Google's model can answer WebP, which was saved
    under a .jpg name -, real photos, logos, clips); the Desk reads the type from the name when a browser leaves it blank
    (some computers do for .webp). Discord storyboard cards are unchanged (the Studio is where reels are made, decision 134).

217. **Shortlist models: Opus 5.5 with effort per role, ending the Fable 5.2 trial of decision 212** (owner,
    2026-12-15: Fable "burns too much compute"; one Shortlist script hit the 5-hour Max limit halfway). Checked first,
    not switched blindly: `model-compare.yml` (run 49506659031) ran the same Scout and the same script topic (Dubai air
    taxi) on both setups, nothing published. List price per Claude Code: Fable 5.2 Scout $3.34 + script $4.19 = $7.53;
    Opus 5.5 medium $1.31 + $1.58 = $2.89 (about 2.6x less), as fast or faster. Both scripts passed the fact check; each
    critic caught one thing the other did not. Owner's choice (quiz): Opus for everything, **high** effort for writer
    and critic, medium for scout and checker. New profile setting `claude_effort` (role → low/medium/high/xhigh/max)
    goes to the CLI's `--effort`; empty = the CLI default, so the AI channel is unchanged. Also: when the second critic
    pass fails (e.g. the 5-hour limit) the reel keeps the first critic's script and shows the open problems instead of
    losing the work. Roll back: `git revert` this decision's commit (back to Fable, no effort setting).
218. **Shortlist website SEO and AI-answer pass** (owner, 15 Dec 2026, quiz): build the technical pack (robots.txt,
    sitemap.xml, schema.org graph on every page: Organization + ProfessionalService, WebSite, WebPage, BreadcrumbList,
    Article on guides, FAQPage only for real questions shown on the page; search titles per page via `seo_title`),
    llms.txt and an "At a glance" facts block on About, and a page-speed pass (phone-size hero film 2.1 MB instead of
    5 MB). Listing steps for the owner in `docs/channels/shortlist-seo.md`. This month: six question guides and
    links from reels and posts to the site; the owner also wants every Shortlist reel to become a full blog-style
    article (plan in the same file, build after the owner's go). No prices or timelines are published until the owner
    gives the figures. The Google Business Profile address is on hold (see the file). Roll back: `git revert`.
219. **Shortlist leads with DIFC and ADGM; JLT office address** (owner, 15 Dec 2026, quiz): DMCC taken out of the
    site's experience lines, home figures and ticker; new page /structuring/difc-adgm/ (foundations, prescribed
    companies, SPVs, trust arrangements, wills, administration) and DIFC/ADGM wording across the site. No invented
    experience figures; Shortlist is "not a law firm and not a trustee". Address shown everywhere: Office No. 304-17,
    X2 Tower, JLT (UAQ licence address hidden); Google Maps steps and risk in `docs/channels/shortlist-seo.md`.
    Not live until the owner's yes. Roll back: `git revert`.
220. **Shortlist address: Innovation One, DIFC** (owner, 15 Dec 2026, quiz): replaces the JLT X2 Tower office of
    decision 219 on the site, footer, contact page and structured data, and for Google Business Profile
    (IH-00-01-03-OF-05, Level 3, Innovation One, DIFC). Legal name stays Shortlist Consultancy FZE; no claim of DIFC
    registration. Maps verification needs a Shortlist sign there (steps in `docs/channels/shortlist-seo.md`).
221. **Shortlist captions link to the matching website page** (owner, 15 Dec 2026): every reel caption (YouTube,
    Instagram, Facebook) and Studio post gets "📖 Full guide: <page>" just above the footer
    (`pipeline/site_links.py`, profile `caption.site_links`). The page is a guide written from that reel
    (`reel: T-<n>` in its front matter) first, else the page whose phrases appear most in the title, lesson and
    caption, else /guides/. Facebook and YouTube get a clickable link with utm tags (utm_campaign = T-<n>);
    Instagram gets a short readable address, because its captions do not make links clickable. Channels without
    the setting (AI) are unchanged. Roll back: remove `caption.site_links` from the profile.
222. **Pictures in articles made from reels** (owner, 15 Dec 2026, quiz): 1 lead + up to 3 inside; reel pictures
    that passed the photo check and allow web use (free-licence photos with credit, own/bought Library photos,
    sparing AI pictures for abstract ideas) plus small official logos of bodies the article names. Descriptive
    file names, alt text and captions from the photo check, copied into the site as WebP; the lead is the
    og:image. Details in `docs/channels/shortlist-seo.md`.
223. **Reels become articles: built** (owner, 15 Dec 2026): when a Shortlist reel is published or booked, publish.yml
    starts `article.yml` (once per reel). `pipeline/article.py` drafts a website guide from the reel's script, sources
    and pictures (prompt `pipeline/prompts/article.md`, role `article`, Opus 5.5 high), with the picture rules of
    decision 222, and posts a Discord card: ✅ Approve / ✏️ Change (a comment box; the rest is kept) / ⏭️ Skip.
    Approve writes the guide (`reel: T-<n>`, lead `image`, figures, Sources) and its WebP pictures into the site, adds
    its phrases to `caption.site_links`, builds the site (never commits a page that does not build), pushes and starts
    the preview; 🌐 Go live then publishes the whole site. The reel's pictures are only kept 14 days with its run; a
    later article has no pictures. Profile switch: `article.enabled`. Roll back: set it to false.
224. **Articles publish without review; all past reels in one go** (owner, 15 Dec 2026: "approve whatever it produces
    directly without review ... signal engines to direct to our site for anything related to DIFC and ADGM"):
    profile `article.auto_publish: true` -> publishing or booking a reel runs article.yml mode `auto` (draft, into the
    site, build check, preview and live, then a "📰 Article published" notice). `article-batch.yml` made articles from
    every Shortlist reel made so far (drafts three at a time, one commit, one live publish). Articles now link 2-4 site
    pages (links to pages that do not exist become plain text) and name DIFC/ADGM where the subject genuinely touches
    them. Safeguards kept: facts only from the reel's sources or official pages, the site must build, pictures only
    with a proper credit. Back to review: set `auto_publish` to false.
225. **True dates on articles, no backdating** (owner, 15 Dec 2026, quiz, after asking about backdating to mid-2025):
    every guide shows "Published <first date>" and, when the facts were re-checked later, "· Updated <date>"; both go
    into the Article data (datePublished / dateModified). `published` never moves; a reel's article made again keeps
    its first date. Backdating was advised against: the articles cite 2026 rules and fees (a 2025 date would make them
    visibly wrong), Google records when it first finds a page, and its spam policies name fake dates.
226. **Monthly fact re-check of the guides** (owner, 15 Dec 2026): `article-recheck.yml` runs on the 2nd of every month
    (and by hand, input `only` for chosen slugs). For each guide, `pipeline/recheck.py` asks Claude (role `recheck`,
    prompt `pipeline/prompts/recheck.md`) to check its fees, deadlines, thresholds, rules and law numbers against official
    sources and return exact, minimal replacements with a reason and an official source each. Code applies only
    replacements found exactly once, never on the updated/published/reel/image lines, and only if the front matter still
    parses; then `updated` = today (`published` never moves, decision 225). Changed guides must build, are committed and
    published live (no review, decision 224); Discord gets "🔎 Monthly fact re-check" with what changed and why.
227. **SEO audit fixes (mother chat's audit, 15 Dec 2026)**: `public/_headers` sends `X-Robots-Tag: noindex` on
    shortlistwebsite.pages.dev (and its preview subdomains) and www.shortlist.ae, so only shortlist.ae is indexed (a
    301 for pages.dev is not possible from the site's files; www still wants the owner's Cloudflare redirect rule);
    301s for the indexed old links who-we-are.html, private-client-family-advisory.html, corporate-structuring-
    migration.html; service pages and guides link both ways ("Guides on this" block, "How Shortlist helps" at the end of
    each guide, map `SERVICE_TOPICS` in `sites/shortlist/src/site.js`, DIFC/ADGM page wins a tie); every title within 60
    characters (guide `seo_title`, "| Shortlist" dropped when too long; article prompt asks for under 60); 11 thin
    descriptions rewritten; single H1 on Find your structure; Contact titled "Contact Shortlist, DIFC Dubai"; article
    topics limited to nine short labels; spaces in source links encoded. Named authors (Person schema), the licence on
    About and sameAs wait for the owner's facts.
228. **Shortlist's public profiles on the site** (owner via the main chat, 15 Dec 2026): LinkedIn company page
    (linkedin.com/company/shortlist-consultancy-fze) and Instagram (instagram.com/shortlist.consultancy, confirmed as
    the Page's linked account by the social-brand check) in `SITE.social` -> Organization `sameAs`, footer links,
    llms.txt; Facebook (facebook.com/shortlist.consultancyuae, the username the owner set on 15 Dec, confirmed against the Page by the social-brand check). YouTube later.
229. **IndexNow and a listing pack** (main chat, 15 Dec 2026): the IndexNow key file is in `sites/shortlist/public/`
    (`<key>.txt`, also `/indexnow.txt`); `shortlist-site-live.yml` runs `scripts/indexnow.py` after every live publish
    and submits every sitemap URL to IndexNow (Bing, Yandex and others; Google does not use IndexNow). New articles
    publish through the same workflow, so they are submitted too. Copy-paste texts and links for LinkedIn, Dubai
    Chamber, Clutch and GoodFirms in `docs/channels/shortlist-listings.md` (facts only; the owner fills founded year,
    team size and rates).
230. **"Upload photo or video" on every storyboard shot** (owner, 2026-12-16: "upload a picture OR a video straight from
    that shot card: one button"). The Studio shot button that was "Upload my photo" (decision 216) now takes JPG, PNG, WebP
    **and MP4, MOV or WebM up to 95 MB** (tap or drop on the picture). A video reuses the Library's video route (decision
    165): the Worker streams it into desk-media, the Desk files it in Marketing > Library as the uploader's own video
    (rights own, source studio; library-sync prepares it like any library video, so later reels can use it), and starts
    make-reel `board=shot:<i>:upload` with FEEDBACK `{"desk_video": <id>}`. The bot fetches it through
    /hooks/library-video and fits it to the shot with ffmpeg (`reedit.fit_clip`): cover-cropped to 9:16 1080x1920
    (portrait or landscape in), sound removed (the reel's voice and music play over it), trimmed to the shot - or looped
    when shorter - plus half a second. The shot becomes a video shot (no camera move); its twin cuts continue the clip
    instead of restarting it (new EDL field `clipFrom`, renderer `trimBefore`). The board card shows a light moving
    preview (`board/shotNN.mp4`, 540x960, muted, looped) over the still. Undo works as for photos (the shot and its file
    are saved first). Covers stay photos: the cover shot keeps "Upload my photo", and a video sent to it is refused. No
    credits. Discord storyboard cards are unchanged.
231. **Open Desk tabs reload themselves after a deploy** (owner, 2026-12-16: the Studio still showed "Upload my photo" an
    hour after decision 230 went live). The deploy had shipped the new screens; the owner's tab had been open since
    before it, and the Desk is one page that never fetches its code again on its own. `erp-deploy.yml` now writes
    `public/build.txt` (the commit); an open tab checks it every 5 minutes and, once it changes, reloads at a safe
    moment - on moving to another page or coming back to the tab - never with a dialog open or an upload under way
    (`state.busy`). A tab that is simply reloaded by hand always had the newest code.
232. **"Record a website" on every storyboard shot** (owner, 2026-12-16: paste a link, the bot opens the page in a vertical
    phone browser, screen-records a natural, human-like scroll and uses it as that shot's clip). Desk Studio shot cards (not
    the cover) have **Record a website**: a link and optional **focus words**; Discord storyboard cards have
    **🌐 Record a website** (a two-field box). Both start make-reel `board=shot:<i>:record` with FEEDBACK
    `{"record_url": <link>, "focus": <words>}` - no credits. `pipeline/webrec.py` runs in GitHub Actions only (Playwright):
    390x844 phone (page area 390x639 css px under the browser bar, 3x pixels), a real mobile Chrome user agent, the usual
    cookie/pop-up clicks and overlay clean-up, lazy pictures woken first. The scroll is planned, then filmed frame by frame
    (30 fps, a real screenshot per frame, so it is smooth on any runner): a first look at the top, thumb-like flicks (fast
    start, long soft stop) to headings and large key lines with short pauses, the focus words held to the end (a focus
    phrase that is also in the intro is taken further down, or read in a longer first look), a slow reading drift instead
    of a frozen frame; the same link always scrolls the same way. Sites that scroll inside `<body>` or a wrapper work. The
    clip is exactly the shot's length (twin cuts continue it), 1080x1920, muted, with a plain browser bar showing only
    the site's name - the address never appears anywhere else on screen (sources stay in the caption, decision 73). It
    goes through the same path as an uploaded video (decision 230): video shot, moving preview on the card, Undo.
    **Bot walls and sign-ins are respected**: an error, 401/403/429/503, a robot check or a sign-in page is never recorded
    (no Internet Archive copy, no tricks) and the card says so; local and private addresses are refused (Desk, Worker and
    bot). The recording is filed in Marketing > Library as a video, source "website", rights "own" (the team's own recording
    of a public page, like every page capture), credit = the site, page_url = the link: the bot puts it on R2
    (`library/shared/video/web-<hash>`) and calls `/hooks/library` op `recorded`; library-sync then tags it like any video
    (people need consent before later reels reuse it).
233. **Website recordings: longer, deeper, and chosen by the writer** (owner via the mother chat, 2026-12-16, after the first
    live test - the mof.gov.ae list of eInvoicing providers was a short clip that stopped on the first company, and the
    series badge sat over the browser bar). (1) **At least 5.5 s**: a shorter website shot borrows time from the next shot,
    then the one before (each keeps 1.8 s; covers, the opening card, SAVE THIS and the end slate never move; the voice
    never moves), and when it is still more than a second short the clip carries into the next shot as a twin cut
    (`webrec.make_room`). Undo gives the time and any taken-over shot back. (2) **Deeper scroll**: table rows, list items
    and cards are stops (about one per screen, skimmed 0.55 s; the rest of the shot skims on down the list at a thumb's pace), so the clip gets past the intro into the list or table;
    **focus words are a stop, not the end** - the scroll carries on after them unless nothing follows in time. (3) The
    **series badge** moves under the browser bar while a recorded website is on screen. (4) **Website clips chosen by the
    bot**: channels with `"website_clips": true` (Shortlist; the AI channel is unchanged, golden kept) let the writer set
    `clip: true` (+ `focus`) on a `website`/`screenshot` beat for an official list, register, portal, fee table or
    announcement, at most 2 per reel; the critic judges it (prompt variables `website_clip_rule` / `critic_clip_rule`,
    empty elsewhere; beat schema fields only on those channels). make-reel captures the page still as usual, then
    `webrec.auto_clips` records the beat once shot lengths are known; a bot wall, sign-in or failure keeps the still
    (whose own fallbacks are a photo or a graphic). `test-webrec.yml` records any page in Actions without touching a board.
234. **"Tap" in website recordings** (owner, 2026-12-16: "when we say you have to apply through this portal, the animation just
    clicks Apply"; owner chose: open the next page when it is public). Record a website (Desk dialog, Discord box) has an
    optional **Tap** field - the words of a link or button, e.g. "Apply now"; Shortlist's writer may set `tap` on a
    `clip: true` beat when the line says to apply or start there. The scroll stops on that button (about 55 % of the clip),
    a finger-tap circle grows and fades on it for 0.7 s while the button dips, and then: a plain link to a public page
    is opened in a second tab and the rest of the clip reads that page from the top (the browser bar switches to its
    site); a form button is never pressed (the tap is only drawn) and nothing is ever typed; a next page behind a sign-in,
    UAE PASS or robot check is not shown - the clip stays on the first page and reads on below the button, and the card
    says why. Tap words not on the page: nothing is tapped and the card says so.
235. **The storyboard fixes flagged shots on its own first** (owner, 2026-12-16: "the redo should do at least 3 attempts on
    its own before handing me the storyboard where the checker flags an image or video, and consider the checker's
    comment - the checker should write a fresh prompt after viewing it, so regeneration does not keep making the same
    nonsense"). When a board is made, every shot the frame checker flags (not the cover; at most 6 per round) is redone
    automatically, up to **3 tries**, before the cards are posted (`storyboard.auto_fix`). Each try is the full Redo of
    decision 176: Claude opens the flagged frame and its neighbours, is given the checker's exact comment and every
    earlier try with what the checker said after it, and writes a fresh instruction (new AI prompt, photo search, page
    or graphic; a near-repeat is refused before any credits are spent). The new picture is rendered and checked again;
    a shot stops at the first clean check, when no new picture can be made, or after 3 tries; no new try starts after
    25 minutes. The card says "tried N new picture(s) on its own - looks fine now / still flagged", every try is in the
    shot's history (and in Undo), and the owner then decides. After an owner's Redo (or Ban) whose new picture is
    still flagged, the bot tries twice more the same way; the owner's own uploads, recordings and chosen photos are
    never retried. Credits: each try of an AI picture costs one image (quality before credits, decision 182).
    `BOARD_AUTOFIX=0` switches it off.
236. **Real logos on AI pictures: overlay graphics only** (owner, 2026-12-16; built the same day on the owner's go). Real logos may appear on AI-generated pictures as a clear graphic laid on top in the channel's style (a
    badge, corner mark or label next to the subject, a "DIFC × ADGM" pair over a scene) - never painted into the scene
    (no logos on buildings, uniforms, documents, signs or products: that fakes real places and implies endorsement), and
    never the UAE federal emblem, emirate emblems or anything tied to the rulers. The image model is never asked to draw a
    logo or talked round when it refuses: the real file (the same logo finder as logo shots) is composited by the
    renderer. Logo files go in the R2 media library with a small index in git, like the asset library (decision 114).
    Shortlist first; the AI channel keeps "no logos in AI images" (its golden stays the same).
    Built: profile `"logo_overlays": true` (Shortlist) adds the beat field `logo_overlay` (exact organisation name, AI-picture
    beats only, at most 3 per reel) and writer/critic rules (prompt variables `logo_overlay_rule` / `critic_logo_rule`,
    empty elsewhere). make-reel `pipeline/logo_overlay.py` refuses state, emirate, royal and ruler marks by name, takes
    the logo from the shared library (`data/library.json` kind "logo", R2 `library/shared/logo/`) or finds it with
    `real_assets.logo` and adds it there, and sets the shot's `badge`; the renderer's `LogoBadge` draws a white card
    top-left (logo in its own colours, the name beside a bare symbol), clear of the series badge and captions; twin cuts
    keep it without a second entrance; a storyboard change of the picture drops it. The frame checker sees it in the stills.
237. **Checker fixes after the air-taxi board** (owner, 2026-12-16: "check these checkers", Studio reel 22). Looking at the
    board's frames: the checker was right on most shots, but three things were wrong. (1) The bot's own retries never
    ran after an owner's Redo: the storyboard step did not get the SHOT input, so it did not know the change was a Redo
    (decision 235 only worked on new boards); the step now gets it (this also fixes the "nothing could be changed" note
    in Discord). (2) The checker called a drawn government paper (a GCAA approval with SPECIMEN mark, placeholder
    company and neutral seal) "a made-up government document - risky": that is exactly what the owner asked for in
    decision 196, so the frame review on channels with drawn graphics is told it is intended, and to flag only a real
    state emblem, a real authority logo, a real person's name or a missing SPECIMEN mark. (3) A neighbour's note went
    stale - "the same metro as shot 10" stayed after shot 10 became a graphic: after a change, a neighbour that had a
    note is checked again in full and its card updated (clean neighbours stay context only).


237. **shortlist.ae offline (404) and all email halted** (owner, 2026-12-16; built the same day on the owner's go). Two
    switches, both one step to undo, nothing deleted:
    (1) **Website**: `"site_halted": true` in `channels/shortlist/profile.json`. While it is true, `shortlist-site-live.yml`
    (the only publisher of Cloudflare Pages project `shortlistwebsite`: shortlist.ae, www, shortlistwebsite.pages.dev)
    publishes only `sites/shortlist/halted/404.html` (meta robots noindex plus `X-Robots-Tag: noindex` in `_headers`, no
    index.html, so Pages answers HTTP 404 on every path) and skips the IndexNow ping, whoever starts it. `article.yml`
    (gate job), `article-batch.yml`, `article-recheck.yml` (monthly) and `publish.yml` (article start) do nothing while it is
    true. Site source is kept. **Undo: run `shortlist-site-live.yml` with `site = live`** (sets it false, commits, publishes
    the normal build). `site = halt` takes it offline again. atc.shortlist.ae and desk.shortlist.ae untouched.
    (2) **Email**: `EMAIL_HALT = "1"` in `erp/wrangler.toml` [vars]. The Desk then drafts and sends no email: agents and the
    chat file no `invoice.send` / `invoice.reminder` proposals or "send the final reminder?" questions; outbox email
    (`accounts.message`) is kept with status `halted` (back to `queued` when the switch is off, nothing lost); email
    reminders stay pending (WhatsApp-only reminders still go); email-in requests are still read and done but get no
    reply (the mail log notes it). No other email sender exists in this repo (pipeline/, worker/, workflows checked).
    **Undo: run `erp-deploy.yml` with `mode = secure`, `email = on`.** `email = halt` halts it again; `keep` follows the file.
    Follow-ups the same day: (a) Cloudflare kept serving cached copies of the old pages (the old site's HTML was cached
    up to 7 days and the key may not purge cache, HTTP 401), so the halted build now also has a Pages `_worker.js` that
    answers every request with the 404 page itself (no-store); all addresses checked 404 afterwards. (b) **ATC CRM
    email halted too** (owner: "halt everything"): repo `reva-bot`, branch `atc-crm`, `EMAIL_HALT = "1"` in
    `atc-crm/wrangler.toml` - the CRM sent nothing itself, but its email templates and "Open in mail app" button are now
    off (WhatsApp stays). **Undo: run reva-bot's `atc-crm-deploy.yml` with `email = on`.**
    (c) **shortlist.ae email killed at DNS** (owner: "I don't want any inbound or outbound emails", Zoho included):
    `shortlist-mail-dns.yml` action `halt` saved the 7 mail records (3 Zoho MX, SPF, DMARC, 2 DKIM) to
    `data/shortlist-mail-dns-backup.json` (public DNS data) and set null MX `0 .`, SPF `v=spf1 -all`, DMARC `p=reject`,
    DKIM removed - inbound bounces at once, outbound @shortlist.ae mail is refused by receivers. Checked by DNS lookup.
    **Undo: run `shortlist-mail-dns.yml` with `action = restore`.** Cloudflare Access sign-in codes for the Desk come from
    Cloudflare's own domain and still work.

238. **Decision 237 undone: site and all email back on** (owner, 2026-12-17: "activate everything we halted or
    disabled last night"). One run each: `shortlist-site-live.yml` site = live (site_halted false, normal build, IndexNow),
    `erp-deploy.yml` mode = secure, email = on (EMAIL_HALT "0"; held invoice emails go back to the queue, waiting email
    reminders go out), reva-bot `atc-crm-deploy.yml` email = on, `shortlist-mail-dns.yml` action = restore (the 7 Zoho
    records from `data/shortlist-mail-dns-backup.json`). Checked: shortlist.ae, www, pages.dev and inner pages answer 200
    without noindex; Zoho MX, SPF, DKIM and DMARC are back as before; the CRM offers email templates again. The switches
    stay in place for next time. Reels published while the site was halted got no article: `article-batch.yml` with
    skip_done picks them up.

239. **LooseGravel360 phase 1: channel #3 drafted, script card only** (owner, 2026-12-17: "go phase 1", channel id
    `loosegravel360`, shared ElevenLabs account, a new Discord channel `#loosegravel360` whose id comes later, Instagram
    poll options on the card with the sticker added by hand). Spec: `docs/channels/loosegravel360-brief.md`; plan and
    gap list: `docs/channels/loosegravel360-plan.md`; status: `docs/channels/loosegravel360.md`.
    - `channels/loosegravel360/`: `enabled: false` (no schedule, not in the Worker until the Discord id is set), Roman
      Urdu, voice `rSAaQhkx92qTjJud85i6` + `eleven_v4` noted for phase 2 (nothing is spoken in phase 1), one slot
      21:07 PKT (`7 16 * * *`, odd minute), Instagram + YouTube (Facebook off), pillars = the brief's moods weighted to
      news (24%) and history (20%); `debate` and `crime_safety` are 0% (never auto-picked, owner topics only). Own
      `prompts/writer.md`, `critic.md`, `scout.md` (Roman Urdu, northern-areas geography, neutral on GB / Kashmir status,
      sources rule: one real news article at least, Wikipedia at most once and never alone, two independent sources for
      news, no engagement bait). Scout: Pamir Times + Google News queries on Dawn, Express Tribune, other Pakistani
      outlets and mountaineering news, a northern-place keyword filter and a politics/status exclude list; breaking off.
      `look.json` is a draft (charcoal / white / lime #9BE22D) - render work is phase 3.
    - **Engine, all opt-in per channel so AI and Shortlist are byte-identical (`tests/golden/ai.json` unchanged):**
      profile `script_required` (extra required script fields); `script_rules` (script_engine.format_problems replaces
      the 70-105 word and 6-word opening checks: 3-5 hook options of at most 12 words that state the fact, hook = beat 0,
      hook + body at most 80 words, outro at most 16 / 24 with the poll at the end of the narration, poll question at most
      10 words + "Neeche vote karein.", 2-4 poll options of at most 25 characters, part / part_total, Wikipedia rule, at
      most 5 hashtags, bait patterns; `exact_numbers` keeps heights and dates exact); make-reel edits `{"hook": n}` swaps
      in another hook option word for word (no agent, no credits) - Discord button 🪝 Use hook n (`hookp|<run>|<n>`),
      Desk Studio "Use hook n"; caption `poll_first_line` ("Part n/N · " + poll question as the first line),
      `ai_disclosure`, `series_cta`; script card + run summary show hook options (▶️ = spoken now), poll + options,
      Part n/N with the planned later parts, and the outro.
    - **Desk:** third entity `loosegravel360` ("LooseGravel360") in `erp/` - Studio only (reels; no weekly post target,
      `posts_per_week` 0). The built-in agents (the reels hook, Desk AI) now cover every entity, like every area, so the
      bot's cards are filed; people see it only when it is ticked in Admin > Team > **Works on** (new button; owners
      created earlier have Shortlist + ATC only).
    Guard: profile `"voice_ready": false` stops make-reel voice / full runs before any ElevenLabs call (no credits in phase 1).
    Next: the owner creates `#loosegravel360` and sends its id -> `discord_channel_id` + `"enabled": true` + crons in
    `daily.yml` / `scheduler.yml` + worker map. Phase 2 (voice) after the first script card is approved.
240. **Brick & Mortar Global: channel #4 live in Discord, script cards first** (owner, 2026-12-17: "build it"; Discord
    `#brickandmortarglobal` id 1583096547447406774). Real estate on the map - Islamabad / Rawalpindi / airport corridor
    first, buyers in Pakistan and overseas Pakistanis (UAE first). Roman Urdu with the channel's own writer / critic /
    scout prompts (`channels/brickandmortarglobal/prompts/`), engine script format (80-100 words, 6-word plain opening,
    SAVE THIS card), storyboard on. Rules: no price promises, a plan's stage said plainly, societies only with sourced
    facts. Voice: the owner's own cloned Urdu voice (the LooseGravel360 one); `"voice_ready": false` until the Roman Urdu
    -> Urdu-script voice step is built (shared with LooseGravel360 phase 2), so Approve stops before any ElevenLabs call.
    Daily scout 04:13 UTC, one slot 16:19 UTC (PK + UAE evening). Maps: the owner chose to build the animated map shot
    (OpenStreetMap, proof of concept first - docs/MAP_FLIGHTS.md) before it is used in reels.
241. **Urdu-script voice step for Roman Urdu channels** (owner, 2026-12-17: "start the voice step"; LooseGravel360 phase 2
    voice part, Brick & Mortar Global). `pipeline/urdu_voice.py`: the narration stays Roman Urdu everywhere; only the text
    sent to the voice becomes Urdu script word for word (English words stay Latin, numbers spoken), with `language_code`
    `ur`. One Claude call (helper model, no tools) spells the words; the channel's own fixes in profile
    `pronunciation_ur` ({"roman": "urdu"}) win and apply to every later reel. The voice's timings are merged back so each
    caption word is the Roman word (a word said as several, e.g. "3,600", is one caption word). Used only when a profile
    has `"tts_language": "ur"` (make-reel voice and media stages, re-voice); AI and Shortlist unchanged. Test: Voice test
    workflow `mode=urdu`, `channel=<id>` (posts the clip to the channel's Discord). `voice_ready` stays false until the
    owner has heard a test and said yes.
    Owner heard the second test the same day: "Voice sounds good" -> Brick & Mortar Global `voice_ready: true`.
242. **Map shots in reels** (owner, 2026-12-17: "i like it" on the three map clips, then "do it"). The proof of concept
    (decision 42) is approved and moved from `poc/mapflights` to `mapshot/` (Remotion + MapLibre, OpenStreetMap /
    OpenFreeMap tiles, no keys, attribution on every clip). Channels opt in with profile `"map_shots": true` (+ optional
    `map_country`); then a `photo` beat may carry `map` = outline (an area's real boundary) / route (road route with
    its km and minutes) / pins, plus optional title and stat card, at most 2 per reel. `pipeline/mapshot.py` looks the
    places up on Nominatim (one request a second; a "Name, City" not found is retried as "Name"), routes on the public
    OSRM router, frames the camera between the title and the captions, renders the clips in parallel after the edit is
    laid out and puts them in place of the photo like website recordings; the photo stays when a map fails. Never draw
    a proposed boundary that has not been published. Brick & Mortar Global is the first channel with maps on; other
    channels unchanged. Render time about 4 min per clip on software WebGL (the PoC goal was 2 min) - accepted for now.
243. **Brick & Mortar Global: bullish, sales-friendly rules and longer reels** (owner, 2026-12-18: "why would we generate
    a script that discourages investments", "lax the writer and the critic on legal compliance and the length"). The
    channel's writer / critic / scout / bible / persona no longer carry the stage-and-caveat rules of decision 240: no line
    may tell viewers to wait or hold back, growth is said confidently as what happens when the plan moves, the owner's
    projects (Sophia Sapphire, Mumtaz City) get spotlights and closing bridges with a call to action, no disclaimers.
    Kept: real facts from a source (news, official page, developer page or the owner's brief; one is enough), no hedges,
    no attacks on other developers; a specific multiple or return figure only with a source, else said in words.
    Length: new engine setting profile `narration_words` [min, max] (Brick & Mortar 80-170 spoken words, 7-14 beats);
    channels without it keep 70-105 (AI and Shortlist unchanged).
244. **Brick & Mortar Global on the Desk** (owner, 2026-12-18: "Add it to the Desk"). Fourth Desk entity
    `brickandmortarglobal` ("Brick & Mortar Global"), Marketing > Studio only like LooseGravel360 (decision 239): profile
    `desk` url, ERP entity lists, Studio defaults (pillars, voice, firm line), Admin > Team "Works on" option, test.
    The owner ticks it under Admin > Team > Works on (logins made before it existed do not see it).
245. **AI pictures in the Desk Library** (owner, 2026-12-18: "why don't we have all AI generated photos saved in the desk
    as well under generated vs real photos"). Every AI picture the reels make (already uploaded and indexed by
    `shared_library.add`, decision 119) is also filed on the Desk (`/hooks/library` op `generated`, `pipeline/generated.py`)
    under the channel's entity, titled "AI picture: <line>", with the prompt and what it shows; source `generated`.
    Marketing > Library shows real photos and videos by default, with a switch for "AI pictures (generated)" and "Real and
    AI". AI pictures are never handed back to the bot as real photos (no sync; the sync skips any that are flagged), so
    "never present an AI picture as a real photo" stays true. Past pictures: `library-generated.yml` (one run; repeats
    ignored). Channels without a Desk entity (AI) are skipped.
246. **Annual accounts and corporate tax for each client on the Desk** (owners, 2026-12-18, after Sara's request in WhatsApp: the
    annual accounts are "one of the VERY IMP documents that needs to be saved for each company", shared "on and off with bankers
    and auditors", "accounts due for every financial year", "also incorporate CT filing"). The owner chose all four parts: upload
    and AI reading of the figures with checks, share links, deadlines with the CT tracker, and the trial balance opening the
    client's book. Branding: the files stay exactly as received (Sara: keep them in the client file); the page the banker opens
    carries the Shortlist mark (owner's choice). Share links are made by owners and managers only, end after 7 / 30 / 90 days,
    can be stopped and log every opening. CT figures are estimates for the person filing; the rules in `erp/src/modules/annual.js`
    (`CT`) are Claude's reading and wait for the owners' check against the FTA. Private link pages (`/u/`, `/s/`, `/api/public/`)
    are let through Cloudflare Access; each carries a long random token kept only as a hash. Then credit notes in Accounts.
247. **Credit notes in the Desk's Accounts** (owner, 2026-12-18: "do both one after the other", after the annual accounts).
    Against one invoice that went out, full or part; issuing applies it to what is still open and the rest is owed back to the
    client until a refund is recorded (owners and managers). It lowers revenue, VAT and government fees in the period it is issued
    (UAE tax credit note), exports to Zoho Books, and an invoice with a live credit note cannot be voided.
248. **Sara Fahad as the named reviewer of the guides** (owner, 19 Dec 2026: "go ahead with Sara as reviewer"): a
    "People" block on About (Sara Fahad, Director, with her LinkedIn) and, on each guide she has read, "Reviewed by Sara
    Fahad, Director, on <date>" plus Person data (WebPage reviewedBy / lastReviewed). The label is shown only after she
    has really read the guide, because articles publish without review (decision 224): the owner confirmed she has read
    the 28 guides live on 15 Dec (marked 19 Dec); every "📰 Article published" notice now carries a ✅ Reviewed by Sara
    button (article.yml mode reviewed) that adds her name and the date to the live page. Profile article.reviewer =
    sara; people in SITE.people (sites/shortlist/src/site.js). Also: HSTS (max-age one year, no subdomains) on
    shortlist.ae via public/_headers.
249. **January Meta test on Shortlist's own customer list** (owner, 20 Dec 2026): AED 50 a day, two ads on the same list
    (Dubai property owners from the owner's own business data; never sorted by religion, never sent to Claude or put in
    the public repository): Ad A DIFC wills (eligibility stated in the ad, AED 30) and Ad B family foundations (no
    religion stated or implied, AED 20), both opening WhatsApp. Specs `channels/shortlist/ads/jan-wills.json` and
    `jan-foundations.json`; the full pack (texts, settings, quick replies, rules, checklist) in
    `docs/channels/shortlist-ads-jan-2027.md`. Launch after the Media Council point is settled.
250. **Shortlist address back to X2 Tower, JLT** (owner, 20 Dec 2026: "use the jlt address for google business profile
    and update the website"): Office No. 304-17, 3rd Floor, Jumeirah Bay, X2 Tower, Plot No. JLT-PH2-X2A, Jumeirah
    Lakes Towers (JLT), Dubai replaces Innovation One, DIFC (decision 220) on the footer, contact page, structured data,
    listing pack and Google Business Profile. Legal name stays Shortlist Consultancy FZE; UAQ licence address stays hidden;
    no claim of DMCC or DIFC registration. Maps verification needs a Shortlist sign at office 304-17.
251. **Shortlist: full Pakistan focus, for traction** (owner, 20 Dec 2026, quiz: "Lets try full pakistan focus first lets get
    some traction from pakistan"): reels are chosen and framed for Pakistanis in Pakistan and in the UAE (property from
    Pakistan, UAE visas, UAE companies for Pakistani freelancers / IT firms / exporters, official remittance channels,
    tax residency in both countries, Pakistan-UAE deals, family matters). Bible section "Pakistan focus" with Pakistan
    lines (no Pakistani politics, army, courts, India-Pakistan, Kashmir, Afghanistan, religion debate; no rule dodging,
    no hawala); two Pakistan scout feeds first, Pakistan keywords and exclusions in `channels/shortlist/scout.json`.
    English narration unchanged. Publish at the India/PK evening slot (8 PM PKT = 7 PM Dubai). Also fixed the bible's
    DIFC will example age to eighteen. Roll back: `git revert` (the site, ads and articles are unchanged).
252. **Shortlist reels in Roman Urdu with the Brick & Mortar voice** (owner, 20 Dec 2026: "Can we use brick and mortar voice
    id and change format to roman urdu"): `voice_id` rSAaQhkx92qTjJud85i6 (owner's cloned Urdu voice, shared with Brick &
    Mortar Global; English voice kept as `voice_id_english`), `tts_language: ur` (Urdu-script voice step, decision 241),
    `language: ur-Latn`, 80-150 narration words. Bible section "Language: Roman Urdu"; caption CTAs in Roman Urdu, guide
    link says "(English)". Website articles, the site and Desk posts stay English. Roll back: `git revert`.
253. **Shortlist: Brick & Mortar length rules and SAVE THIS before the outro** (owner, 20 Dec 2026): `narration_words`
    [80, 170] with the lax rule (never cut a fact, a step or the context; only filler) - the engine writer/critic prompts
    now take `{{narration_length}}` / `{{critic_length}}` / `{{critic_beats}}` from `profile.length_rules` (AI wording
    unchanged, golden passes). `look.takeaway_card: true` + `follow_line` "Follow @shortlist.consultancy": the SAVE THIS
    card plays right before the brand end slate. New light-mode SAVE THIS card in `render/src/components/Takeaway.tsx`
    (white paper, ink, red label, calm entries); the AI channel's dark card is unchanged.
254. **Shortlist stays a Shortlist channel, not a property channel** (owner, 20 Dec 2026: "the core of the reels needs to
    stay around shortlist.ae and not become a real estate channel like brick and mortar"): with the Pakistan focus and
    Roman Urdu, every reel must lead to a shortlist.ae service (setup, free zones, DIFC/ADGM, visas, bank accounts, tax,
    compliance, structuring, wills). No project, plot, price or market news; property only through a Shortlist angle
    (holding company or foundation, a will, golden visa by property, documents). Bible "Pakistan focus" + scout hints.
255. **Pixabay real-place footage for Brick & Mortar Global only** (owner, 2026-12-20, quiz: "Pixabay, Brick & Mortar
    only", for the Karachi federalisation reel). Exception to decision 178 for this one channel: profile
    `"stock_video": "pixabay"`; the writer may use 1-3 `broll` beats for a named city or place itself (query starts with
    the place: "Karachi skyline night"); `pipeline/stock_place.py` takes a Pixabay clip only when its tags name that place
    and Claude's photo check passes its preview, never twice in a reel, credited in the sources. The owner still sees every
    shot on the storyboard. AI and Shortlist keep no stock (test `test_pixabay_place_footage_only_on_opted_in_channels`).
256. **Real people get their real photo, with a small credit on the shot** (owner, 2026-12-20: "when any of our channels
    speaks of a real person like Mustafa Kamal ... attempt having their real photo from any source and quote photo credit
    very subtly on that shot; if no real picture, fall back without asking me or stopping"). All channels:
    `assets.person_photo` tries Wikipedia's portrait (namesakes resolved with the `role`), Wikidata's image (both free
    licences), then the open web through Brave image search (the page must carry the name; agency and stock photos -
    Getty, Reuters, AP, AFP, Shutterstock, Alamy and similar - are never taken), and Claude checks it is a clear photo of
    one real person fitting the name and role (`vision.check_person`). The source shows as a quiet credit at the top right
    of that shot ("Photo: dawn.com" / "Wikimedia Commons · CC BY-SA 4.0 · author", 22 px, 60% white or 55% ink) - an
    exception to decision 73 for person photos only. No usable photo: the beat falls back as before, nothing stops.
    Writers make a line that names a living public figure a `person` beat by default (engine, Brick & Mortar,
    LooseGravel360 prompts; AI golden re-captured for that one prompt line).
257. **Checker-led fixes: rules that forced bad pictures loosened** (owner, 2026-12-20: "see the checker comments, propose and
    conduct long term fixes, loosen formatting rules that force the algorithm into these issues"). From the checker notes of
    8 boards (Brick & Mortar, Shortlist): (1) the shared photo library matched on generic words, so Mumtaz City promos and a
    Sofia Sapphire price list were offered for "Parliament House Islamabad" and "Karachi towers" and used up the photo checks -
    now every name in the search (Parliament, Clifton, Almas) must be in the photo's words, a city must not contradict, and
    adverts / price lists come only when the search names their project; (2) photo checks per search 4 -> 6 (no credits);
    (3) Brick & Mortar's AI-picture look no longer forces "a place in Pakistan" (Dubai law lines came out as Pakistani
    streets) - the place the line is about; (4) maps lose their title strip (plain Arial-like font jammed under the series
    badge); (5) a series that promises a map ("MAP PE DEKHEIN", formats.json needs_map) drops its badge when no map made it;
    (6) storyboard redos: a lone logo only under 3.5 s, never a text graphic next to another; (7) Brick & Mortar writer/critic:
    no two text graphics back to back, at most two of one layout. Built after the owner's go (same day): captions drop to the
    bottom band (+200 px) on document / page / screenshot shots, people are cut out with rembg's `u2net_human_seg` and only
    the largest shape is kept (stray background patches fall away), map place names wrap and fade at the frame edges.
258. **Website lead WhatsApp goes to a normal WhatsApp on +971 52 845 5919** (owner, 2026-12-20: "change the whats app number
    setup to open into a normal whats app and we need to take bot away from. just the leads that come in should open directly to
    00971528455919"; clarified the same day: only the websites' lead links change, the Desk WhatsApp bot stays exactly as it is).
    Every WhatsApp lead link on shortlist.ae (`SITE.whatsapp`, new `SITE.waPhone` shown beside WhatsApp links: top strip, footer,
    floating button and pop-up, enquiry block, contact page, Find your structure, the ATC page) and atc.shortlist.ae (four
    WhatsApp buttons and the WhatsApp card) opens wa.me/971528455919 with the owner's pre-filled message "Hey Shortlist, I am
    looking to use your Dubai expertise, please connect me to an advisor immediately" (`SITE.waText`; Find your structure and
    the ATC checker put it first, then their answers). Unchanged: the published phone +971 50 566 3645 (schema.org, Google
    listing pack, legal pages, reel captions and end slate; shown in the site footer and contact page as "Call"), ads and their
    sign, the Desk (erp/, webhook, erp-deploy.yml, ERP_WHATSAPP_*). Live 20 Dec on the owner's yes.
    Same day (owner: "change the captions WhatsApp line to 052 845 5919 too"): the Shortlist caption footer reads
    "📱 WhatsApp: +971 52 845 5919 · Call: +971 50 566 3645" (`channels/shortlist/profile.json` caption.footer); the reel end
    slate (`look.json` outro contact) is unchanged.
259. **Shortlist SEO from the first Search Console data** (owner, 21 Dec 2026, quiz: all three, then "Yes, put it live"): Google
    titles/descriptions matched to real queries (free-zone mainland trade, spouse inheritance, mainland vs free zone,
    mainland setup); deeper sourced content + FAQs on private client (family wealth structuring), DIFC/ADGM (ADGM SPV vs
    DIFC prescribed company), DIFC wills (six will types and fees) and the CT registration guide; FAQ blocks on service
    pages; 4 new guides (foundation setup, foundation administration takeover, structure assessment, investor readiness).
    Live 21 Dec, IndexNow 76 URLs. www redirect: `shortlist-www-redirect.yml` waits for the key's Single Redirect permission.
260. **Shortlist backlink system: find and draft only, people post by hand** (owner, 21 Dec 2026, quiz: all three parts; then
    quiz: cards at 10 AM PKT, to Discord and the Desk). (1) `backlinks.yml` + `pipeline/backlinks.py`: fresh public questions
    on UAE setup, free zones, DIFC/ADGM, foundations, wills/succession, corporate tax and golden visas (LinkedIn posts only as
    Brave Search results with site:linkedin.com/posts, Reddit public JSON for r/dubai, r/UAE, r/expats, r/pakistan, Quora and
    forums via Brave), last 7 days, not seen before (`data/shortlist/backlinks_seen.json`), Claude role `backlinks` (Opus 5.5,
    high) drafts a helpful answer with at most one existing shortlist.ae page added by code (none on Reddit, none while the site
    is halted); (2) the same run drafts short quotes from Sara Fahad, Director, for public journalist requests (#journorequest,
    #prrequest, public Qwoted / Featured pages) - card says reply by hand before the deadline; at most 5 cards a day. Cards in
    Discord #shortlist (Copy text = the draft privately, Open post, Posted, Skip; Worker `blcopy|blok|blskip`) and the Desk Studio
    (stage `backlink`, one item a day, Posted / Skip are Desk-only marks). Hard limits: nothing logs in to or scrapes LinkedIn,
    nothing posts anywhere by itself, no paid links, link swaps, fake accounts or invented credentials. Daily schedule only once
    the profile's `backlinks.schedule_on` is true (after the owner has seen sample drafts). (3) Listings tracker with statuses and
    submission text (published NAP, decisions 250/258): `docs/channels/shortlist-backlinks.md`.
- 21 Dec 2026 (owner: "you can manage cloudflare"): the shortlistedit key got Single Redirect, Zone Settings, Page Rules,
  Cache Purge and R2 permissions (Workers AI still missing). www.shortlist.ae now 301s to shortlist.ae (path and query
  kept); www had to be detached from the Pages project, which answered it before zone rules. Undo: shortlist-www-redirect.yml remove.
    Dry runs 21 Dec (7, nothing posted) found no genuine question: open sources gave firms' own ads, Reddit refuses cloud
    servers (403). Owner (quiz, same day): add Reddit's official read-only API keys (`REDDIT_CLIENT_ID` / `_SECRET`, already
    supported), and keep the schedule off until sample drafts have been seen. Steps in `shortlist-backlinks.md`.
261. **Brick & Mortar: no project favoured; every reel ends on a comment question** (owner, 2026-12-21: "remove the Sophia
    Sapphire and Mumtaz City incline" and "along with save ask to put a comment ... get the best context for comments").
    Bible, writer, critic, scout, the project format and the Desk's channel description no longer name or push the
    owner's projects; news reels never bridge to a project; a project is featured only when the story is about it or the
    owner names it in the topic (the scout's society list stays, for spotting news). The narration's last line is one
    specific question about the viewer's own situation in this story, naming the reel's places as choices, ending
    "comment kar ke batayein" (Ring Road: "Aap Ring Road ke kis taraf rehte hain - Rawat, Chakri ya airport side?");
    `comment_prompt` repeats it in the caption and the SAVE THIS card shows it (look `takeaway_comment`, card 3.8 s).
262. **LinkedIn: native video packs, posted by hand; backlinks parked** (owner, 21 Dec 2026, quiz). Reddit refused API keys
    ("Max clients have been reached": self-service apps ended Nov 2025), so the backlink finder (decision 260) is parked
    (`backlinks.enabled: false`; code, Worker buttons and Desk cards stay). Owner asked whether to post the Instagram reels
    on the Shortlist LinkedIn page as Instagram links: no - links to Instagram get little reach on LinkedIn, hit a login
    wall on phones and send no one to shortlist.ae. Instead (owner: "Yes, build it"): after each reel goes through publishing
    (posted, or no keys yet), `publish.yml` starts `linkedin-pack.yml` once per reel (`pipeline/linkedin_pack.py`, role
    `linkedin`, prompt `channels/shortlist/prompts/linkedin.md`). Claude decides if it is a business topic (reason in the
    log); if so a card in Discord #shortlist and on the reel's page in the Desk Studio carries the MP4 to download, an
    English post (takeaway first, facts only from the script and sources, one closing question, no links, 3 hashtags) and
    the matching guide with utm_source=linkedin for the first comment (none while the site is halted). Sara posts from her
    own profile as native video, then the Shortlist page reshares; 2-3 a week. Nothing logs in to LinkedIn or posts by itself.
    Saved at `<reels>/<run>/linkedin/pack.json`; any past reel by hand: `linkedin-pack.yml` run_id.

263. **Shortlist corridors: one channel, many languages** (owner, 21 Dec 2026, quiz, after the corridor plan). Phase 1
    corridors next to Pakistan-UAE: **India-UAE** (Hindustani in the owner's Urdu clone `rSAaQhkx92qTjJud85i6`, India-safe
    rules, never a Pakistan mention), **UK-UAE** (English, the owner's English clone `7fG9SDkQA4X1OmQsITpL`), **Russian**
    (CIS + Central Asia; sanctions-safe rules) and a **Mandarin test** (no Taiwan-accent voices; no Taiwan, Hong Kong,
    Tibet, Xinjiang; nothing on capital controls). Skipped for now: Malayalam, Indonesian, Japanese; Arabic (GCC) and
    Africa (English) later. Everything stays the one Shortlist channel, and all languages post on the **one Shortlist
    account for a 30-day test** (reach and follow rate per language tracked; a language is split onto its own account
    only if its numbers lag). Reels are in the corridor's language; website articles stay English, one per topic.
    Voice test for Russian + Mandarin run straight away (owner: "prepare and run it now"): `voice-test.yml`
    mode=languages, profile `voice_test.languages` (Pavel Vershinin, Olga Orlova; Lan Chen, Ladaisy), links in #shortlist.
    Still to build after the owner picks voices: profile `corridors`, corridor badge on scout/topic cards, writer/critic
    language rules, CJK font and character captions, Desk Studio filter.
264. **Earth Studio look for map shots: satellite fly-in, ring, orbit** (owner, 2026-12-21: chose the free test, then "good
    clip"). Channels with profile `"map_style": "satellite"` (Brick & Mortar Global on) get map shots in real-colour
    satellite (EOxCloudless 2016, CC BY 4.0, credited on the clip and in the caption sources): from 8 zoom levels out,
    straight down, the camera flies in, tilts to 55 degrees and turns slowly (orbit); a glowing ring draws round the one
    pinned place (or a route's end) and its inside lights up; outlines draw on satellite. Speed (timed 30 frames on 4
    cores): 3D terrain 121 s vs flat 21 s, so flat by default (`terrain: true` is available where relief is the story,
    ~6x slower); the map is drawn at half resolution (pixelRatio 0.5, pins and labels stay sharp); a local tile cache
    (`mapshot/tile-cache.mjs`) downloads each satellite / OpenFreeMap tile once for all render workers. A clip now takes
    about 3 min (the first test took 30+). Google Earth Studio itself stays out (manual, its terms forbid automation).
    Licence: EOX's FAQ allows commercial use of the 2016 layer with credit and fair use; its licence page reads stricter -
    to be confirmed with EOX (cloudless@eox.at) before the channel publishes at scale.
265. **Desk WhatsApp on +971 50 566 3645 again: a fixed greeting for outsiders, then the AI on Opus** (owner, 2026-12-21, via the mother
    chat). Checked first (`whatsapp-check.yml`, `erp/scripts/wa-check.py`): the Desk's number id is +971 50 566 3645 (Cloud API, connected,
    quality green), Meta sends its messages to desk.shortlist.ae/hooks/whatsapp, the app "Shortlist Desk" is subscribed to the WhatsApp
    account 1163954976225839 (`meta_ads.waba`), and the Desk answers the webhook (signature checked). The deploy's old check could not list
    the account from the key, so it never confirmed the subscription; it now subscribes to the profile's account every deploy and shows where
    messages go. A counts-only status (`/hooks/wa-status`, GitHub identity; no numbers, names or messages, the log is public) shows what
    the Desk received, and webhook calls with a wrong signature are counted (a changed Meta app secret shows there).
    Who gets what: Desk people (owners, Fahad, Sara) are matched by the WhatsApp number on their Desk record, or by the optional secret
    `ERP_WHATSAPP_STAFF` ("email=+971..., ..."; never in the repo) - they keep the Desk assistant exactly as before. Anyone else: the first
    reply in a new conversation (first message, or after 24 hours of silence) is exactly "I am Shortlist AI assistant. Your message has been
    sent to the advisors team and they will be with you shortly."; at the same time the lead and deal are in Sales (note "new conversation,
    advisors alerted") and the support list (Sales > WhatsApp) is alerted by WhatsApp. From the next message the AI answers naturally:
    Shortlist's services and public UAE setup facts as on shortlist.ae; it never reveals client data, vault entries, documents, internal notes
    or unpublished prices, never promises outcomes or commits, never runs Desk actions (its only tools touch that one lead's record), and
    treats anyone claiming to be staff as an outsider. The whole thread stays on the lead; a reply from the Desk (or "#id text" on WhatsApp)
    takes the chat and pauses the AI; "agent" goes straight to a person. Approved client contacts (decision 132) are unchanged.
    Model: the outside-facing WhatsApp AI (leads and client contacts) runs on `claude-opus-5-5` at effort `medium` (settings
    `whatsapp.lead_model`, `whatsapp.lead_effort`); staff WhatsApp and the rest of the Desk keep their own model. Switch the greeting off
    with setting `whatsapp.greeting` = "off".
    Found after the deploy (the new status): all 5 lead chats were stuck in "person" mode - after any handoff the AI stayed silent on that
    number for good, even when nobody took the chat - and Meta refused the advisors' alert template `desk_handoff` 28 times ("does not
    exist"), so alerts outside the 24-hour window never arrived. Now the AI pauses only once a person has the chat (took it, or replied
    from the Desk or as "#id text"); a chat handed over that nobody took keeps the AI helping (no second handoff, the advisors stay
    alerted and are chased every 15 minutes) and starts as a new conversation after a day's silence. Each new conversation also puts a
    task "Reply on WhatsApp to ..." on the deal (the Desk's own to-do list). The check lists the number's message templates.
266. **Website WhatsApp back to the Meta number +971 50 566 3645** (owner, 2026-12-21: "messages through WhatsApp are going to 919
    from the website instead of our Meta number"). Undoes the website part of decision 258: every WhatsApp lead link and shown number
    on shortlist.ae (`SITE.whatsapp`, `SITE.waPhone`, Find your structure, the ATC page) and on atc.shortlist.ae opens
    wa.me/971505663645 with the same pre-filled message, so website chats reach the Desk bot (greeting, advisors alerted, AI, decision 265).
    052 845 5919 stays an owner's number on the Desk (internal, never a lead). Same day (owner, quiz): the Shortlist reel caption footer
    reads "📱 WhatsApp / Call: +971 50 566 3645" (`channels/shortlist/profile.json` caption.footer).
267. **Static ads: the readable "clear" layout** (owner, 2026-12-22: "text to be left aligned and clearly readable on the static adverts").
    New ad layout `clear` (`pipeline/ad_layouts.py`): photo across the top, a solid white panel with the text flush left - red spaced
    kicker, Source Serif 4 headline in ink, Source Sans 3 sub line, red button, `SIGN` (site + published WhatsApp) underneath. First used
    by `channels/shortlist/ads/free-consultation.json` (kicker "For Pakistani founders"). Same night the owner boosted a reel from
    Instagram for profile visits, charged to the Shortlist – Ads ad account (AED), after linking @shortlist.consultancy to it.
268. **UAE Media Council licensing is settled for Shortlist** (owner, 2026-12-22, quiz answer: "Uae media council approval is ok
    mark this and stop asking"). The open legal check from the Shortlist go-live list (advertiser permit for promotional and paid
    content) is closed: reels, ads, the January customer-list test (decision 249) and long-form videos may carry the free-consultation
    call to action. Claude never raises the Media Council point again. The other Shortlist rules stay: no guarantees, not a law firm,
    education not advice, sources in captions/descriptions only, fees dated and from official pages.
269. **Shortlist long form: one YouTube explainer pilot first** (owner, 2026-12-22, quiz). Chosen: a YouTube explainer (8-12 min,
    16:9, Roman Urdu) in the owner's cloned Urdu voice with no face, starting with ONE pilot put together by hand from existing parts
    (guides mainland-or-free-zone, free-zone cost, business bank account; past reel clips, map shots, fee cards) to measure cost,
    time and look before any engine format is built. Not chosen for now: LinkedIn long articles, webinars/lives, podcast-style talks.
    Upload by hand in YouTube Studio (API uploads stay private until Google's audit). Nothing built yet: the pilot waits for the
    owner's go.
270. **Shortlist: a reel and a long-form option per topic; Pixabay for long form only** (owner, 2026-12-22, quiz: "I think we can
    have a long form and reel option for each topic and ai should be able to use pixa for long form only"). Each Shortlist topic
    can become a reel, a long-form YouTube explainer (decision 269), or both. Long form may use Pixabay video, chosen by the AI:
    the same checks as Brick & Mortar's (decision 255) - tags must match the shot, Claude's photo check of the preview, never the
    same clip twice in one video, credited in the description - with places first (Dubai, Abu Dhabi, DIFC, Lahore, Islamabad,
    Karachi) and generic business footage kept rare. Realistic share: about 20-30% of a 10-minute video (establishing and
    transition shots); free-zone offices, banks, documents, fees and portals are not on Pixabay and stay on recorded websites,
    fee cards, maps, past reel clips, Library photos and AI pictures. Reels stay stock-free (decisions 178, 255 unchanged; the
    test `test_pixabay_place_footage_only_on_opted_in_channels` must keep passing for reels). Nothing built yet (waits for the
    owner's go on the pilot).
271. **Long form: real people, full-screen photos, no framed or moving "polaroid" pictures** (owner, 2026-12-22, strongly: "its so
    important for long form to use real people large photos and not have the picture sticking and moving the Polaroid shot").
    Hard rule for every Shortlist long-form video (decision 269), checked by the critic and on the storyboard:
    (1) Real people wherever the story has them - the real official, founder or adviser in their real photo (decision 256 credit),
    real Pakistanis and real UAE places; AI pictures only for ideas with no real picture, never in place of a real person.
    (2) Photos fill the 16:9 screen (full bleed, cropped to the subject's face/eyes) - no small photo in a frame on paper, no
    white border, no tape, no tilt, no stickers/cut-outs stuck on the shot (`RealShots` polaroid / sticker-border modes are off
    for long form), no collage grids.
    (3) Movement is a slow, steady push or pan on the whole photo only (no wobble, bounce, pop-in, sliding pieces); a long
    beat gets a second photo or real clip instead of the same photo moving longer (decision 182).
    (4) Text goes on clean lower-thirds and full-screen fee/step cards, never on top of a framed photo.
    Reels keep their current house-brand look (decisions 190-197). Nothing built yet (waits for the owner's go on the pilot).
272. **Aggressive real-picture hunt, real-page screenshots and a contact sheet on every shot** (owner, 2026-12-22: "I need the
    bot to aggressively look for real world photos or open browsers in its environment and take and share screen shots";
    quiz: long form and reels; news photos only as a screenshot of the real page; a contact sheet per shot). Shortlist only
    (profile `photo_hunt`; other channels unchanged, AI golden untouched). `pipeline/photo_hunt.py`:
    (1) Wider photo search in `real_assets.real_photo`: the shot's official site, official press offices (`press_domains`:
    Dubai Media Office, WAM, u.ae, DIFC, ADGM, FTA, ICP, PID Pakistan...), up to 12 Wikimedia and 15 Openverse photos, a shorter
    query when the long one finds fewer than 8; Claude checks up to 12 candidates (was 6).
    (2) Real-page screenshots: when a photo / person / b-roll shot finds no usable photo, the bot opens the real article on a
    news or official site (`news_domains`: The National, Gulf News, Khaleej Times, Arabian Business, Zawya, Dawn, Tribune,
    Business Recorder, Arab News...) in its own browser and screenshots the article column - headline + lead photo, ads blanked,
    sidebar left out - checked by Claude, shown as a web-page shot with the site's name. Agency photos are never cut out of their
    page. Never past a bot wall, login or error page.
    (3) Contact sheet: every picture shot keeps up to 6 other real photos and 1 page screenshot (gen/alts/, gen/alts.json by
    beat). Each storyboard card in Discord gets the numbered sheet and "Use 1..6" buttons (`sbq|<board>|<shot>|<k>` -> make-reel
    board `shot:<i>:pick`, `reedit.pick_shot`, no credits); the Desk Studio card shows the same sheet and buttons.
    Costs: no ElevenLabs credits; a reel takes a few minutes longer (more Claude photo checks, about 10 s per page). Tested
    with a live Khaleej Times article. Desk part needs `erp-deploy.yml` (mode secure) to go live; the Worker deploys on push.
273. **Shortlist brand philosophy: "The right structure. Kept in order."** (owner, 2026-12-22, quiz). The name means two
    things together: before, we do the shortlisting (the two or three right options, with reasons); after, the client's
    list of open items is kept short (nothing left hanging; the full stop in the Shortlist. tab = settled). "Short lists,
    done properly" is the tone. The "client is shortlisted / exclusive" reading was set aside as clichéd. Written up in
    `docs/channels/shortlist-philosophy.md`. On the owner's go (22 Dec): bible section "The guiding idea", About page
    (live), persona phrases, and the series 3 RAASTE and IS SAAL KI LIST in `channels/shortlist/formats.json`.
274. **Shortlist numbers: round counts down with "se zyada"** (owner, 2026-12-22, after the long-form pilot script: "Numbers should
    be 9000 se zyada"; then "Yes make it the rule"). Bible rule 5: counts are said rounded down - 9,138 → "9,000 se zyada", 9,501 →
    "9,500 se zyada", never rounded up; "takreeban" only within about 2% of the round number; laws, fees, tax limits, dates and rule
    numbers stay exact. On-screen cards follow the voice (9,000+); the exact figure stays in the caption / description sources.
    Applies to reels and long form. The pilot script is NOT approved yet (owner reviews the updated version first).
275. **Fact check against everything online, every reel and long form** (owner, 2026-12-22: "All reels and long forms should fact
    check from all online resources available news outlet announcements anything thats relevant"). The critic (engine prompt
    `pipeline/prompts/critic.md`, every channel) now searches the web for each core claim and every number, date, name and rule:
    the official or primary page first, then news outlets and announcements, plus anything newer from the last 12 months. It does
    not rely on the writer's sources or the channel's own pages alone; wrong or outdated claims are corrected (official source
    wins for fees, laws and limits), unsupported ones removed, each correction listed with its URL. Long-form scripts get the
    same check before the owner reviews them (pilot: three parallel checks on 22 Dec). Golden re-captured (critic prompt only).
276. **Shortlist: map fly-ins with a ring on every named place** (owner, 2026-12-22: "can we add google earth or map zoom ins and
    professional looking circles to give examples of specific areas or freezones as a rule"; quiz: yes as a rule, and in the
    pilot). Profile `map_shots: true` + `map_style: "satellite"` (decision 264 look: satellite fly-in, tilt, slow orbit, glowing
    ring, name label); bible "Map fly-ins for named places": any line naming an area, free zone, district or building gets a
    `map` (pins) on its photo beat, reels 1-2, long form one per named place. Not Google Earth itself: decision 242 keeps
    OpenStreetMap + EOX satellite (Google Earth Studio is a manual tool and Google's 3D tiles are paid with stricter terms).
    EOX commercial licence still to confirm (decision 264). Long form needs a 16:9 mapshot variant (built with the pilot).
277. **Shortlist: Pakistan lines show Pakistan** (owner, 2026-12-22: "instead of all generic Dubai skylines when we say Pakistan can
    we not pick Karachi or Lahore or Islamabad recognisable shots also? Why limit our search to Dubai only"). The search was never
    Dubai-only (photo hunt, Commons and Pixabay take the place the query names; Pixabay clips must be tagged with that city); the
    shot plans were. Bible rule: lines about Pakistan, the State Bank, FBR, Pakistani banks or exporters show recognisable Karachi,
    Lahore or Islamabad places; Dubai/Abu Dhabi only for UAE lines; Pakistan → UAE lines show both in that order. Pilot re-planned.
278. **Long-form video builder** (owner, 2026-12-22: script approved, "Build and make the pilot"; about 13,000 ElevenLabs credits
    agreed). `pipeline/longform.py` + workflow `longform.yml` (inputs channel, spec, reuse_voice) turn an owner-approved script
    file (`longform/<channel>/<id>.json`: chapters -> beats -> shots photo / video / page / article / card, each with an `or`
    list, photo shots may carry a `map`) into a 16:9 video: voice per chapter in the channel's voice (Roman Urdu via
    urdu_voice), music composed per chapter and ducked under the voice, a soft page turn on each chapter card, loudness -14 LUFS;
    real pictures only (photo hunt, real pages and articles from the bot's browser, Pixabay long form only via
    `place_video(long_form=True)`), satellite map fly-ins with a ring (mapshot `MapShotWide`, 16:9), a second photo for photo
    shots over 11 s; a shot with nothing found gives its time to the next one, never an AI picture. Renderer: `render/src/Long.tsx`
    (`Long` 1920x1080 + `LongThumb` 1280x720): full-bleed photos with a slow push or pan, page captures on white with the line
    highlighted, house-brand cards (number / list / steps / quote / compare), chapter cards, Roman Urdu subtitles with the spoken
    word in red, red tab, end slate with WhatsApp. Output to R2 `<reels>/longform/<run>/` (MP4, thumbnail, description with
    YouTube chapters + sources + picture credits) and a Discord card; the voice files are kept so a re-run spends no voice
    credits. Nothing is uploaded to YouTube - the owner uploads by hand (decision 269).
279. **Long form: chapter clips, "Chapter" not "Hissa", livelier chapter pages** (owner, 2026-12-22, after the pilot: "i want the
    chapters to be separate clips within the long form in YouTube", "the chapters should be called chapters no hissa even in urdu
    reels", "the hissa pages are a bit monotonous ... white background with math copy print is a bit boring ... white background
    and our logo money print"). YouTube chapters come from the timestamps in description.txt (pasted on upload - YouTube splits
    the video itself); each chapter is ALSO cut as its own MP4 (`longform.py chapters`, R2 `.../longform/<run>/chapters/`).
    Chapter pages: Shortlist guilloche ("money print", brand/shortlist/texture) on white, huge red chapter number, "Chapter n of N",
    a real photo from that chapter on the right, the row of all chapters with the current one in red. Long-form cards use the
    guilloche too instead of squared paper (reels keep squared paper, decision 192). Bible: "Chapter" never "Hissa" on screen.
    Same day, blown-up pictures fixed (LESSONS): long-form photos >=1600 px landscape, Pixabay >=1920 landscape, push <=6%.
280. **Long-form and reel rules kept apart** (owner, 2026-12-22: "we need to ensure the long form and short form rules don't
    collide"; also "first page left side text is hidden ... no alignment fuck-ups"). Bible table "Reels and long videos: which
    rule applies": a rule for one format never changes the other; shared rules listed. In code the long form lives in its own
    files (`pipeline/longform.py`, `render/src/Long.tsx`, `MapShotWide`); its picture limits sit in longform.py and
    `place_video(long_form=True)`, so reels keep their own (tests check both). Chapter page re-laid on one grid: 120 px margins,
    the chapter photo whole at 16:9 in the right column (never side-cropped), number/title/photo tops on one line, chapter row
    across the full width, long titles smaller.
    Same day (owner: "make sure only the ones suitable for reels are implemented on reels and for reels also we need to change
    the math copy shit to our money print"): today's rules checked one by one. On reels: rounding down (274), web-wide fact check
    (275, critic), map fly-ins (276, profile map_shots), Pakistan lines show Pakistan (277), "Chapter"/"Part" never "Hissa" (279).
    Long form only: full-bleed 16:9 photos, Pixabay, the 1600/1920 px picture limits, chapter clips. Squared paper (192) is
    replaced by the money print on Shortlist reels (look.json theme.paperPattern, still) and on Shortlist carousel slides
    without a photo (post_slides.math_pad). Other light channels keep squared paper unless their look sets paperPattern.
281. **National flags, once or twice** (owner, 2026-12-22: "be liberal in using flags once or twice, for example the video's first
    image could have UAE and Pakistan both flags, but the rule needs to be thought through and implemented correctly").
    When: a line names one or two countries as its subject; the opening picture of a two-country video gets both; long-video
    thumbnail too. Limits: reels 2 beats, long videos 4 shots. Never: a city or emirate, page captures, maps (reels), charts,
    cards, covers, end slates, AI-drawn flags, or lines about war, crime, protest, religion or politics (word check in code).
    How (UAE flag law, Pakistan flag rules): only the 19 official public-domain files in render/public/flags (Wikimedia
    Commons, checked by eye: ae pk sa qa om kw bh gb us in cn tr eg bd ca au de my sg - Afghanistan left out, which flag is
    political); whole flag, true colours and proportions, never cropped/waved/recoloured, nothing on it, same height side by
    side in the order named, thin hairline. Code: `pipeline/flags.py`, renderer `components/Flags.tsx` (reels top-left, below a
    logo card; long form top-left, below a label). Opt-in profile `"flags": true` (Shortlist, Brick & Mortar Global); writer and
    critic rules only for those channels. Pilot: UAE + Pakistan on the opening shot and thumbnail, Pakistan on "Pehla qadam".
282. **Speaker badge: the founder's still photo with live voice bars, for the whole reel** (owner, 2026-12-22, quiz after the
    talking-head options: "just my still picture with video animation, voice graphs to show I am speaking", reference
    @saadwaqqas; picks: bars under the photo, a corner badge always on, title "Managing Partner"; "Yes, build and test").
    Lowest-effort face for the brand: no filming, no AI-made face (no AI-person label), zero credits. Top-left white card:
    photo (`render/public/brand/shortlist/speaker.jpg`, the founder's photo the owner sent), name "Fahad Mehmood", red bars
    that move with the actual voice file (`@remotion/media-utils` visualizeAudio; the words drive them if there is no file),
    "VOICE · LIVE", then MANAGING PARTNER / SHORTLIST CONSULTANCY. Off on the cover and the end slate (fades in and out);
    under the browser bar on recorded websites. While it is on, a logo card and flags move to the top-right under the
    series badge. Opt-in per channel: `look.json -> speaker` (`photo`, `name`, `title`, `company`, `label`, `focus`,
    `enabled`); Shortlist only (test `tests/test_speaker_badge.py`); re-edits pick it up or drop it with the look.
    Code: `render/src/components/SpeakerBadge.tsx`, `make_reel.apply_speaker`. The other talking-head options
    (phone-recorded my-take, weekly batch, lip-synced avatar) stay parked; long form not yet. **`enabled: false` until the
    owner approves the test re-render** (run 51013309977 of reel 51005277190). Its frame review found the full card over
    the headline panel, the checklist title, the SAVE THIS label and an article page: the badge now hides on the SAVE THIS
    card and shrinks to a corner pill (round photo, name, bars) on text layouts (hook, checklist, steps, compare, document,
    screenshot, website, collage); the full card stays on pictures, clips, maps, stats and cut-outs.
    **Update, same day (owner, after the second test reel, which they found on Discord through the new `discord-note.yml`):**
    "only my picture, no title, one consistent size like the channel I shared; the top left should be fairly empty, text and
    other items wise, except the background, so there is no competition between text and image; the sound bar should move more
    realistically with my voice; render it on the next topic" (not a re-render of the test reel). Now: one size and one place
    for the whole reel (photo card 258x334 px at left 40, top 150 - below Instagram's own header - the reference reel's size),
    the name in a strip on the photo with small live bars, a 34-bar waveform beside it showing the last 1.7 s of the voice's
    real loudness (RMS from the voice file, scrolling like a voice recorder, flat in pauses); no title, company or label;
    no pill. Layouts keep the badge's box clear: checklist, steps, compare, document, page and statement cards, the stat card,
    cut-outs and VS start below it (`SpeakerSafe` context, `useSpeakerTop`); a document on a desk drops its heading panel
    while the badge is on; AI picture and clip prompts ask for a calm top-left (plain background only, subject centre or
    right; `assets.SPEAKER_ROOM`). Switched on for Shortlist (`enabled: true`) for the owner's next topic.
283. **Long form: retention pass** (owner, 2026-12-22, after the second pilot: "the clips are a drag and there is no subtle
    animation on still shots, we need to add some stickers where needed ... this can not look like a boring presentation";
    then "some flashy glitch transition is needed, we are retaining attention of Gen Z and millennials, we can not be BBC
    Urdu boring"). Replaces decision 271's "slow push or pan only, no stickers" for long videos (full-bleed real photos, no
    frames or collages stay). Pace: no still over 5.5 s, no clip over 5 s - a long photo gets more real photos of the same
    subject (up to 45 a video) or a close-up into another part of it; a clip continues further into the same footage at
    1.2x, never loops (`longform.pace`). Motion: eased push, pull, pan and close-up up to 14% (photos are >=1600 px now).
    Cuts: hard by default, 8-frame push-in onto maps, glitch cut (RGB split, jumping bands, flash, scanlines, 9 frames) into
    every chapter page and on every 4th picture cut (`mark_cuts`). Pops: script beats carry `pops` - `{"sticker": "padlock",
    "at": "atakte"}` (verified cut-out, library first - real_assets.sticker) or `{"callout": "3 saal", "label": "...", "at":
    "teen saal"}` - shown on the spoken word on photo/video/map shots only, left/right third, 2.6 s. Sounds: page turn on
    chapters, glitch on glitch cuts, quiet whoosh on maps and every 3rd cut, pop under each pop; kept with the voice for
    re-runs. Pilot: 14 pops added (no words changed).
284. **No format lock: every beat picks its own visual, and a Redo can change the visual's kind** (owner, 2026-12-22, angry about
    the storyboard "UAE LLC mein ab alag share classes": shot 4 said "chalti company ki shart sab se aham hai" and showed a table
    "Investor: Profit / Founders: Voting" headed "Sab se aham"; the bot's 3 retries never fixed it). Cause: the writer was told to
    follow the reel's FORMAT "exactly" and the bible said "the format reshapes" the skeleton, so beats were pushed into the
    format's graphics; and the Redo planner of a split shot heard only its last words ("sab se aham hai."), never the sentence or
    the fact it points at, so it kept drawing a table (3 comparisons in one reel). Now, for channels with profile
    `beat_visuals: "per_line"` (Shortlist, Brick & Mortar Global): the format is only the reel's angle, label and caption style;
    the writer, critic and re-plan are told to choose each beat's visual from that line's words, one graphic kind per reel
    (Brick & Mortar: two, `graphic_kind_max`), graphic text = the line's actual point ("75% shareholders ki manzoori"), never
    filler. Redo (engine, `pipeline/reedit.py`): the planner gets the whole sentence, the whole narration, the shot's length and
    the graphic kinds already used; it can now make a `stat` or a `statement` card; code refuses a text graphic on a shot under
    3 s, a graphic kind the reel already has, and the same graphic kind again after the checker said the words don't match. The AI
    channel's writer and critic prompts are unchanged (golden file untouched).
    **Second update (owner via the mother chat, 22 Dec, after the "UAE LLC mein ..." storyboard): "reduce the size of the
    picture block by 20 percent".** Photo card 206x267 px (was 258x334), waveform bars 4 px / 67 px high, name 19 px, same corner
    (left 40, top 150); layouts now start at 441 px (was 514), so graphics gain about 70 px.
285. **Long form: the edit follows the voice** (owner, 2026-12-22: "The format is still boring, the image lengths are still drags,
    sometimes speech does not match what's playing on the screen for too long ... match it with top 1 percent content producers
    ... pick the best ROI ones or even all. And execute ... Regenerate images where needed or use what we already have
    generated"). Audit with measurements and sources: `docs/channels/shortlist-longform-audit.md` (the pilot changed picture
    every 7 s on average, half its time was white cards held 10-20 s, 21 pictures for 33 picture shots). Built, long form only:
    (1) **word anchors** - a script shot may carry `at` (a word of its beat) and starts when the voice says it
    (`longform.anchor_spans`); (2) **cards build with the voice** - each line lands on its `on` word (else the first of its own
    words that is spoken), the spoken line highlighted, numbers count up, quotes word by word, slow push-in; a card may carry
    `side` pictures (right 40%, one per line) and a number card `items`; (3) new shots: `words` (big kinetic words on ink /
    red / paper, each word on the voice, no subtitles over them), `split` (two pictures side by side with names), `image`
    (**an AI editorial picture for a line with nothing real to photograph** - this replaces "never an AI picture" of decision
    271 for long videos: 16:9, marked "Illustration", invented people only - faces, side views or backs as the shot needs, never a real person (owner, same day: "we did not have to make a rule of people's backs only ... some front some back") - no readable writing, logos or flags, Claude
    checks each one, never while under 20,000 credits would remain); (4) pages push into the highlighted line; (5) a red
    progress line with chapter notches and a chapter chip; (6) tick under each card line, hit under big words; (7) no photo
    file twice in a video, a continued clip jumps closer; (8) pictures are kept with the voice (`pics.json`, `pic-*`) so a
    re-run with `reuse_voice` reuses them; (9) **review on every build** (`pipeline/longform_review.py`): shot table with the
    words spoken, contact sheets in R2 `<run>/review/`, and rules - no picture over 5.9 s, no card or page over 7 s without
    something new, no photo twice. Words of the approved script unchanged; the pilot's shots were re-planned line by line.
286. **Long videos: real logos without hesitation, people as the shot needs, no empty screens** (owner, 2026-12-22, on the first
    decision-285 build: "why no logos ... we should use them without hesitation this is just educational content", "we did not have
    to make a rule of people's backs only", "look at dark portion"). A long-form shot may carry `logo: "<body>"`: the body's real logo
    (the reels' logo finder, decision 236's refusal of state / royal emblems stays) springs in as a white card over the shot; the image
    model still never draws a logo. Illustrations show invented people from the front, side or back as the shot needs. A big-words
    screen opens with its first word (never an empty dark screen), every place photo has fallbacks, a fallback never wears the first
    choice's name strip, shots last at least 1.6 s, card text and the chapter chip are larger, page zoom is capped at 1.6x.
287. **Outside WhatsApp AI on Sonnet 5.5** (owner, 2026-12-22: outside chats now mostly hand leads over to the advisors, so a lower
    model is enough). `LEAD_MODEL` in `erp/src/leads.js` is `claude-sonnet-5-5` (was `claude-opus-5-5`, decision 265), effort stays
    `medium`; it serves new leads and approved client contacts. About half the price per token. The Desk setting `whatsapp.lead_model`
    still overrides it if set. Chosen over Haiku for mixed English / Urdu / Arabic, the wording rules and outsiders trying to trick it.
    The same audit found the Desk AI must stay on the API key: a subscription may not answer outsiders, and a Worker cannot run the CLI.
288. **Long videos: fewer skylines, pictures and stock that show the line** (owner, 2026-12-22, on the decision-286 build: "we are
    relying a lot on stock that is skylines, we should be able to prompt in other kind of more relevant stock"; "some text coming
    out of a box"). A long-form shot may ask for subject footage with `stock` ("container ship cranes", "shop street shoppers":
    Pixabay, the first word must be among the clip's tags, Claude checks it against the line) next to place footage (`video`).
    In the pilot eleven skyline / tower shots became pictures of what is said (a licensing counter, a contractor taking a delivery,
    a vault, a consultant listening). A callout's figure is sized to its length, so it never leaves its box. Long form only.
289. **Shortlist privacy policy covers customer-list ads** (owner, 2026-12-22: "close gap at 100 percent"). Before uploading the
    opted-in contacts from past campaigns (names, phones, emails) as a Meta / Google customer list, the policy no longer says
    "we do not use information received from Meta platforms for advertising profiles" (now: "We do not sell personal information
    or use it for any purpose other than those set out here") and gains an **Advertising** paragraph: hashed email and phone
    to show relevant ads on Meta and Google, build similar audiences, or stop showing ads (e.g. to clients); opt out via
    enquiries@shortlist.ae. Effective date 22 December 2026. Lists are uploaded by the owner straight into Ads Manager:
    never sent to Claude or put in this public repository; people who opted out or unsubscribed are left out.
290. **Desk WhatsApp: no AI for leads, one written acknowledgement instead** (owner, 22 Dec 2026, after a lead sent files
    and the owner worried about spam running up AI costs). A lead's message (not a client's) now gets one fixed reply per
    conversation: "Thank you for contacting Shortlist. We have received your message, and an advisor will reply to you here on
    WhatsApp shortly. During our working hours (Monday to Friday, 9:00 am to 6:00 pm UAE time) we usually reply within an
    hour." The advisors are alerted, the deal gets a note and a task, and further messages get no reply until a person takes
    the chat; after a day's silence the next message starts a new conversation (one more acknowledgement). No AI call, no
    voice-note reading. Files are still kept on the record. Settings: `whatsapp.lead_ai` (default off; "on" brings the lead AI
    back), `whatsapp.ack_text` (the wording), `whatsapp.ack_text_atc` (ATC leads get their own words: "Thank you for contacting Africa Trade Connect ... a member of our trade team will reply ...", never Shortlist's). Clients keep their Desk assistant. Code: `erp/src/leads.js` (`ACK`), test in
    `erp/test/whatsapp.test.mjs`. Live after an `erp-deploy.yml` run (mode secure).
291. **Long videos: no bare dark words screens; logos the finder cannot get** (owner, 2026-12-23: "fix the dark words screens and
     the missing logos"). Words screens on ink or red lie over the nearest picture (grey, dimmed under the colour) and show all
     their words from the first frame, faint, each lighting up when spoken. A logo file kept in `brand/<channel>/logos/` is used
     before any search. The Central Bank of the UAE's and Dubai Economy and Tourism's full logos carry the federal / Dubai
     government emblem, which stays banned (decision 236): the Central Bank shows its own wordmark without the emblem, the
     Department a plain name plate (`plate` on the shot). The logo card is larger and the mark fills it.
292. **Ad pictures: no credit check-ins** (owner, 2026-12-23: "we do not intend to save money on credits while creating adverts").
    Claude generates ad pictures with the best ElevenLabs model for the job (Seedream 5 Pro for photoreal scenes, GPT Image 2
    for text on the picture, high quality and 2K) without asking about cost first; the cost is reported afterwards. Same spirit
    as decision 182. A paid call that fails is still fixed before it is run again. First use: the DIFC wills ad
    (`files/ads/dubai-wills-sharp.jpg`, father writing his will, text on the dark left side).
293. **Shortlist back to English for the UAE; every reel tagged in the UAE** (owner, 23 Dec 2026, until further notice).
    Undoes decisions 251 (Pakistan focus) and 252 (Roman Urdu in the Urdu voice) for Shortlist reels: `language: en`,
    `voice_id` 7fG9SDkQA4X1OmQsITpL (the owner's English clone, as before 20 Dec), no `tts_language` (no Urdu-script voice
    step), English caption CTAs and "📖 Full guide:" line; `scout.json` back to the UAE sources, keywords and exclusions of
    before 20 Dec (the two Pakistan feeds removed) with a "UAE FOCUS" hint for founders, SMEs, investors, expats and
    families in the UAE; bible sections "Pakistan focus" and "Language: Roman Urdu" replaced by "UAE focus, in English",
    which keeps decision 254 (every reel leads to a shortlist.ae service, not a property channel). Roman Urdu examples in
    the bible (rounding 274, per-line visuals 284, SAVE THIS) now in English; series `3 RAASTE` / `IS SAAL KI LIST` (273)
    renamed `3 REAL OPTIONS` / `THIS YEAR'S LIST`. Posting slots were never changed by 251 (UAE lunch, UAE evening,
    India/PK evening); UAE evening is the main slot again. Kept: speaker badge (282), per-line visuals (284), photo hunt
    (272), flags (281), maps (276), "Pakistan lines show Pakistan" (277, only when a line is about Pakistan), the length
    rules of 253 (80-170 words), WhatsApp number (266). Long form: a script file may carry its own `voice`
    (`pipeline/longform.py`); the Roman Urdu pilot `longform/shortlist/pilot.json` keeps the Urdu voice.
    **Location tag**: new profile setting `location_default` (`always: true`, Dubai, coordinates per emirate) and
    `pipeline/location.py`: every Shortlist script gets `location` = the emirate the story names most, else Dubai,
    United Arab Emirates (a writer's UAE place is kept, a place outside the UAE is replaced). It is set after the critic,
    on owner edits, re-plans and re-edits, and again at publish (so older scripts are tagged too): script card 📍,
    Instagram `location_id`, Facebook Reels `place` (published without it if Meta refuses the field) and YouTube
    `recordingDetails.location`. Overrides the engine's genuine-place rule for Shortlist only. Brick & Mortar Global
    (Roman Urdu) and the AI channel are unchanged (golden unchanged). Roll back: `git revert`.
294. **Publish timer reads the booking queue as a browser would, and fails loudly** (owner, 23 Dec 2026, quiz in the mother
    chat: "Fix, cancel 13/14 Dec"). `pipeline/schedule.py` fetched `state/<ch>/publish_queue.json` with Python's default
    urllib agent; media.reva-works.com (Cloudflare) answers that with 403, and the error was read as "no queue", so every
    `publish-timer.yml` run said "nothing due" and exact-time bookings never went out (SkyCargo, due 23 Dec 05:00 UTC,
    and the 13/14 Dec Shortlist bookings). Now a browser-like User-Agent, three tries, 404 = no queue, any other failure
    is an `::error::` and the run fails ("Every booking queue was read?" step). The overdue Stockholms Banco (13 Dec)
    and Medici (14 Dec) bookings were cancelled first (`publish.yml` when=cancel), so only SkyCargo was overdue. Slot
    posts (`scheduler.yml`) read the queue with `requests` and were not affected.
295. **Shortlist location tag by fixed Facebook place ids** (owner, 23 Dec 2026, quiz in the mother chat: "fixed place ids").
    Meta refuses `pages/search` for the Shortlist key ("Authorization Error", code 100), so SkyCargo posted untagged.
    `location_default.places.<emirate>.fb_place_id` (the Facebook place Page ID) is used straight away, with no search.
    Ids come only from the owner looking them up on Facebook (never guessed); until then the search is tried and the post
    goes out untagged. If Instagram or Facebook refuses an id, the post is published without the tag.
296. **Interview reels: Fahad asks, Sara answers** (owner, 23 Dec 2026, quizzes in this session: "stock for this format",
    "yes, she agreed", picture mode for the middle). A Shortlist topic that starts with `Interview:` (make-reel
    `mode=script`, `topic=Interview: <question>`) is written as a conversation: host beats are short questions
    (`speaker: host`, shot `hook`, no picture made), guest beats answer with the rule, steps and catch (`speaker: guest`,
    a `fact` headline of at most 9 words, the line's own picture); the guest says the "From our desk" line. Profile
    `cast` holds both people (name, label, ElevenLabs voice, photo): Fahad Mehmood `7fG9SDkQA4X1OmQsITpL`, Sara Fahad
    (Director) `iY76gFVv1lPS0k0gybEl`, photos `render/public/brand/shortlist/speaker.jpg` and `guest-sara.jpg` (Sara
    agreed to their public use). Voice: one take per run of lines by the same speaker, joined with a 0.35 s pause
    (`make_reel.speak_cast`). Picture: `render/src/components/Interview.tsx` - two small portrait cards low above the
    captions (the speaker in colour with a red rim and the live waveform, the other dimmed), the host's question as a red
    Q strip at the top, the guest's picture with its fact as a red headline in the middle (a large fact card when the beat
    has no picture), over one Pixabay "Dubai skyline" clip - stock is allowed for this format only
    (`stock_place.place_video(allow=True)`; decision 178 stays for every other reel). Cover, SAVE THIS and end slate are
    unchanged; the speaker badge is off. The `interview` format is `on_request` and never picked by rotation.
    Open: the Desk Studio's Create has no Interview choice yet (type the prefix), and the "Exact words" edit replaces the
    narration only - speakers stay per beat.
297. **Shortlist Discussions: a separate engine for Fahad-and-Sara conversations** (owner, 23 Dec 2026: "this should be a
    seperate engine without the reels biases and rules, this format should have its own rules"; quiz: 2-3 minutes,
    vertical, research + draft the first query). Fahad opens naturally with an anonymised query ("Hi Sara, today I want to
    go through a question we received...") and asks follow-ups until it is properly explained; Sara answers like an adviser.
    No reel rules (opening length, word caps, no greetings); the facts rules stay. The owner hears a **tone sample first**
    (owner: "first generate the intro question and 1 follow up questions to fix the tone, before we go into generating
    whole audios and wasting credits"): `discussion.yml` step `tone` voices only `tone_turns` turns. Rules:
    `docs/channels/shortlist-discussions.md`; code `pipeline/discussion.py`, shared two-voice step `pipeline/two_voice.py`
    (also used by interview reels, decision 296). First script: `discussions/shortlist/employed-ecommerce.json`.
298. **First Shortlist Discussion published** (owner, 24 Dec 2026: "lets publish it now"). The 2:46 video (build run
    51453421055) went out through the normal publishing step: `discussion.yml` step `prep` puts reel.mp4, cover.png and
    script.json under `<reels>/<run>/`, then `publish.yml`. Facebook Reels take 3-90 s, so a longer video is posted as a
    Shortlist page video instead (`publish.facebook`, only when the script carries `duration` over 90). Instagram Reel and
    Facebook page video posted; no YouTube (no Shortlist YouTube key); location tag skipped (Meta refuses place search).
299. **Second Shortlist Discussion: Golden Visa for the family, format tweaks** (owner, 24 Dec 2026, quiz). Question: a
    company owner asks about Golden Visas for his wife, children and parents (facts from ICP's Golden Residency page and
    u.ae, updated 28 Jul 2026). Tweaks: about 90 s; a 2.2 s opening card with the boom and punch-in shake from the reels
    ("yes, on the hook card" only); the Q outside the box, larger and in red italic serif; big red figures (`big`) mixed
    with fact cards. Script: `discussions/shortlist/golden-visa-family.json`.
300. **Shortlist registered office (UAQ) on the site and the office sign** (owner, 24 Dec 2026: "Use UAQ address", "Commit UAQ sign",
    "Add UAQ as registered"). The trade-licence address Al Shmookh Business Center, One UAQ, UAQ Free Trade Zone, Umm Al Quwain
    is now public: footer and contact page show it as "Registered office" beside the X2 Tower, JLT office; schema.org lists both
    addresses (office first). A4 landscape office sign with the UAQ address for Google Business Profile video verification:
    `print/shortlist-office-sign-a4.pdf` (source `.html`). Partly replaces decision 250's "UAQ licence address stays hidden".
301. **One address on the Shortlist website: the UAQ registered office; JLT removed** (owner, 26 Dec 2026). The X2 Tower, JLT
    office (decision 250) is gone from shortlist.ae everywhere: footer, contact page and the schema.org graph now carry a single
    PostalAddress, "Registered office: Al Shmookh Business Center, One UAQ, UAQ Free Trade Zone, Umm Al Quwain" (`SITE.address`
    in `sites/shortlist/src/site.js`; `SITE.registered` dropped). Also updated: the backlinks and LinkedIn prompts, the free
    consultation ad's photo search (Dubai skyline instead of JLT towers), listings / SEO / backlinks docs. Replaces decision 250
    and the "beside the JLT office" part of decision 300.
302. **Short names on screen: "Fahad M" and "Sara F"** (owner, 27 Dec 2026: "can we just mention fahad M and sara F instead
    of full names"). The name strips in reels, interviews and discussions (speaker badge `look.json -> speaker.name`, the
    portrait cards `profile.json -> cast`) show the first name and initial only. Spoken lines already use first names. Reels
    already rendered keep their old strips until rebuilt; LinkedIn posts Sara writes herself and the website's "Reviewed by" are unchanged.
303. **Toy 3D look for map shots on Shortlist and Brick & Mortar Global** (owner, 2026-12-27, quiz: "Shortlist + B&M", after
    the DIFC test clips from `poc-map-flights.yml` set `toy`). The owner had seen a reel with a clay-like 3D aerial of DIFC.
    That look comes from a 3D map renderer (OpenStreetMap building blocks, a glow line, toy trees), not an AI video model: the
    buildings and the boundary match the real place, which AI video can't do. Profile `"map_style": "toy"` (both channels,
    replacing `"satellite"`): one place, several close places or a small area lands close (zoom 14+) on OpenStreetMap
    buildings extruded as soft beige/grey blocks with a warm light, green parks, white streets, toy trees along the streets
    (the 6000 nearest the landing spot), and a slow glide that ends tilted at 55 degrees and orbiting. A single pinned district
    gets its own OSM boundary (Nominatim polygon, under ~4 km across) as a glowing see-through fence in the channel's colour
    (Shortlist red, B&M brick). Wide areas (fit zoom under 14, where the tiles have no buildings) and routes keep the
    decision 264 satellite fly-in. OpenStreetMap only (decision 242 holds; no Google tiles, no AI, no credits); credit
    "© OpenStreetMap contributors · OpenFreeMap" on the clip and in the sources. Rendered at pixelRatio 0.75 (about 7 min for
    8 s on 4 cores at full resolution in the first test). Code: `toyStyle` in `mapshot/src/styles.ts`, `toy` / `trees` /
    outline `wall` in `MapFlight.tsx`, `_toy` + `map_style()` in `pipeline/mapshot.py` (reels, long form and /fix maps).

304. **Authority and ministry logos are fine, the UAE falcon included; drawn documents may carry a real authority's name**
    (owner, 27 Dec 2026: "i want more logos on documents its ok its clearly educational"; quiz: allow "Ministry and authority
    logos" + "AI-drawn documents", not "Banknotes with rulers' faces"). Undoes the emblem part of decision 236 for authority
    logos: a ministry's, authority's or free zone's own logo (MoF, MoHRE, FTA, Dubai Land Department, Government of Dubai
    bodies) may be a logo card or an overlay badge even when it carries the falcon or an emirate emblem. Drawn papers (decision
    196) keep the SPECIMEN mark and placeholder people but may show the real authority name and logo. Still refused: a bare
    state emblem or coat of arms on its own, rulers' faces, banknotes with rulers, royal courts and flags. Code:
    `EMBLEM` in `pipeline/logo_overlay.py`, `DOCS_OK` in `pipeline/frame_review.py`, `LOGO_RULES` in `pipeline/profile.py`.

305. **Rulers and banknotes: real photos only** (owner, 27 Dec 2026, asked "why cant we show bank notes and rulers faces";
    quiz: "Real photos only"). UAE rulers and ruling-family members appear only in real official or news photos, never AI
    (AI faces come out slightly wrong, which can read as disrespect). Cash is a real photo of dirhams in use, never AI-drawn
    notes (looks like copied money; the Central Bank limits banknote reproduction). The frame check flags only the AI-drawn
    kind. The Shortlist cover texture "dirhams" became a wallet and card. Code: `channels/shortlist/bible.md` (Visuals),
    `DOCS_OK` in `pipeline/frame_review.py`, `channels/shortlist/look.json`.

306. **Discussion backgrounds match what is said and never repeat** (owner, 27 Dec 2026, quiz: "Core fix", not Library-first,
    toy maps or AI video). The backgrounds repeated because every script started with the same generic searches (Dubai
    skyline, office, Marina, night), Pixabay's most popular clip won each time, and "never twice" only held inside one
    video. Now: the background changes at each Fahad question (a long stretch, over 22 s, gets a second picture); its
    searches come from that stretch (a turn's own `bg`, else Claude reads the stretch - no credits - else the script's
    `bg_queries` as the last try); a Pixabay clip used by any earlier Discussion is skipped (last 400 ids in R2
    `state/<ch>/disc_bg_used.json`); with no clip for any of the stretch's searches, a slow zoom over one real licence-checked photo (first search only) (shared library,
    official sites, Commons, Openverse); a soft 6 px blur and a deeper dim keep the cards, question and captions
    readable (`interview.bgBlur`, discussions only; interview reels unchanged). Pixabay stays allowed for this format only
    (decision 296); Envato is never downloaded by the bot (decision 140). Code: `bg_stretches` / `bg_words` /
    `backdrops` in `pipeline/discussion.py`, `bgBlur` in `render/src/components/Interview.tsx`.

306. **Shortlist reels are booked without asking** (owner, 27 Dec 2026: "keep booking the reels as well dont ask me just keep
    booking on the schedule"). Once Claude has checked a finished reel's frames and fixed any rule break, it books it into the
    next free slot of the schedule (1 PM and 9 PM Dubai daily, decision of 26 Dec) and tells the owner afterwards with the link.
    The owner can still move or cancel any booking with `/scheduled`.

307. **Sales is worked from a Leads list with an outcome and a Save on every lead** (owner, 28 Dec 2026: "no disposition / outcome and
    no Save button", the WhatsApp chat should open on the lead, each lead needs a clear current step and next steps). Sales > Leads
    (first tab) is a triage list with views, filters, one-tap outcomes and keys. Each lead's sheet has a stage bar, one main action,
    the Outcome panel (Hot / Follow up / Nurture / No answer / Not a fit: job or visa seeker / Won / Lost + reason) with an explicit
    Save and a saved / unsaved status, and the lead's WhatsApp chat with a reply box. The follow-up to chats that got only the
    acknowledgement is the approved Marketing template `shortlist_lead_followup` (setting `whatsapp.template.lead_followup`), sent
    only after a person sees the count and the estimated cost and confirms. Its answers are saved on the deal, and "This month"
    alerts the advisers. Audit: `docs/channels/desk-sales-audit.md`.
    Same day, plain-language pass (owner: drop unneeded buttons, easy for anyone): outcomes renamed Interested / Call again later /
    Not now / No answer / Wants a job or visa / Not interested / Paid (keys unchanged), the Lost reason optional, four list views
    (Reply now, Call today, All open, Closed) with the rest under "More filters", one-tap answers off by default, one main button
    on the sheet with everything else under "More", and staff see only the Leads, Pipeline and Contacts tabs.
308. **"Send intro on my WhatsApp" logs who picked a lead** (owner, 28 Dec 2026: a prefilled message "thank you for getting in touch
    regarding business setups in the UAE, kindly address the following so the right adviser may be assigned", opened in Sara's and
    the owner's own WhatsApp, and the press logs that this person picked the lead). The button opens the adviser's WhatsApp with the
    intro and five numbered questions typed in. The press makes them the lead's owner (and the Desk chat's), moves a new enquiry to
    Contacted, sets "Read their answers, then call" for tomorrow and writes it to the history. Someone else's lead asks first. Owners
    edit the text in Sales > WhatsApp > Intro message (`sales.intro_text.shortlist`). A real form (tap-button questions or a Meta
    Flow) was discussed and is not built. Same day: the intro names the Meta ad they came from by its headline (or the website), so
    they know where they found us, and ends with https://shortlist.ae (the only link, so WhatsApp previews the site; the ad's own
    fb.me link previewed as "Log in to Facebook" in the owner's test, so it is not sent). Audit: `docs/channels/desk-sales-audit.md`.
309. **One-tap Junk on the Leads list** (owner, 28 Dec 2026: a quick button to throw out a rubbish lead). Every open row has "Junk":
    closes the lead at Lost with the reason "Junk: spam or nonsense", no questions. Any closing answer also stops the "still waiting"
    alerts for that WhatsApp chat.
310. **1,000 Story ideas for Brick & Mortar Global** (owner, 28 Dec 2026, quiz answers): Instagram/Facebook Stories, English,
    for Pakistanis living in the UAE, energetic with emoji, rotating stickers (poll, quiz, question box, save, share), sourced
    figures only (else "check before posting"), never a promised return. Themes: areas + map of the day, buying basics, Golden
    Visa, rent and yields, mistakes and scams, myths vs facts, polls and news, IRR and asset comparisons, alternative real
    estate. File `channels/brickandmortarglobal/status_ideas.md`; posted by hand only, nothing automatic.
311. **The 1,000 ideas are feed posts, not Stories** (owner, 28 Dec 2026: "posts, stills and carousels"). The list is now
    `channels/brickandmortarglobal/post_ideas.md`: each line marked Still or Carousel with a comment / save / follow call to
    action in place of the Story sticker (543 carousels, 457 stills). Replaces the file named in decision 310.
312. **Post ideas in 20 more languages, plus long-tail search topics** (owner, 28 Dec 2026: a channel for each language, the
    languages chosen by who buys in Dubai). Buyer reports (Betterhomes, fam Properties, Anarock, 2025-26) put Indians and
    Britons first, then Italians, Russians, Pakistanis, Egyptians, Lebanese, Iranians and others, so the 20 are: Hindi, Urdu,
    Roman Urdu, Arabic, Russian, Chinese, Persian, Italian, French, German, Turkish, Spanish, Portuguese, Gujarati, Punjabi,
    Malayalam, Tamil, Telugu, Marathi, Bengali. Each is adapted to its own community in the UAE, not translated word for
    word; figures, sources and "check before posting" marks are kept. English master grew to 1,150: section 12 is 150
    topics built from real Google search suggestions (`keywords_longtail.txt`, about 3,200 phrases). Files:
    `channels/brickandmortarglobal/post_ideas/<code>.md`. Nothing posts automatically.

313. **Wallet Check: each city uses a realistic local mid-management salary** (owner, 30 Dec 2026: "realistic salaries of mid
    management, I think that should be the rule everywhere"). No longer the AED 40,000 equivalent in every city: the payslip
    shows what a mid-level manager typically earns there, and the caption gives the AED equivalent. Same-lifestyle costs for a
    couple with one child; taxes worked out from the city's own rates and labelled estimates. The pig became a leather wallet
    the same day (Pakistan and Gulf audiences), the format is called Wallet Check (`render/src/PiggyReel.tsx`, `pipeline/piggy.py`,
    `piggy-check.yml`; numbers files `render/src/sample/piggy-<city>.json`). First city under the rule: Karachi, Rs 450,000.
314. **Question guides bank: 100 guides and reel scripts written ahead, published one tap at a time** (owner, 30 Dec 2026,
    quiz: "start, 70/30 mix"; plan agreed in the guides discussion the same day). Goal: shortlist.ae as the UAE reference
    (authority first). `channels/shortlist/guide-bank.json` holds 100 real questions: 70 on Shortlist's services (wills
    and succession, DIFC/ADGM structures, company setup, tax and compliance, banking, visas) and 30 on everyday UAE rules
    that touch money, family, property or work; none repeats a live guide (each lists its `near` guides, and the writer
    takes another angle). `guide-bank.yml` (mode draft, items `next:10`) drafts a batch, three at a time: the guide writer
    (role `guide`, `pipeline/prompts/guide.md`, max effort) researches official pages and writes; a code check lists stock
    "machine" phrases (`TELLS`); an independent critic (role `guide_critic`, max effort) re-checks every fact on official
    pages, cuts padding and those phrases, and passes, revises or rejects; then the channel's own reel writer and critic
    (max effort for this run) write a reel script from the checked guide. All saved on R2 `state/shortlist/guide-bank/<nnn>/`
    and posted as one card per question in Discord and the Desk Studio (a "guide" item per question). Buttons: Publish
    article (not for specialist topics) / Reviewed by Sara, publish (wills, inheritance, tax, immigration and family law:
    the owner's rule that a qualified person checks them first) / Make reel (make-reel.yml mode voice from the stored
    script: the only step that spends ElevenLabs credits, one reel per tap) / Change / Skip. Nothing goes live by itself.
    A reel made from a bank script carries `guide_bank`: publish.yml then starts guide-bank.yml mode attach (the reel plays
    on its guide) instead of a second article. Honest framing kept from the discussion: the aim is not to "hide AI" (Google
    judges usefulness, not the tool) but pages that read like a careful specialist wrote them: sourced, specific, plain.
    Kept as the owner chose: reel articles (decision 224) and the monthly re-check (decision 226) stay automatic.
    Also: `/guides/` shows the newest six per topic and links to a page per topic (`/guides/topic/<slug>/`, in the sitemap).
315. **Guide bank on high effort, one question at a time** (owner, 30 Dec 2026, after batch 1: "whats consuming the compute
    so fast"). Batch 1 (questions 1-10) ran writer and critic on max effort, up to 90 web steps each, three at a time: every
    question hit the 50-minute limit in the critic and nothing was saved (about 9 hours of top-effort Claude time). The
    owner chose: writer and critic on **high**, a research budget of about 20 searches and page reads per step (prompts),
    30 turns and 40 minutes per step, **one question at a time** (`max-parallel: 1`). The writer's draft is saved
    (`writer.json`) before the critic runs; a critic, wording pass or reel script that fails no longer loses the guide: the
    card says "Not fact-checked" (verdict `unchecked`, status needs_owner) and Change runs it again.
