import React from 'react';
import {AbsoluteFill, Easing, Img, interpolate, random, spring, useCurrentFrame, useVideoConfig} from 'remotion';
import {CollageElement, Shot, Theme} from '../types';
import {asset, Entry, entrySpring, entryStyle, GRAPHIC_BOTTOM, highlightZoom, spotlightStyle} from '../util';
import {BODY_FONT, DISPLAY_FONT} from './Fonts';
import {outline} from './Outline';
import {LightPage} from './PageShot';
import {useSpeakerTop} from './SpeakerBadge';
import {card, ink, isLight, line, paper, softShadow, textOn} from '../light';

type Style = 'paper' | 'neon';
type P = {shot: Shot; dur: number; theme: Theme; style: Style};
const clamp = {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'} as const;

// Logos are recoloured to white + neon glow so every brand fits the channel look.
const neonLogo = (c: string, t?: Theme) => (t && isLight(t) ? 'drop-shadow(0 10px 24px rgba(17,20,24,0.18))' // light: the brand's own colours
  : `brightness(0) invert(1) drop-shadow(0 0 6px ${c}) drop-shadow(0 0 26px ${c})`);
// White sticker border around a cut-out + shadow, as one SVG filter (chained CSS drop-shadows were ~10x slower).
const sticker = (glow: string, style: Style, light = false) =>
  light ? outline('light') : style === 'paper' ? outline('paper') : outline('neon', glow);

/** Stop-motion "on twos" wobble: changes every 2 frames, like paper animation. */
const useWobble = (seed: string, amp = 3) => {
  const f = useCurrentFrame();
  const step = Math.floor(f / 2);
  return {
    rot: Math.sin(step * 0.55 + random(seed) * 6) * amp,
    y: Math.sin(step * 0.35 + random(seed + 'y') * 6) * 10,
    x: Math.cos(step * 0.28 + random(seed + 'x') * 6) * 6,
  };
};

const PaperBg: React.FC<{theme: Theme; style: Style}> = ({theme, style}) =>
  style === 'paper' ? (
    <AbsoluteFill style={{background: 'radial-gradient(ellipse at 50% 40%, #2b2a24 0%, #121110 75%)'}}>
      <AbsoluteFill style={{opacity: 0.25, mixBlendMode: 'overlay',
        background: 'repeating-radial-gradient(circle at 30% 20%, #fff 0 1px, transparent 1px 4px)'}} />
    </AbsoluteFill>
  ) : (
    <AbsoluteFill style={{background: isLight(theme) ? 'transparent' : `radial-gradient(circle at 50% 38%, ${theme.primary}33, transparent 60%)`}} />
  );

const Label: React.FC<{text?: string; color: string; delay: number; style: Style; maxWidth?: number; theme?: Theme}> = ({text, color, delay, style, maxWidth, theme}) => {
  const light = !!theme && isLight(theme);
  const f = useCurrentFrame();
  const {fps} = useVideoConfig();
  const s = spring({frame: f - delay, fps, config: {damping: 14}});
  if (!text) return null;
  return (
    <div style={{display: 'inline-block', transform: `translateY(${(1 - s) * 30}px) rotate(${style === 'paper' ? -2 : 0}deg)`, opacity: s,
      fontFamily: light ? BODY_FONT : DISPLAY_FONT, fontWeight: light ? 600 : undefined,
      fontSize: (maxWidth && (text?.length ?? 0) * 26 > maxWidth * 1.6 ? 40 : 52) * (light ? 0.85 : 1), textTransform: 'uppercase', padding: '4px 22px',
      maxWidth, boxSizing: 'border-box', textAlign: 'center', lineHeight: 1.1,
      background: light ? paper(theme!) : style === 'paper' ? '#f4f1ea' : '#031005cc', color: light ? ink(theme!) : style === 'paper' ? '#111' : 'white',
      borderLeft: `8px solid ${color}`, boxShadow: light ? softShadow : style === 'paper' ? '6px 8px 0 rgba(0,0,0,.5)' : `0 0 26px ${color}66`}}>{text}</div>
  );
};

/** Big brand logo slam. */
export const LogoShot: React.FC<P> = ({shot, dur, theme}) => {
  const f = useCurrentFrame();
  const {fps} = useVideoConfig();
  const L = isLight(theme); // light looks: a soft fade and a slow push, no bounce or flicker (decision 191)
  const s = spring({frame: f, fps, config: L ? {damping: 20} : {damping: 9, stiffness: 240}});
  const flicker = !L && f < 8 && random(`lf${f}`) > 0.55 ? 0.35 : 1;
  const drift = interpolate(f, [0, dur], [1, L ? 1.04 : 1.08]);
  return (
    <AbsoluteFill style={{alignItems: 'center', justifyContent: 'center'}}>
      <AbsoluteFill style={{background: isLight(theme) ? 'transparent' : `radial-gradient(circle at 50% 42%, ${theme.primary}44, transparent 55%)`}} />
      <div style={{marginTop: -260, transform: `scale(${((L ? 0.94 : 0.3) + (L ? 0.06 : 0.7) * s) * drift})`, opacity: Math.min(1, s * 1.4) * flicker, textAlign: 'center'}}>
        <Img src={asset(shot.src!)} style={{width: 720, height: 420, objectFit: 'contain', filter: neonLogo(theme.primary, theme)}} />
      </div>
      {shot.name ? (
        <div style={{position: 'absolute', top: 1080, fontFamily: BODY_FONT, fontWeight: L ? 600 : 900, fontSize: 40, letterSpacing: L ? 5 : 8,
          color: theme.primary, textTransform: 'uppercase', opacity: interpolate(f, [8, 16], [0, 1], clamp)}}>{shot.name}</div>
      ) : null}
    </AbsoluteFill>
  );
};

/** Two brand logos face off. */
export const LogoVsShot: React.FC<P> = ({shot, theme}) => {
  const f = useCurrentFrame();
  const {fps} = useVideoConfig();
  const L = isLight(theme);
  const a = spring({frame: f, fps, config: L ? {damping: 20} : {damping: 11, stiffness: 200}});
  const b = spring({frame: f - 4, fps, config: L ? {damping: 20} : {damping: 11, stiffness: 200}});
  const v = spring({frame: f - 9, fps, config: L ? {damping: 20} : {damping: 8, stiffness: 260}});
  const logo = (src: string, x: number, p: number, color: string, name?: string) => (
    <div style={{position: 'absolute', left: x, top: 380, width: 440, height: 560, display: 'flex', flexDirection: 'column',
      alignItems: 'center', justifyContent: 'center', gap: 40, opacity: L ? p : 1, transform: `translateX(${(1 - p) * (x < 300 ? -1 : 1) * (L ? 60 : 600)}px)`}}>
      <Img src={asset(src)} style={{width: 380, height: 300, objectFit: 'contain', filter: neonLogo(color, theme)}} />
      <div style={{fontFamily: isLight(theme) ? BODY_FONT : DISPLAY_FONT, fontWeight: isLight(theme) ? 600 : undefined, fontSize: 52, color: textOn(theme), textTransform: isLight(theme) ? 'none' : 'uppercase'}}>{name}</div>
    </div>
  );
  return (
    <AbsoluteFill>
      {L ? null : <AbsoluteFill style={{background: `linear-gradient(100deg, ${theme.primary}26 0%, transparent 48%, transparent 52%, ${theme.secondary}26 100%)`}} />}
      <div style={{position: 'absolute', left: 535, top: 220, width: 10, height: 920, background: isLight(theme) ? line(theme) : 'white', transform: L ? 'none' : 'skewX(-12deg)', boxShadow: isLight(theme) ? 'none' : `0 0 30px white, 0 0 60px ${theme.accent}`}} />
      {logo(shot.src!, 40, a, theme.primary, shot.name)}
      {logo(shot.srcB ?? shot.src!, 600, b, theme.secondary, shot.nameB)}
      <div style={{position: 'absolute', left: 0, right: 0, top: 560, textAlign: 'center', transform: `scale(${0.2 + v * 0.8})`, opacity: Math.min(1, v * 1.5)}}>
        <span style={isLight(theme) ? {display: 'inline-flex', alignItems: 'center', justifyContent: 'center', width: 130, height: 130, borderRadius: 65, fontFamily: BODY_FONT, fontWeight: 600, fontSize: 52, color: theme.primary, background: paper(theme), border: `5px solid ${theme.primary}`, textTransform: 'lowercase'}
          : {fontFamily: DISPLAY_FONT, fontSize: 200, color: theme.accent, WebkitTextStroke: '8px #031005', paintOrder: 'stroke fill', textShadow: `0 0 50px ${theme.accent}`}}>VS</span>
      </div>
    </AbsoluteFill>
  );
};

/** Real website inside a browser window with the real address bar. */
export const WebsiteShot: React.FC<P> = (p) => (isLight(p.theme) ? <LightPage shot={p.shot} dur={p.dur} theme={p.theme} bar /> : <DarkWebsite {...p} />);
const DarkWebsite: React.FC<P> = ({shot, dur, theme}) => {
  const f = useCurrentFrame();
  const {fps} = useVideoConfig();
  const enter = spring({frame: f, fps, config: {damping: 15, stiffness: 120}});
  const push = interpolate(f, [0, dur], shot.highlight ? [0.97, 1.07] : [0.94, 1.08], {easing: Easing.inOut(Easing.sin)}); // stays inside the 1080 frame
  const drift = shot.highlight ? 0 : interpolate(f, [0, dur], [40, -40]); // no highlight: a slow glide keeps the page alive
  const hl = shot.highlight;
  const hlP = hl ? interpolate(f, [(hl.delay ?? 0.5) * fps, (hl.delay ?? 0.5) * fps + 12], [0, 1], {...clamp, easing: Easing.out(Easing.cubic)}) : 0;
  const host = (shot.url || '').replace(/^https?:\/\//, '').replace(/\/.*$/, '');
  const zoom = highlightZoom(hl, 980, 980 * 0.75, f, fps); // page capture is 1200x900 -> 980 wide in the window
  return (
    <AbsoluteFill style={{alignItems: 'center', justifyContent: 'center', perspective: 1800}}>
      <AbsoluteFill style={{background: isLight(theme) ? 'transparent' : `radial-gradient(ellipse at 50% 35%, ${theme.primary}2a, transparent 60%)`}} />
      <div style={{width: 980, marginTop: -280, borderRadius: 20, overflow: 'hidden', background: '#1e1f22',
        transform: `translateY(${(1 - enter) * 900 + drift}px) rotateX(${isLight(theme) ? 0 : 6 * (1 - zoom.p)}deg) rotateY(${isLight(theme) ? 0 : -8 * (1 - zoom.p)}deg) scale(${push})`,
        boxShadow: isLight(theme) ? `0 0 0 2px ${line(theme)}, ${softShadow}` : `0 0 0 3px ${theme.primary}99, 0 0 60px ${theme.primary}55, 0 60px 120px rgba(0,0,0,.8)`}}>
        <div style={{height: 70, display: 'flex', alignItems: 'center', gap: 14, padding: '0 22px', background: '#2b2d31'}}>
          {['#ff5f57', '#febc2e', '#28c840'].map((c) => <div key={c} style={{width: 18, height: 18, borderRadius: 9, background: c}} />)}
          <div style={{flex: 1, marginLeft: 18, height: 42, borderRadius: 21, background: '#1e1f22', display: 'flex', alignItems: 'center', padding: '0 20px',
            fontFamily: BODY_FONT, fontWeight: 700, fontSize: 26, color: '#e8eaed', gap: 12}}>
            <span style={{color: theme.primary}}>🔒</span>{host}
          </div>
        </div>
        <div style={{position: 'relative', overflow: 'hidden'}}>
          <div style={{position: 'relative', ...zoom.style}}>
            <Img src={asset(shot.src!)} style={{width: '100%', display: 'block'}} />
            {hl ? <div style={spotlightStyle(hl, zoom.p)} /> : null}
            {hl && hl.mode !== 'outline' ? <div style={{position: 'absolute', left: `${hl.x}%`, top: `${hl.y}%`, width: `${hl.w * hlP}%`, height: `${hl.h}%`, background: `${theme.accent}99`, mixBlendMode: 'multiply', borderRadius: 6}} /> : null}
            {hl && hl.mode === 'outline' ? <div style={{position: 'absolute', left: `${hl.x - 0.6}%`, top: `${hl.y - 0.6}%`, width: `${(hl.w + 1.2) * hlP}%`, height: `${hl.h + 1.2}%`, border: `3px solid ${theme.accent}`, borderRadius: 8, opacity: hlP}} /> : null}
          </div>
        </div>
      </div>
    </AbsoluteFill>
  );
};

/** One real-world element: cut-out with sticker border, or a taped polaroid when the cut-out isn't clean. */
const Element: React.FC<{el: CollageElement; theme: Theme; style: Style; delay: number; seed: string; height: number; color: string; maxWidth?: number;
  entry?: Entry; side?: number}> =
  ({el, theme, style, delay, seed, height, color, maxWidth = 1000, entry, side = 1}) => {
    const f = useCurrentFrame();
    const {fps} = useVideoConfig();
    const kind = el.entry ?? entry;
    const L = isLight(theme); // light looks: every piece rises in with a fade and then stays still (decision 191)
    const pop = spring({frame: f - delay, fps, config: L ? {damping: 20} : entrySpring(kind)});
    const wob = useWobble(seed, style === 'paper' ? 3.5 : 2);
    const w = L ? {x: 0, y: 0, rot: 0} : wob;
    const e = L ? {transform: `translateY(${(1 - pop) * 40}px)`, opacity: pop} as React.CSSProperties : entryStyle(kind, pop, side);
    // the wobble (paper life) wraps the entrance, so every entrance keeps the stop-motion feel once it has landed
    const t = `translate(${w.x}px, ${w.y}px) rotate(${w.rot}deg) ${e.transform ?? ''}`;
    const origin = e.transformOrigin;
    const op = e.opacity as number;
    if (el.kind === 'logo') {
      return <div style={{transform: t, transformOrigin: origin, opacity: op}}><Img src={asset(el.src)} style={{height: height * 0.6, width: Math.min(height * 1.1, maxWidth), objectFit: 'contain', filter: neonLogo(color, theme)}} /></div>;
    }
    if (el.cut) {
      const o = sticker(color, style, isLight(theme));
      return <div style={{transform: t, transformOrigin: origin, opacity: op}}>{o.defs}<Img src={asset(el.src)} style={{height, maxWidth, objectFit: 'contain', filter: o.filter}} /></div>;
    }
    return (
      <div style={{transform: t, transformOrigin: origin, opacity: op, background: '#f4f1ea', padding: '18px 18px 70px', boxShadow: '12px 16px 0 rgba(0,0,0,.5)', position: 'relative'}}>
        <Img src={asset(el.src)} style={{height: height * 0.72, maxWidth: Math.min(height * 0.95, maxWidth - 36), objectFit: 'cover', display: 'block'}} />
        <div style={{position: 'absolute', top: -18, left: '35%', width: 130, height: 40, background: '#e9e1c8cc', transform: 'rotate(-6deg)'}} />
      </div>
    );
  };

/** Single real photo (product, building, place). */
export const PhotoShot: React.FC<P> = (p) => (isLight(p.theme) && !p.shot.cut ? <FramedPhoto {...p} /> : <LoosePhoto {...p} />);

/** Light looks (owner, 11 Dec): the photo large and straight in a thin white frame, a slow push inside it - no tilt, no tape. */
const FramedPhoto: React.FC<P> = ({shot, theme, dur}) => {
  const f = useCurrentFrame();
  const {fps} = useVideoConfig();
  const p = spring({frame: f, fps, config: {damping: 18}});
  const push = interpolate(f, [0, Math.max(1, dur)], [1.0, 1.05], clamp);
  const top = useSpeakerTop(150); // below the speaker badge and its waveform (22 Dec: the waveform ran over the photo)
  const h = Math.min(shot.name ? 980 : 1060, GRAPHIC_BOTTOM - top - (shot.name ? 150 : 50));
  return (
    <AbsoluteFill style={{alignItems: 'center', justifyContent: 'center', paddingTop: top, paddingBottom: 1920 - GRAPHIC_BOTTOM}}>
      <div style={{background: '#FFFFFF', padding: 18, border: `2px solid ${line(theme)}`, boxShadow: softShadow, opacity: p, transform: `translateY(${(1 - p) * 40}px)`}}>
        <div style={{width: 924, height: h, overflow: 'hidden'}}>
          <Img src={asset(shot.src!)} style={{width: '100%', height: '100%', objectFit: 'cover', display: 'block', transform: `scale(${push})`}} />
        </div>
        {shot.name ? <div style={{font: `600 40px ${BODY_FONT}`, color: ink(theme), padding: '20px 6px 6px', borderTop: `4px solid ${theme.primary}`, marginTop: 18}}>{shot.name}</div> : null}
      </div>
    </AbsoluteFill>
  );
};

const LoosePhoto: React.FC<P> = ({shot, theme, style}) => (
  <AbsoluteFill>
    <PaperBg theme={theme} style={style} />
    <AbsoluteFill style={{alignItems: 'center', justifyContent: 'flex-start', paddingTop: 260}}>
      <Element el={{src: shot.src!, cut: shot.cut, kind: 'photo'}} theme={theme} style={style} delay={0} seed={shot.src!} height={760} color={theme.primary}
        entry={shot.entry} />
    </AbsoluteFill>
    <div style={{position: 'absolute', top: 1110, left: 0, right: 0, textAlign: 'center'}}>
      <Label text={shot.name} color={theme.primary} delay={8} style={style} theme={theme} />
    </div>
  </AbsoluteFill>
);

// Layout slots (centre x/y, element height). Kept above the caption band (y ~1290).
// w = the width an element AND its label may use, so nothing leaves the frame or runs over its neighbour.
const SLOTS = [
  [{x: 540, y: 640, h: 820, w: 960}],
  [{x: 285, y: 560, h: 560, w: 490}, {x: 805, y: 880, h: 440, w: 470}],
  [{x: 560, y: 600, h: 640, w: 560}, {x: 230, y: 1020, h: 300, w: 400}, {x: 860, y: 330, h: 320, w: 380}],
  [{x: 560, y: 640, h: 600, w: 520}, {x: 220, y: 330, h: 300, w: 380}, {x: 870, y: 360, h: 300, w: 360}, {x: 250, y: 1030, h: 280, w: 400}],
];

/** Paper cut-out collage of up to 4 real elements with staggered pops and (paper style) red string. */
// Light looks (decision 191): a tidy grid of straight white-framed pictures with a caption under each - no tilt, tape,
// wobble or overlap. [x, y, w, h] of each picture; the grid fills the space above the caption band.
const GRID: number[][][] = [
  [[78, 190, 924, 1040]],
  [[78, 170, 924, 520], [78, 790, 924, 520]],
  [[78, 170, 924, 560], [78, 830, 450, 480], [552, 830, 450, 480]],
  [[78, 170, 450, 520], [552, 170, 450, 520], [78, 790, 450, 520], [552, 790, 450, 520]],
];
const GridCell: React.FC<{el: CollageElement; box: number[]; delay: number; theme: Theme}> = ({el, box, delay, theme}) => {
  const f = useCurrentFrame();
  const {fps} = useVideoConfig();
  const p = spring({frame: f - delay, fps, config: {damping: 20}});
  const [x, y, w, h] = box;
  const photo = el.kind !== 'logo' && !el.cut;
  return (
    <div style={{position: 'absolute', left: x, top: y, width: w, opacity: p, transform: `translateY(${(1 - p) * 40}px)`}}>
      <div style={{width: w, height: h, boxSizing: 'border-box', background: photo ? '#FFFFFF' : card(theme), border: `2px solid ${line(theme)}`,
        padding: photo ? 14 : 0, boxShadow: photo ? softShadow : 'none', display: 'flex', alignItems: el.cut ? 'flex-end' : 'center', justifyContent: 'center', overflow: 'hidden'}}>
        <Img src={asset(el.src)} style={photo ? {width: '100%', height: '100%', objectFit: 'cover', display: 'block'}
          : el.cut ? {maxWidth: '92%', maxHeight: '94%', objectFit: 'contain', display: 'block'} : {width: '70%', height: '62%', objectFit: 'contain', display: 'block'}} />
      </div>
      {el.label ? <div style={{font: `600 ${w > 500 ? 44 : 38}px ${BODY_FONT}`, color: ink(theme), marginTop: 16, paddingLeft: 16, borderLeft: `6px solid ${theme.primary}`, lineHeight: 1.15}}>{el.label}</div> : null}
    </div>
  );
};

export const CollageShot: React.FC<P> = (p) => {
  const els = (p.shot.elements || []).slice(0, 4);
  const top = useSpeakerTop(170); // the grid starts below the speaker badge while it is on
  if (!isLight(p.theme) || !els.length) return <LooseCollage {...p} />;
  const k = (GRAPHIC_BOTTOM - top) / (GRAPHIC_BOTTOM - 170);
  const box = ([x, y, w, h]: number[]) => (top > 170 ? [x, top + (y - 170) * k, w, h * k] : [x, y, w, h]);
  return <AbsoluteFill>{els.map((el, i) => <GridCell key={i} el={el} box={box(GRID[els.length - 1][i])} delay={i * 5} theme={p.theme} />)}</AbsoluteFill>;
};

const LooseCollage: React.FC<P> = ({shot, theme, style}) => {
  const f = useCurrentFrame();
  const els = (shot.elements || []).slice(0, 4);
  const slots = SLOTS[Math.max(0, els.length - 1)];
  const colors = [theme.primary, theme.secondary, theme.accent, theme.primary];
  const string = interpolate(f, [10, 30], [0, 1], clamp);
  return (
    <AbsoluteFill>
      <PaperBg theme={theme} style={style} />
      {style === 'paper' && els.length > 1 ? (
        <svg width={1080} height={1920} style={{position: 'absolute'}}>
          {slots.slice(1).map((s, i) => {
            const a = slots[0];
            const len = Math.hypot(s.x - a.x, s.y - a.y);
            return <line key={i} x1={a.x} y1={a.y} x2={s.x} y2={s.y} stroke="#d62828" strokeWidth={5}
              strokeDasharray={len} strokeDashoffset={len * (1 - string)} />;
          })}
        </svg>
      ) : null}
      {els.map((el, i) => {
        const s = slots[i];
        return (
          <div key={i} style={{position: 'absolute', left: s.x, top: s.y, transform: 'translate(-50%, -50%)', zIndex: el.kind === 'logo' ? 3 : i === 0 ? 2 : 1,
            display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 14}}>
            <Element el={el} theme={theme} style={style} delay={i * 5} seed={`${el.src}${i}`} height={s.h} color={colors[i]}
              entry={shot.entry} side={s.x < 540 ? -1 : 1}
              maxWidth={Math.min(s.w, 2 * Math.min(s.x, 1080 - s.x) - 40)} />
            {el.label ? <Label text={el.label} color={colors[i]} delay={i * 5 + 8} style={style} theme={theme}
              maxWidth={Math.min(s.w, 2 * Math.min(s.x, 1080 - s.x) - 40)} /> : null}
          </div>
        );
      })}
    </AbsoluteFill>
  );
};
