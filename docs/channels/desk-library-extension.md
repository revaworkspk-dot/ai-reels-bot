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
- **Summary:** Files your image and video downloads in one folder and sends photos to your company's Desk photo library, with the licence noted.
- **Description:** For the Shortlist / Africa Trade Connect team. Image and video downloads are saved in Downloads > Desk Library. When a photo finishes downloading (Envato Elements, Wikimedia Commons or any site), or when you right-click an image, a small window offers to send it to the company Desk photo library (desk.shortlist.ae) with its licence: Commons licences and authors are filled in from Commons. Works only for people who can sign in to the Desk. It never downloads anything by itself and never reads your files or browsing.
- **Category:** Workflow & planning. **Language:** English.
- **Single purpose:** File the user's image downloads and send the photos they choose to the company's photo library.
- **Permission reasons:**
  - `downloads`: to put image and video downloads in a Desk Library subfolder and notice when one finishes.
  - `contextMenus`: the right-click "Send this image to the Desk Library".
  - `storage`: to remember the user's settings and the last photos sent.
  - Host `desk.shortlist.ae`: to send the photo to the company Desk with the user's own sign-in.
  - Hosts `commons.wikimedia.org`, `upload.wikimedia.org`: to read a Commons file's licence and author, and the file.
  - Optional hosts: asked once per site, only when the user presses Send, to read the image they just downloaded or right-clicked.
- **Remote code:** No.
- **Data use:** Collects nothing about the user; the chosen photo and the optional licence code go only to the company's own Desk. Not sold, not used for anything else.
- **Privacy policy:** https://shortlist.ae/privacy-policy/
- **Screenshots (1280x800):** the send window and the toolbar popup - Claude can make them on request.
