import React, {useMemo} from 'react';
import {spring, useCurrentFrame, useVideoConfig} from 'remotion';
import {Theme, Word} from '../types';
import {CAPTION_Y} from '../util';
import {BODY_FONT} from './Fonts';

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

export const Captions: React.FC<{words: Word[]; theme: Theme; hidden: (t: number) => boolean}> = ({words, theme, hidden}) => {
  const f = useCurrentFrame();
  const {fps} = useVideoConfig();
  const t = f / fps;
  const chunks = useMemo(() => chunkWords(words), [words]);
  const idx = chunks.findIndex((c, i) => t >= c.start && t < (chunks[i + 1]?.start ?? c.end + 0.6) && t < c.end + 0.6);
  if (idx < 0 || hidden(t)) return null;
  const c = chunks[idx];
  const cf = f - Math.round(c.start * fps);
  const pop = spring({frame: cf, fps, config: {damping: 10, stiffness: 260}});
  return (
    <div style={{position: 'absolute', left: 60, right: 60, top: CAPTION_Y, display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: '0 48px',
      transform: `scale(${0.75 + pop * 0.25}) translateY(${(1 - pop) * 30}px)`}}>
      {c.words.map((w, i) => {
        const shown = t >= w.start - 0.03;
        const active = t >= w.start && t < w.end + 0.05;
        const wf = f - Math.round(w.start * fps);
        const wp = spring({frame: wf, fps, config: {damping: 9, stiffness: 300}});
        // Emphasis words: dark text on a toxic-lime block (hacker-terminal look).
        const color = w.emphasis ? theme.emphasisText : active ? theme.primary : 'white';
        return (
          <span key={i} style={{
            fontFamily: BODY_FONT, fontWeight: 900, fontSize: 96, lineHeight: 1.1, textTransform: 'uppercase',
            color, opacity: shown ? 1 : 0, display: 'inline-block',
            transform: `scale(${shown ? (active ? 1 + 0.06 * wp : 1) : 0.6}) rotate(${w.emphasis && active ? -3 : 0}deg)`,
            ...(w.emphasis
              ? {background: theme.accent, padding: '0 16px', borderRadius: 10, boxShadow: `0 0 30px ${theme.accent}aa, 0 8px 0 #031005`}
              : {WebkitTextStroke: '12px #031005', paintOrder: 'stroke fill',
                 textShadow: `0 6px 0 #031005, 0 0 28px ${active ? theme.primary : 'transparent'}`}),
          }}>{w.text.replace(/[,.;:]$/, '')}</span>
        );
      })}
    </div>
  );
};
