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
  type: 'hook' | 'image' | 'video' | 'screenshot' | 'cutout' | 'vs' | 'stat' | 'logo' | 'logovs' | 'website' | 'photo' | 'collage' | 'cover' | 'takeaway' | 'outro'
    | 'checklist' | 'steps' | 'compare' | 'document' | 'interview';
  // interview beat (components/Interview.tsx): who speaks, the host's question strip, or a guest fact card
  turn?: 'host' | 'guest';
  /** interview guest turn: one big figure or name with a small label ("AED 2M" / "Company capital") */
  big?: {value: string; label?: string}; question?: string; fit?: "center" | "top"; fact?: string; factLabel?: string;
  // designed graphics (components/Graphics.tsx): heading, items/steps/columns/document, reveal = seconds from shot start
  kicker?: string; title?: string; items?: string[]; mark?: 'check' | 'cross'; steps?: {title: string; sub?: string}[];
  left?: {title: string; rows: string[]}; right?: {title: string; rows: string[]}; pick?: 'left' | 'right' | 'none';
  docTitle?: string; stamp?: string; seal?: string; docBody?: string; docFields?: string[]; docKind?: string; docSeed?: string; deskSrc?: string; reveal?: number[];
  offset?: number; // graphics: seconds already played (the 2nd half of a split shot continues the animation)
  start: number;
  end: number;
  transitionIn?: Transition;
  motion?: Motion;
  /** Hide the running captions during this shot (e.g. the hook shows its own big text). */
  hideCaptions?: boolean;
  /** Credit shown as a lower-third pill, e.g. "Wikipedia" or "The Verge". */
  source?: string;
  credit?: string; // a real person's photo credit, shown small on the shot (decision 256)

  /** Pipeline-only: prompt used to generate this shot's image / video clip. */
  prompt?: string;
  videoPrompt?: string;

  // hook
  text?: string;
  // image / screenshot / cutout / hook background
  src?: string;
  statement?: boolean; // screenshot without a page: the line alone as a large statement card (no quote marks, no site)
  quote?: string; // screenshot / website, light looks: the highlighted line, shown large under the page
  // screenshot: highlight box in % of the screenshot (0-100)
  // mode 'outline': light text on a photo/dark page - a colour wash would hide it, so only a frame is drawn
  highlight?: {x: number; y: number; w: number; h: number; delay?: number; mode?: 'marker' | 'outline'};
  tilt?: 'left' | 'right';
  aspect?: number; // screenshot: image height / width (default 0.75 = 1200x900 capture)
  // cutout / photo / collage: how the element arrives (pipeline varies it per shot; slam = the "bang" on twists)
  entry?: 'slideUp' | 'rollIn' | 'dropIn' | 'swingIn' | 'slam';
  // cutout
  name?: string;
  role?: string;
  // vs
  srcB?: string;
  nameB?: string;
  // logo / logovs: src (+ srcB) are logo files, name/nameB brand names
  // website: src screenshot, url shown in the address bar, captured date, via ('live' | 'archive')
  url?: string;
  captured?: string;
  via?: string;
  // photo: real photo; cut=true -> background removed (paper/neon cut-out), else polaroid
  cut?: boolean;
  // video: landscape stock clips get a slow pan
  landscape?: boolean;
  // video: seconds into the clip where this cut starts (the second cut of a long shot continues the clip, 16 Dec)
  clipFrom?: number;
  // a real organisation's logo laid on an AI picture as a small card (decision 236)
  badge?: {src: string; name?: string; symbol?: boolean; still?: boolean};
  flags?: {codes: string[]; still?: boolean}; // national flags overlay (decision 281)
  // cover: thumbnail-grade first beat (text + person/logo/texture)
  cover?: {text: string; layout?: 'left' | 'center'; person?: string; logo?: string; texture?: string; series?: string};
  // outro: brand end slate on the blurred last picture (look.json -> outro)
  sound?: string; // outro: the channel's sonic logo
  outro?: {icon: string; wordmark: string; cta: string; action: string; url?: string; contact?: string; bg?: string; bgVideo?: string; keepColour?: boolean}; // keepColour: logos shown in their own colours (no ink filter)
  // takeaway: closing SAVE THIS card (+ the channel's follow line under it)
  takeaways?: string[];
  follow?: string;
  ask?: string; // SAVE THIS card: the reel's closing comment question (look.takeaway_comment)
  // collage: up to 4 real elements
  elements?: CollageElement[];
  // stat
  value?: number;
  prefix?: string;
  suffix?: string;
  label?: string;
  decimals?: number;
};

export type CollageElement = {src: string; cut?: boolean; kind?: 'person' | 'logo' | 'photo'; label?: string;
  entry?: 'slideUp' | 'rollIn' | 'dropIn' | 'swingIn' | 'slam'};

/** Visual punchline: a cut-out that pops over the current shot on a word. */
// x/y = centre in the 1080x1920 frame and size in px, chosen by pipeline/sticker_layout.py (old EDLs use slot).
export type Sticker = {at: number; dur: number; src: string; cut?: boolean; slot?: number; x?: number; y?: number; size?: number; r?: number};

/** The channel's own person in a corner for the whole reel (look.json -> speaker, owner 22 Dec): still photo + live voice bars. */
export type Speaker = {photo: string; name?: string; title?: string; company?: string; label?: string; focus?: string};

/** Interview reels: host (left) asks, guest (right) answers, over one background clip or still (bg). */
export type Interview = {host: Speaker; guest: Speaker; bg?: string; bgFocus?: string;
  /** What fills the middle on guest turns: fact card (default), the beat's picture (shot.src), building words, or open city. */
  middle?: 'fact' | 'picture' | 'words' | 'open'
  /** Several background clips or stills, one after another with a short crossfade (discussions: a new one at each question). */
  bgs?: {src: string; start: number; end: number}[];
  /** Soft blur on the background in px (discussions: 6) with a slightly deeper dim, so cards and captions stay readable. */
  bgBlur?: number;
};

export type SfxType = 'whoosh' | 'hit' | 'riser' | 'bass' | 'glitch' | 'stinger';

export type SfxCue = {at: number; type: SfxType; volume?: number; src?: string};

export type Theme = {
  primary: string; // main neon (active caption word, outlines, grid)
  secondary: string; // second neon (rival side in VS, highlight border, glows)
  accent: string; // emphasis words, hook hot-words, highlighter
  bgTop: string; // background gradient centre
  bgBottom: string; // background gradient edge
  emphasisText: string; // text colour on top of the accent box for emphasis words
  brightness: number; // global grade brightness (1 = neutral)
  // Optional per-channel look (all default to the AI channel's neon look):
  displayFont?: string; // headline font family bundled in public/fonts ('Anton' | 'Cormorant Garamond')
  bodyFont?: string; // caption/body font family ('Montserrat' | 'Inter')
  displayScale?: number; // size multiplier for big headlines when the display font is wider than Anton (default 1)
  background?: 'grid' | 'soft'; // 'grid' = moving neon grid, 'soft' = calm gradient with slow glows (premium look)
  grain?: number; // film grain opacity (default 0.09)
  scanlines?: boolean; // default true
  mode?: 'dark' | 'light'; // light = Swiss editorial: paper backgrounds, ink text, no glows (src/light.ts)
  ink?: string; paper?: string; card?: string; line?: string; muted?: string; // light-mode colours
  headFont?: 'display' | 'body'; // graphic/shot titles: 'body' = bold sans (Swiss), default the display serif
  numberFont?: 'display' | 'body'; // big stat numbers: 'body' when the display serif makes 11 read as II
  coverScale?: number; // same for the cover's huge words (default: displayScale)
  coverBg?: string; // cover base colour (default near-black green)
  coverPhoto?: {brightness?: number; grayscale?: number; tint?: string; tintOpacity?: number; vignette?: number}; // cover backdrop (defaults = AI look)
  paperPattern?: string; // light mode: a pattern image in place of the squared paper (Shortlist: the guilloche money print)
  paperPatternOpacity?: number;
  tab?: string; // light mode: brand tab image hanging from the cover's top edge (Shortlist: the red Shortlist. tab)
  hotText?: boolean; // light mode: highlighted cover words in the accent colour (no box) and a thin accent rule on the cover card
};

export type EDL = {
  title: string;
  durationSec: number;
  words: Word[];
  shots: Shot[];
  sfx?: SfxCue[];
  /** Automatically add a whoosh/glitch sound to every transition. Default true. */
  autoSfx?: boolean;
  music?: {src: string; volume?: number; duckVolume?: number; loop?: boolean}; // loop: composed tracks loop seamlessly
  /** Override the bundled SFX files (e.g. ElevenLabs-generated ones). */
  sfxFiles?: Partial<Record<SfxType, string>>;
  voiceover?: {src: string; volume?: number};
  theme?: Theme;
  /** 'paper' = evidence-board collage look (dark side / conspiracy), 'neon' = channel default. */
  cutoutStyle?: 'paper' | 'neon';
  /** Caption look, rotated between reels: block (bold chunks), pop (one huge word), lower (sentence + underline). */
  captionStyle?: 'block' | 'pop' | 'lower';
  stickers?: Sticker[];
  /** Recurring series badge, e.g. "AI FAIL OF THE WEEK". */
  series?: string;
  /** Speaker badge, top-left for the whole reel except the cover and the end slate. */
  speaker?: Speaker;
  /** Interview reel: two portrait cards over a skyline on the 'interview' beats (the speaker badge is off there). */
  interview?: Interview;
};

// Fallback look (the AI channel: toxic green on black, lifted for phone screens). Each channel's real theme lives in
// channels/<id>/look.json and arrives as edl.theme / cover theme, so the renderer needs no per-channel code.
export const DEFAULT_THEME: Theme = {
  primary: '#39FF14', // acid green
  secondary: '#00FFB2', // mint/teal green
  accent: '#CCFF00', // toxic lime
  bgTop: '#0B2A12',
  bgBottom: '#030A05',
  emphasisText: '#031005',
  brightness: 1.12,
};
