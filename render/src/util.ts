import type React from 'react';
import {staticFile} from 'remotion';

export const asset = (src: string) =>
  /^https?:\/\//.test(src) || src.startsWith('data:') ? src : staticFile(src);

export const FPS = 30;
export const W = 1080;
export const H = 1920;

/** Vertical position (px from top) of the caption block. Kept above platform UI at the bottom. */
export const CAPTION_Y = 1290;
// Light looks, caption style 'lower': the caption strip's fixed band; graphics use the space above it (GRAPHIC_BOTTOM).
export const LOWER_BAND_Y = 1420;
export const GRAPHIC_BOTTOM = 1390;

/**
 * Zoom into a highlighted phrase so it is readable on a phone: after the highlighter starts, the page content scales
 * (up to 3.2x) around the phrase and moves it to the middle of the window. Apply to a wrapper that holds the page image
 * AND the highlight boxes (so they stay aligned); the browser frame/card itself does not grow.
 */
export const highlightZoom = (
  hl: {x: number; y: number; w: number; h: number; delay?: number} | undefined,
  width: number, height: number, frame: number, fps: number,
): {style: React.CSSProperties; p: number} => {
  if (!hl) return {style: {}, p: 0};
  const cx = ((hl.x + hl.w / 2) / 100) * width;
  const cy = ((hl.y + hl.h / 2) / 100) * height;
  const wpx = (hl.w / 100) * width;
  const hpx = (hl.h / 100) * height;
  const s = Math.max(1, Math.min(3.2, (width * 0.94) / wpx, (height * 0.3) / hpx));
  const start = ((hl.delay ?? 0.5) + 0.35) * fps;
  const t = Math.min(1, Math.max(0, (frame - start) / (0.7 * fps)));
  const p = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2; // ease in-out
  // keep the zoomed page covering the window: clamp the shift so no empty edge shows
  const k = 1 + (s - 1) * p;
  const maxX = (width * (k - 1)) / 2, maxY = (height * (k - 1)) / 2;
  const tx = Math.max(-maxX, Math.min(maxX, (width / 2 - cx) * k)) * (p > 0 ? 1 : 0);
  const ty = Math.max(-maxY, Math.min(maxY, (height / 2 - cy) * k)) * (p > 0 ? 1 : 0);
  return {style: {transformOrigin: 'center center', transform: `translate(${tx}px, ${ty}px) scale(${k})`}, p};
};

/** Spotlight for a highlighted phrase: everything else on the page dims as the zoom lands, so cropped neighbours read as
 * intentionally out of focus and the phrase stays the brightest thing on screen. Place inside the zoomed wrapper. */
export const spotlightStyle = (hl: {x: number; y: number; w: number; h: number}, p: number): React.CSSProperties => ({
  position: 'absolute', left: `${hl.x - 0.8}%`, top: `${hl.y - 0.8}%`, width: `${hl.w + 1.6}%`, height: `${hl.h + 1.6}%`,
  borderRadius: 8, boxShadow: `0 0 0 4000px rgba(0,0,0,${0.5 * p})`, pointerEvents: 'none',
});

export type Entry = 'slideUp' | 'rollIn' | 'dropIn' | 'swingIn' | 'slam';

/**
 * How a cut-out / photo / collage element arrives. p = spring progress 0..1 (the caller picks the spring), f = frame.
 * slideUp: rises in; rollIn: rolls in from the side; dropIn: falls from above and bounces; swingIn: swings down like a
 * hung picture; slam: lands big and hard (the "bang", for twists).
 */
export const entryStyle = (entry: Entry | undefined, p: number, side = 1): React.CSSProperties => {
  const q = 1 - p;
  switch (entry) {
    case 'rollIn':
      return {transform: `translateX(${q * 760 * side}px) rotate(${q * 140 * side}deg)`, opacity: Math.min(1, p * 2)};
    case 'dropIn':
      return {transform: `translateY(${q * -1100}px) rotate(${q * -6 * side}deg)`, opacity: Math.min(1, p * 3)};
    case 'swingIn':
      return {transform: `rotate(${q * -38 * side}deg)`, transformOrigin: '50% -10%', opacity: Math.min(1, p * 2.5)};
    case 'slam': {
      const k = Math.max(-0.06, q); // land hard with a small bounce, never shrink far below full size
      return {transform: `scale(${1 + k * 1.4}) rotate(${k * -8 * side}deg)`, opacity: Math.min(1, p * 4)};
    }
    case 'slideUp':
    default:
      return {transform: `translateY(${q * 160}px) scale(${0.55 + 0.45 * p})`, opacity: p};
  }
};

/** Spring settings per entry: a drop bounces, a slam hits fast and hard. */
export const entrySpring = (entry: Entry | undefined) =>
  entry === 'dropIn' ? {damping: 9, stiffness: 120} : entry === 'slam' ? {damping: 14, stiffness: 420}
    : entry === 'rollIn' ? {damping: 15, stiffness: 110} : entry === 'swingIn' ? {damping: 7, stiffness: 140}
    : {damping: 8, stiffness: 220};
