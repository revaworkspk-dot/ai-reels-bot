// Light looks: a web page or article shown bright and straight, with the line it is quoted for pulled out as a large
// quote card under it (owner, 11 Dec, decision 197: the page was small, dimmed grey, and the highlighted line could not
// be read on a phone). No grey wash, no tilt, a light browser bar; the highlight is a red underline box.
import React from 'react';
import {useSpeakerTop} from './SpeakerBadge';
import {AbsoluteFill, Easing, Img, interpolate, spring, useCurrentFrame, useVideoConfig} from 'remotion';
import type {Shot, Theme} from '../types';
import {asset, GRAPHIC_BOTTOM} from '../util';
import {BODY_FONT, DISPLAY_FONT} from './Fonts';
import {ink, line, muted, paper} from '../light';

const clamp = {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'} as const;
const W = 980;

export const LightPage: React.FC<{shot: Shot; dur: number; theme: Theme; bar: boolean}> = ({shot, dur, theme, bar}) => {
  const safeTop = useSpeakerTop(150); // below the speaker badge while it is on (decision 282)
  const f = useCurrentFrame();
  const {fps} = useVideoConfig();
  const enter = spring({frame: f, fps, config: {damping: 20}});
  const hl = shot.highlight;
  const pageH = W * (bar ? 0.75 : shot.aspect ?? 0.75);
  const quote = (shot.quote ?? '').trim().replace(/^["“”']+|["“”']+$/g, '');
  const viewH = Math.min(pageH, quote ? 620 : 1040,             // the part of the page on show (smaller below the speaker badge)
    safeTop > 150 ? GRAPHIC_BOTTOM - safeTop - (bar ? 54 : 0) - (quote ? 420 : 0) : 9999);
  // The page is enlarged until the highlighted line spans the window (captures often have an empty side column), and
  // the window shows the band of the page around that line (else the top). The quote card carries the words, so the
  // page then only pushes in gently instead of zooming.
  const k = hl ? Math.max(1, Math.min(1.8, 94 / Math.max(1, hl.w), (viewH * 0.45) / Math.max(1, (hl.h / 100) * pageH))) : 1;
  const cx = hl ? ((hl.x + hl.w / 2) / 100) * W : W / 2, cy = hl ? ((hl.y + hl.h / 2) / 100) * pageH : 0;
  const tx = Math.max(-(W * (k - 1)) / 2, Math.min((W * (k - 1)) / 2, (W / 2 - cx) * k));
  const at = (y: number) => (y - pageH / 2) * k + pageH / 2;  // where a page y lands after the enlargement
  const focusY = hl ? Math.max(at(0), Math.min(at(pageH) - viewH, at(cy) - viewH / 2)) : 0;
  const hlP = hl ? interpolate(f, [(hl.delay ?? 0.5) * fps, (hl.delay ?? 0.5) * fps + 12], [0, 1], {...clamp, easing: Easing.out(Easing.cubic)}) : 0;
  const push = interpolate(f, [0, Math.max(1, dur)], [1, 1.02], clamp);
  const origin = '50% 50%';
  const host = (shot.url || shot.source || '').replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/\/.*$/, '');
  const qSize = quote.length <= 60 ? 70 : quote.length <= 110 ? 58 : quote.length <= 170 ? 48 : 40;
  const blockH = (bar ? 54 : 0) + viewH + (quote ? 40 + 380 : 0);
  const top = safeTop + Math.max(0, (GRAPHIC_BOTTOM - safeTop - blockH) / 2);
  if (!shot.src) { // no page to show: the line alone, large, as a statement card
    return (
      <AbsoluteFill style={{padding: `${safeTop}px 60px ${1920 - GRAPHIC_BOTTOM}px`, justifyContent: safeTop > 150 ? 'flex-start' : 'center'}}>
        <div style={{background: paper(theme), borderTop: `10px solid ${theme.accent}`, borderBottom: `2px solid ${line(theme)}`, padding: '54px 50px 58px',
          opacity: enter, transform: `translateY(${(1 - enter) * 40}px)`}}>
          <div style={{font: `600 ${quote.length <= 60 ? 104 : quote.length <= 110 ? 86 : 68}px ${DISPLAY_FONT}`, lineHeight: 1.1, color: ink(theme), textWrap: 'balance'} as React.CSSProperties}>
            {quote.charAt(0).toUpperCase() + quote.slice(1)}</div>
        </div>
      </AbsoluteFill>
    );
  }
  return (
    <AbsoluteFill>
      <div style={{position: 'absolute', left: (1080 - W) / 2, top, width: W, opacity: enter, transform: `translateY(${(1 - enter) * 40}px)`}}>
        <div style={{border: `2px solid ${line(theme)}`, background: '#FFFFFF', overflow: 'hidden'}}>
          {bar ? (
            <div style={{height: 54, display: 'flex', alignItems: 'center', gap: 10, padding: '0 18px', background: '#F1F2F4', borderBottom: `2px solid ${line(theme)}`}}>
              {[0, 1, 2].map((k) => <div key={k} style={{width: 14, height: 14, borderRadius: 7, background: '#C9CDD3'}} />)}
              <div style={{flex: 1, marginLeft: 12, height: 34, borderRadius: 17, background: '#FFFFFF', border: `1px solid ${line(theme)}`, display: 'flex', alignItems: 'center',
                padding: '0 16px', font: `600 22px ${BODY_FONT}`, color: ink(theme)}}>{host}</div>
            </div>
          ) : null}
          <div style={{height: viewH, overflow: 'hidden', position: 'relative'}}>
            <div style={{position: 'absolute', left: 0, top: -focusY, width: W, height: pageH, transform: `scale(${push})`, transformOrigin: origin}}>
              <div style={{position: 'relative', width: W, height: pageH, transform: `translateX(${tx}px) scale(${k})`, transformOrigin: 'center center'}}>
                <Img src={asset(shot.src!)} style={{width: '100%', display: 'block'}} />
                {hl ? <div style={{position: 'absolute', left: `${hl.x - 0.6}%`, top: `${hl.y - 0.6}%`, width: `${(hl.w + 1.2) * hlP}%`, height: `${hl.h + 1.2}%`,
                  background: `${theme.accent}1F`, borderBottom: `4px solid ${theme.accent}`, boxSizing: 'border-box'}} /> : null}
              </div>
            </div>
          </div>
        </div>
        {quote ? (
          <div style={{marginTop: 40, background: paper(theme), borderTop: `8px solid ${theme.accent}`, borderBottom: `2px solid ${line(theme)}`, padding: '30px 36px 28px',
            opacity: interpolate(f, [8, 20], [0, 1], clamp)}}>
            <div style={{font: `600 ${qSize}px ${DISPLAY_FONT}`, lineHeight: 1.14, color: ink(theme), display: '-webkit-box', WebkitLineClamp: 5, WebkitBoxOrient: 'vertical',
              overflow: 'hidden', textWrap: 'balance'} as React.CSSProperties}>&ldquo;{quote}&rdquo;</div>
            {host ? <div style={{font: `700 26px ${BODY_FONT}`, letterSpacing: 4, textTransform: 'uppercase', color: muted(theme), marginTop: 18}}>{host}</div> : null}
          </div>
        ) : null}
      </div>
    </AbsoluteFill>
  );
};
