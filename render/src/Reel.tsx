import React, {useMemo} from 'react';
import {AbsoluteFill, Audio, Sequence, random, useCurrentFrame} from 'remotion';
import {DEFAULT_THEME, EDL, SfxCue} from './types';
import {asset, FPS} from './util';
import {Background} from './components/Background';
import {Finish} from './components/Finish';
import {ProgressBar} from './components/ProgressBar';
import {SourceTag} from './components/SourceTag';
import {TransitionIn} from './components/TransitionIn';
import {ShotView} from './components/Shots';
import {Captions} from './components/Captions';
import {SeriesBadge} from './components/SeriesBadge';

const SFX_FILE: Record<SfxCue['type'], string> = {
  whoosh: 'sample/sfx/whoosh.wav', hit: 'sample/sfx/hit.wav', riser: 'sample/sfx/riser.wav',
  bass: 'sample/sfx/bass.wav', glitch: 'sample/sfx/glitch.wav',
};
const SFX_LEN: Record<SfxCue['type'], number> = {whoosh: 0.9, hit: 1.6, riser: 2.6, bass: 2.6, glitch: 0.7};

export const Reel: React.FC<EDL> = (edl) => {
  const f = useCurrentFrame();
  const theme = edl.theme ?? DEFAULT_THEME;

  const cues = useMemo(() => {
    const list: SfxCue[] = [...(edl.sfx ?? [])];
    if (edl.autoSfx !== false) {
      edl.shots.forEach((s) => {
        if (s.start > 0 && s.transitionIn && s.transitionIn !== 'none') {
          list.push({at: Math.max(0, s.start - 0.12), type: s.transitionIn === 'glitch' ? 'glitch' : 'whoosh', volume: 0.55});
        }
      });
    }
    return list;
  }, [edl]);

  // Camera shake on impacts.
  const t = f / FPS;
  const shakeCue = cues.find((c) => (c.type === 'hit' || c.type === 'bass') && t >= c.at && t < c.at + 0.3);
  const shakeAmt = shakeCue ? (1 - (t - shakeCue.at) / 0.3) * 14 : 0;
  const sx = (random(`sx${f}`) - 0.5) * 2 * shakeAmt;
  const sy = (random(`sy${f}`) - 0.5) * 2 * shakeAmt;

  const speakingAt = (fr: number) => {
    const tt = fr / FPS;
    return edl.words.some((w) => tt >= w.start - 0.15 && tt <= w.end + 0.25);
  };
  const hiddenCaptions = (tt: number) => edl.shots.some((s) => s.hideCaptions && tt >= s.start && tt < s.end);

  return (
    <AbsoluteFill style={{background: theme.bgBottom}}>
      <AbsoluteFill style={{transform: `translate(${sx}px, ${sy}px)`, filter: `contrast(1.06) saturate(1.15) brightness(${theme.brightness})`}}>
        <Background theme={theme} />
        {edl.shots.map((s, i) => {
          const from = Math.round(s.start * FPS);
          const dur = Math.max(1, Math.round(s.end * FPS) - from);
          return (
            <Sequence key={i} from={from} durationInFrames={dur} layout="absolute-fill">
              <TransitionIn type={s.transitionIn ?? 'none'}>
                <ShotView shot={s} dur={dur} theme={theme} style={edl.cutoutStyle ?? 'neon'} />
              </TransitionIn>
              {s.source ? <SourceTag label={s.source} theme={theme} /> : null}
            </Sequence>
          );
        })}
        <Captions words={edl.words} theme={theme} hidden={hiddenCaptions} variant={edl.captionStyle ?? 'block'} />
      </AbsoluteFill>
      {edl.series ? <SeriesBadge text={edl.series} theme={theme} /> : null}
      <Finish />
      <ProgressBar theme={theme} />

      {edl.voiceover ? <Audio src={asset(edl.voiceover.src)} volume={edl.voiceover.volume ?? 1} /> : null}
      {edl.music ? (
        <Audio src={asset(edl.music.src)} volume={(fr) => (edl.voiceover && speakingAt(fr) ? edl.music!.duckVolume ?? 0.12 : edl.music!.volume ?? 0.35)} />
      ) : null}
      {cues.map((c, i) => (
        <Sequence key={`sfx${i}`} from={Math.round(c.at * FPS)} durationInFrames={Math.round(SFX_LEN[c.type] * FPS)}>
          <Audio src={asset(edl.sfxFiles?.[c.type] ?? SFX_FILE[c.type])} volume={c.volume ?? 0.8} />
        </Sequence>
      ))}
    </AbsoluteFill>
  );
};
