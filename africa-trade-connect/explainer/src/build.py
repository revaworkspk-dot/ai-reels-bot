logo=open('logo-inner.txt').read()
html = r'''<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><title>ATC explainer</title>
<style>
@font-face{font-family:"Bricolage";font-weight:700;src:url(fonts/bricolage-grotesque-latin-700-normal.woff2) format("woff2")}
@font-face{font-family:"Bricolage";font-weight:800;src:url(fonts/bricolage-grotesque-latin-800-normal.woff2) format("woff2")}
@font-face{font-family:"Instrument";font-weight:400;src:url(fonts/instrument-sans-latin-400-normal.woff2) format("woff2")}
@font-face{font-family:"Instrument";font-weight:500;src:url(fonts/instrument-sans-latin-500-normal.woff2) format("woff2")}
@font-face{font-family:"Instrument";font-weight:600;src:url(fonts/instrument-sans-latin-600-normal.woff2) format("woff2")}
:root{--red:#D21F26;--gold:#F2B01E;--green:#0E8A4A;--deep:#0A6B39;--ink:#111;--white:#fff}
*{box-sizing:border-box;margin:0;padding:0}
html,body{width:1080px;height:1920px;overflow:hidden;background:#04331C}
#stage{position:relative;width:1080px;height:1920px;overflow:hidden;color:#fff;font-family:"Instrument",Arial,sans-serif;
  background:radial-gradient(120% 70% at 50% 42%,#0F8548 0%,#0A6B39 42%,#042E19 100%)}
.abs{position:absolute}
.scene{position:absolute;inset:0;opacity:0}
h1{font:800 88px/1.02 "Bricolage",Arial;letter-spacing:-.03em;position:absolute;left:80px;right:80px;top:320px;text-wrap:balance}
h1.gold{color:var(--gold)}
.card{position:absolute;background:#fff;color:var(--ink);border-radius:36px;padding:34px 38px;display:flex;align-items:center;gap:30px;box-shadow:0 24px 60px rgba(2,30,16,.35)}
.card .ic{width:128px;height:128px;border-radius:28px;display:grid;place-items:center;flex:none}
.card .ic svg{width:78px;height:78px;stroke:#fff;fill:none;stroke-width:5;stroke-linecap:round;stroke-linejoin:round}
.card b{display:block;font:800 54px/1 "Bricolage";letter-spacing:-.02em}
.card span{display:block;font:500 36px/1.2 "Instrument";color:#465049;margin-top:10px}
.g{background:var(--green)}.r{background:var(--red)}.y{background:var(--gold)}.k{background:var(--ink)}
.y svg{stroke:#111!important}
.big{font:800 132px/1 "Bricolage";letter-spacing:-.04em;color:var(--gold);position:absolute;left:80px;right:80px;font-variant-numeric:tabular-nums}
.lab{font:600 40px/1.15 "Instrument";position:absolute}
.pill{position:absolute;font:600 42px/1.1 "Instrument";padding:22px 34px;border-radius:999px;background:#fff;color:var(--ink);white-space:nowrap}
.pill.gold{background:var(--gold)}.pill.red{background:var(--red);color:#fff}.pill.line{background:transparent;color:#fff;border:4px solid rgba(255,255,255,.7)}
.node{position:absolute;width:300px;text-align:center;transform-origin:center}
.node .ic{width:190px;height:190px;border-radius:50%;margin:0 auto;display:grid;place-items:center;box-shadow:0 18px 50px rgba(2,30,16,.4)}
.node .ic svg{width:104px;height:104px;stroke:#fff;fill:none;stroke-width:5;stroke-linecap:round;stroke-linejoin:round}
.node b{display:block;font:800 46px/1 "Bricolage";margin-top:20px;letter-spacing:-.02em}
.w{background:#fff}.w svg{stroke:var(--deep)!important}
.tick{position:absolute;left:80px;right:80px;display:flex;gap:34px;align-items:center}
.tick i{width:120px;height:120px;border-radius:50%;background:var(--gold);flex:none;display:grid;place-items:center}
.tick i svg{width:66px;height:66px;stroke:#111;fill:none;stroke-width:8;stroke-linecap:round;stroke-linejoin:round}
.tick b{font:800 64px/1.05 "Bricolage";letter-spacing:-.025em}
#brand{position:absolute;left:70px;top:150px;display:flex;align-items:center;gap:20px}
#brand svg{width:88px;height:88px}
#brand b{font:700 38px/1 "Bricolage";letter-spacing:-.02em;display:block}
#brand small{font:600 20px/1 "Instrument";letter-spacing:.18em;text-transform:uppercase;display:block;margin-top:8px;color:#CDE6D5}
#rule{position:absolute;left:0;right:0;top:0;height:18px;background:linear-gradient(var(--red) 0 6px,var(--gold) 6px 12px,var(--green) 12px 18px)}
#cap{position:absolute;left:60px;right:60px;top:1455px;text-align:center}
#cap span{display:inline-block;background:rgba(3,40,22,.88);border-radius:26px;padding:20px 34px;font:600 58px/1.2 "Instrument";letter-spacing:-.01em}
#cap em{font-style:normal;color:rgba(255,255,255,.55)}#cap em.on{color:#fff}#cap em.now{color:var(--gold)}
#cloth{position:absolute;left:0;top:1820px;width:1080px;height:100px}
.doc{position:absolute;width:420px;background:#fff;color:var(--ink);border-radius:22px;padding:34px 34px 38px;box-shadow:0 24px 60px rgba(2,30,16,.4)}
.doc u{display:block;text-decoration:none;font:800 40px/1.05 "Bricolage";letter-spacing:-.01em}
.doc s{display:block;text-decoration:none;height:12px;border-radius:6px;background:#D9E2DA;margin-top:18px}
.doc .seal{position:absolute;right:26px;bottom:24px;width:78px;height:78px;border-radius:50%;background:var(--gold);border:6px solid #fff;box-shadow:0 0 0 4px var(--gold)}
.coin{position:absolute;width:86px;height:86px;border-radius:50%;background:var(--gold);border:7px solid #FFE08A;display:grid;place-items:center;font:800 44px/1 "Bricolage";color:#111;box-shadow:0 10px 26px rgba(2,30,16,.4)}
.pc{position:absolute;left:90px;right:90px;height:150px;border-radius:30px;background:rgba(255,255,255,.1);border:4px solid rgba(255,255,255,.3);display:flex;align-items:center;padding:0 40px;gap:30px}
.pc b{font:700 50px/1 "Bricolage";flex:1}
.pc i{width:56px;height:56px;border-radius:50%;background:rgba(255,255,255,.25);display:block}
svg.lines{position:absolute;inset:0;width:1080px;height:1920px;pointer-events:none}
svg.lines path{fill:none;stroke:#fff;stroke-width:6;stroke-linecap:round;stroke-dasharray:4 18;opacity:.75}
</style></head><body>
<div id="stage">
  <div id="rule"></div>
  <div id="brand"><svg viewBox="0 0 400 400" style="color:#fff">LOGO</svg><div><b>Africa Trade Connect</b><small>by Shortlist</small></div></div>

  <!-- 1 -->
  <div class="scene" data-s="0" data-e="7.25">
    <h1 data-in="0">An importer has an order to fill</h1>
    <div class="card" style="left:80px;right:80px;top:640px" data-in="0.3"><div class="ic g"><svg viewBox="0 0 48 48"><path d="M6 42V22l10 6v-6l10 6v-6l10 6V8h6v34z"/><path d="M14 36h4M24 36h4M34 36h4"/></svg></div><div><b>Importer</b><span>Nairobi, Kenya</span></div></div>
    <div class="lab" style="left:86px;top:900px;color:#CDE6D5" data-in="3.0">She needs plastic resin worth</div>
    <div class="big" style="top:960px" data-in="3.4" id="amt">USD 0</div>
    <div class="card" style="left:80px;right:80px;top:1210px" data-in="5.6"><div class="ic r"><svg viewBox="0 0 48 48"><path d="M4 30h40l-5 10H9z"/><path d="M10 30V18h12v12M22 30V12h14v18"/></svg></div><div><b>Supplier</b><span>Asia</span></div></div>
  </div>

  <!-- 2 -->
  <div class="scene" data-s="7.25" data-e="15.8">
    <h1 data-in="7.3">Two different clocks</h1>
    <div class="abs" id="tl" style="left:150px;top:640px;width:14px;height:0;border-radius:7px;background:#fff"></div>
    <div class="abs" style="left:112px;top:596px;width:90px;height:90px;border-radius:50%;background:var(--gold);border:8px solid #fff" data-in="7.5"></div>
    <div class="lab" style="left:240px;top:572px;font:800 58px/1 'Bricolage'" data-in="7.6">Goods ship</div>
    <div class="pill gold" style="left:240px;top:652px" data-in="8.4">Supplier wants paying here</div>
    <div class="abs" id="tl2" style="left:112px;top:1196px;width:90px;height:90px;border-radius:50%;background:var(--green);border:8px solid #fff" data-in="12.9"></div>
    <div class="lab" style="left:240px;top:1172px;font:800 58px/1 'Bricolage'" data-in="12.9">Products sold</div>
    <div class="pill" style="left:240px;top:1252px" data-in="13.3">She can pay here</div>
    <div class="abs" style="left:250px;top:800px;width:12px;height:330px;border-radius:6px;background:var(--red)" data-in="14.2"></div>
    <div class="abs" style="left:300px;top:870px;font:800 120px/0.95 'Bricolage';letter-spacing:-.04em;color:#fff" data-in="14.3">Months<br>away</div>
  </div>

  <!-- 3 -->
  <div class="scene" data-s="15.8" data-e="29.15">
    <h1 data-in="15.9" data-out="27.3">Her bank will help</h1>
    <h1 class="gold" data-in="27.5">So the order is stuck</h1>
    <div class="card" style="left:80px;width:560px;top:560px" data-in="16.1"><div class="ic k"><svg viewBox="0 0 48 48"><path d="M4 18 24 6l20 12zM8 18v20M18 18v20M30 18v20M40 18v20M4 42h40"/></svg></div><div><b>Her bank</b><span>Issues the LC</span></div></div>
    <div class="doc" id="lc3" style="left:560px;top:760px"><u>Letter of credit</u><s style="width:90%"></s><s style="width:70%"></s><s style="width:80%"></s><s style="width:45%"></s><div class="seal"></div></div>
    <div class="lab" style="left:86px;top:860px;width:440px;color:#CDE6D5" data-in="19.4">A bank’s promise to pay</div>
    <div class="lab" style="left:86px;top:1090px;color:#CDE6D5" data-in="21.2">But it pays out in</div>
    <div class="big" style="top:1150px" id="tenor" data-in="22.1">6 months</div>
    <div class="pill red" style="left:80px;top:1340px" data-in="25.0">Supplier will not wait</div>
  </div>

  <!-- 4 -->
  <div class="scene" data-s="29.15" data-e="41.5">
    <h1 data-in="29.3">A partner closes the gap</h1>
    <svg class="lines"><path id="p-a" d="M330 760H750"/><path id="p-b" d="M840 900V1150"/><path id="p-c" d="M750 1290H330"/><path id="p-d" d="M240 1150V900"/></svg>
    <div class="node" style="left:90px;top:640px" data-in="29.5"><div class="ic k"><svg viewBox="0 0 48 48"><path d="M4 18 24 6l20 12zM8 18v20M18 18v20M30 18v20M40 18v20M4 42h40"/></svg></div><b>Her bank</b></div>
    <div class="node" id="n-partner" style="left:690px;top:640px" data-in="29.9"><div class="ic y"><svg viewBox="0 0 48 48"><circle cx="18" cy="24" r="12"/><circle cx="30" cy="24" r="12"/></svg></div><b style="color:var(--gold)">Partner</b></div>
    <div class="node" style="left:690px;top:1170px" data-in="30.3"><div class="ic r"><svg viewBox="0 0 48 48"><path d="M4 30h40l-5 10H9z"/><path d="M10 30V18h12v12M22 30V12h14v18"/></svg></div><b>Supplier</b></div>
    <div class="node" style="left:90px;top:1170px" data-in="30.7"><div class="ic g"><svg viewBox="0 0 48 48"><path d="M6 42V22l10 6v-6l10 6v-6l10 6V8h6v34z"/></svg></div><b>Importer</b></div>
    <div class="doc" id="lc4" style="width:150px;padding:18px;border-radius:14px"><s style="margin-top:0;height:9px"></s><s style="width:70%;height:9px;margin-top:10px"></s><s style="width:50%;height:9px;margin-top:10px"></s></div>
    <div class="coin" id="c4b">$</div><div class="coin" id="c4b2">$</div><div class="coin" id="c4d">$</div>
    <div class="abs" id="box4" style="width:120px;height:84px;border-radius:12px;background:var(--red);border:6px solid #fff"></div>
    <div class="pill" style="left:330px;top:610px;font-size:34px;padding:16px 26px" data-in="33.3">Accepts the LC</div>
    <div class="pill gold" style="left:560px;top:985px;font-size:34px;padding:16px 26px" data-in="35.6">Pays at shipment</div>
    <div class="pill line" style="left:400px;top:1335px;font-size:34px;padding:14px 24px" data-in="36.7">Goods ship</div>
    <div class="pill" style="left:60px;top:985px;font-size:34px;padding:16px 26px" data-in="38.6">Settles at maturity</div>
  </div>

  <!-- 5 -->
  <div class="scene" data-s="41.5" data-e="48.5">
    <h1 data-in="41.6">Everyone gets what they need</h1>
    <div class="tick" style="top:720px" data-in="42.3"><i><svg viewBox="0 0 48 48"><path d="M10 25l9 9 19-20"/></svg></i><b>The supplier is paid on time</b></div>
    <div class="tick" style="top:940px" data-in="44.2"><i><svg viewBox="0 0 48 48"><path d="M10 25l9 9 19-20"/></svg></i><b>The importer has time to sell</b></div>
    <div class="tick" style="top:1160px" data-in="45.9"><i><svg viewBox="0 0 48 48"><path d="M10 25l9 9 19-20"/></svg></i><b>Her bank stays in the middle</b></div>
  </div>

  <!-- 6 -->
  <div class="scene" data-s="48.5" data-e="55.1">
    <h1 data-in="48.6" data-out="53.5">The hard part is the right partner</h1>
    <h1 class="gold" data-in="53.7">That is what we do</h1>
    <div class="pill" style="left:80px;top:640px" data-in="50.8">Her bank</div><div class="pill" style="left:380px;top:640px" data-in="51.6">Her goods</div><div class="pill" style="left:710px;top:640px" data-in="52.6">Her tenor</div>
    <div class="pc" style="top:790px;height:140px" data-in="49.2"><b>Partner A</b><i></i><i></i><i></i></div>
    <div class="pc" style="top:950px;height:140px" data-in="49.4"><b>Partner B</b><i></i><i></i><i></i></div>
    <div class="pc" style="top:1110px;height:140px" data-in="49.6"><b>Partner C</b><i></i><i></i><i></i></div>
    <div class="pc" style="top:1270px;height:140px" data-in="49.8"><b>Partner D</b><i></i><i></i><i></i></div>
  </div>

  <!-- 7 -->
  <div class="scene" data-s="55.1" data-e="66.6">
    <h1 data-in="55.2" style="font-size:80px">We make the introduction</h1>
    <canvas id="afr" width="900" height="900" class="abs" style="left:90px;top:500px"></canvas>
    <div class="pill gold" id="l-ke" style="font-size:36px;padding:14px 24px">Kenya</div><div class="pill gold" id="l-ug" style="font-size:36px;padding:14px 24px">Uganda</div>
    <div class="pill gold" id="l-ng" style="font-size:36px;padding:14px 24px">Nigeria</div><div class="pill gold" id="l-et" style="font-size:36px;padding:14px 24px">Ethiopia</div>
    <div class="pill" style="left:80px;top:1080px" data-in="62.4">No fee to the importer</div>
    <div class="pill" style="left:80px;top:1200px" data-in="64.3">We don’t lend</div>
    <div class="pill" style="left:80px;top:1320px" data-in="65.3">We never hold your money</div>
  </div>

  <!-- 8 -->
  <div class="scene" data-s="66.6" data-e="80">
    <h1 data-in="66.7" data-out="71.1">Tell us about your shipment</h1>
    <div class="lab" style="left:86px;top:700px;font:800 70px/1.05 'Bricolage';color:var(--gold);right:80px" data-in="68.3" data-out="71.1">An answer within 5 business days</div>
    <div class="pill" style="left:80px;top:960px;font-size:50px;padding:28px 40px" data-in="69.4" data-out="71.1">WhatsApp +971 50 566 3645</div>
    <div class="pill line" style="left:80px;top:1110px;font-size:44px" data-in="69.8" data-out="71.1">enquiries@shortlist.ae</div>
    <div class="abs" id="end" style="left:0;right:0;top:520px;text-align:center">
      <svg viewBox="0 0 400 400" style="width:460px;height:460px;color:#fff">LOGO</svg>
      <div style="font:800 96px/1 'Bricolage';letter-spacing:-.035em;margin-top:30px">Africa Trade<br>Connect</div>
      <div style="font:600 34px/1 'Instrument';letter-spacing:.22em;text-transform:uppercase;margin-top:34px;color:#CDE6D5">by Shortlist</div>
      <div class="pill gold" style="position:static;display:inline-block;margin-top:70px;font-size:44px">WhatsApp +971 50 566 3645</div>
    </div>
  </div>

  <div id="cap"><span></span></div>
  <canvas id="cloth" width="1080" height="100"></canvas>
</div>
<script src="vendor/d3-array.min.js"></script><script src="vendor/d3-geo.min.js"></script><script src="vendor/topojson-client.min.js"></script><script src="data.js"></script>
<script>
var LEAD=0.4, RED="#D21F26",GOLD="#F2B01E",GREEN="#0E8A4A",WHITE="#FFFFFF";
var clamp=function(x,a,b){return Math.max(a==null?0:a,Math.min(b==null?1:b,x));};
var ease=function(x){x=clamp(x);return 1-Math.pow(1-x,3);};
var io=function(v,a,b){return clamp((v-a)/(b-a));};
var eio=function(x){x=clamp(x);return x<.5?4*x*x*x:1-Math.pow(-2*x+2,3)/2;};
var $=function(id){return document.getElementById(id);};
var scenes=[].slice.call(document.querySelectorAll(".scene")),timed=[].slice.call(document.querySelectorAll("[data-in]"));
function place(el,x,y,o,s){el.style.left=x+"px";el.style.top=y+"px";el.style.opacity=o;el.style.transform="scale("+(s==null?1:s)+")";}
function lerp(a,b,p){return a+(b-a)*p;}

/* captions */
var chunks=[],cur=[];WORDS.forEach(function(w,i){cur.push(i);var len=cur.map(function(k){return WORDS[k].w;}).join(" ").length;
  if(/[.,:]$/.test(w.w)||cur.length>=5||len>24){chunks.push(cur);cur=[];}});if(cur.length)chunks.push(cur);
function caption(v){var c=null;for(var i=0;i<chunks.length;i++){var a=WORDS[chunks[i][0]].s,b=(i+1<chunks.length?WORDS[chunks[i+1][0]].s:WORDS[chunks[i][chunks[i].length-1]].e+.6);if(v>=a-.05&&v<b-.05){c=chunks[i];break;}}
  var box=$("cap").firstElementChild;if(!c){box.style.opacity=0;return;}box.style.opacity=1;
  box.innerHTML=c.map(function(k){var w=WORDS[k];return'<em class="'+(v>=w.s&&v<w.e+.12?"now":v>=w.e?"on":"")+'">'+w.w+'</em>';}).join(" ");}

/* cloth strip (kanga) */
(function(){var c=$("cloth").getContext("2d"),w=1080,h=100,b=20,x,y,i;c.fillStyle=RED;c.fillRect(0,0,w,h);c.fillStyle=GREEN;c.fillRect(0,0,w,b);c.fillRect(0,h-b,w,b);
  c.fillStyle=WHITE;for(x=0;x<w;x+=b){c.beginPath();c.moveTo(x,b);c.lineTo(x+b/2,2);c.lineTo(x+b,b);c.fill();c.beginPath();c.moveTo(x,h-b);c.lineTo(x+b/2,h-2);c.lineTo(x+b,h-b);c.fill();}
  c.fillStyle=GOLD;c.fillRect(0,b,w,4);c.fillRect(0,h-b-4,w,4);var s=(h-2*b)/3;for(y=b+s*.75,i=0;y<h-b-4;y+=s,i++)for(x=(i%2?s:s/2);x<w;x+=s){c.fillStyle=WHITE;c.beginPath();c.arc(x,y,s*.17,0,6.2832);c.fill();}
  for(x=90;x<w;x+=225){[[s*1.3,GOLD],[s,RED],[s*.72,WHITE],[s*.44,GREEN],[s*.18,GOLD]].forEach(function(r){c.fillStyle=r[1];c.beginPath();c.arc(x,h/2,r[0],0,6.2832);c.fill();});}})();

/* Africa dots */
var AF=null,FOC={"404":"ke","800":"ug","566":"ng","231":"et"},CENT={};
function prepAfrica(topo){var all=topojson.feature(topo,topo.objects.countries).features.filter(function(f){var c=d3.geoCentroid(f);return c[0]>-20&&c[0]<53&&c[1]>-36&&c[1]<38&&f.properties.name!=="Yemen"&&f.properties.name!=="Saudi Arabia"&&f.properties.name!=="Spain"&&f.properties.name!=="Portugal"&&f.properties.name!=="Italy"&&f.properties.name!=="Greece"&&f.properties.name!=="Turkey"&&f.properties.name!=="Israel"&&f.properties.name!=="Jordan"&&f.properties.name!=="Iraq"&&f.properties.name!=="Syria"&&f.properties.name!=="Lebanon"&&f.properties.name!=="Cyprus"&&f.properties.name!=="Oman"&&f.properties.name!=="Kuwait"&&f.properties.name!=="Palestine";});
  var fc={type:"FeatureCollection",features:all},pr=d3.geoMercator().fitExtent([[30,30],[870,870]],fc),m=document.createElement("canvas");m.width=m.height=900;var mc=m.getContext("2d"),mp=d3.geoPath(pr,mc);
  mc.fillStyle="rgb(255,0,0)";mc.beginPath();mp(fc);mc.fill();var ord=["ke","ug","ng","et"];
  all.forEach(function(f){var k=FOC[f.id];if(!k)return;mc.fillStyle="rgb(255,"+((ord.indexOf(k)+1)*50)+",0)";mc.beginPath();mp(f);mc.fill();CENT[k]=pr(d3.geoCentroid(f));});
  var px=mc.getImageData(0,0,900,900).data,dots=[],st=15;for(var y=8;y<900;y+=st)for(var x=8+((y/st|0)%2)*st/2;x<900;x+=st){var o=(y*900+(x|0))*4;if(px[o]>128)dots.push([x,y,Math.round(px[o+1]/50),Math.random()]);}
  AF={dots:dots,ord:ord};}
function drawAfrica(v){if(!AF)return;var c=$("afr").getContext("2d");c.clearRect(0,0,900,900);var on={ke:io(v,57.7,58.1),ug:io(v,58.3,58.7),ng:io(v,58.95,59.35),et:io(v,59.75,60.15)},born=io(v,55.2,56.6);
  AF.dots.forEach(function(d){var p=clamp((born-d[3]*.7)/.3);if(p<=0)return;var g=d[2]?on[AF.ord[d[2]-1]]:0,r=4.6+g*2.2;c.globalAlpha=p*(d[2]?1:.8);c.fillStyle=g>0?"rgb("+Math.round(lerp(255,242,g))+","+Math.round(lerp(255,176,g))+","+Math.round(lerp(255,30,g))+")":"#fff";c.beginPath();c.arc(d[0],d[1],r,0,6.2832);c.fill();});c.globalAlpha=1;
  var off={ke:[60,-10],ug:[-250,-100],ng:[-90,-150],et:[40,-140]};["ke","ug","ng","et"].forEach(function(k){var e=$("l-"+k),p=ease(on[k]);if(!CENT[k])return;place(e,90+CENT[k][0]+off[k][0],500+CENT[k][1]+off[k][1],p*(1-io(v,61.4,61.9)),.8+.2*p);});
  $("afr").style.opacity=1-io(v,61.4,62)*.78;$("afr").style.transform="translateY("+(-io(v,61.4,62.2)*0)+"px)";}

function render(t){var v=t-LEAD,i;
  scenes.forEach(function(s){var a=+s.dataset.s,b=+s.dataset.e;s.style.opacity=Math.min(io(v,a-.15,a+.2),1-io(v,b-.2,b+.1));s.style.visibility=(v>a-.2&&v<b+.15)?"visible":"hidden";});
  timed.forEach(function(el){var a=+el.dataset.in,o=el.dataset.out?+el.dataset.out:null,p=ease(io(v,a,a+.5)),q=o==null?0:ease(io(v,o-.3,o));el.style.opacity=p*(1-q);var base=el.classList.contains("node")?"":"";el.style.transform="translateY("+((1-p)*46-q*30)+"px)";});
  /* 1: amount counts up */
  var n=Math.round(2e6*eio(io(v,3.55,5.0))/1e4)*1e4;$("amt").textContent="USD "+n.toLocaleString("en-US");
  /* 2: timeline grows */
  $("tl").style.height=(600*eio(io(v,10.3,12.9)))+"px";
  /* 3: LC slides out of the bank, tenor steps, stuck */
  var p3=ease(io(v,17.6,18.5));place($("lc3"),lerp(360,580,p3),lerp(600,640,p3),p3*(1-io(v,27.3,27.8)*.0),lerp(.5,1,p3));$("lc3").style.transform+=" rotate("+lerp(-14,5,p3)+"deg)";
  var te=$("tenor");te.textContent=v<23.0?"6 months":v<24.05?"1 year":"2 years";var pop=Math.max(1-io(v,22.1,22.5),1-io(v,23.0,23.35),1-io(v,24.05,24.4));if(v>=22.1)te.style.transform="scale("+(1+.09*clamp(pop))+")";te.style.transformOrigin="left center";te.style.color=v>=27.5?RED:GOLD;
  /* 4: flows round the square */
  var a4=eio(io(v,33.0,35.2));place($("lc4"),lerp(300,690,a4),690,io(v,32.9,33.2)*(1-io(v,35.2,35.6)),1);
  var b4=eio(io(v,35.6,37.2));place($("c4b"),797,lerp(880,1100,b4),io(v,35.5,35.8)*(1-io(v,37.2,37.6)),1);var b5=eio(io(v,35.95,37.55));place($("c4b2"),797,lerp(880,1100,b5),io(v,35.85,36.15)*(1-io(v,37.55,37.9)),1);
  var c4=eio(io(v,36.7,38.3));place($("box4"),lerp(700,280,c4),1248,io(v,36.6,36.9)*(1-io(v,38.3,38.7)),1);
  var d4=eio(io(v,38.7,40.8));place($("c4d"),197,lerp(1100,880,d4),io(v,38.6,38.9)*(1-io(v,40.8,41.2)),1);
  var np=$("n-partner"),pu=io(v,32.8,33.3)*(1-io(v,37.6,38.2));np.firstElementChild.style.boxShadow="0 0 0 "+(18*pu)+"px rgba(242,176,30,.35),0 18px 50px rgba(2,30,16,.4)";
  [["p-a",32.9,35.2],["p-b",35.5,37.5],["p-c",36.6,38.4],["p-d",38.6,41]].forEach(function(r){$(r[0]).style.opacity=.25+.6*io(v,r[1],r[1]+.4);});
  /* 6: scan partners */
  var cards=[].slice.call(document.querySelectorAll(".pc")),res=[[1,0,1],[0,1,1],[1,1,1],[1,1,0]],when=[50.9,51.7,52.7];
  cards.forEach(function(cd,ci){var dots=cd.querySelectorAll("i");for(i=0;i<3;i++){var k=io(v,when[i]+ci*.06,when[i]+.25+ci*.06);dots[i].style.background=k<=0?"rgba(255,255,255,.25)":(res[ci][i]?GREEN:RED);dots[i].style.transform="scale("+(1+.25*Math.sin(Math.PI*k))+")";dots[i].style.boxShadow=k>0?"0 0 0 5px #fff":"none";}
    var win=ci===2?io(v,53.1,53.6):0,lose=ci!==2?io(v,53.0,53.5):0;cd.style.borderColor=win?GOLD:"rgba(255,255,255,.3)";cd.style.background=win?"rgba(242,176,30,"+(.28*win)+")":"rgba(255,255,255,.1)";cd.style.boxShadow=win?"0 0 0 "+(10*win)+"px rgba(242,176,30,.35)":"none";if(v>=+cd.dataset.in+.5)cd.style.opacity=1-.6*lose;});
  /* 7 */
  drawAfrica(v);
  /* 8: end card */
  var e8=ease(io(v,71.2,71.9));$("end").style.opacity=e8;$("end").style.transform="translateY("+((1-e8)*60)+"px) scale("+lerp(.94,1,e8)+")";
  $("brand").style.opacity=1-io(v,70.9,71.3);
  caption(v);
}
window.render=render;
fetch("countries-110m.json").then(function(r){return r.json();}).then(function(t){prepAfrica(t);window.READY=true;render(0);});
</script></body></html>'''
open('index.html','w',encoding='utf-8').write(html.replace('LOGO',logo))
print('written',len(html))
