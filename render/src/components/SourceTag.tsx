import React from 'react';
import {spring, useCurrentFrame, useVideoConfig} from 'remotion';
import {Theme} from '../types';
import {BODY_FONT} from './Fonts';

/** "SOURCE · Wikipedia" pill, top-left safe zone. Slides in a few frames after the cut. */
export const SourceTag: React.FC<{label: string; theme: Theme}> = ({label, theme}) => {
  const f = useCurrentFrame();
  const {fps} = useVideoConfig();
  const s = spring({frame: f - 5, fps, config: {damping: 16, stiffness: 160}});
  return (
    <div style={{
      position: 'absolute', top: 150, left: 60, transform: `translateX(${(1 - s) * -420}px)`, opacity: s,
      display: 'flex', alignItems: 'center', gap: 14, padding: '14px 26px 14px 18px', borderRadius: 14,
      background: 'rgba(8,6,20,0.78)', border: `2px solid ${theme.primary}88`, boxShadow: `0 0 24px ${theme.primary}55`,
      fontFamily: BODY_FONT, color: 'white', fontSize: 30, fontWeight: 800, letterSpacing: 1,
    }}>
      <div style={{width: 12, height: 12, borderRadius: 6, background: theme.secondary, boxShadow: `0 0 12px ${theme.secondary}`}} />
      <span style={{opacity: 0.6}}>SOURCE</span>
      <span>{label}</span>
    </div>
  );
};
