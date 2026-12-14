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
          {o.icon ? <Img src={asset(o.icon)} style={{position: 'absolute', height: 230 * (0.6 + 0.4 * icon), opacity: icon * (o.wordmark ? 1 - open : 1),
            transform: `scale(${o.wordmark ? 1 - 0.25 * open : 1})`, filter: L && !o.keepColour ? 'brightness(0.15)' : undefined}} /> : null}
          {o.wordmark ? <Img src={asset(o.wordmark)} style={{position: 'absolute', width: 640, opacity: open,
            transform: `scale(${0.92 + 0.08 * open})`, filter: `blur(${(1 - open) * 8}px)${L && !o.keepColour ? ' brightness(0.15)' : ''}`}} /> : null}
          {/* no logo images (a person's own reels): the name lands where the icon lands, the role opens under it */}
          {!o.icon && !o.wordmark && o.name ? <NameSlate name={o.name} role={o.role} land={icon} open={open} theme={theme} /> : null}
        </div>
        <div style={{width: line, height: 3, background: L ? theme.primary : theme.accent, marginTop: 10, borderRadius: 2}} />
        <div style={{marginTop: 54, opacity: cta, transform: `translateY(${(1 - cta) * 30}px)`, textAlign: 'center', padding: '0 70px',
          fontFamily: DISPLAY_FONT, fontWeight: L ? 600 : undefined, fontSize: L ? 72 : 74, lineHeight: 1.08, color: L ? ink(theme) : 'white'}}>{o.cta}</div>
        <div style={{marginTop: 40, opacity: contact, transform: `translateY(${(1 - contact) * 24}px)`, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 14}}>
          <div style={{fontFamily: BODY_FONT, fontWeight: L ? 600 : 800, fontSize: 40, letterSpacing: 2, color: L ? paper(theme) : theme.emphasisText,
            background: L ? theme.primary : theme.accent, padding: L ? '20px 44px' : '12px 34px', borderRadius: L ? 6 : 999}}>{o.action}</div>
          {o.url ? <div style={{fontFamily: BODY_FONT, fontWeight: L ? 600 : 700, fontSize: 34, letterSpacing: 4, color: L ? muted(theme) : theme.secondary}}>{o.url}</div> : null}
          {o.contact ? <div style={{fontFamily: BODY_FONT, fontWeight: L ? 600 : 700, fontSize: 32, letterSpacing: 2, color: L ? muted(theme) : theme.secondary}}>{o.contact}</div> : null}
        </div>
      </AbsoluteFill>
    </AbsoluteFill>
  );
};

/** Text wordmark for slates without logo images: the name (display font) and the role under it (body font). */
const NameSlate: React.FC<{name: string; role?: string; land: number; open: number; theme: Theme}> = ({name, role, land, open, theme}) => {
  const L = isLight(theme);
  const size = Math.min(124, Math.floor(1500 / Math.max(8, name.length))) * (theme.displayScale ?? 1);
  return (
    <div style={{position: 'absolute', left: 0, right: 0, textAlign: 'center', display: 'flex', flexDirection: 'column', alignItems: 'center'}}>
      <div style={{fontFamily: DISPLAY_FONT, fontWeight: L ? 600 : 800, fontSize: size, lineHeight: 1.04, color: L ? ink(theme) : 'white',
        opacity: land, transform: `scale(${0.6 + 0.4 * land})`, padding: '0 40px'}}>{name}</div>
      {role ? <div style={{marginTop: 18, fontFamily: BODY_FONT, fontWeight: L ? 600 : 700, fontSize: 38, letterSpacing: 1.5, lineHeight: 1.2,
        color: L ? muted(theme) : theme.secondary, opacity: open, transform: `translateY(${(1 - open) * 16}px)`, filter: `blur(${(1 - open) * 6}px)`, padding: '0 60px'}}>{role}</div> : null}
    </div>
  );
};
