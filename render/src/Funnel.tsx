// Money funnel (owner, 29 Dec 2026): one income pours in at the top as a single stream and splits, step by step, into
// cost heads whose ribbons are as wide as their share; what reaches the bottom is what you keep. Shortlist house look
// ("the leader page"): white paper, ink stream with pen texture, red outflows, Source Serif 4 600 + Source Sans 3.
import React from 'react';
import {AbsoluteFill, Img, interpolate, spring, staticFile, useCurrentFrame, useVideoConfig, Easing} from 'remotion';

export type FunnelStep = {label: string; amount: number; after: string};
export type FunnelProps = {
  title: string;            // two lines, "\n" between
  currency: string;         // "AED"
  total: number;
  totalLabel: string;       // "AED 40,000 a month salary"
  steps: FunnelStep[];
  keptLine: string;         // "of every dirham"
  bottomLine: string;       // bold line under the funnel
  note?: string;            // small callout (e.g. VAT already inside prices)
  footnote: string[];
  tab?: string;             // brand tab picture
  red?: string; ink?: string;
};

export const FPS_F = 30;
const INTRO = 2.2, STEP = 2.1, OUTRO = 4.5;
export const funnelSeconds = (p: FunnelProps) => INTRO + p.steps.length * STEP + OUTRO;

const W = 1080;
const fmt = (n: number) => Math.round(n).toLocaleString('en-US');
const serif = '"Source Serif 4", Georgia, serif';
const sans = '"Source Sans 3", Arial, sans-serif';

// deterministic pen strokes inside the stream
const strokes = (() => {
  let s = 7; const r = () => ((s = (s * 9301 + 49297) % 233280) / 233280);
  return Array.from({length: 1700}, () => ({x: r() * W, y: r() * 1500 + 380, l: 10 + r() * 26, a: -0.25 + r() * 0.5}));
})();

export const Funnel: React.FC<FunnelProps> = (p) => {
  const f = useCurrentFrame();
  const {fps} = useVideoConfig();
  const t = f / fps;
  const red = p.red ?? '#C8001E', ink = p.ink ?? '#121212';
  const n = p.steps.length;

  // geometry
  const topY = 410, neckY = 570, trunkX = 290, maxTrunk = 420;
  const rowGap = Math.min(104, 840 / n);
  const rowY = (i: number) => neckY + 40 + i * rowGap;
  const endY = rowY(n - 1) + rowGap * 1.05;
  const wOf = (rem: number) => (rem / p.total) * maxTrunk;
  const rem: number[] = [p.total];
  p.steps.forEach((s, i) => rem.push(rem[i] - s.amount));
  const kept = rem[n];

  // timing
  const intro = interpolate(t, [0.3, INTRO], [0, 1], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: Easing.out(Easing.cubic)});
  const stepP = (i: number) => interpolate(t, [INTRO + i * STEP, INTRO + i * STEP + STEP * 0.8], [0, 1],
    {extrapolateLeft: 'clamp', extrapolateRight: 'clamp', easing: Easing.inOut(Easing.cubic)});
  const outro = interpolate(t, [INTRO + n * STEP, INTRO + n * STEP + 1.2], [0, 1], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'});
  const done = Array.from({length: n}, (_, i) => stepP(i));
  const shown = p.steps.reduce((a, s, i) => a + s.amount * done[i], 0);
  const live = p.total - shown;

  // stream outline: top bowl -> neck -> trunk that narrows at each row as the step completes
  const trunkPath = () => {
    const pts: [number, number][] = [];
    pts.push([trunkX + wOf(p.total), neckY]);
    for (let i = 0; i < n; i++) {
      const w = wOf(rem[i] - p.steps[i].amount * done[i]);
      pts.push([trunkX + wOf(rem[i]), rowY(i)]);
      pts.push([trunkX + w, rowY(i) + 2]);
    }
    pts.push([trunkX + wOf(rem[n - 1] - p.steps[n - 1].amount * done[n - 1]), endY]);
    const right = pts.map(([x, yy]) => `L${x},${yy}`).join(' ');
    return `M${trunkX},${neckY} ${right} L${trunkX},${endY} Z`;
  };
  const reveal = interpolate(t, [INTRO * 0.6, INTRO + n * STEP], [neckY, endY + 10], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'});

  // red ribbon from the trunk's right edge at row i to the label point on the right
  const ribbon = (i: number) => {
    const w = wOf(p.steps[i].amount);
    const x0 = trunkX + wOf(rem[i + 1]), y0 = rowY(i) - 2;
    const x1 = 660, y1 = rowY(i) + rowGap * 0.42;
    const c = (x1 - x0) * 0.55;
    return `M${x0},${y0} C${x0 + c},${y0} ${x1 - c},${y1} ${x1},${y1} L${x1},${y1 + Math.max(3, w)} C${x1 - c},${y1 + Math.max(3, w)} ${x0 + c},${y0 + w} ${x0 + w * 0},${y0 + w} Z`;
  };

  const head = spring({frame: f, fps, config: {damping: 200}, durationInFrames: 20});
  const lines = p.title.split('\n');

  return (
    <AbsoluteFill style={{background: '#FFFFFF'}}>
      {p.tab && <Img src={staticFile(p.tab)} style={{position: 'absolute', top: 0, left: 70, height: 118}} />}
      <div style={{position: 'absolute', top: 140, width: '100%', textAlign: 'center', opacity: head,
        transform: `translateY(${(1 - head) * 20}px)`}}>
        {lines.map((l, i) => <div key={i} style={{fontFamily: serif, fontWeight: 600, fontSize: 58, lineHeight: 1.15, color: ink}}>{l}</div>)}
      </div>
      <div style={{position: 'absolute', top: topY - 66, width: '100%', textAlign: 'center', fontFamily: sans, fontWeight: 600,
        fontSize: 44, color: ink, opacity: intro}}>{p.totalLabel}</div>

      <svg width={W} height={1920} style={{position: 'absolute', inset: 0}}>
        <defs>
          <clipPath id="bowl">
            <path d={`M90,${topY} L990,${topY} C990,${topY + 90} ${trunkX + maxTrunk + 40},${neckY - 70} ${trunkX + maxTrunk},${neckY}
              L${trunkX},${neckY} C${trunkX - 60},${neckY - 70} 90,${topY + 90} 90,${topY} Z`} />
          </clipPath>
          <clipPath id="trunk"><path d={trunkPath()} /></clipPath>
          <clipPath id="down"><rect x={0} y={0} width={W} height={reveal} /></clipPath>
          <clipPath id="introClip"><rect x={0} y={0} width={W} height={topY + (neckY - topY + 4) * intro} /></clipPath>
        </defs>
        {/* top bar + bowl */}
        <rect x={90 + (1 - intro) * 450} y={topY - 8} width={900 * intro} height={9} fill={ink} />
        <g clipPath="url(#introClip)">
          <g clipPath="url(#bowl)">
            <rect x={0} y={topY} width={W} height={neckY - topY} fill="#E4E7EB" />
            {strokes.filter((s) => s.y < neckY + 10).map((s, k) => (
              <line key={k} x1={s.x} y1={s.y} x2={s.x + Math.sin(s.a) * s.l} y2={s.y + s.l} stroke="#7A828C" strokeWidth={2} opacity={0.6} />
            ))}
          </g>
        </g>
        {/* trunk */}
        <g clipPath="url(#down)">
          <g clipPath="url(#trunk)">
            <rect x={0} y={neckY} width={W} height={endY - neckY} fill="#E4E7EB" />
            {strokes.map((s, k) => (
              <line key={k} x1={s.x * 0.4 + trunkX - 20} y1={s.y + 260} x2={s.x * 0.4 + trunkX - 20 + Math.sin(s.a) * 4} y2={s.y + 260 + s.l}
                stroke="#7A828C" strokeWidth={2} opacity={0.6} />
            ))}
          </g>
          <rect x={trunkX} y={neckY - 4} width={wOf(p.total) + 8} height={7} fill={ink} />
        </g>
        {/* rows: dividers + ribbons */}
        {p.steps.map((s, i) => {
          const d = done[i];
          if (d <= 0) return null;
          return (
            <g key={i}>
              <rect x={trunkX} y={rowY(i) - 3} width={(wOf(rem[i + 1]) + 6) * Math.min(1, d * 1.6)} height={6} fill={ink} />
              <clipPath id={`rib${i}`}><rect x={0} y={0} width={trunkX + wOf(rem[i + 1]) + (700 - trunkX) * d} height={1920} /></clipPath>
              <path d={ribbon(i)} fill={red} opacity={0.22} clipPath={`url(#rib${i})`} />
              <path d={ribbon(i)} fill="none" stroke={red} strokeWidth={2} opacity={0.6} clipPath={`url(#rib${i})`} />
              <rect x={660} y={rowY(i) + rowGap * 0.42 - 4} width={60 * d} height={8} fill={red} />
            </g>
          );
        })}
        {/* end bar */}
        <rect x={trunkX} y={endY - 4} width={(wOf(kept) + 6) * outro} height={8} fill={ink} />
      </svg>

      {/* left: what is left after each step */}
      {p.steps.map((s, i) => {
        const d = done[i];
        return (
          <div key={`l${i}`} style={{position: 'absolute', right: W - trunkX + 22, top: rowY(i) - 38, textAlign: 'right',
            opacity: interpolate(d, [0.55, 1], [0, 1], {extrapolateLeft: 'clamp'})}}>
            <div style={{fontFamily: sans, fontWeight: 700, fontSize: 38, color: ink, lineHeight: 1}}>{fmt(rem[i + 1])}</div>
            <div style={{fontFamily: sans, fontSize: 22, color: '#5C6470'}}>{s.after}</div>
          </div>
        );
      })}
      {/* right: the cost heads */}
      {p.steps.map((s, i) => {
        const d = done[i];
        const fils = Math.round((s.amount / p.total) * 100);
        return (
          <div key={`r${i}`} style={{position: 'absolute', left: 660, top: rowY(i) + rowGap * 0.42 + 8,
            opacity: interpolate(d, [0.35, 0.8], [0, 1], {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'})}}>
            <div style={{fontFamily: sans, fontWeight: 700, fontSize: 38, color: red, lineHeight: 1}}>
              −{p.currency} {fmt(s.amount * Math.min(1, d * 1.25))}
              <span style={{fontSize: 22, color: '#5C6470', fontWeight: 600}}>  {fils} fils</span>
            </div>
            <div style={{fontFamily: sans, fontSize: 23, color: ink}}>{s.label}</div>
          </div>
        );
      })}

      {/* live counter, then the kept figure */}
      <div style={{position: 'absolute', left: 30, top: endY - 36, width: trunkX - 54, textAlign: 'right'}}>
        <div style={{fontFamily: serif, fontWeight: 600, fontSize: 60, color: ink, lineHeight: 1}}>{fmt(live)}</div>
        <div style={{fontFamily: sans, fontWeight: 600, fontSize: 22, color: ink, letterSpacing: 2, opacity: outro}}>YOU KEPT</div>
      </div>
      <div style={{position: 'absolute', left: trunkX, top: endY + 26, fontFamily: sans, fontWeight: 700,
        fontSize: 34, color: ink, opacity: outro}}>{Math.round((kept / p.total) * 100)} fils {p.keptLine}</div>
      <div style={{position: 'absolute', top: endY + 92, width: '100%', textAlign: 'center', fontFamily: serif, fontWeight: 600,
        fontSize: 38, color: red, opacity: outro, padding: '0 70px', boxSizing: 'border-box'}}>{p.bottomLine}</div>
      {p.note && <div style={{position: 'absolute', top: endY + 205, width: '100%', textAlign: 'center', fontFamily: sans,
        fontSize: 26, color: ink, opacity: outro}}>{p.note}</div>}
      <div style={{position: 'absolute', left: 60, right: 60, bottom: 70, fontFamily: sans, fontSize: 21, lineHeight: 1.4,
        color: '#5C6470', opacity: outro}}>
        {p.footnote.map((l, i) => <div key={i}>{l}</div>)}
      </div>
    </AbsoluteFill>
  );
};
