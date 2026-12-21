import React from 'react';
import {AbsoluteFill, spring, useCurrentFrame, useVideoConfig} from 'remotion';
import {Shot, Theme} from '../types';
import {BODY_FONT, DISPLAY_FONT} from './Fonts';
import {ink, isLight, line, paper, softShadow} from '../light';

/** Closing "SAVE THIS" card: the reel's key facts, staggered - built for saves and rewatches. */
export const TakeawayShot: React.FC<{shot: Shot; theme: Theme}> = ({shot, theme}) => {
  const f = useCurrentFrame();
  const {fps} = useVideoConfig();
  const head = spring({frame: f, fps, config: {damping: 10, stiffness: 220}});
  const items = shot.takeaways || [];
  if (isLight(theme)) return <LightTakeaway shot={shot} theme={theme} />;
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
      {shot.ask ? (
        // the reel's closing comment question, on screen as well as spoken (owner, 21 Dec: get people commenting)
        <div style={{position: 'absolute', bottom: 420, left: 80, right: 80, display: 'flex', gap: 18, alignItems: 'flex-start',
          padding: '22px 28px', borderRadius: 22, background: 'rgba(255,255,255,0.08)', border: `3px solid ${theme.primary}`,
          opacity: spring({frame: f - 20, fps}), fontFamily: BODY_FONT, fontWeight: 800, fontSize: 42, lineHeight: 1.2, color: 'white'}}>
          <span style={{flex: 'none'}}>💬</span><span>{shot.ask}</span>
        </div>
      ) : null}
      <div style={{position: 'absolute', bottom: 330, fontFamily: BODY_FONT, fontWeight: 900, fontSize: 38, letterSpacing: 3,
        color: theme.primary, opacity: spring({frame: f - 30, fps})}}>{shot.follow ?? "FOLLOW FOR DAILY AI YOU CAN'T MISS"}</div>
    </AbsoluteFill>
  );
};

/** House-brand version (theme.mode 'light', Shortlist - decision 253): white paper, ink text, one red label, calm
 *  fade-and-rise entries (no bounce or wobble, decision 191), serif 600 never bold (decision 193). */
const LightTakeaway: React.FC<{shot: Shot; theme: Theme}> = ({shot, theme}) => {
  const f = useCurrentFrame();
  const {fps} = useVideoConfig();
  const calm = (d: number) => spring({frame: f - d, fps, config: {damping: 200, stiffness: 120}});
  const head = calm(0);
  const items = shot.takeaways || [];
  return (
    <AbsoluteFill style={{background: paper(theme), alignItems: 'center'}}>
      <div style={{marginTop: 300, opacity: head, transform: `translateY(${(1 - head) * 24}px)`, fontFamily: DISPLAY_FONT,
        fontWeight: 600, fontSize: 104, color: theme.emphasisText, background: theme.accent, padding: '6px 36px'}}>SAVE THIS</div>
      <div style={{marginTop: 80, width: 900, display: 'flex', flexDirection: 'column'}}>
        {items.map((t, i) => {
          const p = calm(8 + i * 7);
          return (
            <div key={i} style={{display: 'flex', alignItems: 'center', gap: 28, padding: '28px 0', opacity: p,
              transform: `translateY(${(1 - p) * 20}px)`, borderTop: i === 0 ? `3px solid ${ink(theme)}` : `1px solid ${line(theme)}`}}>
              <div style={{flex: 'none', width: 64, height: 64, borderRadius: 32, background: theme.accent, color: theme.emphasisText,
                fontFamily: BODY_FONT, fontWeight: 600, fontSize: 40, display: 'flex', alignItems: 'center', justifyContent: 'center',
                boxShadow: softShadow}}>✓</div>
              <div style={{fontFamily: BODY_FONT, fontWeight: 600, fontSize: 52, lineHeight: 1.18, color: ink(theme)}}>{t}</div>
            </div>
          );
        })}
      </div>
      {shot.ask ? (
        <div style={{position: 'absolute', bottom: 420, left: 80, right: 80, display: 'flex', gap: 18, alignItems: 'flex-start',
          padding: '22px 28px', background: paper(theme), borderLeft: `8px solid ${theme.accent}`, boxShadow: softShadow,
          opacity: calm(20), fontFamily: BODY_FONT, fontWeight: 600, fontSize: 40, lineHeight: 1.22, color: ink(theme)}}>
          <span style={{flex: 'none'}}>💬</span><span>{shot.ask}</span>
        </div>
      ) : null}
      {shot.follow ? (
        <div style={{position: 'absolute', bottom: 330, fontFamily: BODY_FONT, fontWeight: 600, fontSize: 38, letterSpacing: 1,
          color: theme.accent, opacity: calm(30)}}>{shot.follow}</div>
      ) : null}
    </AbsoluteFill>
  );
};
