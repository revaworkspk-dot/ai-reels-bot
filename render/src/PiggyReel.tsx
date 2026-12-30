// Piggy Check, animated (owner, 29 Dec 2026). Silent format (music + coin and whoosh sounds later, no voice): payday
// coins arc from the salary slip into the piggy; each cost's real-looking object zooms past while coins fly out to it,
// one big readable label at a time; at the end the piggy bloats and glows with stars (savings) or turns sad (none).
import React from 'react';
import {AbsoluteFill, Img, interpolate, staticFile, useCurrentFrame, useVideoConfig, Easing} from 'remotion';
import {Marble, Coin, Piggy, Wallet} from './PiggyMock';

export type PiggyCostItem = {k: string; a: number; d: string; icon: 'key' | 'school' | 'car' | 'food' | 'bill' | 'card' | 'receipt' | 'bag' | 'travel' | 'tax'};
export type PiggyProps = {title: string; currency: string; total: number; payLabel: string; costs: PiggyCostItem[];
  passLine: string; failLine: string; footnote: string;
  coin?: string;   // text on the coins (AED, £)
  per?: string;
  skylineOpacity?: number;
  holder?: 'wallet' | 'piggy';  // what holds the money (wallet since 30 Dec: no pig for Pakistan and Gulf)
  brand?: string;               // format name in the corner and on the verdict
  skyline?: string; // faint city silhouette behind the piggy: a public/ path or a full URL    // 'fils of every dirham' / 'pence of every pound'
};

const RED = '#C8001E', INK = '#121212', MUTED = '#5C6470';
const serif = '"Source Serif 4", Georgia, serif';
const sans = '"Source Sans 3", Arial, sans-serif';
export const PIGGY_FPS = 30;
const INTRO = 1.0, PAY = 2.6, STEP = 2.3, OUTRO = 5;
export const piggySeconds = (p: PiggyProps) => INTRO + PAY + p.costs.length * STEP + OUTRO;
const f = (n: number) => Math.round(Math.abs(n)).toLocaleString('en-US');
// '27 fils of every dirham', '1 paisa of every rupee' (singular when the share rounds to 1)
const ONE: Record<string, string> = {paisas: 'paisa', cents: 'cent', halalas: 'halala', pence: 'penny'};
const share = (frac: number, per = 'fils of every dirham') => {
  const n = Math.round(frac * 100), [w, ...rest] = per.split(' ');
  return `${n} ${n === 1 && ONE[w] ? [ONE[w], ...rest].join(' ') : per}`;
};
const money = (cur: string, n: number) => (cur.length === 1 || /[$£€]$/.test(cur) ? `${cur}${f(n)}` : `${cur} ${f(n)}`);  // £8,200 / C$15,000 / AED 40,000
const cl = {extrapolateLeft: 'clamp' as const, extrapolateRight: 'clamp' as const};

// simple real-looking objects, no brands
const Item: React.FC<{icon: PiggyCostItem['icon']}> = ({icon}) => {
  const shadow = <ellipse cx={8} cy={14} rx={150} ry={100} fill="#000" opacity={0.0} />;
  switch (icon) {
    case 'key': return (<g>{shadow}
      <circle cx={-60} cy={0} r={62} fill="#D4AF37" /><circle cx={-60} cy={0} r={26} fill="#F4F1EA" />
      <rect x={0} y={-16} width={170} height={32} rx={8} fill="#D4AF37" /><rect x={120} y={16} width={22} height={34} fill="#D4AF37" /><rect x={150} y={16} width={18} height={24} fill="#D4AF37" />
      <path d="M-110,-40 l-60,-70" stroke="#B0A58A" strokeWidth={6} /><rect x={-260} y={-170} width={120} height={80} rx={10} fill="#fff" stroke="#DDD" strokeWidth={3} transform="rotate(-12)" />
      <text x={-238} y={-118} fontFamily={sans} fontWeight={700} fontSize={26} fill={INK} transform="rotate(-12)">FLAT 2B</text></g>);
    case 'school': return (<g>
      <rect x={-120} y={-130} width={240} height={280} rx={60} fill="#2F6DB5" /><rect x={-90} y={10} width={180} height={110} rx={24} fill="#2759A0" />
      <path d="M-60,-130 q60,-80 120,0" stroke="#1E4B85" strokeWidth={18} fill="none" /><rect x={-20} y={40} width={40} height={14} rx={7} fill="#F2CB5A" /></g>);
    case 'car': return (<g>
      <rect x={-140} y={-40} width={170} height={110} rx={40} fill="#22262B" /><circle cx={-55} cy={15} r={18} fill="#3A4047" />
      <rect x={30} y={0} width={150} height={26} rx={8} fill="#BFC4CA" /><rect x={140} y={26} width={18} height={24} fill="#BFC4CA" />
      <circle cx={-140} cy={-40} r={24} fill="none" stroke="#BFC4CA" strokeWidth={8} /></g>);
    case 'food': return (<g>
      <path d="M-120,-60 L120,-60 L100,150 L-100,150 Z" fill="#D8B98A" /><path d="M-60,-60 q60,-90 120,0" stroke="#B8976A" strokeWidth={12} fill="none" />
      <circle cx={-40} cy={-80} r={34} fill="#E04848" /><rect x={10} y={-150} width={30} height={100} rx={12} fill="#F2E3B3" /><ellipse cx={70} cy={-80} rx={40} ry={26} fill="#7CB342" /></g>);
    case 'bill': return (<g transform="rotate(-6)">
      <rect x={-130} y={-170} width={260} height={340} rx={10} fill="#fff" stroke="#DDD" strokeWidth={3} />
      <rect x={-100} y={-140} width={120} height={22} rx={6} fill="#2A9D8F" />
      {[0, 1, 2, 3, 4].map((i) => <rect key={i} x={-100} y={-90 + i * 38} width={i % 2 ? 140 : 200} height={14} rx={7} fill="#E3E6EA" />)}
      <path d="M40,90 l20,-40 l12,24 l18,-50" stroke="#F2B705" strokeWidth={10} fill="none" strokeLinecap="round" /></g>);
    case 'card': return (<g transform="rotate(8)">
      <rect x={-170} y={-107} width={340} height={214} rx={22} fill="#fff" />
      <path d="M-170,-85 q0,-22 22,-22 L148,-107 q22,0 22,22 L170,-43 L-170,-43 Z" fill="#1F6FB2" />
      <text x={-148} y={-65} fontFamily={sans} fontWeight={700} fontSize={24} fill="#fff" letterSpacing={2}>HEALTH INSURANCE</text>
      <rect x={-148} y={-10} width={190} height={14} rx={7} fill="#DADDE2" /><rect x={-148} y={16} width={140} height={14} rx={7} fill="#DADDE2" />
      <rect x={80} y={-12} width={66} height={50} rx={8} fill="#E8C35A" />
      <text x={-148} y={86} fontFamily={sans} fontWeight={700} fontSize={18} fill="#B0B6BF" letterSpacing={4}>SPECIMEN</text></g>);
    case 'travel': return (<g transform="rotate(-8)">
      <rect x={-170} y={-107} width={340} height={214} rx={22} fill="#1E5AA8" />
      <circle cx={-90} cy={-20} r={50} fill="none" stroke="#fff" strokeWidth={14} /><rect x={-160} y={-30} width={140} height={20} fill="#fff" />
      <text x={-10} y={-10} fontFamily={sans} fontWeight={700} fontSize={30} fill="#fff" letterSpacing={2}>TRAVEL</text>
      <text x={-10} y={30} fontFamily={sans} fontWeight={700} fontSize={30} fill="#fff" letterSpacing={2}>CARD</text></g>);
    case 'tax': return (<g transform="rotate(-5)">
      <rect x={-130} y={-170} width={260} height={340} rx={8} fill="#fff" stroke="#DDD" strokeWidth={3} />
      <rect x={-130} y={-170} width={260} height={70} rx={8} fill="#121212" />
      <text x={0} y={-122} textAnchor="middle" fontFamily={sans} fontWeight={700} fontSize={40} fill="#fff" letterSpacing={6}>TAX</text>
      {[0, 1, 2, 3].map((i) => <rect key={i} x={-100} y={-70 + i * 40} width={i % 2 ? 130 : 200} height={14} rx={7} fill="#E3E6EA" />)}
      <rect x={-100} y={100} width={200} height={34} rx={6} fill="#C8001E" opacity={0.85} /></g>);
    case 'receipt': return (<g transform="rotate(4)">
      <path d="M-110,-170 L110,-170 L110,170 l-22,-14 l-22,14 l-22,-14 l-22,14 l-22,-14 l-22,14 l-22,-14 l-22,14 l-22,-14 L-110,170 Z" fill="#fff" stroke="#DDD" strokeWidth={3} />
      {[0, 1, 2, 3, 4, 5].map((i) => <rect key={i} x={-80} y={-130 + i * 40} width={i === 5 ? 160 : 110} height={14} rx={7} fill={i === 5 ? '#C8001E' : '#E3E6EA'} />)}</g>);
    default: return (<g>
      <path d="M-110,-60 L110,-60 L130,150 L-130,150 Z" fill="#F1E6D8" /><path d="M-50,-60 q50,-90 100,0" stroke="#C9B9A2" strokeWidth={12} fill="none" />
      <rect x={-50} y={20} width={100} height={60} rx={8} fill="#C8001E" opacity={0.8} /></g>);
  }
};

export const PiggyReel: React.FC<PiggyProps> = (p) => {
  const fr = useCurrentFrame();
  const {fps} = useVideoConfig();
  const t = fr / fps;
  const n = p.costs.length;
  const spent = p.costs.reduce((s, c) => s + c.a, 0);
  const kept = p.total - spent;
  const brandName = (p.brand ?? (p.holder === 'piggy' ? 'Piggy Check' : 'Wallet Check')).toUpperCase();
  const holderWord = p.holder === 'piggy' ? 'piggy' : 'wallet';
  const saved = kept > 0;
  const scraped = saved && kept / p.total < 0.1;   // under 10 per cent kept: just scraped by, no glow
  const pass = saved && !scraped;

  const payP = interpolate(t, [INTRO + 0.3, INTRO + PAY - 0.3], [0, 1], {...cl, easing: Easing.inOut(Easing.sin)});
  const cs = (i: number) => INTRO + PAY + i * STEP;
  const costP = (i: number) => interpolate(t, [cs(i) + 0.25, cs(i) + 1.7], [0, 1], {...cl, easing: Easing.inOut(Easing.sin)});
  const endT = cs(n);
  const fin = interpolate(t, [endT, endT + 1.0], [0, 1], {...cl, easing: Easing.out(Easing.back(1.6))});
  const inPig = p.total * payP - p.costs.reduce((s, c, i) => s + c.a * costP(i), 0);
  const cur = Math.min(n - 1, Math.max(0, Math.floor((t - INTRO - PAY) / STEP)));
  const inCost = t >= INTRO + PAY && t < endT;
  const lt = t - cs(cur);

  // piggy: grows with what it holds, then bloats (pass) or shrinks (fail)
  const hold = Math.max(0, inPig) / p.total;
  const wob = Math.sin(t * 9) * 0.012 * (inCost && lt < 1.8 ? 1 : 0);
  const pigS = (0.86 + 0.14 * hold + wob) * (t < endT ? 1 : pass ? 1 + 0.12 * fin : scraped ? 1 : 1 - 0.06 * fin);
  const mood = t < endT ? 'neutral' : pass ? 'happy' : scraped ? 'worried' : 'sad';
  const pigX = 540, pigY = 1010;

  // coins: payday arc from the slip into the slot; costs fly from the slot to the object
  const coins: React.ReactNode[] = [];
  if (t >= INTRO && t < INTRO + PAY) {
    for (let k = 0; k < 9; k++) {
      const q = interpolate(t, [INTRO + 0.2 + k * 0.22, INTRO + 0.9 + k * 0.22], [0, 1], cl);
      if (q <= 0 || q >= 1) continue;
      const x = interpolate(q, [0, 1], [330, pigX - 10]), y = 540 + (pigY - 175 - 540) * q - Math.sin(q * Math.PI) * 160;
      coins.push(<Coin key={`p${k}`} x={x} y={y} r={30} tilt={Math.abs(Math.cos(t * 8 + k))} label={p.coin} />);
    }
  }
  if (inCost) {
    const share = p.costs[cur].a / p.total, nk = Math.max(2, Math.round(3 + share * 20));
    for (let k = 0; k < nk; k++) {
      const q = interpolate(lt, [0.3 + k * (1.2 / nk), 0.95 + k * (1.2 / nk)], [0, 1], cl);
      if (q <= 0 || q >= 1) continue;
      const x = interpolate(q, [0, 1], [pigX, 800]), y = pigY - 175 + (560 - (pigY - 175)) * q - Math.sin(q * Math.PI) * 140;
      coins.push(<Coin key={`c${k}`} x={x} y={y} r={26} tilt={Math.abs(Math.cos(t * 9 + k))} label={p.coin} />);
    }
  }

  // the cost object zooms in at the top right and slips off to the left
  const itemX = inCost ? interpolate(lt, [0, 0.35, 1.8, 2.25], [1400, 800, 780, -400], {...cl, easing: Easing.inOut(Easing.cubic)}) : 2000;
  const itemS = inCost ? interpolate(lt, [0, 0.35, 1.8, 2.25], [0.4, 1, 1, 0.7], cl) : 1;
  const itemR = inCost ? interpolate(lt, [0, 0.35, 1.8, 2.25], [20, 0, 0, -18], cl) : 0;

  // stars around a happy piggy
  const stars = pass && t >= endT ? Array.from({length: 9}, (_, k) => {
    const a = (k / 9) * Math.PI * 2 + t * 0.6, rr = 330 + Math.sin(t * 2 + k) * 30;
    return {x: pigX + Math.cos(a) * rr, y: pigY - 40 + Math.sin(a) * rr * 0.75, r: 18 + (k % 3) * 9, o: fin * (0.6 + 0.4 * Math.sin(t * 5 + k))};
  }) : [];
  const head = interpolate(t, [0, 0.6], [0, 1], cl);

  return (
    <AbsoluteFill>
      <Marble />
      {p.skyline && <Img src={/^https?:/.test(p.skyline) ? p.skyline : staticFile(p.skyline)} style={{position: 'absolute', left: -60, top: 290,
        width: 1200, height: 830, objectFit: 'cover', objectPosition: 'center bottom', opacity: (p.skylineOpacity ?? 0.32) * head,  // an ink silhouette with transparency (owner chose ink, 29 Dec)
        WebkitMaskImage: 'linear-gradient(to bottom, transparent 0%, #000 12%, #000 92%, transparent 100%)',
        maskImage: 'linear-gradient(to bottom, transparent 0%, #000 12%, #000 92%, transparent 100%)'}} />}
      <Img src={staticFile('brand/shortlist/tab.png')} style={{position: 'absolute', top: 0, left: 70, height: 118}} />
      <div style={{position: 'absolute', top: 44, right: 70, fontFamily: sans, fontWeight: 700, fontSize: 30, letterSpacing: 4, color: RED}}>{brandName}</div>
      <div style={{position: 'absolute', top: 150, width: '100%', textAlign: 'center', fontFamily: serif, fontWeight: 600, fontSize: 56,
        lineHeight: 1.15, color: INK, opacity: head}}>{p.title.split('\n').map((l, i) => <div key={i}>{l}</div>)}</div>

      <svg width={1080} height={1920} style={{position: 'absolute', inset: 0}}>
        <defs><radialGradient id="glow"><stop offset="0" stopColor="#FFE9A8" stopOpacity={0.9} /><stop offset="1" stopColor="#FFE9A8" stopOpacity={0} /></radialGradient></defs>
        {pass && t >= endT && <circle cx={pigX} cy={pigY - 30} r={480} fill="url(#glow)" opacity={fin} />}
        {/* salary slip during payday */}
        {t < INTRO + PAY + 0.4 && (
          <g transform={`translate(${interpolate(t, [INTRO - 0.2, INTRO + 0.3, INTRO + PAY, INTRO + PAY + 0.4], [-420, 130, 130, -420], cl)},400) rotate(-4)`}>
            <rect x={6} y={10} width={360} height={200} rx={18} fill="#000" opacity={0.12} />
            <rect width={360} height={200} rx={18} fill="#fff" stroke="#E3E3E3" strokeWidth={2} />
            <rect width={10} height={200} rx={5} fill={RED} />
            <text x={28} y={52} fontFamily={sans} fontWeight={700} fontSize={26} fill={MUTED} letterSpacing={3}>SALARY</text>
            <text x={28} y={112} fontFamily={sans} fontWeight={700} fontSize={54} fill={INK}>{money(p.currency, p.total)}</text>
            <text x={28} y={160} fontFamily={sans} fontSize={24} fill={MUTED}>{p.payLabel}</text>
          </g>
        )}
        {p.holder === 'piggy' ? <Piggy cx={pigX} cy={pigY} s={pigS} mood={mood} fill={hold} />
          : <Wallet cx={pigX} cy={pigY} s={pigS} mood={mood} fill={hold} />}
        {!saved && t >= endT && Array.from({length: 6}, (_, k) => {
          const q = ((t - endT) * 1.1 + k / 6) % 1, sc = pigS;
          const ex = p.holder === 'piggy' ? pigX + 150 * sc : pigX + (k % 2 ? 70 : -70) * sc, ey = pigY - (p.holder === 'piggy' ? 20 : 0) * sc;
          return <path key={`tear${k}`} transform={`translate(${ex + Math.sin(k * 2.1) * 10},${ey + q * 260}) scale(${1 - q * 0.3})`} opacity={fin * (1 - q)}
            d="M0,-18 q-13,22 0,30 q13,-8 0,-30" fill="#7FB7E6" />;
        })}
        {stars.map((s, k) => <path key={k} transform={`translate(${s.x},${s.y})`} opacity={s.o}
          d={`M0,${-s.r} L${s.r * 0.27},${-s.r * 0.27} L${s.r},0 L${s.r * 0.27},${s.r * 0.27} L0,${s.r} L${-s.r * 0.27},${s.r * 0.27} L${-s.r},0 L${-s.r * 0.27},${-s.r * 0.27} Z`} fill="#F2CB5A" />)}
        {inCost && <g transform={`translate(${itemX},560) scale(${itemS * 0.85}) rotate(${itemR})`}><Item icon={p.costs[cur].icon} /></g>}
        {coins}
      </svg>

      {/* what is in the piggy */}
      {t >= INTRO && t < endT && (
        <div style={{position: 'absolute', top: 1270, width: '100%', textAlign: 'center', fontFamily: sans, fontWeight: 600, fontSize: 34, color: MUTED}}>
          in the {holderWord} <b style={{color: inPig < -0.5 ? RED : INK, fontSize: 50}}>{inPig < -0.5 ? '−' : ''}{money(p.currency, inPig)}</b></div>
      )}
      {/* one big label at a time */}
      {(() => {
        let k = '', a = '', d = '', col = RED, op = 0;
        if (t >= INTRO && t < INTRO + PAY) { k = 'Payday'; a = `+${money(p.currency, p.total)}`; d = p.payLabel; col = '#9A6E12';
          op = interpolate(t - INTRO, [0.1, 0.45, PAY - 0.35, PAY], [0, 1, 1, 0], cl); }
        if (inCost) { const c = p.costs[cur]; k = c.k; a = `−${money(p.currency, c.a)}`; d = `${c.d} · ${share(c.a / p.total, p.per)}`;
          op = interpolate(lt, [0.15, 0.45, 1.9, 2.25], [0, 1, 1, 0], cl); }
        if (!op) return null;
        return (
          <div style={{position: 'absolute', top: 1400, width: '100%', textAlign: 'center', opacity: op, transform: `translateY(${(1 - op) * 16}px)`}}>
            <div style={{fontFamily: serif, fontWeight: 600, fontSize: 96, color: INK, lineHeight: 1}}>{k}</div>
            <div style={{fontFamily: sans, fontWeight: 700, fontSize: 84, color: col, lineHeight: 1.15}}>{a}</div>
            <div style={{fontFamily: sans, fontWeight: 600, fontSize: 34, color: MUTED}}>{d}</div>
          </div>
        );
      })()}
      {/* verdict */}
      {t >= endT && (
        <div style={{position: 'absolute', top: 1330, width: '100%', textAlign: 'center', opacity: Math.min(1, fin)}}>
          <div style={{fontFamily: sans, fontWeight: 700, fontSize: 40, letterSpacing: 5, color: pass ? '#9A6E12' : scraped ? MUTED : RED}}>
            {brandName}: {pass ? 'PASSED' : scraped ? 'JUST SCRAPED BY' : 'FAILED'}</div>
          <div style={{fontFamily: sans, fontWeight: 700, fontSize: 110, color: saved ? INK : RED, lineHeight: 1.1}}>{saved ? '' : '−'}{money(p.currency, kept)}</div>
          <div style={{fontFamily: sans, fontWeight: 600, fontSize: 36, color: MUTED}}>
            {saved ? `saved this month · ${share(kept / p.total, p.per)}` : 'short every month'}</div>
          <div style={{fontFamily: serif, fontWeight: 600, fontSize: 44, color: saved ? RED : INK, marginTop: 30, padding: '0 80px'}}>{saved ? p.passLine : p.failLine}</div>
        </div>
      )}
      {t >= endT && <div style={{position: 'absolute', left: 70, right: 70, bottom: 60, fontFamily: sans, fontSize: 22, lineHeight: 1.4, color: MUTED,
        opacity: Math.min(1, fin)}}>{p.footnote}</div>}
    </AbsoluteFill>
  );
};
