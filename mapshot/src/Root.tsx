import React from 'react';
import {CalculateMetadataFunction, Composition} from 'remotion';
import {MapFlight, FlightProps} from './MapFlight';
import {AI, BMG, SHORTLIST, TOY, TOY_SHORTLIST} from './styles';
import bmg from './data/bmg.json';
import difc from './data/difc.json';

type LL = [number, number];
const P = bmg.places as unknown as Record<string, LL>;
const at = (k: string, label: string, t: number, below = false) => ({lng: P[k][0], lat: P[k][1], label, at: t, below});

const W = 1080, H = 1920, FPS = 30;
const C = (id: string, p: FlightProps, sec = 6) =>
  <Composition id={id} component={MapFlight as unknown as React.FC<Record<string, unknown>>} width={W} height={H} fps={FPS}
    durationInFrames={sec * FPS} defaultProps={p as unknown as Record<string, unknown>} />;

// The reel pipeline's map shot (pipeline/mapshot.py, decision 242): everything comes in as --props, the length too.
type ShotProps = FlightProps & {seconds: number};
const shotMeta: CalculateMetadataFunction<Record<string, unknown>> = ({props}) =>
  ({durationInFrames: Math.max(30, Math.round(Number((props as unknown as ShotProps).seconds || 5) * FPS))});

export const Root: React.FC = () => (
  <>
    <Composition id="MapShot" component={MapFlight as unknown as React.FC<Record<string, unknown>>} width={W} height={H} fps={FPS}
      durationInFrames={150} calculateMetadata={shotMeta}
      defaultProps={{seconds: 5, brand: BMG, from: {lng: 73.05, lat: 33.7, zoom: 6}, to: {lng: 73.05, lat: 33.7, zoom: 11}} as unknown as Record<string, unknown>} />
    {/* Long-form videos (16:9, pipeline/longform.py, decision 276): the same map shot, wide */}
    <Composition id="MapShotWide" component={MapFlight as unknown as React.FC<Record<string, unknown>>} width={1920} height={1080} fps={FPS}
      durationInFrames={150} calculateMetadata={shotMeta}
      defaultProps={{seconds: 5, brand: SHORTLIST, from: {lng: 55.28, lat: 25.21, zoom: 6}, to: {lng: 55.28, lat: 25.21, zoom: 13}} as unknown as Record<string, unknown>} />
    {/* 1. Globe -> UAE -> Dubai Marina, AI neon look */}
    {C('GlobeToMarina', {brand: AI, globe: true, from: {lng: 50, lat: 22, zoom: 1.4}, to: {lng: 55.1403, lat: 25.0805, zoom: 14.2, pitch: 55, bearing: -25},
      pins: [{lng: 55.1403, lat: 25.0805, label: 'DUBAI MARINA', at: 0.97}]}, 7)}
    {/* 2. Dubai -> Singapore route, Shortlist navy/gold */}
    {C('DubaiSingapore', {brand: SHORTLIST, from: {lng: 55.27, lat: 25.2, zoom: 6}, to: {lng: 79.5, lat: 13.5, zoom: 2.9},
      route: {a: [55.27, 25.2], b: [103.82, 1.35]}, title: 'DUBAI vs SINGAPORE',
      pins: [{lng: 55.27, lat: 25.2, label: 'DUBAI', at: 0.05}, {lng: 103.82, lat: 1.35, label: 'SINGAPORE', at: 0.95}]}, 6)}
    {/* 3. Abu Dhabi zoom-out with 3 free-zone pins, Shortlist navy/gold */}
    {C('AbuDhabiZones', {brand: SHORTLIST, from: {lng: 54.389, lat: 24.501, zoom: 14.5, pitch: 50, bearing: 30}, to: {lng: 54.55, lat: 24.6, zoom: 9.3},
      title: 'ABU DHABI FREE ZONES',
      pins: [{lng: 54.389, lat: 24.501, label: 'ADGM', at: 0.6}, {lng: 54.6158, lat: 24.4268, label: 'MASDAR CITY', at: 0.75},
        {lng: 54.65, lat: 24.81, label: 'KEZAD', at: 0.9}]}, 6)}
    {/* Brick & Mortar Global (owner, 17 Dec): the Greater Islamabad reel's map shots. OSM data in data/bmg.json. */}
    {/* 4. Pakistan -> Islamabad: today's 906 km² boundary draws itself, then the areas named in the proposal */}
    {C('BmgIslamabadOutline', {brand: BMG, from: {lng: 70.5, lat: 30.2, zoom: 4.6}, to: {lng: 73.02, lat: 33.76, zoom: 9.2},
      title: 'GREATER ISLAMABAD?', subtitle: 'Proposal · parts of these areas',
      outline: {coords: bmg.ict_outline as LL[], draw: [0.45, 0.72], fill: [0.68, 0.8]},
      badges: [{text: '906 km²  →  3,600 km²?', at: 0.8}],
      pins: [at('rawalpindi', 'RAWALPINDI', 0.92, true), at('fateh_jang', 'FATEH JANG', 0.97, true), at('murree', 'MURREE', 1.02), at('haripur', 'HARIPUR', 1.07)]}, 8)}
    {/* 5. Zero Point -> airport by road, then Mumtaz City */}
    {C('BmgAirportCorridor', {brand: BMG, from: {lng: 73.0654, lat: 33.6943, zoom: 13, pitch: 45, bearing: -20}, to: {lng: 72.95, lat: 33.62, zoom: 10.9},
      title: 'ISLAMABAD → AIRPORT',
      path: {coords: bmg.zero_to_airport as LL[], draw: [0.12, 0.72]},
      badges: [{text: `${bmg.zero_to_airport_km} km · ~${bmg.zero_to_airport_min} min`, at: 0.74}],
      pins: [at('zero_point', 'ZERO POINT', 0.02), at('airport', 'ISLAMABAD AIRPORT', 0.93, true), at('mumtaz_city', 'MUMTAZ CITY', 1.0)]}, 7)}
    {/* 6. Rawalpindi Ring Road draws from Thalian (M-2, next to the airport) to Banth (N-5) */}
    {C('BmgRingRoad', {brand: BMG, from: {lng: 72.84, lat: 33.56, zoom: 12.5, pitch: 40, bearing: 15}, to: {lng: 73.0, lat: 33.5, zoom: 10.2},
      title: 'RAWALPINDI RING ROAD',
      reveal: {segments: bmg.ring_road as [number, number, number][][], draw: [0.3, 0.8]},
      pins: [at('mumtaz_city', 'MUMTAZ CITY', 0.25), at('thalian', 'THALIAN (M-2)', 1.0, true)]}, 7)}
    {/* Earth Studio look (owner, 21 Dec): satellite + terrain, fly in from space, glowing ring, slow orbit, pull back out */}
    {C('SatIslamabadAirport', {brand: BMG, satellite: true, from: {lng: 69.5, lat: 30.0, zoom: 4.2}, to: {lng: 72.8256, lat: 33.549, zoom: 12.6, pitch: 58, bearing: -30},
      orbit: 25, pullout: 3, ring: {lng: 72.8256, lat: 33.549, km: 3, draw: [0.55, 0.72]},
      pins: [{lng: 72.8256, lat: 33.549, label: 'ISLAMABAD AIRPORT', at: 0.74, below: true}]}, 9)}
    {C('SatGwadarPort', {brand: BMG, satellite: true, from: {lng: 66.0, lat: 27.5, zoom: 4.5}, to: {lng: 62.338, lat: 25.112, zoom: 12.8, pitch: 55, bearing: 20},
      orbit: 20, ring: {lng: 62.338, lat: 25.112, km: 1.6, draw: [0.66, 0.84]},
      pins: [{lng: 62.338, lat: 25.112, label: 'GWADAR PORT', at: 0.86}]}, 8)}
    {C('SatIslamabadOutline', {brand: BMG, satellite: true, from: {lng: 70.5, lat: 30.2, zoom: 4.6}, to: {lng: 73.02, lat: 33.72, zoom: 9.4, pitch: 45, bearing: -10},
      orbit: 10, outline: {coords: bmg.ict_outline as LL[], draw: [0.5, 0.75], fill: [0.72, 0.84]},
      pins: [at('rawalpindi', 'RAWALPINDI', 0.92, true)]}, 8)}
    {/* Toy 3D look (27 Dec test): OSM buildings as clay blocks, toy trees, DIFC's real OSM boundary as a glowing fence, slow drone orbit */}
    {C('ToyDIFC', {brand: TOY, toy: true, from: {lng: 55.2795, lat: 25.2085, zoom: 15.0, pitch: 52, bearing: -35},
      to: {lng: 55.2811, lat: 25.2135, zoom: 16.2, pitch: 54, bearing: 10}, orbit: 18, pixelRatio: 0.75,
      outline: {coords: difc.difc_outline as LL[], draw: [0.2, 0.6], fill: [0.55, 0.7], wall: 40}, title: 'DIFC', subtitle: 'Dubai International Financial Centre',
      pins: [{lng: 55.2817, lat: 25.2133, label: 'DIFC', at: 0.85}]}, 8)}
    {C('ToyDIFCRed', {brand: TOY_SHORTLIST, toy: true, from: {lng: 55.2795, lat: 25.2085, zoom: 15.0, pitch: 52, bearing: -35},
      to: {lng: 55.2811, lat: 25.2135, zoom: 16.2, pitch: 54, bearing: 10}, orbit: 18, pixelRatio: 0.75,
      outline: {coords: difc.difc_outline as LL[], draw: [0.2, 0.6], fill: [0.55, 0.7], wall: 40},
      pins: [{lng: 55.2817, lat: 25.2133, label: 'DIFC', at: 0.85}]}, 8)}
  </>
);
