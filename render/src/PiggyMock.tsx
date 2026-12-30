// Piggy Check (owner, 29 Dec 2026): pay comes in as gold coins from its source into a piggy bank on a marble counter;
// the piggy spends on real-looking things (a key, an insurance card...) that slide or zoom past; at the end the piggy
// bloats and glows with stars if there are savings, or turns sad if not. Stills of the key moments first.
import React from 'react';
import {AbsoluteFill, Img, staticFile} from 'remotion';

const RED = '#C8001E', INK = '#121212', MUTED = '#5C6470';
const serif = '"Source Serif 4", Georgia, serif';
const sans = '"Source Sans 3", Arial, sans-serif';

export const Marble: React.FC = () => (
  <svg width={1080} height={1920} style={{position: 'absolute', inset: 0}}>
    <defs>
      <filter id="veins" x="0" y="0" width="100%" height="100%">
        <feTurbulence type="fractalNoise" baseFrequency="0.0035 0.011" numOctaves={5} seed={11} />
        <feColorMatrix values="0 0 0 0 0.55  0 0 0 0 0.57  0 0 0 0 0.6  0 0 0 -2.6 1.55" />
      </filter>
      <radialGradient id="light" cx="0.5" cy="0.35" r="0.8">
        <stop offset="0" stopColor="#FFFFFF" /><stop offset="1" stopColor="#ECEDEF" />
      </radialGradient>
    </defs>
    <rect width={1080} height={1920} fill="url(#light)" />
    <rect width={1080} height={1920} filter="url(#veins)" opacity={0.4} />
  </svg>
);

export const Coin: React.FC<{x: number; y: number; r?: number; tilt?: number; label?: string}> = ({x, y, r = 30, tilt = 1, label = 'AED'}) => (
  <g transform={`translate(${x},${y}) scale(${tilt},1)`}>
    <ellipse cx={3} cy={6} rx={r} ry={r} fill="#000" opacity={0.12} />
    <circle r={r} fill="#E2B33C" />
    <circle r={r * 0.82} fill="#F2CB5A" stroke="#C99520" strokeWidth={2} />
    <path d={`M${-r * 0.5},${-r * 0.55} A${r * 0.8},${r * 0.8} 0 0 1 ${r * 0.45},${-r * 0.6}`} stroke="#FFF2C4" strokeWidth={4} fill="none" strokeLinecap="round" />
    <text y={r * 0.22} textAnchor="middle" fontFamily={sans} fontWeight={700} fontSize={r * 0.62} fill="#9A6E12">{label}</text>
  </g>
);

export type Mood = 'neutral' | 'happy' | 'sad' | 'worried';
export const Piggy: React.FC<{cx: number; cy: number; s?: number; mood?: Mood; fill?: number}> = ({cx, cy, s = 1, mood = 'neutral', fill = 1}) => {
  const body = mood === 'sad' ? '#F3C6CE' : '#F7B3C0';
  const bx = 1 + (mood === 'happy' ? 0.12 : 0) - (mood === 'sad' ? 0.06 : 0);
  return (
    <g transform={`translate(${cx},${cy}) scale(${s * bx},${s * (mood === 'sad' ? 0.94 : 1)})`}>
      <ellipse cx={0} cy={210} rx={250} ry={26} fill="#000" opacity={0.13} />
      {/* legs */}
      {[-150, -70, 70, 150].map((x, i) => <rect key={i} x={x - 26} y={120} width={52} height={88} rx={20} fill="#EE9DAD" />)}
      {/* tail */}
      <path d="M-262,-10 c-40,-20 -50,30 -20,30 c25,0 20,-40 -10,-36" stroke="#EE9DAD" strokeWidth={10} fill="none" strokeLinecap="round" />
      {/* body */}
      <ellipse cx={0} cy={0} rx={265} ry={190} fill={body} />
      <ellipse cx={-70} cy={-95} rx={130} ry={50} fill="#fff" opacity={0.35} />
      {/* ears */}
      <path d="M-120,-150 L-160,-245 L-55,-185 Z" fill="#EE9DAD" />
      <path d="M90,-170 L130,-260 L170,-160 Z" fill="#EE9DAD" />
      {/* slot */}
      <rect x={-70} y={-196} width={140} height={20} rx={10} fill="#B76B7A" />
      {/* snout */}
      <ellipse cx={262} cy={20} rx={58} ry={70} fill="#EE9DAD" />
      <ellipse cx={248} cy={2} rx={10} ry={17} fill="#B76B7A" /><ellipse cx={280} cy={2} rx={10} ry={17} fill="#B76B7A" />
      {/* face */}
      {mood === 'happy' && <>
        <path d="M120,-60 q22,-26 44,0" stroke={INK} strokeWidth={9} fill="none" strokeLinecap="round" />
        <path d="M150,80 q50,40 95,0" stroke={INK} strokeWidth={8} fill="none" strokeLinecap="round" />
        <ellipse cx={120} cy={30} rx={30} ry={18} fill="#FF7E95" opacity={0.6} />
      </>}
      {mood === 'neutral' && <circle cx={142} cy={-55} r={14} fill={INK} />}
      {mood === 'worried' && <>
        <circle cx={142} cy={-50} r={14} fill={INK} /><path d="M118,-82 l46,10" stroke={INK} strokeWidth={7} strokeLinecap="round" />
        <path d="M160,100 q20,-12 40,0 q20,12 40,0" stroke={INK} strokeWidth={7} fill="none" strokeLinecap="round" />
        <path d="M60,-120 q-14,30 0,40 q14,-10 0,-40" fill="#7FB7E6" />
      </>}
      {mood === 'sad' && <>
        <path d="M118,-40 q24,-22 48,-4" stroke={INK} strokeWidth={8} fill="none" strokeLinecap="round" />
        <circle cx={143} cy={-26} r={9} fill={INK} />
        <path d="M155,110 q45,-34 90,0" stroke={INK} strokeWidth={8} fill="none" strokeLinecap="round" />
        <path d="M150,-5 q-12,26 0,36 q12,-10 0,-36" fill="#7FB7E6" />
      </>}
      {/* fill gauge: how full the piggy is */}
      <g opacity={0.9}>
        <rect x={-150} y={40} width={300} height={22} rx={11} fill="#fff" opacity={0.7} />
        <rect x={-150} y={40} width={300 * Math.max(0, Math.min(1, fill))} height={22} rx={11} fill={fill > 0.05 ? '#E2B33C' : '#D9DCE1'} />
      </g>
    </g>
  );
};

// The wallet (owner, 30 Dec: no pig for Pakistan and Gulf audiences). Same frame as the Piggy: centre (0,0), coins enter at
// the top opening (y -175), the eyes sit at x -70 / +70, y -10 (the renderer's tears start there).
export const Wallet: React.FC<{cx: number; cy: number; s?: number; mood?: Mood; fill?: number}> = ({cx, cy, s = 1, mood = 'neutral', fill = 1}) => {
  const leather = mood === 'sad' ? '#A98A6E' : '#B7834F', dark = mood === 'sad' ? '#86684F' : '#8C5D33';
  const bx = 1 + (mood === 'happy' ? 0.1 : 0) - (mood === 'sad' ? 0.05 : 0);
  const by = 1 + (mood === 'happy' ? 0.08 : 0) - (mood === 'sad' ? 0.1 : 0);
  const f = Math.max(0, Math.min(1, fill));
  const n = Math.round(f * 7);  // coins peeking out of the top: how full it is
  return (
    <g transform={`translate(${cx},${cy}) scale(${s * bx},${s * by})`}>
      <ellipse cx={0} cy={205} rx={270} ry={24} fill="#000" opacity={0.13} />
      {/* back pocket and what peeks out */}
      <rect x={-250} y={-175} width={500} height={120} rx={26} fill={dark} />
      <rect x={-200} y={-215} width={150} height={90} rx={10} fill="#2F6FB0" transform="rotate(-8 -125 -170)" />
      <rect x={-188} y={-200} width={40} height={28} rx={5} fill="#E2B33C" transform="rotate(-8 -125 -170)" />
      {Array.from({length: n}, (_, k) => (
        <g key={k} transform={`translate(${-20 + k * 34},${-182 - (k % 2) * 16})`}>
          <ellipse cx={0} cy={0} rx={28} ry={28} fill="#E2B33C" stroke="#B8861B" strokeWidth={4} />
          <ellipse cx={0} cy={0} rx={18} ry={18} fill="none" stroke="#F6D77A" strokeWidth={3} />
        </g>))}
      {/* body */}
      <rect x={-265} y={-150} width={530} height={340} rx={40} fill={leather} />
      <rect x={-265} y={-150} width={530} height={340} rx={40} fill="none" stroke={dark} strokeWidth={4} />
      <rect x={-245} y={-130} width={490} height={300} rx={30} fill="none" stroke="#E9C9A0" strokeWidth={4} strokeDasharray="14 12" opacity={0.8} />
      <ellipse cx={-110} cy={-95} rx={120} ry={26} fill="#fff" opacity={0.16} />
      {/* clasp tab */}
      <path d="M150,-60 h135 a20,20 0 0 1 20,20 v80 a20,20 0 0 1 -20,20 h-135 z" fill={dark} />
      <circle cx={262} cy={0} r={16} fill="#E2B33C" stroke="#B8861B" strokeWidth={4} />
      {/* face */}
      {mood === 'neutral' && <><circle cx={-70} cy={-10} r={15} fill={INK} /><circle cx={70} cy={-10} r={15} fill={INK} />
        <path d="M-30,70 q30,16 60,0" stroke={INK} strokeWidth={8} fill="none" strokeLinecap="round" /></>}
      {mood === 'happy' && <>
        <path d="M-95,-5 q25,-30 50,0" stroke={INK} strokeWidth={10} fill="none" strokeLinecap="round" />
        <path d="M45,-5 q25,-30 50,0" stroke={INK} strokeWidth={10} fill="none" strokeLinecap="round" />
        <path d="M-60,55 q60,60 120,0" stroke={INK} strokeWidth={9} fill="#7A2E2E" strokeLinecap="round" />
        <ellipse cx={-130} cy={40} rx={32} ry={18} fill="#FF8A7A" opacity={0.55} /><ellipse cx={130} cy={40} rx={32} ry={18} fill="#FF8A7A" opacity={0.55} />
      </>}
      {mood === 'worried' && <>
        <circle cx={-70} cy={-5} r={15} fill={INK} /><circle cx={70} cy={-5} r={15} fill={INK} />
        <path d="M-100,-33 l50,-12" stroke={INK} strokeWidth={8} strokeLinecap="round" /><path d="M100,-33 l-50,-12" stroke={INK} strokeWidth={8} strokeLinecap="round" />
        <path d="M-50,80 q17,-14 34,0 q17,14 34,0 q17,-14 34,0" stroke={INK} strokeWidth={8} fill="none" strokeLinecap="round" />
        <path d="M-200,-90 q-16,34 0,46 q16,-12 0,-46" fill="#7FB7E6" />
      </>}
      {mood === 'sad' && <>
        <path d="M-100,-30 q28,-22 56,-2" stroke={INK} strokeWidth={9} fill="none" strokeLinecap="round" />
        <path d="M44,-32 q28,-20 56,2" stroke={INK} strokeWidth={9} fill="none" strokeLinecap="round" />
        <circle cx={-70} cy={-8} r={10} fill={INK} /><circle cx={70} cy={-8} r={10} fill={INK} />
        <path d="M-55,95 q55,-45 110,0" stroke={INK} strokeWidth={9} fill="none" strokeLinecap="round" />
      </>}
    </g>
  );
};

const Star: React.FC<{x: number; y: number; r: number; o?: number}> = ({x, y, r, o = 1}) => (
  <path transform={`translate(${x},${y})`} opacity={o}
    d={`M0,${-r} L${r * 0.27},${-r * 0.27} L${r},0 L${r * 0.27},${r * 0.27} L0,${r} L${-r * 0.27},${r * 0.27} L${-r},0 L${-r * 0.27},${-r * 0.27} Z`} fill="#F2CB5A" />
);

const Head: React.FC<{sub?: React.ReactNode}> = ({sub}) => (
  <>
    <Img src={staticFile('brand/shortlist/tab.png')} style={{position: 'absolute', top: 0, left: 70, height: 118}} />
    <div style={{position: 'absolute', top: 40, right: 70, fontFamily: sans, fontWeight: 700, fontSize: 30, letterSpacing: 4, color: RED}}>PIGGY CHECK</div>
    <div style={{position: 'absolute', top: 150, width: '100%', textAlign: 'center', fontFamily: serif, fontWeight: 600, fontSize: 56,
      lineHeight: 1.15, color: INK}}>{sub ?? <>AED 40,000 a month in Dubai.<br />Will the piggy smile?</>}</div>
  </>
);
const Big: React.FC<{k: string; a: string; d: string; top?: number; color?: string}> = ({k, a, d, top = 1440, color = RED}) => (
  <div style={{position: 'absolute', top, width: '100%', textAlign: 'center'}}>
    <div style={{fontFamily: serif, fontWeight: 600, fontSize: 96, color: INK, lineHeight: 1}}>{k}</div>
    <div style={{fontFamily: sans, fontWeight: 700, fontSize: 84, color, lineHeight: 1.15}}>{a}</div>
    <div style={{fontFamily: sans, fontWeight: 600, fontSize: 36, color: MUTED}}>{d}</div>
  </div>
);

// 1: payday - coins arc from the salary slip into the piggy
export const PiggyPayday: React.FC = () => (
  <AbsoluteFill>
    <Marble /><Head />
    <svg width={1080} height={1920} style={{position: 'absolute', inset: 0}}>
      <g transform="translate(130,380) rotate(-4)">
        <rect x={6} y={10} width={360} height={200} rx={18} fill="#000" opacity={0.12} />
        <rect width={360} height={200} rx={18} fill="#fff" stroke="#E3E3E3" strokeWidth={2} />
        <text x={28} y={52} fontFamily={sans} fontWeight={700} fontSize={26} fill={MUTED} letterSpacing={3}>SALARY</text>
        <text x={28} y={112} fontFamily={sans} fontWeight={700} fontSize={54} fill={INK}>AED 40,000</text>
        <text x={28} y={160} fontFamily={sans} fontSize={24} fill={MUTED}>paid on the 28th</text>
        <rect x={0} y={0} width={10} height={200} rx={5} fill={RED} />
      </g>
      {[[480, 520, 1], [560, 600, 0.6], [620, 700, 1], [650, 800, 0.4], [640, 900, 1]].map(([x, y, t], i) => <Coin key={i} x={x} y={y} tilt={t} />)}
      <Piggy cx={540} cy={1170} s={1} mood="neutral" fill={1} />
    </svg>
    <Big k="Payday" a="AED 40,000 in" d="the piggy is full" color={INK} />
  </AbsoluteFill>
);

// 2: a cost - coins fly out to the health insurance card zooming past
export const PiggyCost: React.FC = () => (
  <AbsoluteFill>
    <Marble /><Head />
    <svg width={1080} height={1920} style={{position: 'absolute', inset: 0}}>
      <Piggy cx={430} cy={1060} s={0.82} mood="neutral" fill={0.42} />
      {[[690, 830, 1], [760, 760, 0.5], [830, 700, 1]].map(([x, y, t], i) => <Coin key={i} x={x} y={y} r={26} tilt={t} />)}
      {/* insurance card, generic, marked SPECIMEN */}
      <g transform="translate(700,420) rotate(8)">
        <rect x={10} y={16} width={340} height={214} rx={22} fill="#000" opacity={0.15} />
        <rect width={340} height={214} rx={22} fill="#fff" />
        <rect width={340} height={64} rx={22} fill="#1F6FB2" /><rect y={40} width={340} height={24} fill="#1F6FB2" />
        <text x={22} y={42} fontFamily={sans} fontWeight={700} fontSize={24} fill="#fff" letterSpacing={2}>HEALTH INSURANCE</text>
        <text x={22} y={104} fontFamily={sans} fontWeight={600} fontSize={20} fill={MUTED}>MEMBER</text>
        <rect x={22} y={114} width={190} height={14} rx={7} fill="#DADDE2" />
        <rect x={22} y={140} width={140} height={14} rx={7} fill="#DADDE2" />
        <rect x={250} y={100} width={66} height={50} rx={8} fill="#E8C35A" />
        <text x={22} y={196} fontFamily={sans} fontWeight={700} fontSize={18} fill="#B0B6BF" letterSpacing={4}>SPECIMEN</text>
      </g>
      {/* motion lines: the card zooms past */}
      {[0, 1, 2].map((i) => <rect key={i} x={560 - i * 40} y={470 + i * 60} width={120 - i * 20} height={6} rx={3} fill="#C9CED6" opacity={0.7} />)}
    </svg>
    <div style={{position: 'absolute', top: 1270, width: '100%', textAlign: 'center', fontFamily: sans, fontWeight: 600, fontSize: 34, color: MUTED}}>
      left in the piggy <b style={{color: INK, fontSize: 46}}>AED 16,800</b></div>
    <Big k="Health cover" a="−AED 750" d="spouse and child · 2 fils of every dirham" />
  </AbsoluteFill>
);

// 3: savings - the piggy bloats and glows with stars
export const PiggyHappy: React.FC = () => (
  <AbsoluteFill>
    <Marble /><Head />
    <svg width={1080} height={1920} style={{position: 'absolute', inset: 0}}>
      <defs><radialGradient id="glow"><stop offset="0" stopColor="#FFE9A8" stopOpacity={0.9} /><stop offset="1" stopColor="#FFE9A8" stopOpacity={0} /></radialGradient></defs>
      <circle cx={540} cy={900} r={470} fill="url(#glow)" />
      {[[230, 560, 34], [860, 600, 28], [180, 1080, 22], [910, 1040, 36], [520, 470, 24], [760, 1250, 20], [300, 1270, 26]].map(([x, y, r], i) => <Star key={i} x={x} y={y} r={r} />)}
      <Piggy cx={540} cy={930} s={1.05} mood="happy" fill={0.28} />
    </svg>
    <div style={{position: 'absolute', top: 1330, width: '100%', textAlign: 'center'}}>
      <div style={{fontFamily: sans, fontWeight: 700, fontSize: 40, letterSpacing: 5, color: '#9A6E12'}}>PIGGY CHECK: PASSED</div>
      <div style={{fontFamily: sans, fontWeight: 700, fontSize: 110, color: INK, lineHeight: 1.1}}>AED 11,010</div>
      <div style={{fontFamily: sans, fontWeight: 600, fontSize: 38, color: MUTED}}>saved this month · 28 fils of every dirham</div>
      <div style={{fontFamily: serif, fontWeight: 600, fontSize: 46, color: RED, marginTop: 34, padding: '0 80px'}}>Income tax took AED 0.<br />Rent took 27 fils of every dirham.</div>
    </div>
  </AbsoluteFill>
);

// 4: no savings - the piggy turns sad (a different salary)
export const PiggySad: React.FC = () => (
  <AbsoluteFill>
    <Marble /><Head sub={<>AED 15,000 a month in Dubai.<br />Will the piggy smile?</>} />
    <svg width={1080} height={1920} style={{position: 'absolute', inset: 0}}>
      <Piggy cx={540} cy={930} s={0.95} mood="sad" fill={0} />
      <path d="M480,700 q10,-30 30,0" stroke="#9AA0A8" strokeWidth={4} fill="none" />
    </svg>
    <div style={{position: 'absolute', top: 1330, width: '100%', textAlign: 'center'}}>
      <div style={{fontFamily: sans, fontWeight: 700, fontSize: 40, letterSpacing: 5, color: RED}}>PIGGY CHECK: FAILED</div>
      <div style={{fontFamily: sans, fontWeight: 700, fontSize: 110, color: RED, lineHeight: 1.1}}>−AED 600</div>
      <div style={{fontFamily: sans, fontWeight: 600, fontSize: 38, color: MUTED}}>short every month</div>
      <div style={{fontFamily: serif, fontWeight: 600, fontSize: 46, color: INK, marginTop: 34, padding: '0 80px'}}>Rent took 40 fils of every dirham.</div>
    </div>
  </AbsoluteFill>
);
