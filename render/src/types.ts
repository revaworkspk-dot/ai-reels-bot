// Edit Decision List (EDL): the JSON contract between the AI "Editor" agent and the renderer.
// All times are in SECONDS. The renderer converts to frames.

export type Transition = 'glitch' | 'whip' | 'flash' | 'zoom' | 'none';
export type Motion = 'kenBurns' | 'punchIn' | 'pan' | 'none';

export type Word = {
  text: string;
  start: number;
  end: number;
  /** Highlight this word in the accent colour (key terms, numbers, shock words). */
  emphasis?: boolean;
};

export type Shot = {
  type: 'hook' | 'image' | 'screenshot' | 'cutout' | 'vs' | 'stat';
  start: number;
  end: number;
  transitionIn?: Transition;
  motion?: Motion;
  /** Hide the running captions during this shot (e.g. the hook shows its own big text). */
  hideCaptions?: boolean;
  /** Credit shown as a lower-third pill, e.g. "Wikipedia" or "The Verge". */
  source?: string;

  // hook
  text?: string;
  // image / screenshot / cutout / hook background
  src?: string;
  // screenshot: highlight box in % of the screenshot (0-100)
  highlight?: {x: number; y: number; w: number; h: number; delay?: number};
  tilt?: 'left' | 'right';
  // cutout
  name?: string;
  role?: string;
  // vs
  srcB?: string;
  nameB?: string;
  // stat
  value?: number;
  prefix?: string;
  suffix?: string;
  label?: string;
  decimals?: number;
};

export type SfxType = 'whoosh' | 'hit' | 'riser' | 'bass' | 'glitch';

export type SfxCue = {at: number; type: SfxType; volume?: number};

export type Theme = {primary: string; secondary: string; accent: string};

export type EDL = {
  title: string;
  durationSec: number;
  words: Word[];
  shots: Shot[];
  sfx?: SfxCue[];
  /** Automatically add a whoosh/glitch sound to every transition. Default true. */
  autoSfx?: boolean;
  music?: {src: string; volume?: number; duckVolume?: number};
  voiceover?: {src: string; volume?: number};
  theme?: Theme;
};

export const DEFAULT_THEME: Theme = {
  primary: '#00F0FF', // neon cyan
  secondary: '#FF2BD6', // neon magenta
  accent: '#FFE600', // highlighter yellow
};
