// Designed graphics drawn in code (no image credits): checklist, steps, comparison, document.
// Colours and fonts come from the channel theme, so they match the reel's look.
import React from 'react';
import {useSpeakerTop} from './SpeakerBadge';
import {AbsoluteFill, continueRender, delayRender, Easing, Img, interpolate, spring, staticFile, useCurrentFrame, useVideoConfig} from 'remotion';
import type {Shot, Theme} from '../types';
import {BODY_FONT, DISPLAY_FONT} from './Fonts';
import {docKind, makeData, Paper, LAYOUT} from './Documents';
import {card, ink, isLight, line, muted, paper, softShadow, textOn} from '../light';
import {GRAPHIC_BOTTOM} from '../util';
import {PaperGrid} from './Background';

// Light looks (owner, 11 Dec: "bigger, fill the screen"): type and rows are larger and the graphic uses the full height
// above the caption band. Dark looks (the AI channel) keep their sizes.
const BIG = (theme: Theme) => isLight(theme);
const BELOW = 1920 - GRAPHIC_BOTTOM;

type P = {shot: Shot; theme: Theme; dur: number};
const clamp = {extrapolateLeft: 'clamp', extrapolateRight: 'clamp'} as const;
// frame within the graphic: a continued half (shot.offset) picks up where the first half stopped
const useF = (shot?: Shot): number => {
  const f = useCurrentFrame();
  const {fps} = useVideoConfig();
  return f + Math.round((shot?.offset ?? 0) * fps);
};

/** Light looks: start large and shrink until the last row really ends above the caption band (measured after the web fonts
 *  load, like CompareTable). 22 Dec: below the speaker badge a checklist's third row ran under the captions. */
const useFit = (theme: Theme) => {
  const on = BIG(theme);
  const [k, setK] = React.useState(1);
  const [fonts, setFonts] = React.useState(false);
  const [hold] = React.useState(() => (on ? delayRender('fit the list') : null));
  const done = React.useRef(false);
  const ref = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => { document.fonts.ready.then(() => setFonts(true)); }, []);
  React.useLayoutEffect(() => {
    const el = ref.current;
    if (!on || !el || !fonts) return;
    if (el.offsetTop + el.offsetHeight > GRAPHIC_BOTTOM - 30 && k > 0.5) { setK((x) => Math.round(x * 0.95 * 1000) / 1000); return; }
    if (!done.current && hold !== null) { done.current = true; continueRender(hold); }
  });
  return {k, ref};
};

const Head: React.FC<{kicker?: string; title?: string; theme: Theme; shot?: Shot; k?: number}> = ({kicker, title, theme, shot, k = 1}) => {
  const L = isLight(theme);
  const f = useF(shot);
  const {fps} = useVideoConfig();
  const p = spring({frame: f, fps, config: {damping: 16}});
  return (
    <div style={{position: 'relative', opacity: p, transform: `translateY(${(1 - p) * 30}px)`}}>
      {kicker ? <div style={{font: `700 ${L ? 38 : 30}px ${BODY_FONT}`, letterSpacing: L ? 6 : 8, color: L ? theme.primary : theme.accent, textTransform: 'uppercase'}}>{kicker}</div> : null}
      {title ? <div style={{font: theme.headFont === 'body' ? `800 ${L ? 104 : 84}px ${BODY_FONT}` : `${L ? 600 : 700} ${L ? Math.round(116 * Math.max(k, 0.75)) : 92}px ${DISPLAY_FONT}`, letterSpacing: theme.headFont === 'body' ? -2 : undefined,
        lineHeight: L ? 1.08 : 1.02, color: L ? ink(theme) : theme.secondary, margin: k < 1 ? '14px 0 26px' : '22px 0 40px', textWrap: 'balance'} as React.CSSProperties}>{title}</div> : null}
      <div style={{width: (L ? 200 : 140) * p, height: L ? 6 : 4, background: L ? theme.primary : theme.accent, marginBottom: k < 1 ? 36 : 60}} />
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
  const safeTop = useSpeakerTop(150); // below the speaker badge while it is on (decision 282)
  const f = useF(shot);
  const {fps} = useVideoConfig();
  const items = shot.items ?? [];
  const {k: z, ref} = useFit(theme);
  const px = (n: number) => Math.round(n * z);
  return (
    // centred in the frame above the captions (owner, 11 Dec: the checker saw the bottom 40% blank)
    <AbsoluteFill style={{padding: BIG(theme) ? `${safeTop}px 64px ${BELOW}px` : `${Math.max(160, safeTop)}px 90px 420px`, justifyContent: safeTop > 150 ? 'flex-start' : 'center'}}>
      <PaperGrid theme={theme} />
      <Head kicker={shot.kicker} title={shot.title} theme={theme} shot={shot} k={z} />
      <div ref={ref}>
      {items.map((it, k) => {
        const at = (shot.reveal?.[k] ?? 0.5 + k * 0.6) * fps;
        const p = spring({frame: f - at, fps, config: {damping: 14, stiffness: 160}});
        const on = f >= at;
        return (
          <div key={k} style={{display: 'flex', alignItems: 'center', gap: 34, padding: BIG(theme) ? (items.length > 3 ? `${px(32)}px 36px` : `${px(46)}px 40px`) : '28px 34px', marginBottom: k === items.length - 1 && z < 1 ? 0 : BIG(theme) ? px(28) : 24, borderRadius: isLight(theme) ? 6 : 22,
            font: `${BIG(theme) ? 400 : 600} ${BIG(theme) ? px(items.length > 3 ? 58 : 68) : items.length > 4 ? 44 : 50}px ${BODY_FONT}`,
            ...(isLight(theme)
              ? {background: card(theme), color: on ? ink(theme) : muted(theme), opacity: on ? 1 : 0.45,
                 border: 'none', borderLeft: `12px solid ${on ? theme.primary : line(theme)}`, boxShadow: 'none'}
              : {background: on ? theme.primary : '#ffffff10', color: on ? theme.bgBottom ?? '#22345E' : `${theme.secondary}66`,
                 border: `2px solid ${on ? theme.primary : theme.primary + '44'}`, boxShadow: on ? '0 20px 50px #0006' : 'none'}),
            transform: `scale(${on ? 0.96 + 0.04 * p : 0.97})`}}>
            {iconFor(it) !== ICONS.check ? <Icon d={iconFor(it)} size={px(84)} /> : null /* the tick at the end is enough: never two ticks */}
            <span style={{flex: 1}}>{it}</span>
            <span style={{opacity: p, transform: `scale(${p})`, display: 'flex'}}><Icon d={ICONS.check} size={BIG(theme) ? px(80) : 60} /></span>
          </div>
        );
      })}
      </div>
    </AbsoluteFill>
  );
};

/** Numbered steps; each lights up on its word, the connecting line fills as they do. */
export const StepsShot: React.FC<P> = ({shot, theme}) => {
  const safeTop = useSpeakerTop(150); // below the speaker badge while it is on (decision 282)
  const f = useF(shot);
  const {fps} = useVideoConfig();
  const steps = shot.steps ?? [];
  const lit = steps.filter((_, k) => f >= (shot.reveal?.[k] ?? 0.5 + k * 0.8) * fps).length;
  // few steps: taller rows and larger type, so two steps fill the space three would (decision 197)
  const B = BIG(theme), few = B && steps.length <= 2;
  const {k: z, ref} = useFit(theme);
  const px = (n: number) => Math.round(n * z);
  const row = B ? px(few ? 370 : 290) : 212, dot = B ? px(few ? 170 : 150) : 122;
  return (
    <AbsoluteFill style={B ? {padding: `${safeTop}px 64px ${BELOW}px`, justifyContent: safeTop > 150 ? 'flex-start' : 'center'} : {padding: `${Math.max(230, safeTop)}px 90px 0`}}>
      <PaperGrid theme={theme} />
      <Head kicker={shot.kicker} title={shot.title} theme={theme} shot={shot} k={z} />
      <div ref={ref} style={{position: 'relative'}}>
        <div style={{position: 'absolute', left: dot / 2 - 3, top: dot / 2, width: 6, height: Math.max(0, steps.length - 1) * row, background: `${theme.primary}30`}} />
        <div style={{position: 'absolute', left: dot / 2 - 3, top: dot / 2, width: 6, height: Math.max(0, lit - 1) * row, background: theme.primary}} />
        {steps.map((s, k) => {
          const at = (shot.reveal?.[k] ?? 0.5 + k * 0.8) * fps;
          const p = spring({frame: f - at, fps, config: {damping: 13}});
          const on = f >= at;
          return (
            <div key={k} style={{position: 'relative', display: 'flex', gap: 44, alignItems: 'flex-start', height: row}}>
              <div style={{width: dot, height: dot, borderRadius: dot / 2, flex: 'none', display: 'flex', alignItems: 'center', justifyContent: 'center',
                font: `${B ? 600 : 900} ${B ? px(66) : 56}px ${BODY_FONT}`, background: on ? theme.primary : isLight(theme) ? paper(theme) : theme.bgBottom ?? '#22345E',
                color: on ? (isLight(theme) ? paper(theme) : theme.bgBottom ?? '#22345E') : theme.primary,
                border: `5px solid ${on ? theme.primary : theme.primary + '88'}`, transform: `scale(${on ? 0.9 + 0.1 * p : 0.9})`,
                boxShadow: on && !B ? `0 0 0 10px ${theme.primary}33` : 'none'}}>{k + 1}</div>
              <div style={{opacity: on ? 0.4 + 0.6 * p : 0.4, paddingTop: 8}}>
                <div style={{font: theme.headFont === 'body' ? `800 ${B ? px(70) : 56}px ${BODY_FONT}` : `${B ? 600 : 700} ${B ? px(few ? 96 : 80) : 62}px ${DISPLAY_FONT}`, color: textOn(theme), lineHeight: B ? 1.1 : 1.05}}>{s.title}</div>
                {s.sub ? <div style={{font: `${B ? 400 : 500} ${B ? px(few ? 58 : 50) : 38}px ${BODY_FONT}`, color: isLight(theme) ? muted(theme) : `${theme.primary}cc`, marginTop: 10}}>{s.sub}</div> : null}
              </div>
            </div>
          );
        })}
      </div>
    </AbsoluteFill>
  );
};

/** Two columns side by side; the recommended side (shot.pick) is filled. */
/** Light looks (owner, 11 Dec: "this frame is always ill aligned - reconcept it completely"): a ruled table, the way a
 *  newspaper sets a comparison. One header row with both column titles, then one band per row holding the left and the
 *  right cell, so the two sides always line up whatever wraps; hairline rules, a thin vertical rule between the sides,
 *  no cards and no "vs" ring. Type is sized so the whole table fits above the caption band (no row is ever cut off).
 *  A picked side gets a red title and a red rule. Dark looks (the AI channel) keep the two cards (CompareCards). */
export const CompareShot: React.FC<P> = (props) => (BIG(props.theme) ? <CompareTable {...props} /> : <CompareCards {...props} />);

const CompareTable: React.FC<P> = ({shot, theme}) => {
  const safeTop = useSpeakerTop(150); // below the speaker badge while it is on (decision 282)
  const f = useF(shot);
  const {fps} = useVideoConfig();
  const L = shot.left ?? {title: '', rows: []}, R = shot.right ?? {title: '', rows: []};
  const n = Math.min(4, Math.max(L.rows?.length ?? 0, R.rows?.length ?? 0));
  const rows = Array.from({length: n}, (_, j) => [L.rows?.[j] ?? '', R.rows?.[j] ?? '']);
  // start large and shrink until the table really ends above the caption band (measured, never estimated)
  const [k, setK] = React.useState(1);
  const [fonts, setFonts] = React.useState(false);
  const [hold] = React.useState(() => delayRender('fit the comparison table'));
  const done = React.useRef(false);
  const table = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => { document.fonts.ready.then(() => setFonts(true)); }, []);
  React.useLayoutEffect(() => {
    const t = table.current;
    if (!t || !fonts) return; // layout px (offsets ignore any preview scaling); measured after the web fonts load
    const bottom = t.offsetTop + t.offsetHeight;
    const wide = Array.from(t.children).some((c) => (c as HTMLElement).scrollWidth > (c as HTMLElement).clientWidth + 1); // a long word ("Incorporation") runs past its cell
    if ((bottom > GRAPHIC_BOTTOM - 30 || wide) && k > 0.45) { setK((x) => Math.round(x * 0.94 * 1000) / 1000); return; }
    if (!done.current) { done.current = true; continueRender(hold); }
  });
  const few = n <= 2, ts = Math.round((few ? 76 : 66) * k), rs = Math.round((few ? 70 : 58) * k), pad = Math.round((few ? 44 : 34) * Math.max(k, 0.7));
  const rule = line(theme), red = theme.primary;
  const won = (c: number) => (shot.pick === 'left' && c === 0) || (shot.pick === 'right' && c === 1);
  const cellStyle = (c: number): React.CSSProperties => ({padding: `${pad}px 30px`, borderLeft: c ? `2px solid ${rule}` : undefined, minWidth: 0});
  const head = spring({frame: f - 6, fps, config: {damping: 16}});
  return (
    <AbsoluteFill style={{padding: `${safeTop}px 60px 0`}}>
      <PaperGrid theme={theme} />
      <Head kicker={shot.kicker} title={shot.title} theme={theme} shot={shot} />
      <div ref={table} style={{position: 'relative', display: 'grid', gridTemplateColumns: '1fr 1fr', background: paper(theme), boxShadow: `0 0 0 1px ${rule}`}}>
        {[L.title, R.title].map((t, c) => (
          <div key={`h${c}`} style={{...cellStyle(c), opacity: head, borderBottom: `4px solid ${won(c) ? red : ink(theme)}`,
            font: `600 ${ts}px ${DISPLAY_FONT}`, lineHeight: 1.12, color: won(c) ? red : ink(theme), textWrap: 'balance'} as React.CSSProperties}>{t}</div>
        ))}
        {rows.map(([a, b], j) => {
          const q = interpolate(f, [14 + j * 7, 24 + j * 7], [0, 1], clamp);
          return [a, b].map((t, c) => (
            <div key={`${j}-${c}`} style={{...cellStyle(c), opacity: q, transform: `translateY(${(1 - q) * 14}px)`,
              borderTop: j ? `2px solid ${rule}` : undefined, font: `400 ${rs}px ${BODY_FONT}`, lineHeight: 1.22, color: ink(theme)}}>{t}</div>
          ));
        })}
      </div>
    </AbsoluteFill>
  );
};

const CompareCards: React.FC<P> = ({shot, theme}) => {
  const safeTop = useSpeakerTop(150); // below the speaker badge while it is on (decision 282)
  const f = useF(shot);
  const {fps} = useVideoConfig();
  const cols = [shot.left, shot.right];
  const B = BIG(theme), most = Math.max(shot.left?.rows?.length ?? 0, shot.right?.rows?.length ?? 0), few = B && most <= 2, // few rows: larger type, no stretched empty columns
    word = Math.max(...`${shot.left?.title ?? ''} ${shot.right?.title ?? ''}`.split(/\s+/).map((x) => x.length), 1),
    titleSize = Math.min(few ? 92 : 78, Math.floor(400 / (word * 0.58))); // a long title ("Foundation") must fit its column
  return (
    <AbsoluteFill style={B ? {padding: `${safeTop}px 50px ${BELOW}px`, justifyContent: safeTop > 150 ? 'flex-start' : 'center'} : {padding: `${Math.max(230, safeTop)}px 70px 0`}}>
      <PaperGrid theme={theme} />
      <Head kicker={shot.kicker} title={shot.title} theme={theme} shot={shot} />
      <div style={{display: 'flex', gap: B ? 24 : 30, position: 'relative', minHeight: B && !few ? 700 : undefined}}>
        {cols.map((c, k) => {
          const p = spring({frame: f - 6 - k * 8, fps, config: {damping: 14}});
          const win = (shot.pick === 'left' && k === 0) || (shot.pick === 'right' && k === 1);
          return (
            <div key={k} style={{flex: '1 1 0', minWidth: 0, borderRadius: isLight(theme) ? 6 : 28, padding: B ? '56px 36px' : '40px 34px', opacity: p, transform: `translateX(${(1 - p) * (k ? 80 : -80)}px)`,
              background: win ? theme.primary : isLight(theme) ? card(theme) : '#ffffff12',
              color: win ? (isLight(theme) ? paper(theme) : theme.bgBottom ?? '#22345E') : isLight(theme) ? ink(theme) : theme.secondary,
              border: isLight(theme) ? 'none' : `2px solid ${theme.primary}${win ? '' : '55'}`}}>
              <div style={{font: theme.headFont === 'body' ? `800 ${B ? 68 : 58}px ${BODY_FONT}` : `${B ? 600 : 700} ${B ? titleSize : 66}px ${DISPLAY_FONT}`, lineHeight: 1.08, marginBottom: B ? 40 : 26}}>{c?.title}</div>
              {(c?.rows ?? []).slice(0, 4).map((r, j) => {
                const q = interpolate(f, [16 + j * 6 + k * 3, 26 + j * 6 + k * 3], [0, 1], clamp);
                return <div key={j} style={{font: `${B && !win ? 400 : 600} ${B ? (few ? 64 : 50) : 36}px ${BODY_FONT}`, lineHeight: 1.15, padding: B ? (few ? '44px 0' : '34px 0') : '20px 0', borderTop: `2px solid ${win ? (isLight(theme) ? '#ffffff44' : '#22345E33') : isLight(theme) ? line(theme) : theme.primary + '44'}`, opacity: q}}>{r}</div>;
              })}
            </div>
          );
        })}
        <div style={{position: 'absolute', left: '50%', top: isLight(theme) ? -58 : 64, transform: 'translateX(-50%)', width: 110, height: 110, borderRadius: 55,
          background: isLight(theme) ? paper(theme) : theme.bgBottom ?? '#22345E', border: `5px solid ${theme.primary}`, color: theme.primary,
          font: isLight(theme) ? `600 44px ${BODY_FONT}` : `700 50px ${DISPLAY_FONT}`,
          display: 'flex', alignItems: 'center', justifyContent: 'center'}}>vs</div>
      </div>
    </AbsoluteFill>
  );
};

/** A realistic paper document (owner, 11 Dec, decisions 170-171; the papers themselves are in Documents.tsx): letterhead with
 *  the issuer, reference and date, a title, a short body and fields in the paper's own wording, a signature and a seal.
 *  Every personal or company detail is a placeholder in [brackets] and the page carries a faint SPECIMEN mark, so it reads
 *  as an example, never as a real person's paper. The stamp lands on its spoken word. Text: shot.docBody / docFields
 *  from the writer, else a template picked from the title (NOC, company set-up, licence, contract, title deed, visa). */
type DocText = {name: string; body: string; fields: string[]; ref: string; to?: string};
const DOC_TEMPLATES: Array<[RegExp, DocText]> = [
  [/objection|\bnoc\b/i, {name: 'No Objection Certificate', ref: 'NOC', to: 'To: [Authority name]',
    body: 'This is to certify that we have no objection to [Company Name] registering the property described below in its own name, subject to the laws in force.',
    fields: ['Company: [Company Name]', 'Registration No.: [000000]', 'Property: [Unit 0000, Building name]', 'Valid until: [DD/MM/YYYY]']}],
  [/title deed|deed|ownership|freehold/i, {name: 'Title Deed', ref: 'TD',
    body: 'This certifies that the property described below is registered in the name of the owner shown, with all rights attached to it.',
    fields: ['Owner: [Owner Name]', 'Property type: [Apartment]', 'Plot / Unit: [0000 / 000]', 'Area: [000.00] sq m']}],
  [/contract|agreement|lease|tenancy|spa\b|sale/i, {name: 'Agreement', ref: 'AGR',
    body: 'This Agreement is made on [DD/MM/YYYY] between [Party A], the first party, and [Party B], the second party, on the terms set out below.',
    fields: ['First party: [Party A]', 'Second party: [Party B]', 'Value: AED [000,000]', 'Term: [00] months']}],
  [/visa|residen|emirates id|permit/i, {name: 'Residence Permit', ref: 'RES',
    body: 'This is to confirm that the person named below holds a valid residence permit, sponsored by the entity shown.',
    fields: ['Name: [Full Name]', 'Sponsor: [Company Name]', 'File No.: [000/0000/0/000000]', 'Expiry: [DD/MM/YYYY]']}],
  [/licen[cs]e|trade/i, {name: 'Trade Licence', ref: 'TL',
    body: 'The company named below is licensed to carry out the activities listed, at the registered address, until the expiry date.',
    fields: ['Company: [Company Name]', 'Licence No.: [000000]', 'Activity: [Activity]', 'Expiry: [DD/MM/YYYY]']}],
  [/set ?up|holding|incorporat|company|registration|certificate/i, {name: 'Certificate of Incorporation', ref: 'INC',
    body: 'This is to certify that [Company Name] is incorporated and registered as a company under the regulations of this authority.',
    fields: ['Company No.: [000000]', 'Type: [Holding company]', 'Registered office: [Address]', 'Date of incorporation: [DD/MM/YYYY]']}],
];
const docText = (shot: Shot): DocText => {
  const t = DOC_TEMPLATES.find(([re]) => re.test(`${shot.docTitle ?? ''} ${shot.title ?? ''} ${shot.kicker ?? ''}`))?.[1]
    ?? {name: 'Certificate', ref: 'REF', body: 'This is to certify that the details below have been checked and recorded by this office on the date shown.',
      fields: ['Name: [Company Name]', 'Reference: [000000]', 'Issued to: [Applicant]', 'Date: [DD/MM/YYYY]']};
  return {...t, body: shot.docBody || t.body, fields: shot.docFields?.length ? shot.docFields.slice(0, 4) : t.fields};
};
/** The heading on the paper: the writer's doc_title when it names a paper ("Trade licence"), else the template's own name
 *  ("Holding company" -> Certificate of Incorporation), so the page always looks like a real document. */
const PAPER = /certificate|letter|licen[cs]e|deed|agreement|contract|permit|visa|\bnoc\b|objection|approval|registration|statement|invoice|memorandum|articles|power of attorney|card|form/i;
const docName = (shot: Shot, d: DocText) => (shot.docTitle && PAPER.test(shot.docTitle) ? shot.docTitle : d.name);
/** Text with [placeholders] shown as pale highlighted blanks, the way a sample form looks. */
const Filled: React.FC<{text: string; mark: string}> = ({text, mark}) => (
  <>{text.split(/(\[[^\]]*\])/).map((part, k) => /^\[.*\]$/.test(part)
    ? <span key={k} style={{background: mark, borderRadius: 4, padding: '0 6px', fontWeight: 600}}>{part.slice(1, -1)}</span>
    : <React.Fragment key={k}>{part}</React.Fragment>)}</>
);

export const DocumentShot: React.FC<P> = ({shot, theme}) => {
  const safeTop = useSpeakerTop(150); // below the speaker badge while it is on (decision 282)
  const f = useF(shot);
  const {fps} = useVideoConfig();
  const enter = spring({frame: f, fps, config: {damping: 15}});
  const at = (shot.reveal?.[0] ?? 1.0) * fps;
  const stamp = spring({frame: f - at, fps, config: {damping: 9, stiffness: 260}});
  const sign = interpolate(f, [at - 0.6 * fps, at + 0.2 * fps], [0, 1], clamp);
  const stampInk = '#2E8B57';
  const kind = docKind(shot), lay = LAYOUT[kind], data = React.useMemo(() => makeData(shot), [shot]);
  const t = docText(shot), scale = Math.min(920 / lay.w, 1150 / lay.h, 1);
  const stampEl = (k: number) => shot.stamp ? (
    <div style={{position: 'absolute', left: lay.stamp[0] * k, top: lay.stamp[1] * k, font: `900 ${64 * k}px ${BODY_FONT}`, color: stampInk,
      border: `${8 * k}px solid ${stampInk}`, padding: `${4 * k}px ${24 * k}px`, borderRadius: 14 * k, zIndex: 6,
      transform: `translate(-50%,-50%) rotate(-14deg) scale(${f < at ? 0 : 2.2 - 1.2 * stamp})`, opacity: f < at ? 0 : Math.min(1, stamp * 1.5) * 0.85,
      textTransform: 'uppercase', mixBlendMode: 'multiply', whiteSpace: 'nowrap'}}>{shot.stamp}</div>
  ) : null;
  if (shot.deskSrc) { // decision 173: the paper lies on a real desk photo, seen from above at a slight angle, with its shadow
    // the paper ends above the caption band, so the caption strip never hides its signature line (frame review, 11 Dec)
    const badge = safeTop > 150, card = kind === 'emirates_id', headed = !badge && !!(shot.kicker || shot.title), room = badge ? GRAPHIC_BOTTOM - safeTop - 20 : headed ? 930 : 1130, k = card ? Math.min(0.98, room / (lay.h * 0.95)) : Math.min(0.96, room / (lay.h * 0.95)), drift = interpolate(f, [0, 6 * fps], [1.06, 1.0], clamp);
    return (
      <AbsoluteFill>
        <Img src={staticFile(shot.deskSrc)} style={{position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover', transform: `scale(${drift})`}} />
        <AbsoluteFill style={{background: 'linear-gradient(180deg, #0000 55%, #0003 100%)'}} />
        <div style={{position: 'absolute', left: '50%', top: badge ? (safeTop + GRAPHIC_BOTTOM) / 2 : card ? 900 : headed ? 940 : 880, width: lay.w * k, height: lay.h * k, perspective: 2200,
          transform: `translate(-50%,-50%) translateY(${(1 - enter) * 900}px)`}}>
          <div style={{width: lay.w * k, height: lay.h * k, position: 'relative', transformStyle: 'preserve-3d',
            transform: `rotateX(${card ? 14 : 18}deg) rotateZ(${-4 + (1 - enter) * 10}deg)`,
            filter: 'drop-shadow(0 40px 38px #0008) drop-shadow(0 6px 8px #0006)'}}>
            <div style={{width: lay.w, height: lay.h, transform: `scale(${k})`, transformOrigin: 'top left', borderRadius: card ? 34 : 3, overflow: 'hidden'}}>
              <Paper kind={kind} shot={shot} d={data} sign={sign} name={docName(shot, t)} body={t.body} fields={t.fields} />
            </div>
            {stampEl(k)}
            <div style={{position: 'absolute', inset: 0, background: 'linear-gradient(115deg, #fff3 0%, #fff0 40%, #0000 70%, #0002 100%)', borderRadius: card ? 30 : 3}} />
          </div>
        </div>
        {headed ? ( // a compact heading panel that ends above the paper's letterhead (frame review, 11 Dec)
          <div style={{position: 'absolute', left: 60, right: 60, top: 140, background: isLight(theme) ? '#FFFFFF' : '#000000B0', padding: '30px 40px 34px',
            borderTop: isLight(theme) ? `8px solid ${theme.primary}` : 'none', opacity: enter}}>
            {shot.kicker ? <div style={{font: `700 30px ${BODY_FONT}`, letterSpacing: 5, color: isLight(theme) ? theme.primary : theme.accent, textTransform: 'uppercase', marginBottom: 12}}>{shot.kicker}</div> : null}
            {shot.title ? <div style={{font: `${isLight(theme) ? 600 : 700} 70px ${DISPLAY_FONT}`, lineHeight: 1.1, color: isLight(theme) ? ink(theme) : theme.secondary, textWrap: 'balance'} as React.CSSProperties}>{shot.title}</div> : null}
          </div>
        ) : null}
      </AbsoluteFill>
    );
  }
  return (
    <AbsoluteFill style={{padding: `${Math.max(210, safeTop)}px 80px 0`}}>
      <Head kicker={shot.kicker} title={shot.title} theme={theme} shot={shot} />
      <div style={{margin: '0 auto', width: lay.w * scale, height: lay.h * scale, position: 'relative',
        transform: `translateY(${(1 - enter) * 500}px) rotate(${-2 + (1 - enter) * 8}deg)`}}>
        <div style={{width: lay.w, height: lay.h, transform: `scale(${scale})`, transformOrigin: 'top left',
          boxShadow: isLight(theme) ? `0 0 0 2px ${line(theme)}, ${softShadow}` : `0 50px 120px #000a, 0 0 0 14px ${theme.primary}33`,
          borderRadius: kind === 'emirates_id' ? 34 : 4}}>
          <Paper kind={kind} shot={shot} d={data} sign={sign} name={docName(shot, t)} body={t.body} fields={t.fields} />
        </div>
        {stampEl(scale)}
      </div>
    </AbsoluteFill>
  );
};

