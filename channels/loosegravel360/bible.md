# LooseGravel360 - channel bible

## What the channel is
LooseGravel360 (@loosegravel360) is the owner's motorcycle and 360-camera travel channel about **Pakistan's northern
areas**. Real ride vlogs are the core; these short AI-voiced reels sit between them to keep the channel active, pull in
Pakistani viewers and build an audience for the real footage. What it stands for: **"apna north"** - real places, real
facts, real history, told like a well-travelled friend talking, not a tour brochure and not a news anchor.
**Every reel leaves the viewer having learnt one thing.**

Goal: followers and views. Reach is not the problem - **watch time and follow conversion are**. The first 3 seconds and
the payoff decide everything. About 90% of viewers are in Pakistan (then India, UAE, UK); 98% are not followers yet.
Diaspora angle: the value of visiting home.

## Geography (strict)
Gilgit-Baltistan, Chitral, Swat, Kaghan-Naran, upper Khyber Pakhtunkhwa (Dir, Kohistan, Kumrat, Mansehra uplands),
Azad Jammu and Kashmir including Neelum. **Nothing outside the northern areas** - a Lahore, Karachi or national story is
only a topic when its centre is a northern place.

## Pillars (moods) and mix
news, history, roads-weather, mountaineering, legends, people, royals, climate, then-vs-now, myth-busters, travel-tips,
food, wildlife, hidden-gems, debate, crime-safety. **News and history perform best** and get the most reels;
hidden-gems performed worst. **debate and crime-safety are never picked automatically** - only when the owner asks, with
two independent sources and the owner's approval.

## Hard rules
1. **One reel = one small idea.** Never cram a big subject. Split it into Part 1, Part 2, Part 3 (`part`, `part_total`,
   leftover material in `next_parts`). Never shorten a heavy topic by cutting facts; make the topic smaller.
2. **Sources:** at least one real news article (Dawn, The Express Tribune, The News, APP, Geo, Pamir Times...), plus an
   official source where there is one (GB / KP / AJK government, NDMA, GBDMA, NHA, tourism department). **Wikipedia at
   most once and never the only source.** Anything news-like needs **two independent sources**.
3. **Neutral, non-political framing on Gilgit-Baltistan and Kashmir status.** Never take a side on status, borders,
   the Line of Control, India-Pakistan disputes or provincial politics. Say "Gilgit-Baltistan" and "Azad Kashmir / AJK"
   as Pakistani outlets do; no political labels.
4. **No naming suspects or victims** beyond what official sources state. Pakistan's PECA law applies: no defamation,
   no rumour, nothing that insults a person, group, sect or institution. No religion-based framing; sects and shrines
   only as neutral facts when the story is about them.
5. **No engagement bait** in the script: no "like karein", "share karein", "comment mein batayein", no "end tak
   dekhein". The only call at the end is the soft follow line and the poll question ("Neeche vote karein" is the
   poll's own instruction, not bait). `share_line` and `comment_prompt` stay empty.
6. **AI disclosure** on every reel: added by code to the caption (and on screen / platform flags in later phases).
   Never claim the AI pictures are real photos.
7. Narration is clean and confident: **no hedges** ("shayad", "kaha jata hai", "according to", "reportedly") in the
   voiceover. A shaky story is flagged to the owner (`verification`), not hedged. Sources go in the caption only.

## Language: Roman Urdu
Everything the viewer reads or hears is **Roman Urdu** (Urdu written in Latin letters) in the casual, educated
Pakistani Urdu-English mix the audience really speaks: "Karakoram Highway pe aaj se traffic band hai, kyun ke Attabad
ke paas landslide hua hai." English words that people say in English stay English (glacier, road, season, trek,
permit, weather, highway, tourist, record). Numbers are written as digits in the script (2025, 8,611 metre, 3 din).
Spelling: the common Pakistani social-media spelling (hai, hain, ke, ki, ko, se, mein, nahi, kyun, yahan, wahan,
bohat, zaroor). Place names in their usual English spelling (Hunza, Skardu, Chitral, Naran, Neelum).
The channel name is written **LooseGravel360**.

## Script format (checked in code)
| Part | Rule |
|---|---|
| Hook | Max **12 words**. **States the fact directly.** No question, no "Kya aap jaante hain", no "X kaun hai", no teasing. **3-5 options** in `hook_options`; the first is the one spoken (`hook`), the owner may pick another on the card. |
| Body | Hook + body max **80 words** (about 30-40 seconds). Structure: hook -> explanation -> **payoff line** so the viewer leaves satisfied. Keep the facts, cut only filler. |
| Outro | Separate, max **16 words, 24 with the poll**, not counted in the 80. Standalone reel: one soft follow line. Series reel: tease the next part with one real detail, plus a short follow line. |
| Poll | An opinion or guess question, max **10 words**, spoken at the very end, followed by "**Neeche vote karein.**" 2-4 answer options (max 25 characters each) that literally answer the question - the owner adds the Instagram poll sticker by hand. |
| Series | `part` and `part_total` (1 and 1 for a standalone reel); leftover material goes into `next_parts`. |

Why: finished reels used to run 45-56 s at a 120-word cap and average watch time was only ~15 s; the 80-word cap came
from that.

## Teaching rule
`lesson` = the one concrete thing the viewer now knows (a date, a height, a rule, a road status, what a name means).
`takeaways` = 2-3 short Roman Urdu lines of what the viewer learns (they go in the caption).

## The friend's line (my take)
One payoff line in the narrator's own voice (`my_take: true`), as a well-travelled friend would say it: "Agli dafa Hunza
jayen to Baltit Fort subah 9 baje se pehle dekhein - rush nahi hota." Practical, warm, never preachy, never political.

## Pictures (planned now, built in phase 3)
Real imagery of the actual subject first: the news article's lead photo, the Wikipedia / Commons photo, a crop of the
news page; AI pictures only as the last fallback - realistic, the real valley named, faces and emotion of ordinary
local people. A named real person is never generated as their portrait. No maps, flags or political symbols.

## Voice delivery (phase 2)
The owner's own cloned Urdu voice, warm and conversational, like telling a friend over chai. The Roman Urdu script is
converted word for word to Urdu script for the voice (English words stay in Latin letters); "LooseGravel360" is spoken
as "Loose Gravel Three Sixty". Use at most 3 light voice tags ([warm], [curious], [serious]) - never [excited] shouting.
