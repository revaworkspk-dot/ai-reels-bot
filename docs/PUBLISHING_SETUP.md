# Publishing setup (YouTube Shorts, Instagram Reels, Facebook Reels)

All keys go to **GitHub → Settings → Secrets and variables → Actions → New repository secret**
(https://github.com/revaworkspk-dot/ai-reels-bot/settings/secrets/actions/new). Never paste them in chat.
When done, run **Actions → Check keys** (or ask Claude) – it confirms each one without showing it.

---

## A. YouTube (3 secrets: `YT_CLIENT_ID`, `YT_CLIENT_SECRET`, `YT_REFRESH_TOKEN`) – about 10 minutes

1. **Project** – https://console.cloud.google.com → project picker (top) → **New project** → name `ai-reels-bot` → Create.
2. **Enable the API** – menu → *APIs & Services → Library* → search **YouTube Data API v3** → **Enable**.
3. **Consent screen** – *APIs & Services → OAuth consent screen* (may be called *Google Auth Platform → Branding/Audience*):
   - User type **External**, app name `ai-reels-bot`, your email for support + developer contact → Save.
   - **Audience / Test users**: add the Google account that owns your YouTube channel.
   - **Publishing status → "Publish app" / "In production".** Important: in *Testing* mode Google expires the
     refresh token after 7 days and the bot would stop posting. Production without verification is fine for your
     own account (you'll just see an "unverified app" warning once – click *Advanced → Go to ai-reels-bot*).
4. **OAuth client** – *Credentials → Create credentials → OAuth client ID*:
   - Type **Web application**, name `reels-bot`.
   - **Authorized redirect URI:** `https://developers.google.com/oauthplayground`
   - Create → copy **Client ID** → secret `YT_CLIENT_ID`, **Client secret** → secret `YT_CLIENT_SECRET`.
5. **Refresh token** (no code needed) – open https://developers.google.com/oauthplayground
   - ⚙️ (top right) → tick **Use your own OAuth credentials** → paste the Client ID + secret.
   - In the left box type these scopes (one per line) and click **Authorize APIs**:
     `https://www.googleapis.com/auth/youtube.upload`
     `https://www.googleapis.com/auth/youtube.readonly`
   - Sign in with the channel's Google account → allow → **Exchange authorization code for tokens**.
   - Copy the **Refresh token** → secret `YT_REFRESH_TOKEN`.

> ⚠️ **YouTube API audit:** Google marks uploads from *unaudited* API projects as **private**. The bot will
> report "(private)" next to the link until the project passes YouTube's free compliance audit. Apply once at
> https://support.google.com/youtube/contact/yt_api_form (choose the audit / quota form; describe: "personal
> channel, uploads my own reels via the official API"). Until approved, open the Short in YouTube Studio and set it
> to Public (one tap).

---

## B. Instagram + Facebook (3 secrets: `META_PAGE_TOKEN`, `META_PAGE_ID`, `IG_USER_ID`) – about 20–30 minutes

**Prerequisites:** your Instagram is a **Professional (Business or Creator)** account and is **linked to a Facebook
Page** (Instagram app → Settings → Account type and tools / Accounts Center → connect the Page).

1. **App** – https://developers.facebook.com/apps → **Create app** → use case **Other** → type **Business** →
   name `ai-reels-bot` → link your Business portfolio (create one if asked).
2. **Add products** – in the app dashboard add **Instagram** (API setup with *Facebook login*) and **Facebook Login for Business**.
   The app can stay in *Development* mode: it can still publish to accounts you own (you're the app admin).
3. **Never-expiring token (recommended)** – https://business.facebook.com/settings → *Users → System users* →
   **Add** (name `reels-bot`, role Admin) → **Assign assets**: your **Page** (full control) and **Instagram account**
   (full control) → **Generate new token** → choose the app → tick:
   `pages_show_list`, `pages_read_engagement`, `pages_manage_posts`, `instagram_basic`,
   `instagram_content_publish`, `business_management` → Generate → copy → secret `META_PAGE_TOKEN`.
   (System-user tokens don't expire. If you can't use System users, use the Graph API Explorer to get a
   long-lived **Page** token instead.)
4. **IDs** – open https://developers.facebook.com/tools/explorer, paste the token in *Access Token*, then run:
   - `me/accounts?fields=id,name,instagram_business_account` → the Page's `id` → secret `META_PAGE_ID`,
     and `instagram_business_account.id` → secret `IG_USER_ID`.

---

## What happens after
- On every finished reel in Discord: **🚀 Publish now** or **🗓️ US prime / UK evening / PK evening**.
- The bot uploads to all three, uses your chosen **cover** (Instagram/Facebook), the **location tag** where the story
  has a real place, the caption with **sources**, and flags the video as AI-assisted on YouTube.
- Links come back to `#reels`. A platform with missing keys is simply skipped.
