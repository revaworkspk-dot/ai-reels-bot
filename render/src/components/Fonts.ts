import {loadFont} from '@remotion/fonts';
import {staticFile} from 'remotion';
import type {Theme} from '../types';

// Fonts are bundled in public/fonts (SIL OFL) so renders never depend on network access.
// Components use the two CSS variables below; the channel theme (look.json: displayFont / bodyFont) sets them on the
// root of the reel / cover. Without a theme font they fall back to the AI channel's Anton + Montserrat.
export const DISPLAY_FONT = "var(--display-font, 'Anton')";
export const BODY_FONT = "var(--body-font, 'Montserrat')";

/** CSS variables for the root element: fonts + the two flash-transition colours. */
export const themeVars = (theme: Theme): Record<string, string> => ({
  '--display-font': `'${theme.displayFont ?? 'Anton'}'`,
  '--body-font': `'${theme.bodyFont ?? 'Montserrat'}'`,
  '--flash-accent': theme.accent,
  '--flash-primary': theme.primary,
});

for (const weight of ['700', '800', '900']) {
  loadFont({family: 'Montserrat', url: staticFile(`fonts/montserrat-latin-${weight}-normal.woff2`), weight});
  loadFont({family: 'Inter', url: staticFile(`fonts/inter-latin-${weight}-normal.woff2`), weight});
}
loadFont({family: 'Anton', url: staticFile('fonts/anton-latin-400-normal.woff2'), weight: '400'});
// Display text is set at the default weight (Anton has only one), so the bold Cormorant cut is registered as 400 too.
loadFont({family: 'Cormorant Garamond', url: staticFile('fonts/cormorant-garamond-latin-700-normal.woff2'), weight: '400'});
loadFont({family: 'Cormorant Garamond', url: staticFile('fonts/cormorant-garamond-latin-600-normal.woff2'), weight: '600'});
loadFont({family: 'Cormorant Garamond', url: staticFile('fonts/cormorant-garamond-latin-700-normal.woff2'), weight: '700'});
