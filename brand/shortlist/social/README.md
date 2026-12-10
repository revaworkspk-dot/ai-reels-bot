# Shortlist social profile files (decision 168)

Made from the house brand kit (decision 159) by `node scripts/brand_social.mjs` (re-run it after any logo change).
Every platform crops profile pictures to a circle, so they use the round S. (`../logo/shortlist-icon-round.svg`).

| File | Size | Where it goes |
|---|---|---|
| `profile-1080.png` | 1080 x 1080 | profile picture: Facebook, Instagram, YouTube, LinkedIn (personal pages don't use it) |
| `whatsapp-640.png` | 640 x 640 | WhatsApp Business profile photo |
| `facebook-cover-1640x624.png` | 1640 x 624 | Facebook Page cover; the words sit in the middle 1190 px that phones show |
| `youtube-banner-2560x1440.png` | 2560 x 1440 | YouTube banner; everything readable sits in the middle 1546 x 423 that every device shows |
| `linkedin-logo-400.png` | 400 x 400 | LinkedIn company page logo (LinkedIn shows it square) |
| `linkedin-cover-1128x191.png` | 1128 x 191 | LinkedIn company page cover; the logo covers the bottom left, so the words start right of it |
| `preview-browser-tab.png` | - | how the new tab icon looks for shortlist.ae and the Desk (for the owner only) |

## Through our API keys (workflow `social-brand.yml`)
Start it at https://github.com/revaworkspk-dot/ai-reels-bot/actions/workflows/social-brand.yml with **check** first (read-only:
which permissions each key has, what the profiles show now). Then each change separately, only after the owner's yes:
- `facebook_picture`: uploads `profile-1080.png` to the Page unpublished, then makes it the profile picture.
- `facebook_cover`: uploads the cover unpublished, then sets it as the cover photo without a feed story.
- `whatsapp_picture`: the Desk's WhatsApp Business number (`ERP_WHATSAPP_*`); Meta's Resumable Upload, then the
  business profile's `profile_picture_handle`.

### Done (10 Dec 2026)
- WhatsApp Business photo of the Desk's number (Shortlist Consultancy FZE): set through the API.
- Facebook Page picture: **refused** by Meta, "(#283) Requires pages_manage_metadata permission". `META_PAGE_TOKEN_SHORTLIST`
  can post but not change Page settings; the cover needs the same permission. Either set both by hand (below), or make
  a new never-expiring Page token that includes `pages_manage_metadata` (Graph API Explorer,
  https://developers.facebook.com/tools/explorer/), save it as the secret `META_PAGE_TOKEN_SHORTLIST`
  (https://github.com/revaworkspk-dot/ai-reels-bot/settings/secrets/actions), then run `facebook_picture` and `facebook_cover`.

## By hand (no API, or no key)
- **Facebook** (until the key has `pages_manage_metadata`): open https://www.facebook.com/ as the Shortlist Consultancy
  Page, click the profile picture, **Update profile picture**, **Upload photo**: `profile-1080.png`; then on the cover,
  **Edit cover photo**, **Upload photo**: `facebook-cover-1640x624.png`, **Save changes**.
- **Instagram** (@shortlist.consultancy): the Instagram API can post but cannot change the profile picture.
  Open https://www.instagram.com/accounts/edit/ (signed in as @shortlist.consultancy), tap **Change photo** and choose
  `profile-1080.png`. In the app: Profile, **Edit profile**, **Edit picture or avatar**.
  If Accounts Centre offers to use the same picture on Facebook, either answer is fine (it's the same file).
- **YouTube**: no YouTube keys are set (YT_* secrets), and the API cannot change a profile picture anyway. Open
  https://studio.youtube.com, **Customisation**, **Branding**: Picture **Change** with `profile-1080.png`,
  Banner image **Change** with `youtube-banner-2560x1440.png`, then **Publish**.
- **LinkedIn**: no LinkedIn connection exists. Open https://www.linkedin.com/, **Me**, then the Shortlist
  page under **Manage**, **Edit page**: Logo `linkedin-logo-400.png`, cover `linkedin-cover-1128x191.png`, **Save**.
