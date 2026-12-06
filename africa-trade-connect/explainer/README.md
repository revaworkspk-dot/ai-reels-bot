# ATC explainer reel (6 Dec 2026)

A 76-second vertical explainer: how a trade finance partner closes the gap between a supplier who wants paying at
shipment and a bank LC that pays months later, and where Africa Trade Connect fits.

- `atc-explainer-reel-1080x1920.mp4`: the Instagram reel (1080x1920, 30 fps, captions burnt in).
- `atc-explainer-web-720x1280.mp4` + `explainer-poster.jpg`: smaller copy for the website pop-up.
- `script.txt`, `music-prompt.txt`: what was sent to ElevenLabs. `voice.mp3` (the owner's cloned voice, eleven_v4), `words.json` (word timings), `music.mp3`.
  Made once by the workflow `atc-audio.yml` on main; it never regenerates a file that exists.
- `src/`: `build.py` writes the animation page (every element is positioned from the narration time), `render.py` films it scene by scene.
  It needs the fonts (Bricolage Grotesque, Instrument Sans from @fontsource), the d3 files in `site/vendor/` and `site/countries-110m.json` beside it.

Wording follows the ATC rules: introducer only, partners not named, no fee to the importer.

## Version 2: collage (7 Dec 2026)
Full restyle in an African print and cut-paper collage look. The 14 backdrops in `img/s01.jpg … s14.jpg` were made once in
ElevenLabs (gpt-image-2.5-sunburst, 9:16, 7,252 credits, about USD 1.20) from one reference image; do not regenerate them.
Same `voice.mp3` and `music.mp3`. `src/build.py` writes the page (one backdrop per narration beat, paper tags, dot map,
end card); `src/render.py <0-7>` films each segment. Mix as before (voice delayed 0.4 s, music at 0.13).
