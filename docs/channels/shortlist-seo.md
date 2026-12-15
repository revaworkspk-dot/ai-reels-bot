# Shortlist SEO and AI answers (decision 218)

Goal: Shortlist gets suggested in Google, in Google Maps and in AI assistants' answers (ChatGPT, Gemini, Claude,
Perplexity, Google AI Overviews) when people ask about UAE company setup, free zones, wills and compliance.

## Audit (15 Dec 2026)

| Area | Found | Now |
|---|---|---|
| www.shortlist.ae | No longer 522: answers 200 with the same pages (canonical points to shortlist.ae) | Owner step 1: a 301 to shortlist.ae |
| robots.txt, sitemap.xml | Both 404 | Built: `public/robots.txt`, `src/pages/sitemap.xml.js` (35 pages, guides with lastmod) |
| Canonical, Open Graph | Canonical on every page, one shared OG image | Unchanged. Guides now `og:type article` |
| Titles | Short ("Golden visa \| Shortlist") | `seo_title` per page in `src/content/pages/*.json` (the crumb and heading keep the short name) |
| Structured data | None | One schema.org graph per page in `src/layouts/Base.astro`; Article (+FAQPage when `faqs` is set) in guides |
| AI assistants | Nothing machine-friendly | `/llms.txt` (built from the content), "At a glance" block on /about/ |
| Speed (phone, home) | 5.75 MB, 5 MB of it the film | 2.85 MB (phone-size film `hero-sm.mp4`), poster preloaded, CLS 0 |
| 301s from old site | 23 rules in `public/_redirects`, working (checked /about.html) | Unchanged |
| Prices, timelines | None on any page | Waiting for the owner's figures |
| Address | "Dubai, United Arab Emirates" only | On hold, see "Address" below |

## Owner steps (direct links)

1. **www to shortlist.ae (301)**: open https://dash.cloudflare.com/?to=/:account/:zone/rules/redirect-rules , pick the
   Shortlist account and the shortlist.ae zone, Create rule, template "Redirect from WWW to root", Deploy.
2. **Google Search Console**: https://search.google.com/search-console/welcome , choose **Domain**, type `shortlist.ae`,
   and let it verify through Cloudflare (it offers "Verify with Cloudflare"; otherwise add the TXT record it shows
   at https://dash.cloudflare.com/?to=/:account/:zone/dns/records ). Then Sitemaps:
   https://search.google.com/search-console/sitemaps?resource_id=sc-domain:shortlist.ae , add `sitemap.xml`, Submit.
3. **Bing Webmaster Tools** (also feeds ChatGPT search and Copilot): https://www.bing.com/webmasters , "Import from
   Google Search Console" (one click once step 2 is done). Sitemap is imported with it.
4. **Google Business Profile** (Maps): https://business.google.com/create , only after the address question is settled.
5. Send Claude the links of the firm's public profiles (Instagram, LinkedIn, YouTube, Facebook) for `SITE.social`.

## Address (on hold)

The owner offered the DIFC office of another company (where a shareholder is a director): Innovation One, DIFC.
Before it is used anywhere:
- Google Business Profile needs the business itself to meet clients at that address in its stated hours, with its
  own sign; another company's office or a shared desk usually leads to suspension.
- The address must match Shortlist Consultancy FZE's trade licence for directories and free-zone listings; a DIFC
  address for an FZE licensed elsewhere can also read as a DIFC-regulated firm.
Safe options: the address on the FZE licence, or a service-area profile (address hidden, "serves UAE").
Once confirmed, set `SITE.address` in `sites/shortlist/src/site.js` and use the same name, address and phone everywhere.

## Directories and mentions (ongoing)

Same name, address and phone everywhere: the free-zone authority's member directory, the Dubai Chamber directory,
LinkedIn company page, Clutch / GoodFirms style business directories, and partner listings with banks or free zones
the firm already works with. Earn mentions with useful guides that others link to. No fake reviews: ask real
clients for Google reviews after a finished job.

## Content plan (this month)

Six question guides, facts sourced from official pages (free-zone authorities, DIFC Courts, ADGM Courts, FTA, ICP),
each with 3-5 `faqs`, reviewed by the owner before publishing:
1. How much does a UAE free-zone company cost, and what is in the price?
2. Mainland or free zone: which one fits your business?
3. The UAE golden visa for founders and investors: routes and documents
4. UAE corporate tax registration: who must register and by when
5. DIFC wills: steps, documents and what happens after registration
6. Opening a UAE business bank account: the documents banks ask for

Reels and posts link back: each Shortlist caption links to the matching guide or service page (`utm_source` kept).

## Reels become articles (owner's idea, plan only)

Every approved Shortlist reel also becomes a full blog-style guide in `sites/shortlist/src/content/guides/`:
1. After the script is approved, a writer step drafts the article from `script.json`, the reel's sources and the bible
   (no invented facts, every figure tied to a source, house style, "not a law firm" note), with `reel: T-<n>`,
   takeaways and `faqs`.
2. The draft appears as a card in Discord `#shortlist` and in the Desk Studio: Approve / Edit words / Skip.
3. Approved articles are committed and go to the preview; the live site is updated in batches after the owner's yes.
4. The reel caption links to the article.
Build only after the owner's go.
