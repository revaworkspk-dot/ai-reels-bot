# Plan: map flights (zoom to / from places) + location clip library

Owner asked for Google-Earth-Studio-style zooms. Earth Studio has **no API** (manual browser tool; automating it is
fragile and likely against its terms), but its renders may be used in videos **with Google attribution**.

## 1. Automatic map flights (build in the template; free)
- New shot type `map`: camera flies globe → country → city → exact point (or reverse), glowing pin + label;
  optional `route` (line animation A → B, e.g. Dubai → Singapore) and `pins` (several free zones).
- Rendered inside Remotion with an open-source map engine (MapLibre GL) + OpenStreetMap-based vector tiles
  (e.g. OpenFreeMap / Protomaps), plus a free satellite layer for the from-space segment (check licence: e.g.
  EOX Sentinel-2 cloudless 2016 = CC BY 4.0). On-screen attribution ("© OpenStreetMap contributors", imagery credit).
- Styled per channel profile (AI: dark/neon green; Shortlist: sand/gold/navy).
- Geocoding: Writer gives place name + country; resolve with Nominatim (OSM, respect usage policy) and cache.
- Writer: use `map` when a story has a genuine place (ties into the location tag) or for comparisons.
- **Library cache**: each rendered flight saved to R2 `library/maps/<slug>.mp4` (+ `.json` metadata) and reused.

## 2. Earth Studio hero clips (owner renders, bot reuses)
- Owner renders photorealistic flights for recurring landmarks (Burj Khalifa, Palm Jumeirah, DIFC, ADGM, Dubai South,
  major free zones) in Google Earth Studio (~10 min each), keeps Google's attribution.
- Upload path: a Discord command (`/addclip <place>` with an attached video) or a GitHub upload folder → stored at
  `library/places/<slug>.mp4` with metadata (place, aliases, attribution text).
- Asset step prefers a hero clip when the place matches; falls back to the automatic map flight.

## 3. Later / optional
Google Maps Platform Photorealistic 3D Tiles (Map Tiles API) can be automated, but needs a Cloud billing account,
is paid per use, and its terms on recording/storing renders must be checked before use.
