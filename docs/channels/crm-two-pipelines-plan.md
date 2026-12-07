# One CRM, two pipelines — Shortlist and Africa Trade Connect

> **Status (7 Dec 2026): absorbed into `docs/erp-plan.md` as its phase 1. Stages and fields below still apply.**
> Owners' decisions: one CRM for both brands, built by extending the existing Africa Trade Connect (ATC) CRM;
> sign-in turned on before its code moves into this public repo; everything for both brands in one repo.
> This supersedes the Zoho route in `shortlist-crm.md` (kept for reference; its pipeline design is reused here).
> Public repo: no CRM address, no partner or prospect names, no client data in this file or in `crm/`.

## 1. Starting point
The ATC CRM (private repo, handover note there) is a Cloudflare Worker with a built-in SQLite database and one
screen: lead list, lead sheet, message writer with templates, activity history, full JSON export. It sends nothing
itself: it opens email or WhatsApp with the message ready and logs it on "Mark as sent". Never yet used live.
Today it has no sign-in, and every action is logged under one anonymous name.

## 2. What changes
| Area | Change | Why |
|---|---|---|
| Pipelines | A `pipeline` field on every lead: `atc` or `shortlist`. A switch at the top of the screen; each user remembers their last one | One tool, two kinds of work that must not blur |
| Stages | Per pipeline (section 3) | An importer deal and a company setup move through different steps |
| Fields | Shared core + a set per pipeline (section 4). ATC's existing fields are untouched | No data migration risk for the 20 ATC prospects |
| Sign-in | Cloudflare Access, email one-time code, **named people only** (owners' decision 7 Dec 2026; replaces the earlier "anyone @shortlist.ae"). Turned on **before any Shortlist data goes in** and before the code moves to this repo; it may stay open while it holds only ATC research | Real names in the history; required before client data or public code |
| Roles | Owner (everything, export): **Fahad and Sara** · Staff (their pipeline) | Partners/PROs get no login in version 1 |
| Website intake | One public endpoint that only **creates** a lead (Shortlist form, ATC deal checker), with spam protection and a rate limit; it can read nothing | The sites must reach a locked CRM |
| Source tracking | `source`, `page`, `reel_id`, `pillar` saved on the lead | Judge reels and pages on enquiries and wins |
| Renewals | Dated items on a lead (licence, visa, tax filing); a "Due soon" view at 90/60/30/7 days | Shortlist's recurring revenue |
| Tasks | Every open lead carries a next action and date; an "Overdue" view | Nothing is forgotten |
| Templates | Per pipeline; the Shortlist set starts from `shortlist-whatsapp-replies.md` | ATC wording rules must never leak into Shortlist messages, or the reverse |
| Backup | Scheduled export to private storage, as well as the manual export | One database, no second copy today |

Not in this version: storing client documents (passports, KYC stay outside the CRM until file storage with its
own access rules is designed), sending messages automatically, invoicing, partner logins.

## 3. Stages
- **ATC (unchanged):** New → Screened → Approved for outreach → Contacted → Packaging → Introduced → Funded ·
  Declined / Parked / Dropped.
- **Shortlist sales:** New enquiry → Contacted → Qualified → Consultation done → Proposal sent → Engagement signed →
  Paid · Lost (reason required) / No reply.
- **Shortlist delivery (after Paid):** KYC collected → Name and activity approval → Licence issued →
  Establishment card → Visa and Emirates ID → Bank account → Handover complete.

## 4. Fields
- **Shared:** id, pipeline, status, company, contact name / role / email / phone, country, source, page, reel_id,
  pillar, notes, owner, next action + date, created, updated.
- **ATC only (as today):** sector, band, score, track, goods, why, estimated deal, tenor, bank and bank status,
  registry and reference, adverse findings, contact source.
- **Shortlist only:** service line, business activity, jurisdiction (mainland / zone), visas needed, timeline,
  nationality, residence, delivery partner, lost reason, WhatsApp consent, renewal items (type, authority,
  reference, expiry date).

Lead ids keep their prefix per pipeline (`ATC-2026-0001`, `SL-2026-0001`).

## 5. Rules carried over
- ATC public wording: introducer only; never "financing", "loans" or "capital"; partners never named; no founder
  name, photo or bio; importers pay no fee. Templates and the ATC site copy are checked against this.
- Shortlist: no government fees quoted from memory in messages; consent recorded before WhatsApp follow-up.
- Data protection: consent and its source stored; a person's record can be exported or deleted on request.

## 6. Order of work (each step starts only on the owners' go)
| Step | What | Where |
|---|---|---|
| 1 | Add `pipeline`, the Shortlist stages and fields, the pipeline switch; tests (no Shortlist data yet) | Private repo |
| 2 | Turn sign-in on (Access, named people); real user on every history entry. **Gate: nothing below starts before this** | Private repo |
| 3 | Public intake endpoint + connect the Shortlist form and the ATC deal checker | Private repo + sites |
| 4 | Renewals, next actions, "Due soon" and "Overdue" views | Private repo |
| 5 | Move the code to `crm/` in this repo **without** the first-data file and with the address and Access settings in secrets | This repo |
| 6 | Scheduled backup; import existing Shortlist contacts with the template in `files/` | Both |

## 7. Needed from the owners
1. The list of email addresses that may sign in (Owners: Fahad and Sara; Staff: to be named).
2. A Cloudflare token allowed to edit Access and Workers, saved as a GitHub Secret (the current one here is read-only).
3. Whether the 20 ATC prospects stay as they are (recommended) or are re-imported from the tracker.
