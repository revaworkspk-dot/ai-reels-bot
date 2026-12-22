# Shortlist long video: retention audit (22 Dec 2026, decision 285)

Owner, 22 Dec: "The format is still boring, the image lengths are still drags, sometimes speech does not match what's
playing on the screen for too long ... match it with top 1 percent content producers ... execute".

Audited: pilot run 51025413838 (8.6 min) - watched as contact sheets (one frame every 2 s) next to the shot table with
the words spoken over each shot. Both now come with every build (`pipeline/longform_review.py`, R2 `<run>/review/`).

## 1. What the pilot actually looked like (measured)

| Measure | Pilot (run 51025413838) |
|---|---|
| Shots | 67 in 515 s |
| Something new on screen | every 7.0 s on average |
| Longest stretch with nothing new | 20.4 s (a list card) |
| Time on white text cards | about 260 s of 515 s (half the video); 14 cards held 10-20 s |
| Chapter 3 | about 100 s of white cards in a row (5:00-6:10 is cards and one web page only) |
| Card behaviour | all lines appear in the first 1.5 s, then the card stands still while the voice reads it |
| Distinct pictures | 21 files across 33 picture shots (same clip or photo shown 2-4 times in a row) |
| Web pages | whole page small in the middle, text unreadable, 8-16 s each |
| Stickers / callouts | 7 of 14 shown |
| Speech vs picture | a beat's time was shared evenly by its shots, so e.g. the Lahore clip ran under "price list ... galti", the Arfa tower for 19 s under the ESFCA explanation, the "100%" card under "defence, banking, insurance" |

## 2. What the top channels do (sources)

| Practice | Source |
|---|---|
| Picture and matching words at the same moment (temporal contiguity: better learning in 8 of 8 tests); signalling cues - highlight the word being said - help in 24 of 28 tests; full captions that repeat the narration over a graphic slightly hurt | Mayer, research-based principles for multimedia instruction: https://www.unh.edu/teaching-learning-resource-hub/sites/default/files/media/2023-06/itow-research-based-principles-for-designing-multimedia-instruction-mayer.pdf |
| Two-column script: every sentence or two has its own visual; "every word must pair with" a picture; circles, highlights and zooms that say "look at this"; open in the action, re-confirm the title's promise in the first minute | Johnny Harris on writing videos: https://sozai.app/transcript/johnny-harris-writing-youtube-videos/ |
| "Think about what you're showing people" - no decoration; one primary document as the spine | Vox (Joss Fong): https://www.niemanlab.org/2016/04/inspired-by-independent-youtubers-wary-of-cable-vox-com-takes-its-explainer-mission-to-video/ ; Phil Edwards: https://theexplainers.substack.com/p/making-the-trivialnontrivial-how |
| A visual change every 10-20 s is the floor in the first 3 minutes, a static shot past 40 s is a retention problem, re-hook about every 2 minutes, pattern interrupt at 25-35 s; whoosh on motion, pop on text, hit on impact, never overused. Clarity holds viewers past minute 8, not cut density | AIR study of 100 long-form channels: https://air.io/en/youtube-hacks/advanced-retention-editing-cutting-patterns-that-keep-viewers-past-minute-8 |
| The first 30 s is the "intro" YouTube measures; it must match title and thumbnail | YouTube Help: https://support.google.com/youtube/answer/9314415 |
| End screen in the last 5-20 s | YouTube Help: https://support.google.com/youtube/answer/6388789 |

Not found in any citable source (so treated as our own judgement): exact shot lengths of Dhruv Rathee, Think School,
Wendover or CNBC; on-screen progress bars; Roman Urdu caption preferences.

## 3. Gap, fix, return

| # | Gap | Fix (built) | Cost | Return |
|---|---|---|---|---|
| 1 | Picture drifts off the words | **Word anchors**: a shot starts on the word its `at` names; the pilot was re-planned sentence by sentence (about 2.5x the shots) | code + script plan | highest: fixes "speech does not match" |
| 2 | Cards are finished slides held 10-20 s | **Cards build with the voice**: each line lands on the word that says it, the spoken line is highlighted and the rest step back, numbers count up, quotes arrive word by word, the card pushes in slowly | code | highest: half the runtime was cards |
| 3 | Half the video is white | **Pictures beside the cards** (right 40%, a new picture per line), and long card beats broken by pictures | search + AI pictures | high |
| 4 | Same picture again and again | every search is its own picture, the same file is refused twice in a video, **AI editorial illustrations** (16:9, marked "Illustration", invented people shown as the shot needs, never a real person, no readable writing) for lines with nothing real to photograph; a continued clip jumps closer | about 330 credits a picture, once - kept for re-runs | high |
| 5 | No pattern breaks | **Big kinetic words** on ink or red ("Aur yahin galti hoti hai"), each word on the voice, with a hit; **split screen** (Free zone / Mainland) | code | high |
| 6 | Web pages unreadable | larger page, **push-in to the highlighted line**, red marker sweep; pages without a line scroll | code | medium |
| 7 | Viewer cannot tell where they are | red **progress line** with chapter notches, "02/05 chapter" chip | code | medium |
| 8 | Sound flat inside cards | a quiet tick as each line lands, a hit on big words | 200 credits once | medium |
| 9 | Subtitles in long lines | shorter groups (up to 7 words, break on commas), hidden over big-words shots | code | low-medium |
| 10 | Nobody checks the result | **review step** on every build: shot table with the words spoken, contact sheets, and rules - no picture over 5.9 s, no card or page over 7 s without something new, no photo twice | code | keeps it fixed |
| 11 | Re-runs searched everything again | pictures are kept with the voice (`pics.json`): a re-run reuses them | code | speed, stable results |

Left for later (lower return or needs the owner): a filmed or animated presenter, custom animated diagrams (ownership chart,
money route Pakistan to UAE drawn on the map), YouTube end-screen layout with a next-video slot once a second video exists,
A/B thumbnails.

## 4. Result

See the newest run in `docs/channels/shortlist-longform-audit-result.md` (numbers before and after, links).
