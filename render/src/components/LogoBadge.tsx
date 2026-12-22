import React from 'react';
import {Img, interpolate, spring, useCurrentFrame, useVideoConfig} from 'remotion';
import {Theme} from '../types';
import {asset} from '../util';
import {BODY_FONT} from './Fonts';
import {isLight, ink, line} from '../light';

/** A real organisation's logo laid on an AI picture as a small card (decision 236): top-left, clear of the series badge
 *  (top-right) and the captions, in the logo's own colours on white - plainly a graphic, never part of the scene.
 *  `symbol`: a mark without its name (Simple Icons) gets the name beside it. `still`: a twin cut keeps it without a new entrance. */
/** side/top: with the speaker badge on (decision 282) the logo card moves to the top-right, under the series badge. */
export const LogoBadge: React.FC<{badge: {src: string; name?: string; symbol?: boolean; still?: boolean}; theme: Theme; side?: 'left' | 'right'; top?: number}> = ({badge, theme, side, top}) => {
  const f = useCurrentFrame();
  const {fps} = useVideoConfig();
  const s = badge.still ? 1 : spring({frame: f - 8, fps, config: {damping: 18}});
  const L = isLight(theme);
  return (
    <div style={{position: 'absolute', top: top ?? 64, ...(side === 'right' ? {right: 50} : {left: 50}), display: 'flex', alignItems: 'center', gap: 18, padding: '16px 24px',
      background: '#FFFFFF', borderRadius: L ? 4 : 14, opacity: s, transform: `translateY(${interpolate(s, [0, 1], [-24, 0])}px)`,
      boxShadow: L ? `0 0 0 2px ${line(theme)}, 0 10px 28px rgba(17,20,24,0.12)` : '0 10px 34px rgba(0,0,0,0.45)'}}>
      <Img src={asset(badge.src)} style={{height: 84, maxWidth: 320, objectFit: 'contain', display: 'block'}} />
      {badge.symbol && badge.name ? (
        <span style={{fontFamily: BODY_FONT, fontWeight: 600, fontSize: 32, color: L ? ink(theme) : '#111418', maxWidth: 360, lineHeight: 1.1}}>{badge.name}</span>
      ) : null}
    </div>
  );
};
