# Shortlist Consultancy — CRM recommendation

> **Status (Dec 2026): advice only. Nothing is bought, configured or coded.** Each phase below starts only after the
> owner says go. Prices and plan features change — check the vendor's UAE price page before buying.
> This repo is public: no client data, keys or commercial figures belong in this file.

## 1. What the CRM has to do for this business

Shortlist sells UAE business setup and structuring. That shapes the requirements more than any feature list:

| Fact about the business | What the CRM must handle |
|---|---|
| Enquiries arrive on WhatsApp, Instagram/Facebook DMs, the website and phone | One inbox per client across all channels; no lead lives only on someone's phone |
| Reels are the main top-of-funnel | Every lead tagged with the reel/topic that produced it, so content is judged on enquiries, not views |
| A sale is followed by weeks of delivery (licence, visa, bank account) | A delivery pipeline after the sales pipeline, with document checklists and a client-facing status |
| Licences, visas, tax filings and tenancy all expire | Automatic renewal reminders — the cheapest recurring revenue the firm has |
| Clients hand over passports, proof of address, source-of-funds | Secure document storage, access control, an audit trail, retention rules |
| Clients are international (Gulf, South Asia, Europe, CIS) | Multi-currency, time zones, English now and Arabic/Hindi/Urdu/Russian templates later |
| Small team | Low admin: automation over data entry, a good mobile app |

## 2. Recommendation

**Zoho CRM (Zoho One bundle) as the system of record, with the official WhatsApp Business Platform connected to it.**

Why this one:
- **Fits the region.** Zoho operates UAE data centres and has a large Gulf partner network; Zoho Books is on the
  FTA's list of accredited VAT software. Confirm at signup that the account is created on the UAE data centre.
- **One bundle covers the whole client lifecycle**: CRM (sales), Bookings (consultation slots), Sign (engagement
  letters), Books (invoices, VAT), WorkDrive (client documents), Projects or Blueprint (delivery steps), Desk
  (after-sales), Analytics (dashboards). One login, one client record, one bill.
- **Channels are native**: WhatsApp Business, Instagram and Facebook messages, Meta lead ads, web forms, telephony.
- **Cost scales gently** for a small team, and it has a full API, so the reels bot and a voice agent can write to it.

Alternatives, and when to choose them instead:

| Option | Choose it if | Why it is not the default |
|---|---|---|
| **HubSpot** (Sales + Marketing Hub) | Ease of use and marketing automation matter more than cost | Useful tiers get expensive fast; delivery, invoicing and documents need extra tools |
| **Bitrix24** | You want CRM + tasks + telephony in one cheap flat-price tool | Cluttered interface; weaker reporting |
| **Odoo** | You want full ERP/accounting in the same system and have a developer | Needs implementation work; overkill at the start |
| **Pipedrive + add-ons** | You only want a clean sales pipeline | No delivery, renewals or documents — you would outgrow it within months |
| **Custom-built** | Never as the first step | Months of build for what a subscription gives on day one |

## 3. Design

### Records
- **Lead** → **Contact** (person) + **Account** (their company or planned company) → **Deal** (one per engagement).
- **Service line** on each deal: mainland setup, free-zone setup, offshore, golden visa, corporate tax/VAT, bank
  account, foundation/holding structure, PRO services, renewal.
- **Entity** (custom module): licence number, authority, activity, issue and expiry dates.
- **Person document** (custom module): passport, visa, Emirates ID, each with an expiry date.

### Pipeline 1 — Sales
`New enquiry → Contacted → Qualified → Consultation booked → Consultation done → Proposal sent → Engagement signed
→ Paid (won)` · lost reasons are mandatory (price, timing, went elsewhere, not eligible, no reply).

Qualification fields: nationality and residence, activity, mainland/free zone preference, number of visas,
budget band, timeline, how they found Shortlist.

### Pipeline 2 — Delivery (starts automatically when a deal is won)
`KYC collected → Name and activity approval → Licence issued → Establishment card → Visa and Emirates ID →
Bank account → Handover`. Each stage has a document checklist; moving stage sends the client a WhatsApp update.

### Pipeline 3 — Renewals
Created automatically from expiry dates with reminders at 90 / 60 / 30 / 7 days: trade licence, tenancy/flexi-desk,
visas, Emirates IDs, corporate tax and VAT filing dates, UBO and other annual filings.

### Automations worth having from day one
1. Instant WhatsApp/email reply to every new enquiry with a booking link; owner assigned by round-robin.
2. Follow-up cadence when a lead goes quiet (day 1, 3, 7, 14), then a long-term nurture list.
3. Proposal and engagement letter from templates, sent for e-signature.
4. Won deal → invoice in Books, delivery checklist, client folder.
5. Handover → review request and referral ask; referral source recorded on the next lead.

### Reels attribution (the link to this repo)
- Each reel's CTA uses a tracked link (`shortlist.ae/?utm_source=instagram&utm_content=<reel id>`) or a DM keyword.
- The lead form and the DM keyword flow store `source`, `reel id`, `pillar` and `topic number (#T-…)` on the lead.
- A monthly dashboard shows enquiries, consultations and won deals **per pillar and per reel**, which then feeds
  the channel dials (`/dial pillar …`). This is the "lead tracking" item listed as not built in
  `shortlist-dubai.md`.

### Tools already connected to this workspace
- **Jotform** — enquiry and KYC intake forms that post into the CRM. Quickest win.
- **Apollo.io** — outbound to partners and referrers (accountants, law firms, relocation agents). Keep it as the
  prospecting layer; only engaged contacts are synced into the CRM. Uses Apollo credits.
- **ElevenLabs / Speko voice agents** — optional later: answers missed calls, qualifies, books a slot, logs the call.
  **Paid per minute — nothing is created or tested without the owner's confirmation.**

## 4. Compliance (confirm with UAE counsel — this is not legal advice)
- **Data protection**: UAE PDPL applies onshore; DIFC and ADGM have their own data laws for entities there. Record
  consent and its source, and keep a way to delete or export a person's data.
- **AML**: company service providers are generally treated as DNFBPs — KYC, sanctions/PEP screening, risk rating and
  record retention (commonly five years) should be fields and checklists in the CRM, not a side spreadsheet.
- **WhatsApp**: use the official Business Platform through a provider, with opt-in and approved templates. Personal
  numbers and unofficial bulk tools get banned and leave no record.
- **Access**: role-based permissions, two-factor login for everyone, passport and KYC files in restricted folders
  only, export rights limited to the owner.

## 5. Rollout

| Phase | When | What | Outcome |
|---|---|---|---|
| 0 | Week 1 | Owner decision recorded in section 7; create the Zoho CRM Free account on the UAE data centre | Decision confirmed, no spend |
| 1 | Weeks 1–2 | Sales pipeline, fields, web/Jotform intake, WhatsApp + Instagram + Facebook inbox, booking link, import existing contacts | No lead is lost; every lead has an owner and a next step |
| 2 | Weeks 3–4 | Proposal and engagement templates, e-signature, invoicing, delivery pipeline with checklists | Sale-to-handover runs inside one system |
| 3 | Month 2 | Entity and document modules, renewal pipeline and reminders, KYC/AML fields | Renewals stop depending on memory |
| 4 | Month 3 | Reel attribution, dashboards, nurture sequences, Apollo partner outreach | Content and spend judged on revenue |
| 5 | Later | Voice agent, client portal, Arabic and other languages | Only if the numbers from phase 4 justify it |

## 6. What to measure
Response time to a new enquiry · enquiry → consultation → won conversion · won deals by source and by reel ·
average days from payment to licence · renewal rate · share of new clients from referrals.

## 7. Owner's decision (Dec 2026): start free

The owner chose a zero-cost start. Zoho Mail is already in use; Zoho Mail does not include a CRM, so the start is
Zoho's free editions. Free-tier limits change - check Zoho's pricing page at signup.

| Need | Free-start answer |
|---|---|
| CRM | **Zoho CRM Free** (3 users): leads, contacts, deals, tasks, basic reports. Seats go to the people who answer enquiries |
| WhatsApp | The WhatsApp Business app stays as it is. No inbox inside the free CRM, so each new chat is logged as a lead by hand; app labels and quick replies mirror the CRM stages |
| Website enquiries | A Jotform enquiry form on shortlist.ae that creates the lead in the CRM with source and reel recorded |
| Invoicing | **Zoho Invoice** (free) replaces manual invoices |
| Consultations and engagement letters | Free tiers of Zoho Bookings and Zoho Sign |
| Renewals | A CRM task with the expiry date for every licence and visa (automatic reminders need a paid plan) |
| Delivery partners / PROs | No CRM seats. Staff move the deal stage and message the partner; one shared document checklist per client |
| Existing data | Spreadsheets and phone contacts merged into one import file before anything else |

**Upgrade trigger**: when hand-logging WhatsApp leads or manual renewal tasks start slipping, move to a paid Zoho CRM
edition (automation, WhatsApp integration, renewal reminders). Price is confirmed with the owner before any purchase.

What changes in the rollout (section 5): phases 1-2 run on the free editions; phase 3 renewals are manual tasks;
the WhatsApp inbox, automatic cadences and dashboards of phases 1 and 4 wait for the upgrade.

## 8. Enquiry form (created Dec 2026)
- Jotform, owner's personal workspace: **https://form.jotform.com/263401134378049** (one page: name, WhatsApp, email,
  service, activity, visas, timeline, consent). New enquiries are emailed to the firm until Zoho CRM is connected
  (setup checklist step G).
- Hidden fields filled from the link: `utm_source`, `utm_content`, `reel_id`, `pillar`.
- **Tracked link for a reel caption / bio / DM reply**:
  `https://form.jotform.com/263401134378049?utm_source=instagram&reel_id=T-123&pillar=setup_nuances`
  (`utm_source`: instagram | facebook | whatsapp | website; `reel_id`: the topic number; `pillar`: gulf_magnet |
  setup_nuances | wealth_structuring | culture_facts).
- Owner checked the live form on a phone (Dec 7 2026): looks right, tracking fields hidden.
- **Reel captions** (owner's choice, Dec 7 2026 - split by platform): at publish time `pipeline/publish.py`
  (`caption_for`) adds a line above the footer. Facebook (and YouTube later) get the form link tagged with the reel's
  topic number and pillar; Instagram gets "Enquiry form: link in bio". Settings: `channels/shortlist/profile.json`
  → `caption.enquiry`. The caption preview in Discord does not show this line.
- **Owner to do**: put `https://form.jotform.com/263401134378049?utm_source=instagram` in the Instagram bio.
- WhatsApp quick replies: `shortlist-whatsapp-replies.md`. Import template: `files/shortlist-crm-import-template.xlsx`.
- Not done yet: a test submission to confirm the hidden fields arrive filled, embedding on
  shortlist.ae, Zoho CRM integration.
