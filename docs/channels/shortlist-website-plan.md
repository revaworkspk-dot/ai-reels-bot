# Shortlist website — redesign plan (with Africa Trade Connect section and guides)

> **Status (7 Dec 2026): plan only, awaiting the owner's approval. No site code written, nothing deployed.**
> Owner's choices so far: new design and content; pages = core + Africa Trade Connect section + guides; site code
> lives in this (public) repo; one CRM for both brands = the owner's own CRM (branch `atc-crm` of the private
> `reva-bot` repo), extended with a Shortlist pipeline. Public repo: no keys, no client data, no CRM address here.

## 1. The site today (crawled 7 Dec 2026)
- 24 static HTML pages on Cloudflare Pages (project `shortlistwebsite`, uploaded by hand - **no source repo**).
  Last upload 8 Nov 2026. Fonts Cormorant Garamond + Inter.
- Positioning: "UAE corporate services, structuring & wills" - a boutique firm for founders and families.
  Seven service pages, a wills cluster (DIFC, ADGM, family governance, will-or-foundation), 4 insight articles,
  a "Find your structure" tool, about, contact, privacy, terms.
- Lead capture: **WhatsApp only**. The contact form just opens WhatsApp with the message filled in; nothing is
  recorded anywhere, so an enquiry that is not sent, or not answered, leaves no trace.

### What holds it back
| Gap | Effect |
|---|---|
| The reels teach **business setup** (mainland vs free zone, licences, visas, golden visa); the site has no page for any of it | A viewer who clicks through lands on wills and governance and leaves |
| No recorded enquiries, no source tracking | Cannot tell which reel or page produced a client |
| Thin pages (about 300-480 words) and only 4 articles | Little to rank for in search |
| No proof: no numbers beyond "17+ years", no process timelines, no client types with outcomes, no team | Premium buyers get nothing to check |
| No Africa Trade Connect presence | The second business line is invisible |
| Hand-uploaded files, no repo | Every change is manual and unreviewed; no history |
| Phone number differs between the site and the reel captions (one digit) | One of them is wrong - **owner to confirm which** |

## 2. Positioning for the new site
Keep the boutique, discreet tone - it suits structuring and private clients. Add the front door the reels need:
**"Set up properly, then kept in order."** Setup brings volume; structuring, compliance and succession are the
long-term relationship. Three clear entrances on the home page: *Start a company* · *Structure and protect* ·
*Stay compliant*, plus Africa Trade Connect as its own line.

## 3. Sitemap
| Area | Pages |
|---|---|
| Home | One page: three entrances, proof strip, how we work, latest guides, enquiry |
| **Business setup (new)** | Hub + Mainland · Free zone · Offshore · Golden visa · Business bank account · By activity (e-commerce, consultancy, trading, tech, restaurant - added over time) |
| Structuring and private client | Corporate structuring and migration · Private client and family · Venture readiness (existing content, rewritten) |
| Wills and succession | Hub · DIFC wills · ADGM wills · Family governance · Will or foundation (existing, kept) |
| Compliance | Tax, compliance and regulatory · Accounting and reporting · Governance and administration |
| **Africa Trade Connect (new)** | Section at `/africa-trade-connect/`: what it is · who it is for (importers / exporters / funders) · how a deal is packaged · eligibility · enquiry form with its own fields |
| **Guides (new, replaces Insights)** | One guide per reel lesson, grouped by the channel's pillars; existing 4 articles move here. Each guide ends with the enquiry form |
| Tools | Find your structure (kept, results feed the enquiry form) |
| Company | About · Who we help · Contact · Privacy · Terms |

## 4. Leads: one form, one CRM
- One enquiry form component used on every page (short: name, WhatsApp, email, need, timeline, consent). WhatsApp
  button stays beside it.
- Each submission is **recorded first** (in the CRM), then the visitor is offered WhatsApp. Hidden fields carry
  the page, `utm_source`, `reel_id`, `pillar` and the brand (Shortlist / Africa Trade Connect).
- Until the CRM intake exists, the form posts to the Jotform already created (emails the firm) - the site can go
  live without waiting for the CRM work.
- Reels: the captions' tracked link then points at the matching guide or setup page instead of the bare form.

## 5. Design direction
- Keep the brand: Cormorant Garamond headlines, Inter text, navy / ivory / warm gold - the same family as the reels'
  Swiss editorial look, so a viewer recognises the firm.
- More substance per screen: real numbers, step timelines, comparison tables (mainland vs free zone, DIFC vs ADGM),
  document checklists. No stock photos of handshakes; place photography and diagrams.
- Africa Trade Connect shares the layout and type, with its own accent colour so it reads as a distinct line.
- Mobile first (most visitors arrive from Instagram), fast, accessible; English now, built ready for Arabic later.

## 6. Build and hosting
- Static site generated from content files (recommended: Astro) in `sites/shortlist/` in this repo. Guides are
  Markdown files, so a new guide is one file.
- Deployed to the existing Cloudflare Pages project by a hand-started GitHub workflow, to a **preview address
  first**; the live domain switches only on the owner's tap.
- Needs later (not now): a Cloudflare token with Pages edit rights saved as a GitHub Secret by the owner.
- The old site stays untouched and live until the switch; every old address keeps working (redirects).
- Kept apart from the reels engine: nothing in `pipeline/`, `render/` or `channels/` changes; the engine tests
  are unaffected.

## 7. Phases (each starts only on the owner's go)
| Phase | What | Result |
|---|---|---|
| 1 | Design system + home page + one setup page + one guide, on a preview address | Owner sees and approves the look before the rest is written |
| 2 | All core pages rewritten; old content migrated; redirects | Full Shortlist site on preview |
| 3 | Africa Trade Connect section | Second line live on preview |
| 4 | Guides: the first 10 from published reel lessons; form recording into the CRM | Search content and tracked leads |
| 5 | Go live: switch the domain, check redirects, submit sitemap | New site on shortlist.ae |

## 8. Needed from the owner
1. Which phone number is correct (site vs reel captions).
2. Africa Trade Connect in his words: who it serves, what Shortlist does in a deal, any limits or licences to state.
3. Proof that may be published: years, number of companies formed, authorities worked with, team names/photos.
4. Whether prices or "from" prices may appear on setup pages.

## 9. One repo, one environment (owner's decision, 7 Dec 2026)
Everything for both brands lives in this repo and one cloud environment, so brand, content and lead flow are shared.

| Folder | What |
|---|---|
| `pipeline/`, `render/`, `channels/` | The reels engine, unchanged. Africa Trade Connect becomes a channel beside `ai` and `shortlist` |
| `sites/shortlist/` | shortlist.ae |
| `sites/atc/` | Africa Trade Connect website at **atc.shortlist.ae** |
| `crm/` | One CRM for both brands, moved from the private `reva-bot` branch `atc-crm` |
| `shared/` | Brand (fonts, colours, logos), the enquiry form, guides content used by the sites and as reel topics |

Conditions, because this repo is public:
1. **The CRM gets sign-in before its code moves here** (owner agreed). Until then it stays in the private repo.
2. **No lead or client data in the repo, ever** - the first-prospects data file on the private branch is not copied.
3. Keys only in GitHub Secrets; the CRM's address and Access settings live in secrets/variables, not in code.

Correct phone / WhatsApp for Shortlist (owner, 7 Dec 2026): **+971 50 566 3645** - the website and the reel
caption footer both currently show other numbers.
