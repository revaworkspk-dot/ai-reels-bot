import React from 'react';
import {AbsoluteFill, Img, interpolate, OffthreadVideo, Sequence, spring, useCurrentFrame, useVideoConfig} from 'remotion';
import {useAudioData} from '@remotion/media-utils';
import type {AudioData} from '@remotion/media-utils';
import {EDL, Interview as InterviewCfg, Shot, Speaker, Theme, Word} from '../types';
import {asset} from '../util';
import {BODY_FONT, DISPLAY_FONT} from './Fonts';
import {Bars, useVoice} from './SpeakerBadge';
import {ink, isLight, line, muted} from '../light';

/** Interview reels (owner, 23 Dec): the host asks, the guest answers. One continuous layer over the interview beats:
 *  a vertical Dubai skyline clip behind (dimmed), the host's portrait card on the left and the guest's on the right.
 *  Whoever is speaking is full colour, a little larger, with a red rim and the live waveform under the name; the other
 *  card steps back. Host turns show the question as a red Q strip at the top; guest turns can show one fact card there.
 *  The beats are shots of type 'interview' with `turn` = host | guest (ShotView draws nothing for them). */

const CARD_W = 250, CARD_H = 300, GAP = 150;
const CARD_TOP = 1000; // the two people sit low, above the captions; the middle of the frame shows what is said
const Q_TOP = 236;
const EASE = 0.28; // seconds for the speaker change

const isTurn = (s: Shot) => s.type === 'interview';

/** 0..1: how much `who` is the active speaker at time t (eased across the change of turn). */
const activeAt = (shots: Shot[], who: 'host' | 'guest', t: number) => {
  const cur = shots.find((s) => t >= s.start && t < s.end);
  if (!cur) return 0;
  const on = cur.turn === who ? 1 : 0;
  const prev = shots.filter((s) => s.end <= cur.start + 1e-3).pop();
  if (!prev) return on;
  const was = prev.turn === who ? 1 : 0;
  return interpolate(t, [cur.start, cur.start + EASE], [was, on], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'});
};

const Card: React.FC<{p: Speaker; left: number; k: number; theme: Theme; levels: number[]; plain?: boolean}> = ({p, left, k: k0, theme, levels, plain}) => {
  const red = theme.accent;
  // plain: the opening card - both people in full colour, no speaking rim (owner, 24 Dec 2026: the first frame shows
  // both of us so an onlooker knows it is a conversation)
  const k = plain ? 0 : k0;
  const L = isLight(theme);
  const scale = interpolate(k, [0, 1], [0.93, 1.03]);
  return (
    <div style={{position: 'absolute', left, top: CARD_TOP, width: CARD_W, transform: `scale(${scale})`, transformOrigin: '50% 40%'}}>
      <div style={{position: 'relative', width: CARD_W, height: CARD_H, background: '#0E1114', overflow: 'hidden',
        boxShadow: `0 0 0 6px #FFFFFF, 0 0 0 ${6 + 5 * k}px ${k > 0.02 ? red : (L ? line(theme) : '#FFFFFF')}, 0 26px 60px rgba(0,0,0,0.38)`}}>
        <Img src={asset(p.photo)} style={{width: '100%', height: '100%', objectFit: 'cover', objectPosition: p.focus ?? '50% 22%', display: 'block',
          filter: plain ? 'none' : `grayscale(${interpolate(k, [0, 1], [0.6, 0])}) brightness(${interpolate(k, [0, 1], [0.62, 1])})`}} />
      </div>
      <div style={{marginTop: 16, background: k > 0.5 || plain ? '#FFFFFF' : '#E9EAEC', padding: '10px 14px 8px', boxShadow: '0 12px 30px rgba(0,0,0,0.25)'}}>
        <div style={{fontFamily: BODY_FONT, fontWeight: 600, fontSize: 26, color: L ? ink(theme) : '#111418', lineHeight: 1.1, whiteSpace: 'nowrap'}}>{p.name}</div>
        <div style={{display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: 4, height: 30}}>
          <span style={{fontFamily: BODY_FONT, fontWeight: 600, fontSize: 16, letterSpacing: 2, textTransform: 'uppercase',
            color: k > 0.5 || plain ? red : muted(theme)}}>{p.label ?? p.title ?? ''}</span>
          <div style={{opacity: k}}><Bars levels={levels} color={red} height={28} bar={4} gap={3} /></div>
        </div>
      </div>
    </div>
  );
};

/** Top strip: the host's question (red Q) or a guest fact card; fades in at the start of its turn. */
const TopStrip: React.FC<{shot: Shot; t: number; theme: Theme; middle: Middle; words: Word[]}> = ({shot, t, theme, middle, words}) => {
  if (shot.turn === 'guest') {
    if (shot.big) return <BigPanel shot={shot} t={t} theme={theme} />;
    if (middle === 'picture' && shot.src) return <PicturePanel shot={shot} t={t} theme={theme} />;
    if (middle === 'words') return <WordsPanel shot={shot} t={t} theme={theme} words={words} />;
    if (middle === 'open') return <FactChip shot={shot} t={t} theme={theme} />;
    return <FactPanel shot={shot} t={t} theme={theme} />;
  }
  const text = shot.question;
  if (!text) return null;
  const a = interpolate(t, [shot.start, shot.start + 0.25, shot.end - 0.15, shot.end], [0, 1, 1, 0], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'});
  const red = theme.accent;
  const q = shot.turn === 'host';
  if (q) {
    // the Q stands outside the box, large, in red italic serif (owner, 24 Dec 2026: "outside the box, larger, more stylish")
    return (
      <div style={{position: 'absolute', left: 40, right: 60, top: Q_TOP - 40, opacity: a,
        transform: `translateY(${interpolate(a, [0, 1], [-18, 0])}px)`}}>
        <div style={{position: 'absolute', left: -14, top: -30, fontFamily: DISPLAY_FONT, fontStyle: 'italic', fontWeight: 300,
          fontSize: 230, lineHeight: 1, color: red, textShadow: '0 10px 30px rgba(0,0,0,0.2)'}}>Q</div>
        <div style={{marginLeft: 190, marginTop: 40, background: '#FFFFFF', padding: '26px 32px', borderLeft: `8px solid ${red}`,
          boxShadow: '0 16px 40px rgba(0,0,0,0.3)', fontFamily: DISPLAY_FONT, fontWeight: 600,
          fontSize: text.length > 44 ? 48 : 56, lineHeight: 1.14, color: ink(theme)}}>{text}</div>
      </div>
    );
  }
  return (
    <div style={{position: 'absolute', left: 60, right: 60, top: Q_TOP, display: 'flex', alignItems: 'stretch', opacity: a,
      transform: `translateY(${interpolate(a, [0, 1], [-18, 0])}px)`, boxShadow: '0 16px 40px rgba(0,0,0,0.3)'}}>
      <div style={{background: red, color: '#FFFFFF', fontFamily: DISPLAY_FONT, fontWeight: 600, fontSize: 30,
        width: 'auto', padding: '0 22px', display: 'flex', alignItems: 'center', justifyContent: 'center',
        letterSpacing: 3, textTransform: 'uppercase'}}>
        <span style={{fontFamily: BODY_FONT, fontWeight: 600}}>{shot.factLabel ?? 'The rule'}</span>
      </div>
      <div style={{flex: 1, background: '#FFFFFF', padding: '24px 30px', fontFamily: DISPLAY_FONT, fontWeight: 600,
        fontSize: text.length > 44 ? 46 : 54, lineHeight: 1.14, color: ink(theme)}}>{text}</div>
    </div>
  );
};

/** Guest turns: the point being made, large in the middle of the frame (the space the smaller portraits free up). */
const FactPanel: React.FC<{shot: Shot; t: number; theme: Theme}> = ({shot, t, theme}) => {
  if (!shot.fact) return null;
  const a = interpolate(t, [shot.start, shot.start + 0.3, shot.end - 0.15, shot.end], [0, 1, 1, 0], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'});
  return (
    <div style={{position: 'absolute', left: 80, right: 80, top: 300, opacity: a, transform: `translateY(${interpolate(a, [0, 1], [24, 0])}px)`,
      background: '#FFFFFF', boxShadow: '0 24px 60px rgba(0,0,0,0.35)', padding: '40px 46px 46px', borderTop: `10px solid ${theme.accent}`}}>
      <div style={{fontFamily: BODY_FONT, fontWeight: 600, fontSize: 26, letterSpacing: 3, textTransform: 'uppercase', color: theme.accent}}>{shot.factLabel ?? 'The rule'}</div>
      <div style={{fontFamily: DISPLAY_FONT, fontWeight: 600, fontSize: shot.fact.length > 60 ? 62 : 74, lineHeight: 1.12, color: ink(theme), marginTop: 18}}>{shot.fact}</div>
    </div>
  );
};

/** Guest turn: one big red figure (or a short name) with its label, and the fact line under it if there is one. */
const BigPanel: React.FC<{shot: Shot; t: number; theme: Theme}> = ({shot, t, theme}) => {
  const {fps} = useVideoConfig();
  const a = interpolate(t, [shot.start, shot.start + 0.3, shot.end - 0.15, shot.end], [0, 1, 1, 0], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'});
  const pop = spring({frame: Math.max(0, Math.round((t - shot.start) * fps)), fps, config: {damping: 12, stiffness: 160}});
  const v = shot.big!.value;
  return (
    <div style={{position: 'absolute', left: 80, right: 80, top: 280, opacity: a, background: '#FFFFFF', boxShadow: '0 24px 60px rgba(0,0,0,0.35)',
      padding: '36px 46px 44px', borderTop: `10px solid ${theme.accent}`}}>
      {shot.big!.label ? <div style={{fontFamily: BODY_FONT, fontWeight: 600, fontSize: 26, letterSpacing: 3, textTransform: 'uppercase', color: theme.accent}}>{shot.big!.label}</div> : null}
      <div style={{fontFamily: DISPLAY_FONT, fontWeight: 600, fontSize: v.length > 9 ? 120 : 170, lineHeight: 1.02, color: theme.accent, marginTop: 10,
        transform: `scale(${interpolate(pop, [0, 1], [0.86, 1])})`, transformOrigin: '0% 60%'}}>{v}</div>
      {shot.fact ? <div style={{fontFamily: DISPLAY_FONT, fontWeight: 600, fontSize: 46, lineHeight: 1.15, color: ink(theme), marginTop: 14}}>{shot.fact}</div> : null}
    </div>
  );
};

type Middle = 'fact' | 'picture' | 'words' | 'open';
const fadeOf = (shot: Shot, t: number) =>
  interpolate(t, [shot.start, shot.start + 0.3, shot.end - 0.15, shot.end], [0, 1, 1, 0], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'});

/** Guest turn, picture mode: what the line is about (page, document, law article, logo) with a short headline. */
const PicturePanel: React.FC<{shot: Shot; t: number; theme: Theme}> = ({shot, t, theme}) => {
  const a = fadeOf(shot, t);
  const zoom = interpolate(t, [shot.start, shot.end], [1, 1.06]);
  return (
    <div style={{position: 'absolute', left: 60, right: 60, top: 230, opacity: a, transform: `translateY(${interpolate(a, [0, 1], [24, 0])}px)`}}>
      {shot.fact ? <div style={{display: 'inline-block', background: theme.accent, color: '#FFFFFF', fontFamily: DISPLAY_FONT, fontWeight: 600,
        fontSize: 46, lineHeight: 1.15, padding: '14px 24px', marginBottom: 18, boxShadow: '0 14px 34px rgba(0,0,0,0.3)'}}>{shot.fact}</div> : null}
      <div style={{background: '#FFFFFF', padding: 14, boxShadow: '0 24px 60px rgba(0,0,0,0.4)', overflow: 'hidden'}}>
        {shot.fit === 'center' ? (
          // a photo or AI picture: fill a fixed frame around its middle - a tall picture cut at the top showed only
          // ceiling or wall (frame review 26 Dec)
          <div style={{overflow: 'hidden', height: 560}}><Img src={asset(shot.src!)} style={{width: '100%', height: '100%', objectFit: 'cover',
            objectPosition: '50% 45%', display: 'block', transform: `scale(${zoom})`, transformOrigin: '50% 50%'}} /></div>
        ) : (
          // a page, document or law article: its top (headline) stays in view
          <div style={{overflow: 'hidden', maxHeight: 560}}><Img src={asset(shot.src!)} style={{width: '100%', display: 'block', transform: `scale(${zoom})`, transformOrigin: '50% 60%'}} /></div>
        )}
      </div>
    </div>
  );
};

/** Guest turn, words mode: the answer builds up large, the spoken word in red (last ~9 words). */
const WordsPanel: React.FC<{shot: Shot; t: number; theme: Theme; words: Word[]}> = ({shot, t, theme, words}) => {
  const said = words.filter((w) => w.start >= shot.start - 0.05 && w.start < shot.end && w.start <= t);
  const show = said.slice(-9);
  return (
    <div style={{position: 'absolute', left: 70, right: 70, top: 330, fontFamily: DISPLAY_FONT, fontWeight: 600, fontSize: 92, lineHeight: 1.08,
      color: '#FFFFFF', textShadow: '0 4px 24px rgba(0,0,0,0.55)'}}>
      {show.map((w, i) => (
        <span key={i} style={{color: i === show.length - 1 ? '#FFFFFF' : 'rgba(255,255,255,0.88)', background: i === show.length - 1 ? theme.accent : 'none',
          padding: i === show.length - 1 ? '0 10px' : 0, marginRight: 18, display: 'inline-block'}}>{w.text}</span>
      ))}
    </div>
  );
};

/** Guest turn, open mode: a small label chip at the top; the city carries the middle. */
const FactChip: React.FC<{shot: Shot; t: number; theme: Theme}> = ({shot, t, theme}) => {
  if (!shot.fact) return null;
  const a = fadeOf(shot, t);
  return (
    <div style={{position: 'absolute', left: 60, top: 236, maxWidth: 820, opacity: a, display: 'flex', boxShadow: '0 12px 30px rgba(0,0,0,0.3)'}}>
      <div style={{background: theme.accent, color: '#FFFFFF', fontFamily: BODY_FONT, fontWeight: 600, fontSize: 22, letterSpacing: 3,
        textTransform: 'uppercase', padding: '14px 18px', display: 'flex', alignItems: 'center', whiteSpace: 'nowrap'}}>{shot.factLabel ?? 'The rule'}</div>
      <div style={{background: '#FFFFFF', fontFamily: BODY_FONT, fontWeight: 600, fontSize: 30, padding: '12px 20px', color: ink(theme)}}>{shot.fact}</div>
    </div>
  );
};

type Props = {edl: EDL; cfg: InterviewCfg; theme: Theme; words: Word[]};

const Layer: React.FC<Props & {data: AudioData | null}> = ({edl, cfg, theme, words, data}) => {
  const f = useCurrentFrame();
  const {fps} = useVideoConfig();
  const t = f / fps;
  const turns = edl.shots.filter(isTurn);
  const {wave} = useVoice(data, words);
  if (!turns.length) return null;
  const first = turns[0].start, last = turns[turns.length - 1].end;
  const tab = theme.tab ? <Img src={asset(theme.tab)} style={{position: 'absolute', top: 0, left: 60, width: 300}} /> : null;
  if (t >= last) return null;
  const x0 = (1080 - 2 * CARD_W - GAP) / 2;
  if (t < first) return (  // the opening card: the tab and both people, nobody speaking yet
    <AbsoluteFill>
      {tab}
      <Card p={cfg.host} left={x0} k={0} theme={theme} levels={[]} plain />
      <Card p={cfg.guest} left={x0 + CARD_W + GAP} k={0} theme={theme} levels={[]} plain />
    </AbsoluteFill>
  );
  const cur = turns.find((s) => t >= s.start && t < s.end);
  const kHost = activeAt(turns, 'host', t), kGuest = activeAt(turns, 'guest', t);
  const levels = wave.slice(-9);
  const fadeIn = interpolate(t, [first, first + 0.3], [0, 1], {extrapolateRight: 'clamp'});
  return (
    <AbsoluteFill style={{opacity: fadeIn}}>
      {tab}
      {cur ? <TopStrip shot={cur} t={t} theme={theme} middle={cfg.middle ?? 'fact'} words={words} /> : null}
      <Card p={cfg.host} left={x0} k={kHost} theme={theme} levels={levels} />
      <Card p={cfg.guest} left={x0 + CARD_W + GAP} k={kGuest} theme={theme} levels={levels} />
    </AbsoluteFill>
  );
};

const WithVoice: React.FC<Props & {voice: string}> = (p) => <Layer {...p} data={useAudioData(asset(p.voice))} />;

/** The skyline behind the interview beats: one continuous clip (or still) from the first turn to the last, dimmed. */
export const InterviewBackdrop: React.FC<{edl: EDL; cfg: InterviewCfg}> = ({edl, cfg}) => {
  const {fps} = useVideoConfig();
  const turns = edl.shots.filter(isTurn);
  if (!turns.length || (!cfg.bg && !cfg.bgs?.length)) return null;
  const blur = cfg.bgBlur ?? 0;
  const dim = <AbsoluteFill style={{background: blur
    ? 'linear-gradient(180deg, rgba(10,12,16,0.62) 0%, rgba(10,12,16,0.34) 38%, rgba(10,12,16,0.42) 62%, rgba(10,12,16,0.78) 100%)'
    : 'linear-gradient(180deg, rgba(10,12,16,0.55) 0%, rgba(10,12,16,0.25) 38%, rgba(10,12,16,0.35) 62%, rgba(10,12,16,0.7) 100%)'}} />;
  if (cfg.bgs?.length) {
    // one clip after another; each fades in over the one before (0.6 s), so the change never jumps.
    // bgBlur: a soft blur (scaled up a little so the blurred edge never shows)
    const style: React.CSSProperties = {width: '100%', height: '100%', objectFit: 'cover',
      ...(blur ? {filter: `blur(${blur}px)`, transform: 'scale(1.06)'} : {})};
    return (
      <AbsoluteFill>
        {cfg.bgs.map((b, i) => {
          const s0 = Math.round(b.start * fps);
          const len = Math.max(1, Math.round((b.end + (i < cfg.bgs!.length - 1 ? 0.6 : 0)) * fps) - s0);
          return (
            <Sequence key={i} from={s0} durationInFrames={len} layout="absolute-fill">
              <Fade first={i === 0 && b.start < 0.05} fps={fps}>
                {/\.(mp4|webm|mov)(\?|$)/i.test(b.src) ? <OffthreadVideo src={asset(b.src)} muted style={style} /> : <SlowStill src={b.src} style={style} dur={len} />}
              </Fade>
            </Sequence>
          );
        })}
        <Sequence from={Math.round(cfg.bgs[0].start * fps)} layout="absolute-fill">
          <Fade first={false} fps={fps}>{dim}</Fade>
        </Sequence>
      </AbsoluteFill>
    );
  }
  const bg = cfg.bg as string;
  const from = Math.round(turns[0].start * fps);
  const dur = Math.max(1, Math.round(turns[turns.length - 1].end * fps) - from);
  const video = /\.(mp4|webm|mov)(\?|$)/i.test(bg);
  const style: React.CSSProperties = {width: '100%', height: '100%', objectFit: 'cover', objectPosition: cfg.bgFocus ?? '50% 50%'};
  return (
    <Sequence from={from} durationInFrames={dur} layout="absolute-fill">
      {video ? <OffthreadVideo src={asset(bg)} muted style={style} /> : <SlowStill src={bg} style={style} dur={dur} />}
      {dim}
    </Sequence>
  );
};

const Fade: React.FC<{first: boolean; fps: number; children: React.ReactNode}> = ({first, fps, children}) => {
  const f = useCurrentFrame();
  const o = first ? 1 : interpolate(f, [0, 0.6 * fps], [0, 1], {extrapolateRight: 'clamp'});
  return <AbsoluteFill style={{opacity: o}}>{children}</AbsoluteFill>;
};

const SlowStill: React.FC<{src: string; style: React.CSSProperties; dur: number}> = ({src, style, dur}) => {
  const f = useCurrentFrame();
  const s = interpolate(f, [0, dur], [1.08, 1.16]);
  return <Img src={asset(src)} style={{...style, transform: `scale(${s})`}} />;
};

export const InterviewLayer: React.FC<Props & {voice?: string}> = (p) =>
  (p.voice ? <WithVoice {...p} voice={p.voice} /> : <Layer {...p} data={null} />);
