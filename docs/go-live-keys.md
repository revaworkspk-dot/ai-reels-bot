# Go-live: what the owner does once (about 10 minutes)

Repo: https://github.com/revaworkspk-dot/ai-reels-bot (GitHub account `revaworkspk-dot`).
Secrets page: https://github.com/revaworkspk-dot/ai-reels-bot/settings/secrets/actions

Sign in to Cloudflare with the account that holds **shortlist.ae** (not the reva-works one).

1. **Turn on sign-in protection** (free): https://one.dash.cloudflare.com → pick the Shortlist account → choose a team
   name (anything, e.g. `shortlist`) → Free plan. This is "Cloudflare Access"; the Desk cannot open without it.
2. **Create the key**: https://dash.cloudflare.com/profile/api-tokens → Create Token → template **Edit Cloudflare Workers** →
   - Account Resources: the Shortlist account. Zone Resources: `shortlist.ae`.
   - Add three more permissions (+ Add more): Account → **Access: Apps and Policies** → Edit;
     Account → **Access: Organizations, Identity Providers, and Groups** → Edit; Zone → **DNS** → Edit.
   - Continue → Create Token → copy it (shown once).
3. **Save two secrets** on the Secrets page above (New repository secret):
   - `CLOUDFLARE_API_TOKEN_SHORTLIST` = the key from step 2.
   - `ERP_OWNER_EMAILS` = the emails that may open the Desk, comma separated (the owners).
4. Tell Claude "done". Claude then starts two workflows:
   - `shortlist-site-live.yml` → the new site replaces shortlist.ae (rollback: Cloudflare → Workers & Pages →
     shortlistwebsite → Deployments → older one → Rollback).
   - `erp-deploy.yml` → the Desk at desk.shortlist.ae, behind a one-time email code for the named people only.

Never paste a key into chat, a file or a commit.

## Email the Desk (optional, about 5 minutes)

Staff can email or forward to the Desk (with receipts, bills, licences attached and instructions in the text). It does the
work as that person and replies with what it did, with links and Undo. Only Desk users, writing from their own address,
are answered; anything a client would see still waits in Approvals.

1. Cloudflare (Shortlist account) → **shortlist.ae** → **Email** → **Email Routing**.
   **Careful:** if the company's own mailboxes for shortlist.ae are with Google, Microsoft or another provider, do NOT switch
   Email Routing on for shortlist.ae itself - it replaces the mail records and the mailboxes would stop receiving mail.
   Use a subdomain instead: Email Routing → Settings → **Subdomains** → add `in` (so the address is on `in.shortlist.ae`) and
   let it add the records it asks for.
2. **Routing rules** → Custom address → `desk@in.shortlist.ae` → action **Send to a Worker** → `erp-core` → Save.
3. Each person who emails it must be a Desk user with that same email (Admin → People). In test mode, add yourself
   there with your real email first.
4. Forward a receipt to `desk@in.shortlist.ae`. Then open Automation → Requests → "Emails to the Desk". If the status is
   "unverified", tell Claude the note shown there.

## Backups of the Desk (about 5 minutes)

The Desk copies its whole database (records, history, stored files) every day, encrypted, into a separate Cloudflare R2
bucket `desk-backups` in the Shortlist account. The deploy makes the bucket itself; it only needs R2 switched on and the key allowed to use it.

1. Cloudflare (Shortlist account) → **R2 Object Storage** → if asked, switch R2 on (free up to 10 GB; Cloudflare may ask for a
   card even on the free tier).
2. https://dash.cloudflare.com/profile/api-tokens → the key saved as `CLOUDFLARE_API_TOKEN_SHORTLIST` → Edit → add
   Account → **Workers R2 Storage** → **Edit** → Save (the key's value does not change).
3. Recommended: make your own backup key so backups can be opened even if the Desk itself were lost. Make a random text of at
   least 32 characters (for example a password manager's generator, 40 characters), keep it in the password manager, and save it as
   the GitHub secret **`ERP_BACKUP_KEY`**. Without it the Desk uses a key it made itself, which lives only on the Desk.
4. Tell Claude "done"; Claude re-deploys the Desk. Admin → **Backups** then shows the first backup within the hour.

Restore: Admin → Backups → pick a day → Restore (owners only; type the backup's name to confirm; a safety backup of today's
data is taken first, so a restore can itself be undone). Outside the Desk: download the backup's folder from R2
(`desk/live/<date>/`), then `BACKUP_KEY='…' node erp/scripts/backup-open.mjs <folder> desk.sqlite` builds a full copy of the
database. Saved passwords in the Vault stay sealed with the Desk's vault key in any backup.

## Email reminders (about 5 minutes, plus one click per person)

The Desk sends reminders set in Reminders or by asking the Desk ("remind me and Sara on the 25th every month at 10:00 to file VAT").
They go out through Cloudflare Email Routing, from `desk@in.shortlist.ae`. Until steps 1-2 are done, reminders are kept and go out
once sending works (the Reminders screen shows "NOT SENT" with the reason for any address that failed).

1. Cloudflare (Shortlist account) → **shortlist.ae** → **Email** → **Email Routing**. If it is not on yet, follow "Email the Desk"
   above: use the subdomain **`in`** (Settings → Subdomains), never the main shortlist.ae if company mailboxes are elsewhere.
2. Email Routing → **Destination addresses** → **Add destination address** for every address that should receive reminders
   (yours, each staff member's). Cloudflare emails each one a link; it works once that link is clicked. Cloudflare only lets the
   Desk send to verified addresses.
3. Nothing to re-deploy. Make a reminder for a few minutes ahead and press **Send now** to test.

Reminders to clients (outside addresses) also need their address verified this way, which is not practical for many clients.
For those, a sending service can be connected later (Cloudflare's own Email Service where the account has it, or a provider key).
