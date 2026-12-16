import React from 'react';
import {spring, useCurrentFrame, useVideoConfig} from 'remotion';
import {Theme} from '../types';
import {BODY_FONT, DISPLAY_FONT} from './Fonts';
import {isLight} from '../light';

/** Recurring-series badge (top-right, safe zone). Makes formats recognisable across reels. */
/** low: a recorded website is on screen - the badge sits under its browser bar (150 px), never over it (owner, 16 Dec). */
export const SeriesBadge: React.FC<{text: string; theme: Theme; low?: boolean}> = ({text, theme, low}) => {
  const f = useCurrentFrame();
  const {fps} = useVideoConfig();
  const s = spring({frame: f - 4, fps, config: {damping: 14}});
  return (
    <div style={{position: 'absolute', top: low ? 186 : 60, right: 50, transform: `translateX(${(1 - s) * 400}px) rotate(${isLight(theme) ? 0 : 2}deg)`, opacity: s,
      ...(isLight(theme) ? {fontFamily: BODY_FONT, fontWeight: 700, fontSize: 28, letterSpacing: 4, textTransform: 'uppercase'}
        : {fontFamily: DISPLAY_FONT, fontSize: 38, letterSpacing: 2}),
      color: theme.emphasisText, background: theme.accent,
      padding: isLight(theme) ? '12px 20px' : '8px 20px', boxShadow: isLight(theme) ? 'none' : `0 0 30px ${theme.accent}88, 6px 8px 0 #031005`}}>
      {text}
    </div>
  );
};
