logo=open('logo-inner.txt').read()
B=[  # voice start, end, image, headline (None = custom), extra html
 (0,3.0,'s01','An importer has an order to fill','<div class="tag" style="left:70px;top:610px;--r:-3deg" data-in="0.5"><span><b>Importer</b> Nairobi, Kenya</span></div>'),
 (3.0,5.55,'s02','She needs plastic resin worth','<div class="tag gold big" style="left:70px;top:560px;--r:-2deg" data-in="3.4"><span id="amt">USD 0</span></div>'),
 (5.55,7.3,'a03','From a supplier in Asia','<div class="tag" style="left:70px;top:450px;--r:-2deg" data-in="5.95"><span><b>Supplier</b> Shanghai, China</span></div>'),
 (7.3,10.2,'a04','The supplier wants paying when the goods ship','<div class="tag gold" style="left:70px;top:650px;--r:2deg" data-in="8.5"><span>Payment due at shipment</span></div>'),
 (10.2,15.8,'s05','She can pay once the goods are made and sold','<div class="tag red big" style="left:70px;top:1120px;--r:-4deg" data-in="14.2"><span>Months away</span></div>'),
 (15.8,18.0,'b06','Her bank is willing to help',''),
 (18.0,24.8,'b07','A letter of credit is a bank’s promise to pay','<div class="tag" style="left:70px;top:1090px;--r:-2deg" data-in="21.2"><span>But it pays out in</span></div><div class="tag gold big" style="left:70px;top:1200px;--r:2deg" data-in="22.1"><span id="tenor">6 months</span></div>'),
 (24.8,29.1,'a08','The supplier will not wait that long','<div class="stamp" id="stamp" style="left:210px;top:980px">Stuck</div>'),
 (29.1,32.7,'s09','A partner closes the gap',''),
 (32.7,37.8,'a10','The partner steps in','<div class="tag" style="left:70px;top:560px;--r:-2deg" data-in="33.0"><span><i>1</i> Accepts the bank’s long LC</span></div><div class="tag gold" style="left:70px;top:690px;--r:1.5deg" data-in="35.5"><span><i>2</i> Pays the supplier at shipment</span></div>'),
 (37.8,41.5,'b11','She settles with her own bank','<div class="tag green" style="left:70px;top:560px;--r:2deg" data-in="39.6"><span><i>3</i> When the letter of credit matures</span></div>'),
 (41.5,48.5,'a12','Everyone gets what they need','<div class="tag gold" style="left:70px;top:560px;--r:-2deg" data-in="42.3"><span>The supplier is paid on time</span></div><div class="tag gold" style="left:70px;top:680px;--r:1.5deg" data-in="44.2"><span>The importer has time to sell</span></div><div class="tag gold" style="left:70px;top:800px;--r:-1deg" data-in="45.9"><span>Her bank stays in the middle</span></div>'),
 (48.5,55.1,'s13',None,'<h1 data-in="48.6" data-out="53.5">The hard part is finding the right partner</h1><h1 class="gold" data-in="53.7">That is what we do</h1><div class="tag" style="left:70px;top:590px;--r:-3deg" data-in="50.8" data-out="53.5"><span>Her bank</span></div><div class="tag" style="left:360px;top:600px;--r:2deg" data-in="51.6" data-out="53.5"><span>Her goods</span></div><div class="tag" style="left:680px;top:590px;--r:-2deg" data-in="52.6" data-out="53.5"><span>Her tenor</span></div>'),
 (55.1,80,'s14',None,'''<h1 data-in="55.2" data-out="66.4" style="left:130px;right:130px">We make the introduction</h1>
   <canvas id="afr" width="820" height="820" class="abs" style="left:130px;top:520px"></canvas>
   <div class="tag gold sm" id="l-ke"><span>Kenya</span></div><div class="tag gold sm" id="l-ug"><span>Uganda</span></div><div class="tag gold sm" id="l-ng"><span>Nigeria</span></div><div class="tag gold sm" id="l-et"><span>Ethiopia</span></div>
   <div class="tag" style="left:130px;top:1010px;--r:-2deg" data-in="62.4" data-out="66.4"><span>No fee to the importer</span></div>
   <div class="tag" style="left:130px;top:1130px;--r:1.5deg" data-in="64.3" data-out="66.4"><span>We don’t lend</span></div>
   <div class="tag" style="left:130px;top:1250px;--r:-1deg" data-in="65.3" data-out="66.4"><span>We never hold your money</span></div>
   <h1 data-in="66.7" data-out="71.1" style="left:130px;right:130px">Tell us about your shipment</h1>
   <div class="tag gold" style="left:130px;top:640px;--r:-2deg" data-in="68.3" data-out="71.1"><span>An answer within 5 business days</span></div>
   <div class="tag" style="left:130px;top:800px;--r:1.5deg" data-in="69.4" data-out="71.1"><span>WhatsApp +971 50 566 3645</span></div>
   <div class="tag" style="left:130px;top:920px;--r:-1deg" data-in="69.8" data-out="71.1"><span>enquiries@shortlist.ae</span></div>
   <div class="abs" id="end" style="left:0;right:0;top:500px;text-align:center">
     <svg viewBox="0 0 400 400" style="width:430px;height:430px;color:#fff;filter:drop-shadow(0 16px 26px rgba(2,30,16,.5))">LOGO</svg>
     <div style="font:800 96px/1 'Bricolage';letter-spacing:-.035em;margin-top:24px">Africa Trade<br>Connect</div>
     <div style="font:600 34px/1 'Instrument';letter-spacing:.22em;text-transform:uppercase;margin-top:30px;color:#CDE6D5">by Shortlist</div>
     <div class="tag gold" style="position:static;display:inline-block;margin-top:56px;--r:-1.5deg"><span>WhatsApp +971 50 566 3645</span></div>
   </div>'''),
]
from PIL import Image
scenes=''; prev=None
for i,(s,e,img,h,extra) in enumerate(B):
    w={'a':'as','b':'bk'}.get(img[0],'af'); w='mix' if img=='a12' else w
    c=Image.open(f'img/{img}.jpg').convert('RGB').crop((0,120,1152,420)).resize((1,1)).getpixel((0,0))
    wipe=' data-wipe="1"' if (prev is not None and w!=prev) else ''; prev=w
    hin=10.8 if img=='s05' else s+0.1
    scr='' if img=='s14' else f'<div class="scrim" style="background:linear-gradient(rgba({c[0]},{c[1]},{c[2]},.97) 0,rgba({c[0]},{c[1]},{c[2]},.9) 38%,rgba({c[0]},{c[1]},{c[2]},0) 100%)"></div>'
    scenes+=f'<div class="scene" data-s="{s}" data-e="{e}" data-w="{w}"{wipe}><img class="bg" src="img/{img}.jpg" alt="">'+scr+(f'<h1 class="{"ink" if w=="bk" else ""}" data-in="{hin:.2f}">{h}</h1>' if h else '')+extra+'</div>\n'
html = r'''<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><title>ATC explainer</title>
<style>
@font-face{font-family:"Bricolage";font-weight:700;src:url(fonts/bricolage-grotesque-latin-700-normal.woff2) format("woff2")}
@font-face{font-family:"Bricolage";font-weight:800;src:url(fonts/bricolage-grotesque-latin-800-normal.woff2) format("woff2")}
@font-face{font-family:"Instrument";font-weight:500;src:url(fonts/instrument-sans-latin-500-normal.woff2) format("woff2")}
@font-face{font-family:"Instrument";font-weight:600;src:url(fonts/instrument-sans-latin-600-normal.woff2) format("woff2")}
:root{--red:#D21F26;--gold:#F2B01E;--green:#0E8A4A;--ink:#111;--paper:#FBF7EC}
*{box-sizing:border-box;margin:0;padding:0}
html,body{width:1080px;height:1920px;overflow:hidden;background:#04331C}
#stage{position:relative;width:1080px;height:1920px;overflow:hidden;color:#fff;font-family:"Instrument",Arial,sans-serif;background:#0A6B39}
.abs{position:absolute}
.scene{position:absolute;inset:0;opacity:0;overflow:hidden}
.bg{position:absolute;left:0;top:0;width:1080px;height:1920px;transform-origin:50% 62%}
h1{z-index:45;font:800 84px/1.02 "Bricolage",Arial;letter-spacing:-.03em;position:absolute;left:70px;right:70px;top:318px;text-wrap:balance;text-shadow:0 4px 0 rgba(4,46,25,.55),0 10px 30px rgba(4,46,25,.5)}
h1.gold{color:var(--gold)}h1.ink{color:#111;text-shadow:none}
.tag.green span{background:var(--green);color:#fff}
#route{position:absolute;inset:0;z-index:30;background:#F2B01E;visibility:hidden}#route canvas{position:absolute;left:0;top:0}
#edge{position:absolute;top:-100px;width:26px;height:2120px;background:var(--gold);z-index:48;opacity:0;box-shadow:0 0 0 8px rgba(17,17,17,.9)}
#brand.ink{color:#111;filter:none}#brand.ink svg{color:#111!important}#brand.ink small{color:#333}
.tag{position:absolute;z-index:46;filter:drop-shadow(0 12px 14px rgba(2,24,13,.5));transform-origin:20% 50%}
.tag span{display:block;background:var(--paper);color:var(--ink);font:600 44px/1.12 "Instrument";padding:22px 34px 24px;clip-path:polygon(0.8% 6%,99.4% 0,100% 93%,1.6% 100%);white-space:nowrap}
.tag b{font:800 46px/1 "Bricolage";letter-spacing:-.01em;margin-right:12px}
.tag i{font:800 40px/1 "Bricolage";font-style:normal;display:inline-grid;place-items:center;width:62px;height:62px;border-radius:50%;background:var(--ink);color:#fff;margin-right:16px;vertical-align:middle}
.tag.gold span{background:var(--gold)}.tag.red span{background:var(--red);color:#fff}
.tag.big span{font:800 104px/1 "Bricolage";letter-spacing:-.035em;padding:26px 40px 30px;font-variant-numeric:tabular-nums}
.tag.sm span{font-size:36px;padding:14px 22px 16px}
.stamp{position:absolute;z-index:46;font:800 190px/1 "Bricolage";letter-spacing:-.02em;text-transform:uppercase;color:var(--red);background:var(--paper);border:16px solid var(--red);padding:16px 50px 26px;transform-origin:center;filter:drop-shadow(0 18px 20px rgba(2,24,13,.55))}
#brand{position:absolute;left:66px;top:150px;display:flex;align-items:center;gap:20px;filter:drop-shadow(0 4px 10px rgba(4,46,25,.6))}
#brand svg{width:88px;height:88px}
#brand b{font:700 38px/1 "Bricolage";letter-spacing:-.02em;display:block}
#brand small{font:600 20px/1 "Instrument";letter-spacing:.18em;text-transform:uppercase;display:block;margin-top:8px;color:#DDF0E3}
#rule{position:absolute;left:0;right:0;top:0;height:18px;background:linear-gradient(var(--red) 0 6px,var(--gold) 6px 12px,var(--green) 12px 18px)}
#cap{position:absolute;left:50px;right:50px;top:1452px;text-align:center;filter:drop-shadow(0 12px 16px rgba(2,24,13,.55))}
#cap span{display:inline-block;background:var(--paper);padding:20px 36px 24px;font:600 58px/1.2 "Instrument";letter-spacing:-.01em;clip-path:polygon(0.6% 5%,99.5% 0,100% 94%,1.2% 100%)}
#cap em{font-style:normal;color:rgba(17,17,17,.42)}#cap em.on{color:#111}#cap em.now{color:var(--red)}
.scrim{position:absolute;left:0;right:0;top:0;height:700px;z-index:40;background:linear-gradient(rgba(9,96,52,.96) 0,rgba(9,96,52,.9) 38%,rgba(9,96,52,0) 100%)}
#grain,#rule,#brand,#cap{z-index:50}
#grain{position:absolute;inset:0;background:url(noise.png);opacity:.10;mix-blend-mode:multiply;pointer-events:none}
</style></head><body>
<div id="stage">
SCENES
  <div id="route"><canvas id="rt" width="1080" height="1920"></canvas><div class="tag red" id="r-cn" style="--r:-3deg"><span>China</span></div><div class="tag green" id="r-ke" style="--r:2deg"><span>Kenya</span></div></div>
  <div id="edge"></div>
  <div id="grain"></div>
  <div id="rule"></div>
  <div id="brand"><svg viewBox="0 0 400 400" style="color:#fff">LOGO</svg><div><b>Africa Trade Connect</b><small>by Shortlist</small></div></div>
  <div id="cap"><span></span></div>
</div>
<script src="vendor/d3-array.min.js"></script><script src="vendor/d3-geo.min.js"></script><script src="vendor/topojson-client.min.js"></script><script src="data.js"></script>
<script>
var LEAD=0.4;
var clamp=function(x,a,b){return Math.max(a==null?0:a,Math.min(b==null?1:b,x));};
var ease=function(x){x=clamp(x);return 1-Math.pow(1-x,3);};
var back=function(x){x=clamp(x);var c=1.9;return 1+(c+1)*Math.pow(x-1,3)+c*Math.pow(x-1,2);};
var io=function(v,a,b){return clamp((v-a)/(b-a));};
var eio=function(x){x=clamp(x);return x<.5?4*x*x*x:1-Math.pow(-2*x+2,3)/2;};
var lerp=function(a,b,p){return a+(b-a)*p;};
var $=function(id){return document.getElementById(id);};
var scenes=[].slice.call(document.querySelectorAll(".scene")),timed=[].slice.call(document.querySelectorAll("[data-in]"));
var KB=[[50,62,1],[40,70,-1],[60,60,1],[50,66,-1],[45,64,1],[55,66,1],[50,60,-1],[58,66,1],[50,64,1],[45,62,-1],[55,64,1],[50,68,1],[52,60,1],[50,50,0]];
scenes.forEach(function(s,i){var b=s.querySelector(".bg");b.style.transformOrigin=KB[i][0]+"% "+KB[i][1]+"%";});

var chunks=[],cur=[];WORDS.forEach(function(w,i){cur.push(i);var len=cur.map(function(k){return WORDS[k].w;}).join(" ").length;if(/[.,:]$/.test(w.w)||cur.length>=5||len>24){chunks.push(cur);cur=[];}});if(cur.length)chunks.push(cur);
function caption(v){var c=null;for(var i=0;i<chunks.length;i++){var a=WORDS[chunks[i][0]].s,b=(i+1<chunks.length?WORDS[chunks[i+1][0]].s:WORDS[chunks[i][chunks[i].length-1]].e+.6);if(v>=a-.05&&v<b-.05){c=chunks[i];break;}}
  var box=$("cap").firstElementChild;if(!c||v>71.2){box.style.opacity=0;return;}box.style.opacity=1;
  box.innerHTML=c.map(function(k){var w=WORDS[k];return'<em class="'+(v>=w.s&&v<w.e+.12?"now":v>=w.e?"on":"")+'">'+w.w+'</em>';}).join(" ");}

var AF=null,FOC={"404":"ke","800":"ug","566":"ng","231":"et"},CENT={},SZ=820;
var OUT={Yemen:1,"Saudi Arabia":1,Spain:1,Portugal:1,Italy:1,Greece:1,Turkey:1,Israel:1,Jordan:1,Iraq:1,Syria:1,Lebanon:1,Cyprus:1,Oman:1,Kuwait:1,Palestine:1};
function prepAfrica(topo){var all=topojson.feature(topo,topo.objects.countries).features.filter(function(f){var c=d3.geoCentroid(f);return c[0]>-20&&c[0]<53&&c[1]>-36&&c[1]<38&&!OUT[f.properties.name];});
  var fc={type:"FeatureCollection",features:all},pr=d3.geoMercator().fitExtent([[20,20],[SZ-20,SZ-20]],fc),m=document.createElement("canvas");m.width=m.height=SZ;var mc=m.getContext("2d"),mp=d3.geoPath(pr,mc);
  mc.fillStyle="rgb(255,0,0)";mc.beginPath();mp(fc);mc.fill();var ord=["ke","ug","ng","et"];
  all.forEach(function(f){var k=FOC[f.id];if(!k)return;mc.fillStyle="rgb(255,"+((ord.indexOf(k)+1)*50)+",0)";mc.beginPath();mp(f);mc.fill();CENT[k]=pr(d3.geoCentroid(f));});
  var px=mc.getImageData(0,0,SZ,SZ).data,dots=[],st=14;for(var y=8;y<SZ;y+=st)for(var x=8+((y/st|0)%2)*st/2;x<SZ;x+=st){var o=(y*SZ+(x|0))*4;if(px[o]>128)dots.push([x,y,Math.round(px[o+1]/50),Math.random()]);}
  AF={dots:dots,ord:ord};}
function drawAfrica(v){if(!AF)return;var c=$("afr").getContext("2d");c.clearRect(0,0,SZ,SZ);var on={ke:io(v,57.7,58.1),ug:io(v,58.3,58.7),ng:io(v,58.95,59.35),et:io(v,59.75,60.15)},born=io(v,55.3,56.7);
  AF.dots.forEach(function(d){var p=clamp((born-d[3]*.7)/.3);if(p<=0)return;var g=d[2]?on[AF.ord[d[2]-1]]:0,r=4.4+g*2.2;c.globalAlpha=p*(d[2]?1:.85);c.fillStyle=g>0?"rgb("+Math.round(lerp(251,242,g))+","+Math.round(lerp(247,176,g))+","+Math.round(lerp(236,30,g))+")":"#FBF7EC";c.beginPath();c.arc(d[0],d[1],r,0,6.2832);c.fill();});c.globalAlpha=1;
  var off={ke:[50,-10],ug:[-230,-90],ng:[-90,-140],et:[30,-130]},rot={ke:3,ug:-3,ng:-2,et:2},fade=1-io(v,61.4,61.9);
  ["ke","ug","ng","et"].forEach(function(k){var e=$("l-"+k),p=back(on[k]);if(!CENT[k])return;e.style.left=(130+CENT[k][0]+off[k][0])+"px";e.style.top=(520+CENT[k][1]+off[k][1])+"px";e.style.opacity=clamp(on[k]*3)*fade;e.style.transform="rotate("+rot[k]+"deg) scale("+(.6+.4*p)+")";});
  $("afr").style.opacity=(1-io(v,61.4,62)*.8)*(1-io(v,66.2,66.6));}

var RT=null,RP=null;
function prepRoute(topo){var fs=topojson.feature(topo,topo.objects.countries).features,pr=d3.geoEquirectangular().scale(430).center([80,12]).translate([540,900]);RP=pr;
  var m=document.createElement("canvas");m.width=1080;m.height=1920;var mc=m.getContext("2d"),mp=d3.geoPath(pr,mc);
  fs.forEach(function(f){var c=d3.geoCentroid(f),af=c[0]>-20&&c[0]<53&&c[1]>-36&&c[1]<38&&!OUT[f.properties.name];mc.fillStyle=f.id==="156"?"rgb(255,200,0)":af?"rgb(255,100,0)":"rgb(255,0,0)";mc.beginPath();mp(f);mc.fill();});
  var px=mc.getImageData(0,0,1080,1920).data,d=[],st=17;for(var y=330;y<1440;y+=st)for(var x=6+((y/st|0)%2)*st/2;x<1080;x+=st){var o=(y*1080+(x|0))*4;if(px[o]>128)d.push([x,y,px[o+1]>150?2:px[o+1]>50?1:0]);}
  RT=d;}
function drawRoute(v){var el=$("route");if(!RT||v<9.1||v>10.95){el.style.visibility="hidden";return;}el.style.visibility="visible";
  var wi=eio(io(v,9.15,9.5)),wo=eio(io(v,10.55,10.9));
  if(wo>0){var x0=lerp(100,-20,wo);el.style.clipPath="polygon(0 0,"+x0+"% 0,"+(x0+20)+"% 100%,0 100%)";}
  else{var x1=lerp(120,0,wi);el.style.clipPath=wi>=1?"none":"polygon("+x1+"% 0,100% 0,100% 100%,"+(x1-20)+"% 100%)";}
  var c=$("rt").getContext("2d");c.clearRect(0,0,1080,1920);
  RT.forEach(function(d){c.fillStyle=d[2]===2?"#D21F26":d[2]===1?"#0E8A4A":"rgba(17,17,17,.3)";c.beginPath();c.arc(d[0],d[1],d[2]?6:5,0,6.2832);c.fill();});
  var A=RP([121.5,31.2]),Z=RP([39.7,-4.05]),M=[(A[0]+Z[0])/2,(A[1]+Z[1])/2+330],p=eio(io(v,9.45,10.5));
  function pt(t){var u=1-t;return[u*u*A[0]+2*u*t*M[0]+t*t*Z[0],u*u*A[1]+2*u*t*M[1]+t*t*Z[1]];}
  c.lineWidth=12;c.lineCap="round";c.strokeStyle="#111";c.setLineDash([4,26]);c.beginPath();for(var k=0;k<=60;k++){var q=pt(p*k/60);k?c.lineTo(q[0],q[1]):c.moveTo(q[0],q[1]);}c.stroke();c.setLineDash([]);
  [A,Z].forEach(function(P,i){if(i&&p<.98)return;c.fillStyle="#111";c.beginPath();c.arc(P[0],P[1],22,0,6.2832);c.fill();c.fillStyle="#fff";c.beginPath();c.arc(P[0],P[1],9,0,6.2832);c.fill();});
  var S=pt(p);c.fillStyle="#fff";c.beginPath();c.arc(S[0],S[1],30,0,6.2832);c.fill();c.fillStyle="#D21F26";c.beginPath();c.arc(S[0],S[1],20,0,6.2832);c.fill();
  var cn=$("r-cn"),ke=$("r-ke");cn.style.left=(A[0]-250)+"px";cn.style.top=(A[1]-170)+"px";cn.style.opacity=1;cn.style.transform="rotate(-3deg)";
  var kp=back(io(v,10.3,10.6));ke.style.left=(Z[0]-30)+"px";ke.style.top=(Z[1]+60)+"px";ke.style.opacity=clamp(io(v,10.3,10.42));ke.style.transform="rotate(2deg) scale("+(.6+.4*kp)+")";}
function render(t){var v=t-LEAD;
  var edgeOn=false;
  scenes.forEach(function(s,i){var a=+s.dataset.s,b=+s.dataset.e;s.style.visibility=(v>a-.3&&v<b+.35)?"visible":"hidden";s.style.zIndex=i;
    if(s.dataset.wipe){var w=eio(io(v,a-.25,a+.25));s.style.opacity=v>=a-.25?1:0;
      if(w>=1)s.style.clipPath="none";else if(i%2){var x0=lerp(120,0,w);s.style.clipPath="polygon("+x0+"% 0,100% 0,100% 100%,"+(x0-20)+"% 100%)";if(w>0&&!(v>9.2&&v<10.9))edge((x0-10)*10.8,6.42);}
      else{var x1=lerp(-20,100,w);s.style.clipPath="polygon(0 0,"+x1+"% 0,"+(x1+20)+"% 100%,0 100%)";if(w>0&&!(v>9.2&&v<10.9))edge((x1+10)*10.8,-6.42);}
    }else s.style.opacity=io(v,a-.18,a+.18);
    var p=io(v,a-.2,Math.min(b,a+12)+.2),bg=s.querySelector(".bg");bg.style.transform="scale("+(1.02+(i===13?.03:.085)*p)+") translate("+(KB[i][2]*(p-.5)*-16)+"px,"+((p-.5)*-10)+"px)";});
  function edge(cx,deg){edgeOn=true;var e=$("edge");e.style.opacity=1;e.style.left=(cx-13)+"px";e.style.transform="rotate("+deg+"deg)";}
  if(!edgeOn)$("edge").style.opacity=0;
  drawRoute(v);
  var cs=null;scenes.forEach(function(s){if(v>=+s.dataset.s)cs=s;});
  $("brand").classList.toggle("ink",(cs&&cs.dataset.w==="bk")||(v>9.32&&v<10.72));
  timed.forEach(function(el){var a=+el.dataset.in,o=el.dataset.out?+el.dataset.out:null,q=o==null?0:ease(io(v,o-.3,o));
    if(el.classList.contains("tag")){var p=back(io(v,a,a+.45)),r=el.style.getPropertyValue("--r")||"0deg";el.style.opacity=clamp(io(v,a,a+.15))*(1-q);el.style.transform="rotate(calc("+r+" * "+(2-p).toFixed(3)+")) scale("+(.55+.45*p).toFixed(3)+") translateY("+(-q*30)+"px)";}
    else{var p2=ease(io(v,a,a+.5));el.style.opacity=p2*(1-q);el.style.transform="translateY("+((1-p2)*46-q*30)+"px)";}});
  var n=Math.round(2e6*eio(io(v,3.55,5.0))/1e4)*1e4;$("amt").textContent="USD "+n.toLocaleString("en-US");
  var te=$("tenor");te.textContent=v<23.0?"6 months":v<24.05?"1 year":"2 years";
  var pop=Math.max(1-io(v,23.0,23.3),1-io(v,24.05,24.35));if(v>=22.6)te.parentNode.style.transform="rotate(2deg) scale("+(1+.08*clamp(pop))+")";
  var st=$("stamp"),sp=io(v,27.55,27.85);st.style.opacity=clamp(sp*4);st.style.transform="rotate(-11deg) scale("+(2.2-1.2*ease(sp))+")";
  drawAfrica(v);
  var e8=ease(io(v,71.2,71.9));$("end").style.opacity=e8;$("end").style.transform="translateY("+((1-e8)*60)+"px) scale("+lerp(.94,1,e8)+")";
  $("brand").style.opacity=1-io(v,54.8,55.2);
  caption(v);
}
window.render=render;
var imgs=[].slice.call(document.images);
Promise.all(imgs.map(function(im){return im.decode?im.decode().catch(function(){}):null;}).concat([fetch("countries-110m.json").then(function(r){return r.json();}).then(function(t){prepAfrica(t);prepRoute(t);})])).then(function(){window.READY=true;render(0);});
</script></body></html>'''
open('index.html','w',encoding='utf-8').write(html.replace('SCENES',scenes).replace('LOGO',logo))
print('written')
