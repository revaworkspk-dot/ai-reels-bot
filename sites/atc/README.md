# Africa Trade Connect by Shortlist

Moved here from branch `africa-trade-connect` on 7 Dec 2026 (owner's decision: both brands in one repo, `sites/`). **This folder on `main` is now the source**; the old branch keeps the explainer video sources and raw stock clips (about 75 MB, not needed to serve the site).
Separate from the reels bot. Nothing in this folder is used by the bot's workflows.

- `site/index.html`: the website for atc.shortlist.ae (v1, 6 Dec 2026). One self-contained page: no build step, fonts from Google Fonts.
- `site/hero.mp4` + `site/hero-poster.jpg`: 37-second silent collage cut from seven Pixabay clips (sources in `stock/credits.json`).
- `stock/`: Pixabay candidates, contact sheet and trimmed clips, fetched by the hand-started workflow `atc-stock.yml` (input `site`, writes `sites/<site>/stock/`). Only `stock/credits.json` was moved to main.
- `site/privacy.html`, `site/404.html`, `site/favicon.svg`; `wrangler.toml` serves `site/` at **atc.shortlist.ae** (owner's decision 7 Dec: live and visible to search; the old test address atc.reva-works.com still shows the last test deploy, hidden from search) via the hand-started workflow `atc-deploy.yml`.
- Hero: a 3D globe (`site/globe.js`, three.js in `site/vendor/`): land as dots sampled from `site/countries-110m.json` (Natural Earth via world-atlas), shipping lanes as arcs of light, drag to turn. Without WebGL the page falls back to a flat globe drawn with d3-geo. Picking a country turns the globe, changes the greeting and redraws the cloth bands (kanga, kitenge, aso-oke, tibeb).
- Still to add: share image, final logo files.

Brand: Sash Red #D21F26, Sash Gold #F2B01E, Sash Green #0E8A4A, Ink #111111 (used rarely), White.
Wording rule: Africa Trade Connect is an introducer. Never describe it as lending or providing letters of credit.
