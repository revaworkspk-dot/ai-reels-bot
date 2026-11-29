import React from 'react';
import {Composition, Still} from 'remotion';
import {CoverArt, CoverProps} from './components/CoverArt';
import {DEFAULT_THEME, Theme} from './types';
import './components/Fonts';
import {Reel} from './Reel';
import {EDL} from './types';
import {FPS, H, W} from './util';
import sample from './sample/sample-edl.json';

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
  </>
);
