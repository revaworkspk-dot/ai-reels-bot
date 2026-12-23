import React, {createContext, useContext, useMemo} from 'react';
import {Img, interpolate, random, useCurrentFrame, useVideoConfig} from 'remotion';
import {AudioData, useAudioData} from '@remotion/media-utils';
import {Speaker, Theme, Word} from '../types';
import {asset} from '../util';
import {BODY_FONT} from './Fonts';
import {isLight, line} from '../light';

/** The channel's own person in the top-left corner for the whole reel (owner, 22 Dec, decision 282): a still photo card at
 *  the size of the reference reel the owner shared, the name in a strip on the photo, and a voice waveform beside it that
 *  follows the real loudness of the narration (a scrolling level history, like a voice recorder). One size, one fixed
 *  place: that top-left box is kept free of text and graphics by the layouts (SpeakerSafe) and the picture prompts. */
export const SPEAKER_TOP = 150; // below Instagram's own header
export const SPEAKER_LEFT = 40;
const CARD_W = 206, CARD_H = 267; // 20% under the reference size (owner, 22 Dec)
const WAVE_BARS = 34, WAVE_STEP = 0.05; // 1.7 s of voice history
/** Where text may start below the badge while it is on (px from the top of the frame). */
export const SPEAKER_SAFE_TOP = SPEAKER_TOP + CARD_H + 24;

/** Layout inset while the badge is on (0 = off): graphics push their top padding below the badge. */
export const SpeakerSafe = createContext<number>(0);
export const useSpeakerTop = (base: number) => Math.max(base, useContext(SpeakerSafe));

// loudness (RMS) of the voice in a short window around t, from the decoded file
const rmsAt = (d: AudioData, t: number, win = WAVE_STEP) => {
  const ch = d.channelWaveforms[0];
  const a = Math.max(0, Math.floor((t - win / 2) * d.sampleRate));
  const b = Math.min(ch.length, Math.floor((t + win / 2) * d.sampleRate));
  if (b <= a) return 0;
  const stride = Math.max(1, Math.floor((b - a) / 400));
  let s = 0, n = 0;
  for (let i = a; i < b; i += stride) { s += ch[i] * ch[i]; n++; }
  return Math.sqrt(s / Math.max(1, n));
};

export const useVoice = (data: AudioData | null, words: Word[]) => {
  const f = useCurrentFrame();
  const {fps} = useVideoConfig();
  const t = f / fps;
  // loud-speech reference: the 95th percentile of the file's loudness, so normal speech fills most of the bar height
  const ref = useMemo(() => {
    if (!data) return 1;
    const vals: number[] = [];
    for (let x = 0; x < data.durationInSeconds; x += 0.1) vals.push(rmsAt(data, x, 0.1));
    vals.sort((p, q) => p - q);
    return Math.max(0.02, vals[Math.floor(vals.length * 0.95)] ?? 0.1);
  }, [data]);
  const level = (tt: number, salt: string) => {
    if (tt < 0) return 0.04;
    if (data) return Math.min(1, Math.max(0.04, Math.pow(rmsAt(data, tt) / ref, 0.75) * 0.9));
    const on = words.some((w) => tt >= w.start && tt <= w.end); // no voice file: words drive it, flat between words
    return on ? 0.3 + 0.6 * random(`${salt}${Math.round(tt * 20)}`) : 0.04;
  };
  const wave = Array.from({length: WAVE_BARS}, (_, i) => level(t - (WAVE_BARS - 1 - i) * WAVE_STEP, 'w'));
  const now = level(t, 'n');
  const mini = [0.55, 0.9, 1, 0.75, 0.5].map((k, i) => Math.min(1, Math.max(0.1, now * k * (0.8 + 0.4 * random(`m${i}${f >> 1}`)))));
  return {wave, mini};
};

export const Bars: React.FC<{levels: number[]; color: string; height: number; bar: number; gap: number}> = ({levels, color, height, bar, gap}) => (
  <div style={{display: 'flex', alignItems: 'center', gap, height}}>
    {levels.map((v, i) => (
      <div key={i} style={{width: bar, height: Math.max(bar, v * height), background: color, borderRadius: bar / 2}} />
    ))}
  </div>
);

type Props = {speaker: Speaker; theme: Theme; words: Word[]; voice?: string; visible: number};

// the voice file is decoded once (useAudioData) when there is one; without it the words drive the bars
const WithVoice: React.FC<Props & {voice: string}> = (p) => <Badge {...p} data={useAudioData(asset(p.voice))} />;
export const SpeakerBadge: React.FC<Props> = (p) => (p.voice ? <WithVoice {...p} voice={p.voice} /> : <Badge {...p} data={null} />);

const Badge: React.FC<Props & {data: AudioData | null}> = ({speaker, theme, words, data, visible}) => {
  const L = isLight(theme);
  const red = L ? theme.accent : theme.primary;
  const {wave, mini} = useVoice(data, words);
  if (visible <= 0) return null;
  return (
    <div style={{position: 'absolute', left: SPEAKER_LEFT, top: SPEAKER_TOP, display: 'flex', alignItems: 'center', gap: 24,
      opacity: visible, transform: `translateY(${interpolate(visible, [0, 1], [-16, 0])}px)`}}>
      <div style={{position: 'relative', width: CARD_W, height: CARD_H, borderRadius: 10, overflow: 'hidden', background: '#000', flexShrink: 0,
        boxShadow: L ? `0 0 0 5px #FFFFFF, 0 0 0 7px ${line(theme)}, 0 14px 36px rgba(17,20,24,0.22)` : `0 0 0 3px ${red}88, 0 14px 40px rgba(0,0,0,0.5)`}}>
        {speaker.photo ? (
          <Img src={asset(speaker.photo)} style={{width: '100%', height: '100%', objectFit: 'cover', objectPosition: speaker.focus ?? '50% 20%', display: 'block'}} />
        ) : null}
        <div style={{position: 'absolute', left: 0, right: 0, bottom: 0, padding: '28px 10px 10px',
          background: 'linear-gradient(180deg, rgba(0,0,0,0) 0%, rgba(0,0,0,0.75) 62%)', display: 'flex', alignItems: 'center', gap: 10}}>
          {speaker.name ? <span style={{fontFamily: BODY_FONT, fontWeight: 600, fontSize: 19, color: '#FFFFFF', whiteSpace: 'nowrap', overflow: 'hidden',
            textOverflow: 'ellipsis', flex: 1, minWidth: 0}}>{speaker.name}</span> : <span style={{flex: 1}} />}
          <Bars levels={mini} color={red} height={19} bar={3} gap={2} />
        </div>
      </div>
      <Bars levels={wave} color={red} height={67} bar={4} gap={3} />
    </div>
  );
};
