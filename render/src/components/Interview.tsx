import React from 'react';
import {AbsoluteFill, Img, interpolate, OffthreadVideo, Sequence, useCurrentFrame, useVideoConfig} from 'remotion';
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

const CARD_W = 420, CARD_H = 540, GAP = 64;
const CARD_TOP = 560;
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

const Card: React.FC<{p: Speaker; left: number; k: number; theme: Theme; levels: number[]}> = ({p, left, k, theme, levels}) => {
  const red = theme.accent;
  const L = isLight(theme);
  const scale = interpolate(k, [0, 1], [0.93, 1.03]);
  return (
    <div style={{position: 'absolute', left, top: CARD_TOP, width: CARD_W, transform: `scale(${scale})`, transformOrigin: '50% 40%'}}>
      <div style={{position: 'relative', width: CARD_W, height: CARD_H, background: '#0E1114', overflow: 'hidden',
        boxShadow: `0 0 0 8px #FFFFFF, 0 0 0 ${8 + 6 * k}px ${k > 0.02 ? red : (L ? line(theme) : '#FFFFFF')}, 0 26px 60px rgba(0,0,0,0.38)`}}>
        <Img src={asset(p.photo)} style={{width: '100%', height: '100%', objectFit: 'cover', objectPosition: p.focus ?? '50% 22%', display: 'block',
          filter: `grayscale(${interpolate(k, [0, 1], [0.6, 0])}) brightness(${interpolate(k, [0, 1], [0.62, 1])})`}} />
      </div>
      <div style={{marginTop: 22, background: k > 0.5 ? '#FFFFFF' : '#E9EAEC', padding: '16px 20px 14px', boxShadow: '0 12px 30px rgba(0,0,0,0.25)'}}>
        <div style={{fontFamily: BODY_FONT, fontWeight: 600, fontSize: 34, color: L ? ink(theme) : '#111418', lineHeight: 1.1}}>{p.name}</div>
        <div style={{display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: 6, height: 40}}>
          <span style={{fontFamily: BODY_FONT, fontWeight: 600, fontSize: 21, letterSpacing: 2.4, textTransform: 'uppercase',
            color: k > 0.5 ? red : muted(theme)}}>{p.label ?? p.title ?? ''}</span>
          <div style={{opacity: k}}><Bars levels={levels} color={red} height={40} bar={5} gap={4} /></div>
        </div>
      </div>
    </div>
  );
};

/** Top strip: the host's question (red Q) or a guest fact card; fades in at the start of its turn. */
const TopStrip: React.FC<{shot: Shot; t: number; theme: Theme}> = ({shot, t, theme}) => {
  const text = shot.turn === 'host' ? shot.question : shot.fact;
  if (!text) return null;
  const a = interpolate(t, [shot.start, shot.start + 0.25, shot.end - 0.15, shot.end], [0, 1, 1, 0], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'});
  const red = theme.accent;
  const q = shot.turn === 'host';
  return (
    <div style={{position: 'absolute', left: 60, right: 60, top: Q_TOP, display: 'flex', alignItems: 'stretch', opacity: a,
      transform: `translateY(${interpolate(a, [0, 1], [-18, 0])}px)`, boxShadow: '0 16px 40px rgba(0,0,0,0.3)'}}>
      <div style={{background: red, color: '#FFFFFF', fontFamily: DISPLAY_FONT, fontWeight: 600, fontSize: q ? 92 : 30,
        width: q ? 118 : 'auto', padding: q ? 0 : '0 22px', display: 'flex', alignItems: 'center', justifyContent: 'center',
        letterSpacing: q ? 0 : 3, textTransform: 'uppercase'}}>
        {q ? 'Q' : <span style={{fontFamily: BODY_FONT, fontWeight: 600}}>{shot.factLabel ?? 'The rule'}</span>}
      </div>
      <div style={{flex: 1, background: '#FFFFFF', padding: '24px 30px', fontFamily: DISPLAY_FONT, fontWeight: 600,
        fontSize: text.length > 44 ? 46 : 54, lineHeight: 1.14, color: ink(theme)}}>{text}</div>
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
  if (t < first || t >= last) return null;
  const cur = turns.find((s) => t >= s.start && t < s.end);
  const kHost = activeAt(turns, 'host', t), kGuest = activeAt(turns, 'guest', t);
  const levels = wave.slice(-9);
  const x0 = (1080 - 2 * CARD_W - GAP) / 2;
  const fadeIn = interpolate(t, [first, first + 0.3], [0, 1], {extrapolateRight: 'clamp'});
  return (
    <AbsoluteFill style={{opacity: fadeIn}}>
      {cur ? <TopStrip shot={cur} t={t} theme={theme} /> : null}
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
  if (!turns.length || !cfg.bg) return null;
  const from = Math.round(turns[0].start * fps);
  const dur = Math.max(1, Math.round(turns[turns.length - 1].end * fps) - from);
  const video = /\.(mp4|webm|mov)(\?|$)/i.test(cfg.bg);
  const style: React.CSSProperties = {width: '100%', height: '100%', objectFit: 'cover', objectPosition: cfg.bgFocus ?? '50% 50%'};
  return (
    <Sequence from={from} durationInFrames={dur} layout="absolute-fill">
      {video ? <OffthreadVideo src={asset(cfg.bg)} muted style={style} /> : <SlowStill src={cfg.bg} style={style} dur={dur} />}
      <AbsoluteFill style={{background: 'linear-gradient(180deg, rgba(10,12,16,0.55) 0%, rgba(10,12,16,0.25) 38%, rgba(10,12,16,0.35) 62%, rgba(10,12,16,0.7) 100%)'}} />
    </Sequence>
  );
};

const SlowStill: React.FC<{src: string; style: React.CSSProperties; dur: number}> = ({src, style, dur}) => {
  const f = useCurrentFrame();
  const s = interpolate(f, [0, dur], [1.08, 1.16]);
  return <Img src={asset(src)} style={{...style, transform: `scale(${s})`}} />;
};

export const InterviewLayer: React.FC<Props & {voice?: string}> = (p) =>
  (p.voice ? <WithVoice {...p} voice={p.voice} /> : <Layer {...p} data={null} />);
