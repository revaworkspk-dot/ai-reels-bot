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
// Shortlist house brand (decision 163, from decision 159): Source Serif 4 headlines, Source Sans 3 text, PT Serif for the tab.
// Display text is set at the default weight, so the 600 cut is registered as 400 too; the sans has no 800/900, so its
// 700 cut stands in for the heavy caption weights.
loadFont({family: 'Source Serif 4', url: staticFile('fonts/source-serif-4-latin-600-normal.woff2'), weight: '400'});
loadFont({family: 'Source Serif 4', url: staticFile('fonts/source-serif-4-latin-600-normal.woff2'), weight: '600'});
loadFont({family: 'Source Serif 4', url: staticFile('fonts/source-serif-4-latin-700-normal.woff2'), weight: '700'});
// the large thin italic Q of the discussion question strip (owner, 24 Dec 2026: "thinner")
loadFont({family: 'Source Serif 4', url: staticFile('fonts/source-serif-4-latin-300-italic.woff2'), weight: '300', style: 'italic'});
loadFont({family: 'Source Sans 3', url: staticFile('fonts/source-sans-3-latin-400-normal.woff2'), weight: '400'});
loadFont({family: 'Source Sans 3', url: staticFile('fonts/source-sans-3-latin-600-normal.woff2'), weight: '500'});
loadFont({family: 'Source Sans 3', url: staticFile('fonts/source-sans-3-latin-600-normal.woff2'), weight: '600'});
for (const weight of ['700', '800', '900']) loadFont({family: 'Source Sans 3', url: staticFile('fonts/source-sans-3-latin-700-normal.woff2'), weight});
// Arabic for the document graphics (UAE papers are printed in Arabic and English side by side). Noto, SIL OFL.
for (const weight of ['400', '700'] as const) {
  loadFont({family: 'Noto Naskh Arabic', url: staticFile(`fonts/noto-naskh-arabic-arabic-${weight}-normal.woff2`), weight});
  loadFont({family: 'Noto Sans Arabic', url: staticFile(`fonts/noto-sans-arabic-arabic-${weight}-normal.woff2`), weight});
}
export const ARABIC_FONT = "'Noto Naskh Arabic', serif";
export const ARABIC_SANS = "'Noto Sans Arabic', sans-serif";
