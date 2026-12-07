# ERP core ("Desk") - phase 0

One system for both entities (Shortlist Consultancy and Africa Trade Connect) and every department. Plan: `docs/erp-plan.md`.
**This repo is public: no people, clients, leads, partner names, addresses or keys in code, tests, commits or run logs.**

## What phase 0 contains
| Part | Where |
|---|---|
| Data model, roles, entity fences, approvals, history | `src/core.js` (pure logic; same code in tests and in production) |
| Sign-in check (Cloudflare Access, named people only) | `src/access.js` |
| Worker + database (Durable Object with built-in SQLite) | `src/worker.js`, `wrangler.toml` |
| The screen: Approvals, Due, Tasks, Expiries, Contacts, Team, History | `public/` |
| Tests | `test/` - `npm test` (Node 22+, nothing to install) |

## Rules built in
- **Locked by default.** Without the sign-in settings every API call answers "Locked". There is no open mode.
- **Named people only.** A signed-in email must be on the Team list. The first owners come from the `OWNER_EMAILS` secret.
- **Roles**: owner, manager, staff, readonly, agent. Each person works on one or both entities and never sees the other's records.
- **Agents propose, people approve.** An agent key can read and can file a proposal; it cannot change anything. An owner or
  manager approves or rejects; nobody decides their own proposal. Approved record-creating proposals run at once;
  anything else (for example a drafted message) is approved for a person to carry out - the system sends nothing.
- **History.** Every change writes who, when, before and after in the same transaction. History cannot be edited through the API.
- **Backup.** Owners can download everything from History; Cloudflare also keeps 30 days of point-in-time recovery.

## API (all under `/api/`, JSON)
`me` · `users` · `companies` · `contacts` · `tasks` · `dated-items` · `templates` · `files` (links only, no uploads) ·
`proposals` (+ `/<id>/approve`, `/<id>/reject`) · `due?days=90` · `events` · `export`.
People are identified by Cloudflare Access; agents send their key in `x-agent-token` (shown once when the agent is created).

## Run locally
`npm run dev` (signs you in as a made-up local owner; this bypass works on localhost only).

## Going live (needs the owner)
1. A Cloudflare token that may edit Workers and Access, saved as a GitHub Secret.
2. A Cloudflare Access application in front of the address, one-time code by email, policy = the named people.
3. Secrets on the Worker: `ACCESS_TEAM_DOMAIN`, `ACCESS_AUD`, `OWNER_EMAILS`. Deploy with the hand-started workflow `erp-deploy.yml` (address desk.shortlist.ae; it sets up the sign-in, then the Worker). Secrets needed: `CLOUDFLARE_API_TOKEN_SHORTLIST`, `ERP_OWNER_EMAILS`.

## Not in phase 0
Pipelines and deals (phase 1), reminders by message, Zoho Books link, the agents themselves, file uploads, scheduled off-site backup.
