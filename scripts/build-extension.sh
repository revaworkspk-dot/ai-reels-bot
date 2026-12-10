#!/usr/bin/env bash
# Zips the Desk Library Chrome extension for the owner's "load unpacked" and for the Chrome Web Store upload.
set -euo pipefail
cd "$(dirname "$0")/../extension/desk-library"
rm -f ../desk-library.zip
zip -qrX ../desk-library.zip manifest.json *.js *.html *.css icons
echo "extension/desk-library.zip ($(jq -r .version manifest.json))"
