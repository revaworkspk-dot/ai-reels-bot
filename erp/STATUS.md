# Desk status and next steps (handover, 8 Dec 2026)

Read `erp/MODULES.md` (module contract) first. Read `src/core.js` only for the parts you need: it is large.

## Live
- desk.shortlist.ae runs this code in **test mode** (deployed through `erp-deploy.yml`, mode `test`, sample records loaded).
  The private test link is held by the owners, never in this repo. Real data only after the secure deploy.
- AI is off until the GitHub secret `ANTHROPIC_API_KEY` exists (the deploy pushes it to the Worker). `VAULT_KEY` is made by the deploy.

## Done
- Kernel: department plug-ins, files stored in the Desk database, AI document reading (intake), autonomy rules with
  approvals and undo, house agents on a daily cron, assistant, new shell and look. Tests: `cd erp && npm test` (91 pass).
- Ask the Desk with attachments (8 Dec): attach (or drop, or paste) up to 10 photos, PDFs or screenshots with a message, e.g.
  "file these receipts", "make a client from this licence and raise their setup invoice". Claude reads them and works through three
  tools: `file_document` (the same filing as the Inbox: receipts, bills, payment proofs matched to invoices, licences, passports...),
  `desk_act` (a proposal filed by the Desk AI on the person's behalf, run through the owners' automation rules; new kind `record.create`
  adds a record to any register except the vault) and `desk_api` (look-ups and edits; new records must go through desk_act).
  The person's own fences (entity, area, role) are checked first. From the chat, internal record-keeping (`chat: true` kinds and the
  kernel's task / contact / company / deal / record steps) runs at once unless the owners set that step to "Ask first"; outward steps
  (`outward: true`, message./post./reel., *.send, *.reminder) always wait for approval, then go to the outbox. Owners can make the chat
  ask first for everything (Automation > Autonomy, setting `auto.chat`). Each change is a step (`chat_steps` table) shown in the chat
  with links and Undo (`POST /api/chat-steps/<id>/undo`: removes created records, puts changed fields back, withdraws proposals, leaves
  anything edited since). Attachments are kept as documents (source "chat") and linked to what they filed. Code: `core.js` (chat section),
  `jobs.js` `runAssistant`, `app.js`, tests `test/chat.test.mjs`.
- Vault department: complete (sealed passwords, reveal log, document library).
- Accounts department: complete (invoices and quotes with a printable sheet, payments, expenses and bills read from photos,
  recurring invoices, services, VAT / profit / aging reports, Zoho Books CSV; agents Collections, Month close, Recurring).
- Sales department: complete (pipeline boards and record sheet, follow-ups with gone-quiet / overdue / no-next-step lists,
  website enquiry intake and a private form address, message writer with WhatsApp / email links and starter templates
  (nothing is sent by the Desk), reports: funnel, win rate, sources, owners, lost reasons; AI lead scoring and follow-up
  drafts that wait for approval; agents Lead chaser, Follow-up writer, Weekly digest). Phone-width fix in `public/views/sales.css`.
- People (HR) department: complete (8 Dec). Staff records with passport / visa / Emirates ID / labour card dates (feed Expiries),
  leave with working and calendar days and an estimated balance, owners-only pay and end-of-service estimate, payroll register
  (draft > approved > paid, CSV), hiring board + openings, onboarding / offboarding checklists, People agent, CV and staff-document intake.
  Screens: Overview, People, Leave, Documents, Hiring, Payroll (owners only).
- Marketing department: complete (week calendar, posts from idea to draft to approved to posted with the ATC / banned-word check,
  copy-and-post-by-hand or connected channels, results logging; campaigns with tracking links and cost per lead; reels bot runs
  (make / publish, credit warning, approval unless owner or manager); reports by source, campaign, reel and pillar; per-entity settings
  and channels; AI week planning, drafting and reworking for other channels; agents Content planner, Publisher, Performance watcher).
  Screens checked at 1280 and 390 px wide on 8 Dec. Phone-width fix in `public/views/marketing.css`.
- Clients department: complete (8 Dec). Register of companies and individuals, people with shares (100% cap, 25%+ = beneficial
  owner), KYC reviews (every check before approval, high risk needs owner/manager, next review 1/2/3 years by risk), dated items
  for licence / establishment card / tenancy / passport / visa / Emirates ID, Renewals list with "Renewed", delivery board,
  partners, checklists (setup, visa, licence renewal, ATC onboarding). AI reads trade licences, passports, visas, Emirates IDs,
  tenancies and MOAs and files them on the right client (unclear readings wait for a check). Upload link: a private page
  (`public/upload.html`, served at `/u/<token>`) where a client sends photos/PDFs that are read and filed. A won sale proposes
  opening the client file and starting its checklist. Agents: Renewals (60/30/7 days), KYC reviews, Document chaser.

## Still to do
All six departments are done (sales, clients, marketing, accounts, People/HR, vault). Next: the known gaps below,
then securing the Desk (Cloudflare Access) before real data.

## How to work (owner's instruction: save usage)
- One department per session, built directly, no parallel builders. Keep replies short.
- Deploy: `env -u GH_TOKEN gh api -X POST repos/revaworkspk-dot/ai-reels-bot/actions/workflows/erp-deploy.yml/dispatches -f ref=main -f 'inputs[mode]=test'`
  then reseed with `POST /api/seed` (signed in through the test link) only if the test database was reset.

## Known gaps (from the department builds)
- `public/upload.html` serves every `/u/<token>` link but only knows the client upload page. The sales `lead-form` link
  shows "This page is not available here" until a form is added there (detect it from the GET response shape).
- Phone layout: app.css now uses `minmax(0, 1fr)` for `#shell` on phones (8 Dec); the copies in `sales.css`, `marketing.css` and
  `clients.css` can be deleted by those departments (accounts' copy is gone).
- Ask the Desk gaps: a licence read in the chat opens the client through the clients module's own filing, which has no "create client"
  proposal kind, so the client is created directly (Undo in the chat still removes it). Clients has no `go` link for client-kyc or
  service-partners. Steps made by `desk_api` actions that call other systems (none today) could not be undone.
- Generic resource create/update writes whole rows to `events`: add a per-resource "redact from history" option before
  any module stores sensitive columns through `resources`.
- `kit.seal` has no associated data and no key-rotation path.
- Later: secure the Desk (Cloudflare Access + `ERP_OWNER_EMAILS`), Meta keys for posting, `DESK_DISPATCH_TOKEN` for reels.
