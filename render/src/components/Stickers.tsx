import React from 'react';
import {Img, random, spring, useCurrentFrame, useVideoConfig} from 'remotion';
import {Sticker, Theme} from '../types';
import {asset} from '../util';
import {isLight} from '../light';

// Fallback positions for old EDLs; new EDLs carry x/y/size from the placement step.
const SLOTS = [{x: 790, y: 560, r: 8}, {x: 290, y: 700, r: -9}, {x: 760, y: 900, r: 5}];

/** Visual punchlines: paper cut-outs that pop in on a word, wobble on twos (stop-motion), then pop out. */
export const Stickers: React.FC<{stickers: Sticker[]; theme: Theme}> = ({stickers, theme}) => {
  const f = useCurrentFrame();
  const {fps} = useVideoConfig();
  const t = f / fps;
  return (
    <>
      {stickers.map((st, i) => {
        if (t < st.at || t > st.at + st.dur) return null;
        const lf = f - Math.round(st.at * fps);
        const outF = Math.round(st.dur * fps) - lf;
        const pop = spring({frame: lf, fps, config: {damping: 7, stiffness: 260}});
        const out = outF < 6 ? outF / 6 : 1;
        const step = Math.floor(lf / 2); // stop-motion: pose changes every 2 frames
        const wob = Math.sin(step * 0.9 + random(st.src) * 6) * 4;
        const bob = Math.sin(step * 0.6) * 8;
        const slot = SLOTS[(st.slot ?? i) % SLOTS.length];
        const s = st.x != null && st.y != null ? {x: st.x, y: st.y, r: st.r ?? slot.r} : slot;
        const size = st.size ?? 520;
        const bw = size < 400 ? 4 : 6;
        const border = [[bw, 0], [-bw, 0], [0, bw], [0, -bw], [bw - 1, bw - 1], [1 - bw, 1 - bw], [bw - 1, 1 - bw], [1 - bw, bw - 1]]
          .map(([x, y]) => `drop-shadow(${x}px ${y}px 0 #f4f1ea)`).join(' ');
        return (
          <div key={i} style={{position: 'absolute', left: s.x, top: s.y + bob, zIndex: 5,
            transform: `translate(-50%, -50%) rotate(${s.r + wob + (1 - pop) * -25}deg) scale(${(0.2 + 0.8 * pop) * out})`}}>
            {st.cut ? (
              <Img src={asset(st.src)} style={{width: size, height: size, objectFit: 'contain',
                filter: isLight(theme) ? `${border} drop-shadow(0 18px 26px rgba(17,20,24,.22))` : `${border} drop-shadow(12px 16px 0 rgba(0,0,0,.55)) drop-shadow(0 0 30px ${theme.primary}66)`}} />
            ) : (
              <div style={{background: '#f4f1ea', padding: '14px 14px 48px', boxShadow: '12px 16px 0 rgba(0,0,0,.55)'}}>
                <Img src={asset(st.src)} style={{width: 420, height: 420, objectFit: 'cover', display: 'block'}} />
              </div>
            )}
          </div>
        );
      })}
    </>
  );
};
