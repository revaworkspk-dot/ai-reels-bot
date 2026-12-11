// Batch stills from one bundle (much faster than one `remotion still` per frame).
// Usage: node scripts/stills.mjs <jobs.json>   jobs: [{props: {...EDL}, frame: 30, out: "/abs/path.png", scale: 0.4, composition?: 'Reel' | 'Paper'}]
import {bundle} from '@remotion/bundler';
import {renderStill, selectComposition} from '@remotion/renderer';
import fs from 'node:fs';
import path from 'node:path';

const jobs = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const serveUrl = await bundle({entryPoint: path.join(root, 'src/index.ts'), publicDir: path.join(root, 'public')});
const browserExecutable = process.env.REMOTION_BROWSER_EXECUTABLE || null;
for (const j of jobs) {
  const composition = await selectComposition({serveUrl, id: j.composition ?? 'Reel', inputProps: j.props, browserExecutable});
  await renderStill({composition, serveUrl, output: j.out, frame: Math.min(j.frame, composition.durationInFrames - 1),
    inputProps: j.props, scale: j.scale ?? 0.4, imageFormat: 'png', browserExecutable});
  console.log('still', path.basename(j.out));
}
