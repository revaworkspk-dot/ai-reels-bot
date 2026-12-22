import React from 'react';
import {Img, interpolate, random, useCurrentFrame, useVideoConfig} from 'remotion';
import {AudioData, useAudioData, visualizeAudio} from '@remotion/media-utils';
import {Speaker, Theme, Word} from '../types';
import {asset} from '../util';
import {BODY_FONT} from './Fonts';
import {isLight, card, ink, line, muted} from '../light';

/** The channel's own person in a corner for the whole reel (owner, 22 Dec): a still photo card, their name, title and
 *  company, and red voice bars that move with the narration - "this is me speaking", with no AI-made face.
 *  Top-left, where a logo card or flags would sit (those move under the series badge while it is on). `low`: a
 *  recorded website is on screen and the badge sits under its browser bar, like the series badge. */
const BARS = 30;
const MINI = 5;

const useLevels = (data: AudioData | null, words: Word[], n: number, salt: string): number[] => {
  const f = useCurrentFrame();
  const {fps} = useVideoConfig();
  if (data) {
    // the real voice: low frequencies carry speech; mirror them so the bars rise from the middle
    const amp = visualizeAudio({fps, frame: f, audioData: data, numberOfSamples: 64, smoothing: true}).slice(1, 1 + Math.ceil(n / 2));
    const half = amp.map((a) => Math.min(1, Math.pow(a * 3.2, 0.7)));
    return [...[...half].reverse(), ...half].slice(0, n);
  }
  // fallback (no audio file): words drive it, so the bars still only move while words are spoken
  const t = f / fps;
  const on = words.some((w) => t >= w.start - 0.05 && t <= w.end + 0.05);
  return Array.from({length: n}, (_, i) => {
    const mid = 1 - Math.abs(i - (n - 1) / 2) / ((n - 1) / 2) * 0.55;
    return on ? (0.25 + 0.75 * random(`${salt}${i}-${Math.floor(f / 2)}`)) * mid : 0.08;
  });
};

const Bars: React.FC<{levels: number[]; color: string; height: number; bar: number; gap: number}> = ({levels, color, height, bar, gap}) => (
  <div style={{display: 'flex', alignItems: 'center', gap, height}}>
    {levels.map((v, i) => (
      <div key={i} style={{width: bar, height: Math.max(bar, v * height), background: color, borderRadius: bar / 2}} />
    ))}
  </div>
);

type Props = {speaker: Speaker; theme: Theme; words: Word[]; voice?: string; visible: number; low?: boolean; mini?: boolean};

// the voice file is loaded once (useAudioData) when there is one; without it the words drive the bars
const WithVoice: React.FC<Props & {voice: string}> = (p) => <Badge {...p} data={useAudioData(asset(p.voice))} />;
export const SpeakerBadge: React.FC<Props> = (p) => (p.voice ? <WithVoice {...p} voice={p.voice} /> : <Badge {...p} data={null} />);

const Badge: React.FC<Props & {data: AudioData | null}> = ({speaker, theme, words, data, visible, low, mini: small}) => {
  const L = isLight(theme);
  const red = L ? theme.accent : theme.primary;
  const levels = useLevels(data, words, BARS, 'sb');
  const mini = useLevels(data, words, MINI + 2, 'sm').slice(1, 1 + MINI);
  if (visible <= 0) return null;
  if (small) {
    // text layouts (headline panel, checklist, document, page): a small pill in the corner, clear of their titles
    // (frame review of the first test reel, 22 Dec: the full card covered headlines and the checklist title)
    return (
      <div style={{position: 'absolute', left: 40, top: low ? 170 : 34, opacity: visible, display: 'flex', alignItems: 'center', gap: 12,
        padding: '8px 18px 8px 8px', borderRadius: 48, background: L ? 'rgba(255,255,255,0.96)' : 'rgba(0,0,0,0.6)',
        boxShadow: L ? `0 0 0 1.5px ${line(theme)}, 0 8px 22px rgba(17,20,24,0.14)` : 'none'}}>
        {speaker.photo ? <Img src={asset(speaker.photo)} style={{width: 64, height: 64, borderRadius: 32, objectFit: 'cover',
          objectPosition: speaker.focus ?? '50% 20%', display: 'block'}} /> : null}
        {speaker.name ? <span style={{fontFamily: BODY_FONT, fontWeight: 600, fontSize: 22, color: L ? ink(theme) : '#FFFFFF', whiteSpace: 'nowrap'}}>{speaker.name}</span> : null}
        <Bars levels={mini} color={red} height={26} bar={4} gap={3} />
      </div>
    );
  }
  const top = low ? 186 : 56;
  const W = 164, H = 200;
  const caps: React.CSSProperties = {fontFamily: BODY_FONT, fontWeight: 600, fontSize: 19, letterSpacing: 3.2, textTransform: 'uppercase', lineHeight: 1.35};
  // light looks: one white card, so the badge reads on any picture (a busy photo or a full-bleed clip)
  const panel: React.CSSProperties = L
    ? {background: 'rgba(255,255,255,0.96)', padding: 16, borderRadius: 6, boxShadow: `0 0 0 1.5px ${line(theme)}, 0 14px 36px rgba(17,20,24,0.16)`}
    : {};
  return (
    <div style={{position: 'absolute', left: 50, top, opacity: visible, transform: `translateY(${interpolate(visible, [0, 1], [-16, 0])}px)`, ...panel}}>
      <div style={{display: 'flex', alignItems: 'flex-start', gap: 22}}>
        <div style={{position: 'relative', width: W, height: H, borderRadius: L ? 4 : 14, overflow: 'hidden', background: L ? card(theme) : '#000', flexShrink: 0,
          boxShadow: L ? `0 0 0 1.5px ${line(theme)}` : `0 0 0 3px ${red}88, 0 12px 36px rgba(0,0,0,0.5)`}}>
          {speaker.photo ? (
            <Img src={asset(speaker.photo)} style={{width: '100%', height: '100%', objectFit: 'cover', objectPosition: speaker.focus ?? '50% 20%', display: 'block'}} />
          ) : null}
          <div style={{position: 'absolute', right: 0, bottom: 0, padding: '7px 9px', background: L ? red : 'rgba(0,0,0,0.7)', borderTopLeftRadius: 4}}>
            <Bars levels={mini} color="#FFFFFF" height={20} bar={3} gap={3} />
          </div>
        </div>
        <div style={{paddingTop: 6}}>
          {speaker.name ? <div style={{fontFamily: BODY_FONT, fontWeight: 600, fontSize: 30, lineHeight: 1.1, color: L ? ink(theme) : '#FFFFFF',
            whiteSpace: 'nowrap', maxWidth: 300, overflow: 'hidden', textOverflow: 'ellipsis'}}>{speaker.name}</div> : null}
          <div style={{marginTop: 18}}><Bars levels={levels} color={red} height={56} bar={4} gap={4} /></div>
          <div style={{...caps, fontSize: 15, letterSpacing: 4, marginTop: 10, color: L ? muted(theme) : 'rgba(255,255,255,0.7)'}}>{speaker.label ?? 'Voice · Live'}</div>
        </div>
      </div>
      {speaker.title || speaker.company ? (
        <div style={{marginTop: 14}}>
          <div style={{width: 40, height: 3, background: red, marginBottom: 8}} />
          {speaker.title ? <div style={{...caps, color: red}}>{speaker.title}</div> : null}
          {speaker.company ? <div style={{...caps, color: L ? ink(theme) : '#FFFFFF'}}>{speaker.company}</div> : null}
        </div>
      ) : null}
    </div>
  );
};

/** How far the badge reaches down the frame (px from its top), for components that must stay clear of it. */
export const SPEAKER_BOTTOM = 56 + 16 + 200 + 14 + 11 + 2 * 26 + 16;
