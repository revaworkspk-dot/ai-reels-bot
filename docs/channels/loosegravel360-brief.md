# LooseGravel360 — channel brief and build prompt for the reel-bot code session

Paste this whole file into the Claude Code session that already builds reels for my other channels (or save it in the repo as `channels/loosegravel360/BRIEF.md` and tell the session to read it).

---

## 0. What I want from you

You already have reel-bot infrastructure in this repo (repo, ElevenLabs, sourcing APIs, render, posting). I want a **new LooseGravel360 bot built on YOUR infrastructure**, not a port of my old code. The old bot was a single Python process on my Windows PC; I am dropping it and will recreate and reconnect every account, app and key from scratch.

What must carry over is the **channel identity, the script rules, and the look and feel** described below. These were decided over a month of testing. Treat sections 1 to 8 as the spec. Treat section 9 (lessons) as things not to repeat.

Rules for this session:
1. **Do not write or change code until I say go.**
2. Step 1, read-only: read this brief, then read your existing pipeline in this repo.
3. Step 2: give me a short, bite-sized gap list. For each stage (topic sourcing, script, language, voice, visuals, render, caption, posting, engagement, review/approval), say: what your infra already does, what LooseGravel360 needs that it does not do, and where your way is better than what is described here.
4. Step 3: propose a build plan in small phases, each one testable with one real reel. Tell me which accounts, apps and keys I need to create for each phase. Then wait.
5. Ask me only functional questions (which option, what to build), as short tap-to-answer choices.
6. Tell me when context gets heavy and give me a handover prompt.
7. Secrets go in `.env` only. Never in docs, chat, or git.

---

## 1. What the channel is

- **Name:** LooseGravel360. Handle `@loosegravel360` on Instagram, Facebook, YouTube and TikTok.
- **What it really is:** my motorcycle and 360-camera (Insta360 X5) travel channel covering Pakistan's northern areas. Real ride vlogs are the core content.
- **What the bot makes:** short AI-voiced educational reels about the north, posted between real ride uploads to keep the channel active, pull in Pakistani viewers, and build an audience for the real footage.
- **What it stands for:** "apna north". Real places, real facts, real history, told like a well-travelled friend talking, not a tour brochure or a news anchor. **Every reel must leave the viewer having learnt one thing.**
- **Goal:** followers and views (growth). Not monetising for platform revenue. Stated ambition: 1M Instagram followers in year one. Near-term target: 8 to 10 follows per 1,000 views (baseline was 2 to 3).

### Geography (strict)
Gilgit-Baltistan, Chitral, Swat, Kaghan-Naran, upper KP, AJK including Neelum. Nothing outside the northern areas.

### Audience
About 90% Pakistan (measured), then India, UAE, UK. About 98% of viewers are non-followers. Diaspora angle: visit-home value.

### Topic moods
news, roads-weather, history, royals, people, legends, mountaineering, hidden-gems, travel-tips, debate, climate, food, then-vs-now, myth-busters, wildlife, crime-safety.
- **News and history perform best.** Hidden-gems performed worst. Weight topic picking toward news and history.
- crime-safety and debate: never auto-picked; two-source rule plus my manual approval.

---

## 2. Editorial rules

- **One reel = one small idea.** Do not cram a big subject. Split it into Part 1, Part 2, Part 3 instead. Never shorten a heavy topic by cutting facts; make the topic smaller.
- **Sources:** at least one real news article, plus an official source where relevant. Wikipedia at most once and never the only source. Two independent sources for anything news-like.
- **Neutral, non-political framing** on Gilgit-Baltistan and Kashmir status.
- No naming suspects or victims beyond what official sources state. Pakistan's PECA law awareness.
- **AI disclosure on every reel** (on-screen label on AI scenes, a disclosure line in the caption, and the AI/synthetic flag wherever a platform API allows it).
- No like/comment/share bait in the script.
- No fake engagement of any kind.

---

## 3. Script format

All approved by me in **Roman Urdu** (Urdu written in Latin letters), in a casual, educated Pakistani Urdu-English mix. That is how the audience actually talks.

| Part | Rule |
|---|---|
| Hook | Max 12 words. **States the fact directly.** No questions, no "Kya aap jaante hain", no "X kaun hai". Give me 3 to 5 hook options to choose from. |
| Body | Hook + body max **80 words** (about 30 to 40 seconds). Structure: hook → explanation → **payoff line** so the viewer leaves satisfied. Keep the facts, cut only filler. |
| Outro | Separate, max 16 words (24 if it carries the poll question), not counted in the 80. Standalone reel: one soft channel follow line. Series reel: tease the next part with one real detail, plus a short follow line. |
| Poll question | An opinion or guess question, max 10 words, spoken at the very end, followed by "Neeche vote karein". |
| Series | Fields `part` and `part_total`. Leftover material goes into notes as follow-up parts. |

Reference numbers from the old bot: finished reels ran 45 to 56 seconds at the old 120-word cap; the 80-word cap was introduced because average watch time was only about 15 seconds.

---

## 4. Language and voice

- **Voice:** my own cloned Urdu voice on ElevenLabs. Voice ID `rSAaQhkx92qTjJud85i6` (backup, older clone: `OGiCE9UWeupyG7SY4inS`). Model `eleven_v4` with word timestamps, language code `ur`, fallback `eleven_v3`. `eleven_multilingual_v2` does not support Urdu.
- **Text sent to the voice** is not the Roman Urdu script. Convert it word-for-word (one pair per Roman word, so caption timings stay aligned):
  - Urdu words and Pakistani names/places → Urdu script.
  - **English words stay in English, Latin letters** (glacier, road, season, trek, permit, weather).
  - The channel name is spoken as **"Loose Gravel Three Sixty"** (written exactly like that; with "360" the voice says "teen saath").
  - Digit-letter mixes are spelled out: "three sixty degree", "four K".
  - Diacritics only on words the voice could misread (names, places, Arabic/Persian loanwords, homographs). Plain everywhere else.
- **Pronunciation memory:** when I correct a word, the fix must be saved and applied to every later reel.
- Known issue: the current voice sounds slightly trebly on phone speakers. A gentle voice-only EQ (about −3 dB around 5 to 6 kHz) plus a light de-esser was proposed and never built. Worth doing.
- The channel stays **Urdu**. Do not switch it to English.

---

## 5. Look and feel (the decided visual identity)

### Frame
- 1080×1920 vertical, 30 fps, H.264 + AAC, max 60 seconds.
- About 6 scenes per reel, each mapped to specific voice lines.

### Brand
- Logo: circular LooseGravel360 badge, black/charcoal with a **lime-green accent**. I will supply `logo.png` (transparent).
- Brand colours: charcoal/black, white, **lime `#9BE22D`**.
- Logo watermark top-right on every reel, about 150 px wide, 85% opacity.

### Imagery — real life first
This is the single most important visual rule. **Every reel should show real imagery of the actual subject.**

Priority order for each scene:
1. Lead photo of the source news article, if the page is about the subject.
2. Wikipedia infobox / article photo.
3. Wikimedia Commons.
4. A crop from a news page screenshot.
5. **AI-generated image — last fallback only.**

- Up to 4 real photos per reel. Each one is credited on screen (small credit strip) and again in the caption ("Photo: ...").
- I have accepted the copyright, takedown and strike risk of using press and web photos while I test this channel. Do not add licence filters or extra review steps, and do not steer me to safer options. One short risk flag the first time a new source type appears is enough.
- Filter out things that are not photos: maps, flags, seals, logos, SVG/GIF diagrams.
- Never show the same photo twice in a reel (the same agency picture often appears on two news sites; detect and drop the duplicate).
- There is currently no check that a photo shows the right person. A vision check for named people would be a welcome improvement.

### AI images (when used)
- 9:16, photorealistic, generated per scene from the voice line it sits under.
- **Show faces and emotion:** ordinary people front-on or three-quarter view, close-ups, at least two face close-ups per reel.
- **Named real people are never generated as their real portrait.** Only side profile or three-quarter view, in period dress.
- Automatic vision check on every AI image: matches the scene, no garbled text, no watermark, no wrong landmark, nothing political. One automatic retry with a rewritten prompt, then ask me.
- AI scenes carry a small **"AI illustration"** label top-left. Real-photo scenes do not carry it.

### Motion
- Stills get a slow Ken Burns move. If the image has a face or main subject, zoom in or out on that point (about 14%). Real-photo scenes stay centred with a very gentle 4% zoom so the credit strip is never cropped.
- 0.4 s cross-fades between scenes.
- **Short AI video clips:** up to 2 scenes per reel (the hook first, then a legend/history/event scene) may be animated into a 4-second clip from the approved still. Rules: **one attempt only, never auto-retry, daily credit cap, automatic 3-frame vision check, and fall back to the still if anything fails.** Never animate a scene showing a named real person. Do not burn credits.

### Source screenshot cards (the "evidence" layer)
- Real screenshots of the news headline are shown as proof while the matching line is spoken. A real screenshot is evidence: **never regenerate or alter it with AI.**
- Crop = headline plus the article's lead photo together, not a thin headline strip.
- Shown for about 3 seconds as a card over the dimmed scene, with a short credit in lime: "Source: Dawn". Use the outlet name, not the full page title.
- Max one screenshot per voice line. Never two cards on screen at once.
- **Target look I approved but never got built:** the full page as a rounded white card with a shadow over a dimmed, blurred scene; slow zoom (about 2×) onto the supporting sentence; a yellow marker-style highlight wipes across that sentence in time with the voice; card on screen 3 to 6 seconds; fade in/out about 0.3 s. Build this.

### On-screen captions
- Roman Urdu, word-timed to the voice.
- About 3 words on screen at a time, lower third, bold white (Arial Bold style), thick dark outline.
- **The word currently being spoken turns lime.**
- Break chunks at sentence ends, commas and pauses.
- Keep clear of Instagram's own buttons at the bottom and right.

### End card
- 2 seconds, charcoal background, logo, "Follow" in white and "@loosegravel360" in lime.

### Music
- A fresh instrumental per reel, generated to match the mood. Northern-Pakistan flavour: rubab or plucked strings, frame drum. **No vocals.**
- Sits clearly under the voice: gentle ducking (dips about 6 to 8 dB when I speak), short fade in and fade out, final mix normalised to about −14 LUFS. In the old bot this was music volume 0.4 with a sidechain ratio of 3; 0.3 was too quiet.
- If music generation fails, render without it and tell me.

---

## 6. Caption (post text)

One copyable block, Roman Urdu / English mix like the script, max 2,200 characters:
1. **First line = the poll question** (it is the only line visible before "more"). Series reels are prefixed "Part n/N · ".
2. Two or three short lines of what the viewer learns.
3. CTA: follow or save. Series: "Part n+1 jald aa raha hai - follow @loosegravel360 taake miss na ho".
4. Disclosure line: "Visuals: AI illustration · Voice: AI", or "AI illustration + real archive photos" when real photos are used.
5. Photo and source credits.
6. **Hashtags inside the same block**, max 5, including one location tag. Pool: #northernpakistan #gilgitbaltistan #karakoram #pakistantravel #adventuretravel #visitpakistan #exploremore #mountainlovers.

---

## 7. Posting and engagement

- **Instagram Reels first** (main platform). Facebook Reels optional, off by default. **YouTube Shorts automatically after Instagram succeeds**, flagged as synthetic media, title = the approved hook (max 100 characters), description = caption (max 5,000 bytes; Urdu is multi-byte). TikTok is parked.
- A YouTube or Facebook failure must never block or undo the Instagram post. Never double-post after a crash or restart.
- **One bot per handle, with its own Meta app and its own API keys.** No sharing limits with my other channels.
- Schedule times are never on the hour or half hour. Use odd minutes (08:44, 13:03, 19:27). Minimum 60 minutes between this channel's posts.
- **Cadence: one reel a day at about 21:00 Pakistan time.** Four a day cannibalised views; two a day was still too many.
- **Instagram poll on every reel:** 2 to 4 options, max 25 characters each, and the options must literally answer the spoken poll question.
- **Comment reply drafts:** watch new comments for 7 days, draft a 1 to 2 sentence reply in the commenter's language (Roman Urdu mix or English, never Urdu script), facts from the script only, often with a question back. I approve with Send / Edit / Skip.
- Pull insights at +24 h, +72 h and +7 days per reel (views, reach, likes, comments, shares, saves, average watch time) and account-level follows per day.

---

## 8. How I want to work with the bot

- I approve from my phone. Old flow was Discord with one channel per stage (alerts, topics, scripts, images, renders, posted, comments). Use whatever your infra uses, but keep the approval points: pick topic → approve script and hook → approve voice → review render and caption → Post now or Schedule.
- **Under 5 minutes of my time per reel.**
- **Autopilot mode** as an option: the bot picks the topic, builds, and posts at the slot with no input from me. It must hold a weak reel rather than post it, pause itself on repeated failures or when spend caps are hit, and send me one daily digest.
- **My internet in Pakistan is unreliable.** Every button must acknowledge first and change state second; save state before any paid call; a network error means retry later, never "failed" and never a duplicate paid call.
- **Spend caps:** hard monthly cap on LLM spend (was USD 50, typical cost about USD 0.70 per reel) and a daily cap on ElevenLabs credits. Show me spend on request.
- Back up any file before editing it.

---

## 9. Lessons from the old bot (do not repeat these)

1. **PC dependence was the main failure source.** Laptop sleep, Windows reboots, a frozen console window and internet drops caused most missed posts. This build must not depend on my PC being awake.
2. **Autopilot reels badly underperformed my hand-approved ones:** 127 to 307 views and 4 to 6 seconds average watch, versus 1.2K to 2K views and 12 to 19 seconds. The weak point is the automatically chosen hook and visuals, not volume. If autopilot is built, the hook and the first scene need a quality gate.
3. Reach was never the problem. **Watch time and follow conversion** are. Optimise the first 3 seconds and the payoff.
4. Paid steps were sometimes run twice after interaction errors or restarts. Make every paid call idempotent.
5. Two bot processes on one token corrupted state. Enforce a single instance.
6. Caption generation failed often from token limits. Give that step enough headroom and a retry.
7. Thin headline-only screenshot crops looked bad. Always include the lead photo.
8. Instagram uploads were more reliable with a 720p copy; YouTube should get the 1080p master.
9. Several reels disappeared from Instagram and the cause was never confirmed (my deletion or a platform removal). Log removals when insights show a reel is gone.

---

## 10. What I will supply

- `logo.png` (transparent badge).
- New accounts, apps and keys as you tell me they are needed: Meta app for Instagram and Facebook, Google Cloud project for YouTube, ElevenLabs key, and whatever your review/approval channel needs.
- Later: about 1 TB of Insta360 X5 ride footage (Kalam, Swat, Badgoi Top, Kumrat), unlabelled. Parked idea: short real clips from it inside the AI reels as a bridge to the real vlogs.

Start with Step 1 (read-only) and come back with the gap list.
