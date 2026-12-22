// Long-form explainer (16:9, YouTube) - pipeline/longform.py builds the props (decisions 269-272, 276-277).
// Decision 271: real pictures full-bleed and cropped on the subject - no frames, tape, tilt or collages. Decision 283
// (retention): eased push/pan/close-up on every still, hard cuts, stickers and number callouts on the spoken word. Text lives on lower-thirds and full-screen cards. House brand "the leader page": white paper,
// ink, red #C8001E, Source Serif 4 600 headlines, Source Sans 3 text.
import React from 'react';
import {FlagPair} from './components/Flags';
import {AbsoluteFill, Audio, Easing, Img, Loop, OffthreadVideo, Sequence, interpolate, spring, useCurrentFrame, useVideoConfig} from 'remotion';
import './components/Fonts';
import {asset} from './util';

export const LW = 1920, LH = 1080, LFPS = 30;
const SERIF = "'Source Serif 4', Georgia, serif";
const SANS = "'Source Sans 3', Arial, sans-serif";

export type LongCard =
  | {type: 'number'; value: string; label: string; note?: string}
  | {type: 'list' | 'steps'; title: string; items: string[]}
  | {type: 'quote'; text: string}
  | {type: 'compare'; title: string; headers: string[]; rows: string[][]};

export type LongShot = {
  start: number; end: number;
  type: 'photo' | 'video' | 'page' | 'map' | 'card' | 'chapter';
  src?: string; label?: string; title?: string; source?: string; flags?: string[];
  move?: 'in' | 'out' | 'left' | 'right' | 'up' | 'detail';
  focusY?: number;          // photo: where the subject sits, % from the top (default 35)
  focusX?: number;          // photo 'detail': which part of the photo the close-up moves into (% from the left)
  videoSeconds?: number;    // video: clip length, looped when shorter than the shot
  from?: number;            // video: start this many seconds into the clip (a long clip is used in parts, never looped)
  rate?: number;            // video: playback speed (Pixabay drone shots 1.2)
  highlight?: {x: number; y: number; w: number; h: number};  // page: % of the capture
  host?: string;            // page: the site, shown as a strip
  card?: LongCard;
  chapter?: ChapterInfo;
  cut?: 'hard' | 'zoom' | 'fade' | 'glitch';  // set by the pipeline (decision 283); otherwise by shot type
};

/** A sticker (verified cut-out of an object) or a number callout that pops in on the spoken word (decision 283). */
export type LongPop = {at: number; dur: number; side: 'left' | 'right'; src?: string; text?: string; label?: string};

export type LongProps = {
  durationSec: number;
  audio?: string;
  words: {text: string; start: number; end: number}[];
  shots: LongShot[];
  end?: {start: number; lines: string[]};
  pops?: LongPop[];
  ink?: string; red?: string; paper?: string; muted?: string;
};

const C = {ink: '#121212', red: '#C8001E', paper: '#FFFFFF', card: '#F5F5F5', line: '#E3E3E3', muted: '#5C6470'};

const fadeIn = (f: number, n = 12) => interpolate(f, [0, n], [0, 1], {extrapolateRight: 'clamp'});
const rise = (f: number, delay = 0) => interpolate(f - delay, [0, 14], [18, 0], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'});
const show = (f: number, delay = 0) => interpolate(f - delay, [0, 14], [0, 1], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'});

/** Push, pull, pan or close-up over the whole shot, eased in and out (decision 283: stills must move; photos are now
 *  at least 1600 px wide and landscape, so up to 14% stays sharp). */
const ease = Easing.bezier(0.42, 0, 0.58, 1);
const motion = (move: LongShot['move'], p0: number): string => {
  const p = ease(Math.max(0, Math.min(1, p0)));
  switch (move) {
    case 'out': return `scale(${1.14 - 0.12 * p})`;
    case 'left': return `scale(1.12) translateX(${3.5 - 7 * p}%)`;
    case 'right': return `scale(1.12) translateX(${-3.5 + 7 * p}%)`;
    case 'up': return `scale(1.12) translateY(${2.5 - 5 * p}%)`;
    case 'detail': return `scale(${1.22 + 0.08 * p})`;
    default: return `scale(${1.02 + 0.12 * p})`;
  }
};

const LowerThird: React.FC<{text: string; f: number}> = ({text, f}) => (
  <div style={{position: 'absolute', left: 80, top: 70, opacity: show(f, 8), transform: `translateY(${rise(f, 8)}px)`,
    display: 'flex', alignItems: 'stretch', boxShadow: '0 6px 24px rgba(0,0,0,0.18)'}}>
    <div style={{width: 10, background: C.red}} />
    <div style={{background: C.paper, padding: '14px 26px', fontFamily: SANS, fontWeight: 600, fontSize: 34, color: C.ink}}>{text}</div>
  </div>
);

/** The video's title over its opening shot: big serif words on a white panel, red rule (no animation beyond a fade). */
const Title: React.FC<{text: string; f: number}> = ({text, f}) => (
  <div style={{position: 'absolute', left: 80, bottom: 190, maxWidth: 1300, opacity: show(f, 10), transform: `translateY(${rise(f, 10)}px)`,
    background: C.paper, padding: '30px 44px 34px', boxShadow: '0 10px 40px rgba(0,0,0,0.25)'}}>
    <div style={{width: 120, height: 8, background: C.red, marginBottom: 22}} />
    <div style={{fontFamily: SERIF, fontWeight: 600, fontSize: 84, lineHeight: 1.08, color: C.ink}}>{text}</div>
  </div>
);

const Photo: React.FC<{s: LongShot; dur: number}> = ({s, dur}) => {
  const f = useCurrentFrame();
  const p = Math.min(1, f / Math.max(1, dur));
  return (
    <AbsoluteFill style={{background: C.ink, overflow: 'hidden'}}>
      <Img src={asset(s.src!)} style={{width: '100%', height: '100%', objectFit: 'cover', objectPosition: `50% ${s.focusY ?? 35}%`,
        transform: motion(s.move, p), transformOrigin: `${s.move === 'detail' ? s.focusX ?? 50 : 50}% ${s.focusY ?? 35}%`}} />
      {s.label ? <LowerThird text={s.label} f={f} /> : null}
      {s.title ? <Title text={s.title} f={f} /> : null}
    </AbsoluteFill>
  );
};

const Video: React.FC<{s: LongShot; dur: number}> = ({s, dur}) => {
  const f = useCurrentFrame();
  const {fps} = useVideoConfig();
  const rate = s.rate ?? 1;
  const from = Math.round((s.from ?? 0) * fps);
  const clip = Math.max(1, Math.floor(((s.videoSeconds ?? dur / fps) * fps - from) / rate) - 2);
  const v = <OffthreadVideo src={asset(s.src!)} muted startFrom={from} playbackRate={rate}
    style={{width: '100%', height: '100%', objectFit: 'cover'}} />;
  return (
    <AbsoluteFill style={{background: C.ink, overflow: 'hidden'}}>
      <AbsoluteFill style={{transform: `scale(${1 + 0.04 * ease(Math.min(1, f / Math.max(1, dur)))})`}}>
        {clip < dur ? <Loop durationInFrames={clip}>{v}</Loop> : v}
      </AbsoluteFill>
      {s.label ? <LowerThird text={s.label} f={f} /> : null}
      {s.title ? <Title text={s.title} f={f} /> : null}
    </AbsoluteFill>
  );
};

const MapClip: React.FC<{s: LongShot}> = ({s}) => (
  <AbsoluteFill style={{background: C.ink}}>
    <OffthreadVideo src={asset(s.src!)} muted style={{width: '100%', height: '100%', objectFit: 'cover'}} />
  </AbsoluteFill>
);

/** A real web page or news article capture: the page on white paper, a slow scroll, the line highlighted in red. */
const Page: React.FC<{s: LongShot; dur: number}> = ({s, dur}) => {
  const f = useCurrentFrame();
  const p = Math.min(1, f / Math.max(1, dur));
  const hl = s.highlight;
  const W = 1240;
  return (
    <AbsoluteFill style={{background: C.card}}>
      <div style={{position: 'absolute', left: (LW - W) / 2, top: 120, width: W, height: 900, overflow: 'hidden', background: C.paper,
        boxShadow: '0 10px 40px rgba(0,0,0,0.16)', borderTop: `8px solid ${C.red}`}}>
        <div style={{position: 'relative', width: W, transform: `scale(${1 + 0.05 * p})`, transformOrigin: `50% ${hl ? hl.y + hl.h / 2 : 15}%`}}>
          <Img src={asset(s.src!)} style={{width: W, display: 'block'}} />
          {hl ? <div style={{position: 'absolute', left: `${hl.x}%`, top: `${hl.y}%`, width: `${hl.w * show(f, 18)}%`, height: `${hl.h}%`,
            background: 'rgba(200,0,30,0.16)', borderBottom: `4px solid ${C.red}`}} /> : null}
        </div>
      </div>
      {s.host ? <div style={{position: 'absolute', left: (LW - W) / 2, top: 52, fontFamily: SANS, fontWeight: 600, fontSize: 30,
        color: C.muted, letterSpacing: 1}}>{s.host}</div> : null}
    </AbsoluteFill>
  );
};

const Kicker: React.FC<{text: string}> = ({text}) => (
  <div style={{fontFamily: SANS, fontWeight: 700, fontSize: 26, letterSpacing: 4, color: C.red, textTransform: 'uppercase'}}>{text}</div>
);

const Card: React.FC<{c: LongCard}> = ({c}) => {
  const f = useCurrentFrame();
  const wrap = (children: React.ReactNode) => (
    <AbsoluteFill style={{background: C.paper}}>
      <MoneyPrint opacity={0.8} drift={f} />
      <div style={{position: 'absolute', left: 0, top: 0, bottom: 0, width: 14, background: C.red}} />
      <AbsoluteFill style={{padding: '120px 160px 230px', justifyContent: 'center'}}>
        <div style={{opacity: fadeIn(f)}}>{children}</div>
      </AbsoluteFill>
    </AbsoluteFill>
  );
  if (c.type === 'number') {
    return wrap(<div style={{textAlign: 'left'}}>
      <div style={{fontFamily: SERIF, fontWeight: 600, fontSize: 230, color: C.red, lineHeight: 1, transform: `translateY(${rise(f)}px)`}}>{c.value}</div>
      <div style={{fontFamily: SERIF, fontWeight: 600, fontSize: 64, color: C.ink, marginTop: 28, maxWidth: 1400, opacity: show(f, 8)}}>{c.label}</div>
      {c.note ? <div style={{fontFamily: SANS, fontSize: 32, color: C.muted, marginTop: 24, opacity: show(f, 14)}}>{c.note}</div> : null}
    </div>);
  }
  if (c.type === 'quote') {
    return wrap(<div style={{borderLeft: `12px solid ${C.red}`, paddingLeft: 56}}>
      <Kicker text="Hamari desk se" />
      <div style={{fontFamily: SERIF, fontWeight: 600, fontSize: 92, color: C.ink, lineHeight: 1.15, marginTop: 24, transform: `translateY(${rise(f)}px)`}}>{c.text}</div>
    </div>);
  }
  if (c.type === 'compare') {
    const cols = c.headers.length;
    return wrap(<div>
      <div style={{fontFamily: SERIF, fontWeight: 600, fontSize: 68, color: C.ink, marginBottom: 36}}>{c.title}</div>
      <div style={{display: 'grid', gridTemplateColumns: `1.1fr ${'1fr '.repeat(cols - 1)}`, borderTop: `3px solid ${C.ink}`}}>
        {c.headers.map((h, i) => <div key={`h${i}`} style={{fontFamily: SANS, fontWeight: 700, fontSize: 30, color: i ? C.red : C.muted,
          padding: '18px 20px', textTransform: 'uppercase', letterSpacing: 2}}>{h}</div>)}
        {c.rows.map((r, ri) => r.map((cell, ci) => <div key={`${ri}-${ci}`} style={{fontFamily: SANS, fontWeight: ci ? 400 : 600,
          fontSize: 38, color: C.ink, padding: '18px 20px', borderTop: `1px solid ${C.line}`, opacity: show(f, 6 + ri * 6)}}>{cell}</div>))}
      </div>
    </div>);
  }
  const steps = c.type === 'steps';
  return wrap(<div>
    <div style={{fontFamily: SERIF, fontWeight: 600, fontSize: 72, color: C.ink, marginBottom: 44}}>{c.title}</div>
    {c.items.map((it, i) => (
      <div key={i} style={{display: 'flex', alignItems: 'baseline', gap: 32, marginBottom: 26, opacity: show(f, 8 + i * 10),
        transform: `translateY(${rise(f, 8 + i * 10)}px)`}}>
        <div style={{fontFamily: SERIF, fontWeight: 600, fontSize: 60, color: C.red, minWidth: 64}}>{steps ? `${i + 1}` : '—'}</div>
        <div style={{fontFamily: SANS, fontWeight: 400, fontSize: 48, color: C.ink, lineHeight: 1.25}}>{it}</div>
      </div>
    ))}
  </div>);
};

/** Shortlist's banknote-style guilloche (brand/shortlist/texture), faint on white paper, drifting very slowly. */
const MoneyPrint: React.FC<{opacity?: number; drift?: number}> = ({opacity = 0.6, drift = 0}) => (
  <Img src={asset('brand/shortlist/guilloche-red-on-white.svg')} style={{position: 'absolute', left: -60, top: -40, width: LW + 120,
    height: LH + 80, objectFit: 'cover', opacity, transform: `translateX(${-(drift % 600) * 0.05}px)`}} />
);

export type ChapterInfo = {n: number; title: string; total?: number; photo?: string; all?: string[]};

/** Chapter page (owner, 22 Dec: "called chapters, not hissa"; "less mundane"): money-print paper, a huge red chapter
 *  number, the title, a real photo from the chapter on the right, and the row of all chapters with this one in red. */
const Chapter: React.FC<ChapterInfo> = ({n, title, total, photo, all}) => {
  // One grid, no cropping surprises (owner, 22 Dec: "left side text is hidden ... no alignment fuck-ups"): 120 px side margins,
  // text column left, the photo WHOLE at 16:9 in the right column (never cropped), both tops on one line, the chapter row
  // across the full width at the bottom.
  const f = useCurrentFrame();
  const {durationInFrames} = useVideoConfig();
  const p = Math.min(1, f / Math.max(1, durationInFrames));
  const M = 120, TOP = 190, GAP = 80;
  const colR = photo ? 840 : 0;                 // right column width; the photo is colR x colR*9/16
  const colL = LW - 2 * M - (photo ? colR + GAP : 0);
  return (
    <AbsoluteFill style={{background: C.paper, overflow: 'hidden'}}>
      <MoneyPrint opacity={1} drift={f} />
      <div style={{position: 'absolute', left: M, top: TOP, width: colL}}>
        <div style={{fontFamily: SERIF, fontWeight: 600, fontSize: 260, lineHeight: 0.8, color: C.red, opacity: show(f),
          transform: `translateY(${rise(f)}px)`}}>{String(n).padStart(2, '0')}</div>
        <div style={{marginTop: 44, opacity: show(f, 6)}}>
          <Kicker text={total ? `Chapter ${n} of ${total}` : `Chapter ${n}`} />
        </div>
        <div style={{width: interpolate(f, [6, 26], [0, 180], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'}), height: 8,
          background: C.red, margin: '24px 0 30px'}} />
        <div style={{fontFamily: SERIF, fontWeight: 600, fontSize: photo ? (title.length > 28 ? 74 : 88) : 110, color: C.ink, lineHeight: 1.08,
          opacity: show(f, 8), transform: `translateY(${rise(f, 8)}px)`}}>{title}</div>
      </div>
      {photo ? (
        <div style={{position: 'absolute', left: LW - M - colR, top: TOP + 12, width: colR, height: Math.round(colR * 9 / 16),
          overflow: 'hidden', opacity: show(f, 4), boxShadow: '0 10px 36px rgba(0,0,0,0.18)', borderTop: `8px solid ${C.red}`}}>
          <Img src={asset(photo)} style={{width: '100%', height: '100%', objectFit: 'cover', transform: `scale(${1 + 0.03 * p})`}} />
        </div>
      ) : null}
      {all && all.length > 1 ? (
        <div style={{position: 'absolute', left: M, right: M, bottom: 110, display: 'flex', gap: 24, opacity: show(f, 14)}}>
          {all.map((t, i) => (
            <div key={i} style={{flex: 1, borderTop: `6px solid ${i + 1 === n ? C.red : C.line}`, paddingTop: 14,
              fontFamily: SANS, fontWeight: 600, fontSize: 24, lineHeight: 1.25, color: i + 1 === n ? C.red : C.muted}}>
              {`${i + 1}. ${t}`}
            </div>
          ))}
        </div>
      ) : null}
    </AbsoluteFill>
  );
};

/** Roman Urdu subtitles: one line group at a time, the spoken word in red (house rule from decision 190). */
const Subtitles: React.FC<{words: LongProps['words']}> = ({words}) => {
  const f = useCurrentFrame();
  const {fps} = useVideoConfig();
  const t = f / fps;
  const groups = React.useMemo(() => {
    const out: {start: number; end: number; w: LongProps['words']}[] = [];
    let cur: LongProps['words'] = [];
    words.forEach((w, i) => {
      cur.push(w);
      const next = words[i + 1];
      const gap = next ? next.start - w.end : 9;
      if (cur.length >= 9 || /[.?!:]$/.test(w.text) || gap > 0.6 || !next) {
        out.push({start: cur[0].start, end: cur[cur.length - 1].end, w: cur});
        cur = [];
      }
    });
    return out;
  }, [words]);
  const g = groups.find((x) => t >= x.start - 0.05 && t <= x.end + 0.35);
  if (!g) return null;
  return (
    <div style={{position: 'absolute', left: 0, right: 0, bottom: 64, display: 'flex', justifyContent: 'center'}}>
      <div style={{background: 'rgba(255,255,255,0.96)', padding: '14px 30px', maxWidth: 1500, textAlign: 'center',
        fontFamily: SANS, fontWeight: 600, fontSize: 44, lineHeight: 1.25, color: C.ink, boxShadow: '0 4px 18px rgba(0,0,0,0.18)'}}>
        {g.w.map((w, i) => <span key={i} style={{color: t >= w.start && t < (g.w[i + 1]?.start ?? w.end + 0.3) ? C.red : C.ink}}>{w.text} </span>)}
      </div>
    </div>
  );
};

const Tab: React.FC = () => (
  <Img src={asset('brand/shortlist/tab.png')} style={{position: 'absolute', right: 70, top: 0, height: 92}} />
);

const EndSlate: React.FC<{lines: string[]}> = ({lines}) => {
  const f = useCurrentFrame();
  return (
    <AbsoluteFill style={{background: C.paper, justifyContent: 'center', alignItems: 'center', textAlign: 'center'}}>
      <Img src={asset('brand/shortlist/tab.png')} style={{height: 200, opacity: show(f)}} />
      {lines.map((l, i) => <div key={i} style={{fontFamily: i ? SANS : SERIF, fontWeight: i ? 600 : 600, fontSize: i ? 46 : 84,
        color: i === 1 ? C.red : C.ink, marginTop: i ? 18 : 48, opacity: show(f, 8 + i * 8)}}>{l}</div>)}
    </AbsoluteFill>
  );
};

/** Cuts (decision 283: "can not look like a boring presentation"): hard cuts between pictures, a quick 8-frame push-in
 *  onto chapter pages and maps, a soft fade only where a card follows a card. */
/** Glitch cut (owner, 22 Dec: "flashy glitch transition ... Gen Z and millennials"): 9 frames of RGB split, sliced bands
 *  jumping sideways and a short white flash, then the clean picture. Deterministic per frame (same render every time). */
const GLITCH = 9;
const rnd = (n: number) => { const x = Math.sin(n * 12.9898) * 43758.5453; return x - Math.floor(x); };
const Glitch: React.FC<{id: string; children: React.ReactNode}> = ({id, children}) => {
  const f = useCurrentFrame();
  if (f >= GLITCH) return <AbsoluteFill>{children}</AbsoluteFill>;
  const k = 1 - f / GLITCH;
  const d = Math.round((18 + 30 * rnd(f + 1)) * k);
  const bands = [0, 1, 2, 3].map((b) => {
    const top = Math.floor(rnd(f * 7 + b) * 90), h = 4 + Math.floor(rnd(f * 3 + b) * 12);
    return {top, h, dx: Math.round((rnd(f * 5 + b * 11) - 0.5) * 160 * k)};
  });
  const fid = `g${id}_${f}`;
  return (
    <AbsoluteFill style={{overflow: 'hidden', background: '#000'}}>
      <svg width="0" height="0" style={{position: 'absolute'}}>
        <filter id={fid} x="0" y="0" width="100%" height="100%" colorInterpolationFilters="sRGB">
          <feColorMatrix in="SourceGraphic" type="matrix" values="1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0" result="r" />
          <feOffset in="r" dx={d} dy="0" result="r2" />
          <feColorMatrix in="SourceGraphic" type="matrix" values="0 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 1 0" result="gb" />
          <feOffset in="gb" dx={-d} dy="0" result="gb2" />
          <feBlend in="r2" in2="gb2" mode="screen" />
        </filter>
      </svg>
      <AbsoluteFill style={{filter: `url(#${fid})`, transform: `translateX(${Math.round((rnd(f) - 0.5) * 24 * k)}px)`}}>{children}</AbsoluteFill>
      {bands.map((b, i) => (
        <AbsoluteFill key={i} style={{clipPath: `inset(${b.top}% 0 ${Math.max(0, 100 - b.top - b.h)}% 0)`, transform: `translateX(${b.dx}px)`,
          filter: `url(#${fid})`}}>{children}</AbsoluteFill>
      ))}
      <AbsoluteFill style={{background: f < 2 ? 'rgba(255,255,255,0.55)' : 'transparent', mixBlendMode: 'screen'}} />
      <AbsoluteFill style={{backgroundImage: 'repeating-linear-gradient(0deg, rgba(0,0,0,0.18) 0 2px, transparent 2px 4px)', opacity: k}} />
    </AbsoluteFill>
  );
};

const Cut: React.FC<{kind: 'hard' | 'zoom' | 'fade' | 'glitch'; id?: string; children: React.ReactNode}> = ({kind, id, children}) => {
  const f = useCurrentFrame();
  if (kind === 'glitch') return <Glitch id={id ?? 'x'}>{children}</Glitch>;
  if (kind === 'hard') return <AbsoluteFill>{children}</AbsoluteFill>;
  if (kind === 'fade') return <AbsoluteFill style={{opacity: fadeIn(f, 6)}}>{children}</AbsoluteFill>;
  const k = interpolate(f, [0, 8], [0, 1], {extrapolateRight: 'clamp', easing: Easing.out(Easing.cubic)});
  return <AbsoluteFill style={{opacity: 0.35 + 0.65 * k, transform: `scale(${1.08 - 0.08 * k})`}}>{children}</AbsoluteFill>;
};

/** Sticker or number callout: pops in (quick scale-up, no wobble), holds, fades out. Sits in the left or right third,
 *  clear of the label/flags (top-left), the tab (top-right) and the subtitles (bottom). */
const Pop: React.FC<{p: LongPop}> = ({p}) => {
  const f = useCurrentFrame();
  const {fps, durationInFrames} = useVideoConfig();
  const s = spring({frame: f, fps, config: {damping: 15, stiffness: 180, mass: 0.6}});
  const out = interpolate(f, [durationInFrames - 7, durationInFrames], [1, 0], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'});
  const x = p.side === 'right' ? {right: 150} : {left: 150};
  const base: React.CSSProperties = {position: 'absolute', top: 300, ...x, opacity: out * Math.min(1, s * 1.5),
    transform: `scale(${0.6 + 0.4 * s}) translateY(${(1 - s) * 30}px)`, transformOrigin: 'center bottom'};
  if (p.src) {
    return <div style={base}><Img src={asset(p.src)} style={{height: 380, maxWidth: 520, objectFit: 'contain',
      filter: 'drop-shadow(0 18px 28px rgba(0,0,0,0.38)) drop-shadow(0 0 2px rgba(255,255,255,0.9))'}} /></div>;
  }
  return (
    <div style={{...base, background: C.paper, padding: '26px 40px 30px', boxShadow: '0 16px 44px rgba(0,0,0,0.3)', borderTop: `10px solid ${C.red}`,
      maxWidth: 620}}>
      <div style={{fontFamily: SERIF, fontWeight: 600, fontSize: 120, lineHeight: 1, color: C.red}}>{p.text}</div>
      {p.label ? <div style={{fontFamily: SANS, fontWeight: 600, fontSize: 36, color: C.ink, marginTop: 12, lineHeight: 1.15}}>{p.label}</div> : null}
    </div>
  );
};

export const Long: React.FC<LongProps> = (p) => {
  const {fps} = useVideoConfig();
  const fr = (s: number) => Math.round(s * fps);
  return (
    <AbsoluteFill style={{background: C.paper}}>
      {p.shots.map((s, i) => {
        const from = fr(s.start), dur = Math.max(1, fr(s.end) - from);
        let el: React.ReactNode = null;
        if (s.type === 'photo' && s.src) el = <Photo s={s} dur={dur} />;
        else if (s.type === 'video' && s.src) el = <Video s={s} dur={dur} />;
        else if (s.type === 'map' && s.src) el = <MapClip s={s} />;
        else if (s.type === 'page' && s.src) el = <Page s={s} dur={dur} />;
        else if (s.type === 'card' && s.card) el = <Card c={s.card} />;
        else if (s.type === 'chapter' && s.chapter) el = <Chapter {...s.chapter} />;
        const prev = p.shots[i - 1];
        const kind = s.type === 'chapter' || s.type === 'map' ? 'zoom' : s.type === 'card' && prev?.type === 'card' ? 'fade' : 'hard';
        return <Sequence key={i} from={from} durationInFrames={dur} premountFor={fps}>
          <Cut kind={i === 0 ? 'fade' : s.cut ?? kind} id={String(i)}>{el}</Cut>
          {s.flags && ['photo', 'video', 'map'].includes(s.type) ? <FlagPair codes={s.flags} height={110} left={80} top={s.label ? 170 : 70} /> : null}
        </Sequence>;
      })}
      {(p.pops ?? []).map((q, i) => (
        <Sequence key={`pop${i}`} from={fr(q.at)} durationInFrames={Math.max(10, fr(q.dur))} premountFor={fps}><Pop p={q} /></Sequence>
      ))}
      <Tab />
      <Subtitles words={p.words} />
      {p.end ? <Sequence from={fr(p.end.start)}><EndSlate lines={p.end.lines} /></Sequence> : null}
      {p.audio ? <Audio src={asset(p.audio)} /> : null}
    </AbsoluteFill>
  );
};

/** YouTube thumbnail 1280x720: a real photo full-bleed on the right, 2 lines of huge serif words on white, the red tab. */
export type ThumbProps = {photo?: string; words: string[]; focusY?: number; flags?: string[]};
export const LongThumb: React.FC<ThumbProps> = ({photo, words, focusY, flags}) => (
  <AbsoluteFill style={{background: C.paper}}>
    {photo ? <Img src={asset(photo)} style={{position: 'absolute', right: 0, top: 0, width: 640, height: 720, objectFit: 'cover',
      objectPosition: `50% ${focusY ?? 40}%`}} /> : null}
    <div style={{position: 'absolute', left: 0, top: 0, width: 660, height: 720, background: C.paper}} />
    <div style={{position: 'absolute', left: 640, top: 0, width: 160, height: 720, background: `linear-gradient(90deg, ${C.paper}, rgba(255,255,255,0))`}} />
    <div style={{position: 'absolute', left: 56, top: 190, width: 620}}>
      {words.map((w, i) => (
        <div key={i} style={{fontFamily: SERIF, fontWeight: 600, fontSize: 82, lineHeight: 1.05, whiteSpace: 'nowrap', marginBottom: 14}}>
          {w.split(' ').map((tok, k) => <span key={k} style={{color: /^\*.*\*$/.test(tok) ? C.red : C.ink}}>{tok.replace(/\*/g, '')} </span>)}
        </div>
      ))}
      <div style={{width: 140, height: 10, background: C.red, marginTop: 20}} />
    </div>
    {flags && flags.length ? <FlagPair codes={flags} height={84} left={56} top={560} still /> : null}
    <Img src={asset('brand/shortlist/tab.png')} style={{position: 'absolute', left: 60, top: 0, height: 90}} />
  </AbsoluteFill>
);
