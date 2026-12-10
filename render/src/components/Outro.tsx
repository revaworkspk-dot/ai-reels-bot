import React from 'react';
import {AbsoluteFill, Easing, Img, interpolate, OffthreadVideo, spring, useCurrentFrame, useVideoConfig} from 'remotion';
import {Shot, Theme} from '../types';
import {asset} from '../util';
import {BODY_FONT, DISPLAY_FONT} from './Fonts';
import {ink, isLight, muted, paper} from '../light';

const clamp = {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'} as const;

/**
 * Brand end slate (like a news channel's): the reel's last picture blurs and darkens, the icon lands, opens into the
 * full wordmark, then the call to action and the contact line appear. Driven by look.json -> outro.
 */
export const OutroShot: React.FC<{shot: Shot; theme: Theme}> = ({shot, theme}) => {
  const f = useCurrentFrame();
  const {fps} = useVideoConfig();
  const o = shot.outro!;
  const blur = interpolate(f, [0, 14], [0, 28], {...clamp, easing: Easing.out(Easing.cubic)});
  const dim = interpolate(f, [0, 14], [0, 0.9], clamp);
  const icon = spring({frame: f - 6, fps, config: {damping: 12, stiffness: 170}});
  const open = interpolate(f, [26, 40], [0, 1], {...clamp, easing: Easing.inOut(Easing.cubic)});
  const line = interpolate(f, [30, 38], [0, 340], {...clamp, easing: Easing.out(Easing.cubic)});
  const cta = spring({frame: f - 40, fps, config: {damping: 14, stiffness: 160}});
  const contact = spring({frame: f - 50, fps, config: {damping: 14, stiffness: 160}});
  const L = isLight(theme);
  const bgStyle: React.CSSProperties = {width: '100%', height: '100%', objectFit: 'cover', filter: `blur(${blur}px) saturate(0.6) brightness(${L ? 1 : 1 - dim * 0.45})`,
    transform: `scale(${1.08 + f * 0.0012})`};
  return (
    <AbsoluteFill style={{background: L ? paper(theme) : theme.bgBottom, overflow: 'hidden'}}>
      {o.bgVideo ? <OffthreadVideo src={asset(o.bgVideo)} muted style={bgStyle} />
        : o.bg ? <Img src={asset(o.bg)} style={bgStyle} /> : null}
      <AbsoluteFill style={{background: L ? `${paper(theme)}${Math.round(dim * 235).toString(16).padStart(2, '0')}`
        : `radial-gradient(ellipse at 50% 45%, ${theme.bgTop}${Math.round(dim * 200).toString(16).padStart(2, '0')}, ${theme.bgBottom}${Math.round(dim * 255).toString(16).padStart(2, '0')} 75%)`}} />
      <AbsoluteFill style={{alignItems: 'center', justifyContent: 'center', flexDirection: 'column'}}>
        <div style={{position: 'relative', width: 900, height: 330, display: 'flex', alignItems: 'center', justifyContent: 'center', marginTop: -220}}>
          {/* the icon lands, then gives way to the full wordmark */}
          <Img src={asset(o.icon)} style={{position: 'absolute', height: 230 * (0.6 + 0.4 * icon), opacity: icon * (1 - open),
            transform: `scale(${1 - 0.25 * open})`, filter: L && !o.keepColour ? 'brightness(0.15)' : undefined}} />
          <Img src={asset(o.wordmark)} style={{position: 'absolute', width: 640, opacity: open,
            transform: `scale(${0.92 + 0.08 * open})`, filter: `blur(${(1 - open) * 8}px)${L && !o.keepColour ? ' brightness(0.15)' : ''}`}} />
        </div>
        <div style={{width: line, height: 3, background: L ? theme.primary : theme.accent, marginTop: 10, borderRadius: 2}} />
        <div style={{marginTop: 54, opacity: cta, transform: `translateY(${(1 - cta) * 30}px)`, textAlign: 'center', padding: '0 70px',
          fontFamily: L ? BODY_FONT : DISPLAY_FONT, fontWeight: L ? 800 : undefined, fontSize: L ? 66 : 74, letterSpacing: L ? -1 : undefined, lineHeight: 1.08, color: L ? ink(theme) : 'white'}}>{o.cta}</div>
        <div style={{marginTop: 40, opacity: contact, transform: `translateY(${(1 - contact) * 24}px)`, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 14}}>
          <div style={{fontFamily: BODY_FONT, fontWeight: 800, fontSize: 40, letterSpacing: 2, color: L ? paper(theme) : theme.emphasisText,
            background: L ? theme.primary : theme.accent, padding: L ? '20px 44px' : '12px 34px', borderRadius: L ? 6 : 999}}>{o.action}</div>
          {o.url ? <div style={{fontFamily: BODY_FONT, fontWeight: 700, fontSize: 34, letterSpacing: 4, color: L ? muted(theme) : theme.secondary}}>{o.url}</div> : null}
          {o.contact ? <div style={{fontFamily: BODY_FONT, fontWeight: 700, fontSize: 32, letterSpacing: 2, color: L ? muted(theme) : theme.secondary}}>{o.contact}</div> : null}
        </div>
      </AbsoluteFill>
    </AbsoluteFill>
  );
};
