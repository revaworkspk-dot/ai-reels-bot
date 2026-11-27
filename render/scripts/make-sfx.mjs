// Synthesises placeholder SFX + a 120bpm music bed with ffmpeg.
// Replace with ElevenLabs sound-effects / music output in production.
import {execFileSync} from 'node:child_process';
import {mkdirSync} from 'node:fs';

const out = 'public/sample/sfx';
mkdirSync(out, {recursive: true});
const ff = (args) => execFileSync('ffmpeg', ['-y', '-loglevel', 'error', ...args]);

ff(['-f', 'lavfi', '-i', 'anoisesrc=d=0.7:c=pink:a=0.6', '-af', 'afade=t=in:d=0.35,afade=t=out:st=0.35:d=0.35,highpass=f=400,lowpass=f=6000', `${out}/whoosh.wav`]);
ff(['-f', 'lavfi', '-i', "aevalsrc='0.9*sin(2*PI*(45+160*exp(-t*28))*t)*exp(-t*5)':d=1:s=44100", `${out}/hit.wav`]);
ff(['-f', 'lavfi', '-i', "aevalsrc='0.9*sin(2*PI*(35+260*exp(-t*6))*t)*exp(-t*1.4)':d=2.2:s=44100", `${out}/bass.wav`]);
ff(['-f', 'lavfi', '-i', "aevalsrc='0.35*sin(2*PI*(180+500*t*t)*t)*(t/2.2)':d=2.2:s=44100",
  '-f', 'lavfi', '-i', 'anoisesrc=d=2.2:c=white:a=0.25',
  '-filter_complex', '[1]afade=t=in:d=2.1,highpass=f=2000[n];[0][n]amix=inputs=2:normalize=0', `${out}/riser.wav`]);
ff(['-f', 'lavfi', '-i', 'anoisesrc=d=0.4:c=white:a=0.5', '-af', 'tremolo=f=28:d=1,afade=t=out:st=0.2:d=0.2,bandpass=f=2500', `${out}/glitch.wav`]);

// Music bed: kick on beats, hats on off-beats, minor pad (A minor), 120 bpm.
const kick = 'sin(2*PI*(48+110*exp(-mod(t,0.5)*22))*mod(t,0.5))*exp(-mod(t,0.5)*9)*0.8';
const hat = '(random(0)*2-1)*exp(-mod(t+0.25,0.5)*70)*0.12';
const pad = '0.05*(sin(2*PI*110*t)+sin(2*PI*130.81*t)+sin(2*PI*164.81*t))*(0.7+0.3*sin(2*PI*0.25*t))';
ff(['-f', 'lavfi', '-i', `aevalsrc='${kick}+${hat}+${pad}':d=60:s=44100`, '-af', 'lowpass=f=9000,afade=t=in:d=0.3', `${out}/music.wav`]);
console.log('sfx ok');
