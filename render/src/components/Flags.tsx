import React from 'react';
import {Img, interpolate, spring, useCurrentFrame, useVideoConfig} from 'remotion';
import {asset} from '../util';

/** National flags as a clean overlay (owner, 22 Dec 2026, decision 281). Files: render/public/flags/<code>.svg, the official
 *  public-domain drawings from Wikimedia Commons, checked by eye. Respect rules (UAE flag law, Pakistan flag rules): the
 *  whole flag in its true colours and proportions - never cropped, stretched, waved, cut out, recoloured or tinted; nothing
 *  written or laid on it; two flags at the SAME height, side by side, in the order the line names the countries; a thin
 *  hairline so a white field stays visible on white paper. Never a background, pattern, frame or part of the logo. */
export const FLAG_CODES = ['ae', 'au', 'bd', 'bh', 'ca', 'cn', 'de', 'eg', 'gb', 'in', 'kw', 'my', 'om', 'pk', 'qa', 'sa', 'sg', 'tr', 'us'];

export const FlagPair: React.FC<{codes: string[]; height: number; top: number; left?: number; right?: number; still?: boolean; gap?: number}> = (
  {codes, height, top, left, right, still, gap}) => {
  const f = useCurrentFrame();
  const {fps} = useVideoConfig();
  const s = still ? 1 : spring({frame: f - 6, fps, config: {damping: 20}});
  const ok = codes.filter((c) => FLAG_CODES.includes(c)).slice(0, 2);
  if (!ok.length) return null;
  return (
    <div style={{position: 'absolute', top, ...(right !== undefined ? {right} : {left: left ?? 50}), display: 'flex', gap: gap ?? Math.round(height * 0.28), opacity: s,
      transform: `translateY(${interpolate(s, [0, 1], [-16, 0])}px)`}}>
      {ok.map((c) => (
        <Img key={c} src={asset(`flags/${c}.svg`)} style={{height, width: 'auto', display: 'block', objectFit: 'contain',
          boxShadow: '0 0 0 1.5px rgba(17,20,24,0.28), 0 8px 22px rgba(0,0,0,0.22)'}} />
      ))}
    </div>
  );
};
