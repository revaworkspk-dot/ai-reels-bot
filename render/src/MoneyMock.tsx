// Mockups (owner, 29 Dec 2026): "where your AED 40,000 a month goes", shown one cost at a time in a mesmerising,
// tactile way, resolving into one final picture. A = the pour (viscous red liquid into jars), B = the wax slice.
import React from 'react';
import {AbsoluteFill, Img, staticFile} from 'remotion';

const RED = '#C8001E', INK = '#121212', MUTED = '#5C6470';
const serif = '"Source Serif 4", Georgia, serif';
const sans = '"Source Sans 3", Arial, sans-serif';
export const MONTH = 40000;
export const COSTS = [
  {k: 'Rent', a: 10800, d: '2-bed flat in JLT'},
  {k: 'School fees', a: 4200, d: 'one child'},
  {k: 'Car', a: 3500, d: 'loan, fuel, insurance, Salik'},
  {k: 'Food', a: 3500, d: 'groceries and eating out'},
  {k: 'Bills', a: 1500, d: 'DEWA, internet, phones'},
  {k: 'Health cover', a: 750, d: 'spouse and child'},
  {k: 'Housing fee', a: 540, d: '5% of rent, on the DEWA bill'},
  {k: 'Everything else', a: 4200, d: 'clothes, travel, fun'},
];
const KEPT = MONTH - COSTS.reduce((s, c) => s + c.a, 0);
const f = (n: number) => n.toLocaleString('en-US');

const Head: React.FC = () => (
  <>
    <Img src={staticFile('brand/shortlist/tab.png')} style={{position: 'absolute', top: 0, left: 70, height: 118}} />
    <div style={{position: 'absolute', top: 150, width: '100%', textAlign: 'center', fontFamily: serif, fontWeight: 600,
      fontSize: 56, lineHeight: 1.15, color: INK}}>You earn AED 40,000 a month<br />in Dubai. Where does it go?</div>
  </>
);
const BigLabel: React.FC<{c: typeof COSTS[0]; top: number}> = ({c, top}) => (
  <div style={{position: 'absolute', top, width: '100%', textAlign: 'center'}}>
    <div style={{fontFamily: serif, fontWeight: 600, fontSize: 110, color: INK, lineHeight: 1}}>{c.k}</div>
    <div style={{fontFamily: sans, fontWeight: 700, fontSize: 96, color: RED, lineHeight: 1.15}}>AED {f(c.a)}</div>
    <div style={{fontFamily: sans, fontWeight: 600, fontSize: 38, color: MUTED}}>{c.d} · {Math.round((c.a / MONTH) * 100)} fils of every dirham</div>
  </div>
);
const Gloss: React.FC = () => (
  <defs>
    <linearGradient id="liq" x1="0" x2="1">
      <stop offset="0" stopColor="#8E0015" /><stop offset="0.35" stopColor="#D8102C" /><stop offset="0.55" stopColor="#FF5A6E" />
      <stop offset="0.7" stopColor="#C8001E" /><stop offset="1" stopColor="#7A0012" />
    </linearGradient>
    <linearGradient id="wax" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stopColor="#E8203A" /><stop offset="0.5" stopColor="#C8001E" /><stop offset="1" stopColor="#860014" />
    </linearGradient>
    <filter id="goo"><feGaussianBlur stdDeviation="9" /><feColorMatrix values="1 0 0 0 0 0 1 0 0 0 0 0 1 0 0 0 0 0 26 -11" /></filter>
    <filter id="soft"><feDropShadow dx="0" dy="14" stdDeviation="14" floodOpacity="0.18" /></filter>
  </defs>
);

// A: the pour, mid-step (rent pouring)
export const PourStep: React.FC = () => {
  const level = 0.73; // after rent starts
  return (
    <AbsoluteFill style={{background: '#fff'}}>
      <Head />
      <svg width={1080} height={1920} style={{position: 'absolute', inset: 0}}>
        <Gloss />
        {/* glass */}
        <g filter="url(#soft)">
          <rect x={340} y={340} width={400} height={420} rx={46} fill="#F6F7F9" stroke="#C9CED6" strokeWidth={5} />
        </g>
        <rect x={348} y={340 + 420 * (1 - level)} width={384} height={420 * level - 8} rx={40} fill="url(#liq)" />
        <text x={540} y={560} textAnchor="middle" fontFamily={sans} fontWeight={700} fontSize={64} fill="#fff">AED 29,200</text>
        <text x={540} y={612} textAnchor="middle" fontFamily={sans} fontWeight={600} fontSize={30} fill="#FFE3E7">left this month</text>
        {/* viscous stream with drips */}
        <g filter="url(#goo)">
          <path d="M540,756 C528,820 552,880 536,960 C524,1020 548,1060 540,1110" stroke={RED} strokeWidth={46} fill="none" strokeLinecap="round" />
          <circle cx={548} cy={1000} r={30} fill={RED} /><circle cx={532} cy={900} r={26} fill={RED} />
          <ellipse cx={540} cy={1150} rx={150} ry={34} fill={RED} />
        </g>
        {/* jar */}
        <path d="M380,1110 L380,1250 Q380,1290 420,1290 L660,1290 Q700,1290 700,1250 L700,1110" fill="none" stroke="#C9CED6" strokeWidth={6} />
        <rect x={386} y={1150} width={308} height={134} rx={30} fill="url(#liq)" />
      </svg>
      <BigLabel c={COSTS[0]} top={1350} />
    </AbsoluteFill>
  );
};

// A: the final picture (all jars + what is left in the glass)
export const PourFinal: React.FC = () => {
  const n = COSTS.length, jw = 110, gap = 14, x0 = (1080 - (n * jw + (n - 1) * gap)) / 2, base = 1360, maxH = 420;
  return (
    <AbsoluteFill style={{background: '#fff'}}>
      <Head />
      <svg width={1080} height={1920} style={{position: 'absolute', inset: 0}}>
        <Gloss />
        <g filter="url(#soft)"><rect x={340} y={330} width={400} height={360} rx={46} fill="#F6F7F9" stroke="#C9CED6" strokeWidth={5} /></g>
        <rect x={348} y={330 + 360 * (1 - KEPT / MONTH)} width={384} height={360 * (KEPT / MONTH) - 8} rx={40} fill={INK} />
        <text x={540} y={300 + 360} textAnchor="middle" fontFamily={sans} fontWeight={700} fontSize={70} fill="#fff">AED {f(KEPT)}</text>
        {COSTS.map((c, i) => {
          const h = Math.max(26, (c.a / COSTS[0].a) * maxH), x = x0 + i * (jw + gap);
          return (
            <g key={i}>
              <rect x={x} y={base - maxH - 10} width={jw} height={maxH + 10} rx={22} fill="#F6F7F9" stroke="#DADDE2" strokeWidth={3} />
              <rect x={x + 5} y={base - h} width={jw - 10} height={h - 5} rx={18} fill="url(#liq)" />
              <text x={x + jw / 2} y={base + 46} textAnchor="middle" fontFamily={sans} fontWeight={700} fontSize={30} fill={RED}>{f(c.a)}</text>
            </g>
          );
        })}
      </svg>
      <div style={{position: 'absolute', top: 700, width: '100%', textAlign: 'center', fontFamily: sans, fontWeight: 700,
        fontSize: 40, letterSpacing: 3, color: INK}}>YOU KEEP · {Math.round((KEPT / MONTH) * 100)} FILS OF EVERY DIRHAM</div>
      {COSTS.map((c, i) => {
        const x = (1080 - (COSTS.length * 110 + (COSTS.length - 1) * 14)) / 2 + i * 124 + 55;
        return <div key={i} style={{position: 'absolute', top: 1426, left: x - 70, width: 140, textAlign: 'center', fontFamily: sans,
          fontWeight: 600, fontSize: 24, lineHeight: 1.1, color: INK}}>{c.k}</div>;
      })}
      <div style={{position: 'absolute', top: 1540, width: '100%', textAlign: 'center', fontFamily: serif, fontWeight: 600,
        fontSize: 46, color: RED, padding: '0 80px', boxSizing: 'border-box'}}>Income tax took AED 0.<br />Rent took 27 fils of every dirham.</div>
      <div style={{position: 'absolute', left: 70, right: 70, bottom: 70, fontFamily: sans, fontSize: 22, color: MUTED}}>
        Example family budget, Dubai, a month. VAT is already inside bills, car and food. Sources: DLD, Dubai Municipality, FTA, KHDA.</div>
    </AbsoluteFill>
  );
};

// B: the wax slice, mid-step (a slice for school fees curls off the block)
export const WaxStep: React.FC = () => (
  <AbsoluteFill style={{background: '#fff'}}>
    <Head />
    <svg width={1080} height={1920} style={{position: 'absolute', inset: 0}}>
      <Gloss />
      {/* block (rent already gone) */}
      <g filter="url(#soft)">
        <path d="M300,520 L620,520 L700,470 L380,470 Z" fill="#F2405A" />
        <path d="M620,520 L700,470 L700,1120 L620,1170 Z" fill="#8A0016" />
        <rect x={300} y={520} width={320} height={650} fill="url(#wax)" />
      </g>
      {/* thin knife */}
      <path d="M250,612 L760,560 L770,572 L258,626 Z" fill="#D9DCE1" stroke="#9AA0A8" strokeWidth={2} />
      {/* the curling shaving */}
      <g filter="url(#soft)">
        <path d="M620,520 C760,480 880,540 880,640 C880,720 800,760 740,720 C700,690 720,640 760,650 L760,640 C700,630 680,700 730,738 C800,790 900,740 900,640 C900,520 770,450 620,470 Z"
          fill="url(#wax)" />
      </g>
      <text x={460} y={880} textAnchor="middle" fontFamily={sans} fontWeight={700} fontSize={56} fill="#fff">AED 25,000</text>
      <text x={460} y={926} textAnchor="middle" fontFamily={sans} fontWeight={600} fontSize={28} fill="#FFE3E7">left</text>
    </svg>
    <BigLabel c={COSTS[1]} top={1290} />
  </AbsoluteFill>
);

// B: the final picture (small block left + labelled shavings stacked by size)
const WAX = [...COSTS.filter((c) => c.a > 2000 && c.k !== 'Everything else'),
  {k: 'Bills, health, housing fee', a: 1500 + 750 + 540, d: ''}, COSTS[COSTS.length - 1]];
export const WaxFinal: React.FC = () => {
  let y = 400;
  return (
    <AbsoluteFill style={{background: '#fff'}}>
      <Head />
      <svg width={1080} height={1920} style={{position: 'absolute', inset: 0}}>
        <Gloss />
        <g filter="url(#soft)">
          <path d="M90,1090 L330,1090 L390,1050 L150,1050 Z" fill="#3A3D42" />
          <path d="M330,1090 L390,1050 L390,1310 L330,1350 Z" fill="#000" />
          <rect x={90} y={1090} width={240} height={260} fill={INK} />
        </g>
        <text x={210} y={1215} textAnchor="middle" fontFamily={sans} fontWeight={700} fontSize={44} fill="#fff">AED {f(KEPT)}</text>
        <text x={210} y={1258} textAnchor="middle" fontFamily={sans} fontWeight={600} fontSize={24} fill="#ccc">YOU KEEP</text>
        {WAX.map((c, i) => {
          const h = Math.max(22, (c.a / MONTH) * 1000); const top = y; y += h + 12;
          return (
            <g key={i} filter="url(#soft)">
              <path d={`M470,${top} L930,${top} Q960,${top + h / 2} 930,${top + h} L470,${top + h} Q450,${top + h / 2} 470,${top} Z`} fill="url(#wax)" />
            </g>
          );
        })}
      </svg>
      {(() => { let yy = 400; return WAX.map((c, i) => {
        const h = Math.max(22, (c.a / MONTH) * 1000); const top = yy; yy += h + 12;
        const big = h > 70;
        return <div key={i} style={{position: 'absolute', top: top + h / 2 - (big ? 34 : 15), left: big ? 495 : 960, width: big ? 420 : 110,
          fontFamily: sans, fontWeight: 700, fontSize: big ? 34 : 22, lineHeight: 1, color: big ? '#fff' : INK}}>
          {c.k}{big ? <div style={{fontSize: 30, fontWeight: 600}}>AED {f(c.a)}</div> : null}</div>;
      }); })()}
      <div style={{position: 'absolute', top: 1560, width: '100%', textAlign: 'center', fontFamily: serif, fontWeight: 600,
        fontSize: 46, color: RED, padding: '0 80px', boxSizing: 'border-box'}}>Income tax took AED 0.<br />Rent took 27 fils of every dirham.</div>
    </AbsoluteFill>
  );
};
