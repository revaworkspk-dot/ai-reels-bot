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
