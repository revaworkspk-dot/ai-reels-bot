import {staticFile} from 'remotion';

export const asset = (src: string) =>
  /^https?:\/\//.test(src) || src.startsWith('data:') ? src : staticFile(src);

export const FPS = 30;
export const W = 1080;
export const H = 1920;

/** Vertical position (px from top) of the caption block. Kept above platform UI at the bottom. */
export const CAPTION_Y = 1290;
