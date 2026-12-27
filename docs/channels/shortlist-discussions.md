# Shortlist Discussions - rules (decision 297)

Its own engine, separate from reels. None of the reel rules apply (no 6-word opening, no word cap, no "no greetings").

## The shape
- **Fahad (host)** opens naturally: "Hi Sara, today I want to go through a question we received..." and frames the case.
  The person who asked is never identified: no name, employer, area, nationality or any detail that points to them.
- **Fahad asks the viewer's follow-ups** until the question is fully answered: "So where can she set up?", "And on the
  mainland?", "But she wants UAE buyers...". He sums up in plain words near the end ("So to sum up...").
- **Sara (guest, Director)** explains like an adviser: the rule, why, the routes, the catch. "It depends" only when she then
  says on what. She gives the desk tip ("From our desk: ...") and invites questions at the end.
- **Length**: 2-3 minutes (about 300-450 spoken words), vertical 9:16, the interview layout (two portrait cards over a Dubai
  skyline, the line's picture or fact card in the middle). Each Sara turn may carry a `fact` headline for the screen.

## What stays from the channel
- Facts only from official sources (laws, government portals, the authority's own pages), checked before the script goes to
  the owner; dated "as of" in the caption; sources in the caption, never on screen.
- Nothing unconfirmed is said as fact. If an official page cannot confirm a point, Sara says where to confirm it
  (e.g. "we check that with the Department of Economy and Tourism for her exact case") - never a guessed rule.
- No promises, no personal legal advice, no prices that are not dated.

## Steps (each after the owner's yes)
1. Script file in `discussions/<channel>/<name>.json` (`turns`, `takeaways`, `caption`, `sources`, `tone_turns`).
2. `discussion.yml` step `card`: the whole conversation posted to Discord (no credits).
3. Step `tone`: only the first `tone_turns` turns voiced (intro + one follow-up) in Fahad's and Sara's voices, posted
   to Discord - the owner sets the tone by ear before the full voice.
4. Full voice and the vertical video (next to build, after the tone is approved).

## How it must sound (owner, 23 Dec: "human beings don't speak like this")
- Spoken English, the way two colleagues actually talk: contractions, "honestly", "yeah", "okay but here's the thing",
  "so basically". Never written phrasing such as "three routes come up", "her contract matters too", "good place to start".
- Pace: the script's `tempo` (1.1 = 10% faster, applied after voicing - eleven_v3 ignores its own speed setting) and `gap`
  between speakers: a random pause in the range given (0.45-0.9 s), different at every change of speaker; reels keep the channel's own pace.

## Look (owner, 23 Dec, after the first video)
- Fahad's first question on the white paper with the watermark; from Sara's first answer a new background at each
  question (a second one when a stretch runs over 22 s), matched to what is said (decision 306): a turn's own `bg`
  words, else Claude's searches from the stretch, else the script's `bg_queries`. A Pixabay clip never used in an
  earlier Discussion (R2 `state/shortlist/disc_bg_used.json`), else a slow zoom on a real photo; soft 6 px blur and a
  deeper dim. The run saves `gen/backgrounds.json` (words, clip or photo, source) for the caption credits.
- The red Shortlist. tab top-left, as on the reels.
- No web page shots: unreadable at this size. Sara's turns show their fact card.

## Format tweaks (owner, 24 Dec, second discussion)
- About 90 seconds (fits Facebook Reels).
- Opening card: the question in big words (`hook`, `hook_seconds` 2.2) lands with a boom and a punch-in shake, like the
  reels' opening; the voice starts after it. Only there - the conversation stays calm.
- The Q stands outside the question box, large, thin red italic serif (Source Serif 4 light italic), clear of the box.
- The opening card shows both portraits (full colour, nobody speaking) so it reads as a conversation from frame one.
- Mixed middle: Sara's turns may carry `big` (one big red figure or short name with a label) instead of a fact card.
