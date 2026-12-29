// The pour (owner, 29 Dec 2026): a month's pay as a soft rose liquid in a glass; each cost pours, slow and viscous, into
// its own glass tube with one big readable label; the tube then joins a rack and the next cost pours. The rack resolves
// into the final picture with what is left in the glass. Light, airy take on the house brand: white paper, glass, rose
// liquid with a thin Shortlist-red meniscus; brand red only for amounts and the closing line. Monthly figures only.
import React from 'react';
import {AbsoluteFill, Img, interpolate, staticFile, useCurrentFrame, useVideoConfig, Easing} from 'remotion';

export type PourCost = {k: string; a: number; d: string};
export type PourProps = {title: string; currency: string; total: number; totalLabel: string; costs: PourCost[];
  bottomLine: string; footnote: string; tab?: string};

const RED = '#C8001E', INK = '#121212', MUTED = '#5C6470', GLASS = '#D3D8DF';
const serif = '"Source Serif 4", Georgia, serif';
const sans = '"Source Sans 3", Arial, sans-serif';
export const POUR_FPS = 30;
const INTRO = 2.6, STEP = 2.7, OUTRO = 5;
export const pourSeconds = (p: PourProps) => INTRO + p.costs.length * STEP + OUTRO;
const f = (n: number) => Math.round(n).toLocaleString('en-US');
const cl = {extrapolateLeft: 'clamp' as const, extrapolateRight: 'clamp' as const};

// a glass tube with liquid filled to `fill` (0..1), a gently moving surface
const Tube: React.FC<{cx: number; top: number; w: number; h: number; fill: number; t: number; op?: number; id: string}> =
  ({cx, top, w, h, fill, t, op = 1, id}) => {
    const x = cx - w / 2, r = w / 2, lh = Math.max(0, (h - 10) * fill), ly = top + h - 5 - lh;
    const wave = (k: number) => Math.sin(t * 3.2 + k) * Math.min(5, w * 0.04) * (fill > 0 && fill < 1 ? 1 : 0.4);
    const surf = `M${x + 5},${ly + wave(0)} Q${cx},${ly - 9 + wave(1.5)} ${x + w - 5},${ly + wave(3)}`;
    return (
      <g opacity={op}>
        <clipPath id={`tc${id}`}><path d={`M${x + 5},${top} L${x + 5},${top + h - r} A${r - 5},${r - 5} 0 0 0 ${x + w - 5},${top + h - r} L${x + w - 5},${top} Z`} /></clipPath>
        <path d={`M${x},${top - 6} L${x},${top + h - r} A${r},${r} 0 0 0 ${x + w},${top + h - r} L${x + w},${top - 6}`}
          fill="#FBFCFD" stroke={GLASS} strokeWidth={4} />
        {lh > 0 && (
          <g clipPath={`url(#tc${id})`}>
            <path d={`${surf} L${x + w - 5},${top + h + 10} L${x + 5},${top + h + 10} Z`} fill="url(#rose)" />
            <path d={surf} fill="none" stroke={RED} strokeWidth={3} opacity={0.75} />
            <rect x={x + w * 0.22} y={ly + 8} width={w * 0.09} height={Math.max(0, lh - 26)} rx={4} fill="#fff" opacity={0.5} />
          </g>
        )}
        <rect x={x + w * 0.68} y={top + 10} width={w * 0.07} height={h - r - 20} rx={3} fill="#fff" opacity={0.9} />
        <rect x={x - 10} y={top - 12} width={w + 20} height={10} rx={5} fill="#fff" stroke={GLASS} strokeWidth={3} />
      </g>
    );
  };

export const PourReel: React.FC<PourProps> = (p) => {
  const fr = useCurrentFrame();
  const {fps} = useVideoConfig();
  const t = fr / fps;
  const n = p.costs.length;
  const cap = Math.max(...p.costs.map((c) => c.a)) * 1.1; // a tube holds a bit more than the biggest cost
  const kept = p.total - p.costs.reduce((s, c) => s + c.a, 0);

  // timing helpers
  const st = (i: number) => INTRO + i * STEP;
  const pourP = (i: number) => interpolate(t, [st(i) + 0.35, st(i) + 1.75], [0, 1], {...cl, easing: Easing.inOut(Easing.sin)});
  const moveP = (i: number) => interpolate(t, [st(i) + 2.05, st(i) + 2.65], [0, 1], {...cl, easing: Easing.inOut(Easing.cubic)});
  const inP = (i: number) => interpolate(t, [st(i), st(i) + 0.4], [0, 1], {...cl, easing: Easing.out(Easing.cubic)});
  const fin = interpolate(t, [st(n), st(n) + 1.2], [0, 1], {...cl, easing: Easing.inOut(Easing.cubic)});
  const poured = p.costs.reduce((s, c, i) => s + c.a * pourP(i), 0);
  const left = p.total - poured;
  const cur = Math.min(n - 1, Math.max(0, Math.floor((t - INTRO) / STEP)));
  const pouring = t >= INTRO && t < st(n) && pourP(cur) > 0 && pourP(cur) < 1;

  // geometry
  const gX = 380, gY = 380, gW = 320, gH = 400;                  // the glass (month's pay)
  const aCx = 540, aTop = 1010, aW = 150, aH = 380;              // the active tube
  const cols = Math.ceil(n / 2), rW = 116, rGap = 120, rH = 220;  // the rack: two rows
  const rX0 = (1080 - (cols * rW + (cols - 1) * rGap)) / 2;
  const rackCx = (i: number) => rX0 + (i % cols) * (rW + rGap) + rW / 2;
  const rackTop = (i: number) => (i < cols ? 890 : 1225);
  const intro = interpolate(t, [0.2, 1.4], [0, 1], {...cl, easing: Easing.out(Easing.cubic)});
  const glassFill = (left / p.total) * intro;
  const gLy = gY + gH - 8 - (gH - 16) * glassFill;
  const gWave = (k: number) => Math.sin(t * 2.4 + k) * (pouring ? 6 : 2.5);

  // the stream: a wobbling viscous rope from the glass tap down to the tube's surface, with drips
  const streamOn = pouring ? 1 : 0;
  const tubeLevel = aTop + aH - 5 - (aH - 10) * Math.min(1, (p.costs[cur].a * pourP(cur)) / cap);
  const sx = (y: number) => 540 + Math.sin(y / 38 - t * 5) * 5;
  const rope = Array.from({length: 24}, (_, k) => {
    const y = gY + gH + 30 + (k / 23) * (tubeLevel - (gY + gH + 30));
    return `${k ? 'L' : 'M'}${sx(y)},${y}`;
  }).join(' ');
  const drip = (t * 1.6) % 1;

  return (
    <AbsoluteFill style={{background: '#FFFFFF'}}>
      {p.tab && <Img src={staticFile(p.tab)} style={{position: 'absolute', top: 0, left: 70, height: 118}} />}
      <div style={{position: 'absolute', top: 150, width: '100%', textAlign: 'center', fontFamily: serif, fontWeight: 600,
        fontSize: 56, lineHeight: 1.15, color: INK, opacity: intro}}>
        {p.title.split('\n').map((l, i) => <div key={i}>{l}</div>)}
      </div>
      <svg width={1080} height={1920} style={{position: 'absolute', inset: 0}}>
        <defs>
          <linearGradient id="rose" x1="0" x2="1">
            <stop offset="0" stopColor="#F2A7B3" /><stop offset="0.45" stopColor="#F8C9D1" /><stop offset="1" stopColor="#EE95A4" />
          </linearGradient>
          <filter id="goo"><feGaussianBlur stdDeviation="6" /><feColorMatrix values="1 0 0 0 0 0 1 0 0 0 0 0 1 0 0 0 0 0 22 -9" /></filter>
          <clipPath id="glassIn"><rect x={gX + 6} y={gY} width={gW - 12} height={gH - 6} rx={40} /></clipPath>
        </defs>

        {/* the glass of pay */}
        <rect x={gX} y={gY - 10} width={gW} height={gH + 4} rx={46} fill="#FBFCFD" stroke={GLASS} strokeWidth={5} />
        <g clipPath="url(#glassIn)">
          <path d={`M${gX},${gLy + gWave(0)} Q${gX + gW / 2},${gLy - 14 + gWave(2)} ${gX + gW},${gLy + gWave(4)} L${gX + gW},${gY + gH} L${gX},${gY + gH} Z`} fill="url(#rose)" />
          <path d={`M${gX},${gLy + gWave(0)} Q${gX + gW / 2},${gLy - 14 + gWave(2)} ${gX + gW},${gLy + gWave(4)}`} fill="none" stroke={RED} strokeWidth={3.5} opacity={0.75} />
        </g>
        <rect x={gX + gW * 0.78} y={gY + 20} width={14} height={gH - 70} rx={7} fill="#fff" opacity={0.9} />
        <rect x={528} y={gY + gH - 6} width={24} height={30} rx={6} fill="#E9ECF0" stroke={GLASS} strokeWidth={3} />

        {/* stream */}
        <g filter="url(#goo)" opacity={streamOn}>
          <path d={rope} stroke="#EFA0AE" strokeWidth={26} fill="none" strokeLinecap="round" />
          <circle cx={sx(gY + gH + 60 + drip * 200)} cy={gY + gH + 60 + drip * 200} r={13} fill="#EFA0AE" />
          <ellipse cx={540} cy={tubeLevel} rx={44} ry={12} fill="#EFA0AE" />
        </g>

        {/* rack: finished tubes wait faded, then resolve */}
        {p.costs.map((c, i) => {
          const m = moveP(i);
          if (m <= 0) return null;
          const cx = interpolate(m, [0, 1], [aCx, rackCx(i)]), top = interpolate(m, [0, 1], [aTop, rackTop(i)]);
          const w = interpolate(m, [0, 1], [aW, rW]), h = interpolate(m, [0, 1], [aH, rH]);
          return <Tube key={i} id={`r${i}`} cx={cx} top={top} w={w} h={h} fill={c.a / cap} t={t + i} op={Math.max(interpolate(m, [0, 1], [1, 0]), fin)} />;
        })}
        {/* active tube */}
        {t >= INTRO && t < st(n) && moveP(cur) <= 0 && (
          <Tube id="a" cx={aCx + (1 - inP(cur)) * 600} top={aTop} w={aW} h={aH} fill={(p.costs[cur].a * pourP(cur)) / cap} t={t} />
        )}
      </svg>

      {/* glass reading, above the glass */}
      <div style={{position: 'absolute', top: gY - 92, width: '100%', textAlign: 'center', opacity: intro}}>
        <span style={{fontFamily: sans, fontWeight: 600, fontSize: 34, color: MUTED}}>{t < st(n) ? (t < INTRO ? 'a month  ' : 'left  ') : 'YOU KEEP  '}</span>
        <span style={{fontFamily: sans, fontWeight: 700, fontSize: 60, color: t < st(n) ? INK : RED}}>{p.currency} {f(left)}</span>
      </div>
      {/* one big readable label for the cost being poured */}
      {t >= INTRO && t < st(n) && (() => {
        const c = p.costs[cur], lt = t - st(cur);
        const op = interpolate(lt, [0.15, 0.5, 2.0, 2.4], [0, 1, 1, 0], cl);
        return (
          <div style={{position: 'absolute', top: 1440, width: '100%', textAlign: 'center', opacity: op, transform: `translateY(${(1 - op) * 18}px)`}}>
            <div style={{fontFamily: serif, fontWeight: 600, fontSize: 100, color: INK, lineHeight: 1}}>{c.k}</div>
            <div style={{fontFamily: sans, fontWeight: 700, fontSize: 88, color: RED, lineHeight: 1.15}}>{p.currency} {f(c.a)}</div>
            <div style={{fontFamily: sans, fontWeight: 600, fontSize: 36, color: MUTED}}>{c.d} · {Math.round((c.a / p.total) * 100)} fils of every dirham</div>
          </div>
        );
      })()}

      {/* final picture: labels under the rack, kept line, closing line */}
      {p.costs.map((c, i) => (
        <div key={i} style={{position: 'absolute', top: rackTop(i) + rH + 14, left: rackCx(i) - 110, width: 220, textAlign: 'center', opacity: fin}}>
          <div style={{fontFamily: sans, fontWeight: 700, fontSize: 38, color: RED, lineHeight: 1.05}}>{f(c.a)}</div>
          <div style={{fontFamily: sans, fontWeight: 600, fontSize: 28, color: INK, lineHeight: 1.1}}>{c.k}</div>
        </div>
      ))}
      <div style={{position: 'absolute', top: gY + gH + 40, width: '100%', textAlign: 'center', fontFamily: sans, fontWeight: 700,
        fontSize: 36, letterSpacing: 3, color: INK, opacity: fin}}>{Math.round((kept / p.total) * 100)} FILS OF EVERY DIRHAM</div>
      <div style={{position: 'absolute', top: 1610, width: '100%', textAlign: 'center', fontFamily: serif, fontWeight: 600, fontSize: 46,
        color: RED, padding: '0 80px', boxSizing: 'border-box', opacity: fin}}>{p.bottomLine}</div>
      <div style={{position: 'absolute', left: 70, right: 70, bottom: 70, fontFamily: sans, fontSize: 22, lineHeight: 1.4, color: MUTED,
        opacity: fin}}>{p.footnote}</div>
    </AbsoluteFill>
  );
};
