// Designed graphics drawn in code (no image credits): checklist, steps, comparison, document.
// Colours and fonts come from the channel theme, so they match the reel's look.
import React from 'react';
import {AbsoluteFill, Easing, interpolate, spring, useCurrentFrame, useVideoConfig} from 'remotion';
import type {Shot, Theme} from '../types';
import {BODY_FONT, DISPLAY_FONT} from './Fonts';
import {card, ink, isLight, line, muted, paper, softShadow, textOn} from '../light';

type P = {shot: Shot; theme: Theme; dur: number};
const clamp = {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'} as const;
// frame within the graphic: a continued half (shot.offset) picks up where the first half stopped
const useF = (shot?: Shot): number => {
  const f = useCurrentFrame();
  const {fps} = useVideoConfig();
  return f + Math.round((shot?.offset ?? 0) * fps);
};

const Head: React.FC<{kicker?: string; title?: string; theme: Theme; shot?: Shot}> = ({kicker, title, theme, shot}) => {
  const L = isLight(theme);
  const f = useF(shot);
  const {fps} = useVideoConfig();
  const p = spring({frame: f, fps, config: {damping: 16}});
  return (
    <div style={{opacity: p, transform: `translateY(${(1 - p) * 30}px)`}}>
      {kicker ? <div style={{font: `700 30px ${BODY_FONT}`, letterSpacing: 8, color: L ? theme.primary : theme.accent, textTransform: 'uppercase'}}>{kicker}</div> : null}
      {title ? <div style={{font: theme.headFont === 'body' ? `800 84px ${BODY_FONT}` : `700 92px ${DISPLAY_FONT}`, letterSpacing: theme.headFont === 'body' ? -2 : undefined,
        lineHeight: 1.02, color: L ? ink(theme) : theme.secondary, margin: '22px 0 40px', textWrap: 'balance'} as React.CSSProperties}>{title}</div> : null}
      <div style={{width: 140 * p, height: 4, background: L ? theme.primary : theme.accent, marginBottom: 60}} />
    </div>
  );
};

const ICONS: Record<string, string> = {
  doc: 'M6 2.5h12a2 2 0 0 1 2 2v15a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-15a2 2 0 0 1 2-2zM8 8h8M8 12h8M8 16h4',
  building: 'M3 21h18M5 21V7l7-4 7 4v14M9 10h2M13 10h2M9 14h2M13 14h2M10 21v-4h4v4',
  card: 'M4.5 5h15a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2h-15a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2zM2.5 9.5h19M6 15h4',
  money: 'M5 6c0-1.4 3.1-2.6 7-2.6s7 1.2 7 2.6-3.1 2.6-7 2.6S5 7.4 5 6zM5 6v12c0 1.4 3.1 2.6 7 2.6s7-1.2 7-2.6V6M5 12c0 1.4 3.1 2.6 7 2.6s7-1.2 7-2.6',
  people: 'M9 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM3 20c0-3.3 2.7-6 6-6s6 2.7 6 6M17 11a2.5 2.5 0 1 0 0-5M18 14c2 .5 3.5 2.6 3.5 5',
  clock: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7v5l3 2',
  shield: 'M12 3l7 3v6c0 4.4-3 7.7-7 9-4-1.3-7-4.6-7-9V6z',
  check: 'M4 12.5l5 5L20 6.5',
};
// a word in the item picks its icon; anything else gets a neutral check
const iconFor = (t: string) => {
  const s = t.toLowerCase();
  if (/licen|permit|approv|certif|document|paper|contract|visa/.test(s)) return ICONS.doc;
  if (/premis|office|address|building|lease|space|warehouse/.test(s)) return ICONS.building;
  if (/bank|account|card|payment/.test(s)) return ICONS.card;
  if (/capital|money|fund|fee|dirham|cash|tax|profit|revenue/.test(s)) return ICONS.money;
  if (/staff|people|employ|director|shareholder|partner|team/.test(s)) return ICONS.people;
  if (/day|week|month|year|time|deadline/.test(s)) return ICONS.clock;
  if (/insur|compliance|audit|kyc|aml|regulat/.test(s)) return ICONS.shield;
  return ICONS.check;
};
const Icon: React.FC<{d: string; size?: number}> = ({d, size = 84}) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.6} strokeLinecap="round" strokeLinejoin="round" style={{flex: 'none'}}>
    <path d={d} />
  </svg>
);

/** Items tick in one by one, each on the word that names it (shot.reveal = seconds from the shot start). */
export const ChecklistShot: React.FC<P> = ({shot, theme}) => {
  const f = useF(shot);
  const {fps} = useVideoConfig();
  const items = shot.items ?? [];
  return (
    // centred in the frame above the captions (owner, 11 Dec: the checker saw the bottom 40% blank)
    <AbsoluteFill style={{padding: '160px 90px 420px', justifyContent: 'center'}}>
      <Head kicker={shot.kicker} title={shot.title} theme={theme} shot={shot} />
      {items.map((it, k) => {
        const at = (shot.reveal?.[k] ?? 0.5 + k * 0.6) * fps;
        const p = spring({frame: f - at, fps, config: {damping: 14, stiffness: 160}});
        const on = f >= at;
        return (
          <div key={k} style={{display: 'flex', alignItems: 'center', gap: 34, padding: '28px 34px', marginBottom: 24, borderRadius: isLight(theme) ? 6 : 22,
            font: `600 ${items.length > 4 ? 44 : 50}px ${BODY_FONT}`,
            ...(isLight(theme)
              ? {background: card(theme), color: on ? ink(theme) : muted(theme), opacity: on ? 1 : 0.45,
                 border: 'none', borderLeft: `8px solid ${on ? theme.primary : line(theme)}`, boxShadow: 'none'}
              : {background: on ? theme.primary : '#ffffff10', color: on ? theme.bgBottom ?? '#22345E' : `${theme.secondary}66`,
                 border: `2px solid ${on ? theme.primary : theme.primary + '44'}`, boxShadow: on ? '0 20px 50px #0006' : 'none'}),
            transform: `scale(${on ? 0.96 + 0.04 * p : 0.97})`}}>
            {iconFor(it) !== ICONS.check ? <Icon d={iconFor(it)} /> : null /* the tick at the end is enough: never two ticks */}
            <span style={{flex: 1}}>{it}</span>
            <span style={{opacity: p, transform: `scale(${p})`, display: 'flex'}}><Icon d={ICONS.check} size={60} /></span>
          </div>
        );
      })}
    </AbsoluteFill>
  );
};

/** Numbered steps; each lights up on its word, the connecting line fills as they do. */
export const StepsShot: React.FC<P> = ({shot, theme}) => {
  const f = useF(shot);
  const {fps} = useVideoConfig();
  const steps = shot.steps ?? [];
  const lit = steps.filter((_, k) => f >= (shot.reveal?.[k] ?? 0.5 + k * 0.8) * fps).length;
  return (
    <AbsoluteFill style={{padding: '230px 90px 0'}}>
      <Head kicker={shot.kicker} title={shot.title} theme={theme} shot={shot} />
      <div style={{position: 'relative'}}>
        <div style={{position: 'absolute', left: 58, top: 60, width: 6, height: Math.max(0, steps.length - 1) * 212, background: `${theme.primary}30`}} />
        <div style={{position: 'absolute', left: 58, top: 60, width: 6, height: Math.max(0, lit - 1) * 212, background: theme.primary}} />
        {steps.map((s, k) => {
          const at = (shot.reveal?.[k] ?? 0.5 + k * 0.8) * fps;
          const p = spring({frame: f - at, fps, config: {damping: 13}});
          const on = f >= at;
          return (
            <div key={k} style={{position: 'relative', display: 'flex', gap: 44, alignItems: 'flex-start', height: 212}}>
              <div style={{width: 122, height: 122, borderRadius: 61, flex: 'none', display: 'flex', alignItems: 'center', justifyContent: 'center',
                font: `900 56px ${BODY_FONT}`, background: on ? theme.primary : isLight(theme) ? paper(theme) : theme.bgBottom ?? '#22345E',
                color: on ? (isLight(theme) ? paper(theme) : theme.bgBottom ?? '#22345E') : theme.primary,
                border: `5px solid ${on ? theme.primary : theme.primary + '88'}`, transform: `scale(${on ? 0.9 + 0.1 * p : 0.9})`,
                boxShadow: on ? `0 0 0 10px ${theme.primary}33` : 'none'}}>{k + 1}</div>
              <div style={{opacity: on ? 0.4 + 0.6 * p : 0.4, paddingTop: 8}}>
                <div style={{font: theme.headFont === 'body' ? `800 56px ${BODY_FONT}` : `700 62px ${DISPLAY_FONT}`, color: textOn(theme), lineHeight: 1.05}}>{s.title}</div>
                {s.sub ? <div style={{font: `500 38px ${BODY_FONT}`, color: isLight(theme) ? muted(theme) : `${theme.primary}cc`, marginTop: 10}}>{s.sub}</div> : null}
              </div>
            </div>
          );
        })}
      </div>
    </AbsoluteFill>
  );
};

/** Two columns side by side; the recommended side (shot.pick) is filled. */
export const CompareShot: React.FC<P> = ({shot, theme}) => {
  const f = useF(shot);
  const {fps} = useVideoConfig();
  const cols = [shot.left, shot.right];
  return (
    <AbsoluteFill style={{padding: '230px 70px 0'}}>
      <Head kicker={shot.kicker} title={shot.title} theme={theme} shot={shot} />
      <div style={{display: 'flex', gap: 30, position: 'relative'}}>
        {cols.map((c, k) => {
          const p = spring({frame: f - 6 - k * 8, fps, config: {damping: 14}});
          const win = (shot.pick === 'left' && k === 0) || (shot.pick === 'right' && k === 1);
          return (
            <div key={k} style={{flex: 1, borderRadius: isLight(theme) ? 6 : 28, padding: '40px 34px', opacity: p, transform: `translateX(${(1 - p) * (k ? 80 : -80)}px)`,
              background: win ? theme.primary : isLight(theme) ? card(theme) : '#ffffff12',
              color: win ? (isLight(theme) ? paper(theme) : theme.bgBottom ?? '#22345E') : isLight(theme) ? ink(theme) : theme.secondary,
              border: isLight(theme) ? 'none' : `2px solid ${theme.primary}${win ? '' : '55'}`}}>
              <div style={{font: theme.headFont === 'body' ? `800 58px ${BODY_FONT}` : `700 66px ${DISPLAY_FONT}`, marginBottom: 26}}>{c?.title}</div>
              {(c?.rows ?? []).slice(0, 4).map((r, j) => {
                const q = interpolate(f, [16 + j * 6 + k * 3, 26 + j * 6 + k * 3], [0, 1], clamp);
                return <div key={j} style={{font: `600 36px ${BODY_FONT}`, padding: '20px 0', borderTop: `2px solid ${win ? (isLight(theme) ? '#ffffff44' : '#22345E33') : isLight(theme) ? line(theme) : theme.primary + '44'}`, opacity: q}}>{r}</div>;
              })}
            </div>
          );
        })}
        <div style={{position: 'absolute', left: '50%', top: isLight(theme) ? -58 : 64, transform: 'translateX(-50%)', width: 110, height: 110, borderRadius: 55,
          background: isLight(theme) ? paper(theme) : theme.bgBottom ?? '#22345E', border: `5px solid ${theme.primary}`, color: theme.primary,
          font: isLight(theme) ? `900 44px ${BODY_FONT}` : `700 50px ${DISPLAY_FONT}`,
          display: 'flex', alignItems: 'center', justifyContent: 'center'}}>vs</div>
      </div>
    </AbsoluteFill>
  );
};

/** A clean paper document (no fake text - grey lines) with an optional stamp that lands on its word. */
export const DocumentShot: React.FC<P> = ({shot, theme}) => {
  const f = useF(shot);
  const {fps} = useVideoConfig();
  const enter = spring({frame: f, fps, config: {damping: 15}});
  const at = (shot.reveal?.[0] ?? 1.0) * fps;
  const stamp = spring({frame: f - at, fps, config: {damping: 9, stiffness: 260}});
  const stampInk = '#2E8B57';
  const lines = [60, 100, 88, 94, 70, 0, 90, 80, 55];
  return (
    <AbsoluteFill style={{padding: '230px 90px 0'}}>
      <Head kicker={shot.kicker} title={shot.title} theme={theme} shot={shot} />
      <div style={{margin: '0 auto', width: 640, height: 760, background: '#FFF9EC', borderRadius: 10, padding: '64px 64px', position: 'relative',
        color: isLight(theme) ? ink(theme) : theme.bgBottom ?? '#22345E',
        boxShadow: isLight(theme) ? `0 0 0 2px ${line(theme)}, ${softShadow}` : `0 50px 120px #000a, 0 0 0 14px ${theme.primary}33`,
        transform: `translateY(${(1 - enter) * 500}px) rotate(${-3 + (1 - enter) * 8}deg)`}}>
        <div style={{font: `700 56px ${DISPLAY_FONT}`, textAlign: 'center', letterSpacing: 4, textTransform: 'uppercase'}}>{shot.docTitle ?? 'Document'}</div>
        {lines.map((w, k) => <div key={k} style={{height: w ? 16 : 30, width: `${w || 0}%`, margin: k === 0 ? '30px auto 44px' : '24px 0', background: w ? '#22345E40' : 'transparent', borderRadius: 8}} />)}
        {shot.stamp ? (
          <div style={{position: 'absolute', left: 50, top: 330, font: `900 68px ${BODY_FONT}`, color: stampInk, border: `8px solid ${stampInk}`, padding: '6px 24px',
            borderRadius: 14, transform: `rotate(-14deg) scale(${f < at ? 0 : 2.2 - 1.2 * stamp})`, opacity: f < at ? 0 : Math.min(1, stamp * 1.5) * 0.92,
            textTransform: 'uppercase'}}>{shot.stamp}</div>
        ) : null}
        {shot.seal ? (
          <div style={{position: 'absolute', right: 50, bottom: 50, width: 160, height: 160, borderRadius: 80, border: '8px double #B8913F', color: '#B8913F',
            font: `700 32px ${DISPLAY_FONT}`, display: 'flex', alignItems: 'center', justifyContent: 'center', textAlign: 'center', lineHeight: 1.05,
            transform: 'rotate(-12deg)', padding: 14}}>{shot.seal}</div>
        ) : null}
      </div>
    </AbsoluteFill>
  );
};
