import React from 'react';
import {useCurrentFrame, useVideoConfig} from 'remotion';
import {Theme} from '../types';
import {isLight} from '../light';

export const ProgressBar: React.FC<{theme: Theme}> = ({theme}) => {
  const f = useCurrentFrame();
  const {durationInFrames} = useVideoConfig();
  const p = Math.min(1, f / (durationInFrames - 1));
  return (
    <div style={{position: 'absolute', top: 0, left: 0, width: 1080, height: 10, background: isLight(theme) ? 'rgba(17,20,24,0.07)' : 'rgba(255,255,255,0.08)'}}>
      <div style={{
        width: `${p * 100}%`, height: '100%',
        background: isLight(theme) ? theme.primary : `linear-gradient(90deg, ${theme.primary}, ${theme.secondary})`,
        boxShadow: isLight(theme) ? 'none' : `0 0 18px ${theme.primary}, 0 0 36px ${theme.secondary}`,
      }} />
    </div>
  );
};
