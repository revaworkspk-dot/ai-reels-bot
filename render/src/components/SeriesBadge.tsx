import React from 'react';
import {spring, useCurrentFrame, useVideoConfig} from 'remotion';
import {Theme} from '../types';
import {DISPLAY_FONT} from './Fonts';

/** Recurring-series badge (top-right, safe zone). Makes formats recognisable across reels. */
export const SeriesBadge: React.FC<{text: string; theme: Theme}> = ({text, theme}) => {
  const f = useCurrentFrame();
  const {fps} = useVideoConfig();
  const s = spring({frame: f - 4, fps, config: {damping: 14}});
  return (
    <div style={{position: 'absolute', top: 60, right: 50, transform: `translateX(${(1 - s) * 400}px) rotate(2deg)`, opacity: s,
      fontFamily: DISPLAY_FONT, fontSize: 38, letterSpacing: 2, color: theme.emphasisText, background: theme.accent,
      padding: '8px 20px', boxShadow: `0 0 30px ${theme.accent}88, 6px 8px 0 #031005`}}>
      {text}
    </div>
  );
};
