# Shortlist. house brand

Chosen by the owner on 10 Dec 2026 (decision 159) from ten editorial directions
(mock-ups: https://claude.ai/artifact/FnHuURdaoHbhb3SBuFP9LX, direction 1, "the leader page").
Machine-readable: `brand.json`; web tokens: `tokens.css`.

## The mark
- **Tab**: a red `#C8001E` box with **Shortlist.** in white PT Serif regular, sitting low, a thin white hairline inside
  and a faint banknote guilloche. `logo/shortlist-tab.svg` (also PDF, PNG 600/1200/2400).
- **Icon**: the same tab with **S.** `logo/shortlist-icon.svg` (PNG 180/512/1024); 16-48 px use the plain
  `shortlist-icon-small.svg` (no texture).
- The tab hangs from the top edge of a page, slide or header, aligned to the text column. Clear space: half its height.
  Smallest: 72 px wide (18 mm print), below that the S. icon. Never stretch, rotate, outline or recolour it.
- Rebuild every file: `python scripts/logo_svg.py`.

## Colour
| Name | Hex | Use |
|---|---|---|
| Red | `#C8001E` | the tab, kickers, numerals, rules, links: one accent per screen |
| Ink | `#121212` | headlines and text |
| Paper | `#FFFFFF` | the ground |
| Muted | `#5C6470` | standfirsts, captions |
| Line | `#E3E3E3` | hairline rules |
| Chart blue | `#2E6F8E` | second data colour (red leads) |
| Panel | `#E3ECF0` | a pale panel behind a figure or summary, sparingly |

## Type (all SIL Open Font License, files in `fonts/`)
- **PT Serif 400**: the mark only.
- **Source Serif 4 600**: headlines (tight, -0.01em).
- **Source Sans 3 400 / 700**: text / labels, kickers, buttons.

## Texture: banknote guilloche
`texture/guilloche-white-on-red.svg` (always on the tab) and `texture/guilloche-red-on-white.svg` (behind type-only
areas: a cover with no photo, the SAVE THIS card, a hero band), faded out at its edges. Never behind paragraphs or photos.

## Pictures and voice
Real places and things first; AI pictures are realistic editorial scenes, labelled "AI picture", never real people,
brands or landmarks by name. Photos fade into white behind words. Voice: dry, precise, quietly confident; plain
English; one takeaway; no hype; UAE-safe (`channels/shortlist/bible.md`).

## Where it is used
- Carousel slides: `pipeline/post_slides.py` (done).
- Website `sites/shortlist/` (done, live on shortlist.ae, decision 160).
- Still on the old navy/gold Bodoni look until moved: reels (`render/`, `channels/shortlist/look.json`), static ads,
  the Desk.

## Social profiles and app icons
`social/` holds the profile picture, covers and banners per platform, `logo/shortlist-icon-round.svg` the round S. for
circle crops, `logo/favicon.ico` (16/32/48) and 128/192/maskable-512 icons. Rebuild: `node scripts/brand_social.mjs`.
How they go live: `social/README.md` (decision 168).
