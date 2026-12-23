import React, {useMemo} from 'react';
import {AbsoluteFill, Audio, Sequence, interpolate, random, useCurrentFrame} from 'remotion';
import {DEFAULT_THEME, EDL, SfxCue} from './types';
import {asset, FPS} from './util';
import {Background} from './components/Background';
import {Finish} from './components/Finish';
import {ProgressBar} from './components/ProgressBar';
import {TransitionIn} from './components/TransitionIn';
import {ShotView} from './components/Shots';
import {Captions} from './components/Captions';
import {BODY_FONT, themeVars} from './components/Fonts';
import {isLight} from './light';
import {SeriesBadge} from './components/SeriesBadge';
import {Stickers} from './components/Stickers';
import {FlagPair} from './components/Flags';
import {LogoBadge} from './components/LogoBadge';
import {SpeakerBadge, SpeakerSafe, SPEAKER_SAFE_TOP} from './components/SpeakerBadge';
import {InterviewBackdrop, InterviewLayer} from './components/Interview';

const SFX_FILE: Record<SfxCue['type'], string> = {
  whoosh: 'sample/sfx/whoosh.wav', hit: 'sample/sfx/hit.wav', riser: 'sample/sfx/riser.wav',
  bass: 'sample/sfx/bass.wav', glitch: 'sample/sfx/glitch.wav', stinger: 'sample/sfx/hit.wav',
};
// Mix ceilings per effect type: voice > SFX > music.
const SFX_MAX: Record<SfxCue['type'], number> = {whoosh: 0.28, glitch: 0.3, riser: 0.45, hit: 0.7, bass: 0.85, stinger: 0.7};
const SFX_LEN: Record<SfxCue['type'], number> = {whoosh: 0.9, hit: 1.6, riser: 2.6, bass: 2.6, glitch: 0.7, stinger: 2.5};

// shots that are a paper or a page: the captions move to the bottom band over them (20 Dec checker)
const PAPER_SHOTS: string[] = ['document', 'screenshot', 'website'];

// The speaker badge (decision 282): off on the cover (it has its own design) and the brand end slate; fades in and out.
const SPEAKER_OFF: string[] = ['cover', 'outro', 'takeaway', 'interview'];

const speakerVisible = (edl: EDL, f: number) => {
  const t = f / FPS;
  const fade = 0.3;
  const offs = edl.shots.filter((s) => SPEAKER_OFF.includes(s.type));
  let v = 1;
  for (const s of offs) {
    if (t >= s.start && t < s.end) return 0;
    v = Math.min(v, t >= s.end ? Math.min(1, (t - s.end) / fade) : Math.min(1, (s.start - t) / fade));
  }
  return Math.max(0, v);
};

export const Reel: React.FC<EDL> = (edl) => {
  const f = useCurrentFrame();
  const theme = edl.theme ?? DEFAULT_THEME;

  const cues = useMemo(() => {
    const list: SfxCue[] = [...(edl.sfx ?? [])];
    if (edl.autoSfx !== false) {
      // Whoosh on roughly half the cuts (whip/zoom/glitch only, never two in a row) - texture, not noise.
      let last = -2;
      edl.shots.forEach((s, i) => {
        const t = s.transitionIn;
        if (s.start > 0 && t && t !== 'none' && t !== 'flash' && i - last >= 2) {
          list.push({at: Math.max(0, s.start - 0.12), type: t === 'glitch' ? 'glitch' : 'whoosh', volume: t === 'glitch' ? 0.3 : 0.26});
          last = i;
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
  const cuts = useMemo(() => edl.shots.map((s) => s.start).sort((x, y) => x - y), [edl.shots]);
  const hiddenCaptions = (tt: number) => edl.shots.some((s) => s.hideCaptions && tt >= s.start && tt < s.end);

  return (
    <AbsoluteFill style={{background: theme.bgBottom, ...themeVars(theme)}}>
      <SpeakerSafe.Provider value={edl.speaker ? SPEAKER_SAFE_TOP : 0}>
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
              {s.badge ? <LogoBadge badge={s.badge} theme={theme} side={edl.speaker ? 'right' : 'left'} top={edl.speaker ? (edl.series ? 150 : 56) : 64} /> : null}
              {s.flags ? (edl.speaker
                ? <FlagPair codes={s.flags.codes} still={s.flags.still} height={80} right={50} top={(edl.series ? 150 : 56) + (s.badge ? 140 : 0)} />
                : <FlagPair codes={s.flags.codes} still={s.flags.still} height={96} left={50} top={s.badge ? 196 : 64} />) : null}
              {/* Sources are credited in the caption only - never on screen (owner decision #73) - except a real
                  person's photo, which carries a small, quiet credit (owner, 20 Dec, decision 256). */}
              {s.credit ? (
                <div style={{position: 'absolute', top: 250, right: 44, maxWidth: 520, textAlign: 'right', fontFamily: BODY_FONT,
                  fontSize: 22, fontWeight: 500, letterSpacing: 0.3, color: isLight(theme) ? 'rgba(17,20,24,0.55)' : 'rgba(255,255,255,0.6)',
                  textShadow: isLight(theme) ? 'none' : '0 1px 3px rgba(0,0,0,0.7)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis'}}>
                  {s.credit}
                </div>
              ) : null}
            </Sequence>
          );
        })}
        {edl.interview ? <InterviewBackdrop edl={edl} cfg={edl.interview} /> : null}
        {edl.interview ? <InterviewLayer edl={edl} cfg={edl.interview} theme={theme} words={edl.words} voice={edl.voiceover?.src} /> : null}
        {edl.stickers ? <Stickers stickers={edl.stickers} theme={theme} /> : null}
        <Captions words={edl.words} theme={theme} hidden={hiddenCaptions} variant={edl.captionStyle ?? 'block'} cuts={cuts}
          shift={(tt) => (edl.shots.some((s) => PAPER_SHOTS.includes(s.type) && tt >= s.start && tt < s.end)
            ? ((edl.captionStyle ?? 'block') === 'lower' ? 110 : 200) : 0)} />
      </AbsoluteFill>
      </SpeakerSafe.Provider>
      {/* The cover draws its own series badge - don't show a second one on top of it; the end slate has none. */}
      {edl.series && !edl.shots.some((s) => (s.type === 'cover' || s.type === 'outro') && t >= s.start && t < s.end) ? <SeriesBadge text={edl.series} theme={theme}
        low={edl.shots.some((s) => s.type === 'video' && !!s.url && t >= s.start && t < s.end)} /> : null}
      {edl.speaker ? <SpeakerBadge speaker={edl.speaker} theme={theme} words={edl.words} voice={edl.voiceover?.src}
        visible={speakerVisible(edl, f)} /> : null}
      <Finish theme={theme} />
      <ProgressBar theme={theme} />

      {edl.voiceover ? <Audio src={asset(edl.voiceover.src)} volume={edl.voiceover.volume ?? 1} /> : null}
      {edl.music ? (
        <Audio src={asset(edl.music.src)} loop={edl.music.loop} volume={(fr) => {
          const v = edl.voiceover && speakingAt(fr) ? edl.music!.duckVolume ?? 0.12 : edl.music!.volume ?? 0.35;
          // the brand end slate has its own sound: the reel's music fades out under it
          const out = edl.shots.find((s) => s.type === 'outro');
          return out ? v * interpolate(fr / FPS, [out.start, out.start + 0.6], [1, 0], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'}) : v;
        }} />
      ) : null}
      {edl.shots.filter((s) => s.type === 'outro' && s.sound).map((s, i) => (
        <Sequence key={`outro${i}`} from={Math.round(s.start * FPS)}>
          <Audio src={asset(s.sound!)} volume={0.9} />
        </Sequence>
      ))}
      {cues.map((c, i) => {
        const from = Math.round(c.at * FPS);
        const base = Math.min(c.volume ?? 0.8, SFX_MAX[c.type]);
        return (
          <Sequence key={`sfx${i}`} from={from} durationInFrames={Math.round(SFX_LEN[c.type] * FPS)}>
            {/* Duck effects while the voice is speaking so Titan always wins. */}
            <Audio src={asset(c.src ?? edl.sfxFiles?.[c.type] ?? SFX_FILE[c.type])}
              volume={(fr) => base * (edl.voiceover && speakingAt(from + fr) ? 0.55 : 1)} />
          </Sequence>
        );
      })}
    </AbsoluteFill>
  );
};
