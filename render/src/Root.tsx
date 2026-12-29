import React from 'react';
import {Composition, Still} from 'remotion';
import {CoverArt, CoverProps} from './components/CoverArt';
import {DEFAULT_THEME, Theme} from './types';
import './components/Fonts';
import {Reel} from './Reel';
import {EDL} from './types';
import {FPS, H, W} from './util';
import sample from './sample/sample-edl.json';
import {PaperStill, LAYOUT, docKind} from './components/Documents';
import {Long, LongThumb, LongProps, LFPS, LW, LH} from './Long';
import type {Shot} from './types';
import {Funnel, FunnelProps, FPS_F, funnelSeconds} from './Funnel';
import {PourStep, PourFinal, WaxStep, WaxFinal} from './MoneyMock';
import {PourReel, PourProps, POUR_FPS, pourSeconds} from './PourReel';
import pourSample from './sample/pour-dubai-40k.json';
import {PiggyPayday, PiggyCost, PiggyHappy, PiggySad} from './PiggyMock';
import {PiggyReel, PiggyProps, PIGGY_FPS, piggySeconds} from './PiggyReel';
import piggySample from './sample/piggy-dubai-40k.json';
import funnelSample from './sample/funnel-dubai-40k.json';

// The pipeline passes the channel's theme (channels/<id>/look.json) in the cover props; default = the AI channel look.
const CoverStill: React.FC<CoverProps & {theme?: Theme}> = (p) => <CoverArt {...p} theme={p.theme ?? DEFAULT_THEME} />;

export const RemotionRoot: React.FC = () => (
  <>
  <Still id="Cover" component={CoverStill as unknown as React.FC<Record<string, unknown>>} width={W} height={H}
    defaultProps={{text: 'AI *LIED* TO US', layout: 'left'} as unknown as Record<string, unknown>} />
  <Composition
    id="Reel"
    component={Reel as unknown as React.FC<Record<string, unknown>>}
    fps={FPS}
    width={W}
    height={H}
    durationInFrames={Math.round((sample as EDL).durationSec * FPS)}
    defaultProps={sample as unknown as Record<string, unknown>}
    calculateMetadata={({props}) => ({durationInFrames: Math.round((props as unknown as EDL).durationSec * FPS)})}
  />
  {/* Long-form explainer, 16:9 (pipeline/longform.py, decision 269) + its YouTube thumbnail */}
  <Composition id="Long" component={Long as unknown as React.FC<Record<string, unknown>>} fps={LFPS} width={LW} height={LH}
    durationInFrames={300} defaultProps={{durationSec: 10, words: [], shots: [{start: 0, end: 10, type: 'card',
      card: {type: 'number', value: '9,000+', label: 'nayi Pakistani companiyan, Dubai Chamber, 2025', note: 'Dubai Media Office, Feb 2026'}}]} as unknown as Record<string, unknown>}
    calculateMetadata={({props}) => ({durationInFrames: Math.max(30, Math.round((props as unknown as LongProps).durationSec * LFPS))})} />
  <Still id="LongThumb" component={LongThumb as unknown as React.FC<Record<string, unknown>>} width={1280} height={720}
    defaultProps={{words: ['UAE COMPANY', '*PAKISTAN* SE']} as unknown as Record<string, unknown>} />
  <Still id="Paper" component={PaperStill as unknown as React.FC<Record<string, unknown>>} width={900} height={1180}
    defaultProps={{shot: {type: 'document', start: 0, end: 1, docTitle: 'Title deed'}} as unknown as Record<string, unknown>}
    calculateMetadata={({props}) => { const l = LAYOUT[docKind((props as unknown as {shot: Shot}).shot)]; return {width: l.w, height: l.h}; }} />
  {/* Money funnel (owner, 29 Dec 2026): income splits into cost heads as proportional streams */}
  <Composition id="Funnel" component={Funnel as unknown as React.FC<Record<string, unknown>>} fps={FPS_F} width={1080} height={1920}
    durationInFrames={Math.round(funnelSeconds(funnelSample as FunnelProps) * FPS_F)} defaultProps={funnelSample as unknown as Record<string, unknown>}
    calculateMetadata={({props}) => ({durationInFrames: Math.round(funnelSeconds(props as unknown as FunnelProps) * FPS_F)})} />
  <Still id="PourStep" component={PourStep} width={1080} height={1920} />
  <Still id="PourFinal" component={PourFinal} width={1080} height={1920} />
  <Still id="WaxStep" component={WaxStep} width={1080} height={1920} />
  <Still id="WaxFinal" component={WaxFinal} width={1080} height={1920} />
  <Composition id="Pour" component={PourReel as unknown as React.FC<Record<string, unknown>>} fps={POUR_FPS} width={1080} height={1920}
    durationInFrames={Math.round(pourSeconds(pourSample as PourProps) * POUR_FPS)} defaultProps={pourSample as unknown as Record<string, unknown>}
    calculateMetadata={({props}) => ({durationInFrames: Math.round(pourSeconds(props as unknown as PourProps) * POUR_FPS)})} />
  <Still id="PiggyPayday" component={PiggyPayday} width={1080} height={1920} />
  <Still id="PiggyCost" component={PiggyCost} width={1080} height={1920} />
  <Still id="PiggyHappy" component={PiggyHappy} width={1080} height={1920} />
  <Still id="PiggySad" component={PiggySad} width={1080} height={1920} />
  <Composition id="PiggyCheck" component={PiggyReel as unknown as React.FC<Record<string, unknown>>} fps={PIGGY_FPS} width={1080} height={1920}
    durationInFrames={Math.round(piggySeconds(piggySample as PiggyProps) * PIGGY_FPS)} defaultProps={piggySample as unknown as Record<string, unknown>}
    calculateMetadata={({props}) => ({durationInFrames: Math.round(piggySeconds(props as unknown as PiggyProps) * PIGGY_FPS)})} />
  </>
);
