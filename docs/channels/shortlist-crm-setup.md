# Shortlist CRM — setup checklist (Zoho CRM Free)

> Companion to `shortlist-crm.md` (section 7: free start). About two hours of clicking, no cost.
> Menu names move between Zoho versions — if a label differs, use the search box in Setup.
> Public repo: never paste client names, numbers or keys into this file.

## A. Create the account (10 min)
- [ ] Sign in at zoho.com with the **existing Zoho Mail admin account** (same organisation, so users and mail connect).
- [ ] Open **CRM** from the Zoho apps menu → choose the **Free edition**. Decline or let lapse any paid trial offered.
- [ ] Check the address bar: the account should sit on the same data centre as your mail. If you want the UAE data
      centre and the mail is elsewhere, stop and ask before continuing — moving later is hard.
- [ ] Setup → Company Details: name, **time zone Asia/Dubai**, **currency AED**.
- [ ] Setup → Users → add up to 3 users (the people who answer enquiries). Turn on **two-factor login** for each.

## B. Lead fields (20 min)
Setup → Customization → Modules and Fields → **Leads** → add:

| Field | Type | Values |
|---|---|---|
| Lead Source (edit existing) | Pick list | Instagram, Facebook, WhatsApp, Website form, Phone call, Referral, Partner, Walk-in, Other |
| Reel / Topic | Single line | reel id or `#T-…` number |
| Content pillar | Pick list | Gulf magnet, Setup nuances, Wealth structuring, Culture facts, Not from a reel |
| Service needed | Pick list | Mainland setup, Free-zone setup, Offshore, Golden visa, Corporate tax / VAT, Bank account, Foundation / holding, PRO services, Renewal, Not sure |
| Nationality | Single line | |
| Country of residence | Single line | |
| Business activity | Single line | |
| Visas needed | Pick list | 0, 1, 2-3, 4-6, 7+ |
| Timeline | Pick list | This month, 1-3 months, 3-6 months, Just researching |
| Budget band | Pick list | set your own bands |
| WhatsApp consent | Checkbox | ticked when the person agrees to be messaged |

- [ ] Edit **Lead Status** values to: New enquiry, Contacted, Qualified, Consultation booked, Not qualified, No reply.
- [ ] Setup → Customization → Modules → Leads → **map fields** so the custom fields carry over on conversion to
      Contact / Deal.

## C. Deal stages (15 min)
Setup → Customization → Pipelines (or Modules → Deals → Stage) → replace the default stages with:

| Stage | Probability | Type |
|---|---|---|
| Consultation done | 30 | Open |
| Proposal sent | 50 | Open |
| Engagement signed | 80 | Open |
| Paid | 100 | Closed won |
| KYC collected | 100 | Closed won |
| Name and activity approval | 100 | Closed won |
| Licence issued | 100 | Closed won |
| Establishment card | 100 | Closed won |
| Visa and Emirates ID | 100 | Closed won |
| Bank account | 100 | Closed won |
| Handover complete | 100 | Closed won |
| Lost | 0 | Closed lost |

(The free edition has one pipeline, so sales and delivery share it. They split into separate pipelines on upgrade.)

Add to **Deals**:
- [ ] Service line (same pick list as "Service needed").
- [ ] Delivery partner (single line — the PRO or agent handling it).
- [ ] Lost reason (pick list: Price, Timing, Went elsewhere, Not eligible, No reply).
- [ ] Licence authority, Licence number, **Licence expiry** (date), **Visa expiry** (date).

## D. Import existing data (30 min)
- [ ] One spreadsheet, one row per person, columns exactly: `First Name, Last Name, Mobile, Email, Company,
      Lead Source, Lead Status, Service needed, Country of residence, Description`.
- [ ] Mobile numbers in international format (`+9715…`), one number per cell.
- [ ] Remove duplicates by mobile number.
- [ ] Past clients go in a second sheet and are imported into **Contacts**, not Leads.
- [ ] Leads → Import → upload → map columns → choose **skip duplicates by Mobile**. Import 5 rows first as a test.

## E. Daily rules for the team (the part that makes it work)
- [ ] Every new WhatsApp, DM or call becomes a Lead **the same day**. No lead lives only on a phone.
- [ ] Every open Lead and Deal has a **next task with a date**. No date = it will be forgotten.
- [ ] In the WhatsApp Business app create labels matching the stages (New enquiry, Contacted, Qualified,
      Proposal sent, Client) and three quick replies: greeting + booking link, document list, follow-up.
- [ ] When a deal reaches "Paid": message the partner/PRO, write their name in **Delivery partner**, create the
      client's shared document checklist.
- [ ] When a licence or visa is issued: fill the expiry date and create a **task due 90 days before expiry**
      titled "Renewal — <client>". This is the manual version of the renewal pipeline.
- [ ] Friday, 15 minutes: open the views in section F and clear anything overdue.

## F. Saved views (10 min)
Leads → create views: **New, untouched** (status = New enquiry) · **No reply 7+ days**.
Deals → **Open proposals** · **In delivery** (stage between Paid and Bank account) · **Expiring in 90 days**
(Licence expiry or Visa expiry within next 90 days).

## G. Connect the free companions (20 min)
- [ ] **Jotform enquiry form** → Jotform's Zoho CRM integration → creates a Lead with source and reel filled.
- [ ] **Zoho Bookings** (free): one "Consultation" service; put the link in the WhatsApp quick reply and the
      Instagram bio.
- [ ] **Zoho Invoice** (free): company details, TRN if VAT-registered, one invoice template.
- [ ] **Zoho Sign** (free tier): upload the engagement letter as a template.

## H. Done when
- [ ] A test enquiry through the form appears as a Lead within a minute.
- [ ] All three users can log in on the mobile app.
- [ ] Every imported lead has a status and an owner.
