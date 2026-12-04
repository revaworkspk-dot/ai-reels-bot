# Mind Onion compositor (prototype)

The scripts that made reel 4 "Decode what relapse says". They aren't part of the bot's engine yet.
They run locally in a Claude session. Port them into the engine once the format is frozen (see
`docs/channels/mindonion.md`).

- `comp.py`: the whole reel. Pop-up paper parallax (background plate + cut-out + shadow + torn edge),
  smart text placement (layout C), decoder cards, loop seam. Shots, captions and cards are the `SHOTS`, `CAPS` and
  `DEC` lists, timed from `words.json` (ElevenLabs word timings divided by 1.2 for the 1.2x voice).
  Run `python3 comp.py` (all frames) or `python3 comp.py 0 120 240` (check frames). Output goes to `fr/`.
- `peel.py`: the sticker-corner "Peel it" with an onion-skin underside (plum, veins, slightly see-through).
- `audio.py`: voice + ducked music + room tone + SFX from `events.json`, giving `mix.wav`.
- `mirror_fix.py`: an example of fixing character consistency for free (pastes the hook man's face into another
  image's mirror).

Inputs: `img/` holds library images and cut-outs (`python pipeline/library.py find ...`, files at
media.reva-works.com/library/mindonion/), plus `sfx/`, `fonts/` (Montserrat 700/800/900 and Cormorant 700 TTF),
`voice.mp3` and `words.json`. Encode with
`ffmpeg -framerate 24 -i fr/f%04d.png -i mix.wav -c:v libx264 -crf 19 -pix_fmt yuv420p -r 30 -c:a aac out.mp4`.
