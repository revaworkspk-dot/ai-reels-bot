# shortlist.ae — new website (phase 1)

Static site (Astro). Plan and decisions: `docs/channels/shortlist-website-plan.md`. **Not live**: the current
shortlist.ae is a separate hand-uploaded Cloudflare Pages project and stays untouched until the owner switches.

- `src/site.js`: phone, WhatsApp, enquiry-form link, navigation - change them here only.
- `src/styles/global.css`: the design system (navy / cream / gold, Bodoni Moda + Hanken Grotesk, self-hosted fonts; owner's choice 7 Dec 2026).
- `src/pages/`: pages. `src/content/guides/*.md`: one Markdown file per guide (front matter: title, description,
  topic, lesson, takeaways, updated, optional reel number).
- `npm install`, `npm run dev` (local), `npm run build` (output in `dist/`).

Built so far: home, `/setup/`, one guide. Other navigation links are placeholders until phase 2.
Facts on setup pages and guides are general guidance and need the owner's review before going live.
