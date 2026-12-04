import React from 'react';

/**
 * Sticker outlines + shadows as ONE SVG filter instead of chained CSS drop-shadows.
 * Chained drop-shadows cost grows exponentially on CPU-only renderers (a photo cut-out: 397s -> ~40s per 60 frames,
 * decision 108). Same look: a white border of ~10px (what 4-8 stacked 5px shadows really drew) + the old shadow/glow.
 *
 * Usage: const o = outline('neon', theme.primary);  <>{o.defs}<Img style={{filter: o.filter}} /></>
 * The <svg> defs sit next to the element (ids are derived from the settings, so duplicates are identical).
 */
type Shadow = {sd: number; dx?: number; dy?: number; color: string};
type Spec = {border?: {r: number; color: string}; shadows: Shadow[]};

const SPECS = {
  light: (r = 10): Spec => ({border: {r, color: '#f4f1ea'}, shadows: [{sd: 14, dy: 20, color: 'rgba(17,20,24,0.22)'}]}),
  paper: (r = 10): Spec => ({border: {r, color: '#f4f1ea'}, shadows: [{sd: 0, dx: 10, dy: 14, color: 'rgba(0,0,0,0.55)'}]}),
  neon: (c: string, r = 10): Spec => ({border: {r, color: '#f4f1ea'},
    shadows: [{sd: 15, dy: 26, color: 'rgba(0,0,0,0.6)'}, {sd: 11, color: c}]}),
  print: (r = 10, a = 0.25): Spec => ({border: {r, color: '#ffffff'}, shadows: [{sd: 15, dy: 24, color: `rgba(17,20,24,${a})`}]}),
  stickerDark: (c: string, r = 12): Spec => ({border: {r, color: '#f4f1ea'},
    shadows: [{sd: 15, color: c + '66'}, {sd: 0, dx: 12, dy: 16, color: 'rgba(0,0,0,0.55)'}]}),
  stickerLight: (r = 12): Spec => ({border: {r, color: '#f4f1ea'}, shadows: [{sd: 13, dy: 18, color: 'rgba(17,20,24,0.22)'}]}),
  glow: (c: string): Spec => ({shadows: [{sd: 20, dy: 30, color: 'rgba(0,0,0,0.6)'}, {sd: 11, color: c}, {sd: 1.5, color: c}]}),
  coverDark: (c: string): Spec => ({border: {r: 10, color: '#ffffff'}, shadows: [{sd: 20, color: c}]}),
};

const idOf = (key: string) => 'ol-' + key.replace(/[^a-zA-Z0-9]+/g, '_');

const defsFor = (id: string, s: Spec) => {
  const base = s.border ? 'd' : 'SourceAlpha';
  return (
    <svg width={0} height={0} style={{position: 'absolute'}} aria-hidden>
      <filter id={id} x="-25%" y="-25%" width="150%" height="160%" colorInterpolationFilters="sRGB">
        {s.border ? <feMorphology in="SourceAlpha" operator="dilate" radius={s.border.r} result="d" /> : null}
        {s.shadows.map((sh, k) => (
          <React.Fragment key={k}>
            {sh.sd > 0 ? <feGaussianBlur in={base} stdDeviation={sh.sd} result={`b${k}`} /> : null}
            <feOffset in={sh.sd > 0 ? `b${k}` : base} dx={sh.dx ?? 0} dy={sh.dy ?? 0} result={`o${k}`} />
            <feFlood floodColor={sh.color} />
            <feComposite in2={`o${k}`} operator="in" result={`s${k}`} />
          </React.Fragment>
        ))}
        {s.border ? <><feFlood floodColor={s.border.color} /><feComposite in2="d" operator="in" result="w" /></> : null}
        <feMerge>
          {s.shadows.map((_, k) => <feMergeNode key={k} in={`s${k}`} />)}
          {s.border ? <feMergeNode in="w" /> : null}
          <feMergeNode in="SourceGraphic" />
        </feMerge>
      </filter>
    </svg>
  );
};

export type OutlineKind = keyof typeof SPECS;

export const outline = <K extends OutlineKind>(kind: K, ...args: Parameters<(typeof SPECS)[K]>) => {
  const spec = (SPECS[kind] as (...a: unknown[]) => Spec)(...args);
  const id = idOf(`${kind}-${args.join('-')}`);
  return {filter: `url(#${id})`, defs: defsFor(id, spec)};
};
