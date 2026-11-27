import React from 'react';
import {AbsoluteFill, Easing, interpolate, spring, useCurrentFrame, useVideoConfig} from 'remotion';
import {Motion} from '../types';

/** Continuous camera movement inside a shot. */
export const CameraMotion: React.FC<{type: Motion; dur: number; children: React.ReactNode}> = ({type, dur: d, children}) => {
  const f = useCurrentFrame();
  const {fps} = useVideoConfig();
  let transform = 'none';
  if (type === 'kenBurns') {
    const s = interpolate(f, [0, d], [1.06, 1.22], {easing: Easing.inOut(Easing.sin)});
    const x = interpolate(f, [0, d], [-20, 20]);
    transform = `scale(${s}) translateX(${x}px)`;
  } else if (type === 'punchIn') {
    // Hold, then a snappy punch-in at the midpoint (classic Shorts editor move).
    const half = Math.floor(d / 2);
    const p = spring({frame: f - half, fps, config: {damping: 14, stiffness: 260}});
    const s = 1.04 + interpolate(f, [0, d], [0, 0.04]) + p * 0.16;
    transform = `scale(${s})`;
  } else if (type === 'pan') {
    const x = interpolate(f, [0, d], [60, -60], {easing: Easing.inOut(Easing.sin)});
    transform = `scale(1.15) translateX(${x}px)`;
  }
  return <AbsoluteFill style={{transform}}>{children}</AbsoluteFill>;
};
