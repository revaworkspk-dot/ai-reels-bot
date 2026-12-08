# Desk status and next steps (handover, 7 Dec 2026)

Read `erp/MODULES.md` (module contract) first. Read `src/core.js` only for the parts you need: it is large.

## Live
- desk.shortlist.ae runs this code in **test mode** (deployed through `erp-deploy.yml`, mode `test`, sample records loaded).
  The private test link is held by the owners, never in this repo. Real data only after the secure deploy.
- AI is off until the GitHub secret `ANTHROPIC_API_KEY` exists (the deploy pushes it to the Worker). `VAULT_KEY` is made by the deploy.

## Done
- Kernel: department plug-ins, files stored in the Desk database, AI document reading (intake), autonomy rules with
  approvals and undo, house agents on a daily cron, assistant, new shell and look. Tests: `cd erp && npm test` (73 pass on 8 Dec).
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

## Partly built (stopped mid-way to save usage)
`src/modules/` + `public/views/` + `test/` for **clients**. Each file was being written by
its own builder; check each against MODULES.md and finish it. Owner's order of value: clients next
(photos of receipts and licences filed by the AI), then sales, hr, marketing.

## How to work (owner's instruction: save usage)
- One department per session, built directly, no parallel builders. Keep replies short.
- Deploy: `env -u GH_TOKEN gh api -X POST repos/revaworkspk-dot/ai-reels-bot/actions/workflows/erp-deploy.yml/dispatches -f ref=main -f 'inputs[mode]=test'`
  then reseed with `POST /api/seed` (signed in through the test link) only if the test database was reset.

## Known gaps (from the vault and accounts builds)
- app.css: on phones `#shell` uses `1fr`, so a wide table widens the whole page (sales too). `accounts.css`, `sales.css` and `marketing.css` override it with
  `minmax(0, 1fr)`; move that fix into app.css.
- Generic resource create/update writes whole rows to `events`: add a per-resource "redact from history" option before
  any module stores sensitive columns through `resources`.
- `kit.seal` has no associated data and no key-rotation path.
- Later: secure the Desk (Cloudflare Access + `ERP_OWNER_EMAILS`), Meta keys for posting, `DESK_DISPATCH_TOKEN` for reels.
