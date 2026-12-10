# Lessons: problems seen in real reels and how they were fixed

Every problem the owner or the automatic checks found in a real reel, with its fix and who it applies to.
**Engine** = fixed in shared code, every channel (AI, Shortlist, future ones) gets it automatically.
**Channel** = a choice in `channels/<id>/`, only that channel. Read this before changing visuals, captions or prompts.
Per-reel QA + frame-review notes are also appended automatically to `state/<channel>/lessons.jsonl` in R2
(AI channel: `state/lessons.jsonl`) so recurring problems can be spotted and turned into rules.

| Problem seen | Fix | Scope | Decision |
|---|---|---|---|
| Voice read "DIFC"/"ADGM" as words; captions showed "difc" | Per-channel pronunciation list (spell / word / say), captions keep written form | Engine + Shortlist list | 59 |
| "DM US SETUP" read as "D.M. U.S." | "US" after a verb is the pronoun | Engine | — |
| Text slide said "DIFC VS ADGM" while voice said "and" | Logo fallback: real photos first; text joined like the line | Engine | 61 |
| Logos for acronyms (DIFC) not found | Match the full Wikipedia name | Engine | 61 |
| Mistakes only noticed after watching | Pre-publish QA + Claude frame review on every reel, notes on the video card | Engine | 60, 62 |
| Sticker covered a title / article text | Stickers never cover text (only `placement: on` jokes) | Engine | 62 |
| "GULF BREAKING" badge twice on the cover | Overlay badge waits until the cover is gone | Engine | 63 |
| Wide logo cut off at the frame edge; labels off screen, overlapping photos | Collage slots with fixed widths; labels wrap/shrink | Engine | 63, 71 |
| Generic stock AI images (café hands, law books) | Real visuals first; literal UAE scenes only | Shortlist | 63 |
| "Save this" end card + "DM us SETUP" felt like nonsense | Brand end slate (blurred last picture, logo animation, reel-specific question, Talk to Shortlist), bridge line in narration | Shortlist (engine supports any channel) | 64 |
| Highlighted text too small to read | 2x captures, tight phrase box, zoom onto the phrase | Engine | 65 |
| Redo visuals re-recorded the approved voice | Redo keeps voice + music | Engine | 66 |
| Logo with solid background = white box | Background keyed out; blank badges skipped | Engine | 67, 69 |
| Old reels stuck with old mistakes | Free re-edit from saved media with current rules; targeted `fix` per shot | Engine | 68, 77 |
| Glowing white/yellow boxes (failed sticker cut-outs) | Blank-box stickers rejected, also from the library | Engine | 70 |
| "British passport" in a China-Dubai story (picture + sticker) | Document stickers generic; Shortlist pictures: story's own subjects, no foreign documents | Engine (stickers) + Shortlist (pictures) | 72, 75, 77 |
| Fix aimed at the wrong shot (frame-review times are rounded) | Re-edit searches around the time | Engine | — |
| Picture replaced but sticker stayed on the new face | Stickers re-placed after a picture swap | Engine | 78 |
| Source labels on screen | Sources only in the caption | Engine (both channels) | 73 |
| Palette too dark | Palette mock-ups before choosing; Shortlist = champagne navy | Engine tool + Shortlist choice | 74 |
| All cut-outs arrived the same way | Slide up / roll in / drop in / swing in, slam on twists | Engine | 76 |
| Cover cards empty in Discord | Covers attached as images | Engine | 78 |
| QA flagged numbers said in words | QA understands spoken numbers | Engine | 78 |
| Cancelled run posted "failed" | Only real failures post | Engine | — |
| Picture showed a sister organisation (Dubai Chamber of Commerce for Dubai International Chamber) | Writer + critic: every brand/person/place shot names EXACTLY what the line says, else the org's own website | Engine | 83 |
| Passport of the wrong country | Documents in AI pictures are allowed (owner liked the red Chinese passport) but must belong to the story's own country, closed | Engine + Shortlist | 84 |
| Highlighted article line cut off at the capture edge | Capture centred on the phrase; highlight dropped if it would touch an edge | Engine | 83 |
| Chinese people + a passport in every shot of a later reel | The image style carried an example + a passport rule ("Chinese founders in a China-Dubai story") into EVERY picture prompt; removed. Rule now: people match the nationality of who that beat is about, named in the prompt; no nationality named = Dubai's mixed business community. Critic checks each beat, never carries one beat's nationality to another | Engine + Shortlist | 87 |
| Opening hook card stayed ~6s (long first beat + slower voice) | Engine: look.json hook_seconds / max_shot_seconds split a long shot at the next word into a second cut of the same picture with another camera move (hook text card ends, captions show). Shortlist: hook 2.6s, other pictures 4s; hook beat ≤8 spoken words. AI channel unchanged (unset) | Engine + Shortlist | 88 |
| Series badge (GULF BREAKING) stayed on the brand end slate | Badge hidden during the outro, like on the cover | Engine | 88 |
| Invented AI people shown at a named real signing | Critic: real events use their own photo/page/logos, or an AI detail without faces | Engine | 89 |
| AI picture showed the wrong region for the line (Gulf map for "selling into America") + garbled labels | Critic: place match per beat; AI prompts never ask for readable writing; Shortlist image style bans signs/labels/maps with writing | Engine + Shortlist | 89 |
| Every reel cut the same way | Named edit styles chosen by format, owner override with /dial edit and /dial pace | Engine + Shortlist | 89 |
| Website / article text cut off at both edges | Push-in capped so the page never grows past the frame; pages wider than 1200px captured at their own width | Engine | 90 |
| Highlighted headline washed out on a pale photo | Highlight mode chosen from the capture's pixels: marker (dark on light), outline (light on photo), none (no contrast); spotlight dims the rest of the page | Engine | 90 |
| Owner needed Claude to repair single shots | `/fix` command in Discord (new AI picture / real photo / redo) on the latest reel | Engine | 90 |
| Page shots dim all over, no highlight, barely moving ("dead frames") | Cookie/newsletter pop-ups + dark backdrops were captured over the page; the new contrast check then dropped the highlight. Captures now remove fixed overlays, wait for fade-ins and retry once; pages without a highlight glide slowly. `/fix change:pages` re-captures all pages of a reel for free | Engine | 92 |
| "ADGM" photo search returned Agdam (a ruined town in Azerbaijan) | Channel `search_aliases` expand acronyms in every photo/logo search (ADGM → Abu Dhabi Global Market, DIFC, DMCC, FSRA…) | Engine + Shortlist | 92 |
| Serif stat number '11' read as roman 'II' | Theme numberFont: body (Shortlist) - big stat numbers in Inter | Shortlist | 92 |
| /fix replaced only half of a split shot (bad photo stayed on screen) | A fix replaces every neighbouring cut of the same picture | Engine | 92 |
| Voice said 'A-E-D' for some amounts; captions showed AED | Dirhams everywhere (bible + safety net + stat slides) | Shortlist | 93 |
| A list ('licence, premises, bank accounts, capital') sat on one generic page for 5s | Lists mandatory: one sticker per item on its word; critic rejects pages that don't state the line | Engine | 95 |
| Storyboard commit left a stray quote in make-reel.yml - GitHub rejected the file (every run would fail) | tests/test_workflows.py checks quotes/brackets in every workflow expression + the 25-input limit | Engine | 96 |
| Storyboard Redo ran as the AI channel and crashed | Buttons in a thread report the thread id - Worker now maps a thread to its parent channel; shot spec 'shot:<i>:<kind>' parsed | Engine | 96 |
| Storyboard comment box 'didn't respond' | Discord limits modal labels to 45 chars - label shortened, example moved to the placeholder; test checks the limits | Engine | 96 |
| Same real photo on three storyboard cards (Jafza searches all fell through to one usable image); 🔁 Redo couldn't change a photo | Photo picker skips any photo already in the reel (URL + perceptual fingerprint); 🔁 Redo on a real photo gives the next different one from the same search | Engine | 100 |
| Owner's quick storyboard taps silently cancelled (GitHub keeps one waiting run per concurrency group) | Storyboard jobs named "board <id> · <change>" and wait for earlier ones themselves - nothing is dropped | Engine | 101 |
| 🎬 Render button got lost in the thread after changes | After every change the Render message is deleted and re-posted at the bottom with the change count | Engine | 101 |
| Cover hero was a blank paper sheet with a wax seal; storyboard cover card had only Keep | Cover card gets New cut-out / Change with my comment / No cut-out; paper/document objects are never a cover hero | Engine | 103 |
| Shortlist felt dark and dated ("old classic corroded surfaces") | Swiss editorial light mode in the renderer + bright real place photo on covers | Shortlist (+ engine light mode) | 104 |
| "11,000+" ran off both edges | Stat numbers shrink to fit the frame by length | Engine | 104 |
| Script read like notes: bare prices ('Seven hundred dirhams.'), spoken Myth/Reality/First-Second labels, unknown acronyms (ORN/BRN) | Shortlist 'Writing for the ear' rules; Polish can't add numbers/labels/acronyms; acronyms spoken in full, shown short on screen | Shortlist | 106 |
| Publish said "🚀 Published" (green) even when every platform failed; job stayed green | ❌/⚠️ titles, plain reasons, retry button for failed platforms only, job exits red | Engine | 107 |
| Wrong-place real photos (Festival City / Gulfood stand for Jafza) | Claude checks each real photo against the search + spoken line before use | Engine | 107 |
| A make-reel run sat 47 min in "Install Python deps" (apt-get ffmpeg hung) | scripts/apt-install.sh: 4-min cap per try, 3 tries; playwright deps install capped | Engine | 107 |
| Render 19 min; one 4-second stretch with a photo cut-out took 8 min | Stacked CSS drop-shadow outlines replaced by one SVG filter (5-7x faster on those shots) | Engine | 108 |
| Scripts kept saying "number one…", "before… after…" - sounded like AI, not a person | Removed the countdown / before_after formats that asked for it; writer + critic "human voice" rule bans spoken structure labels and stock AI phrases | Engine + both channels | 109 |
| Format was drawn at random before the writer saw the story, so single stories got forced shapes | Writer chooses the format that fits the story (rotation only breaks ties); AI briefs carry no quoted template lines; free signpost check sends leftovers back to the critic | Engine + AI formats.json | 110 |
| Smart Gates script ended on two overlapping sales lines ("From our desk: landing for setup meetings?…" + "Setting up your Dubai company this winter?…") and used "Question? Answer." three times | Desk tip and bridge must differ or merge into one line; max one Question?-Answer. pair after the hook (prompts + code check) | Shortlist + Engine | 112 |
| Voice said "over twelve point two million passengers"; filler like "Plenty of them could…" | Round numbers for the ear (exact only when the figure is the point), stat card matches; cut filler - writer + critic + code check, all channels | Engine | 113 |
| Mind Onion: text sat on faces/hands; machine paper slip collided with captions | Layout C: images keep the bottom ~40% empty; code moves each caption/card to the clearest spot using the cut-out mask; one text item at a time | Mind Onion (prototype) | 115 |
| Mind Onion: same image 3-5 times in a row felt redundant | New image about every 2.5s (~16 per 40s reel), max twice each except the loop | Mind Onion | 115 |
| Mind Onion: the "mirror" man and the hook man were different people | Free fix: paste the hook man's face into the mirror in code; new shots use hands/backs/silhouettes | Mind Onion | 115 |
| Recraft printed the prompt words "small bar" on a sign | Avoid sign-like words in prompts; repaint signs in code | Mind Onion | 115 |
| Shadow on the wall didn't belong to the seated man | Prompt the light physically (lamp in front of him casts HIS shadow up the wall) | Mind Onion | 115 |
| DMCC storyboard: 'Real photo: Almas tower' gave an aerial of JLT under construction; a redo gave a ribbon-cutting at 'DMCC Luxury Innovation Centre' - both passed the photo check; the real Almas Tower photo on Commons was dropped as '60px too small' | Wikimedia thumb links upgraded to the full file; photo check: a named building must be the clear main subject (no district aerials / construction / other towers / indoor), event photos only when the line is about the event | Engine | 115 |
| DMCC storyboard: 🔁 Redo on website shots captured the same page again - nothing changed | Redo looks for a different official page stating the line, else a real photo | Engine | 116 |
| Mind Onion reel 6: captions covered faces; solid cream blocks dominated the frame | Cut-out of every image used as the placement mask (flat shots too), more caption spots incl. top; strips ~50% see-through with outlined words | Mind Onion | 115 |
| Recraft set as Shortlist image model - every picture/sticker failed (422): the ElevenLabs image API only offers gpt-image-*, gemini-* and seedream-5-lite/pro; Recraft is app-only | Shortlist on gemini-3.1-flash-lite-image (about half price); check the API's model list before switching | Shortlist | — |
| Mind Onion reel 7: speech status returned no word timings (captions need them) | Run a free speech-to-text node on the TTS node (Scribe, 0 credits) and use its `words`; silence-based guessing drifted | Mind Onion | 115 |
| Credit summary counted every generated sticker at a fixed 330 even on the cheaper flash-lite model (DIFC reel: 6 stickers = 1,980 of the 4,004 shown) | Sticker cost uses the channel's image_credits | Engine | — |
| Every reel paid again for pictures/music/photo searches another reel or channel already had | Shared library: photos + music shared by all channels, AI pictures reused inside their channel; Claude checks each reuse | Engine | 119 |
| Three Shortlist reels in a row ended on "That's exactly what we map for clients" (the bible's own example, copied) - a pitch even on an airport topic | No spoken pitch by default; slate + caption carry the CTA; pitch only on service topics, fresh words; stock sign-off banned in the phrase list | Shortlist (+ engine list) | 120 |
| Page captures with tiny/garbled text, ads, or a highlight contradicting the voice ("over 130" vs "146") - top digest note on both channels | Claude checks each capture (highlight drawn in); unfit -> other official page -> graphic -> photo | Engine | 122 |
| AI shot pictures with garbled lettering / broken shapes | Claude checks each; one paid retry | Engine | 122 |
| Big 'VS' used for a deal or "either works" | versus/logo_vs only for real rivalry; else collage (writer + critic) | Engine | 122 |
| A new shot opened on the previous line's caption word | Caption linger ends at the next cut | Engine (renderer) | 122 |
| Static ads: headline and copy sat on people's faces; wide photos were cropped so the people fell out | Ad layouts detect faces (YuNet, `brand/models`), crop to keep the most heads whole, move side text to the free side, and make no ad when the photo has no free side (owner: no substitute ads); every ad is audited and flagged on the sheet | Engine (`pipeline/ad_layouts.py`) | 136 |
| A good photo (e.g. a landmark) was avoided after its first use: the library ranked less-used photos first, a reel never showed the same photo twice, and the reuse check rejected "loose" fits | Library ranks the best match, then the most-used; a photo may return later in a reel (never on two shots in a row; re-edits avoid only the neighbouring shots); reuse check judges only the fit with the new line | Engine | 137 |
| A cut-out could keep parked cars, people or a chunk of background, or lose part of the building: only a pixel test judged it | Claude looks at every finished cut-out on flat grey (`vision.check_cutout`: subject alone, whole, clean edges) in the library sync and ad_make; a failed one is not used | Engine | 139 |
| Carousel slides (post 1, 10 Dec): word matching put a foreign bank tower and an ADGM photo on slides about formation and residency, and three slides came out type-only | A word-matched Library photo is used only if Claude agrees it fits the slide; otherwise an owner-approved AI picture (Claude writes a literal Gulf scene) | Engine | 152 |
| Studio, New post (owner, 10 Dec): the button opened the full post form (title, hook, caption, script, slides...), so a person had to write almost the whole post; and there was no easy way to drop reel topics or post ideas | New post asks only for a steer (optional comment, kind, how many) and the AI suggests fresh undated ideas under "New ideas", each with Write this one (the AI writes it) and Remove; removed ideas are listed to the AI so they are not suggested again. Reel topic ideas get Remove too (a Desk mark, no bot run). Hand-writing stays under Write one myself | Desk | 162 |
| Shortlist reels still used the old Swiss editorial look (blue/amber, Cormorant + Inter) after the house brand went live on posts and the website; the renderer did not even load the brand fonts | Reels use the house brand: red #C8001E/ink/white, Source Serif 4 + Source Sans 3 loaded in the renderer, the red tab hanging from the cover, red text for highlighted words (cover and hook), thin red rule on the cover card, end slate with the red S. icon and tab kept in colour (`outro.keep_colour`) | Shortlist (renderer options are engine, off by default) | 163 |
| Cover (test reel, 10 Dec): the series badge ("SETUP IN 60 SECONDS") sat top-left in red right under the new red tab, so it looked glued to the logo | With a brand tab the series is a red sentence-case kicker inside the white cover card, above the words; no badge at the top | Engine (light covers with a tab) | 163 |
| Carousel "UBO in plain English" (10 Dec): approved before its slides were made, so Make the slides and AI pictures disappeared (they only show on ideas and drafts) and the post had no pictures | A carousel cannot be approved until its slides are made; an approved carousel with no pictures gets Make the slides back, which returns it to draft for a fresh approval | Desk | 164 |
| Owner put videos and photos in the Downloads > Desk Library folder and waited for them in the Desk; the folder never syncs, and the Library took photos only | Library > Add and the extension take videos (MP4/MOV/WebM up to 95 MB) into the Desk's own bucket; the sync tags them from stills; reels use a matching clip first (before photos and AI pictures). The Library's Add button and the answer say the folder is not watched | Desk + engine | 165 |
| Script check (11 Dec, Dubai vs Singapore vs Hong Kong tax): "numbers too precise" flagged AED 375,000, the legal corporate tax threshold, and came back after every Polish (the writer rightly kept it); the warning was also filed under "announces its structure" | A figure one of the reel's cited sources states (a threshold, a rate) counts as exact on purpose and passes; other over-precise numbers get their own warning line | Engine | 166 |
| Library (11 Dec): no way to see only videos or only photos, or only vertical or landscape ones | Two filters beside the search: Photos and videos / Photos / Videos, and Any shape / Vertical / Landscape (from the size the bot measured) | Desk | 165 |
