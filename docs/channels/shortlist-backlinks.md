# Shortlist backlinks: daily drafts + listings tracker (decision 260)

> **Parked 21 Dec 2026 (decision 262):** Reddit refused API keys, so the daily drafts are off (`backlinks.enabled: false`).
> The listings tracker below still applies.

Owner's request, 21 Dec 2026. Three parts: (1) a daily question finder with drafted answers, (2) journalist requests
with a drafted quote from Sara, (3) the listings and partner pages below, each with a status.

## The rules (agreed with the owner, never relaxed by code or prompt)

- The bot only **finds and drafts**. The owner or Sara posts **by hand** from their own account.
- Nothing logs in to LinkedIn or scrapes it: LinkedIn posts are found only as Brave Search results, and the drafter is
  told never to open linkedin.com. Nothing posts on LinkedIn, Reddit, Quora or anywhere else by itself (bots that post
  links get accounts banned and the site penalised under Google's link-spam rules).
- No paid or bought links, no link exchanges, no fake accounts or reviews, no invented credentials or figures.
- Shortlist is not a law firm and not a trustee. A draft is a helpful answer first, with **at most one** shortlist.ae
  link, only when that page truly answers the question (checked in code: the page must exist; Reddit drafts get none).
- Change the wording before posting, and never paste the same text in two places.

## 1-2. Daily drafts (built)

- Workflow `backlinks.yml`, daily at **10 AM PKT** (05:07 UTC; GitHub can be a few minutes late) once
  `backlinks.schedule_on` is `true` in `channels/shortlist/profile.json`. Hand runs: Actions > Backlink drafts > Run
  workflow (https://github.com/revaworkspk-dot/ai-reels-bot/actions/workflows/backlinks.yml), `dry_run` on = drafts in
  the run log only.
- Code: `pipeline/backlinks.py`; prompt: `channels/shortlist/prompts/backlinks.md`; model and effort: role `backlinks`
  in the profile's `claude_models` / `claude_effort`.
- Sources: Brave Search (past week) for `site:linkedin.com/posts`, Quora and expat forums; Reddit's public JSON for
  r/dubai, r/UAE, r/expats, r/pakistan; Brave for #journorequest / #prrequest and public Qwoted / Featured pages.
  Queries and topic words live in the profile under `backlinks` (edit there, no code change).
- Filters: older than 7 days, already seen (`data/shortlist/backlinks_seen.json`, kept 90 days), off-topic, not a
  question, our own site. At most **5 cards a day** (journalist requests up to 2 of them).
- Cards: Discord `#shortlist` (📋 Copy text = the draft alone, privately, to copy; 🔗 Open post; ✅ Posted; ⏭️ Skip)
  and the Desk, Marketing > Studio (one "Backlink drafts" item a day: Copy text, Open post, Posted, Skip). Journalist
  cards say **reply by hand before the deadline**, signed Sara Fahad, Director, Shortlist Consultancy (Dubai).

### Dry runs, 21 Dec 2026 (7 runs, nothing posted)

Everything works end to end (search, filters, Claude's choices with reasons in the log, the one-link check, cards), but
**no genuine question or UAE journalist request was found**, even looking back 30 days:
- Brave Search indexes very few fresh LinkedIn posts and gives Quora pages no date; most hits were firms promoting
  their own articles, ads or news. Claude rejected all of them (correctly) and found nothing usable by its own searching.
- Reddit refuses its public JSON and RSS from GitHub's servers and from Claude's fetcher (HTTP 403). The code uses
  Reddit's official read-only API as soon as `REDDIT_CLIENT_ID` / `REDDIT_CLIENT_SECRET` are in GitHub Secrets.
- Bluesky's public search works (no sign-in) but carries only about 25 #journorequest posts a week, mostly UK.
Sample runs: Actions > Backlink drafts > dry_run on, `max_age` up to 99 days (dry runs only).

### Owner's choice, 21 Dec: Reddit API keys, schedule waits

Steps for the owner (about 5 minutes):
1. Signed in to Reddit, open https://www.reddit.com/prefs/apps , scroll down, **create another app...**
2. Name `shortlist-backlink-finder`, choose **script**, description "Read-only: finds public questions about UAE
   company setup in r/dubai, r/UAE, r/expats, r/pakistan so we can answer them by hand", redirect uri
   `http://localhost:8080` (not used), **create app**. If Reddit asks you to register for Data API access first, follow
   its link and describe the use the same honest way.
3. Copy the id under the app's name (14+ characters) and the **secret**.
4. Open https://github.com/revaworkspk-dot/ai-reels-bot/settings/secrets/actions/new and add `REDDIT_CLIENT_ID`, then
   again for `REDDIT_CLIENT_SECRET`. Never paste either in chat.
5. Tell Claude: a dry run then shows 2-3 sample drafts; the daily schedule (`backlinks.schedule_on`) is switched on only
   after you have seen them.

## 3. Listings and partner pages (tracked)

Statuses: **todo** · **check** (eligibility to confirm) · **in progress** · **live** (paste the link) · **n/a**.
Use the fixed details exactly (below). Only list Shortlist where it genuinely qualifies; never apply to appear as
something it is not (for example a DIFC- or ADGM-licensed CSP list, unless Shortlist holds that registration).

| # | Where | Link to start | Status | Notes |
|---|---|---|---|---|
| 1 | LinkedIn company page | https://www.linkedin.com/company/shortlist-consultancy-fze/admin/page/edit/ | in progress | Page exists; fill tagline, About, specialties, logo, cover (listing pack section 1) |
| 2 | Google Business Profile | https://business.google.com/create | todo | Needs the Shortlist sign at the UAQ registered office before the video verification (`shortlist-seo.md`) |
| 3 | Bing Places | https://www.bingplaces.com | todo | Import from Google once verified |
| 4 | Apple Business Connect | https://businessconnect.apple.com | todo | Same NAP; needs the verified address |
| 5 | Google Search Console + Bing Webmaster | https://search.google.com/search-console/welcome | todo | Owner steps 2-3 in `shortlist-seo.md` |
| 6 | Clutch | https://clutch.co/get-listed | todo | Needs founded year, team size, rate band; real client review calls only |
| 7 | GoodFirms | https://www.goodfirms.co/get-listed | todo | Same facts as Clutch |
| 8 | HiDubai (Dubai business directory) | https://www.hidubai.com | todo | Free business page: claim or add, then the fixed details |
| 9 | Dubai Chamber member directory | https://www.dubaichamber.com | check | Membership depends on the licence; listing pack section 2 |
| 10 | Pakistan Business Council Dubai (member directory) | [you] membership link | check | Fits the Pakistan focus (decision 251); only as a real member |
| 11 | Free zone partner / agent pages (the free zones Shortlist forms companies in) | [you] each free zone's partner programme page | check | Only zones where Shortlist is an appointed partner/agent; list them here one row each |
| 12 | ADGM licensed CSP list | https://www.adgm.com/operating-in-adgm/company-service-providers/list-of-licensed-company-service-providers | check | Appears only if Shortlist holds an ADGM CSP licence |
| 13 | DIFC / DFSA register (company service providers) | https://dfsa.ae/what-we-do/authorisation-services/Registered-dnfbps | check | Appears only if Shortlist is a registered DIFC CSP; confirm with the DIFC Registrar |
| 14 | Bank partner listings (business account referral partners) | [you] relationship manager | check | Only banks where Shortlist is a real referral partner; never pay for a listing |
| 15 | Instagram / Facebook profile links | https://www.instagram.com/shortlist.consultancy/ · https://www.facebook.com/shortlist.consultancyuae/ | in progress | Website, phone and address in the bio, same spelling |

When a listing is **live**, paste its link in the row and send it to Claude: it goes into the site's `sameAs`.

## Submission text (from `shortlist-listings.md`)

**Fixed details (identical everywhere)**

| Field | Use exactly |
|---|---|
| Name | Shortlist Consultancy |
| Legal name (where asked) | Shortlist Consultancy FZE |
| Website | https://shortlist.ae |
| Phone | +971 50 566 3645 |
| WhatsApp (website leads, decision 266) | +971 50 566 3645 |
| Email | enquiries@shortlist.ae |
| Address (registered office, decision 301) | Al Shmookh Business Center, One UAQ, UAQ Free Trade Zone, Umm Al Quwain, United Arab Emirates |
| Logo | https://shortlist.ae/brand/icon-512.png (square) · https://shortlist.ae/brand/og.png (wide) |
| Category | Business management consultant (secondary: corporate office, business to business service) |

**One line (120 characters)**
> DIFC and ADGM structures, UAE company setup and compliance, from a licensed corporate service provider in Dubai.

**Short (300 characters)**
> Shortlist is a licensed corporate service provider in Dubai. We set up and maintain DIFC and ADGM foundations,
> prescribed companies, SPVs and holding structures, arrange DIFC and ADGM wills, form UAE companies and keep them
> compliant with corporate tax, VAT and accounting. Not a law firm.

**Long** (LinkedIn About and directories with a long field): use the "Long" text in `shortlist-listings.md`.
**Services**: the services list in `shortlist-listings.md` (DIFC foundations first).

Note: the short text in `shortlist-listings.md` still says "in DIFC, Dubai"; the only address is now the UAQ
registered office (decision 301), so the version above says "in Dubai" without a building. Fill **[you]** fields (founded year, team size, rates) only with real facts.
