# Brick & Mortar Global - channel concept and status (decision 240)

**What it is:** a real-estate news channel about new projects and developments in Pakistan, the Gulf and the world's
megaprojects. Every reel puts the project **on the map**: zoom from the country to the exact plot, circle the site,
pin what is around it (airport, motorway, landmark), show a number that matters. Language: **Roman Urdu mix** (owner, 17 Dec) with English property words. Made by the reels bot, run from the
Desk (Marketing > Studio, entity "Brick & Mortar Global") and Discord.

## Status (17 Dec 2026)
| Part | State |
|---|---|
| Channel files `channels/brickandmortarglobal/` | Drafted, `enabled: false`, `voice_ready: false` (no credits spent) |
| Desk entity `brickandmortarglobal` | Added (Studio only, no weekly post target); tick it in Admin > Team > Works on |
| Discord `#brickandmortar` | **Owner**: create it and send the channel id |
| Voice | Owner's clone `rSAaQhkx92qTjJud85i6` (chosen 17 Dec) |
| Publishing keys | Later: `YT_REFRESH_TOKEN_BRICKANDMORTARGLOBAL`, `META_PAGE_TOKEN_…`, `META_PAGE_ID_…`, `IG_USER_ID_…` |
| Map shots | Proof of concept rendered 17 Dec (`scripts/map_poc/`), waiting for the owner's verdict |

## Who it is for
Pakistani buyers (Islamabad/Rawalpindi, Lahore, Karachi), overseas Pakistanis in the Gulf and UK, and Gulf residents
watching Dubai, Abu Dhabi, Riyadh and Doha. Posting slots: PK evening, Gulf evening, UK evening.

## Pillars
| Pillar | Share | Example |
|---|---|---|
| 🏗️ launch | 30% | "Sofia Sapphire: two towers next to Islamabad airport" |
| 🌍 megaproject | 20% | "NEOM's The Line - how much is actually built" |
| 📍 area_guide | 20% | "Mumtaz City on the map: what is 5 minutes away" |
| 📊 market_pulse | 15% | "Dubai rents up X% - which areas" |
| 🧠 explainer | 15% | "Off-plan vs ready: the one rule" |

Formats: on the map, project card, scale, numbers, then vs now, explained. Series: ON THE MAP, MEGAPROJECT WATCH,
WHAT IT COSTS, THEN VS NOW, PROPERTY 101.

## Map shots - how we get Earth-Studio-style zooms
Google Earth Studio has **no API**: it runs in Chrome, signed in, and renders by hand. Its projects are `.esp` files
(JSON camera keyframes) that can be imported, and it can **export 3D tracking data** so overlays (circles, pins, labels)
can be locked to exact points. Renders may be used with "Google Earth" attribution on screen. So three layers:

1. **Automatic map shot (every reel, free)** - a new `map` shot in the Remotion template: MapLibre GL + satellite imagery
   (licensed free layer, e.g. Sentinel-2 cloudless) + OpenStreetMap roads/labels. Moves: `zoom_in` (country -> city ->
   plot), `circle` (pulsing brick-red ring on the site), `pins` (airport / motorway / landmark with distance labels),
   `route` (line drawn from site to airport), `outline` (megaproject boundary). Geocoding from the script's place
   names (Nominatim, cached) plus exact coordinates the owner can type on the storyboard card.
2. **Earth Studio hero clips (owner renders, ~10 min each)** - for the big recurring places (Mumtaz City, Islamabad
   airport, Dubai Marina, Downtown, Palm, NEOM sites). The bot writes the `.esp` project for the reel (camera path from
   the coordinates: orbit, fly-in, top-down), the owner imports it in Earth Studio, renders, and uploads the MP4 +
   tracking JSON to the Desk Library; the template then draws the circle/pins on the tracked points. Clips are reused
   from `library/places/`.
3. **Later, fully automatic 3D** - Google Photorealistic 3D Tiles via the Map Tiles API in CesiumJS can be rendered
   headless on GitHub Actions, but needs a Google Cloud billing key and a check of Google's terms on recording renders.

**Proof of concept first** (as in `docs/MAP_FLIGHTS.md`): render 3 test shots (Pakistan -> Islamabad -> Mumtaz City
circle; Mumtaz City -> airport route; Dubai zoom-out with 3 pins) and post them for the owner before any engine change.

## AI visuals on this channel
Real places use real visuals (official renders, photos, maps). AI video (Veo/Seedance) is for general B-roll only:
keys handover, family on a balcony, calculator and payment plan, motorway at dusk, construction cranes, overseas
buyer in Dubai. The 14 Sofia Sapphire B-roll clips made on 17 Dec are this kind and can go into the Desk Library.

## Map proof of concept (17 Dec 2026)
`scripts/map_poc/render.mjs` + `map.html`: MapLibre GL 4.7 in headless Chromium (SwiftShader), Esri World Imagery
satellite tiles, brand overlays drawn on a canvas (brick-red ring, sand pins, charcoal label cards, Montserrat/Inter),
camera keyframes with a zoom-following centre, each frame waits for all tiles (no pop-in), ffmpeg to H.264.
`node scripts/map_poc/render.mjs <out_dir> [zoom_in|route|dubai]`.
| Shot | Length | Render time (Claude sandbox, CPU only) |
|---|---|---|
| Pakistan -> Islamabad -> Mumtaz City circle | 7 s | 129 s |
| Mumtaz City -> ISB airport, real road route (OSRM, 11.2 km, ~21 min) | 6.5 s | 77 s |
| Dubai pull-back, Marina ring + Palm / Burj Khalifa pins | 7 s | 149-166 s |
Coordinates: Nominatim (Mumtaz City 33.58864, 72.85618; ISB 33.55153, 72.8256). Open points before production:
Esri imagery needs an ArcGIS Location Platform key for commercial use (free tier is large) or another licensed layer;
OSRM's demo server is for tests only (production: our own OSRM/Valhalla or a keyed router); exact plot pins need
coordinates from the owner or the developer's master plan; labels in Roman Urdu/English per script.
