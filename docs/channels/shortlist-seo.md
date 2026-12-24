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
| Address | "Dubai, United Arab Emirates" only | X2 Tower, JLT on contact page, footer and structured data (Innovation One, DIFC 15-20 Dec) |

## Owner steps (direct links)

1. **www to shortlist.ae (301)**: open https://dash.cloudflare.com/?to=/:account/:zone/rules/redirect-rules , pick the
   Shortlist account and the shortlist.ae zone, Create rule, template "Redirect from WWW to root", Deploy.
2. **Google Search Console**: https://search.google.com/search-console/welcome , choose **Domain**, type `shortlist.ae`,
   and let it verify through Cloudflare (it offers "Verify with Cloudflare"; otherwise add the TXT record it shows
   at https://dash.cloudflare.com/?to=/:account/:zone/dns/records ). Then Sitemaps:
   https://search.google.com/search-console/sitemaps?resource_id=sc-domain:shortlist.ae , add `sitemap.xml`, Submit.
3. **Bing Webmaster Tools** (also feeds ChatGPT search and Copilot): https://www.bing.com/webmasters , "Import from
   Google Search Console" (one click once step 2 is done). Sitemap is imported with it.
4. **Google Business Profile** (Maps): see "Address and Google Maps" below.
5. Send Claude the links of the firm's public profiles (Instagram, LinkedIn, YouTube, Facebook) for `SITE.social`.

## Address and Google Maps (owner, 15 Dec 2026)

Owner's choice (20 Dec 2026, decision 250, replacing Innovation One, DIFC used 15-20 Dec): the site, structured data
and Google Business Profile show **Office No. 304-17, 3rd Floor, Jumeirah Bay, X2 Tower, Plot No. JLT-PH2-X2A,
Jumeirah Lakes Towers (JLT), Dubai** (JLT is in the DMCC free zone). The site names the legal entity as Shortlist
Consultancy FZE and never claims DMCC or DIFC registration; DIFC/ADGM stay the advisory focus. Since 24 Dec (decision 300) the licence address **Al Shmookh Business Center, One UAQ, UAQ Free Trade Zone, Umm Al Quwain** is shown as the "Registered office" (footer, contact page, schema); the Maps sign for UAQ is `print/shortlist-office-sign-a4.pdf`. Use this exact address, the name "Shortlist" and
+971 50 566 3645 everywhere (Business Profile, Bing Places, directories, LinkedIn).

Getting on Google Maps:
1. Open https://business.google.com/create , business name **Shortlist** (no extra keywords), category
   "Business management consultant" (secondary: "Corporate office", "Business to business service"),
   "Yes, I have a location customers can visit", enter the JLT address, phone, website https://shortlist.ae .
2. Verification: Google usually asks for a **video** recorded on the spot in one continuous take: the street or
   tower outside, the way in to office 304-17 on the 3rd floor, a **Shortlist sign or plaque** at the office, and something only the
   business holds (keys to the office, a Shortlist document or the work area). Without a Shortlist sign at the door
   verification usually fails, so put up a plaque first.
3. Hours: only hours when someone from Shortlist is really there (or "by appointment" by keeping hours short).
4. After approval: add services (DIFC and ADGM foundations, company setup, wills...), photos of the real office and
   team, and ask real clients for reviews. Never buy or swap reviews.
Risk to know: Google may suspend a profile if the address is found to be another company's office with no
Shortlist presence. If verification fails, switch to a service-area profile (address hidden, "serves UAE").
Bing Places: https://www.bingplaces.com (import from Google once verified).

## Directories and mentions (ongoing)

Same name, address and phone everywhere: the free-zone authority's member directory, the Dubai Chamber directory,
LinkedIn company page, Clutch / GoodFirms style business directories, and partner listings with banks or free zones
the firm already works with. Earn mentions with useful guides that others link to. No fake reviews: ask real
clients for Google reviews after a finished job.

## Content plan (this month)

Six question guides, facts sourced from official pages (free-zone authorities, DIFC Courts, ADGM Courts, FTA, ICP),
each with 3-5 `faqs`, reviewed by the owner before publishing. **Written 15 Dec** (on the preview): `mainland-or-free-zone`,
`uae-free-zone-company-cost`, `uae-golden-visa-founders-investors`, `uae-corporate-tax-registration`,
`difc-wills-steps-documents`, `uae-business-bank-account-documents`; `free-zone-company-mainland-trade` gained Dubai
Executive Council Resolution No. 11 of 2025. Facts checked 15 Dec: DIFC wills age 18+, video registration, AED 10,000 /
15,000 incl. probate order (difccourts.ae/services/wills-service/full-will/); small business relief to 31 Dec 2029
(Ministerial Decision 131 of 2026). The free-zone cost and bank guides give no prices (none sourced). Topics were:
1. How much does a UAE free-zone company cost, and what is in the price?
2. Mainland or free zone: which one fits your business?
3. The UAE golden visa for founders and investors: routes and documents
4. UAE corporate tax registration: who must register and by when
5. DIFC wills: steps, documents and what happens after registration
6. Opening a UAE business bank account: the documents banks ask for

Reels and posts link back (**built 15 Dec**, decision 221): each Shortlist caption and Studio post gets "📖 Full guide: <page>" above the footer, chosen by `pipeline/site_links.py` from the profile's `caption.site_links` phrase list. Add phrases there when a new guide or page goes live; `tests/test_site_links.py` checks every listed page exists.

## Reels become articles (owner's idea; **built 15 Dec**, decision 223)

Every approved Shortlist reel also becomes a full blog-style guide in `sites/shortlist/src/content/guides/`:
1. After the script is approved, a writer step drafts the article from `script.json`, the reel's sources and the bible
   (no invented facts, every figure tied to a source, house style, "not a law firm" note), with `reel: T-<n>`,
   takeaways and `faqs`.
2. The draft appears as a card in Discord `#shortlist` and in the Desk Studio: Approve / Edit words / Skip.
3. Approved articles are committed and go to the preview; the live site is updated in batches after the owner's yes.
4. The reel caption links to the article (the `reel: T-<n>` guide wins in `pipeline/site_links.py`).

Pictures (owner, 15 Dec 2026, decision 222): 1 lead picture (under the title, also the article's og:image and
Article `image`) + up to 3 inside, next to the paragraph they illustrate. Allowed: reel pictures that passed the photo
check AND allow web use - Commons/Openverse free-licence photos with the credit line (photographer, licence, source
link, as `src/components/Photo.astro` shows), Library photos marked own/bought, AI pictures only for abstract ideas,
and official logos of bodies the article names (small, only beside that body's mention). Never: website screenshots,
stickers, covers, search-found photos. Files are copied into the site (`public/guides/<slug>/`) as WebP, sized, with
descriptive file names (`difc-courts-building-dubai.webp`), alt text and caption written from the photo check's
description, width/height set and lazy-loaded below the lead.

## DIFC and ADGM positioning (owner, 15 Dec 2026)

Owner: take DMCC out, lead with DIFC and ADGM for structures, foundations, trusts, SPVs and succession planning.
Done on the preview: new page /structuring/difc-adgm/, DIFC/ADGM wording on home, About, Structuring, Corporate
structuring, Private client, structured data and llms.txt; DMCC removed from experience lines, the home figures and
the ticker. The Find-your-structure questionnaire still lists DMCC as one free-zone option for clients (advice, not
a claim about us). No new experience figures were invented: a line such as "N years / N foundations in DIFC" needs
the owner's real numbers. Shortlist is described as not a trustee: trusts go through licensed trust companies.

## Published government fees (owner, 15 Dec 2026, live)

On /structuring/difc-adgm/ ("What the authorities charge") and in llms.txt, with the indicative note (fees confirmed
against the current tariff before work starts). Sources: DIFC Registrar of Companies table of fees DIFC-CS-GL-03
Rev. 16 (30 July 2026, PDF sent by the owner; difc.com blocks automated visitors), ADGM Registration Authority
overview of fees (January 2025), ADGM Government Services fee schedule (26 June 2026, PDF from the owner), ADGM Courts
notary fees (May 2023), DIFC Courts Full Will page. Shortlist's own fee is never published: agreed case by case
(owner). No comparative "cheaper than other CSPs" claim; wording is "boutique fees, agreed in writing".
Refresh when a new fee table is issued.
