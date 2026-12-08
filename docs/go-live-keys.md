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
