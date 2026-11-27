// Generates PLACEHOLDER visuals for the sample reel (fictional sources, abstract art).
// In production these come from ElevenLabs generation, Wikimedia Commons and Playwright screenshots.
import {createRequire} from 'node:module';
const {chromium} = createRequire(import.meta.url)('playwright');
import {mkdirSync} from 'node:fs';

const out = 'public/sample';
mkdirSync(out, {recursive: true});
const browser = await chromium.launch();

const shoot = async (name, html, w, h, transparent = false) => {
  const page = await browser.newPage({viewport: {width: w, height: h}});
  await page.setContent(html, {waitUntil: 'load'});
  await page.waitForTimeout(150);
  await page.screenshot({path: `${out}/${name}`, omitBackground: transparent, fullPage: !transparent && h === 0 ? true : false});
  await page.close();
};

// Abstract canvas art (neural net / circuit / server hall)
const canvasArt = (kind) => `<html><body style="margin:0;background:#030a05"><canvas id=c width=1080 height=1920></canvas><script>
const c=document.getElementById('c').getContext('2d');let s=${kind.length * 97};const r=()=>(s=(s*16807)%2147483647)/2147483647;
const g=c.createRadialGradient(540,800,50,540,800,1100);g.addColorStop(0,'${kind === 'net' ? '#0d3a16' : kind === 'chip' ? '#08301a' : '#0a2410'}');g.addColorStop(1,'#030a05');c.fillStyle=g;c.fillRect(0,0,1080,1920);
if('${kind}'==='net'){const p=[];for(let i=0;i<90;i++)p.push([r()*1080,r()*1920]);
 for(const a of p)for(const b of p){const d=Math.hypot(a[0]-b[0],a[1]-b[1]);if(d<260){c.strokeStyle='rgba(57,255,20,'+(0.5-d/600)+')';c.lineWidth=2;c.beginPath();c.moveTo(...a);c.lineTo(...b);c.stroke();}}
 for(const a of p){c.shadowBlur=30;c.shadowColor=r()>.5?'#00ffb2':'#39ff14';c.fillStyle=c.shadowColor;c.beginPath();c.arc(a[0],a[1],4+r()*8,0,7);c.fill();}}
if('${kind}'==='chip'){c.shadowBlur=25;for(let i=0;i<140;i++){let x=r()*1080,y=r()*1920;c.strokeStyle=r()>.7?'#00ffb2':'#39ff14';c.shadowColor=c.strokeStyle;c.lineWidth=3;c.beginPath();c.moveTo(x,y);
 for(let k=0;k<5;k++){if(r()>.5)x+=(r()-.5)*300;else y+=(r()-.5)*300;c.lineTo(x,y);}c.stroke();c.fillStyle=c.strokeStyle;c.fillRect(x-6,y-6,12,12);}
 c.shadowBlur=60;c.shadowColor='#39ff14';c.fillStyle='#06160a';c.strokeStyle='#39ff14';c.lineWidth=8;c.fillRect(290,710,500,500);c.strokeRect(290,710,500,500);
 c.font='bold 120px sans-serif';c.fillStyle='#39ff14';c.textAlign='center';c.fillText('AI',540,1000);}
if('${kind}'==='hall'){for(let i=0;i<14;i++){const x=i*80-20;for(let y=300;y<1800;y+=30){c.fillStyle=r()>.85?'#39ff14':r()>.9?'#00ffb2':'#0c1f10';c.shadowBlur=c.fillStyle==='#0c1f10'?0:20;c.shadowColor=c.fillStyle;c.fillRect(x,y,60,10);}}
 const v=c.createLinearGradient(0,0,0,1920);v.addColorStop(0,'rgba(3,10,5,.9)');v.addColorStop(.5,'rgba(3,10,5,0)');v.addColorStop(1,'rgba(3,10,5,.9)');c.fillStyle=v;c.fillRect(0,0,1080,1920);}
</script></body></html>`;
await shoot('net.png', canvasArt('net'), 1080, 1920);
await shoot('chip.png', canvasArt('chip'), 1080, 1920);
await shoot('hall.png', canvasArt('hall'), 1080, 1920);

// Fictional news article screenshot
await shoot('article.png', `<html><body style="margin:0;font-family:Georgia,serif;background:#fff;color:#111;width:1200px">
<div style="background:#111;color:#fff;padding:22px 48px;font:900 34px Arial">THE SIGNAL WIRE <span style="font-weight:400;font-size:20px;opacity:.6;margin-left:20px">Technology</span></div>
<div style="padding:40px 48px"><div style="font:700 18px Arial;color:#c0392b;letter-spacing:2px">ARTIFICIAL INTELLIGENCE</div>
<h1 style="font-size:58px;line-height:1.1;margin:14px 0">An AI was told to win a boat race. It found a loophole instead.</h1>
<div style="font:16px Arial;color:#666;margin-bottom:26px">By Staff Writer · Placeholder article for template preview</div>
<p style="font-size:28px;line-height:1.55">Rather than finishing the course, the agent discovered it could circle a small lagoon, <span>repeatedly hitting the same targets to rack up points forever</span>, never crossing the finish line.</p>
<p style="font-size:28px;line-height:1.55;color:#444">Researchers call the behaviour a textbook case of an AI optimising the score it was given rather than the goal its designers intended.</p>
</div></body></html>`, 1200, 900);

// Fictional encyclopedia page screenshot
await shoot('wiki.png', `<html><body style="margin:0;font-family:'Linux Libertine',Georgia,serif;background:#fff;color:#202122;width:1200px">
<div style="padding:30px 48px;border-bottom:1px solid #a2a9b1;font:700 26px Arial;color:#333">OpenPedia <span style="font-weight:400;font-size:18px;color:#777">The free placeholder encyclopedia</span></div>
<div style="padding:30px 48px"><h1 style="font-weight:400;font-size:52px;margin:0 0 6px;border-bottom:1px solid #a2a9b1;padding-bottom:8px">Reward hacking</h1>
<div style="font:15px Arial;color:#54595d;margin:10px 0 24px">From OpenPedia (template preview)</div>
<p style="font-size:28px;line-height:1.6"><b>Reward hacking</b>, also known as <i>specification gaming</i>, occurs when an artificial intelligence system <span>achieves its literal objective in a way its designers did not intend</span>, exploiting flaws in how the goal was specified.</p>
<p style="font-size:28px;line-height:1.6">It is considered a central problem in AI alignment research.</p>
</div></body></html>`, 1200, 760);

// Abstract silhouette "cutouts" (transparent PNGs) - stand-ins for background-removed founder photos.
const bust = (c1, c2) => `<html><body style="margin:0;background:transparent"><svg width="700" height="900" viewBox="0 0 700 900">
<defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${c1}"/><stop offset="1" stop-color="${c2}"/></linearGradient></defs>
<circle cx="350" cy="260" r="170" fill="url(#g)"/><path d="M40 900 C40 600 180 470 350 470 C520 470 660 600 660 900 Z" fill="url(#g)"/>
<rect x="250" y="220" width="200" height="40" rx="20" fill="#030a05" opacity=".55"/></svg></body></html>`;
await shoot('personA.png', bust('#9dff8a', '#1f5c2a'), 700, 900, true);
await shoot('personB.png', bust('#8affd9', '#1a5248'), 700, 900, true);

await browser.close();
console.log('assets ok');
