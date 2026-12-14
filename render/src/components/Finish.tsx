import React from 'react';
import {AbsoluteFill, useCurrentFrame} from 'remotion';
import {Theme} from '../types';
import {isLight} from '../light';

/** Final "colorist" layer: film grain, scanlines, vignette. */
export const Finish: React.FC<{theme?: Theme}> = ({theme}) => {
  const f = useCurrentFrame();
  const seed = f % 12;
  if (isLight(theme)) return null; // clean print look: no grain, scanlines or vignette
  return (
    <AbsoluteFill style={{pointerEvents: 'none'}}>
      {theme?.scanlines === false ? null : <AbsoluteFill style={{
        background: 'repeating-linear-gradient(0deg, rgba(255,255,255,0.025) 0px, rgba(255,255,255,0.025) 1px, transparent 2px, transparent 4px)',
      }} />}
      {theme?.grain === 0 ? null : <svg width="1080" height="1920" style={{position: 'absolute', opacity: theme?.grain ?? 0.09, mixBlendMode: 'overlay'}}>
        <filter id={`grain-${seed}`}>
          <feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves="2" seed={seed} stitchTiles="stitch" />
          <feColorMatrix type="saturate" values="0" />
        </filter>
        <rect width="100%" height="100%" filter={`url(#grain-${seed})`} />
      </svg>}
      <AbsoluteFill style={{background: 'radial-gradient(ellipse at center, transparent 58%, rgba(0,0,0,0.38) 100%)'}} />
    </AbsoluteFill>
  );
};
