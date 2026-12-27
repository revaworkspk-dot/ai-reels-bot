// Brand-styled vector map styles on OpenFreeMap (OpenStreetMap data, OpenMapTiles schema) + EOX Sentinel-2
// cloudless 2016 satellite (CC BY 4.0) for the from-space part. No keys needed.
import type {StyleSpecification} from 'maplibre-gl';

export type Brand = {name: string; bg: string; water: string; land: string; road: string; roadMajor: string; building: string;
  boundary: string; label: string; labelHalo: string; accent: string; glow: string; places?: string[]};

export const AI: Brand = {name: 'ai', bg: '#020703', water: '#03140a', land: '#061a0c', road: '#0f3b1a', roadMajor: '#1f7a32',
  building: '#0b2a14', boundary: '#39ff14', label: '#b9ffb0', labelHalo: '#020703', accent: '#39ff14', glow: '#ccff00'};
export const SHORTLIST: Brand = {name: 'shortlist', bg: '#0b1630', water: '#0a1a3a', land: '#0f1e3d', road: '#22304d',
  roadMajor: '#8a6a3a', building: '#1b2d55', boundary: '#b08d57', label: '#fbfaf7', labelHalo: '#0f1e3d',
  accent: '#b08d57', glow: '#d9be8c'};

// Brick & Mortar Global: brick red on concrete charcoal (channels/brickandmortarglobal/look.json)
export const BMG: Brand = {name: 'brickandmortarglobal', bg: '#141312', water: '#1d2a33', land: '#22201e', road: '#4d4844',
  roadMajor: '#b8664a', building: '#2e2b28', boundary: '#E2552F', label: '#ffffff', labelHalo: '#141312',
  accent: '#E2552F', glow: '#ff8a5c', places: ['country', 'city', 'suburb']};

export const styleFor = (b: Brand): StyleSpecification => ({
  version: 8,
  glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
  sources: {
    omt: {type: 'vector', url: 'https://tiles.openfreemap.org/planet'},
    sat: {type: 'raster', tileSize: 256, maxzoom: 13, attribution: 'Sentinel-2 cloudless 2016 by EOX (CC BY 4.0)',
      tiles: ['https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless_3857/default/g/{z}/{y}/{x}.jpg']},
  },
  layers: [
    {id: 'bg', type: 'background', paint: {'background-color': b.bg}},
    // satellite fades out as we get close, vector map fades in
    {id: 'sat', type: 'raster', source: 'sat',
      paint: {'raster-opacity': ['interpolate', ['linear'], ['zoom'], 3, 1, 7, 0.55, 9, 0], 'raster-saturation': -0.6,
        'raster-brightness-max': 0.75}},
    {id: 'water', type: 'fill', source: 'omt', 'source-layer': 'water',
      paint: {'fill-color': b.water, 'fill-opacity': ['interpolate', ['linear'], ['zoom'], 5, 0.3, 8, 1]}},
    {id: 'landuse', type: 'fill', source: 'omt', 'source-layer': 'landuse', minzoom: 9,
      paint: {'fill-color': b.land, 'fill-opacity': 0.6}},
    {id: 'roads', type: 'line', source: 'omt', 'source-layer': 'transportation', minzoom: 8,
      paint: {'line-color': ['match', ['get', 'class'], ['motorway', 'trunk', 'primary'], b.roadMajor, b.road],
        'line-width': ['interpolate', ['exponential', 1.6], ['zoom'], 8, 0.4, 14, 3, 17, 9]}},
    {id: 'buildings', type: 'fill-extrusion', source: 'omt', 'source-layer': 'building', minzoom: 13,
      paint: {'fill-extrusion-color': b.building, 'fill-extrusion-height': ['coalesce', ['get', 'render_height'], 8],
        'fill-extrusion-base': ['coalesce', ['get', 'render_min_height'], 0], 'fill-extrusion-opacity': 0.9}},
    {id: 'boundary', type: 'line', source: 'omt', 'source-layer': 'boundary', filter: ['<=', ['get', 'admin_level'], 2],
      paint: {'line-color': b.boundary, 'line-width': ['interpolate', ['linear'], ['zoom'], 2, 0.8, 8, 1.8], 'line-opacity': 0.8}},
    {id: 'places', type: 'symbol', source: 'omt', 'source-layer': 'place',
      filter: ['in', ['get', 'class'], ['literal', b.places ?? ['country', 'city', 'town', 'suburb']]],
      layout: {'text-field': ['coalesce', ['get', 'name:en'], ['get', 'name']], 'text-font': ['Noto Sans Bold'],
        'text-size': ['interpolate', ['linear'], ['zoom'], 3, 22, 10, 30, 14, 34], 'text-transform': 'uppercase',
        'text-letter-spacing': 0.08, 'text-max-width': 7, 'text-padding': 8},  // long names wrap (20 Dec: labels cut at the edge)
      paint: {'text-color': b.label, 'text-halo-color': b.labelHalo, 'text-halo-width': 2.5}},
  ],
});


// "Earth Studio" look (owner, 21 Dec): real-colour satellite all the way down (EOxCloudless 2016, CC BY 4.0 - credit on
// screen), 3D terrain from the free Terrarium elevation tiles (AWS open data), only the main roads and place names on top.
export const SAT_CREDIT = 'Imagery: EOxCloudless 2016 by EOX (contains modified Copernicus Sentinel data 2016) · © OpenStreetMap';
// tileBase: the local tile cache (mapshot/tile-cache.mjs) when one runs - every render worker then shares one download
export const satelliteStyle = (b: Brand, tileBase?: string): StyleSpecification => ({
  version: 8,
  glyphs: tileBase ? `${tileBase}/ofm/fonts/{fontstack}/{range}.pbf` : 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
  sources: {
    omt: {type: 'vector', url: tileBase ? `${tileBase}/ofm/planet` : 'https://tiles.openfreemap.org/planet'},
    sat: {type: 'raster', tileSize: 256, maxzoom: 14,
      tiles: [tileBase ? `${tileBase}/sat/{z}/{y}/{x}.jpg` : 'https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless_3857/default/g/{z}/{y}/{x}.jpg']},
    // terrain at zoom 10 at most: the hills read the same in a reel, at a fraction of the tiles (speed, 21 Dec)
    dem: {type: 'raster-dem', tileSize: 256, maxzoom: 10, encoding: 'terrarium',
      tiles: [tileBase ? `${tileBase}/dem/{z}/{x}/{y}.png` : 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png']},
  },
  terrain: {source: 'dem', exaggeration: 1.35},
  sky: {'sky-color': '#7fa6d6', 'horizon-color': '#d9e4f0', 'sky-horizon-blend': 0.6, 'fog-color': '#c9d6e3', 'fog-ground-blend': 0.4},
  layers: [
    {id: 'bg', type: 'background', paint: {'background-color': '#0b1a2a'}},
    {id: 'sat', type: 'raster', source: 'sat', paint: {'raster-saturation': 0.05, 'raster-contrast': 0.12, 'raster-brightness-max': 0.97,
      'raster-fade-duration': 0, 'raster-resampling': 'linear'}},
    {id: 'roads', type: 'line', source: 'omt', 'source-layer': 'transportation', minzoom: 9,
      filter: ['in', ['get', 'class'], ['literal', ['motorway', 'trunk', 'primary']]],
      paint: {'line-color': '#ffffff', 'line-opacity': 0.35, 'line-width': ['interpolate', ['exponential', 1.6], ['zoom'], 9, 0.5, 14, 2.5]}},
    {id: 'places', type: 'symbol', source: 'omt', 'source-layer': 'place',
      filter: ['in', ['get', 'class'], ['literal', b.places ?? ['country', 'city', 'town', 'suburb']]],
      layout: {'text-field': ['coalesce', ['get', 'name:en'], ['get', 'name']], 'text-font': ['Noto Sans Bold'],
        'text-size': ['interpolate', ['linear'], ['zoom'], 3, 22, 10, 28, 14, 32], 'text-transform': 'uppercase',
        'text-letter-spacing': 0.08, 'text-max-width': 7, 'text-padding': 8},
      paint: {'text-color': '#ffffff', 'text-halo-color': 'rgba(0,0,0,0.75)', 'text-halo-width': 2.5}},
  ],
} as unknown as StyleSpecification);


// "Toy 3D" look (27 Dec test, owner saw a DIFC reel with clay-like 3D buildings): light paper ground, OSM buildings
// extruded in soft grey/beige with one warm light, green parks, white streets, no labels (the reel's captions do that).
// OpenStreetMap only (decision 242): OpenFreeMap vector tiles, no satellite, no Google tiles. Toy trees are drawn in
// MapFlight from the street lines.
export const TOY: Brand = {name: 'toy', bg: '#e8e2d6', water: '#a8cdd6', land: '#ece6da', road: '#fbfaf6', roadMajor: '#ffffff',
  building: '#d8d2c6', boundary: '#ffd21f', label: '#1c1c1c', labelHalo: '#ffffff', accent: '#ffd21f', glow: '#ffe873'};
// the same look in the Shortlist house red (decision 163)
export const TOY_SHORTLIST: Brand = {...TOY, name: 'toy-shortlist', boundary: '#C8001E', accent: '#C8001E', glow: '#ff5a6e'};

export const toyStyle = (b: Brand, tileBase?: string): StyleSpecification => ({
  version: 8,
  glyphs: tileBase ? `${tileBase}/ofm/fonts/{fontstack}/{range}.pbf` : 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
  sources: {omt: {type: 'vector', url: tileBase ? `${tileBase}/ofm/planet` : 'https://tiles.openfreemap.org/planet'}},
  light: {anchor: 'map', position: [1.3, 210, 35], color: '#fff6e8', intensity: 0.42},
  layers: [
    {id: 'bg', type: 'background', paint: {'background-color': b.land}},
    {id: 'landcover', type: 'fill', source: 'omt', 'source-layer': 'landcover', filter: ['in', ['get', 'class'], ['literal', ['grass', 'wood', 'farmland']]],
      paint: {'fill-color': '#bcd99c', 'fill-opacity': 0.9}},
    {id: 'park', type: 'fill', source: 'omt', 'source-layer': 'park', paint: {'fill-color': '#b6d696'}},
    {id: 'landuse', type: 'fill', source: 'omt', 'source-layer': 'landuse', filter: ['in', ['get', 'class'], ['literal', ['grass', 'park', 'cemetery', 'pitch']]],
      paint: {'fill-color': '#bcd99c'}},
    {id: 'water', type: 'fill', source: 'omt', 'source-layer': 'water', paint: {'fill-color': b.water}},
    {id: 'roads-case', type: 'line', source: 'omt', 'source-layer': 'transportation', filter: ['!=', ['get', 'class'], 'path'],
      paint: {'line-color': '#d9d2c4', 'line-width': ['interpolate', ['exponential', 1.6], ['zoom'], 12, 1.5, 15, 8, 17, 26]}},
    {id: 'roads', type: 'line', source: 'omt', 'source-layer': 'transportation', filter: ['!=', ['get', 'class'], 'path'],
      layout: {'line-cap': 'round', 'line-join': 'round'},
      paint: {'line-color': b.road, 'line-width': ['interpolate', ['exponential', 1.6], ['zoom'], 12, 1, 15, 6, 17, 22]}},
    {id: 'buildings', type: 'fill-extrusion', source: 'omt', 'source-layer': 'building',
      paint: {'fill-extrusion-color': ['interpolate', ['linear'], ['coalesce', ['get', 'render_height'], 8], 0, '#e4ded2', 80, b.building, 300, '#c9c4bb'],
        'fill-extrusion-height': ['coalesce', ['get', 'render_height'], 8], 'fill-extrusion-base': ['coalesce', ['get', 'render_min_height'], 0],
        'fill-extrusion-opacity': 1, 'fill-extrusion-vertical-gradient': true}},
  ],
} as unknown as StyleSpecification);
