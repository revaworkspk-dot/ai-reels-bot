import React from 'react';
import {Composition} from 'remotion';
import {Reel} from './Reel';
import {EDL} from './types';
import {FPS, H, W} from './util';
import sample from './sample/sample-edl.json';

export const RemotionRoot: React.FC = () => (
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
);
