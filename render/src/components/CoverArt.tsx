import React from 'react';
import {AbsoluteFill, Img, interpolate, spring, useCurrentFrame, useVideoConfig} from 'remotion';
import {Theme} from '../types';
import {asset} from '../util';
import {BODY_FONT, DISPLAY_FONT, themeVars} from './Fonts';
import {card, ink, isLight, paper, softShadow} from '../light';
import {outline} from './Outline';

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
// house brand covers: sentence case, serif 600, never bold capitals (decision 193; owner, 30 Dec). Words typed in all
// capitals become sentence case; names keep their capitals only when the writer typed them mixed-case.
const sentenceCase = (t: string) => (t === t.toUpperCase() ? t.charAt(0) + t.slice(1).toLowerCase().replace(/\bdubai\b/g, 'Dubai').replace(/\buae\b/g, 'UAE')
  .replace(/\babu dhabi\b/g, 'Abu Dhabi').replace(/\bdifc\b/g, 'DIFC').replace(/\badgm\b/g, 'ADGM').replace(/\bvat\b/g, 'VAT') : t);

export const CoverArt: React.FC<CoverProps & {theme: Theme}> = ({text, layout = 'left', person, logo, texture, series, animated, theme}) => {
  const f = useCurrentFrame();
  const {fps} = useVideoConfig();
  // Frame 0 is the reel's thumbnail on Instagram's grid and in the feed (owner, 20 Dec: "the first frames are the same for
  // all reels"): words and cut-out were flying in from nothing, so frame 0 showed only the backdrop. They now stand
  // composed from the first frame and just settle (2% overshoot); the backdrop's slow zoom gives the motion.
  const a = (d: number) => (animated ? 1 + 0.02 * (1 - spring({frame: f - d, fps, config: {damping: 14, stiffness: 160}})) : 1);
  const words = text.toUpperCase().split(/\s+/).filter(Boolean);
  const pIn = a(0);
  const tIn = a(4);
  const zoom = animated ? interpolate(f, [0, 60], [1.12, 1.02], {extrapolateRight: 'clamp'}) : 1.05;
  const left = layout === 'left';
  const cp = theme.coverPhoto ?? {};
  // Every word must fit its column (19 Dec): a wide display font (Montserrat) at the old fixed sizes ran off the right
  // edge. Average capital width per font size: condensed faces ~0.5, wide geometric faces ~0.8.
  const condensed = /anton|bebas|oswald|league gothic|barlow condensed/i.test(theme.displayFont ?? 'Anton');
  const capW = condensed ? 0.52 : 0.8;
  const colW = left ? 1080 - 380 - 60 : 1080 - 100;
  const fit = (base: number, clean: string, hot: boolean) => Math.min(base, (colW - (hot ? 36 : 20)) / Math.max(1, clean.length * capW));
  if (isLight(theme)) {
    // Swiss editorial cover: a bright real photo (or the texture) in natural colour, words on a white card at the
    // bottom (serif cover words, one amber-highlighted), optional natural-colour cut-out above the card.
    return (
      <AbsoluteFill style={{background: paper(theme), overflow: 'hidden', ...themeVars(theme)}}>
        {texture ? (
          <AbsoluteFill style={{transform: `scale(${zoom})`}}>
            <Img src={asset(texture)} style={{width: '100%', height: '100%', objectFit: 'cover', filter: `brightness(${cp.brightness ?? 1.05}) saturate(1.05)`}} />
          </AbsoluteFill>
        ) : <AbsoluteFill style={{background: `linear-gradient(180deg, ${card(theme)}, ${paper(theme)})`}} />}
        <AbsoluteFill style={{background: left ? 'linear-gradient(180deg, transparent 50%, rgba(17,20,24,0.28) 100%)'
          : 'linear-gradient(0deg, transparent 55%, rgba(17,20,24,0.22) 100%)'}} />
        {person ? (
          <div style={{position: 'absolute', bottom: left ? 560 : 120, left: 90, right: 90, height: left ? 900 : 860, display: 'flex', justifyContent: 'center', alignItems: 'flex-end',
            transform: `translateY(${(1 - pIn) * 200}px)`, opacity: pIn}}>
            <Img src={asset(person)} style={{height: '100%', maxWidth: '100%', objectFit: 'contain', objectPosition: 'bottom',
              filter: outline('print', 10, 0.3).filter}} />
            {outline('print', 10, 0.3).defs}
          </div>
        ) : null}
        {series && !theme.tab ? (
          <div style={{position: 'absolute', top: 120, left: 70, fontFamily: BODY_FONT, fontWeight: 800, fontSize: 26, letterSpacing: 5,
            textTransform: 'uppercase', color: theme.emphasisText, background: theme.accent, padding: '12px 20px', opacity: tIn}}>{series}</div>
        ) : null}
        {theme.tab ? (
          // the brand tab hangs from the top edge, as on the website's header and the carousel covers
          <Img src={asset(theme.tab)} style={{position: 'absolute', top: 0, left: 70, width: 400, transform: `translateY(${(1 - tIn) * -160}px)`}} />
        ) : null}
        {/* B (layout center, 20 Dec): the words card sits at the top under the tab and the photo fills the frame
            below - a different composition from A (card at the bottom), not the same picture twice */}
        <div style={{position: 'absolute', left: 70, right: 70, ...(left ? {bottom: 230} : {top: theme.tab ? 250 : 200}), background: paper(theme), padding: '54px 58px 50px',
          boxShadow: softShadow, transform: `translateY(${(1 - tIn) * 140}px)`, opacity: tIn, ...(theme.hotText ? {borderTop: `8px solid ${theme.accent}`} : {})}}>
          {/* 20 Dec: a wide logo (Dubai Chamber: emblem + small lettering) was squeezed into 360x90 and unreadable on a phone -
              the checker flagged it. It may now use the card's full width and up to 150 px of height. */}
          {logo ? <Img src={asset(logo)} style={{display: 'block', height: 150, maxWidth: '100%', objectFit: 'contain', objectPosition: 'left center', marginBottom: 28}} /> : null}
          {series && theme.tab ? (
            // house brand: the series is a red kicker inside the card, never a badge under the tab (decision 163)
            <div style={{fontFamily: BODY_FONT, fontWeight: 700, fontSize: 34, letterSpacing: 1, color: theme.accent, marginBottom: 22}}>{series.charAt(0).toUpperCase() + series.slice(1).toLowerCase()}</div>
          ) : null}
          <div style={{fontFamily: DISPLAY_FONT, fontWeight: theme.hotText ? 600 : 700, fontSize: (text.length > 22 ? 128 : 150) * (theme.coverScale ?? 1), lineHeight: 0.96, color: ink(theme), letterSpacing: theme.hotText ? '-0.01em' : undefined}}>
            {(theme.hotText ? sentenceCase(text) : text).split(/\s+/).filter(Boolean).map((w, i) => {
              const hot = w.includes('*');
              const clean = w.replace(/\*/g, '');
              return <span key={i}>{i ? ' ' : ''}<span style={hot ? (theme.hotText ? {color: theme.accent} : {background: theme.accent, color: theme.emphasisText, padding: '0 12px'}) : {}}>{clean}</span></span>;
            })}
          </div>
        </div>
      </AbsoluteFill>
    );
  }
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
        // inside the frame (19 Dec): a wide object (a building, a plane) used to lose its left edge at left: -60
        <div style={{position: 'absolute', bottom: left ? 180 : 60, left: left ? 40 : 90, width: left ? 780 : 900, height: left ? 1180 : 1040,
          transform: `translateY(${(1 - pIn) * 300}px)`, opacity: pIn}}>
          <Img src={asset(person)} style={{width: '100%', height: '100%', objectFit: 'contain', objectPosition: 'bottom',
            filter: `grayscale(1) contrast(1.35) brightness(1.08) ${outline('coverDark', theme.primary).filter}`}} />
          {outline('coverDark', theme.primary).defs}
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
            <span key={i} style={{fontFamily: DISPLAY_FONT, fontSize: fit((left ? (clean.length > 7 ? 150 : 190) : (clean.length > 7 ? 140 : 170)) * (theme.coverScale ?? theme.displayScale ?? 1), clean, hot), lineHeight: 0.98,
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
