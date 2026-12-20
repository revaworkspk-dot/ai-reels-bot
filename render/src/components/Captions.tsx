import React, {useMemo} from 'react';
import {AbsoluteFill, spring, useCurrentFrame, useVideoConfig} from 'remotion';
import {Theme, Word} from '../types';
import {CAPTION_Y, LOWER_BAND_Y} from '../util';
import {BODY_FONT} from './Fonts';
import {ink, isLight, line, paper, softShadow, textOn} from '../light';

type Chunk = {words: Word[]; start: number; end: number};

/** Group words into 1-3 word chunks, breaking on punctuation and pauses. */
export const chunkWords = (words: Word[], max = 3): Chunk[] => {
  const chunks: Chunk[] = [];
  let cur: Word[] = [];
  const push = () => {
    if (cur.length) chunks.push({words: cur, start: cur[0].start, end: cur[cur.length - 1].end});
    cur = [];
  };
  words.forEach((w, i) => {
    cur.push(w);
    const next = words[i + 1];
    const punct = /[.,!?;:—]$/.test(w.text);
    const gap = next ? next.start - w.end > 0.25 : true;
    if (cur.length >= max || punct || gap) push();
  });
  push();
  return chunks;
};

type CaptionProps = {words: Word[]; theme: Theme; hidden: (t: number) => boolean; variant?: 'block' | 'pop' | 'lower'; cuts?: number[];
  shift?: (t: number) => number};

/** shift(t): pixels to move the captions down at time t - on document / page / screenshot shots the strip drops to the
 *  bottom band so it never sits on the row the voice is reading (20 Dec checker: "caption covers the title deed's
 *  'Owners and their shares' row", "sits on the certificate's signature"). */
export const Captions: React.FC<CaptionProps> = (props) => {
  const f = useCurrentFrame();
  const {fps} = useVideoConfig();
  const dy = props.shift ? props.shift(f / fps) : 0;
  return dy ? <AbsoluteFill style={{transform: `translateY(${dy}px)`}}><CaptionsAt {...props} /></AbsoluteFill> : <CaptionsAt {...props} />;
};

const CaptionsAt: React.FC<CaptionProps> = ({words, theme, hidden, variant = 'block', cuts = []}) => {
  const f = useCurrentFrame();
  const {fps} = useVideoConfig();
  const t = f / fps;
  const chunks = useMemo(() => chunkWords(words), [words]);
  // A chunk lingers up to 0.6s after its last word, but never across a cut: the next shot must not open on the
  // previous line's word (weekly digest: "captions lag behind the voice").
  const lingerEnd = (c: Chunk) => Math.min(c.end + 0.6, cuts.find((x) => x >= c.end - 0.02) ?? Infinity);
  const idx = chunks.findIndex((c, i) => t >= c.start && t < (chunks[i + 1]?.start ?? Infinity) && t < Math.max(c.end, lingerEnd(c)));
  if (idx < 0 || hidden(t)) return null;
  const c = chunks[idx];
  const cf = f - Math.round(c.start * fps);

  if (variant === 'pop') {
    // One big word at a time, centred - fast, punchy.
    const cur = [...c.words].reverse().find((w) => t >= w.start - 0.03) ?? c.words[0];
    const wf = f - Math.round(cur.start * fps);
    const p = spring({frame: wf, fps, config: {damping: 8, stiffness: 320}});
    return (
      <div style={{position: 'absolute', left: 0, right: 0, top: CAPTION_Y - 20, textAlign: 'center'}}>
        <span style={{display: 'inline-block', fontFamily: BODY_FONT, fontWeight: 900, fontSize: 150, textTransform: 'uppercase',
          transform: `scale(${0.6 + 0.4 * p}) rotate(${(1 - p) * -6}deg)`,
          ...(cur.emphasis
            ? {background: theme.accent, color: theme.emphasisText, padding: '0 22px', borderRadius: 14, boxShadow: `0 0 40px ${theme.accent}aa`}
            : isLight(theme) ? {color: ink(theme), background: paper(theme), padding: '0 22px', borderRadius: 14, boxShadow: softShadow}
            : {color: 'white', WebkitTextStroke: '14px #031005', paintOrder: 'stroke fill', textShadow: `0 8px 0 #031005, 0 0 36px ${theme.primary}`})}}>
          {cur.text.replace(/[,.;:!?]$/, '')}
        </span>
      </div>
    );
  }

  if (variant === 'lower' && isLight(theme)) {
    // Editorial strip (owner, 11 Dec): the phrase on one white strip, the spoken word in the accent colour, words still to
    // come in grey. It sits in a fixed band under the pictures and graphics (LOWER_BAND_Y), never floating in empty paper.
    return (
      <div style={{position: 'absolute', left: 50, right: 50, top: LOWER_BAND_Y, display: 'flex', justifyContent: 'center'}}>
        <div style={{display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: '0 18px', background: paper(theme), padding: '12px 34px 18px',
          borderRadius: 2, border: `2px solid ${line(theme)}`}}>
          {c.words.map((w, i) => {
            const active = t >= w.start && t < w.end + 0.05;
            const shown = t >= w.start - 0.03;
            return <span key={i} style={{fontFamily: BODY_FONT, fontWeight: 600, fontSize: 74, lineHeight: 1.15,
              color: active ? theme.accent : shown ? ink(theme) : '#A7ADB5'}}>{w.text}</span>;
          })}
        </div>
      </div>
    );
  }

  if (variant === 'lower') {
    // Sentence-case phrase, cleaner documentary look; active word gets a neon underline.
    return (
      <div style={{position: 'absolute', left: 80, right: 80, top: CAPTION_Y + 20, display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: '0 18px'}}>
        {c.words.map((w, i) => {
          const active = t >= w.start && t < w.end + 0.05;
          const shown = t >= w.start - 0.03;
          return (
            <span key={i} style={{position: 'relative', fontFamily: BODY_FONT, fontWeight: 800, fontSize: 78,
              opacity: shown ? 1 : 0.35, ...(isLight(theme)
                ? {color: w.emphasis ? theme.emphasisText : ink(theme), background: w.emphasis ? theme.accent : paper(theme), padding: '0 10px', borderRadius: 8}
                : {color: w.emphasis ? theme.accent : 'white', WebkitTextStroke: '10px #031005', paintOrder: 'stroke fill', textShadow: '0 5px 0 #031005'})}}>
              {w.text}
              <span style={{position: 'absolute', left: 0, right: 0, bottom: -4, height: 10, borderRadius: 5, background: theme.primary,
                boxShadow: `0 0 18px ${theme.primary}`, transform: `scaleX(${active ? 1 : 0})`, transformOrigin: 'left'}} />
            </span>
          );
        })}
      </div>
    );
  }

  const pop = spring({frame: cf, fps, config: {damping: 10, stiffness: 260}});
  return (
    <div style={{position: 'absolute', left: 60, right: 60, top: CAPTION_Y, display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: isLight(theme) ? '12px 18px' : '0 48px',
      transform: `scale(${0.75 + pop * 0.25}) translateY(${(1 - pop) * 30}px)`}}>
      {c.words.map((w, i) => {
        const shown = t >= w.start - 0.03;
        const active = t >= w.start && t < w.end + 0.05;
        const wf = f - Math.round(w.start * fps);
        const wp = spring({frame: wf, fps, config: {damping: 9, stiffness: 300}});
        // Emphasis words: dark text on a toxic-lime block (hacker-terminal look).
        const color = w.emphasis ? theme.emphasisText : active ? theme.primary : textOn(theme);
        return (
          <span key={i} style={{
            fontFamily: BODY_FONT, fontWeight: 900, fontSize: 96, lineHeight: 1.1, textTransform: 'uppercase',
            color, opacity: shown ? 1 : 0, display: 'inline-block',
            transform: `scale(${shown ? (active ? 1 + 0.06 * wp : 1) : 0.6}) rotate(${w.emphasis && active ? -3 : 0}deg)`,
            ...(w.emphasis && isLight(theme) ? {background: theme.accent, padding: '0 16px', borderRadius: 8}
              : isLight(theme) ? {background: paper(theme), padding: '0 16px', borderRadius: 8, boxShadow: softShadow}
              : w.emphasis
              ? {background: theme.accent, padding: '0 16px', borderRadius: 10, boxShadow: `0 0 30px ${theme.accent}aa, 0 8px 0 #031005`}
              : {WebkitTextStroke: '12px #031005', paintOrder: 'stroke fill',
                 textShadow: `0 6px 0 #031005, 0 0 28px ${active ? theme.primary : 'transparent'}`}),
          }}>{w.text.replace(/[,.;:]$/, '')}</span>
        );
      })}
    </div>
  );
};
