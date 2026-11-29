import React from 'react';
import {Composition} from 'remotion';
import {MapFlight, FlightProps} from './MapFlight';
import {AI, SHORTLIST} from './styles';

const W = 1080, H = 1920, FPS = 30;
const C = (id: string, p: FlightProps, sec = 6) =>
  <Composition id={id} component={MapFlight as unknown as React.FC<Record<string, unknown>>} width={W} height={H} fps={FPS}
    durationInFrames={sec * FPS} defaultProps={p as unknown as Record<string, unknown>} />;

export const Root: React.FC = () => (
  <>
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
  </>
);
