# Shortlist channel - narrator shortlist (pick by ear)

Brief from the spec: **confident, premium, warm, international - not hype**; ElevenLabs `eleven_v3`.
All seven are ElevenLabs Voice Library voices (professional clones, licensed for commercial use through the library).

## Step 1 - free: listen to the library previews
These are each voice's own demo clip (not our script), so judge tone and accent only.

| # | Voice | Character | Why it is on the list | Preview | Voice ID |
|---|---|---|---|---|---|
| 1 | **Patrick International Narration** | Male · international accent · deep, very clear documentary read | Closest to the spec's "international, authoritative". Provisional default. | [listen](https://storage.googleapis.com/eleven-public-prod/database/user/wJJvXY6NcPXqUshhgrZWYNpqhWC2/voices/9Ft9sm9dzvprPILZmLJl/r8hIj3z20ZajJ8djrHh0.mp3) | `9Ft9sm9dzvprPILZmLJl` |
| 2 | **Julian - deep rich mature British** | Male · British · mature, rich, soothing | Private-bank feel; the most "premium". | [listen](https://storage.googleapis.com/eleven-public-prod/custom/voices/7p1Ofvcwsv7UBPoFNcpI/f86HRr1i6v8ZOCi6Dt4a.mp3) | `7p1Ofvcwsv7UBPoFNcpI` |
| 3 | **Michael C. Vincent** | Male · American · warm bass, crisp, intelligent | Confident explainer; a little more energy. | [listen](https://storage.googleapis.com/eleven-public-prod/custom/voices/uju3wxzG5OhpWcoi3SMy/ixYUu11jiy8LIVZidnvA.mp3) | `uju3wxzG5OhpWcoi3SMy` |
| 4 | **Russ - Deep Baritone** | Male · neutral American · rich baritone, corporate | Warm authority; classic brand-film voice. | [listen](https://storage.googleapis.com/eleven-public-prod/database/workspace/f05ba25e25fc468d8f10e4da894d36b7/voices/HKFOb9iktHA85uKXydRT/T2SiV29UPEj88uDU1GnJ.mp3) | `HKFOb9iktHA85uKXydRT` |
| 5 | **Aaditya Kapur** | Male · Indian English · deep baritone, confident, friendly | Speaks to the large South-Asian founder audience in the Gulf. | [listen](https://storage.googleapis.com/eleven-public-prod/database/workspace/514d94e9241c48e8b7905375729c436f/voices/xMagNCpMgZ83QOEsHNre/XBLFtDIzSC5cbndC33C1.mp3) | `xMagNCpMgZ83QOEsHNre` |
| 6 | **Charlotte - Warm, Articulate and Confident** | Female · Australian · warm, calm, trustworthy | Premium female option; international sound. | [listen](https://storage.googleapis.com/eleven-public-prod/database/workspace/f6be654af0584fda871df60b907881dc/voices/aRlmTYIQo6Tlg5SlulGC/DntUmUVOibRG7T4gKgeA.mp3) | `aRlmTYIQo6Tlg5SlulGC` |
| 7 | **Riya K. Rao - Professional Voice** | Female · Indian English · professional, confident | Female option for the South-Asian audience. | [listen](https://storage.googleapis.com/eleven-public-prod/database/workspace/514d94e9241c48e8b7905375729c436f/voices/vYENaCJHl4vFKNDYPr8y/8YznKqdHYgEEVWKJexOU.mp3) | `vYENaCJHl4vFKNDYPr8y` |

## Step 2 - paid test on our own line (needs your OK)
The same Shortlist test line read by every candidate on `eleven_v3` (stability 0.5 = Natural), so they can be compared
like for like:

> Free zone, or mainland? In Dubai, that one choice decides who you can sell to. A free-zone company owns one hundred
> percent of itself… but it can't trade directly on the mainland. Corporate tax is nine percent. Not zero.
> From our desk: choose the bank first, then the zone.

- Cost: about **330 credits per voice** (~2,300 for all seven; ~1,000 for a top three).
- Run: **Actions → Voice test (compare settings)** → `channel = shortlist`, `mode = voices`. The seven MP3 links
  appear in the run summary (media.reva-works.com/voice-tests/<run>/). To test fewer, remove candidates from
  `channels/shortlist/profile.json` → `voice_test.candidates` first.
- The test adds each voice to the ElevenLabs account (free; uses voice slots - remove the losers afterwards).

## Step 3 - after you pick
Set `voice_id`, `voice_name` and `narrator_name` in `channels/shortlist/profile.json` (Claude can do it: "use voice 2
for Shortlist"). Then optional fine-tuning with `mode = settings` on the chosen voice.

**Decision (Nov 2026): the owner chose Titan** - the AI channel's voice, already in the account
(`dtSEyYGNJqjrtBArPCVZ`). The Shortlist bible still asks for a calm, premium delivery (3-5 gentle tags, no hype), so
Titan is directed differently here than on the AI channel. The seven voices above stay as alternatives; Titan is
included in the paid comparison as candidate 0 if a like-for-like test is ever wanted.
