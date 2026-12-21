
const Q=[
{id:"goal",s:"Goals",t:"What's your main goal?",o:[["trade","Start or run a business"],["hold","Hold assets like property, shares or investments"],["succ","Plan succession or pass on wealth"],["raise","Raise investment"],["restr","Restructure or move an existing company"],["several","A mix of business, assets and succession"],["other","Other"]]},
{id:"res",s:"You",t:"Where are you based?",o:[["uae","UAE resident"],["gcc","Elsewhere in the GCC"],["intl","Outside the GCC"],["other","Other"]]},
{id:"visa",s:"You",t:"Do you need a UAE residence visa through this structure?",o:[["yes","Yes"],["no","No"],["unsure","Not sure"]]},
{id:"fam",s:"You",t:"Who else is involved?",o:[["me","Just me"],["spouse","Me and my spouse"],["kids","My family, including children"],["partners","Business partners or co-founders"],["both","Family and business partners"],["other","Other"]]},
{id:"minors",s:"You",t:"Do you have children under 18?",o:[["yes","Yes"],["no","No"]]},
{id:"cust",s:"Business",t:"Who will the business sell to?",o:[["onshore","Customers inside the UAE (mainland)"],["intl","Customers outside the UAE"],["mix","A mix of both"],["none","No trading, holding only"],["other","Other"]],skip:a=>!has(a.goal,"trade")&&!has(a.goal,"raise")&&!has(a.goal,"restr")},
{id:"act",s:"Business",t:"What kind of activity?",o:[["serv","Consulting or professional services"],["tech","Technology or digital"],["goods","Trading physical goods"],["fin","Investment, fintech or financial"],["re","Real estate"],["other","Other"]],skip:a=>!has(a.goal,"trade")&&!has(a.goal,"raise")&&!has(a.goal,"restr")},
{id:"office",s:"Business",t:"Do you need a physical office?",o:[["yes","Yes, a real office"],["flex","Flexi-desk is fine"],["no","No office needed"]],skip:a=>!has(a.goal,"trade")&&!has(a.goal,"raise")&&!has(a.goal,"restr")},
{id:"inv",s:"Business",t:"Do you plan to bring in outside investors?",o:[["soon","Yes, within 12 months"],["later","Maybe later"],["no","No"]]},
{id:"exist",s:"Business",t:"Do you already own UAE companies?",o:[["none","None"],["one","One"],["many","Two or more"]]},
{id:"assets",s:"Assets",t:"What's the main asset you want to structure or protect?",o:[["prop","UAE property"],["shares","Company shares"],["port","Investment portfolios or bank accounts"],["over","Assets outside the UAE"],["several","Several of these"],["nil","None yet"],["other","Other"]]},
{id:"val",s:"Assets",t:"Roughly what are those assets worth?",o:[["s","Under AED 2 million"],["m","AED 2 to 10 million"],["l","AED 10 to 50 million"],["xl","Over AED 50 million"]],skip:a=>has(a.assets,"nil")},
{id:"succ",s:"Succession",t:"How important is planning what happens to your assets after you?",o:[["high","Very important"],["med","Somewhat"],["low","Not a priority now"]]},
{id:"control",s:"Succession",t:"What should happen to your assets after you're gone?",o:[["direct","Pass directly to my heirs"],["central","Stay together, managed for the family"],["unsure","Not sure yet"],["other","Other"]],skip:a=>a.succ==="low"},
{id:"gov",s:"Succession",t:"Would clear family rules help, e.g. who decides, who benefits, how disputes are settled?",o:[["yes","Yes"],["maybe","Maybe"],["no","No"]],skip:a=>!(has(a.fam,"kids")||has(a.fam,"family")||has(a.fam,"spouse"))},
{id:"conf",s:"Priorities",t:"How important is keeping ownership private?",o:[["high","Very important"],["med","Somewhat"],["low","Not important"]]},
{id:"budget",s:"Priorities",t:"What matters more on cost?",o:[["low","Keep it as lean as possible"],["bal","Balanced"],["prem","Best-in-class, cost is secondary"]]},
{id:"when",s:"Priorities",t:"When do you want to start?",o:[["now","Now"],["3m","Within 3 months"],["exp","Just exploring"]]}
];
const has=(v,k)=>Array.isArray(v)&&v.includes(k);
let A={},T={},i=0;
const EXP={goal:{several:["trade","hold","succ"]},fam:{kids:["kids","family","spouse"],both:["kids","family","spouse","partners"]},assets:{several:["prop","shares","port"]}};
const MULTI=["goal","fam","assets"];
function E(){const e={...A};MULTI.forEach(q=>{if(A[q]!=null)e[q]=(EXP[q]&&EXP[q][A[q]])||[A[q]]});return e}
const $=id=>document.getElementById(id);
function visible(){const e=E();return Q.filter(q=>!(q.skip&&q.skip(e)))}
function render(){
 const vq=visible(),q=vq[i];
 $("count").textContent=`Question ${i+1} of ${vq.length}`;
 $("section").textContent=q.s;
 $("fill").style.width=(i/vq.length*100)+"%";
 $("qtext").textContent=q.t;$("qhint").textContent=q.h||"";
 const o=$("opts");o.className="opts radio";o.innerHTML="";
 q.o.forEach(([k,l])=>{const b=document.createElement("button");b.type="button";b.className="opt";
  b.setAttribute("aria-pressed",A[q.id]===k);
  b.innerHTML='<span class="box"></span><span></span>';b.lastChild.textContent=l;
  b.onclick=()=>{A[q.id]=k;render();if(k==="other"){setTimeout(()=>$("other").focus(),0)}else setTimeout(next,180)};
  o.appendChild(b)});
 if(A[q.id]==="other"){const w=document.createElement("label");w.className="otherbox";w.innerHTML='<span>Please tell us</span><input id="other" type="text" maxlength="200" autocomplete="off">';o.appendChild(w);
  const inp=w.querySelector("input");inp.value=T[q.id]||"";inp.oninput=()=>{T[q.id]=inp.value;$("next").disabled=!inp.value.trim()};inp.onkeydown=e=>{if(e.key==="Enter")next()}}
 $("back").style.visibility=i===0?"hidden":"visible";
 const isOther=A[q.id]==="other";
 $("next").style.display=isOther?"":"none";
 $("next").disabled=isOther&&!(T[q.id]||"").trim();
 $("next").textContent=i===vq.length-1?"See results":"Continue";
}
function next(){const vq=visible();const q=vq[i];if(!A[q.id])return;if(A[q.id]==="other"&&!(T[q.id]||"").trim())return;if(i<vq.length-1){i++;render()}else results()}
$("next").onclick=next;
$("back").onclick=()=>{if(i>0){i--;render()}};
$("start").onclick=()=>{$("intro").hidden=true;$("quiz").hidden=false;i=0;render()};
$("restart").onclick=()=>{A={};T={};i=0;$("results").hidden=true;$("quiz").hidden=false;render();scrollTo(0,0)};

const S={
 ml:{n:"Mainland company (DED / DET)",d:"Trade freely with customers anywhere in the UAE, including government contracts.",tag:"Operating company"},
 fz:{n:"Free zone company",d:"Fast, cost-effective setup with 100% foreign ownership, visas and flexible office options. Free zones include DMCC, IFZA, RAKEZ and SPC.",tag:"Operating company"},
 dmcc:{n:"DMCC company",d:"A premium Dubai free zone address, strong for commodities, trading and services with banking credibility.",tag:"Operating company"},
 hold:{n:"DIFC or ADGM holding company / SPV",d:"Holds shares, property or investments under English common law, keeping assets separate from trading risk.",tag:"Holding"},
 rak:{n:"RAK ICC company",d:"A lower-cost holding vehicle for shares and certain UAE property, with no office or visa.",tag:"Holding"},
 fdn:{n:"DIFC or ADGM foundation",d:"An entity with no shareholders that holds family assets, keeps them together after you and lets you set the rules for beneficiaries.",tag:"Succession"},
 will:{n:"DIFC or ADGM will",d:"A court-registered will that sets out who inherits your UAE assets and who becomes guardian of your children.",tag:"Succession"},
 gov:{n:"Family governance charter",d:"Written family rules: who decides, who benefits, how the next generation is brought in and how disputes are handled.",tag:"Governance"},
 vc:{n:"Investor-ready structure",d:"A DIFC or ADGM holding company above your operating company, with clean cap table, records and data room, as investors expect.",tag:"Fundraising"},
 adm:{n:"Ongoing compliance & administration",d:"Corporate tax, ESR, AML, renewals, resolutions and registers kept current across all your entities.",tag:"Maintenance"}
};
function score(){
 const A=E();
 const s={},r={};Object.keys(S).forEach(k=>{s[k]=0;r[k]=[]});
 const add=(k,p,why)=>{s[k]+=p;if(why&&!r[k].includes(why))r[k].push(why)};
 const biz=has(A.goal,"trade")||has(A.goal,"restr");
 if(biz){
  if(A.cust==="onshore"){add("ml",5,"You sell to customers inside the UAE");}
  if(A.cust==="mix"){add("ml",3,"Part of your sales are inside the UAE");add("fz",2,"Free zone works for your international sales")}
  if(A.cust==="intl"){add("fz",5,"Your customers are outside the UAE");}
  if(A.act==="goods"){add("dmcc",3,"DMCC suits trading in goods");add("fz",1)}
  if(A.act==="tech"||A.act==="serv"){add("fz",2,"Services and tech fit free zone licences well")}
  if(A.act==="fin"){add("hold",2,"Financial activity is best placed in DIFC or ADGM")}
  if(A.office==="yes"){add("ml",1);add("dmcc",1,"You want a real office")}
  if(A.office==="flex"||A.office==="no"){add("fz",2,"Flexi-desk keeps costs down")}
  if(A.visa==="yes"){add("fz",1,"You need a UAE residence visa");add("ml",1)}
  if(A.budget==="low"){add("fz",2,"Lowest setup and renewal cost")}
  if(A.budget==="prem"){add("dmcc",2,"A premium free zone address")}
 } else if(A.visa==="yes"){add("fz",4,"A free zone company is the simplest way to get a residence visa")}
 if(has(A.goal,"hold")||has(A.assets,"shares")||has(A.assets,"port")){
  add("hold",3,"You want to hold assets separately from trading risk");
  if(A.budget==="low"){add("rak",4,"A lean holding vehicle fits your budget")}else add("rak",1);
  if(A.exist==="many"){add("hold",3,"You already own several companies")}
  if(A.exist==="one"){add("hold",1)}
 }
 if(has(A.assets,"prop")){add("hold",1,"UAE property can be held through a company");add("rak",1);add("will",2,"You own UAE property")}
 if(has(A.assets,"over")){add("fdn",2,"A foundation can hold assets from several countries");add("hold",1)}
 if(has(A.goal,"raise")||A.inv==="soon"){add("vc",6,"You plan to raise investment");add("hold",2,"Investors usually expect a DIFC or ADGM holding company")}
 if(A.inv==="later"){add("vc",2,"Setting up investor-ready now saves rework later")}
 if(has(A.goal,"succ")){add("will",3,"You want to plan succession");add("fdn",2)}
 if(A.succ==="high"){add("will",3,"Succession is a priority for you");add("fdn",2)}
 if(A.succ==="med"){add("will",2)}
 if(A.minors==="yes"){add("will",4,"A will lets you appoint guardians for your children")}
 if(A.control==="central"){add("fdn",5,"You want assets kept together and managed for the family")}
 if(A.control==="direct"){add("will",2,"You want assets to pass directly to your heirs")}
 if(A.val==="l"){add("fdn",3,"Your asset base justifies a dedicated structure");add("hold",1)}
 if(A.val==="xl"){add("fdn",5,"A foundation is well suited to larger family wealth");add("gov",2);add("hold",2)}
 if(A.val==="s"&&A.budget==="low"){s.fdn-=2}
 if(A.gov==="yes"){add("gov",5,"You want clear family rules")}
 if(A.gov==="maybe"){add("gov",2)}
 if(has(A.fam,"family")){add("gov",2,"Several family members are involved");add("fdn",1)}
 if(has(A.fam,"partners")){add("hold",1,"Partners are involved, so ownership needs to be clear")}
 if(A.conf==="high"){add("fdn",3,"Foundations keep beneficiaries off public registers");add("hold",1)}
 if(A.conf==="med"){add("fdn",1)}
 const n=Object.keys(A).length;const entities=["ml","fz","dmcc","hold","rak","fdn","vc"].filter(k=>s[k]>=4).length;
 if(entities>=2||A.exist!=="none"){add("adm",3,"More than one entity means more filings to keep on top of")}
 if(biz||has(A.goal,"hold")){add("adm",2,"Corporate tax and renewals apply every year")}
 if(s.ml>=4&&s.fz>=4&&s.fz>s.ml){s.ml-=1}
 if(s.dmcc>0&&s.fz>0&&A.budget!=="prem"){s.dmcc=Math.min(s.dmcc,s.fz-1)}
 return Object.keys(S).map(k=>({k,s:s[k],r:r[k]})).filter(x=>x.s>=3).sort((a,b)=>b.s-a.s);
}
function results(){
 const res=score();const top=res.slice(0,5);const max=top.length?top[0].s:1;
 const L=$("list");L.innerHTML="";
 top.forEach((x,j)=>{const o=S[x.k];const fit=x.s/max>=.75?"Strong fit":x.s/max>=.45?"Good fit":"Worth considering";
  const d=document.createElement("article");d.className="res"+(j===0?" top":"");
  d.innerHTML=`<div class="res-h"><h3></h3><span class="tag"></span></div><p></p><ul></ul>`;
  d.querySelector("h3").textContent=o.n;d.querySelector(".tag").textContent=fit+" · "+o.tag;d.querySelector("p").textContent=o.d;
  const ul=d.querySelector("ul");x.r.slice(0,3).forEach(w=>{const li=document.createElement("li");li.textContent=w;ul.appendChild(li)});if(!x.r.length)ul.remove();
  L.appendChild(d)});
 if(!top.length){L.innerHTML='<article class="res"><h3>Let’s talk it through</h3><p>Your answers don’t point to one clear structure yet. A short WhatsApp chat is the quickest way to narrow it down.</p></article>'}
 const C=$("combo");C.innerHTML="";
 const picks=top.filter(x=>x.k!=="adm").slice(0,3);
 if(picks.length>=2){C.innerHTML='<div class="combo"><p class="eyebrow" style="color:#D9BE8C">Suggested combination</p><h2 class="serif" style="margin:0;font-size:32px">How these could work together</h2><p>Many clients use an operating company to trade, a holding layer to own it, and a will or foundation to decide what happens next.</p><div class="chips"></div></div>';
  const ch=C.querySelector(".chips");picks.forEach(x=>{const c=document.createElement("span");c.className="chip";c.textContent=S[x.k].n;ch.appendChild(c)})}
 const lab=(q,v)=>{if(v==="other")return "Other: "+(T[q]||"");const qq=Q.find(z=>z.id===q);return Object.fromEntries(qq.o)[v]};
 let msg="Hey Shortlist, I am looking to use your Dubai expertise, please connect me to an advisor immediately.\n\nI used the structure selector on your website.\n\nSuggested options: "+(top.map(x=>S[x.k].n).join("; ")||"none clear")+"\n\nMy answers:\n";
 visible().forEach(q=>{if(A[q.id])msg+="- "+q.t+" "+lab(q.id,A[q.id])+"\n"});
 msg+="\nI'd like to discuss my options.";
 $("wa").href="https://wa.me/971505663645?text="+encodeURIComponent(msg);
 $("quiz").hidden=true;$("results").hidden=false;scrollTo(0,0);
}
