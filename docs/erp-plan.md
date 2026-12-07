# Shortlist + Africa Trade Connect — custom ERP plan

> **Status 7 Dec 2026: phase 0 built in `erp/` (core, sign-in check, roles, history, approvals, screen, tests). Not deployed.
> Database: the Worker's built-in SQLite (the ATC CRM's choice; no extra Cloudflare permission needed). Going live needs the
> owner's Cloudflare Access setup - see `erp/README.md`.**

> **Status (7 Dec 2026): plan only, awaiting the owners' approval. No ERP code written.**
> Owners' decisions (Fahad and Sara): a custom ERP for both entities and all departments, built to be automated
> **through AI agents**; custom hub with the ledger in **Zoho Books**; agents **draft, people approve**; code in this
> (public) repo; sign-in for **named people only**, on before any Shortlist data goes in.
> This plan absorbs `channels/crm-two-pipelines-plan.md` (it becomes phase 1). Public repo: no addresses of internal
> tools, no partner, prospect, client or staff data, no keys - in code, docs, tests or commit messages.

## 1. Principles
1. **One system, two entities.** Every record carries `entity` = Shortlist or ATC. People, contacts and sign-in are shared.
2. **Everything is an API call and an event.** The screen, the websites, the bots and the agents all use the same
   API; every change is written to an append-only event log (who or which agent, what, when, before and after).
3. **Agents propose, people approve.** An agent never sends, spends or changes money. It writes a *proposal* into
   an approvals inbox; a person taps Approve, Edit or Reject. Approved actions are executed by the system and logged.
4. **Buy the regulated parts.** The ledger, VAT, corporate tax records and payroll live in Zoho Books / Zoho Payroll.
   The ERP creates and reads; it is never the book of record for money.
5. **Small modules, one core.** A department is a module on a shared core, so each can be built, tested and
   automated on its own.

## 2. Core (shared by every module)
| Part | What it holds |
|---|---|
| Entities | Shortlist, ATC: names, brand, wording rules, message footers |
| People and roles | Named users; roles per module (Owner, Manager, Staff, Read-only); agents are users with their own limited role |
| Contacts and companies | One record per person and per company across both entities; no duplicates between departments |
| Tasks | Every open item has an owner and a date; "Overdue" and "Due soon" views |
| Dated items | Anything that expires: licence, visa, contract, tax filing, domain. Drives renewals and HR reminders |
| Templates | Messages and documents per entity and channel |
| Approvals inbox | Proposals from agents and staff awaiting a tap; also mirrored to Discord for phone approval |
| Event log | Append-only history; the source for reports, audits and agent context |
| Files index | Where a document is (name, type, owner, location) - not the file itself in version 1 |

## 3. Modules by department
| Department | Module | Version 1 |
|---|---|---|
| Business development | Pipelines | ATC pipeline exactly as today; Shortlist sales pipeline; website and form intake; source and reel tracking; message writer |
| Operations | Engagements | Delivery steps per engagement (KYC → approvals → licence → visas → bank → handover); partner / PRO assigned per step; renewals from dated items; client status updates |
| Marketing | Content and enquiries | Content calendar fed by the reels bot (topics, scripts, published links); enquiries and wins per reel, pillar and page; website guides list; campaign notes |
| Accounts | Money view | Quote from a deal; invoice **request** pushed to Zoho Books; payment status read back; receivables and overdue list; no ledger here |
| HR | People | Staff record, role, start date, documents index, leave requests and balances, visa / contract / ID expiry, onboarding and offboarding checklists; payroll stays in Zoho |
| Management | Dashboard | One page per entity: pipeline, delivery load, renewals due, receivables, content output, approvals waiting |

## 4. AI agents
Each agent is a scheduled or event-driven job (run in GitHub Actions on the existing Claude subscription, as the reels
bot does). It reads through the API with its own role, and writes only proposals and notes.

| Agent | Watches | Proposes |
|---|---|---|
| Lead agent (ATC lead finder exists) | New enquiries, the ATC tracker | Qualification notes, score, first reply draft, next task |
| Follow-up agent | Leads and proposals gone quiet | Follow-up message drafts on the agreed cadence |
| Delivery agent | Engagement steps, partner updates | Client status update drafts, missing-document chasers, stalled-step alerts |
| Renewals agent | Dated items at 90 / 60 / 30 / 7 days | Renewal reminder draft, renewal deal, task for the owner |
| Marketing agent (reels bot exists) | Published reels, enquiries by source | Weekly performance digest, next topics, guide drafts from reel lessons |
| Accounts agent | Deals reaching "Paid" or "Engagement signed", overdue invoices | Invoice request for Zoho Books, polite overdue chaser drafts, monthly summary |
| HR agent | Staff dated items, leave, joiners and leavers | Expiry reminders, leave balance answers, onboarding checklist |

Guard rails: per-agent permissions; a daily cap on proposals; entity wording rules checked before a draft is shown
(for ATC: introducer only, no partner names, never "financing", "loans" or "capital"); no agent can approve its
own proposal; every agent run is in the event log; a kill switch per agent.

## 5. Technology
- **Hosting:** Cloudflare Workers (already used). **Database:** Cloudflare D1 (relational, backups, migrations) -
  needs a token permission the current token lacks; the ATC CRM's built-in database is the fallback.
- **Sign-in:** Cloudflare Access, emailed one-time code, named people only. Agents use scoped service tokens.
- **Screen:** one web app, phone-first (the owners work on phones), a section per module.
- **Integrations:** Zoho Books API (invoices, payments), the websites' enquiry intake, the reels bot, Discord
  (approvals), WhatsApp and email by "open with message ready" first; automatic sending only after the owners
  approve it, per message type.
- **Code:** `erp/` in this repo (`core/`, `modules/<department>/`, `agents/`, `migrations/`, `tests/`). Deployed by
  hand-started workflows. Scheduled encrypted backup to private storage.
- **Because the code is public:** addresses, Access settings and tokens live in GitHub Secrets and Cloudflare
  settings; seed and test data are invented; security rests on sign-in and roles, never on the code being unseen.

## 6. Phases (each starts only on the owners' go)
| Phase | What | Result |
|---|---|---|
| 0 | Core: database, sign-in, roles, entities, contacts, tasks, event log, approvals inbox, API, backup | A locked, empty system both entities can stand on |
| 1 | Business development: move the ATC CRM in (data migrated privately), Shortlist pipeline, website intake, source tracking | One place for every lead; nothing lives only on a phone |
| 2 | Operations: engagements, delivery steps, partners, dated items and renewals | Sale-to-handover and renewals in the system |
| 3 | First agents: lead, follow-up, renewals (drafts into the approvals inbox + Discord) | Daily follow-up no longer depends on memory |
| 4 | Accounts: quotes, Zoho Books invoice requests, payment status; accounts agent | Money visible next to the work that earned it |
| 5 | Marketing: content calendar from the reels bot, enquiries per reel and page; marketing agent | Content judged on revenue |
| 6 | HR: staff records, leave, expiry, checklists; HR agent | People admin in the same system |
| 7 | Dashboard, reports, and per-type automatic sending where the owners choose it | Management view; automation deepens safely |

## 7. What is deliberately not in version 1
Storing client documents (passports, KYC) - needs its own design and access rules; a home-made ledger or payroll;
partner / PRO logins; automatic sending without approval; a client portal.

## 8. Needed from the owners
1. The list of people who may sign in, and their department and role.
2. A Cloudflare token with Workers, D1 and Access edit rights, saved by the owner as a GitHub Secret.
3. A Zoho Books organisation (and which entity invoices from where) and its API credentials, as GitHub Secrets.
4. Whether ATC and Shortlist invoice as one legal entity or two.
5. A fact check of the stages and fields carried over from the two-pipeline plan.
