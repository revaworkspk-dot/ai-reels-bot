#!/usr/bin/env python3
"""Tell IndexNow search engines (Bing, Yandex, Seznam, Naver...) which pages of a site exist or changed.

Usage: python scripts/indexnow.py <site root, e.g. https://shortlist.ae> <key file path in the site's public folder>
Reads the live sitemap.xml and submits every URL (fine for a site of a few hundred pages). The key is public by
design: the key file on the site proves the submitter owns it. Never fails a deploy: problems are printed only.
"""
import json
import re
import sys
import time
import urllib.request
from pathlib import Path

UA = {"User-Agent": "Mozilla/5.0 (X11; Linux x86_64) shortlist-indexnow", "Content-Type": "application/json; charset=utf-8"}


def main() -> int:
    site, key_file = sys.argv[1].rstrip("/"), Path(sys.argv[2])
    key = key_file.read_text().strip()
    host = re.sub(r"^https?://", "", site)
    urls = []
    for _ in range(6):  # the new deployment can take a moment to answer
        try:
            xml = urllib.request.urlopen(urllib.request.Request(f"{site}/sitemap.xml?t={int(time.time())}", headers=UA), timeout=30).read().decode()
            live_key = urllib.request.urlopen(urllib.request.Request(f"{site}/{key}.txt", headers=UA), timeout=30).read().decode().strip()
            urls = re.findall(r"<loc>([^<]+)</loc>", xml)
            if urls and live_key == key:
                break
        except Exception as e:  # noqa: BLE001
            print(f"waiting for the site: {str(e)[:120]}")
        time.sleep(15)
    if not urls:
        print("IndexNow: no sitemap or key file on the live site, nothing sent")
        return 0
    body = json.dumps({"host": host, "key": key, "keyLocation": f"{site}/{key}.txt", "urlList": urls}).encode()
    try:
        r = urllib.request.urlopen(urllib.request.Request("https://api.indexnow.org/indexnow", data=body, headers=UA, method="POST"), timeout=30)
        print(f"IndexNow: {len(urls)} URLs sent, answer {r.status}")
    except urllib.error.HTTPError as e:
        print(f"IndexNow: answer {e.code} {e.read()[:200]!r}")
    except Exception as e:  # noqa: BLE001
        print(f"IndexNow: not sent ({str(e)[:120]})")
    return 0


if __name__ == "__main__":
    sys.exit(main())
