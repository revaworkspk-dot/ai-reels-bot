import {loadFont} from '@remotion/fonts';
import {staticFile} from 'remotion';

// Fonts are bundled in public/fonts (SIL OFL) so renders never depend on network access.
export const BODY_FONT = 'Montserrat';
export const DISPLAY_FONT = 'Anton';

for (const weight of ['700', '800', '900']) {
  loadFont({family: BODY_FONT, url: staticFile(`fonts/montserrat-latin-${weight}-normal.woff2`), weight});
}
loadFont({family: DISPLAY_FONT, url: staticFile('fonts/anton-latin-400-normal.woff2'), weight: '400'});
