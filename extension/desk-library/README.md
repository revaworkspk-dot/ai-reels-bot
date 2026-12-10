# Desk Library - Chrome extension

Sends the photos you download straight to the Desk photo library (Marketing > Library): Envato Elements (Bought),
Wikimedia Commons (licence and author read from Commons), or any other image (you say whose it is).
Decision 140 (`docs/DECISIONS.md`). Code here; zip at `extension/desk-library.zip` (`scripts/build-extension.sh`).

## What it does
1. **Every image and video download, from any site**, is saved in **Downloads > Desk Library** instead of the Downloads
   folder itself (owner, 10 Dec; Chrome lets an extension choose only a subfolder of Downloads). Envato zips too.
2. When an **image** or a **video** (MP4, MOV or WebM up to 95 MB; reels use videos, ads do not) finishes, a small window opens. Other videos are only filed in the folder.
   - **Envato**: rights Bought, "Envato Elements subscription licence"; the licence code and project are optional.
   - **Wikimedia Commons**: rights Free licence, with the licence, author and file page read from Commons itself. A licence
     that does not allow ads and edits (NC, ND, GFDL only...) is switched to Source unknown (drafts only).
   - **Any other site**: rights start as Source unknown; choose Bought, Free licence or Our own photo and fill in the rest.
3. **Right-click any image** on a web page > "Send this image to the Desk Library" opens the same window without downloading.
4. **Send to the Desk** uploads it (GIF, SVG and other formats become PNG; big photos are shrunk to 3,000 pixels) with the
   page it came from. The library sync bot then tags it, counts faces and cuts it out.
   Chrome asks once per site to let the extension read the image again (an extension cannot read your disk). If that
   fails, the window lets you pick the file from Downloads > Desk Library.
5. The extension's button: switch off the folder rule or the window, send a photo by hand, see what was sent lately.

It signs in to the Desk with your normal Desk sign-in in that Chrome (Cloudflare Access). It stores no password or key;
someone without Desk access gets nothing from it. It never downloads from Envato by itself: you press Download.

## Install by hand (any computer, now)
1. Download https://github.com/revaworkspk-dot/ai-reels-bot/raw/main/extension/desk-library.zip and unzip it (right-click > Extract All).
2. Open `chrome://extensions`, switch on **Developer mode** (top right), click **Load unpacked**, choose the unzipped folder.
3. Pin it (puzzle icon > pin). Open https://desk.shortlist.ae once and sign in. The extension's button should say "Signed in to the Desk as ...".
Updates: download the new zip, unzip over the same folder, press the reload arrow on the extension's card.

## Chrome Web Store (unlisted)
See `docs/channels/desk-library-extension.md` for the listing text and the steps.
