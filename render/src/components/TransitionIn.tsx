import React from 'react';
import {AbsoluteFill, Easing, interpolate, random, useCurrentFrame} from 'remotion';
import {Transition} from '../types';

const clamp = {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'} as const;

/** Wraps a shot and plays its entrance effect on the first frames after the cut. */
export const TransitionIn: React.FC<{type: Transition; children: React.ReactNode}> = ({type, children}) => {
  const f = useCurrentFrame();

  if (type === 'zoom') {
    const s = interpolate(f, [0, 9], [1.45, 1], {...clamp, easing: Easing.out(Easing.cubic)});
    const b = interpolate(f, [0, 7], [16, 0], clamp);
    return <AbsoluteFill style={{transform: `scale(${s})`, filter: `blur(${b}px)`}}>{children}</AbsoluteFill>;
  }

  if (type === 'whip') {
    const x = interpolate(f, [0, 7], [900, 0], {...clamp, easing: Easing.out(Easing.exp)});
    const b = interpolate(f, [0, 6], [28, 0], clamp);
    const sk = interpolate(f, [0, 7], [-14, 0], clamp);
    return <AbsoluteFill style={{transform: `translateX(${x}px) skewX(${sk}deg)`, filter: `blur(${b}px)`}}>{children}</AbsoluteFill>;
  }

  if (type === 'flash') {
    const o = interpolate(f, [0, 8], [1, 0], {...clamp, easing: Easing.out(Easing.quad)});
    const s = interpolate(f, [0, 10], [1.12, 1], {...clamp, easing: Easing.out(Easing.cubic)});
    return (
      <AbsoluteFill>
        <AbsoluteFill style={{transform: `scale(${s})`}}>{children}</AbsoluteFill>
        {/* light leak */}
        <AbsoluteFill style={{
          opacity: o, mixBlendMode: 'screen',
          background: 'radial-gradient(circle at 20% 30%, #ffffff 0%, var(--flash-accent, #ccff00) 25%, var(--flash-primary, #39ff14) 50%, transparent 75%)',
        }} />
      </AbsoluteFill>
    );
  }

  if (type === 'glitch' && f < 10) {
    const amt = interpolate(f, [0, 10], [1, 0], clamp);
    const jx = (random(`gx${f}`) - 0.5) * 60 * amt;
    const slices = [0, 1, 2, 3, 4].map((i) => {
      const top = random(`st${f}-${i}`) * 90;
      const h = 4 + random(`sh${f}-${i}`) * 10;
      const dx = (random(`sd${f}-${i}`) - 0.5) * 160 * amt;
      return {top, h, dx};
    });
    return (
      <AbsoluteFill style={{transform: `translateX(${jx}px)`}}>
        <AbsoluteFill>{children}</AbsoluteFill>
        <AbsoluteFill style={{transform: `translateX(${18 * amt}px)`, mixBlendMode: 'screen', opacity: 0.7, filter: 'sepia(1) saturate(8) hue-rotate(40deg)'}}>{children}</AbsoluteFill>
        <AbsoluteFill style={{transform: `translateX(${-18 * amt}px)`, mixBlendMode: 'screen', opacity: 0.7, filter: 'sepia(1) saturate(8) hue-rotate(110deg)'}}>{children}</AbsoluteFill>
        {slices.map((s, i) => (
          <AbsoluteFill key={i} style={{clipPath: `inset(${s.top}% 0 ${Math.max(0, 100 - s.top - s.h)}% 0)`, transform: `translateX(${s.dx}px)`}}>
            {children}
          </AbsoluteFill>
        ))}
      </AbsoluteFill>
    );
  }

  return <AbsoluteFill>{children}</AbsoluteFill>;
};
