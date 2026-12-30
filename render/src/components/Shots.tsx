import React from 'react';
import {useSpeakerTop} from './SpeakerBadge';
import {ChecklistShot, CompareShot, DocumentShot, StepsShot} from './Graphics';
import {AbsoluteFill, Easing, Img, interpolate, OffthreadVideo, spring, useCurrentFrame, useVideoConfig} from 'remotion';
import {Shot, Theme} from '../types';
import {asset, highlightZoom, entrySpring, entryStyle, spotlightStyle} from '../util';
import {CameraMotion} from './Motion';
import {PaperGrid} from './Background';
import {LightPage} from './PageShot';
import {CollageShot, LogoShot, LogoVsShot, PhotoShot, WebsiteShot} from './RealShots';
import {CoverArt} from './CoverArt';
import {TakeawayShot} from './Takeaway';
import {OutroShot} from './Outro';
import {BODY_FONT, DISPLAY_FONT} from './Fonts';
import {card, ink, isLight, line, paper, softShadow, textOn} from '../light';
import {outline} from './Outline';

type P = {shot: Shot; dur: number; theme: Theme; style?: 'paper' | 'neon'};
const clamp = {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'} as const;

// One SVG filter each (Outline.tsx) - chained CSS drop-shadows were ~10x slower to render.
const cutOutline = (theme: Theme, c: string) => (isLight(theme) ? outline('print') : outline('glow', c));

/** Full-bleed graded image (b-roll, generated visuals). */
export const ImageShot: React.FC<P> = ({shot, dur, theme}) => (
  <AbsoluteFill style={{overflow: 'hidden'}}>
    <CameraMotion type={shot.motion ?? 'kenBurns'} dur={dur}>
      <Img src={asset(shot.src!)} style={{width: '100%', height: '100%', objectFit: 'cover'}} />
    </CameraMotion>
    {isLight(theme) ? <AbsoluteFill style={{background: 'linear-gradient(to bottom, transparent 62%, rgba(17,20,24,0.22))'}} /> : <>
    <AbsoluteFill style={{mixBlendMode: 'overlay', opacity: 0.35, background: `linear-gradient(160deg, ${theme.primary}, transparent 45%, ${theme.secondary})`}} />
    <AbsoluteFill style={{background: 'linear-gradient(to bottom, rgba(0,0,0,0.2), transparent 25%, transparent 55%, rgba(0,0,0,0.5))'}} /></>}
  </AbsoluteFill>
);

/** Full-bleed AI video clip (muted), graded like images. */
export const VideoShot: React.FC<P> = ({shot, dur, theme}) => {
  const {fps} = useVideoConfig();
  const from = shot.clipFrom && shot.clipFrom > 0 ? Math.round(shot.clipFrom * fps) : undefined;
  return (
  <AbsoluteFill style={{overflow: 'hidden'}}>
    <CameraMotion type={shot.motion ?? (shot.landscape ? 'pan' : 'none')} dur={dur}>
      <OffthreadVideo src={asset(shot.src!)} muted trimBefore={from} style={{width: '100%', height: '100%', objectFit: 'cover'}} />
    </CameraMotion>
    {isLight(theme) ? <AbsoluteFill style={{background: 'linear-gradient(to bottom, transparent 62%, rgba(17,20,24,0.22))'}} /> : <>
    <AbsoluteFill style={{mixBlendMode: 'overlay', opacity: 0.3, background: `linear-gradient(160deg, ${theme.primary}, transparent 45%, ${theme.secondary})`}} />
    <AbsoluteFill style={{background: 'linear-gradient(to bottom, rgba(0,0,0,0.2), transparent 25%, transparent 55%, rgba(0,0,0,0.5))'}} /></>}
  </AbsoluteFill>
  );
};

/** Hook: huge stacked headline, words slam in one by one. */
export const HookShot: React.FC<P> = ({shot, dur, theme}) => {
  const f = useCurrentFrame();
  const {fps} = useVideoConfig();
  const words = (shot.text ?? '').split(' ');
  if (isLight(theme)) {
    // Editorial headline (owner, 11 Dec): one sentence-case serif headline on a solid white panel with a red rule on top,
    // in the lower third over the picture (centred when there is none). The pipeline keeps the writer's capitals.
    const p = spring({frame: f, fps, config: {damping: 16}});
    const long = (shot.text ?? '').replace(/\*/g, '').length > 30;
    // entry 'slam' (discussion opening card, owner 24 Dec 2026): lands with a punch-in on the boom
    const slam = shot.entry === 'slam' ? interpolate(spring({frame: f, fps, config: {damping: 9, stiffness: 260}}), [0, 1], [1.18, 1]) : 1;
    return (
      <AbsoluteFill>
        {shot.src ? <ImageShot shot={{...shot, motion: shot.motion ?? 'punchIn'}} dur={dur} theme={theme} /> : null}
        <div style={{position: 'absolute', left: 60, right: 60, ...(shot.src ? {bottom: 430} : {top: 620}), background: paper(theme), borderTop: `10px solid ${theme.accent}`,
          padding: '46px 54px 56px', boxShadow: shot.src || shot.entry === 'slam' ? softShadow : 'none', opacity: shot.entry === 'slam' ? 1 : p,
          transform: shot.entry === 'slam' ? `scale(${slam})` : `translateY(${(1 - p) * 40}px)`}}>
          <div style={{font: `600 ${long ? 92 : 112}px ${DISPLAY_FONT}`, lineHeight: 1.08, color: ink(theme), textWrap: 'balance'} as React.CSSProperties}>
            {words.map((w, i) => <span key={i} style={{color: /\*/.test(w) ? theme.accent : undefined}}>{w.replace(/\*/g, '')}{' '}</span>)}
          </div>
        </div>
      </AbsoluteFill>
    );
  }
  return (
    <AbsoluteFill>
      {shot.src ? <ImageShot shot={{...shot, motion: shot.motion ?? 'punchIn'}} dur={dur} theme={theme} /> : null}
      <AbsoluteFill style={{background: isLight(theme) ? 'transparent' : 'rgba(3,10,5,0.2)'}} />
      <AbsoluteFill style={{justifyContent: 'center', alignItems: 'center', padding: 70}}>
        <div style={{display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: '0 44px', marginTop: -120}}>
          {words.map((w, i) => {
            const s = spring({frame: f - i * 3, fps, config: {damping: 11, stiffness: 220}});
            const hot = /[!?]|\*/.test(w);
            const clean = w.replace(/\*/g, '');
            return (
              <span key={i} style={{
                fontFamily: DISPLAY_FONT, fontSize: 150 * (theme.displayScale ?? 1), lineHeight: 1.02, textTransform: 'uppercase',
                transform: `scale(${0.4 + s * 0.6}) rotate(${(1 - s) * -8}deg)`, opacity: s, display: 'inline-block',
                ...(isLight(theme)
                  ? {color: hot ? (theme.hotText ? theme.accent : theme.emphasisText) : ink(theme), background: hot && !theme.hotText ? theme.accent : paper(theme), padding: '0 20px', marginBottom: 12, boxShadow: softShadow}
                  : {color: hot ? theme.accent : 'white', WebkitTextStroke: '6px #031005', paintOrder: 'stroke fill',
                     textShadow: `0 0 30px ${hot ? theme.accent : theme.primary}aa, 0 8px 0 #031005`}),
              }}>{clean}</span>
            );
          })}
        </div>
      </AbsoluteFill>
    </AbsoluteFill>
  );
};

/** Angled article / wiki screenshot with push-in and animated highlighter. */
export const ScreenshotShot: React.FC<P> = (p) => (isLight(p.theme) ? <LightPage shot={p.shot} dur={p.dur} theme={p.theme} bar={false} /> : <DarkScreenshot {...p} />);
const DarkScreenshot: React.FC<P> = ({shot, dur, theme}) => {
  const f = useCurrentFrame();
  const {fps} = useVideoConfig();
  const enter = spring({frame: f, fps, config: {damping: 15, stiffness: 120}});
  const push = interpolate(f, [0, dur], shot.highlight ? [0.98, 1.05] : [0.94, 1.07], {easing: Easing.inOut(Easing.sin)}); // stays inside the 1080 frame
  const drift = shot.highlight ? 0 : interpolate(f, [0, dur], [40, -40]); // no highlight: a slow glide keeps the page alive
  const dir = shot.tilt === 'right' ? -1 : 1;
  const hl = shot.highlight;
  const hlP = hl ? interpolate(f, [(hl.delay ?? 0.4) * fps, (hl.delay ?? 0.4) * fps + 12], [0, 1], {...clamp, easing: Easing.out(Easing.cubic)}) : 0;
  const zoom = highlightZoom(hl, 1000, 1000 * (shot.aspect ?? 0.75), f, fps);
  const tilt = 1 - zoom.p; // straighten the page while zooming in, so the phrase reads flat
  return (
    <AbsoluteFill style={{overflow: 'hidden'}}>
      {isLight(theme) ? <AbsoluteFill style={{background: `linear-gradient(180deg, ${paper(theme)}, ${card(theme)})`}} /> : <>
      <Img src={asset(shot.src!)} style={{position: 'absolute', width: '100%', height: '100%', objectFit: 'cover', filter: 'blur(50px) brightness(0.32) saturate(1.6)', transform: 'scale(1.3)'}} />
      <AbsoluteFill style={{background: `radial-gradient(ellipse at 50% 35%, ${theme.primary}33, transparent 60%), linear-gradient(to bottom, ${theme.secondary}22, #031005cc)`}} /></>}
      <AbsoluteFill style={{justifyContent: 'center', alignItems: 'center', perspective: 1800}}>
        <div style={{
          width: 1000, marginTop: -300, borderRadius: 22, overflow: 'hidden', position: 'relative',
          transform: `translateY(${(1 - enter) * 900 + drift}px) rotateY(${dir * -13 * (0.6 + 0.4 * enter) * tilt}deg) rotateX(${7 * tilt}deg) rotateZ(${dir * -2 * tilt}deg) scale(${push})`,
          boxShadow: isLight(theme) ? `0 0 0 2px ${line(theme)}, ${softShadow}` : `0 0 0 3px ${theme.primary}aa, 0 0 60px ${theme.primary}66, 0 60px 120px rgba(0,0,0,0.8)`,
        }}>
          <div style={{position: 'relative', ...zoom.style}}>
          <Img src={asset(shot.src!)} style={{width: '100%', display: 'block'}} />
          {hl ? <div style={spotlightStyle(hl, zoom.p)} /> : null}
          {hl && hl.mode !== 'outline' ? (
            <div style={{
              position: 'absolute', left: `${hl.x}%`, top: `${hl.y}%`, width: `${hl.w * hlP}%`, height: `${hl.h}%`,
              background: `${theme.accent}99`, mixBlendMode: 'multiply', borderRadius: 6,
            }} />
          ) : null}
          {hl ? (
            <div style={{
              position: 'absolute', left: `${hl.x - 1}%`, top: `${hl.y - 1}%`, width: `${(hl.w + 2) * hlP}%`, height: `${hl.h + 2}%`,
              border: `4px solid ${theme.secondary}`, borderRadius: 10, boxShadow: `0 0 24px ${theme.secondary}`, opacity: hlP,
            }} />
          ) : null}
          </div>
        </div>
      </AbsoluteFill>
    </AbsoluteFill>
  );
};

const NameTag: React.FC<{name?: string; role?: string; color: string; delay?: number; align?: 'center' | 'left' | 'right'; theme?: Theme}> = ({name, role, color, delay = 6, theme}) => {
  const f = useCurrentFrame();
  const {fps} = useVideoConfig();
  const s = spring({frame: f - delay, fps, config: {damping: 14}});
  if (!name) return null;
  return (
    <div style={{textAlign: 'center', transform: `translateY(${(1 - s) * 40}px)`, opacity: s}}>
      <div style={{
        display: 'inline-block', fontFamily: theme && isLight(theme) ? BODY_FONT : DISPLAY_FONT, fontWeight: theme && isLight(theme) ? 600 : undefined,
        fontSize: theme && isLight(theme) ? 54 : 64, color: theme && isLight(theme) ? ink(theme) : 'white', textTransform: 'uppercase',
        padding: '6px 28px', background: theme && isLight(theme) ? paper(theme) : '#031005cc', borderLeft: `8px solid ${color}`,
        boxShadow: theme && isLight(theme) ? softShadow : `0 0 30px ${color}66`,
      }}>{name}</div>
      {role ? <div style={{fontFamily: BODY_FONT, fontWeight: 800, fontSize: 32, color, marginTop: 8, letterSpacing: 2, textTransform: 'uppercase'}}>{role}</div> : null}
    </div>
  );
};

/** Background-removed person/object with neon outline and parallax. */
export const CutoutShot: React.FC<P> = ({shot, dur, theme}) => {
  const f = useCurrentFrame();
  const {fps} = useVideoConfig();
  const enter = spring({frame: f, fps, config: shot.entry ? entrySpring(shot.entry) : {damping: 13, stiffness: 140}});
  const s = interpolate(f, [0, dur], [1.0, 1.08]);
  const bgX = interpolate(f, [0, dur], [0, -60]);
  const e = shot.entry ? entryStyle(shot.entry, enter, 1) : null;
  const figTop = useSpeakerTop(170); // the person stands below the speaker badge while it is on (decision 282)
  return (
    <AbsoluteFill style={{overflow: 'hidden'}}>
      <AbsoluteFill style={{transform: `translateX(${bgX}px) scale(1.1)`, opacity: figTop > 170 ? 0 : 1}}>
        <div style={{position: 'absolute', left: 140, top: 160, width: 800, height: 800, borderRadius: '50%', background: `radial-gradient(circle, ${theme.secondary}66, transparent 65%)`}} />
        <div style={{position: 'absolute', left: 0, right: 0, top: 260, textAlign: 'center', fontFamily: DISPLAY_FONT, fontSize: 340, color: 'transparent', WebkitTextStroke: `3px ${theme.primary}44`, lineHeight: 1}}>
          {(shot.name ?? '').split(' ')[0]?.toUpperCase()}
        </div>
      </AbsoluteFill>
      <div style={{position: 'absolute', left: 0, right: 0, top: figTop, height: 1070 - figTop, display: 'flex', justifyContent: 'center', alignItems: 'flex-end',
        transform: e ? `${e.transform} scale(${s})` : `translateY(${(1 - enter) * 300}px) scale(${s})`,
        transformOrigin: e?.transformOrigin, opacity: e ? (e.opacity as number) : enter}}>
        {cutOutline(theme, theme.primary).defs}
        <Img src={asset(shot.src!)} style={{height: '100%', objectFit: 'contain', filter: cutOutline(theme, theme.primary).filter}} />
      </div>
      <div style={{position: 'absolute', left: 0, right: 0, top: 1060}}>
        <NameTag name={shot.name} role={shot.role} color={theme.primary} theme={theme} />
      </div>
    </AbsoluteFill>
  );
};

/** Rivalry split screen: two cutouts slam in, glowing VS. */
export const VsShot: React.FC<P> = ({shot, theme}) => {
  const f = useCurrentFrame();
  const {fps} = useVideoConfig();
  const a = spring({frame: f, fps, config: {damping: 12, stiffness: 180}});
  const b = spring({frame: f - 4, fps, config: {damping: 12, stiffness: 180}});
  const v = spring({frame: f - 9, fps, config: {damping: 8, stiffness: 260}});
  const pulse = 1 + Math.sin(f / 4) * 0.03;
  const vsTop = useSpeakerTop(260), vsH = 1080 - vsTop; // below the speaker badge while it is on (decision 282)
  const side = (src: string, x: number, color: string, p: number, name?: string) => (
    <div style={{position: 'absolute', top: vsTop, width: 560, height: vsH, left: x, transform: `translateX(${(1 - p) * (x < 300 ? -700 : 700)}px)`}}>
      <div style={{position: 'absolute', inset: 0, background: `radial-gradient(circle at 50% 60%, ${color}55, transparent 65%)`}} />
      {cutOutline(theme, color).defs}
      <Img src={asset(src)} style={{position: 'absolute', bottom: 0, left: 0, width: '100%', height: '100%', objectFit: 'contain', objectPosition: 'bottom', filter: cutOutline(theme, color).filter}} />
      <div style={{position: 'absolute', top: vsH + 20, left: 0, right: 0}}><NameTag name={name} color={color} delay={10} theme={theme} /></div>
    </div>
  );
  return (
    <AbsoluteFill style={{overflow: 'hidden'}}>
      {isLight(theme) ? null : <AbsoluteFill style={{background: `linear-gradient(100deg, ${theme.primary}22 0%, transparent 48%, transparent 52%, ${theme.secondary}22 100%)`}} />}
      <div style={{position: 'absolute', left: 535, top: 150, width: isLight(theme) ? 4 : 10, height: 1050, background: isLight(theme) ? line(theme) : 'white', transform: isLight(theme) ? 'none' : 'skewX(-12deg)', boxShadow: isLight(theme) ? 'none' : `0 0 30px white, 0 0 60px ${theme.accent}`}} />
      {side(shot.src!, -10, theme.primary, a, shot.name)}
      {side(shot.srcB ?? shot.src!, 530, theme.secondary, b, shot.nameB)}
      <div style={{position: 'absolute', left: 0, right: 0, top: 520, textAlign: 'center', transform: isLight(theme) ? 'none' : `scale(${(0.2 + v * 0.8) * pulse})`, opacity: Math.min(1, v * 1.5)}}>
        <span style={isLight(theme) ? {display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: 130, height: 130, borderRadius: 65, fontFamily: BODY_FONT, fontWeight: 600, fontSize: 52, color: theme.primary, background: paper(theme), border: `5px solid ${theme.primary}`, textTransform: 'lowercase'}
          : {fontFamily: DISPLAY_FONT, fontSize: 230, color: theme.accent, WebkitTextStroke: '8px #031005', paintOrder: 'stroke fill', textShadow: `0 0 50px ${theme.accent}, 0 0 100px ${theme.secondary}`}}>VS</span>
      </div>
    </AbsoluteFill>
  );
};

/** Big counting number with label and radiating rings. */
// rough width of a line of serif text in ems: capitals wide, digits medium, spaces and punctuation narrow
const emWidth = (t: string) => [...t].reduce((w, c) => w + (/[A-Z]/.test(c) ? 0.74 : /[a-z]/.test(c) ? 0.5 : /[0-9]/.test(c) ? 0.55 : /[ .,]/.test(c) ? 0.28 : 0.6), 0);
export const StatShot: React.FC<P> = ({shot, theme}) => {
  const f = useCurrentFrame();
  const {fps} = useVideoConfig();
  const p = interpolate(f, [2, 26], [0, 1], {...clamp, easing: Easing.out(Easing.cubic)});
  const val = (shot.value ?? 0) * p;
  // keep the decimals the figure was written with: 0.125% must never show as 0% (LESSONS, 30 Dec)
  const dec = shot.decimals ?? (String(shot.value ?? 0).split('.')[1]?.length ?? 0);
  const txt = `${shot.prefix ?? ''}${val.toLocaleString('en-US', {minimumFractionDigits: dec, maximumFractionDigits: dec})}${shot.suffix ?? ''}`;
  const lab = spring({frame: f, fps, config: {damping: 14}});
  const land = spring({frame: f - 26, fps, config: {damping: 8, stiffness: 300}});
  const statTop = useSpeakerTop(isLight(theme) ? 520 : 430); // below the speaker badge while it is on (decision 282)
  return (
    <AbsoluteFill style={{justifyContent: 'center', alignItems: 'center'}}>
      <PaperGrid theme={theme} />
      {[0, 1, 2].map((i) => {
        const r = ((f * 6 + i * 160) % 480) + 100;
        if (isLight(theme)) return null; // no pulsing rings on the editorial look
        return <div key={i} style={{position: 'absolute', top: 700 - r, left: 540 - r, width: r * 2, height: r * 2, borderRadius: '50%', border: `3px solid ${theme.primary}`, opacity: (1 - (r - 100) / 480) * (isLight(theme) ? 0.25 : 1)}} />;
      })}
      <div style={{position: 'absolute', top: statTop, left: 0, right: 0, textAlign: 'center'}}>
        <div style={{fontFamily: BODY_FONT, fontWeight: isLight(theme) ? 600 : 900, fontSize: ((shot.label?.length ?? 0) > 22 ? 36 : 48) * (isLight(theme) ? 1.15 : 1), color: theme.primary,
          letterSpacing: (shot.label?.length ?? 0) > 22 ? 3 : 6, textTransform: 'uppercase', opacity: lab, transform: `translateY(${(1 - lab) * 30}px)`,
          maxWidth: 900, margin: '0 auto', padding: '0 20px', textAlign: 'center', lineHeight: 1.2, textWrap: 'balance'} as React.CSSProperties}>{shot.label}</div>
        <div style={{fontFamily: theme.numberFont === 'body' ? BODY_FONT : DISPLAY_FONT, fontWeight: theme.numberFont === 'body' ? 900 : undefined,
          // long numbers ('11,000+', '1.2B') shrink to fit the 1080 frame with a margin
          fontSize: Math.min(theme.numberFont === 'body' ? 260 : 300, Math.floor(900 / Math.max(1, emWidth(txt) * (theme.numberFont === 'body' ? 1.12 : 1))) /* capitals are wider than digits (27 Dec: '2 YEARS' ran off both edges) */),
          color: textOn(theme), lineHeight: 1.05, letterSpacing: isLight(theme) ? -6 : undefined, whiteSpace: 'nowrap', transform: `scale(${1 + land * 0.06 - (land > 0.99 ? 0 : 0)})`,
          ...(isLight(theme) ? {} : {WebkitTextStroke: '6px #031005', paintOrder: 'stroke fill', textShadow: `0 0 40px ${theme.primary}, 0 0 90px ${theme.secondary}aa`})}}>{txt}</div>
        {isLight(theme) ? <div style={{width: 220 * p, height: 6, background: theme.primary, margin: '46px auto 0'}} /> : null}
      </div>
    </AbsoluteFill>
  );
};

export const ShotView: React.FC<P> = (p) => {
  switch (p.shot.type) {
    case 'hook': return <HookShot {...p} />;
    case 'screenshot': return <ScreenshotShot {...p} />;
    case 'cutout': return <CutoutShot {...p} />;
    case 'vs': return <VsShot {...p} />;
    case 'stat': return <StatShot {...p} />;
    case 'video': return <VideoShot {...p} />;
    case 'logo': return <LogoShot {...p} style={p.style ?? 'neon'} />;
    case 'logovs': return <LogoVsShot {...p} style={p.style ?? 'neon'} />;
    case 'website': return <WebsiteShot {...p} style={p.style ?? 'neon'} />;
    case 'photo': return <PhotoShot {...p} style={p.style ?? 'neon'} />;
    case 'collage': return <CollageShot {...p} style={p.style ?? 'neon'} />;
    case 'takeaway': return <TakeawayShot shot={p.shot} theme={p.theme} />;
    case 'outro': return <OutroShot shot={p.shot} theme={p.theme} />;
    case 'checklist': return <ChecklistShot shot={p.shot} theme={p.theme} dur={p.dur} />;
    case 'steps': return <StepsShot shot={p.shot} theme={p.theme} dur={p.dur} />;
    case 'compare': return <CompareShot shot={p.shot} theme={p.theme} dur={p.dur} />;
    case 'document': return <DocumentShot shot={p.shot} theme={p.theme} dur={p.dur} />;
    case 'interview': return null; // drawn as one continuous layer by Reel (components/Interview.tsx)
    case 'cover': return <CoverArt {...(p.shot.cover ?? {text: p.shot.text ?? ''})} theme={p.theme} animated />;
    default: return <ImageShot {...p} />;
  }
};
