import React, {useEffect, useRef, useState} from 'react';
import {AbsoluteFill, continueRender, delayRender, Easing, interpolate, spring, staticFile, useCurrentFrame, useVideoConfig} from 'remotion';
import * as maplibregl from 'maplibre-gl';
type MLMap = maplibregl.Map;
// The bundler can't build MapLibre's web worker, so serve the prebuilt worker file as a static asset.
maplibregl.setWorkerUrl(staticFile('maplibre-gl-worker.mjs'));
import 'maplibre-gl/dist/maplibre-gl.css';
import {interpolateZoom} from 'd3-interpolate';
import {Brand, styleFor} from './styles';

export type Cam = {lng: number; lat: number; zoom: number; pitch?: number; bearing?: number};
export type Pin = {lng: number; lat: number; label: string; at?: number}; // at = 0..1 of the flight when it pops in
export type FlightProps = {brand: Brand; from: Cam; to: Cam; pins?: Pin[]; route?: {a: [number, number]; b: [number, number]};
  globe?: boolean; title?: string};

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

export const MapFlight: React.FC<FlightProps> = ({brand, from, to, pins = [], route, globe, title}) => {
  const f = useCurrentFrame();
  const {fps, durationInFrames, width, height} = useVideoConfig();
  const ref = useRef<HTMLDivElement>(null);
  const [map, setMap] = useState<MLMap | null>(null);
  const [loadHandle] = useState(() => delayRender('map load'));
  const [, force] = useState(0);

  // flight progress: hold 8% at start, eased flight, hold 22% at the end for pins/labels to read
  const t = interpolate(f, [durationInFrames * 0.08, durationInFrames * 0.78], [0, 1],
    {extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: Easing.inOut(Easing.cubic)});

  useEffect(() => {
    const style = styleFor(brand);
    if (globe) (style as unknown as {projection: unknown}).projection = {type: 'globe'};
    const m = new maplibregl.Map({container: ref.current!, style, center: [from.lng, from.lat], zoom: from.zoom,
      pitch: from.pitch ?? 0, bearing: from.bearing ?? 0, interactive: false, attributionControl: false, fadeDuration: 0,
      canvasContextAttributes: {preserveDrawingBuffer: true, antialias: true}, maxPitch: 75} as maplibregl.MapOptions);
    m.on('load', () => {
      if (route) {
        m.addSource('route', {type: 'geojson', data: {type: 'Feature', properties: {}, geometry: {type: 'LineString', coordinates: []}}});
        m.addLayer({id: 'route-glow', type: 'line', source: 'route', paint: {'line-color': brand.glow, 'line-width': 16, 'line-blur': 10, 'line-opacity': 0.55}});
        m.addLayer({id: 'route', type: 'line', source: 'route', layout: {'line-cap': 'round'}, paint: {'line-color': brand.accent, 'line-width': 5}});
      }
      setMap(m);
      m.once('idle', () => continueRender(loadHandle));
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
    map.jumpTo({center: [lng, lat], zoom: -Math.log2(w), pitch: (from.pitch ?? 0) + ((to.pitch ?? 0) - (from.pitch ?? 0)) * t,
      bearing: (from.bearing ?? 0) + ((to.bearing ?? 0) - (from.bearing ?? 0)) * t});
    if (route) {
      const pts = greatCircle(route.a, route.b);
      const k = Math.max(2, Math.round(pts.length * interpolate(t, [0.25, 0.95], [0, 1], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'})));
      (map.getSource('route') as maplibregl.GeoJSONSource).setData({type: 'Feature', properties: {}, geometry: {type: 'LineString', coordinates: pts.slice(0, k)}});
    }
    let done = false;
    const finish = () => { if (!done) { done = true; force((n) => n + 1); continueRender(h); } };
    map.once('idle', finish);
    map.triggerRepaint();
    const safety = setTimeout(finish, 20000); // never hang the render on one slow tile
    return () => clearTimeout(safety);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, f]);

  const proj = (lng: number, lat: number) => (map ? map.project([lng, lat]) : {x: -999, y: -999});
  const markers = [...pins, ...(route ? [] : [])];
  return (
    <AbsoluteFill style={{background: brand.bg}}>
      <div ref={ref} style={{position: 'absolute', inset: 0, width, height}} />
      <AbsoluteFill style={{background: `radial-gradient(ellipse at center, transparent 55%, rgba(0,0,0,0.55) 100%)`, pointerEvents: 'none'}} />
      {markers.map((p, i) => {
        const appear = (p.at ?? 0.85) * durationInFrames * 0.78;
        const s = spring({frame: f - appear, fps, config: {damping: 9, stiffness: 220}});
        const {x, y} = proj(p.lng, p.lat);
        return (
          <div key={i} style={{position: 'absolute', left: x, top: y, transform: `translate(-50%, -100%) scale(${s})`, opacity: s,
            display: 'flex', flexDirection: 'column', alignItems: 'center'}}>
            <div style={{fontFamily: 'Inter, Arial, sans-serif', fontWeight: 900, fontSize: 34, letterSpacing: 2, color: brand.bg,
              background: brand.accent, padding: '8px 18px', borderRadius: 10, boxShadow: `0 0 30px ${brand.glow}`, whiteSpace: 'nowrap'}}>{p.label}</div>
            <div style={{width: 4, height: 46, background: brand.accent}} />
            <div style={{width: 26, height: 26, borderRadius: 13, background: brand.glow, boxShadow: `0 0 0 8px ${brand.accent}55, 0 0 40px ${brand.glow}`}} />
          </div>
        );
      })}
      {title ? <div style={{position: 'absolute', top: 120, left: 0, right: 0, textAlign: 'center', fontFamily: 'Inter, Arial, sans-serif',
        fontWeight: 900, fontSize: 64, color: brand.label, textShadow: `0 4px 0 #000, 0 0 30px ${brand.glow}`}}>{title}</div> : null}
      <div style={{position: 'absolute', bottom: 40, right: 40, fontFamily: 'Inter, Arial, sans-serif', fontSize: 22, color: '#ffffffaa'}}>
        © OpenStreetMap contributors · OpenFreeMap{globe ? ' · Sentinel-2 cloudless 2016 by EOX' : ''}
      </div>
    </AbsoluteFill>
  );
};
