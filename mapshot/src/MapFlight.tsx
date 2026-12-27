import React, {useEffect, useRef, useState} from 'react';
import {AbsoluteFill, continueRender, delayRender, Easing, interpolate, spring, staticFile, useCurrentFrame, useVideoConfig} from 'remotion';
import * as maplibregl from 'maplibre-gl';
type MLMap = maplibregl.Map;
// The bundler can't build MapLibre's web worker, so serve the prebuilt worker file as a static asset.
maplibregl.setWorkerUrl(staticFile('maplibre-gl-worker.mjs'));
import 'maplibre-gl/dist/maplibre-gl.css';
import {interpolateZoom} from 'd3-interpolate';
import {Brand, SAT_CREDIT, satelliteStyle, styleFor, toyStyle} from './styles';

export type Cam = {lng: number; lat: number; zoom: number; pitch?: number; bearing?: number};
export type Pin = {lng: number; lat: number; label: string; at?: number; below?: boolean}; // at = 0..1 of the flight when it pops in; below = label hangs under the point
type LL = [number, number];
// Shapes drawn over the flight; draw/fill windows are fractions (0..1) of the whole clip.
export type Outline = {coords: LL[]; draw: [number, number]; fill?: [number, number]; wall?: number};   // wall = a glowing see-through fence this many metres high (toy look)   // an area boundary that draws itself, then fills
export type Path = {coords: LL[]; draw: [number, number]};                                // a real road route that draws from A to B
export type Reveal = {segments: [number, number, number][][]; draw: [number, number]};   // many road pieces, each point with its 0..1 order
export type Badge = {text: string; at: number; y?: number};                               // a stat card that pops in (at = 0..1 of the clip)
export type Ring = {lng: number; lat: number; km: number; draw: [number, number]};          // a glowing circle drawn around the spot
export type FlightProps = {brand: Brand; from: Cam; to: Cam; pins?: Pin[]; route?: {a: [number, number]; b: [number, number]};
  globe?: boolean; title?: string; subtitle?: string; outline?: Outline; path?: Path; reveal?: Reveal; badges?: Badge[];
  satellite?: boolean; ring?: Ring; orbit?: number; pullout?: number; tileBase?: string; terrain?: boolean; pixelRatio?: number; vectors?: boolean;
  toy?: boolean; trees?: boolean};  // toy 3D look: clay buildings + toy trees along the streets (27 Dec test)  // Earth Studio look: satellite + terrain, slow orbit, zoom back out

const lum = (hex: string) => { const n = parseInt(hex.slice(1, 7), 16); return (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255; };
const labelW = (t: string) => t.length * 25 + 36 + 2 * Math.max(0, t.length - 1);  // ~ width of a pin label at 34 px, 900 weight, spacing 2
const win = (f: number, n: number, w: [number, number]) =>
  interpolate(f, [w[0] * n, w[1] * n], [0, 1], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: Easing.inOut(Easing.quad)});
// a circle of radius km around a point, as a closed ring of coordinates (drawn like a pen going round)
const circle = (lng: number, lat: number, km: number, n = 180): LL[] => Array.from({length: n + 1}, (_, i) => {
  const a = (i / n) * 2 * Math.PI - Math.PI / 2;
  return [lng + (km / (111.32 * Math.cos((lat * Math.PI) / 180))) * Math.cos(a), lat + (km / 110.57) * Math.sin(a)] as LL;
});
// metres -> degrees near a latitude
const mx = (lat: number) => 1 / (111320 * Math.cos((lat * Math.PI) / 180)), my = 1 / 110570;
const poly = (ring: LL[]) => ({type: 'Feature' as const, properties: {}, geometry: {type: 'Polygon' as const, coordinates: [ring]}});
// a small round blob (n-gon) of radius r metres: a toy tree crown or trunk
const blob = (lng: number, lat: number, r: number, n = 7): LL[] =>
  Array.from({length: n + 1}, (_, i) => [lng + r * mx(lat) * Math.cos((i / n) * 2 * Math.PI), lat + r * my * Math.sin((i / n) * 2 * Math.PI)] as LL);
// the boundary as a band of thin quads, one per segment (extruded into a glowing fence)
const band = (pts: LL[], w = 5) => pts.slice(1).map((b, i) => {
  const a = pts[i], dx = (b[0] - a[0]) / mx(a[1]), dy = (b[1] - a[1]) / my, L = Math.hypot(dx, dy) || 1;
  const ox = (-dy / L) * w * mx(a[1]) / 2, oy = (dx / L) * w * my / 2;
  return poly([[a[0] + ox, a[1] + oy], [b[0] + ox, b[1] + oy], [b[0] - ox, b[1] - oy], [a[0] - ox, a[1] - oy], [a[0] + ox, a[1] + oy]]);
});
// toy trees every ~28 m along both sides of the streets loaded on screen (not motorways), deterministic
const streetTrees = (m: MLMap, seen = new Set<string>(), out: LL[] = []) => {
  const feats = m.querySourceFeatures('omt', {sourceLayer: 'transportation'});
  for (const ft of feats) {
    const cls = String(ft.properties?.class ?? '');
    if (!['primary', 'secondary', 'tertiary', 'trunk', 'minor'].includes(cls)) continue;  // not service lanes: a hedge on every lane looked busy
    const off = ['primary', 'trunk'].includes(cls) ? 16 : cls === 'secondary' ? 12 : 8;
    const g = ft.geometry; const lines = g.type === 'LineString' ? [g.coordinates] : g.type === 'MultiLineString' ? g.coordinates : [];
    for (const ln of lines as LL[][]) for (let i = 1; i < ln.length; i++) {
      const a = ln[i - 1], b = ln[i], dx = (b[0] - a[0]) / mx(a[1]), dy = (b[1] - a[1]) / my, L = Math.hypot(dx, dy);
      const gap = cls === 'minor' ? 42 : 28;
      for (let d = 14; d < L; d += gap) for (const side of [1, -1]) {
        const p: LL = [a[0] + (b[0] - a[0]) * d / L + side * (-dy / L) * off * mx(a[1]), a[1] + (b[1] - a[1]) * d / L + side * (dx / L) * off * my];
        const k = `${Math.round(p[0] / (12 * mx(p[1])))}:${Math.round(p[1] / (12 * my))}`;
        if (!seen.has(k)) { seen.add(k); out.push(p); }
      }
    }
  }
  return out;
};
const line = (coordinates: LL[]) => ({type: 'Feature' as const, properties: {}, geometry: {type: 'LineString' as const, coordinates}});

// Web-mercator helpers so the camera follows a smooth zoom-out-pan-zoom-in arc (van Wijk & Nuij, d3.interpolateZoom).
const merc = (lng: number, lat: number) => [(lng + 180) / 360,
  (1 - Math.log(Math.tan((lat * Math.PI) / 180) + 1 / Math.cos((lat * Math.PI) / 180)) / Math.PI) / 2];
const unmerc = (x: number, y: number) => [x * 360 - 180, (Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) * 180) / Math.PI];

const greatCircle = (a: [number, number], b: [number, number], n = 128): [number, number][] => {
  const r = Math.PI / 180;
  const [l1, p1, l2, p2] = [a[0] * r, a[1] * r, b[0] * r, b[1] * r];
  const d = 2 * Math.asin(Math.sqrt(Math.sin((p2 - p1) / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin((l2 - l1) / 2) ** 2));
  return Array.from({length: n + 1}, (_, i) => {
    const f = i / n, A = Math.sin((1 - f) * d) / Math.sin(d), B = Math.sin(f * d) / Math.sin(d);
    const x = A * Math.cos(p1) * Math.cos(l1) + B * Math.cos(p2) * Math.cos(l2);
    const y = A * Math.cos(p1) * Math.sin(l1) + B * Math.cos(p2) * Math.sin(l2);
    const z = A * Math.sin(p1) + B * Math.sin(p2);
    return [Math.atan2(y, x) / r, Math.atan2(z, Math.sqrt(x * x + y * y)) / r] as [number, number];
  });
};

export const MapFlight: React.FC<FlightProps> = ({brand, from, to, pins = [], route, globe, title, subtitle, outline, path, reveal, badges = [],
  satellite, ring, orbit = 0, pullout = 0, tileBase, terrain = false, pixelRatio, vectors = true, toy, trees = true}) => {
  const f = useCurrentFrame();
  const {fps, durationInFrames, width, height} = useVideoConfig();
  const ref = useRef<HTMLDivElement>(null);
  const [map, setMap] = useState<MLMap | null>(null);
  const [loadHandle] = useState(() => delayRender('map load'));
  const [, force] = useState(0);

  // flight progress: hold 8% at start, eased flight, hold 22% at the end for pins/labels to read
  // with a pull-out the landing comes sooner (62%), the ring draws, then the camera rises again over the last 18%
  const landAt = pullout ? 0.62 : 0.78;
  const t = interpolate(f, [durationInFrames * 0.08, durationInFrames * landAt], [0, 1],
    {extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: Easing.inOut(Easing.cubic)});
  const hold = interpolate(f, [durationInFrames * landAt * 0.8, durationInFrames], [0, 1], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'});
  const rise = pullout ? interpolate(f, [durationInFrames * 0.82, durationInFrames], [0, 1],
    {extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: Easing.inOut(Easing.quad)}) : 0;

  useEffect(() => {
    const style = toy ? toyStyle(brand, tileBase) : satellite ? satelliteStyle(brand, tileBase) : styleFor(brand);
    // flat by default (21 Dec timings, 30 frames on 4 cores: 3D terrain 121 s, flat 21 s; flat hill shading was as slow
    // as terrain) - the satellite photo carries its own light and shadow; terrain: true only where relief is the story
    if (satellite && !terrain) {
      const st = style as unknown as {terrain?: unknown; sources: Record<string, unknown>};
      delete st.terrain;
      delete st.sources.dem;
    }
    if (satellite && !vectors) {  // satellite only: no road / place-name layer (the pins label what matters) - speed
      const st = style as unknown as {layers: {id: string}[]; sources: Record<string, unknown>};
      st.layers = st.layers.filter((l) => !['roads', 'places'].includes(l.id));
      delete st.sources.omt;
    }
    if (globe) (style as unknown as {projection: unknown}).projection = {type: 'globe'};
    const m = new maplibregl.Map({container: ref.current!, style, center: [from.lng, from.lat], zoom: from.zoom,
      pitch: from.pitch ?? 0, bearing: from.bearing ?? 0, interactive: false, attributionControl: false, fadeDuration: 0,
      canvasContextAttributes: {preserveDrawingBuffer: true, antialias: true}, maxPitch: 75,
      // the map drawn at a fraction of the frame's pixels and scaled up (software WebGL is the bottleneck; satellite is
      // 10 m imagery, so 0.5 looks nearly the same - pins and labels are HTML on top and stay sharp)
      ...(pixelRatio ? {pixelRatio} : {})} as maplibregl.MapOptions);
    m.on('load', () => {
      if (route) {
        m.addSource('route', {type: 'geojson', data: {type: 'Feature', properties: {}, geometry: {type: 'LineString', coordinates: []}}});
        m.addLayer({id: 'route-glow', type: 'line', source: 'route', paint: {'line-color': brand.glow, 'line-width': 16, 'line-blur': 10, 'line-opacity': 0.55}});
        m.addLayer({id: 'route', type: 'line', source: 'route', layout: {'line-cap': 'round'}, paint: {'line-color': brand.accent, 'line-width': 5}});
      }
      const glowLine = (id: string) => {
        m.addSource(id, {type: 'geojson', data: line([])});
        m.addLayer({id: `${id}-glow`, type: 'line', source: id, paint: {'line-color': brand.glow, 'line-width': 18, 'line-blur': 12, 'line-opacity': 0.5}});
        m.addLayer({id, type: 'line', source: id, layout: {'line-cap': 'round', 'line-join': 'round'}, paint: {'line-color': brand.accent, 'line-width': 6}});
      };
      if (toy && trees) {
        m.addSource('trunks', {type: 'geojson', data: {type: 'FeatureCollection', features: []}});
        m.addSource('crowns', {type: 'geojson', data: {type: 'FeatureCollection', features: []}});
        m.addLayer({id: 'trunks', type: 'fill-extrusion', source: 'trunks', paint: {'fill-extrusion-color': '#9b8a72', 'fill-extrusion-height': 4}});
        m.addLayer({id: 'crowns', type: 'fill-extrusion', source: 'crowns', paint: {'fill-extrusion-color': '#7fb85e', 'fill-extrusion-base': 3.5,
          'fill-extrusion-height': ['get', 'h'], 'fill-extrusion-vertical-gradient': true}});
      }
      if (outline) {
        m.addSource('area', {type: 'geojson', data: {type: 'Feature', properties: {}, geometry: {type: 'Polygon', coordinates: [outline.coords]}}});
        m.addLayer({id: 'area-fill', type: 'fill', source: 'area', paint: {'fill-color': brand.accent, 'fill-opacity': 0}});
        glowLine('outline');
        if (outline.wall) {
          m.addSource('wall', {type: 'geojson', data: {type: 'FeatureCollection', features: []}});
          m.addLayer({id: 'wall', type: 'fill-extrusion', source: 'wall', paint: {'fill-extrusion-color': brand.glow, 'fill-extrusion-height': outline.wall,
            'fill-extrusion-opacity': 0.7, 'fill-extrusion-vertical-gradient': false}});
        }
      }
      if (path) glowLine('path');
      if (ring) {
        m.addSource('ring-area', {type: 'geojson', data: {type: 'Feature', properties: {}, geometry: {type: 'Polygon', coordinates: [circle(ring.lng, ring.lat, ring.km)]}}});
        m.addLayer({id: 'ring-fill', type: 'fill', source: 'ring-area', paint: {'fill-color': brand.accent, 'fill-opacity': 0}});
        glowLine('ring');
      }
      if (reveal) {
        m.addSource('reveal', {type: 'geojson', data: {type: 'FeatureCollection', features: []}});
        m.addLayer({id: 'reveal-glow', type: 'line', source: 'reveal', paint: {'line-color': brand.glow, 'line-width': 18, 'line-blur': 12, 'line-opacity': 0.5}});
        m.addLayer({id: 'reveal', type: 'line', source: 'reveal', layout: {'line-cap': 'round', 'line-join': 'round'}, paint: {'line-color': brand.accent, 'line-width': 6}});
      }
      if (!(toy && trees)) { setMap(m); m.once('idle', () => continueRender(loadHandle)); return; }
      // toy trees: read the streets where the flight starts AND where it lands (tiles load per view), then plant them
      m.once('idle', () => {
        const seen = new Set<string>(), pts = streetTrees(m, seen);
        m.jumpTo({center: [to.lng, to.lat], zoom: to.zoom, pitch: to.pitch ?? 0, bearing: to.bearing ?? 0});
        // 'idle' can come before the new view's tiles are even asked for: wait until they are in (at most 15 s)
        const ready = (go: () => void, t0 = Date.now()) => setTimeout(() =>
          (Date.now() - t0 > 400 && m.loaded() && m.areTilesLoaded()) || Date.now() - t0 > 15000 ? go() : ready(go, t0), 150);
        m.triggerRepaint();
        ready(() => {
          streetTrees(m, seen, pts);
          // a cap, so a wide tilted view can't stall the render: the 6000 nearest the landing spot
          const d2 = (p: LL) => ((p[0] - to.lng) / mx(to.lat) * my) ** 2 + (p[1] - to.lat) ** 2;
          const all = pts.length > 6000 ? [...pts].sort((a, b) => d2(a) - d2(b)).slice(0, 6000) : pts;
          const h = (p: LL) => Math.abs(Math.sin(p[0] * 9e5 + p[1] * 7e5));  // a little size variety per tree
          (m.getSource('trunks') as maplibregl.GeoJSONSource).setData({type: 'FeatureCollection', features: all.map((p) => poly(blob(p[0], p[1], 0.9, 5)))});
          (m.getSource('crowns') as maplibregl.GeoJSONSource).setData({type: 'FeatureCollection',
            features: all.map((p) => ({...poly(blob(p[0], p[1], 3.4 + 1.4 * h(p))), properties: {h: 9 + 4 * h(p)}}))});
          m.jumpTo({center: [from.lng, from.lat], zoom: from.zoom, pitch: from.pitch ?? 0, bearing: from.bearing ?? 0});
          setMap(m);  // only now: the frames must not move the camera while the trees are read
          m.once('idle', () => continueRender(loadHandle));
        });
      });
    });
    return () => m.remove();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!map) return;
    const h = delayRender(`frame ${f}`);
    const [x0, y0] = merc(from.lng, from.lat), [x1, y1] = merc(to.lng, to.lat);
    const iz = interpolateZoom([x0, y0, 2 ** -from.zoom], [x1, y1, 2 ** -to.zoom]);
    const [x, y, w] = iz(t);
    const [lng, lat] = unmerc(x, y);
    map.jumpTo({center: [lng, lat], zoom: -Math.log2(w) - pullout * rise,
      pitch: (from.pitch ?? 0) + ((to.pitch ?? 0) - (from.pitch ?? 0)) * t * (1 - 0.6 * rise),
      bearing: (from.bearing ?? 0) + ((to.bearing ?? 0) - (from.bearing ?? 0)) * t + orbit * hold});
    if (route) {
      const pts = greatCircle(route.a, route.b);
      const k = Math.max(2, Math.round(pts.length * interpolate(t, [0.25, 0.95], [0, 1], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'})));
      (map.getSource('route') as maplibregl.GeoJSONSource).setData({type: 'Feature', properties: {}, geometry: {type: 'LineString', coordinates: pts.slice(0, k)}});
    }
    const n = durationInFrames;
    if (outline) {
      const k = Math.round(outline.coords.length * win(f, n, outline.draw));
      (map.getSource('outline') as maplibregl.GeoJSONSource).setData(line(outline.coords.slice(0, Math.max(k, 2))));
      map.setPaintProperty('outline', 'line-opacity', k < 2 ? 0 : 1);
      map.setPaintProperty('outline-glow', 'line-opacity', k < 2 ? 0 : 0.5);
      map.setPaintProperty('area-fill', 'fill-opacity', outline.fill ? (toy ? 0.14 : 0.22) * win(f, n, outline.fill) : 0);
      if (outline.wall) (map.getSource('wall') as maplibregl.GeoJSONSource).setData({type: 'FeatureCollection',
        features: k < 2 ? [] : band(outline.coords.slice(0, k))});
    }
    if (ring) {
      const pts = circle(ring.lng, ring.lat, ring.km);
      const k = Math.round(pts.length * win(f, n, ring.draw));
      (map.getSource('ring') as maplibregl.GeoJSONSource).setData(line(pts.slice(0, Math.max(k, 2))));
      map.setPaintProperty('ring', 'line-opacity', k < 2 ? 0 : 1);
      map.setPaintProperty('ring-glow', 'line-opacity', k < 2 ? 0 : 0.55);
      const pulse = win(f, n, [ring.draw[1], Math.min(1, ring.draw[1] + 0.08)]);  // the inside lights up once the ring closes
      map.setPaintProperty('ring-fill', 'fill-opacity', 0.18 * pulse * (0.75 + 0.25 * Math.sin(f / 5)));
    }
    if (path) {
      const k = Math.round(path.coords.length * win(f, n, path.draw));
      (map.getSource('path') as maplibregl.GeoJSONSource).setData(line(path.coords.slice(0, Math.max(k, 2))));
      map.setPaintProperty('path', 'line-opacity', k < 2 ? 0 : 1);
    }
    if (reveal) {
      const p = win(f, n, reveal.draw);
      const features = reveal.segments.map((sg) => line(sg.filter((pt) => pt[2] <= p).map((pt) => [pt[0], pt[1]] as LL)))
        .filter((ft) => ft.geometry.coordinates.length >= 2);
      (map.getSource('reveal') as maplibregl.GeoJSONSource).setData({type: 'FeatureCollection', features});
    }
    let done = false;
    const finish = () => { if (!done) { done = true; force((n) => n + 1); continueRender(h); } };
    map.once('idle', finish);
    // terrain keeps 'idle' from firing on some frames: once every tile on screen is in, the frame is done (speed, 21 Dec)
    const onRender = () => { if (map.areTilesLoaded()) finish(); };
    map.on('render', onRender);
    map.triggerRepaint();
    const safety = setTimeout(finish, satellite ? 8000 : 20000); // never hang the render on one slow tile
    return () => { clearTimeout(safety); map.off('render', onRender); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, f]);

  const proj = (lng: number, lat: number) => (map ? map.project([lng, lat]) : {x: -999, y: -999});
  const markers = [...pins, ...(route ? [] : [])];
  return (
    <AbsoluteFill style={{background: brand.bg}}>
      <div ref={ref} style={{position: 'absolute', inset: 0, width, height}} />
      <AbsoluteFill style={{background: toy ? 'radial-gradient(ellipse at center, transparent 60%, rgba(60,50,30,0.18) 100%)' : `radial-gradient(ellipse at center, transparent 55%, rgba(0,0,0,0.55) 100%)`, pointerEvents: 'none'}} />
      {/* soft edges (20 Dec checker: "a stray 'B' label is cut off at the left edge"): a place name the map engine puts
          across the frame edge fades out into the map's own background instead of being sliced in half */}
      {satellite || toy ? null : <AbsoluteFill style={{pointerEvents: 'none', background: [
        `linear-gradient(90deg, ${brand.bg} 0px, ${brand.bg}00 120px)`,
        `linear-gradient(270deg, ${brand.bg} 0px, ${brand.bg}00 120px)`,
        `linear-gradient(180deg, ${brand.bg} 0px, ${brand.bg}00 110px)`,
        `linear-gradient(0deg, ${brand.bg} 0px, ${brand.bg}00 110px)`].join(', ')}} />}
      {markers.map((p, i) => {
        const appear = (p.at ?? 0.85) * durationInFrames * 0.78;
        const s = spring({frame: f - appear, fps, config: {damping: 9, stiffness: 220}});
        const {x, y} = proj(p.lng, p.lat);
        return (
          <div key={i} style={{position: 'absolute', left: x, top: y, transform: `translate(-50%, ${p.below ? '-13px' : '-100%'}) scale(${s})`, opacity: s,
            display: 'flex', flexDirection: p.below ? 'column-reverse' : 'column', alignItems: 'center'}}>
            <div style={{fontFamily: 'Inter, Arial, sans-serif', fontWeight: 900, fontSize: 34, letterSpacing: 2, color: toy ? (lum(brand.accent) < 0.5 ? '#ffffff' : '#1c1c1c') : brand.bg,
              background: brand.accent, padding: '8px 18px', borderRadius: 10, boxShadow: `0 0 30px ${brand.glow}`, whiteSpace: 'nowrap',
              // keep the label inside the frame: a pin near the edge moves its label inwards (the stem stays on the place)
              transform: `translateX(${Math.round(Math.min(Math.max(x, 24 + labelW(p.label) / 2), width - 24 - labelW(p.label) / 2) - x)}px)`}}>{p.label}</div>
            <div style={{width: 4, height: 46, background: brand.accent}} />
            <div style={{width: 26, height: 26, borderRadius: 13, background: brand.glow, boxShadow: `0 0 0 8px ${brand.accent}55, 0 0 40px ${brand.glow}`}} />
          </div>
        );
      })}
      {badges.map((b, i) => {
        const s = spring({frame: f - b.at * durationInFrames, fps, config: {damping: 12, stiffness: 180}});
        return <div key={`b${i}`} style={{position: 'absolute', left: 0, right: 0, top: b.y ?? 1480, display: 'flex', justifyContent: 'center',
          opacity: s, transform: `scale(${0.6 + 0.4 * s})`}}>
          <div style={{fontFamily: 'Inter, Arial, sans-serif', fontWeight: 900, fontSize: 60, color: toy ? '#1c1c1c' : '#fff', background: toy ? '#ffffffe6' : brand.bg + 'e6',
            border: `4px solid ${brand.accent}`, borderRadius: 18, padding: '18px 36px', boxShadow: `0 0 40px ${brand.glow}55`}}>{b.text}</div>
        </div>;
      })}
      {subtitle ? <div style={{position: 'absolute', top: 210, left: 60, right: 60, textAlign: 'center', fontFamily: 'Inter, Arial, sans-serif',
        fontWeight: 700, fontSize: 38, color: brand.label, opacity: 0.9, textShadow: toy ? '0 2px 0 #fff' : '0 3px 0 #000'}}>{subtitle}</div> : null}
      {title ? <div style={{position: 'absolute', top: 120, left: 0, right: 0, textAlign: 'center', fontFamily: 'Inter, Arial, sans-serif',
        fontWeight: 900, fontSize: 64, color: brand.label, textShadow: toy ? '0 3px 0 #fff' : `0 4px 0 #000, 0 0 30px ${brand.glow}`}}>{title}</div> : null}
      <div style={{position: 'absolute', bottom: 40, left: 40, right: 40, textAlign: 'right', fontFamily: 'Inter, Arial, sans-serif', fontSize: 22, color: toy ? '#00000088' : '#ffffffaa', textShadow: toy ? 'none' : '0 1px 3px #000'}}>
        {satellite ? SAT_CREDIT : <>© OpenStreetMap contributors · OpenFreeMap{globe ? ' · Sentinel-2 cloudless 2016 by EOX' : ''}</>}
      </div>
    </AbsoluteFill>
  );
};
