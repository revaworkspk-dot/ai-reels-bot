// UAE papers drawn in code for the `document` graphic (owner, 11 Dec, decisions 151-152): each kind has the look of the
// real one - its shape, colours, layout and Arabic + English side by side - so viewers learn which paper is which.
// Never a usable copy: no real emblem or logo, the Arabic "John Doe" (Fulan Al Fulani / فلان الفلاني) as every person,
// numbers in the real format but drawn at random for each reel, and a SPECIMEN mark across the page.
import React from 'react';
import type {Shot} from '../types';
import {ARABIC_FONT, ARABIC_SANS} from './Fonts';

export type DocKind = 'title_deed' | 'noc' | 'trade_licence' | 'moa' | 'share_register' | 'emirates_id' | 'visa' | 'ejari' | 'certificate';
export const DOC_KINDS: DocKind[] = ['title_deed', 'noc', 'trade_licence', 'moa', 'share_register', 'emirates_id', 'visa', 'ejari', 'certificate'];

/** The kind: the writer's doc_kind, else read from the paper's name, the headline and the kicker. */
export const docKind = (shot: Shot): DocKind => {
  if (shot.docKind && DOC_KINDS.includes(shot.docKind as DocKind)) return shot.docKind as DocKind;
  const s = `${shot.docTitle ?? ''} | ${shot.title ?? ''} | ${shot.kicker ?? ''}`.toLowerCase();
  const tests: Array<[RegExp, DocKind]> = [
    [/emirates id|identity card|\bid card\b/, 'emirates_id'], [/visa|residen|entry permit/, 'visa'], [/ejari|tenancy|lease|rent/, 'ejari'],
    [/objection|\bnoc\b/, 'noc'], [/title deed|\bdeed\b|ownership|freehold/, 'title_deed'],
    [/share register|shareholder|share certificate|register of members/, 'share_register'], [/memorandum|\bmoa\b|articles of association/, 'moa'], [/licen[cs]e|trade|commercial/, 'trade_licence'],
  ];
  return tests.find(([re]) => re.test(s.split('|')[0]))?.[1] ?? tests.find(([re]) => re.test(s))?.[1] ?? 'certificate';
};

// ---------- placeholder data: the same all through one shot, different in every reel ----------
const hash = (t: string) => { let h = 2166136261; for (const c of t) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; };
const rng = (seed: number) => () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const NATS: Record<string, [string, string]> = {Pakistan: ['Pakistan', 'باكستان'], India: ['India', 'الهند'], 'United Arab Emirates': ['United Arab Emirates', 'الإمارات']};
export type DocData = ReturnType<typeof makeData>;
export const makeData = (shot: Shot) => {
  const r = rng(hash(`${shot.docTitle}|${shot.title}|${shot.kicker}|${shot.start}|${shot.docSeed ?? ''}`));
  const n = (len: number) => Array.from({length: len}, (_, i) => String(i === 0 ? 1 + Math.floor(r() * 9) : Math.floor(r() * 10))).join('');
  const pick = <T,>(a: T[]) => a[Math.floor(r() * a.length)];
  const year = 2026, pad = (x: number) => String(x).padStart(2, '0');
  const date = (y: number) => `${pad(1 + Math.floor(r() * 28))}/${pad(1 + Math.floor(r() * 12))}/${y}`;
  const issued = date(year - (r() < 0.5 ? 0 : 1)), [d, m, y] = issued.split('/');
  const born = 1972 + Math.floor(r() * 25);
  const community = pick([['Dubai Marina', 'مرسى دبي'], ['Business Bay', 'الخليج التجاري'], ['Jumeirah Village Circle', 'قرية جميرا الدائرية'], ['Downtown Dubai', 'وسط مدينة دبي'], ['Al Barsha South', 'البرشاء جنوب']]);
  const nat = pick([['Pakistan', 'باكستان'], ['India', 'الهند'], ['United Kingdom', 'المملكة المتحدة'], ['Egypt', 'مصر'], ['Jordan', 'الأردن']]);
  const own = NATS[shot.docNat ?? '']; // the channel's audience (profile document_nationality), else random
  const area = (55 + r() * 140).toFixed(2), rent = (45 + Math.floor(r() * 120)) * 1000;
  return {
    name: 'Fulan Al Fulani', nameAr: 'فلان الفلاني', name2: 'Fulana Al Fulani', name2Ar: 'فلانة الفلانية',
    nat2: pick([['United Kingdom', 'المملكة المتحدة'], ['India', 'الهند'], ['Lebanon', 'لبنان'], ['Canada', 'كندا']]), split: pick([[60, 40], [50, 50], [70, 30], [75, 25]]), company: 'Al Fulan Holding Ltd', companyAr: 'شركة الفلان القابضة المحدودة',
    trade: 'Al Fulan General Trading L.L.C', tradeAr: 'الفلان للتجارة العامة ذ.م.م', developer: 'Al Fulan Developments', developerAr: 'الفلان للتطوير العقاري',
    issued, expires: `${d}/${m}/${+y + 1}`, dob: date(born), eid: `784-${born}-${n(7)}-${Math.floor(r() * 10)}`,
    passport: `${pick(['A', 'B', 'K', 'N', 'P'])}${n(7)}`, file: `201/${year}/${1 + Math.floor(r() * 9)}/${n(6)}`, uid: n(9),
    licence: n(7), deed: n(6), plot: `${n(3)}-${n(4)}`, muni: `${n(3)}-${n(4)}`, building: String(1 + Math.floor(r() * 40)), unit: String(100 + Math.floor(r() * 3800)),
    floor: String(1 + Math.floor(r() * 35)), area, community, nat: own ?? nat, ref: `${n(4)}/${year}`, ejari: `0${n(13)}`, rent: rent.toLocaleString('en-US'),
    moaNo: `MOA-${year}-${n(6)}`, regNo: n(6), seed: r,
  };
};

/** Fills [placeholders] the writer or a template left: people -> Fulan Al Fulani, companies -> Al Fulan Holding Ltd,
 *  dates -> a date, anything with digits -> a random number of the same length, other words stay as words. */
export const fill = (text: string, d: DocData): string => String(text || '').replace(/\[([^\]]*)\]/g, (_, inner: string, at: number, all: string) => {
  const t = inner.trim(), low = t.toLowerCase();
  // a second person on the same paper (guardian, witness, spouse ...) is not the first one again (frame review, 11 Dec:
  // "the same name as both Testator and Guardian")
  const second = /(guardian|witness|beneficiar|executor|spouse|heir|second party|lessor|landlord|seller)[^,;\[]*$/i.test(all.slice(0, at)) || /guardian|witness|spouse|second/.test(low);
  if (second && /name|person|guardian|witness|spouse|party/.test(low)) return d.name2;
  if (/dd\/mm|date/.test(low)) return d.issued;
  if (/^(company|company name|trade name|developer|sponsor)$/.test(low)) return d.company;
  if (/^(name|full name|owner|owner name|party a|applicant|person|tenant|manager|partner)$/.test(low)) return d.name;
  if (/^(party b|buyer)$/.test(low)) return d.company;
  if (/address|location/.test(low)) return `Office ${d.unit}, ${d.community[0]}, Dubai`;
  if (/\d/.test(t)) return t.replace(/\d/g, () => String(Math.floor(d.seed() * 10)));
  return t;
});

// ---------- drawn parts ----------
const Guilloche: React.FC<{color: string; id: string; opacity?: number; dense?: boolean}> = ({color, id, opacity = 0.35, dense}) => (
  <svg style={{position: 'absolute', inset: 0, width: '100%', height: '100%', opacity}} preserveAspectRatio="none">
    <defs>
      <pattern id={id} width={dense ? 60 : 90} height={dense ? 26 : 38} patternUnits="userSpaceOnUse">
        <path d={dense ? 'M0 13 Q15 0 30 13 T60 13' : 'M0 19 Q22.5 0 45 19 T90 19'} fill="none" stroke={color} strokeWidth={1} />
        <path d={dense ? 'M0 13 Q15 26 30 13 T60 13' : 'M0 19 Q22.5 38 45 19 T90 19'} fill="none" stroke={color} strokeWidth={0.7} />
      </pattern>
    </defs>
    <rect width="100%" height="100%" fill={`url(#${id})`} />
  </svg>
);
const Rosette: React.FC<{size: number; color: string}> = ({size, color}) => ( // a plain ornament, not any authority's emblem
  <svg width={size} height={size} viewBox="0 0 100 100" style={{flex: 'none'}}>
    {Array.from({length: 12}, (_, i) => <ellipse key={i} cx={50} cy={50} rx={46} ry={14} fill="none" stroke={color} strokeWidth={1.4} transform={`rotate(${i * 15} 50 50)`} />)}
    <circle cx={50} cy={50} r={10} fill={color} />
  </svg>
);
export const Qr: React.FC<{size: number; seed: () => number; color?: string}> = ({size, seed, color = '#111'}) => {
  const N = 25, cell = size / N, finder = (x: number, y: number) => x < 7 && y < 7 || x >= N - 7 && y < 7 || x < 7 && y >= N - 7;
  const bits: Array<[number, number]> = [];
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) if (!finder(x, y) && seed() < 0.48) bits.push([x, y]);
  const F = ({x, y}: {x: number; y: number}) => (<g><rect x={x * cell} y={y * cell} width={7 * cell} height={7 * cell} fill={color} />
    <rect x={(x + 1) * cell} y={(y + 1) * cell} width={5 * cell} height={5 * cell} fill="#fff" /><rect x={(x + 2) * cell} y={(y + 2) * cell} width={3 * cell} height={3 * cell} fill={color} /></g>);
  return (<svg width={size} height={size} style={{background: '#fff', flex: 'none'}}>{bits.map(([x, y], k) => <rect key={k} x={x * cell} y={y * cell} width={cell + 0.3} height={cell + 0.3} fill={color} />)}
    <F x={0} y={0} /><F x={N - 7} y={0} /><F x={0} y={N - 7} /></svg>);
};
const Photo: React.FC<{w: number; h: number; tint?: string}> = ({w, h, tint = '#C9CED6'}) => (
  <svg width={w} height={h} viewBox="0 0 60 75" style={{flex: 'none', background: `linear-gradient(#EEF1F4, ${tint})`, borderRadius: 4}}>
    <circle cx={30} cy={28} r={12} fill="#8C949F" /><path d="M6 75c2-17 12-24 24-24s22 7 24 24z" fill="#8C949F" />
  </svg>
);
// Small and faint in the bottom-left corner (owner, 11 Dec, decision 196): the paper can still never pass as a real one,
// but the mark no longer dominates the page. The old props are accepted and ignored.
const Specimen: React.FC<{size?: number; color?: string; angle?: number}> = () => (
  <div style={{position: 'absolute', left: 20, bottom: 8, font: "700 17px 'Source Sans 3', sans-serif", letterSpacing: 4, color: '#C8001E70',
    whiteSpace: 'nowrap', pointerEvents: 'none', zIndex: 5}}>SPECIMEN</div>
);
/** English label left, Arabic label right, the value between: how UAE forms print a field. */
const Bi: React.FC<{en: string; ar: string; v: React.ReactNode; size?: number; line?: string; vAr?: string}> = ({en, ar, v, vAr, size = 21, line = '#00000022'}) => (
  <div style={{display: 'flex', alignItems: 'baseline', gap: 12, padding: '7px 0', borderBottom: `1px solid ${line}`, fontSize: size}}>
    <div style={{width: '30%', flex: 'none', color: '#5A6270'}}>{en}</div>
    <div style={{flex: 1, fontWeight: 600, minWidth: 0, display: 'flex', justifyContent: 'space-between', gap: 10}}>
      <span>{v}</span>{vAr ? <span dir="rtl" style={{font: `600 ${size}px ${ARABIC_SANS}`}}>{vAr}</span> : null}</div>
    <div dir="rtl" style={{width: '24%', flex: 'none', textAlign: 'right', color: '#5A6270', font: `400 ${size}px ${ARABIC_SANS}`}}>{ar}</div>
  </div>
);
const Sig: React.FC<{p: number; color?: string; w?: number}> = ({p, color = '#1F3A93', w = 220}) => (
  <svg width={w} height={w * 0.27} viewBox="0 0 260 70">
    <path d="M8 48c18-30 30-34 30-16 0 14-10 22-4 10 8-18 22-28 26-12 3 12 6 14 14-2 6-12 12-14 14 0 2 12 10 10 18-6 8-14 16-16 20 2 3 14 12 8 22-8 8-12 18-10 30-4 14 8 28 4 40 0"
      fill="none" stroke={color} strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" pathLength={1} strokeDasharray={1} strokeDashoffset={1 - p} />
  </svg>
);
const Seal: React.FC<{text: string; ar?: string; color: string; size?: number; style?: React.CSSProperties}> = ({text, ar, color, size = 150, style}) => (
  <div style={{position: 'absolute', width: size, height: size, borderRadius: size / 2, border: `5px double ${color}`, color, display: 'flex', flexDirection: 'column',
    alignItems: 'center', justifyContent: 'center', textAlign: 'center', lineHeight: 1.1, transform: 'rotate(-12deg)', padding: 14, opacity: 0.82, mixBlendMode: 'multiply', ...style}}>
    <div style={{font: `700 ${size / 8}px 'Source Sans 3', sans-serif`, textTransform: 'uppercase'}}>{text}</div>
    {ar ? <div dir="rtl" style={{font: `700 ${size / 8}px ${ARABIC_SANS}`, marginTop: 4}}>{ar}</div> : null}
  </div>
);
const head2 = (en: string, ar: string, color: string, size = 40, font = "'Source Serif 4', serif") => (
  <div style={{textAlign: 'center', color, margin: '6px 0 14px'}}>
    <div dir="rtl" style={{font: `700 ${size * 0.95}px ${ARABIC_FONT}`, lineHeight: 1.3}}>{ar}</div>
    <div style={{font: `700 ${size}px ${font}`, textTransform: 'uppercase', letterSpacing: 2, lineHeight: 1.1}}>{en}</div>
  </div>
);

type DP = {shot: Shot; d: DocData; sign: number};
const BASE: React.CSSProperties = {position: 'relative', overflow: 'hidden', color: '#1B2433', font: `400 21px 'Source Sans 3', sans-serif`, lineHeight: 1.4};

// ---------- the papers ----------
// Dubai title deed, redrawn against the real electronic certificate (decision 196; field list checked against a
// trustee centre's field-by-field guide): deed number / year, issue date, mortgage status and nature of ownership in a
// top band; the property description as a two-column grid (type, community, building, plot, municipality, unit, floor,
// parking, areas in sq m and sq ft, common area); "Owners and their shares"; QR, barcode and the digital-seal note.
const Cell: React.FC<{en: string; ar: string; v: React.ReactNode; vAr?: string; w?: string}> = ({en, ar, v, vAr, w = '50%'}) => (
  <div style={{width: w, boxSizing: 'border-box', padding: '7px 14px 8px', borderRight: '1px solid #9DB3A6', borderBottom: '1px solid #9DB3A6'}}>
    <div style={{display: 'flex', justifyContent: 'space-between', fontSize: 14, color: '#4F6359'}}><span>{en}</span><span dir="rtl" style={{fontFamily: ARABIC_SANS}}>{ar}</span></div>
    <div style={{display: 'flex', justifyContent: 'space-between', gap: 8, font: `600 20px 'Source Sans 3', sans-serif`}}><span>{v}</span>{vAr ? <span dir="rtl" style={{fontFamily: ARABIC_SANS}}>{vAr}</span> : null}</div>
  </div>
);
const Barcode: React.FC<{seed: () => number; w?: number; h?: number}> = ({seed, w = 260, h = 46}) => {
  const bars = React.useMemo(() => Array.from({length: 62}, () => 1 + Math.floor(seed() * 4)), [seed]);
  const total = bars.reduce((x, y) => x + y, 0); let x = 0;
  return <svg width={w} height={h}>{bars.map((bw, k) => { const r = <rect key={k} x={(x / total) * w} y={0} width={k % 2 ? 0 : (bw / total) * w} height={h} fill="#111" />; x += bw; return r; })}</svg>;
};
const TitleDeed: React.FC<DP> = ({shot, d, sign}) => {
  const sqm = +d.area, sqft = (sqm * 10.7639).toFixed(2), common = (sqm * 0.18).toFixed(2), deedNo = `${d.deed}/${d.issued.slice(-4)}`;
  return (
    <div style={{...BASE, width: 900, height: 1180, background: '#F1F5EE', padding: '34px 40px', border: '10px solid #DCE6DC', outline: '2px solid #2E6B4F', outlineOffset: -16}}>
      <Guilloche color="#2E6B4F" id="gdeed" opacity={0.2} dense />
      <div style={{position: 'relative', display: 'flex', alignItems: 'center', justifyContent: 'space-between', paddingBottom: 10, borderBottom: '3px double #2E6B4F'}}>
        <div style={{display: 'flex', alignItems: 'center', gap: 12}}><Rosette size={64} color="#2E6B4F" /><div style={{font: `600 19px 'Source Sans 3'`, lineHeight: 1.25, letterSpacing: 1}}>GOVERNMENT OF DUBAI<div dir="rtl" style={{font: `700 20px ${ARABIC_SANS}`, letterSpacing: 0}}>حكومة دبي</div></div></div>
        <div style={{display: 'flex', alignItems: 'center', gap: 12}}><div style={{font: `600 19px 'Source Sans 3'`, lineHeight: 1.25, textAlign: 'right', letterSpacing: 1}}>{(shot.seal || 'Land Department').toUpperCase()}<div dir="rtl" style={{font: `700 20px ${ARABIC_SANS}`, letterSpacing: 0}}>دائرة الأراضي والأملاك</div></div><Rosette size={64} color="#A8915A" /></div>
      </div>
      <div style={{position: 'relative'}}>{head2('Title Deed', 'شهادة ملكية عقار', '#1F4D39', 44)}</div>
      <div style={{position: 'relative', display: 'flex', flexWrap: 'wrap', background: '#FFFFFFD9', borderTop: '1px solid #9DB3A6', borderLeft: '1px solid #9DB3A6'}}>
        <Cell w="25%" en="Title Deed No." ar="رقم الشهادة" v={deedNo} />
        <Cell w="25%" en="Issue Date" ar="تاريخ الإصدار" v={d.issued} />
        <Cell w="25%" en="Mortgage Status" ar="حالة الرهن" v="Not mortgaged" />
        <Cell w="25%" en="Nature of Ownership" ar="نوع الملكية" v="Freehold" />
      </div>
      <div style={{position: 'relative', margin: '14px 0 0', background: '#2E6B4F', color: '#fff', padding: '6px 14px', display: 'flex', justifyContent: 'space-between', font: `700 19px 'Source Sans 3'`}}><span>Property Description</span><span dir="rtl" style={{fontFamily: ARABIC_SANS}}>وصف العقار</span></div>
      <div style={{position: 'relative', display: 'flex', flexWrap: 'wrap', background: '#FFFFFFD9', borderLeft: '1px solid #9DB3A6'}}>
        <Cell en="Property Type" ar="نوع العقار" v="Unit" vAr="وحدة" />
        <Cell en="Community" ar="المنطقة" v={d.community[0]} vAr={d.community[1]} />
        <Cell en="Building Name" ar="اسم المبنى" v={`Al Fulan Tower ${d.building}`} />
        <Cell en="Building No." ar="رقم المبنى" v={d.building} />
        <Cell en="Plot No." ar="رقم الأرض" v={d.plot} />
        <Cell en="Municipality No." ar="رقم البلدية" v={d.muni} />
        <Cell en="Property No." ar="رقم العقار" v={d.unit} />
        <Cell en="Floor No." ar="رقم الطابق" v={d.floor} />
        <Cell en="Area Sq Meter" ar="المساحة بالمتر المربع" v={d.area} />
        <Cell en="Area Sq Feet" ar="المساحة بالقدم المربع" v={sqft} />
        <Cell en="Common Area (sq m)" ar="المساحة المشتركة" v={common} />
        <Cell en="Parkings" ar="المواقف" v={`B1-${d.unit.slice(-2)}`} />
      </div>
      <div style={{position: 'relative', margin: '14px 0 0', background: '#2E6B4F', color: '#fff', padding: '6px 14px', display: 'flex', justifyContent: 'space-between', font: `700 19px 'Source Sans 3'`}}><span>Owners and their shares</span><span dir="rtl" style={{fontFamily: ARABIC_SANS}}>الملاك وحصصهم</span></div>
      <div style={{position: 'relative', background: '#FFFFFFD9', border: '1px solid #9DB3A6', borderTop: 'none'}}>
        <div style={{display: 'flex', padding: '5px 14px', fontSize: 14, color: '#4F6359', borderBottom: '1px solid #9DB3A6'}}><span style={{width: '16%'}}>Owner No.</span><span style={{width: '38%'}}>Name</span><span style={{width: '22%'}}>Nationality</span><span style={{flex: 1, textAlign: 'right'}}>Share (sq m)</span></div>
        <div style={{display: 'flex', padding: '8px 14px', font: `600 20px 'Source Sans 3'`, alignItems: 'baseline'}}><span style={{width: '16%'}}>{d.regNo}</span><span style={{width: '38%'}}>{d.name} <span dir="rtl" style={{font: `600 18px ${ARABIC_SANS}`, color: '#4F6359'}}>{d.nameAr}</span></span><span style={{width: '22%'}}>{d.nat[0]}</span><span style={{flex: 1, textAlign: 'right'}}>{d.area}</span></div>
      </div>
      <div style={{position: 'absolute', left: 40, right: 40, bottom: 34, display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between'}}>
        <div><Qr size={132} seed={d.seed} /></div>
        <div style={{textAlign: 'center', fontSize: 14, color: '#4F6359', maxWidth: 360}}>
          <Barcode seed={d.seed} /><div style={{font: `600 16px 'Source Sans 3'`, color: '#1B2433', letterSpacing: 2}}>{deedNo}</div>
          This certificate is issued electronically and carries a digital seal. Scan the code to verify it.
          <div dir="rtl" style={{fontFamily: ARABIC_SANS}}>صدرت هذه الشهادة إلكترونياً وتحمل ختماً رقمياً</div>
        </div>
        <div style={{textAlign: 'center'}}><Sig p={sign} w={190} /><div style={{fontSize: 15, borderTop: '1px solid #1B2433', paddingTop: 2}}>Registrar · المسجل</div></div>
      </div>
      <Specimen />
    </div>
  );
};

const Noc: React.FC<DP> = ({shot, d, sign}) => (
  <div style={{...BASE, width: 860, height: 1160, background: '#FFFFFF', padding: '0 0 40px'}}>
    <div style={{display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '26px 44px', background: '#0F3D5C', color: '#fff'}}>
      <div style={{display: 'flex', alignItems: 'center', gap: 14}}>
        <div style={{width: 62, height: 62, borderRadius: 10, border: '3px solid #E2B857', display: 'flex', alignItems: 'center', justifyContent: 'center', font: `700 30px 'Source Serif 4'`, color: '#E2B857'}}>AF</div>
        <div style={{font: `700 26px 'Source Sans 3'`}}>{shot.seal || d.developer}</div>
      </div>
      <div dir="rtl" style={{font: `700 26px ${ARABIC_SANS}`}}>{d.developerAr}</div>
    </div>
    <div style={{padding: '24px 44px 0'}}>
      <div style={{display: 'flex', justifyContent: 'space-between', fontSize: 19, color: '#5A6270'}}><span>Ref: NOC/{d.ref}</span><span>Date: {d.issued}</span><span dir="rtl" style={{fontFamily: ARABIC_SANS}}>التاريخ: {d.issued}</span></div>
      {head2('No Objection Certificate', 'شهادة عدم ممانعة', '#0F3D5C', 38)}
      <div style={{display: 'flex', justifyContent: 'space-between', fontWeight: 600, marginBottom: 12}}><span>To: Dubai Land Department</span><span dir="rtl" style={{fontFamily: ARABIC_SANS}}>إلى: دائرة الأراضي والأملاك</span></div>
      <div style={{display: 'flex', gap: 30}}>
        <p style={{flex: 1, margin: 0, fontSize: 19}}>{shot.docBody ? fill(shot.docBody, d) : `We, ${d.developer}, have no objection to the transfer of Unit ${d.unit}, Building ${d.building}, Plot ${d.plot}, ${d.community[0]}, from ${d.name} to ${d.company}. All service charges are paid up to ${d.issued}.`}</p>
        <p dir="rtl" style={{flex: 1, margin: 0, font: `400 19px ${ARABIC_SANS}`, lineHeight: 1.6}}>{`نحن، ${d.developerAr}، لا مانع لدينا من نقل ملكية الوحدة رقم ${d.unit} في ${d.community[1]} من ${d.nameAr} إلى ${d.companyAr}، وقد تم سداد جميع رسوم الخدمات.`}</p>
      </div>
      <div style={{marginTop: 16, border: '1px solid #0F3D5C33', padding: '4px 16px'}}>
        <Bi en="Owner" ar="المالك" v={d.name} vAr={d.nameAr} />
        <Bi en="Unit / Plot" ar="الوحدة / الأرض" v={`${d.unit} / ${d.plot}`} />
        <Bi en="Valid until" ar="صالحة حتى" v={d.expires.replace(/\/\d{4}$/, (y) => y)} line="transparent" />
      </div>
      <div style={{fontSize: 16, color: '#5A6270', marginTop: 12}}>This NOC is valid for 30 days from the date of issue. · هذه الشهادة صالحة لمدة ٣٠ يوماً</div>
    </div>
    <div style={{position: 'absolute', left: 44, bottom: 48}}><Sig p={sign} /><div style={{fontSize: 17, borderTop: '1px solid #1B2433', paddingTop: 4}}>Authorised signatory · المفوض بالتوقيع</div></div>
    <Seal text={shot.seal || d.developer} ar={d.developerAr} color="#1F3A93" style={{right: 210, bottom: 40}} />
    <div style={{position: 'absolute', right: 44, bottom: 48}}><Qr size={130} seed={d.seed} /></div>
    <Specimen />
  </div>
);

// Dubai trade licence, redrawn to the structure of the licence the Department of Economy and Tourism issues (decision
// 196): License Details (licence, register, chamber and D-U-N-S numbers, names, legal type, dates), License Members
// with nationality, role and shares, License Activities, Address, Remarks, then the print line and the verification code.
const TEAL = '#0E5A6E';
const LCell: React.FC<{en: string; ar: string; v: React.ReactNode; w?: string}> = ({en, ar, v, w = '50%'}) => (
  <div style={{width: w, boxSizing: 'border-box', display: 'flex', alignItems: 'baseline', gap: 8, padding: '6px 12px', borderBottom: '1px solid #C9D6DA'}}>
    <span style={{fontSize: 14.5, color: '#4D5E66', whiteSpace: 'nowrap'}}>{en}</span>
    <span style={{flex: 1, font: `600 17.5px 'Source Sans 3', sans-serif`, textAlign: 'center', minWidth: 0}}>{v}</span>
    <span dir="rtl" style={{font: `400 14.5px ${ARABIC_SANS}`, color: '#4D5E66', whiteSpace: 'nowrap'}}>{ar}</span>
  </div>
);
const LBar: React.FC<{en: string; ar: string}> = ({en, ar}) => (
  <div style={{display: 'flex', justifyContent: 'space-between', background: TEAL, color: '#fff', padding: '4px 12px', font: `700 17px 'Source Sans 3', sans-serif`, marginTop: 10}}>
    <span>{en}</span><span dir="rtl" style={{fontFamily: ARABIC_SANS}}>{ar}</span></div>
);
const TradeLicence: React.FC<DP> = ({shot, d, sign}) => {
  const acts = (shot.docFields?.length ? shot.docFields.map((x) => fill(x.split(':').pop() || x, d)) : ['General Trading', 'Import & Export', 'Management Consultancy']).slice(0, 3);
  const box: React.CSSProperties = {border: '1px solid #C9D6DA', borderTop: 'none', background: '#FFFFFFD9', display: 'flex', flexWrap: 'wrap'};
  return (
    <div style={{...BASE, width: 880, height: 1240, background: '#FFFFFF'}}>
      <Guilloche color="#7FA8B8" id="gtl" opacity={0.16} dense />
      <div style={{position: 'relative', height: 14, background: `linear-gradient(90deg,${TEAL},#2B8A8F 60%,#C9A24A)`}} />
      <div style={{position: 'relative', padding: '16px 40px 0'}}>
        <div style={{display: 'flex', alignItems: 'center', justifyContent: 'space-between'}}>
          <div style={{display: 'flex', alignItems: 'center', gap: 10}}><Rosette size={58} color="#8A2A2A" /><div style={{font: `700 12px 'Source Sans 3'`, letterSpacing: 1, lineHeight: 1.2}}><div dir="rtl" style={{font: `700 20px ${ARABIC_SANS}`, letterSpacing: 0}}>حكومة دبي</div>GOVERNMENT OF DUBAI</div></div>
          <div style={{display: 'flex', alignItems: 'center', gap: 10}}><div style={{textAlign: 'right', font: `600 14px 'Source Sans 3'`, lineHeight: 1.2}}><div dir="rtl" style={{font: `700 19px ${ARABIC_SANS}`}}>دائرة الاقتصاد والسياحة</div>{shot.seal || 'Department of Economy and Tourism'}</div><Rosette size={58} color={TEAL} /></div>
        </div>
        {head2('Commercial License', 'رخصة تجارية', TEAL, 34)}
        <LBar en="License Details" ar="تفاصيل الرخصة" />
        <div style={box}>
          <LCell en="License No." ar="رقم الرخصة" v={d.licence} /><LCell en="Main License No." ar="رقم الرخصة الأم" v={d.licence} />
          <LCell w="100%" en="Company Name" ar="اسم الشركة" v={<>{d.trade} <span dir="rtl" style={{fontFamily: ARABIC_SANS}}>· {d.tradeAr}</span></>} />
          <LCell w="100%" en="Trade Name" ar="الاسم التجاري" v={d.trade} />
          <LCell en="Legal Type" ar="الشكل القانوني" v="Limited Liability Company (LLC)" /><LCell en="Register No." ar="رقم السجل التجاري" v={d.regNo} />
          <LCell en="Issue Date" ar="تاريخ الإصدار" v={d.issued} /><LCell en="Expiry Date" ar="تاريخ الانتهاء" v={d.expires} />
          <LCell en="D&B D-U-N-S® No." ar="الرقم العالمي" v={d.uid} /><LCell en="DCCI No." ar="عضوية الغرفة" v={d.deed} />
        </div>
        <LBar en="License Members" ar="أطراف الرخصة" />
        <div style={{...box, display: 'block'}}>
          <div style={{display: 'flex', padding: '4px 12px', fontSize: 13.5, color: '#4D5E66', borderBottom: '1px solid #C9D6DA'}}><span style={{width: '12%'}}>No.</span><span style={{width: '34%'}}>Name</span><span style={{width: '22%'}}>Nationality</span><span style={{width: '18%'}}>Role</span><span style={{flex: 1, textAlign: 'right'}}>Shares</span></div>
          {[[d.regNo, d.name, d.nat[0], 'Manager', `${d.split[0]}%`], [String(+d.regNo + 7), d.name2, d.nat2[0], 'Partner', `${d.split[1]}%`]].map((r, k) => (
            <div key={k} style={{display: 'flex', padding: '6px 12px', font: `600 17px 'Source Sans 3'`, borderBottom: k ? 'none' : '1px solid #E1E9EB'}}><span style={{width: '12%'}}>{r[0]}</span><span style={{width: '34%'}}>{r[1]}</span><span style={{width: '22%'}}>{r[2]}</span><span style={{width: '18%'}}>{r[3]}</span><span style={{flex: 1, textAlign: 'right'}}>{r[4]}</span></div>))}
        </div>
        <LBar en="License Activities" ar="نشاط الرخصة التجارية" />
        <div style={{...box, display: 'block'}}>{acts.map((a, k) => (
          <div key={k} style={{padding: '5px 12px', borderTop: k ? '1px solid #E1E9EB' : 'none', font: `600 17px 'Source Sans 3'`}}>{a} <span style={{color: '#4D5E66', fontWeight: 400}}>({String(4610000 + k * 1201 + (+d.licence % 97))})</span></div>))}</div>
        <LBar en="Address" ar="العنوان" />
        <div style={box}>
          <LCell en="Phone No." ar="تليفون" v="+971 4 000 0000" /><LCell en="Mobile No." ar="هاتف متحرك" v="+971 50 000 0000" />
          <LCell en="P.O. Box" ar="صندوق بريد" v={d.deed.slice(0, 5)} /><LCell en="Parcel ID" ar="رقم القطعة" v={d.plot} />
          <LCell w="100%" en="Email" ar="البريد الإلكتروني" v="info@alfulan.example" />
          <LCell w="100%" en="Address" ar="العنوان" v={`Office ${d.unit}, Al Fulan Tower ${d.building}, ${d.community[0]}, Dubai`} />
        </div>
      </div>
      <div style={{position: 'absolute', left: 40, right: 40, bottom: 30, display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between'}}>
        <Qr size={112} seed={d.seed} />
        <div style={{textAlign: 'center', fontSize: 13.5, color: '#4D5E66'}}><Barcode seed={d.seed} w={230} h={38} /><div>Print Date <b>{d.issued}</b> · Receipt No. <b>{d.ref.replace('/', '')}</b></div>
          <div dir="rtl" style={{fontFamily: ARABIC_SANS}}>وثيقة إلكترونية معتمدة وصادرة بدون توقيع</div></div>
        <div style={{textAlign: 'center'}}><Sig p={sign} w={170} /><div style={{fontSize: 14, borderTop: '1px solid #1B2433'}}>Licensing · الترخيص</div></div>
      </div>
      <Specimen />
    </div>
  );
};

const Moa: React.FC<DP> = ({shot, d, sign}) => {
  // a story about share classes shows a paper with classes: two partners, one class each (frame review, 22 Dec)
  const classes = /\bclass(es)?\b/i.test(`${shot.docBody ?? ''} ${(shot.docFields ?? []).join(' ')}`);
  const arts: Array<[string, string, string, string]> = classes ? [
    ['Article (1) Name', `The name of the company is ${d.trade}.`, 'المادة (١) الاسم', `اسم الشركة ${d.tradeAr}.`],
    ['Article (2) Capital', `AED ${d.rent}, divided into Class A shares and Class B shares.`, 'المادة (٢) رأس المال', `${d.rent} درهم، مقسمة إلى حصص الفئة (أ) وحصص الفئة (ب).`],
    ['Article (3) Class A shares', `Held by ${d.name}, ${d.nat[0]}: ${d.split[0]}% of the capital.`, 'المادة (٣) حصص الفئة (أ)', `يملكها ${d.nameAr}، ${d.nat[1]}: ${d.split[0]}٪ من رأس المال.`],
    ['Article (4) Class B shares', `Held by ${d.name2}, ${d.nat2[0]}: ${d.split[1]}% of the capital.`, 'المادة (٤) حصص الفئة (ب)', `تملكها ${d.name2Ar}، ${d.nat2[1]}: ${d.split[1]}٪ من رأس المال.`],
    ['Article (5) Rights of each class', 'Each class carries its own rights to profit and to voting, as written in this memorandum.', 'المادة (٥) حقوق كل فئة', 'لكل فئة حقوقها الخاصة في الأرباح والتصويت كما هو مبين في هذا العقد.'],
  ] : [
    ['Article (1) Name', `The name of the company is ${d.company}.`, 'المادة (١) الاسم', `اسم الشركة ${d.companyAr}.`],
    ['Article (2) Legal form', 'A company limited by shares, owned by the partners below.', 'المادة (٢) الشكل القانوني', 'شركة محدودة بالأسهم يملكها الشركاء المذكورون أدناه.'],
    ['Article (3) Objects', 'To hold shares and property and to invest in companies.', 'المادة (٣) الأغراض', 'تملك الأسهم والعقارات والاستثمار في الشركات.'],
    ['Article (4) Capital', `AED ${d.rent} divided into ${+d.rent.replace(/,/g, '') / 1000} shares of AED 1,000 each.`, 'المادة (٤) رأس المال', `${d.rent} درهم مقسمة إلى أسهم قيمة كل منها ١٠٠٠ درهم.`],
    ['Article (5) Partners', `${d.name}, ${d.nat[0]}, 100% of the shares.`, 'المادة (٥) الشركاء', `${d.nameAr}، ${d.nat[1]}، ١٠٠٪ من الأسهم.`],
  ];
  return (
    <div style={{...BASE, width: 880, height: 1180, background: '#FFFEFB', padding: '40px 44px', border: '1px solid #00000022'}}>
      <div style={{display: 'flex', justifyContent: 'space-between', fontSize: 18, color: '#5A6270'}}><span>{shot.seal || 'Registrar of Companies'} · {d.moaNo}</span><span dir="rtl" style={{fontFamily: ARABIC_SANS}}>مسجل الشركات</span></div>
      {head2('Memorandum of Association', 'عقد التأسيس', '#1B2433', 36)}
      <div style={{textAlign: 'center', fontWeight: 600, marginBottom: 14}}>{classes ? d.trade : d.company} · <span dir="rtl" style={{fontFamily: ARABIC_SANS}}>{classes ? d.tradeAr : d.companyAr}</span></div>
      {arts.map(([en, ent, ar, art], k) => (
        <div key={k} style={{display: 'flex', gap: 26, padding: '10px 0', borderTop: '1px solid #00000018'}}>
          <div style={{flex: 1, fontSize: 19}}><b>{en}</b><br />{ent}</div>
          <div dir="rtl" style={{flex: 1, font: `400 19px ${ARABIC_SANS}`, lineHeight: 1.55}}><b>{ar}</b><br />{art}</div>
        </div>))}
      <div style={{position: 'absolute', left: 44, right: 44, bottom: 40, display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between'}}>
        <div><Sig p={sign} /><div style={{fontSize: 16, borderTop: '1px solid #1B2433'}}>Partner · {d.name}</div></div>
        <div style={{fontSize: 16, color: '#5A6270', textAlign: 'center'}}>Signed before the notary on {d.issued}<div dir="rtl" style={{fontFamily: ARABIC_SANS}}>وُقّع أمام الكاتب العدل</div></div>
      </div>
      <Seal text="Notary Public" ar="الكاتب العدل" color="#7A2E8F" size={150} style={{right: 60, bottom: 110}} />
      <Specimen />
    </div>
  );
};

const EmiratesId: React.FC<DP> = ({d, sign}) => (
  <div style={{...BASE, width: 940, height: 594, borderRadius: 34, background: 'linear-gradient(135deg,#E8F1EC 0%,#D9E9EF 45%,#F1E6D2 100%)', boxShadow: '0 30px 80px #0004', padding: '30px 38px'}}>
    <Guilloche color="#3F8A7A" id="geid" opacity={0.28} dense />
    <div style={{position: 'absolute', right: -60, top: 60, width: 420, height: 420, borderRadius: 210, border: '2px solid #3F8A7A33', boxShadow: 'inset 0 0 0 30px #3F8A7A0d'}} />
    <div style={{position: 'relative', display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start'}}>
      <div><div style={{font: `700 24px 'Source Sans 3'`, letterSpacing: 1}}>UNITED ARAB EMIRATES</div><div style={{fontSize: 13.5, color: '#3F5B55', letterSpacing: 0.3}}>FEDERAL AUTHORITY FOR IDENTITY, CITIZENSHIP, CUSTOMS &amp; PORT SECURITY</div><div style={{font: `600 19px 'Source Sans 3'`, color: '#22433C', marginTop: 4}}>Resident Identity Card</div></div>
      <div dir="rtl" style={{textAlign: 'right'}}><div style={{font: `700 26px ${ARABIC_SANS}`}}>الإمارات العربية المتحدة</div><div style={{font: `400 14px ${ARABIC_SANS}`, color: '#3F5B55'}}>الهيئة الاتحادية للهوية والجنسية والجمارك وأمن المنافذ</div><div style={{font: `700 19px ${ARABIC_SANS}`, color: '#22433C', marginTop: 2}}>بطاقة هوية</div></div>
    </div>
    <div style={{position: 'relative', display: 'flex', gap: 28, marginTop: 10}}>
      <div style={{display: 'flex', flexDirection: 'column', gap: 14, alignItems: 'center'}}>
        <Photo w={200} h={250} />
      </div>
      <div style={{flex: 1, fontSize: 20, lineHeight: 1.3}}>
        <div style={{color: '#3F5B55', fontSize: 16}}>ID Number · رقم الهوية</div>
        <div style={{font: `700 34px 'Source Sans 3'`, letterSpacing: 2, marginBottom: 10}}>{d.eid}</div>
        <div style={{color: '#3F5B55', fontSize: 16}}>Name</div><div style={{fontWeight: 700, fontSize: 25}}>{d.name}</div>
        <div dir="rtl" style={{font: `700 25px ${ARABIC_SANS}`, textAlign: 'right', marginTop: -32}}>{d.nameAr}</div>
        <div style={{display: 'flex', gap: 30, marginTop: 10}}>
          <div><div style={{color: '#3F5B55', fontSize: 16}}>Date of Birth</div><b>{d.dob}</b></div>
          <div><div style={{color: '#3F5B55', fontSize: 16}}>Nationality</div><b>{d.nat[0]}</b></div>
          <div><div style={{color: '#3F5B55', fontSize: 16}}>Sex</div><b>M</b></div>
        </div>
        <div style={{display: 'flex', gap: 30, marginTop: 8}}>
          <div><div style={{color: '#3F5B55', fontSize: 16}}>Issuing Date</div><b>{d.issued}</b></div>
          <div><div style={{color: '#3F5B55', fontSize: 16}}>Expiry Date</div><b>{d.expires}</b></div>
        </div>
        <div style={{marginTop: 6, display: 'flex', alignItems: 'center', gap: 10}}><span style={{color: '#3F5B55', fontSize: 16}}>Signature</span><Sig p={sign} w={170} color="#222" /></div>
      </div>
      <div style={{position: 'absolute', right: 10, bottom: 10, opacity: 0.35}}><Photo w={70} h={88} /></div>
    </div>
    <Specimen size={110} color="#C8001E2E" angle={-18} />
  </div>
);

const Visa: React.FC<DP> = ({shot, d, sign}) => (
  <div style={{...BASE, width: 880, height: 1230, background: '#FFFFFF', padding: '30px 44px'}}>
    <Guilloche color="#B79A5B" id="gvisa" opacity={0.16} />
    <div style={{position: 'relative', display: 'flex', alignItems: 'center', justifyContent: 'space-between', borderBottom: '3px solid #8C1C2B', paddingBottom: 12}}>
      <div style={{font: `600 21px 'Source Sans 3'`, lineHeight: 1.3}}>United Arab Emirates<br /><span style={{fontSize: 15}}>{shot.seal || 'Federal Authority for Identity, Citizenship, Customs & Port Security'}</span></div>
      <Rosette size={74} color="#8C1C2B" />
      <div dir="rtl" style={{font: `700 22px ${ARABIC_SANS}`, textAlign: 'right', lineHeight: 1.4}}>الإمارات العربية المتحدة<br /><span style={{fontSize: 16}}>الهيئة الاتحادية للهوية والجنسية والجمارك وأمن المنافذ</span></div>
    </div>
    <div style={{position: 'relative'}}>{head2('Residence', 'إقامة', '#8C1C2B', 42)}</div>
    <div style={{position: 'relative', display: 'flex', gap: 24}}>
      <div style={{flex: 1, background: '#FFFFFFCC'}}>
        <Bi en="ID Number" ar="رقم الهوية" v={d.eid} size={20} />
        <Bi en="File No." ar="رقم الملف" v={d.file} size={20} />
        <Bi en="U.I.D. No." ar="الرقم الموحد" v={d.uid} size={20} />
        <Bi en="Passport No." ar="رقم الجواز" v={d.passport} size={20} />
      </div>
      <Photo w={170} h={212} />
    </div>
    <div style={{position: 'relative', background: '#FFFFFFCC', marginTop: 6}}>
      <Bi en="Full Name" ar="الاسم" v={d.name} vAr={d.nameAr} size={20} />
      <Bi en="Nationality" ar="الجنسية" v={d.nat[0]} vAr={d.nat[1]} size={20} />
      <Bi en="Profession" ar="المهنة" v={shot.docFields?.[0] ? fill(shot.docFields[0].split(':').pop() || '', d).trim() : 'Partner'} vAr="شريك" size={20} />
      <Bi en="Sponsor" ar="الكفيل" v={d.company} vAr={d.companyAr} size={20} />
      <Bi en="Place of Issue" ar="مكان الإصدار" v="Dubai" vAr="دبي" size={20} />
      <Bi en="Accompanied by" ar="المرافقون" v="-" size={20} />
      <Bi en="Issue Date" ar="تاريخ الإصدار" v={d.issued} size={20} />
      <Bi en="Expiry Date" ar="تاريخ الانتهاء" v={d.expires.replace(/\d{4}$/, (y) => String(+y + 1))} size={20} line="transparent" />
    </div>
    <div style={{position: 'absolute', left: 44, right: 44, bottom: 36, display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between'}}>
      <Qr size={150} seed={d.seed} />
      <div style={{fontSize: 15, color: '#5A6270', maxWidth: 360, textAlign: 'center'}}>Electronic visa. Valid with the passport shown.<div dir="rtl" style={{fontFamily: ARABIC_SANS}}>تأشيرة إلكترونية صالحة مع جواز السفر</div></div>
      <div style={{textAlign: 'center'}}><Sig p={sign} w={180} /><div style={{fontSize: 16, borderTop: '1px solid #1B2433'}}>Director · المدير</div></div>
    </div>
    <Specimen />
  </div>
);

const Box: React.FC<{en: string; ar: string; v: string; w?: string}> = ({en, ar, v, w = '50%'}) => (
  <div style={{width: w, padding: '5px 10px', border: '1px solid #9AA3AD', boxSizing: 'border-box', marginRight: -1, marginBottom: -1}}>
    <div style={{display: 'flex', justifyContent: 'space-between', fontSize: 14, color: '#5A6270'}}><span>{en}</span><span dir="rtl" style={{fontFamily: ARABIC_SANS}}>{ar}</span></div>
    <div style={{fontWeight: 600, fontSize: 19, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis'}}>{v}</div>
  </div>
);
const Band: React.FC<{en: string; ar: string}> = ({en, ar}) => (
  <div style={{display: 'flex', justifyContent: 'space-between', background: '#5B6770', color: '#fff', padding: '5px 12px', fontWeight: 700, fontSize: 18, marginTop: 12}}>
    <span>{en}</span><span dir="rtl" style={{fontFamily: ARABIC_SANS}}>{ar}</span></div>
);
// Dubai unified tenancy contract, redrawn from the Land Department's own blank form (dubailand.gov.ae, "Ejari unified
// tenancy contract"; decision 196): the same sections, field names and order, navy section bars, dotted fill-in lines
// with the English label on the left and the Arabic on the right, the usage tick boxes and the two signature boxes.
const NAVY = '#232B56';
const Dot: React.FC<{en: string; ar: string; v?: React.ReactNode; w?: string; note?: boolean}> = ({en, ar, v, w = '100%', note}) => (
  <div style={{width: w, boxSizing: 'border-box', padding: '0 10px', height: 34, display: 'flex', alignItems: 'flex-end', gap: 8, position: 'relative'}}>
    <span style={{fontSize: 15, color: '#2A2F45', whiteSpace: 'nowrap'}}>{en}</span>
    <span style={{flex: 1, borderBottom: '2px dotted #9AA0B4', font: `600 17px 'Source Sans 3', sans-serif`, color: '#10152E', paddingLeft: 8, lineHeight: 1.1, whiteSpace: 'nowrap', overflow: 'hidden'}}>{v}</span>
    <span dir="rtl" style={{font: `400 15px ${ARABIC_SANS}`, color: '#2A2F45', whiteSpace: 'nowrap', lineHeight: 1.1}}>{ar}</span>
    {note ? <span style={{position: 'absolute', left: 92, bottom: -11, fontSize: 9.5, color: '#4A5068'}}>Incase of a Company</span> : null}
  </div>
);
const Bar: React.FC<{en: string; ar: string}> = ({en, ar}) => (
  <div style={{display: 'flex', justifyContent: 'space-between', alignItems: 'center', background: NAVY, color: '#fff', padding: '0 12px', height: 34, font: `600 18px 'Source Sans 3', sans-serif`}}>
    <span>{en}</span><span dir="rtl" style={{fontFamily: ARABIC_SANS}}>{ar}</span></div>
);
const Sect: React.FC<{en: string; ar: string; children: React.ReactNode}> = ({en, ar, children}) => (
  <div style={{marginTop: 9}}><Bar en={en} ar={ar} /><div style={{border: '1px solid #D5D8E2', borderTop: 'none', padding: '0 0 10px', display: 'flex', flexWrap: 'wrap', position: 'relative'}}>{children}</div></div>
);
const Ejari: React.FC<DP> = ({shot, d, sign}) => {
  const rent = +d.rent.replace(/,/g, ''), tick = (on: boolean) => <span style={{display: 'inline-block', width: 15, height: 15, borderRadius: 8, border: `2px solid ${NAVY}`, background: on ? NAVY : 'transparent', verticalAlign: -2, marginRight: 6}} />;
  return (
    <div style={{...BASE, width: 880, height: 1240, background: '#FFFFFF', padding: '26px 40px'}}>
      <div style={{position: 'absolute', left: 0, right: 0, top: 430, textAlign: 'center', font: `700 150px ${ARABIC_SANS}`, color: '#232B5609', pointerEvents: 'none'}} dir="rtl">إيجاري</div>
      <div style={{display: 'flex', alignItems: 'center', justifyContent: 'space-between', height: 78}}>
        <div style={{display: 'flex', alignItems: 'center', gap: 10}}><div style={{lineHeight: 1.15}}><div dir="rtl" style={{font: `700 21px ${ARABIC_SANS}`, letterSpacing: 2}}>حكومة دبي</div><div style={{font: `700 11px 'Source Sans 3'`, letterSpacing: 1}}>GOVERNMENT OF DUBAI</div></div><Rosette size={62} color="#8A2A2A" /></div>
        <div style={{display: 'flex', alignItems: 'center', gap: 10}}><div style={{lineHeight: 1.15, textAlign: 'right'}}><div dir="rtl" style={{font: `700 21px ${ARABIC_SANS}`}}>دائرة الأراضي والأملاك</div><div style={{font: `600 17px 'Source Sans 3'`, letterSpacing: 2}}>{shot.seal || 'Land Department'}</div></div><Rosette size={62} color="#2E6B4F" /></div>
      </div>
      <div style={{margin: '8px -40px 0', background: '#F3F3F5', height: 66, display: 'flex', alignItems: 'center', justifyContent: 'center', position: 'relative'}}>
        <div style={{position: 'absolute', left: 30, bottom: 14, width: 250}}><Dot en="Date" ar="التاريخ" v={d.issued} /></div>
        <div style={{textAlign: 'center', color: NAVY, lineHeight: 1.05}}><div dir="rtl" style={{font: `700 24px ${ARABIC_SANS}`, letterSpacing: 6}}>عقد إيجار</div><div style={{font: `600 22px 'Source Sans 3'`, letterSpacing: 2}}>TENANCY CONTRACT</div></div>
      </div>
      <Sect en="Owner / Lessor Information" ar="معلومات المالك/ المؤجر">
        <Dot en="Owner's Name" ar="اسم المالك" v={d.name} /><Dot en="Lessor's Name" ar="اسم المؤجر" v={d.name} />
        <Dot en="Lessor's Emirates ID" ar="الهوية الإماراتية للمؤجر" v={d.eid} />
        <Dot w="50%" en="License No." ar="رقم الرخصة" note /><Dot w="50%" en="Licensing Authority" ar="سلطة الترخيص" />
        <Dot en="Lessor's Email" ar="البريد الإلكتروني للمؤجر" v="lessor@example.ae" /><Dot en="Lessor's Phone" ar="رقم هاتف المؤجر" v="+971 50 000 0000" />
      </Sect>
      <Sect en="Tenant Information" ar="معلومات المستأجر">
        <Dot en="Tenant's Name" ar="اسم المستأجر" v={d.name2} /><Dot en="Tenant's Emirates ID" ar="الهوية الإماراتية للمستأجر" v={d.eid.replace(/-(\d{7})-/, (_, x) => `-${String(+x + 4137).padStart(7, '0').slice(-7)}-`)} />
        <Dot w="50%" en="License No." ar="رقم الرخصة" note /><Dot w="50%" en="Licensing Authority" ar="سلطة الترخيص" />
        <Dot en="Tenant's Email" ar="البريد الإلكتروني للمستأجر" v="tenant@example.ae" /><Dot en="Tenant's Phone" ar="رقم هاتف المستأجر" v="+971 50 000 0001" />
      </Sect>
      <Sect en="Property Information" ar="معلومات العقار">
        <div style={{width: '100%', height: 34, display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', padding: '0 10px', fontSize: 15, color: '#2A2F45'}}>
          <span>Property Usage</span><span>{tick(false)}Industrial <span dir="rtl" style={{fontFamily: ARABIC_SANS}}>صناعي</span></span><span>{tick(false)}Commercial <span dir="rtl" style={{fontFamily: ARABIC_SANS}}>تجاري</span></span>
          <span>{tick(true)}Residential <span dir="rtl" style={{fontFamily: ARABIC_SANS}}>سكني</span></span><span dir="rtl" style={{fontFamily: ARABIC_SANS}}>استخدام العقار</span></div>
        <Dot w="50%" en="Plot No." ar="رقم الأرض" v={d.plot} /><Dot w="50%" en="Makani No." ar="رقم مكاني" v={`${d.licence.slice(0, 5)} ${d.deed.slice(0, 5)}`} />
        <Dot w="50%" en="Building Name" ar="اسم المبنى" v={`Al Fulan Tower ${d.building}`} /><Dot w="50%" en="Property No." ar="رقم العقار" v={d.unit} />
        <Dot w="50%" en="Property Type" ar="نوع الوحدة" v="Apartment" /><Dot w="50%" en="Property Area (s.m)" ar="مساحة العقار (متر مربع)" v={d.area} />
        <Dot w="50%" en="Location" ar="الموقع" v={d.community[0]} /><Dot w="50%" en="Premises No. (DEWA)" ar="رقم المبنى (ديوا)" v={d.uid} />
      </Sect>
      <Sect en="Contract Information" ar="معلومات العقد">
        <Dot w="50%" en="Contract Period" ar="فترة العقد" v={`${d.issued}  -  ${d.expires}`} /><Dot w="50%" en="Contract Value" ar="قيمة العقد" v={`AED ${d.rent}`} />
        <Dot w="50%" en="Annual Rent" ar="الايجار السنوي" v={`AED ${d.rent}`} /><Dot w="50%" en="Security Deposit Amount" ar="مبلغ التأمين" v={`AED ${(rent * 0.05).toLocaleString('en-US')}`} />
        <Dot en="Mode of Payment" ar="طريقة الدفع" v="4 cheques" />
      </Sect>
      <div style={{marginTop: 9}}><Bar en="Signatures" ar="التوقيعات" /></div>
      <div style={{display: 'flex', gap: 10, marginTop: 6}}>
        {[['Tenant Signature', 'توقيع المستأجر'], ["Lessor's Signature", 'توقيع المؤجر']].map(([en, ar], k) => (
          <div key={k} style={{flex: 1, border: '1px solid #D5D8E2', height: 88, position: 'relative'}}>
            <div style={{position: 'absolute', left: 60, top: 4}}><Sig p={k ? sign : Math.min(1, sign * 1.3)} w={190} /></div>
            <div style={{position: 'absolute', left: 8, right: 8, bottom: 6, display: 'flex', justifyContent: 'space-between', fontSize: 14, color: '#2A2F45'}}>
              <span>{en} <span dir="rtl" style={{fontFamily: ARABIC_SANS}}>{ar}</span></span><span>Date <b>{d.issued}</b> <span dir="rtl" style={{fontFamily: ARABIC_SANS}}>التاريخ</span></span></div></div>))}
      </div>
      <Specimen />
    </div>
  );
};

/** Register of members: the people who own the company's shares (individuals by default - "Fulan" and "Fulana"). */
const ShareRegister: React.FC<DP> = ({shot, d, sign}) => {
  const total = +d.rent.replace(/,/g, '') / 1000;
  const rows: Array<[string, string, string, string, number]> = [
    [d.name, d.nameAr, d.nat[0], d.passport, d.split[0]], [d.name2, d.name2Ar, d.nat2[0], `${d.passport[0]}${String(+d.passport.slice(1) + 4137).padStart(7, '0')}`, d.split[1]]];
  const cell: React.CSSProperties = {padding: '10px 12px', borderTop: '1px solid #1B243322', fontSize: 19};
  return (
    <div style={{...BASE, width: 880, height: 880, background: '#FFFEFB', padding: '40px 44px', border: '1px solid #00000022'}}>
      <Guilloche color="#8A7A55" id="gsr" opacity={0.12} />
      <div style={{position: 'relative', display: 'flex', justifyContent: 'space-between', fontSize: 18, color: '#5A6270'}}>
        <span>{shot.seal || 'Registrar of Companies'} · Reg. No. {d.regNo}</span><span dir="rtl" style={{fontFamily: ARABIC_SANS}}>مسجل الشركات</span></div>
      <div style={{position: 'relative'}}>{head2('Register of Members', 'سجل المساهمين', '#1B2433', 38)}</div>
      <div style={{position: 'relative', textAlign: 'center', fontWeight: 600, marginBottom: 18}}>{d.company} · <span dir="rtl" style={{fontFamily: ARABIC_SANS}}>{d.companyAr}</span></div>
      <div style={{position: 'relative', border: '1px solid #1B243344', background: '#FFFFFFD0'}}>
        <div style={{display: 'grid', gridTemplateColumns: '2.3fr 1.3fr 1.3fr 0.9fr', background: '#1B2433', color: '#fff', fontWeight: 700, fontSize: 17}}>
          {['Shareholder · المساهم', 'Nationality', 'Passport No.', 'Shares'].map((h, k) => <div key={k} style={{padding: '8px 12px'}}>{h}</div>)}</div>
        {rows.map(([n, nAr, nat, pp, pc], k) => (
          <div key={k} style={{display: 'grid', gridTemplateColumns: '2.3fr 1.3fr 1.3fr 0.9fr'}}>
            <div style={cell}><b>{n}</b><div dir="rtl" style={{font: `600 18px ${ARABIC_SANS}`, textAlign: 'left'}}>{nAr}</div><div style={{fontSize: 15, color: '#5A6270'}}>Individual · فرد</div></div>
            <div style={cell}>{nat}</div><div style={cell}>{pp}</div><div style={{...cell, fontWeight: 700}}>{pc}%<div style={{fontSize: 15, color: '#5A6270', fontWeight: 400}}>{Math.round(total * pc / 100)} shares</div></div>
          </div>))}
        <div style={{display: 'flex', justifyContent: 'space-between', padding: '10px 12px', borderTop: '2px solid #1B2433', fontWeight: 700}}>
          <span>Total · المجموع</span><span>{total} shares of AED 1,000 · 100%</span></div>
      </div>
      <div style={{position: 'relative', marginTop: 16, fontSize: 17, color: '#5A6270'}}>Entered in the register on {d.issued}. No shares are held by a company or a nominee.
        <div dir="rtl" style={{fontFamily: ARABIC_SANS}}>لا توجد أسهم مملوكة لشركة أو لمساهم صوري.</div></div>
      <div style={{position: 'absolute', left: 44, right: 44, bottom: 40, display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between'}}>
        <div><Sig p={sign} /><div style={{fontSize: 16, borderTop: '1px solid #1B2433'}}>Company secretary · أمين السر</div></div>
        <Qr size={120} seed={d.seed} />
      </div>
      <Specimen />
    </div>
  );
};

/** Any other paper: a certificate with a bilingual heading, its wording, fields, signature and seal. */
const Certificate: React.FC<DP & {name: string; body: string; fields: string[]}> = ({shot, d, sign, name, body, fields}) => (
  <div style={{...BASE, width: 860, height: 900, fontSize: 25, background: '#FFFDF7', padding: '40px 54px', border: '2px solid #C9B98F', outline: '1px solid #C9B98F99', outlineOffset: -10}}>
    <div style={{display: 'flex', alignItems: 'center', gap: 18, paddingBottom: 14, borderBottom: '3px double #C9B98F'}}>
      <Rosette size={72} color="#B8913F" />
      <div style={{flex: 1, font: `700 24px 'Source Serif 4'`, textTransform: 'uppercase'}}>{shot.seal || 'Issuing Authority'}</div>
      <div style={{textAlign: 'right', fontSize: 17, color: '#55606F'}}>Ref: {d.ref}<br />Date: {d.issued}</div>
    </div>
    {head2(name, 'شهادة', '#1B2433', 46)}
    <p style={{margin: '0 0 20px'}}>{fill(body, d)}</p>
    <div style={{border: '1px solid #C9B98F'}}>{fields.map((f, k) => { const [l, ...v] = f.split(':');
      return <div key={k} style={{display: 'flex', padding: '13px 18px', borderTop: k ? '1px solid #C9B98F88' : 'none'}}><div style={{width: 280, color: '#55606F'}}>{l}</div>
        <b>{fill(`${l}: ${(v.join(':') || '').trim()}`, d).slice(`${l}: `.length)}</b></div>; })}</div>
    <div style={{position: 'absolute', left: 54, bottom: 46}}><Sig p={sign} /><div style={{fontSize: 17, borderTop: '1px solid #1B2433'}}>Authorised signatory · المفوض بالتوقيع</div></div>
    <Seal text={shot.seal || 'Issuing Authority'} color="#B8913F" style={{right: 56, bottom: 36}} size={150} />
    <Specimen />
  </div>
);

export const Paper: React.FC<DP & {kind: DocKind; name: string; body: string; fields: string[]}> = (p) => {
  switch (p.kind) {
    case 'title_deed': return <TitleDeed {...p} />;
    case 'noc': return <Noc {...p} />;
    case 'trade_licence': return <TradeLicence {...p} />;
    case 'moa': return <Moa {...p} />;
    case 'share_register': return <ShareRegister {...p} />;
    case 'emirates_id': return <EmiratesId {...p} />;
    case 'visa': return <Visa {...p} />;
    case 'ejari': return <Ejari {...p} />;
    default: return <Certificate {...p} />;
  }
};
/** Where the stamp lands on each paper (from the paper's top left), and the paper's size. */
export const LAYOUT: Record<DocKind, {w: number; h: number; stamp: [number, number]}> = {
  title_deed: {w: 900, h: 1180, stamp: [690, 1015]}, noc: {w: 860, h: 1160, stamp: [300, 760]}, trade_licence: {w: 880, h: 1240, stamp: [640, 1120]},
  moa: {w: 880, h: 1180, stamp: [260, 820]}, share_register: {w: 880, h: 880, stamp: [600, 650]}, emirates_id: {w: 940, h: 594, stamp: [420, 330]}, visa: {w: 880, h: 1230, stamp: [600, 1090]},
  ejari: {w: 880, h: 1240, stamp: [660, 1170]}, certificate: {w: 860, h: 900, stamp: [330, 668]},  // below the field table, clear of the labels and the signature
};

/** One paper on its own, stamp landed, at full size: the reference picture for "document as a photo" (decision 172). */
export const PaperStill: React.FC<{shot: Shot}> = ({shot}) => {
  const kind = docKind(shot), lay = LAYOUT[kind], d = makeData(shot);
  const name = shot.docTitle ?? 'Certificate';
  return (
    <div style={{width: lay.w, height: lay.h, position: 'relative', background: '#fff'}}>
      <Paper kind={kind} shot={shot} d={d} sign={1} name={name} body={shot.docBody ?? ''} fields={shot.docFields ?? []} />
      {shot.stamp ? (
        <div style={{position: 'absolute', left: lay.stamp[0], top: lay.stamp[1], font: "900 64px 'Source Sans 3', sans-serif", color: '#2E8B57',
          border: '8px solid #2E8B57', padding: '4px 24px', borderRadius: 14, transform: 'translate(-50%,-50%) rotate(-14deg)', opacity: 0.85,
          textTransform: 'uppercase', mixBlendMode: 'multiply', whiteSpace: 'nowrap', zIndex: 6}}>{shot.stamp}</div>
      ) : null}
    </div>
  );
};
