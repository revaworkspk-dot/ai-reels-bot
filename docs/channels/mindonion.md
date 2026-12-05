# Mind Onion (@mindonion) - the reel format

Owner-approved format as of reel 4, 2026-12-04 ("pretty much in love with the format"). The format is frozen
enough to repeat, but it isn't in the engine yet: reels are made in a Claude session with
`brand/mindonion/compositor/`. Discord/automation comes after a few more reels (decision 115).

## Channel
- Relatable "you" feelings: old wisdom plus modern science, one step to take, built for shares, saves and sends.
- Topic mix: relationships 30 / overthinking 25 / manipulation 20 / stoic 15 / loneliness 10. Addiction has worked
  well (reels 3 and 4).
- Voice: **Christopher** (ElevenLabs `G17SuINrv2H9FC6nvetn`, `eleven_v4` with tags) sped up **1.2x** with ffmpeg
  `atempo` (v4 has no speed setting). Word timings from the TTS result are divided by 1.2.
- Length about 38-42s. Captions and cover hook are in the caption file. Sources, helplines and warnings go in the post
  caption, never on screen.

## Structure (series: THE 3-SECOND TEST + THE DECODER)
1. **Hook**: the quote itself, fully on screen from frame 0 (for example "I DESERVE ONE TONIGHT.").
2. **3-second test**: one question to the viewer ("did that sound like your own voice?").
3. **Setup**: "Three things it says, and the third one…" (an open loop).
4. **Decoder 1/3, 2/3, 3/3**: a cream card with the quote, then the voice says **"Peel it:"** and the card corner
   peels like a sticker. The flap's back is a see-through **plum onion skin with veins**. Underneath is the purple
   **PEELED** side with the real meaning. Sounds: sticky peel plus onion-skin crinkle. A counter tag sits top right.
5. **Science**: one surprising mechanism, with quick visual cuts for lists (PEOPLE / PLACES / FEELINGS).
6. **One step**: something to do in 60 seconds. Show it literally (speech bubble, phone text drawn in code).
7. **Loop**: the last line runs into the hook ("Because tonight, it'll say…" -> "I deserve one tonight."). The last
   shot drifts back to the exact opening frame. No end card, no logo slide.

## Look
- Paper-craft diorama, plum / cream / orange palette. Pop-up parallax: background plate, cut-out, soft shadow,
  torn-paper edge in front. Subtle and steady.
- **A new image about every 2.5s, about 16 per 40s reel.** No image more than twice, except the hook coming back for
  the loop.
- **Layout C**: images are generated with the bottom ~40% empty for text. Code checks each shot's cut-out mask and
  moves the caption or card to the clearest spot. One text item at a time (caption OR card). Nothing printed on faces.
- Captions: word-pop cream paper strips, **about half see-through** (alpha ~135) with a soft shadow and a thin cream outline
  on the words, so the picture shows through (owner, reel 6: "blocks shouldn't dominate"). Montserrat 900, orange highlight word.
- **Every image gets a rembg cut-out**, used as the text-placement mask even when the shot stays flat, so captions avoid
  faces and objects. Caption spots tried in order: 1440, 1600, 1720, 1290, 380, 500, 900 (the top spots sit below the tags).
- A checklist format also works (reel 6 "5 good signs"): a green SIGN n/5 badge instead of peel cards, ticks drawn in code.
  Health topics: calm and reassuring, never a diagnosis, sources and "see your doctor" in the post caption. Tags: THE 3-SECOND TEST / THE
  DECODER, top left.

## Series: PEEL THE NAME (one condition per reel, from reel 7)
"You call it… Science calls it…". Hook in everyday words -> peel card (front "YOU CALL IT: <everyday name>", back
"SCIENCE CALLS IT: <clinical name>") -> quick self-test -> why (one mechanism) -> what helps 1/3-3/3 (green badge) ->
"see a doctor" line -> save/send -> loop to the hook. Caption: sources, safety note, crisis lines, "not a diagnosis".
Done: #1 winter blues = Seasonal Affective Disorder. Next: overthinking at night = rumination.

## Images (cheapest proven: Recraft v4.1 Flash, 48 credits, set aspect_ratio 9:16 after creating the node)
- **Search the library first** (`python pipeline/library.py find ...`). Generate only what's missing.
- Prompts of 30-80 words: subject first; the light described as physics ("lamp on the table in front of him casts his
  shadow up the wall"); "bottom 40 percent plain floor"; one style anchor ("Handmade miniature diorama, Hasselblad
  500C"); a mood word. Describe what should be there, not what to avoid.
- Avoid words that could be printed as signs or labels ("a small bar" came out as a sign reading "small bar").
- Recraft refuses pills and powder: generate the scene without them, then composite library props in code.
- Word timings: if the speech status has no `words`, add a speech-to-text node fed by the TTS node and run it
  (0 credits); skip the [tag] words and divide times by 1.2 after the speed-up.
- Recraft has no reference image input, so a recurring character changes face. Use hands, backs and silhouettes, or
  paste the same face in code (`mirror_fix.py`). A reference model costs 212+ credits per image.

## Cost (reel 4)
Voice 775, 6 new images 291, 2 SFX 6; music and the rest reused from the library: **about 1,070 credits**.
