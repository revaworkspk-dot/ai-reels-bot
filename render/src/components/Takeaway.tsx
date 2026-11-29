import React from 'react';
import {AbsoluteFill, spring, useCurrentFrame, useVideoConfig} from 'remotion';
import {Shot, Theme} from '../types';
import {BODY_FONT, DISPLAY_FONT} from './Fonts';

/** Closing "SAVE THIS" card: the reel's key facts, staggered - built for saves and rewatches. */
export const TakeawayShot: React.FC<{shot: Shot; theme: Theme}> = ({shot, theme}) => {
  const f = useCurrentFrame();
  const {fps} = useVideoConfig();
  const head = spring({frame: f, fps, config: {damping: 10, stiffness: 220}});
  const items = shot.takeaways || [];
  return (
    <AbsoluteFill style={{background: `radial-gradient(circle at 50% 40%, ${theme.primary}22, #020703 70%)`, alignItems: 'center'}}>
      <div style={{marginTop: 280, transform: `scale(${0.5 + 0.5 * head}) rotate(${(1 - head) * -6}deg)`, opacity: head,
        fontFamily: DISPLAY_FONT, fontSize: 120, color: theme.emphasisText, background: theme.accent, padding: '4px 34px',
        boxShadow: `0 0 50px ${theme.accent}88, 10px 12px 0 #000`}}>SAVE THIS 🔖</div>
      <div style={{marginTop: 70, width: 900, display: 'flex', flexDirection: 'column', gap: 30}}>
        {items.map((t, i) => {
          const p = spring({frame: f - 8 - i * 7, fps, config: {damping: 13, stiffness: 200}});
          return (
            <div key={i} style={{display: 'flex', alignItems: 'center', gap: 26, opacity: p, transform: `translateX(${(1 - p) * 120}px)`}}>
              <div style={{flex: 'none', width: 70, height: 70, borderRadius: 16, background: theme.primary, color: '#031005',
                fontFamily: DISPLAY_FONT, fontSize: 54, display: 'flex', alignItems: 'center', justifyContent: 'center',
                boxShadow: `0 0 26px ${theme.primary}`}}>✓</div>
              <div style={{fontFamily: BODY_FONT, fontWeight: 800, fontSize: 52, lineHeight: 1.15, color: 'white',
                textShadow: '0 4px 0 #000'}}>{t}</div>
            </div>
          );
        })}
      </div>
      <div style={{position: 'absolute', bottom: 330, fontFamily: BODY_FONT, fontWeight: 900, fontSize: 38, letterSpacing: 3,
        color: theme.primary, opacity: spring({frame: f - 30, fps})}}>{shot.follow ?? "FOLLOW FOR DAILY AI YOU CAN'T MISS"}</div>
    </AbsoluteFill>
  );
};
