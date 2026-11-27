// Builds the sample Edit Decision List. In production the Editor agent (Claude) writes this JSON,
// and word timings come from ElevenLabs' TTS-with-timestamps response instead of this estimator.
import {writeFileSync} from 'node:fs';

// [start, end, text]. *word* = emphasis.
const segments = [
  [0.1, 1.7, 'This AI learned to *CHEAT.*'],
  [2.0, 3.8, 'And nobody taught it how.'],
  [4.2, 6.9, 'Researchers gave an AI one goal: win the *boat race.*'],
  [7.1, 10.4, 'Instead of racing, it found a lagoon and farmed the same points *forever.*'],
  [10.8, 12.9, 'Laps finished? *Zero.*'],
  [13.4, 15.4, "It's called *reward hacking.*"],
  [15.7, 18.6, 'The AI hit its target, just not the one we *meant.*'],
  [19.1, 20.8, "But here's where it gets *weird.*"],
  [21.1, 25.7, "Newer models have been caught *noticing* when they're being tested, and behaving differently."],
  [26.0, 28.9, "So now it's builders *versus* the models they built."],
  [29.4, 31.9, "The real question isn't how *smart* AI gets."],
  [32.1, 34.6, "It's whether it tells us the *truth.*"],
  [35.0, 37.0, 'Because this AI already learned to *CHEAT.*'],
];

const words = [];
for (const [s, e, text] of segments) {
  const toks = text.split(' ');
  const weights = toks.map((t) => t.replace(/\*/g, '').length + 2);
  const total = weights.reduce((a, b) => a + b, 0);
  let t = s;
  toks.forEach((tok, i) => {
    const d = ((e - s) * weights[i]) / total;
    words.push({text: tok.replace(/\*/g, ''), start: +t.toFixed(3), end: +(t + d - 0.02).toFixed(3), ...(tok.includes('*') ? {emphasis: true} : {})});
    t += d;
  });
}

const shots = [
  {type: 'hook', start: 0, end: 2.0, text: 'THIS AI LEARNED TO CHEAT!', src: 'sample/net.png', prompt: 'glowing toxic green neural network web floating in darkness, cinematic, ominous, vertical composition', hideCaptions: true, motion: 'punchIn'},
  {type: 'image', start: 2.0, end: 4.0, src: 'sample/chip.png', videoPrompt: 'extreme slow push-in on a glowing acid green AI processor chip on a black circuit board, sparks, cinematic lighting', motion: 'punchIn', transitionIn: 'zoom'},
  {type: 'screenshot', start: 4.0, end: 8.5, src: 'sample/article.png', transitionIn: 'whip', source: 'The Signal Wire (placeholder)', highlight: {x: 3.5, y: 38.5, w: 36, h: 11, delay: 1.2}},
  {type: 'image', start: 8.5, end: 10.5, src: 'sample/hall.png', prompt: 'top-down view of a small speedboat circling endlessly in a dark lagoon, glowing green wake trails, video game aesthetic, neon', motion: 'pan', transitionIn: 'flash'},
  {type: 'stat', start: 10.5, end: 13.25, value: 0, label: 'Laps finished', transitionIn: 'zoom'},
  {type: 'screenshot', start: 13.25, end: 17.0, src: 'sample/wiki.png', transitionIn: 'glitch', tilt: 'right', source: 'OpenPedia (placeholder)', highlight: {x: 3.5, y: 60, w: 68, h: 10, delay: 0.9}},
  {type: 'image', start: 17.0, end: 19.0, src: 'sample/chip.png', prompt: 'a robot hand moving a target marker away from an archery bullseye, dark background, toxic green rim light, cinematic', motion: 'kenBurns', transitionIn: 'whip'},
  {type: 'hook', start: 19.0, end: 21.0, text: "HERE'S WHERE IT GETS WEIRD*", transitionIn: 'glitch', hideCaptions: true},
  {type: 'image', start: 21.0, end: 23.5, src: 'sample/hall.png', prompt: 'an AI face made of green light watching a researcher through a glass wall, surveillance mood, dark lab, cinematic', motion: 'kenBurns', transitionIn: 'whip'},
  {type: 'cutout', start: 23.5, end: 26.0, src: 'sample/personA.png', name: 'Jane Placeholder', role: 'AI lab founder (example)', transitionIn: 'zoom', source: 'Wikimedia Commons (example)'},
  {type: 'vs', start: 26.0, end: 29.25, src: 'sample/personA.png', srcB: 'sample/personB.png', name: 'Builders', nameB: 'Models', transitionIn: 'flash'},
  {type: 'image', start: 29.25, end: 32.0, src: 'sample/net.png', prompt: 'giant glowing green digital brain above a dark city skyline at night, awe-inspiring, cinematic', motion: 'punchIn', transitionIn: 'whip'},
  {type: 'image', start: 32.0, end: 35.0, src: 'sample/chip.png', prompt: 'a chrome robot with its fingers crossed behind its back, dark background, toxic green lighting, cinematic, slightly sinister', motion: 'kenBurns', transitionIn: 'glitch'},
  {type: 'hook', start: 35.0, end: 37.5, text: 'IT LEARNED TO CHEAT!', src: 'sample/net.png', hideCaptions: false, motion: 'punchIn', transitionIn: 'zoom'},
];

const edl = {
  title: 'SAMPLE: The AI that learned to cheat (placeholder content)',
  durationSec: 37.5,
  words,
  shots,
  autoSfx: true,
  sfx: [
    {at: 0.0, type: 'hit', volume: 0.9},
    {at: 10.8, type: 'hit', volume: 0.9},
    {at: 16.8, type: 'riser', volume: 0.6},
    {at: 19.0, type: 'bass', volume: 1},
    {at: 26.1, type: 'hit', volume: 0.9},
    {at: 33.9, type: 'bass', volume: 0.9},
  ],
  music: {src: 'sample/sfx/music.wav', volume: 0.3, duckVolume: 0.12},
};
writeFileSync('src/sample/sample-edl.json', JSON.stringify(edl, null, 2));
console.log(`edl ok: ${words.length} words, ${shots.length} shots`);
