// Light ("Swiss editorial") mode: a channel sets theme.mode = 'light' in look.json. Every component asks these
// helpers instead of assuming white text on a dark background; without mode the AI channel's neon look is unchanged.
import type {Theme} from './types';

export const isLight = (t?: Theme) => t?.mode === 'light';
export const ink = (t: Theme) => t.ink ?? '#111418';
export const paper = (t: Theme) => t.paper ?? '#FFFFFF';
export const card = (t: Theme) => t.card ?? '#F4F5F7';
export const line = (t: Theme) => t.line ?? '#E3E6EA';
export const muted = (t: Theme) => t.muted ?? '#5C6470';
/** Text colour that reads on the reel background. */
export const textOn = (t: Theme) => (isLight(t) ? ink(t) : '#ffffff');
/** Soft print shadow (light) instead of a neon glow (dark). */
export const softShadow = '0 18px 50px rgba(17,20,24,0.16)';
