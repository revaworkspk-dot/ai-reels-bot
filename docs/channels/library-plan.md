# Photo library (Desk, Marketing > Library)

Owner, 9 Dec 2026: "We need to have a way of me looking for, downloading and supplying the desk with images that it can
store and refer back to, and use as whole images or cut-outs." Answers the same day: one library for both companies,
the light rights rule, library photos feed the reels too, AI tagging. Decision 138.

## What it does
- **Add a photo** in Desk > Marketing > Library: upload from the phone or computer, paste a link to a photo, or
  **Find**: search Wikimedia Commons and Openverse from the Desk (only licences that allow ads and edits: public
  domain, CC0, CC BY, CC BY-SA - never NC or ND) and tap Add on the ones you like. Credit and licence fill in by
  themselves for found photos.
- **One library for Shortlist and ATC.** Each photo says which company added it, so the list can be filtered.
- **AI tagging**: Claude (Max subscription, no credits) gives every photo a title, search words and one line saying
  what is in it, counts identifiable people and notes when a logo is the main subject.
- **Cut-outs on request**: tick "Make a cut-out" and the bot cuts the subject from its background (rembg, free).
  Claude then looks at the finished cut-out and rejects it unless it is the subject alone, whole, with clean edges.
- **Reuse**: usable photos go into the shared reel library (`data/library.json`, files in R2
  `library/shared/photo/lib-<id>.jpg`, cut-outs `lib-<id>-cut.png`). The reels find them by their words and use them
  as often as they fit (decision 137). Static ads (`pipeline/ad_make.py`) try library photos and cut-outs first.

## The light rights rule (owner approved, 9 Dec)
One tap when a photo is added:

| Rights | What is needed | Used in ads and reels |
| --- | --- | --- |
| My own photo | nothing | yes |
| Bought | the licence (file, or a note naming the seller and licence) | yes |
| Free licence | licence + credit (filled in by themselves for found photos) | yes, if the licence is PD, CC0, CC BY or CC BY-SA |
| Source unknown | nothing | **no** - kept in the Desk for drafts and mock-ups only |

- **People**: when the AI sees an identifiable person (UAE privacy law), the photo stays out of ads and reels until an
  owner or manager confirms "I have their consent / the person is not identifiable". Found photos of public scenes
  are treated the same way.
- **Logos** (decision 139): a photo whose main subject is a logo is flagged. Reels and normal posts may use it at once
  (editorial use); it stays out of ads and boosted posts until an owner or manager confirms (it can read as an
  endorsement).
- A "Source unknown" photo is never uploaded to the public media bucket.

## How it runs
1. The Desk keeps the photo (uploads in its own file store, links as the link) and marks it **waiting**.
2. Each change starts the GitHub workflow `library-sync.yml` (through the Desk's outbox, like the Studio buttons).
3. The workflow asks the Desk which photos wait (`/hooks/library`, GitHub's signed identity, the same as the reels
   cards), downloads each one, tags it with Claude, counts faces (YuNet), makes the cut-out if asked, uploads usable
   photos to R2, updates `data/library.json` (commit to main), and tells the Desk what it found.
4. Removing a photo, or changing it to "Source unknown", takes it out of `data/library.json` on the next sync. Reels
   already published keep it (their caption carries the credit).

## Go-live
- Code merged to main; the Desk needs one redeploy (`erp-deploy.yml`, mode `secure`) so `/hooks/library` passes
  Cloudflare Access and the Library tab appears.
- No new keys: the workflow uses the existing R2 and Claude secrets; the Desk uses its existing
  `GITHUB_DISPATCH_TOKEN`.
