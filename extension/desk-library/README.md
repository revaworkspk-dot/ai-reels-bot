# Desk Library - Chrome extension

Sends the Envato Elements photos you download straight to the Desk photo library (Marketing > Library).
Decision 140 (`docs/DECISIONS.md`). Code here; zip at `extension/desk-library.zip` (`scripts/build-extension.sh`).

## What it does
1. A download started from Envato (elements.envato.com or Envato's file servers) is saved in
   **Downloads > Desk Library** instead of the Downloads folder itself (Chrome lets an extension choose only a subfolder of Downloads).
2. When it finishes, a small window opens: the photo, a title (from the Envato item page), search words, the
   **optional** licence code and project name, Shortlist or ATC, and "Make a cut-out".
3. **Send to the Desk** uploads it with rights **Bought**, licence "Envato Elements subscription licence" (+ the code if
   given), credit Envato Elements and the item page link. The library sync bot then tags it, counts faces and cuts it out.
   The first time, Chrome asks once to let the extension read files from Envato's download server (it fetches the
   same file again; an extension cannot read your disk). If that fails, the window lets you pick the file from Downloads > Desk Library.
4. Zip downloads: the photos inside are sent. Videos, templates and other files are skipped.

It signs in to the Desk with your normal Desk sign-in in that Chrome (Cloudflare Access). It stores no password or key;
someone without Desk access gets nothing from it. It never downloads from Envato by itself: you press Download.

## Install by hand (any computer, now)
1. Download https://github.com/revaworkspk-dot/ai-reels-bot/raw/main/extension/desk-library.zip and unzip it (right-click > Extract All).
2. Open `chrome://extensions`, switch on **Developer mode** (top right), click **Load unpacked**, choose the unzipped folder.
3. Pin it (puzzle icon > pin). Open https://desk.shortlist.ae once and sign in. The extension's button should say "Signed in to the Desk as ...".
Updates: download the new zip, unzip over the same folder, press the reload arrow on the extension's card.

## Chrome Web Store (unlisted)
See `docs/channels/desk-library-extension.md` for the listing text and the steps.
