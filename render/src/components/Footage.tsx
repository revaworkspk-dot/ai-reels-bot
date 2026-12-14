import React from 'react';
import {AbsoluteFill, interpolate, OffthreadVideo, spring, useCurrentFrame, useVideoConfig} from 'remotion';
import {Shot, Theme} from '../types';
import {asset, FPS} from '../util';
import {BODY_FONT, DISPLAY_FONT} from './Fonts';
import {ink, isLight, paper, softShadow} from '../light';

const clamp = {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'} as const;

/**
 * The creator's own camera footage (talking to camera). Muted: the audio is edl.voiceover, one continuous track cut to
 * the same timeline. No colour grade or neon wash - real footage must look natural; only a light bottom gradient so the
 * captions read. `zoom` punches in around the upper middle (where a face usually is) to hide a jump cut.
 */
export const FootageShot: React.FC<{shot: Shot; theme: Theme}> = ({shot, theme}) => {
  const zoom = shot.zoom ?? 1;
  return (
    <AbsoluteFill style={{overflow: 'hidden', background: '#000'}}>
      <OffthreadVideo src={asset(shot.src!)} muted trimBefore={Math.max(0, Math.round((shot.from ?? 0) * FPS))}
        style={{width: '100%', height: '100%', objectFit: 'cover', transform: zoom !== 1 ? `scale(${zoom})` : undefined, transformOrigin: '50% 38%'}} />
      <AbsoluteFill style={{background: 'linear-gradient(to bottom, transparent 58%, rgba(0,0,0,0.32))'}} />
      {shot.title ? <FootageTitle shot={shot} theme={theme} /> : null}
    </AbsoluteFill>
  );
};

/** Headline panel in the top band (above the face zone, clear of the captions): quick spring in, gone at titleUntil. */
const FootageTitle: React.FC<{shot: Shot; theme: Theme}> = ({shot, theme}) => {
  const f = useCurrentFrame();
  const {fps} = useVideoConfig();
  const until = shot.titleUntil ?? 2.6;
  const t = shot.start + f / fps; // reel time
  if (t >= until) return null;
  const p = spring({frame: f, fps, config: {damping: 15, stiffness: 210}});
  const out = interpolate(t, [until - 0.2, until], [1, 0], clamp);
  const L = isLight(theme);
  const text = shot.title ?? '';
  const words = text.split(' ');
  const len = text.replace(/\*/g, '').length;
  const font = theme.headFont === 'body' ? BODY_FONT : DISPLAY_FONT;
  // heavy weight for the sans display fonts; serif looks stay at 600 (decision 193), Anton has one weight
  const name = theme.headFont === 'body' ? theme.bodyFont ?? 'Montserrat' : theme.displayFont ?? 'Anton';
  const weight = L ? 600 : /Montserrat|Inter|Sans/.test(name) ? 800 : 400;
  const size = (len > 26 ? 70 : len > 16 ? 84 : 96) * (name === 'Anton' ? 1.15 : 1);
  return (
    <div style={{position: 'absolute', left: 60, right: 60, top: 150, display: 'flex', justifyContent: 'center',
      opacity: Math.min(1, p * 1.6) * out, transform: `translateY(${(1 - p) * -50}px) scale(${0.94 + 0.06 * p})`}}>
      <div style={{
        padding: L ? '30px 44px 36px' : '24px 40px 30px', textAlign: 'center',
        ...(L ? {background: paper(theme), borderTop: `10px solid ${theme.accent}`, boxShadow: softShadow}
          : {background: 'rgba(10,10,10,0.72)', borderRadius: 18, borderBottom: `8px solid ${theme.accent}`, boxShadow: '0 18px 50px rgba(0,0,0,0.35)'}),
      }}>
        <div style={{fontFamily: font, fontWeight: weight, fontSize: size, lineHeight: 1.08, color: L ? ink(theme) : '#ffffff',
          textTransform: L ? undefined : 'uppercase', letterSpacing: L ? undefined : 1, textWrap: 'balance'} as React.CSSProperties}>
          {words.map((w, i) => <span key={i} style={{color: /\*/.test(w) ? theme.accent : undefined}}>{w.replace(/\*/g, '')}{i < words.length - 1 ? ' ' : ''}</span>)}
        </div>
      </div>
    </div>
  );
};
