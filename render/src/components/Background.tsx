import React from 'react';
import {AbsoluteFill, Img, useCurrentFrame} from 'remotion';
import {asset} from '../util';
import {Theme} from '../types';
import {card, isLight, paper} from '../light';

/** Squared "maths pad" paper behind the white graphics of a light look (owner, 11 Dec, decision 192; medium strength):
 *  fine lines every 27 px, a slightly darker one every fifth. Still (it never moves) and 2 px wide, so video
 *  compression does not make it shimmer. */
export const PaperGrid: React.FC<{theme: Theme}> = ({theme}) => {
  if (!isLight(theme)) return null;
  // A channel's own paper pattern (look.json theme.paperPattern) replaces the squared paper: Shortlist's money print
  // (guilloche, owner 22 Dec, decision 280). Still, never moving, so compression does not make it shimmer.
  if (theme.paperPattern) return <AbsoluteFill style={{backgroundColor: paper(theme)}}>
    <Img src={asset(theme.paperPattern)} style={{width: '100%', height: '100%', objectFit: 'cover', opacity: theme.paperPatternOpacity ?? 0.9}} />
  </AbsoluteFill>;
  const fine = '#D4DFEE', strong = '#C2D1E6';
  return <AbsoluteFill style={{backgroundColor: paper(theme), backgroundImage:
    `linear-gradient(${strong} 2px, transparent 2px), linear-gradient(90deg, ${strong} 2px, transparent 2px), linear-gradient(${fine} 2px, transparent 2px), linear-gradient(90deg, ${fine} 2px, transparent 2px)`,
    backgroundSize: '135px 135px, 135px 135px, 27px 27px, 27px 27px'}} />;
};

/** Animated neon perspective grid + drifting glow orbs. Sits behind every shot. */
export const Background: React.FC<{theme: Theme}> = ({theme}) => {
  const f = useCurrentFrame();
  if (isLight(theme)) return <PaperGrid theme={theme} />; // one paper behind every shot (decision 197)
  return (
    <AbsoluteFill style={{background: `radial-gradient(ellipse at 50% 30%, ${theme.bgTop} 0%, ${theme.bgBottom} 75%)`, overflow: 'hidden'}}>
      {theme.background === 'soft' ? null : <div
        style={{
          position: 'absolute', left: -1080, right: -1080, top: 1050, height: 1600,
          transform: 'perspective(700px) rotateX(62deg)', transformOrigin: 'top center',
          backgroundImage: `linear-gradient(${theme.primary}66 2px, transparent 2px), linear-gradient(90deg, ${theme.primary}66 2px, transparent 2px)`,
          backgroundSize: '90px 90px',
          backgroundPosition: `0px ${(f * 3) % 90}px`,
          maskImage: 'linear-gradient(to bottom, rgba(0,0,0,0.9), transparent 85%)',
          WebkitMaskImage: 'linear-gradient(to bottom, rgba(0,0,0,0.9), transparent 85%)',
        }}
      />}
      {[0, 1, 2].map((i) => {
        const x = 540 + Math.sin(f / (70 + i * 25) + i * 2) * 380;
        const y = 600 + Math.cos(f / (90 + i * 20) + i) * 420;
        const c = i === 1 ? theme.secondary : theme.primary;
        return (
          <div key={i} style={{
            position: 'absolute', left: x - 350, top: y - 350, width: 700, height: 700, borderRadius: '50%',
            background: `radial-gradient(circle, ${c}${theme.background === 'soft' ? '1f' : '40'} 0%, transparent 65%)`, filter: 'blur(20px)',
          }} />
        );
      })}
    </AbsoluteFill>
  );
};
