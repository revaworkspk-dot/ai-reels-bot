# Videos in the Desk Library (decision 165)

**Owner's choice, 11 Dec: "Smaller first"** - clips up to 95 MB in one upload (no part uploads yet), and **video first** in reels.
Built as described below, with that limit instead of 1 GB. Bigger files: shorten or compress them first; part uploads can come later.

Owner, 11 Dec 2026: "I added some videos and photos" to the Downloads > Desk Library folder and expected them in the
Desk. Today the Library holds photos only, and the folder on the computer never syncs by itself.

## What changes for you
1. **Library > Add** takes videos as well as photos (several at once), with the same rights tap (Bought / Free licence /
   My own / Source unknown). The Chrome extension's "Send to the Desk" pop-up offers videos too.
2. A few minutes later each video shows in the Library with a still, its length, Claude's name and search words, and
   "Ready for reels" (or why not).
3. Reels use your videos **first** when a line matches (before library photos, web photos and AI pictures), as real
   moving shots. Ads stay photos only.

## How it works
- **Upload**: videos are too big for the Desk's own storage (15 MB a file). They go in one upload straight into a new storage
  bucket in Shortlist's Cloudflare account (`desk-media`, beside the existing `desk-backups`), made by `erp-deploy.yml`.
  Limit 95 MB a file (Cloudflare's single-request limit); 1 GB with part uploads is a later step. Photos keep their current path.
- **Sync** (`library-sync.yml`, started by the Desk as today): downloads the video, makes a light 1080p copy without
  sound (ffmpeg), takes 3 stills, Claude names and tags it from the stills (Max subscription, no credits), the face
  check runs on the stills, the rights rule decides ads/reels as for photos. Usable videos go to R2
  `library/shared/video/lib-<id>.mp4` + a still, and into `data/library.json` as kind `video`.
- **Reels** (`real_assets.py`): the library search looks at videos first; a match becomes a `video` shot (the renderer
  already plays video shots, trimmed to the line, landscape clips framed for 9:16). The storyboard card shows a still of
  the clip like any other shot.
- Removing a video in the Desk takes it out of the index and R2, as for photos.

## Costs and limits
- No ElevenLabs credits. Cloudflare storage: R2's free 10 GB covers about 100 clips; beyond that roughly 1.5 US cents
  per GB a month.
- Your original file stays in the Desk's bucket (for re-use or a better cut later); reels use the light copy.

## Steps (about one session)
1. Desk: video upload in parts, `desk-media` bucket, Library cards for videos; extension offers videos. Tests.
2. Sync: video branch in `library_sync.py` (copy, stills, tags, faces, R2, index). Tests.
3. Reels: videos first in the library search; storyboard label. Golden tests keep the AI channel unchanged.
4. Deploy the Desk (`erp-deploy.yml`, secure) and one free test: you add 2 clips, I check they appear and a re-edit uses one.
