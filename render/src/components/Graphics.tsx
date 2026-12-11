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

/** A realistic paper document (owner, 11 Dec: "look like an actual one, with placeholder information"): letterhead with
 *  the issuer, reference and date, a title, a short body and fields in the paper's own wording, a signature and a seal.
 *  Every personal or company detail is a placeholder in [brackets] and the page carries a faint SPECIMEN mark, so it reads
 *  as an example, never as a real person's paper. The stamp lands on its spoken word. Text: shot.docBody / docFields
 *  from the writer, else a template picked from the title (NOC, company set-up, licence, contract, title deed, visa). */
type DocText = {name: string; body: string; fields: string[]; ref: string; to?: string};
const DOC_TEMPLATES: Array<[RegExp, DocText]> = [
  [/objection|\bnoc\b/i, {name: 'No Objection Certificate', ref: 'NOC', to: 'To: [Authority name]',
    body: 'This is to certify that we have no objection to [Company Name] registering the property described below in its own name, subject to the laws in force.',
    fields: ['Company: [Company Name] Ltd', 'Registration No.: [000000]', 'Property: [Unit 0000, Building name]', 'Valid until: [DD/MM/YYYY]']}],
  [/title deed|deed|ownership|freehold/i, {name: 'Title Deed', ref: 'TD',
    body: 'This certifies that the property described below is registered in the name of the owner shown, with all rights attached to it.',
    fields: ['Owner: [Owner Name]', 'Property type: [Apartment]', 'Plot / Unit: [0000 / 000]', 'Area: [000.00] sq m']}],
  [/contract|agreement|lease|tenancy|spa\b|sale/i, {name: 'Agreement', ref: 'AGR',
    body: 'This Agreement is made on [DD/MM/YYYY] between [Party A], the first party, and [Party B], the second party, on the terms set out below.',
    fields: ['First party: [Party A]', 'Second party: [Party B]', 'Value: AED [000,000]', 'Term: [00] months']}],
  [/visa|residen|emirates id|permit/i, {name: 'Residence Permit', ref: 'RES',
    body: 'This is to confirm that the person named below holds a valid residence permit, sponsored by the entity shown.',
    fields: ['Name: [Full Name]', 'Sponsor: [Company Name] Ltd', 'File No.: [000/0000/0/000000]', 'Expiry: [DD/MM/YYYY]']}],
  [/licen[cs]e|trade/i, {name: 'Trade Licence', ref: 'TL',
    body: 'The company named below is licensed to carry out the activities listed, at the registered address, until the expiry date.',
    fields: ['Company: [Company Name] FZ-LLC', 'Licence No.: [000000]', 'Activity: [Activity]', 'Expiry: [DD/MM/YYYY]']}],
  [/set ?up|holding|incorporat|company|registration|certificate/i, {name: 'Certificate of Incorporation', ref: 'INC',
    body: 'This is to certify that [Company Name] Ltd is incorporated and registered as a company under the regulations of this authority.',
    fields: ['Company No.: [000000]', 'Type: [Holding company]', 'Registered office: [Address]', 'Date of incorporation: [DD/MM/YYYY]']}],
];
const docText = (shot: Shot): DocText => {
  const t = DOC_TEMPLATES.find(([re]) => re.test(`${shot.docTitle ?? ''} ${shot.title ?? ''} ${shot.kicker ?? ''}`))?.[1]
    ?? {name: 'Certificate', ref: 'REF', body: 'This is to certify that the details below have been checked and recorded by this office on the date shown.',
      fields: ['Name: [Company Name] Ltd', 'Reference: [000000]', 'Issued to: [Applicant]', 'Date: [DD/MM/YYYY]']};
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
  const f = useF(shot);
  const {fps} = useVideoConfig();
  const enter = spring({frame: f, fps, config: {damping: 15}});
  const at = (shot.reveal?.[0] ?? 1.0) * fps;
  const stamp = spring({frame: f - at, fps, config: {damping: 9, stiffness: 260}});
  const sign = interpolate(f, [at - 0.6 * fps, at + 0.2 * fps], [0, 1], clamp);
  const stampInk = '#2E8B57', inkC = '#1B2433', soft = '#55606F', rule = '#C9B98F', mark = '#F3E3A8';
  const d = docText(shot), issuer = shot.seal || 'Issuing Authority';
  const year = new Date().getFullYear();
  return (
    <AbsoluteFill style={{padding: '210px 80px 0'}}>
      <Head kicker={shot.kicker} title={shot.title} theme={theme} shot={shot} />
      <div style={{margin: '0 auto', width: 760, height: 920, background: '#FFFDF7', borderRadius: 6, padding: '46px 54px', position: 'relative', overflow: 'hidden',
        color: inkC, font: `400 22px ${BODY_FONT}`, lineHeight: 1.45,
        backgroundImage: 'repeating-linear-gradient(0deg, #0000 0 3px, #00000005 3px 4px)',
        boxShadow: isLight(theme) ? `0 0 0 2px ${line(theme)}, ${softShadow}` : `0 50px 120px #000a, 0 0 0 14px ${theme.primary}33`,
        transform: `translateY(${(1 - enter) * 500}px) rotate(${-2.5 + (1 - enter) * 8}deg)`}}>
        {/* a guilloche-like border, as on printed certificates */}
        <div style={{position: 'absolute', inset: 16, border: `2px solid ${rule}`, borderRadius: 4, pointerEvents: 'none'}} />
        <div style={{position: 'absolute', inset: 22, border: `1px solid ${rule}99`, borderRadius: 3, pointerEvents: 'none'}} />
        {/* faint SPECIMEN mark: an example, not a real paper */}
        <div style={{position: 'absolute', left: '50%', top: '52%', transform: 'translate(-50%,-50%) rotate(-28deg)', font: `800 120px ${BODY_FONT}`,
          letterSpacing: 18, color: '#1B243308', whiteSpace: 'nowrap', pointerEvents: 'none'}}>SPECIMEN</div>
        {/* letterhead */}
        <div style={{display: 'flex', alignItems: 'center', gap: 20, paddingBottom: 16, borderBottom: `3px double ${rule}`}}>
          <svg width={74} height={74} viewBox="0 0 74 74" style={{flex: 'none'}}>
            <circle cx={37} cy={37} r={34} fill="none" stroke="#B8913F" strokeWidth={3} />
            <circle cx={37} cy={37} r={26} fill="none" stroke="#B8913F" strokeWidth={1.5} strokeDasharray="3 3" />
            <path d="M37 18l5 11 12 1-9 8 3 12-11-6-11 6 3-12-9-8 12-1z" fill="#B8913F" />
          </svg>
          <div style={{flex: 1, minWidth: 0}}>
            <div style={{font: `700 26px ${DISPLAY_FONT}`, textTransform: 'uppercase', letterSpacing: 2, lineHeight: 1.1, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis'}}>{issuer}</div>
            <div style={{font: `500 17px ${BODY_FONT}`, color: soft, letterSpacing: 1}}>Government of [Emirate] · [Department]</div>
          </div>
          <div style={{textAlign: 'right', font: `500 17px ${BODY_FONT}`, color: soft, lineHeight: 1.5, flex: 'none'}}>
            <div>Ref: {d.ref}/{year}/<Filled text="[00000]" mark={mark} /></div>
            <div>Date: <Filled text="[DD/MM/YYYY]" mark={mark} /></div>
          </div>
        </div>
        <div style={{font: `700 44px ${DISPLAY_FONT}`, textAlign: 'center', textTransform: 'uppercase', letterSpacing: 3, margin: '34px 0 6px', lineHeight: 1.1}}>{docName(shot, d)}</div>
        <div style={{width: 120, height: 2, background: rule, margin: '0 auto 26px'}} />
        {d.to ? <div style={{marginBottom: 12, fontWeight: 600}}><Filled text={d.to} mark={mark} /></div> : null}
        <div style={{marginBottom: 22}}><Filled text={d.body} mark={mark} /></div>
        <div style={{border: `1px solid ${rule}`, borderRadius: 4}}>
          {d.fields.map((fl, k) => {
            const [lab, ...rest] = fl.split(':');
            return (
              <div key={k} style={{display: 'flex', padding: '10px 16px', borderTop: k ? `1px solid ${rule}88` : 'none', gap: 12}}>
                <div style={{width: 250, flex: 'none', color: soft, fontWeight: 500}}>{rest.length ? lab : 'Detail'}</div>
                <div style={{flex: 1, minWidth: 0}}><Filled text={(rest.length ? rest.join(':') : fl).trim()} mark={mark} /></div>
              </div>
            );
          })}
        </div>
        <div style={{marginTop: 22, font: `400 18px ${BODY_FONT}`, color: soft}}>This certificate is issued at the request of the applicant and is valid only with the official seal.</div>
        {/* signature, written on as the stamp comes */}
        <div style={{position: 'absolute', left: 54, bottom: 70, width: 300}}>
          <svg width={260} height={70} viewBox="0 0 260 70">
            <path d="M8 48c18-30 30-34 30-16 0 14-10 22-4 10 8-18 22-28 26-12 3 12 6 14 14-2 6-12 12-14 14 0 2 12 10 10 18-6 8-14 16-16 20 2 3 14 12 8 22-8 8-12 18-10 30-4 14 8 28 4 40 0"
              fill="none" stroke="#1F3A93" strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" pathLength={1} strokeDasharray={1} strokeDashoffset={1 - sign} />
          </svg>
          <div style={{borderTop: `1px solid ${inkC}`, paddingTop: 6, font: `500 17px ${BODY_FONT}`, color: soft}}>Authorised signatory · <Filled text="[Name]" mark={mark} /></div>
        </div>
        {/* round seal of the issuer */}
        <div style={{position: 'absolute', right: 60, bottom: 54, width: 170, height: 170, borderRadius: 85, border: '6px double #B8913F', color: '#B8913F',
          font: `700 24px ${DISPLAY_FONT}`, display: 'flex', alignItems: 'center', justifyContent: 'center', textAlign: 'center', lineHeight: 1.1,
          transform: 'rotate(-12deg)', padding: 20, opacity: 0.9, textTransform: 'uppercase'}}>{issuer}</div>
        {shot.stamp ? (
          <div style={{position: 'absolute', left: 190, top: 470, font: `900 64px ${BODY_FONT}`, color: stampInk, border: `8px solid ${stampInk}`, padding: '4px 24px',
            borderRadius: 14, transform: `rotate(-14deg) scale(${f < at ? 0 : 2.2 - 1.2 * stamp})`, opacity: f < at ? 0 : Math.min(1, stamp * 1.5) * 0.85,
            textTransform: 'uppercase', mixBlendMode: 'multiply', whiteSpace: 'nowrap'}}>{shot.stamp}</div>
        ) : null}
      </div>
    </AbsoluteFill>
  );
};
