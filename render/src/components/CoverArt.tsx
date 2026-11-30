import React from 'react';
import {AbsoluteFill, Img, interpolate, spring, useCurrentFrame, useVideoConfig} from 'remotion';
import {Theme} from '../types';
import {asset} from '../util';
import {DISPLAY_FONT, themeVars} from './Fonts';

export type CoverProps = {
  text: string; // 2-4 words; *word* = highlighted
  layout?: 'left' | 'center';
  person?: string; // background-removed photo
  logo?: string;
  texture?: string; // topic texture photo, tinted green
  series?: string;
  animated?: boolean; // true when used as the video's first beat
};

/**
 * Thumbnail-grade composition: green-tinted topic texture, big high-contrast real cut-out, huge 2-4 word text.
 * Key content stays inside the centre 1080x1440 band (Instagram grid crop).
 */
export const CoverArt: React.FC<CoverProps & {theme: Theme}> = ({text, layout = 'left', person, logo, texture, series, animated, theme}) => {
  const f = useCurrentFrame();
  const {fps} = useVideoConfig();
  const a = (d: number) => (animated ? spring({frame: f - d, fps, config: {damping: 11, stiffness: 200}}) : 1);
  const words = text.toUpperCase().split(/\s+/).filter(Boolean);
  const pIn = a(0);
  const tIn = a(4);
  const zoom = animated ? interpolate(f, [0, 60], [1.12, 1.02], {extrapolateRight: 'clamp'}) : 1.05;
  const left = layout === 'left';
  const cp = theme.coverPhoto ?? {};
  return (
    <AbsoluteFill style={{background: theme.coverBg ?? '#020703', overflow: 'hidden', ...themeVars(theme)}}>
      {texture ? (
        <AbsoluteFill style={{transform: `scale(${zoom})`}}>
          <Img src={asset(texture)} style={{width: '100%', height: '100%', objectFit: 'cover',
            filter: `grayscale(${cp.grayscale ?? 1}) contrast(1.35) brightness(${cp.brightness ?? 0.55})`}} />
          <AbsoluteFill style={{background: cp.tint ?? theme.primary, mixBlendMode: 'multiply', opacity: cp.tintOpacity ?? 0.85}} />
          <AbsoluteFill style={{background: `radial-gradient(circle at ${left ? '30%' : '50%'} 60%, ${theme.primary}55, transparent 60%)`, mixBlendMode: 'screen'}} />
        </AbsoluteFill>
      ) : (
        <AbsoluteFill style={{background: `radial-gradient(circle at 50% 55%, ${theme.primary}55, ${theme.coverBg ?? '#020703'} 70%)`}} />
      )}
      <AbsoluteFill style={{background: `radial-gradient(ellipse at center, transparent 45%, rgba(0,0,0,${cp.vignette ?? 0.75}) 100%)`}} />

      {person ? (
        <div style={{position: 'absolute', bottom: left ? 180 : 60, left: left ? -60 : 90, width: left ? 820 : 900, height: left ? 1180 : 1040,
          transform: `translateY(${(1 - pIn) * 300}px)`, opacity: pIn}}>
          <Img src={asset(person)} style={{width: '100%', height: '100%', objectFit: 'contain', objectPosition: 'bottom',
            filter: `grayscale(1) contrast(1.35) brightness(1.08) drop-shadow(0 0 0 #fff) drop-shadow(5px 0 0 #fff) drop-shadow(-5px 0 0 #fff) drop-shadow(0 5px 0 #fff) drop-shadow(0 -5px 0 #fff) drop-shadow(0 0 40px ${theme.primary})`}} />
        </div>
      ) : logo ? (
        <div style={{position: 'absolute', top: 760, left: 0, right: 0, display: 'flex', justifyContent: 'center', opacity: pIn,
          transform: `scale(${0.6 + 0.4 * pIn})`}}>
          <Img src={asset(logo)} style={{width: 640, height: 480, objectFit: 'contain', filter: `brightness(0) invert(1) drop-shadow(0 0 30px ${theme.primary})`}} />
        </div>
      ) : null}

      {person && logo ? (
        <div style={{position: 'absolute', right: 70, bottom: 420, opacity: tIn, transform: `rotate(-6deg) scale(${tIn})`}}>
          <Img src={asset(logo)} style={{width: 260, height: 180, objectFit: 'contain', filter: `brightness(0) invert(1) drop-shadow(0 0 20px ${theme.primary})`}} />
        </div>
      ) : null}

      <div style={{position: 'absolute', top: left ? 300 : 270, left: left ? 380 : 50, right: left ? 60 : 50, display: 'flex',
        flexDirection: left ? 'column' : 'row', flexWrap: 'wrap', justifyContent: 'center', alignItems: left ? 'flex-end' : 'center',
        gap: left ? 6 : '8px 26px', transform: `translateY(${(1 - tIn) * -120}px)`, opacity: tIn}}>
        {words.map((w, i) => {
          const hot = w.includes('*');
          const clean = w.replace(/\*/g, '');
          return (
            <span key={i} style={{fontFamily: DISPLAY_FONT, fontSize: (left ? (clean.length > 7 ? 150 : 190) : (clean.length > 7 ? 140 : 170)) * (theme.coverScale ?? theme.displayScale ?? 1), lineHeight: 0.98,
              textAlign: left ? 'right' : 'center',
              ...(hot ? {background: theme.accent, color: theme.emphasisText, padding: '0 18px', boxShadow: `0 0 40px ${theme.accent}99, 8px 10px 0 #000`}
                : {color: 'white', WebkitTextStroke: '10px #000', paintOrder: 'stroke fill', textShadow: '8px 10px 0 #000'})}}>{clean}</span>
          );
        })}
      </div>

      {series ? (
        <div style={{position: 'absolute', top: left ? 250 : 180, left: 60, fontFamily: DISPLAY_FONT, fontSize: 40, color: theme.emphasisText,
          background: theme.accent, padding: '6px 18px', transform: 'rotate(-3deg)', boxShadow: '6px 8px 0 #000'}}>{series}</div>
      ) : null}
    </AbsoluteFill>
  );
};
