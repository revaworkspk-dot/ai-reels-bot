import type React from 'react';
import {staticFile} from 'remotion';

export const asset = (src: string) =>
  /^https?:\/\//.test(src) || src.startsWith('data:') ? src : staticFile(src);

export const FPS = 30;
export const W = 1080;
export const H = 1920;

/** Vertical position (px from top) of the caption block. Kept above platform UI at the bottom. */
export const CAPTION_Y = 1290;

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
