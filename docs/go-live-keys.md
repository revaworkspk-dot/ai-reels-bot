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
