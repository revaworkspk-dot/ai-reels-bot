"""Channel default location tag (decision 293).

A channel whose profile has "location_default" with "always": true tags every reel in that country: the emirate
the story is about when the script names one, otherwise the default city. The writer's own `location` is kept when
it is already inside the country. Coordinates are added so YouTube can take a recording location.
Channels without the setting (AI, Brick & Mortar Global, ...) keep the writer's genuine-place rule unchanged.
"""
from __future__ import annotations

import re


def _norm(s: str) -> str:
    return re.sub(r"[^a-z]", "", (s or "").lower())


def fix(script: dict, prof: dict) -> dict:
    cfg = prof.get("location_default") or {}
    if not cfg.get("always") or not isinstance(script, dict):
        return script
    country = cfg["country"]
    places = cfg.get("places") or {}  # name -> {"region", "lat", "lng", "words": [...]}
    loc = script.get("location") or {}
    in_country = _norm(loc.get("country")) in {_norm(c) for c in [country, *cfg.get("country_aliases", [])]}
    if in_country and loc.get("city"):
        name = next((n for n in places if _norm(n) in (_norm(loc.get("city")), _norm(loc.get("region")))), None)
        out = {**loc, "country": country}
        if name and "lat" not in out:
            out.update(lat=places[name]["lat"], lng=places[name]["lng"])
            out.setdefault("region", places[name].get("region") or name)
        if name and places[name].get("fb_place_id"):  # owner-verified Facebook place page (decision 295)
            out["fb_place_id"] = str(places[name]["fb_place_id"])
        script["location"] = out
        return script
    text = " ".join(str(script.get(k) or "") for k in ("title", "narration", "topic"))
    def count(name: str) -> int:
        words = (places.get(name) or {}).get("words") or [name]
        return sum(len(re.findall(rf"\b{re.escape(w)}\b", text, re.I)) for w in words)
    best, hits = cfg["city"], count(cfg["city"])
    for name in places:
        if name != cfg["city"] and count(name) > hits:  # the emirate the story names most; a tie stays with the default
            best, hits = name, count(name)
    p = places.get(best) or {}
    script["location"] = {"city": best, "region": p.get("region") or best, "country": country,
                          "why": cfg.get("why", "channel default location"),
                          **({"lat": p["lat"], "lng": p["lng"]} if "lat" in p else {}),
                          **({"fb_place_id": str(p["fb_place_id"])} if p.get("fb_place_id") else {})}
    return script
