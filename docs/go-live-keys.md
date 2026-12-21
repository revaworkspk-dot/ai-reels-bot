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

## Email reminders

The Desk sends reminders set in Reminders or by asking the Desk ("remind me and Sara on the 25th every month at 10:00 to file VAT"),
from `reminders@desk.shortlist.ae`, through **Cloudflare Email Sending** (Shortlist account → Email Service → Sending; the sending
domain **desk.shortlist.ae** was onboarded on 8 Dec 2026 - only records on desk.shortlist.ae, the company mail on shortlist.ae is untouched).
Never onboard plain shortlist.ae for Email Routing: its MX records belong to the company's mail provider.

- On the free Workers plan Cloudflare sends only to **verified destination addresses**: Email Service → Routing → Destination
  addresses → add each address that should receive reminders; each person clicks the link Cloudflare emails them once.
- To send to anyone (clients) without verifying each address: upgrade the account to **Workers Paid (US$5/month)**. Nothing changes in the Desk.
- Test: make a reminder a few minutes ahead and press **Send now**. A failed address shows "NOT SENT" with the reason on the Reminders screen.

## WhatsApp to the Desk (about 30 minutes, plus Meta's review of the name and templates)

Staff message the Desk's own WhatsApp number (text, photos, PDFs, voice notes) and it does the work as them, like Email the Desk.
Reminders and the Desk's "Questions for you" can also come by WhatsApp. Only numbers saved on a Desk person are answered.
Clients are not messaged (that is a later step, only with your go). Screen names at Meta change often: if a step looks different, look for the same words.

1. **A dedicated number**: a new SIM or landline that is NOT used on any WhatsApp or WhatsApp Business app, and can receive one SMS or call.
2. **Meta business account**: https://business.facebook.com → create (or pick) the Shortlist business. Business verification (Settings →
   Business info) is needed later for higher sending limits; start it now if you have the trade licence to hand.
3. **The app**: https://developers.facebook.com → My Apps → Create app → use case **Connect with customers through WhatsApp** →
   pick the Shortlist business → Create.
4. **Add the number**: in the app, WhatsApp → **API Setup** → Add phone number → display name (e.g. "Shortlist Desk") → verify by SMS or call.
   Copy the **Phone number ID** shown for it (a long number, not the phone number).
5. **Permanent key**: https://business.facebook.com → Settings → Users → **System users** → Add → name "Desk", role Admin → **Assign assets**:
   the app (full control) and the WhatsApp account (full control) → **Generate new token** → the app, expiry **Never**, permissions
   `whatsapp_business_messaging` and `whatsapp_business_management` → copy it (shown once).
6. **App secret**: developers.facebook.com → the app → App settings → Basic → App secret → Show → copy.
7. **Verify text**: make a random text of 32+ characters (password manager generator). You type it once more in step 10.
8. **Save four secrets** on the Secrets page (top of this file): `ERP_WHATSAPP_TOKEN` (step 5), `ERP_WHATSAPP_PHONE_ID` (step 4),
   `ERP_WHATSAPP_APP_SECRET` (step 6), `ERP_WHATSAPP_VERIFY_TOKEN` (step 7).
9. Optional, for voice notes: https://dash.cloudflare.com/profile/api-tokens → the key saved as `CLOUDFLARE_API_TOKEN_SHORTLIST` → Edit →
   add Account → **Workers AI** → **Read** → Save. Tell Claude "done"; Claude re-deploys the Desk.
10. **Webhook** (after the re-deploy): the app → WhatsApp → **Configuration** → Webhook → Edit → Callback URL
    `https://desk.shortlist.ae/hooks/whatsapp`, Verify token = the text from step 7 → Verify and save → Webhook fields → **messages** → Subscribe.
11. **Publish the app**: the app's dashboard → Publish / App mode **Live** (it asks for a privacy policy address: https://shortlist.ae/privacy).
12. **Two message templates** (WhatsApp Manager → Message templates → Create, category **Utility**, language **English**):
    - `desk_reminder`, body: `Reminder from the Desk: {{1}}. Open the Desk for details.` (sample: "File VAT for Q4").
    - `desk_question`, body: `The Desk has a question for you: {{1}}. Tap below to answer.` (sample: "Is the licence being renewed?"), button **Quick reply** "Answer now".
    - `desk_handoff`, body: `A WhatsApp lead needs a person: {{1}}. Tap below to take the chat.` (sample: "Sample Founder (+44...) - asked for a person"), button **Quick reply** "I'll take it".
    - `desk_document`, header **Document** (upload any sample PDF), body: `Shortlist Desk sent you: {{1}}. The file is attached above.` (sample: "Sample trade licence"). Lets the Desk send a file to someone
      who has not written in the last 24 hours (a reminder with a licence attached, later documents to clients through Approvals).
    Or let the bot create them: Actions → Desk WhatsApp check → fix = templates (Meta does not allow a variable at the very end).
    Meta reviews them (minutes to a day). Until they are approved, reminders, questions and lead alerts reach only people who wrote to the Desk in the last 24 hours.
13. **Payment**: WhatsApp Manager → Payment settings → add a card. Replies within 24 hours of a person's message are free; templates
    (reminders and questions outside that window) are charged per message by Meta.
14. **People**: Desk → Admin → Team → **WhatsApp** next to each person → their number with country code.
15. **Leads**: Desk → Sales → WhatsApp → **Support list** (who is alerted when a lead asks for a person; each needs a WhatsApp number in
    Admin > Team) and **What the AI says** (your services, office hours, prices only if the AI may quote them).
    Any number that is not a Desk person is treated as a lead and answered by the AI. Test as a lead from a phone that is NOT in Admin > Team.
15b. Optional (decision 265): instead of step 14, save the secret `ERP_WHATSAPP_STAFF` = `email=+971..., email2=+92...` (each Desk
   person's sign-in email and WhatsApp number), then re-deploy. A number from it fills that person's empty Desk number. Never put numbers in the repo.
   Check what Meta and the Desk see any time: Actions → **Desk WhatsApp check** → Run (https://github.com/revaworkspk-dot/ai-reels-bot/actions/workflows/whatsapp-check.yml).
16. Test: send "hello" from your own number. Automation → Requests → "WhatsApp to the Desk" shows it; any error from Meta shows under "Sent by WhatsApp".
