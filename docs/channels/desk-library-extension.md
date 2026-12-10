# Desk Library extension - Chrome Web Store listing (unlisted)

Owner's choice (10 Dec 2026): publish **unlisted** so other company computers install it from a link and get updates.

## Owner steps (once)
1. Register as a developer at https://chrome.google.com/webstore/devconsole with a company Google account (one-time US$5).
2. **New item** > upload `extension/desk-library.zip` (download: https://github.com/revaworkspk-dot/ai-reels-bot/raw/main/extension/desk-library.zip).
3. Fill the listing with the text below, **Visibility: Unlisted**, then **Submit for review** (first review usually a few days).
4. Send the store link to colleagues. Until it is approved, use the hand install in `extension/desk-library/README.md`.
Before submitting: Claude adds the extension paragraph to the privacy policy (shortlist.ae/privacy-policy) - ask for it.

## Listing
- **Name:** Desk Library
- **Summary:** Sends the Envato Elements photos you download straight to your company's Desk photo library, with the licence noted.
- **Description:** For the Shortlist / Africa Trade Connect team. When you download a photo from Envato Elements with the company plan, it is saved in Downloads > Desk Library and a small window offers to send it to the Desk photo library (desk.shortlist.ae) with the licence noted. Works only for people who can sign in to the Desk. It never downloads anything by itself and never reads your files or browsing.
- **Category:** Workflow & planning. **Language:** English.
- **Single purpose:** Send photos the user downloads from Envato Elements to the company's photo library.
- **Permission reasons:**
  - `downloads`: to put Envato downloads in a Desk Library subfolder and notice when one finishes.
  - `storage`: to remember the user's settings and the last photos sent.
  - Host `desk.shortlist.ae`: to send the photo to the company Desk with the user's own sign-in.
  - Optional hosts: asked once per Envato download server, only when the user presses Send, to read the file they just downloaded.
- **Remote code:** No.
- **Data use:** Collects nothing about the user; the chosen photo and the optional licence code go only to the company's own Desk. Not sold, not used for anything else.
- **Privacy policy:** https://shortlist.ae/privacy-policy/
- **Screenshots (1280x800):** the send window and the toolbar popup - Claude can make them on request.
