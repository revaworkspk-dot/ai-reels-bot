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
15. **Voice: ElevenLabs `eleven_v3`**; owner's clone sounded bad → **Titan (library voice)** for now; owner will re-clone with hype energy later. Voice settings in `config/channel.json` (not GitHub variables, which Claude can't edit).

## Content rules
16. Pillars: news 35 / dark side 25 / explainer 20 / conspiracy 20 (**theory vs reality** framing). Politics allowed (AI-related), **religion blocked**.
17. Every factual claim sourced; no invented quotes; no AI images of real people.
18. **Narration is clean — no hedges, no "according to"**; attribution on screen + "Sources:" line in the caption. Shaky stories flagged to the owner (✅/⚠️/❌ verification badge), not hedged in the voiceover. Claims framed as claims only when the story *is* a claim ("OpenAI claims…").
19. **One "my take" line per reel** from `config/persona.md` — fights "inauthentic content" and builds a persona.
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
