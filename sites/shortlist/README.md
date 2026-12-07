# shortlist.ae — new website (phase 1)

Static site (Astro). Plan and decisions: `docs/channels/shortlist-website-plan.md`. **Not live**: the current
shortlist.ae is a separate hand-uploaded Cloudflare Pages project and stays untouched until the owner switches.

- `src/site.js`: phone, WhatsApp, enquiry-form link, navigation - change them here only.
- `src/styles/global.css`: the design system (navy / cream / gold, Bodoni Moda + Hanken Grotesk, self-hosted fonts; owner's choice 7 Dec 2026).
- `src/pages/`: pages. `src/content/guides/*.md`: one Markdown file per guide (front matter: title, description,
  topic, lesson, takeaways, updated, optional reel number).
- `npm install`, `npm run dev` (local), `npm run build` (output in `dist/`).

- `src/content/pages/*.json`: one file per page, a list of blocks (hero, split, cards, steps, prose, diagram, photo, cta)
  rendered by `src/components/Blocks.astro`. Pages carried over from the old site keep the owner's wording.
- `src/components/Diagram.astro`: the hand-drawn diagrams (`structure`, `reach`, `year`).
- `src/components/Photo.astro` + `src/photos.json`: real-place photos with credit and licence. **Empty for now**:
  Wikimedia Commons rate-limited the build session on 7 Dec 2026. Pages may name a photo id before it exists.
- `public/_redirects`: every old `.html` address to its new page (Cloudflare Pages format).
- `public/js/find-your-structure.js`: the structure selector's questions and scoring, carried over unchanged.

Built: 34 pages - home, business setup (hub + mainland, free zone, offshore, golden visa, bank account), structuring,
wills and succession, compliance, Africa Trade Connect, guides (5), selector, about, who we help, contact, legal.
Owner rules: no generic or AI-looking fonts or visuals; real place photography and drawn diagrams only; no prices.
Home hero (v2, 7 Dec, after the owner called v1 'very basic'): a silent 40 s film of 14 Pixabay clips in four chapters (Set up, Structure, Comply, Pass on - people, paperwork, trade and place, not only skylines; three AI-looking clips were rejected). The chapter rail under the headline follows the film (script at the end of `src/layouts/Base.astro`; chapter start times are `data-t` in `src/pages/index.astro` and must match the cut). Stills of the film sit behind section headings (`stillFor` in `src/site.js`) and on the three doors. Top strip links to the ATC site; a Team sign-in link appears when `SITE.deskLive` is true. Earlier v1 note: five Pixabay clips of Dubai (`public/media/hero.mp4`, sources and credits in `stock/`, fetched by workflow `atc-stock.yml` with site=shortlist).
Privacy and Terms: owner chose (7 Dec) to publish the old site's placeholder wording; the fuller drafts wait in `drafts/` for counsel.
**Live on shortlist.ae since 7 Dec 2026** via workflow `shortlist-site-live.yml`. Still open: owner review of setup facts; counsel review of the legal drafts; more photos; ATC wording follows the rules in the private ATC handover (introducer only).
