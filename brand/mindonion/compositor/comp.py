"""Reel 4 - Decode what relapse says. Pop-up parallax + 3D card-flip decoder + seamless loop."""
import json, math, random, os, sys
import numpy as np
from PIL import Image, ImageDraw, ImageFont, ImageFilter, ImageChops, ImageEnhance
from multiprocessing import Pool
W,H,FPS=1080,1920,24; DUR=42.0; N=int(DUR*FPS)
def F(name,size): return ImageFont.truetype('fonts/'+{'black':'montserrat-latin-900-normal','xb':'montserrat-latin-800-normal','b':'montserrat-latin-700-normal','serif':'cormorant-garamond-latin-700-normal'}[name]+'.ttf',size)
PLUM=(75,29,79); CREAM=(246,238,223); ORANGE=(194,65,12); INK=(43,26,34)
WT=json.load(open('words.json')); T=lambda i: WT[i][1]
def ease(x): x=max(0.0,min(1.0,x)); return x*x*(3-2*x)
def L(path): return Image.open(path)

# ---------------- scene building ----------------
def plate(src,fgA):
    m=fgA.point(lambda v:255 if v>20 else 0).filter(ImageFilter.MaxFilter(31)); keep=ImageChops.invert(m)
    a=np.asarray(src,np.float32); k=np.asarray(keep,np.float32)/255.0; out=a.copy(); hole=k<0.5
    for r in (12,30,70,140):
        num=np.asarray(Image.fromarray((a*k[...,None]).clip(0,255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(r)),np.float32)
        den=np.asarray(Image.fromarray((k*255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(r)),np.float32)/255.0
        fill=num/np.maximum(den[...,None],1e-3); sel=hole&(den>0.02); out[sel]=fill[sel]; k=np.where(sel,1.0,k); hole=k<0.5
    pl=Image.fromarray(out.clip(0,255).astype(np.uint8)); noise=Image.effect_noise(pl.size,18).convert('RGB')
    return Image.blend(pl,ImageChops.overlay(pl,noise),0.25)
def grade(img,kind):
    if kind=='cold':
        img=ImageEnhance.Color(img).enhance(0.55); img=ImageEnhance.Brightness(img).enhance(0.72)
        r,g,b,*a=img.split(); b=b.point(lambda v:min(255,int(v*1.12+6))); r=r.point(lambda v:int(v*0.9))
        return Image.merge(img.mode,(r,g,b,*a))
    if kind=='warm':
        r,g,b,*a=img.split(); r=r.point(lambda v:min(255,int(v*1.06+6))); b=b.point(lambda v:int(v*0.92))
        return Image.merge(img.mode,(r,g,b,*a))
    return img
def mkshadow(fg): sh=Image.new('RGBA',fg.size,(18,6,14,0)); sh.putalpha(fg.split()[3].point(lambda v:int(v*0.55)).filter(ImageFilter.GaussianBlur(14))); return sh
class Scene:
    def __init__(s,src,fg=None,dirx=1,g=None):
        s.src=src.convert('RGB'); s.dir=dirx; s.cs=max(W/s.src.width,H/s.src.height)
        if fg is not None:
            s.bg=grade(plate(s.src,fg.split()[3]),g).convert('RGBA'); s.fg=grade(fg.convert('RGBA'),g); s.sh=mkshadow(s.fg)
        else: s.bg=grade(s.src,g).convert('RGBA'); s.fg=None
    @staticmethod
    def place(img,scale,cx,cy,dx,dy,rot=0.0,pivot=(W/2,H*0.8)):
        # affine: screen (X,Y) -> source; source point (cx,cy) lands at screen centre + (dx,dy); rotate about pivot
        px,py=pivot; c,s_=math.cos(math.radians(rot)),math.sin(math.radians(rot))
        # X' = c*(X-px)+s*(Y-py)+px ; Y' = -s*(X-px)+c*(Y-py)+py ; src = cx + (X'-W/2-dx)/scale
        a=c/scale; b=s_/scale; e=-s_/scale; f=c/scale
        x0=cx+(-c*px-s_*py+px-W/2-dx)/scale; y0=cy+(s_*px-c*py+py-H/2-dy)/scale
        return img.transform((W,H),Image.AFFINE,(a,b,x0,e,f,y0),Image.BICUBIC)
    def frame(s,p,cam,shake=(0,0,0),fgimg=None,breathe=True):
        cx,cy,z=cam; S=s.cs*z; jx,jy,jr=shake
        fr=s.place(s.bg,S*(1.03+0.02*p),cx,cy,s.dir*(p-0.5)*28+jx,-(p-0.5)*8+jy,jr)
        if s.fg is not None:
            fg=fgimg or s.fg; k=S*(1.04+0.05*p); dx=s.dir*(p-0.5)*100+jx; dy=-(p-0.5)*26+jy
            sway=math.sin(p*math.pi*1.2)*0.6+jr
            sh=s.place(s.sh,S*(1.035+0.04*p),cx,cy,s.dir*(p-0.5)*65+jx+14,-(p-0.5)*18+jy+22,jr)
            fr.alpha_composite(sh); fr.alpha_composite(s.place(fg,k,cx,cy,dx,dy,sway))
        return fr

# torn paper edge in the near foreground (fastest layer)
random.seed(5); _e=Image.new('RGBA',(W+400,H),(0,0,0,0)); _d=ImageDraw.Draw(_e)
_d.polygon([(0,H)]+[(x,H-120-random.randint(0,55)-int(70*math.sin(x/170))) for x in range(0,W+401,40)]+[(W+400,H)],fill=(46,16,40,255))
EDGE=_e.filter(ImageFilter.GaussianBlur(9))
def edge(fr,p,d): fr.alpha_composite(EDGE,(int(-200-d*(p-0.5)*220),0))

# ---- man scene: composite the tipped pill bottle + scattered pills onto the table (fg layer, moves with it)
man=L('img/man.webp'); manfg=L('img/man_fg.png').convert('RGBA')
pb=L('img/p_pillbottle.png').convert('RGBA'); pb=pb.resize((int(pb.width*0.36),int(pb.height*0.36)),Image.LANCZOS).rotate(78,expand=True,resample=Image.BICUBIC)
pills=L('img/p_pills.png').convert('RGBA'); pills=pills.resize((int(pills.width*0.30),int(pills.height*0.30)),Image.LANCZOS)
def onto(base,im,xy,shadow=True):
    if shadow:
        sh=Image.new('RGBA',im.size,(15,5,10,0)); sh.putalpha(im.split()[3].point(lambda v:int(v*0.5)).filter(ImageFilter.GaussianBlur(3)))
        base.alpha_composite(sh,(xy[0]+4,xy[1]+5))
    base.alpha_composite(im,xy)
manfg_p=manfg.copy()
onto(manfg_p,pb,(300,742)); onto(manfg_p,pills,(392,748)); onto(manfg_p,pills.rotate(140,expand=True,resample=Image.BICUBIC),(440,760))
onto(manfg_p,pills.rotate(60,expand=True,resample=Image.BICUBIC).resize((40,44)),(270,770))
man_src=man.convert('RGBA'); man_src.alpha_composite(manfg_p); man_src=man_src.convert('RGB')
S_MAN=Scene(man_src,manfg_p,1); S_MANC=Scene(man_src,manfg_p,-1,'cold')

# ---- props close-up: built on a paper table (procedural plum wall + tan paper tabletop)
def paper_bg():
    y=np.linspace(0,1,1344)[:,None,None]; wall=np.array([62,24,58])*(1-y*0.3)+np.array([30,10,28])*y*0.3
    img=np.repeat(wall,768,axis=1).astype(np.float32)
    top=600; img[top:]=np.array([168,128,92])*(1-np.linspace(0,0.35,1344-top))[:,None,None]
    img[top:top+5]=np.array([120,86,60])
    im=Image.fromarray(img.clip(0,255).astype(np.uint8))
    sp=Image.new('L',im.size,0); ImageDraw.Draw(sp).ellipse([80,0,700,900],fill=120); sp=sp.filter(ImageFilter.GaussianBlur(160))
    im=Image.composite(Image.new('RGB',im.size,(255,214,150)),im,sp.point(lambda v:int(v*0.45)))
    noise=Image.effect_noise(im.size,22).convert('RGB'); return Image.blend(im,ImageChops.overlay(im,noise),0.3)
pbg=paper_bg(); pfg=Image.new('RGBA',pbg.size,(0,0,0,0))
def sc(im,k): return im.resize((int(im.width*k),int(im.height*k)),Image.LANCZOS)
bot=sc(L('img/p_bottle.png').convert('RGBA'),1.05); gl=sc(L('img/p_glass.png').convert('RGBA'),1.15)
onto(pfg,bot,(410,650-bot.height+20)); onto(pfg,gl,(130,650-gl.height+40))
pb2=sc(L('img/p_pillbottle.png').convert('RGBA'),0.75).rotate(82,expand=True,resample=Image.BICUBIC); onto(pfg,pb2,(250,680))
P=L('img/p_pills.png').convert('RGBA')
for (x,y,k,r) in [(470,750,0.55,0),(560,800,0.45,120),(380,810,0.5,250),(140,760,0.42,40),(640,710,0.38,300)]:
    onto(pfg,sc(P,k).rotate(r,expand=True,resample=Image.BICUBIC),(x,y))
props_src=pbg.convert('RGBA'); props_src.alpha_composite(pfg)
S_PROPS=Scene(props_src.convert('RGB'),pfg,1,'cold')

# ---- party: white lines + rolled note on the mirror (flat scene, parallax by the edge layer only)
party=L('img/party.webp').convert('RGBA'); pl=Image.new('RGBA',party.size,(0,0,0,0)); d=ImageDraw.Draw(pl)
ux,uy=0.89,0.46; vx,vy=-uy,ux  # along the mirror's long edge / across it
for i,off in enumerate((-22,0,22)):
    cx,cy=395+vx*off*0.6+ux*off*0.3,768+vy*off*0.6; ln=58+6*i
    d.line([(cx-ux*ln,cy-uy*ln),(cx+ux*ln,cy+uy*ln)],fill=(250,248,244,255),width=7)
pl=pl.filter(ImageFilter.GaussianBlur(1.2)); grain=Image.effect_noise(party.size,60).convert('L')
pl.putalpha(ImageChops.multiply(pl.split()[3],grain.point(lambda v:min(255,v+150))))
note=Image.new('RGBA',(120,22),(0,0,0,0)); nd=ImageDraw.Draw(note); nd.rounded_rectangle([0,0,119,21],6,fill=(150,170,120,255))
for x in range(6,120,14): nd.line([(x,2),(x+4,19)],fill=(118,140,96,255),width=2)
nd.ellipse([108,0,119,21],fill=(90,104,70,255)); note=note.rotate(-30,expand=True,resample=Image.BICUBIC)
party.alpha_composite(pl); onto(party,note,(255,770))
S_PARTY=Scene(party.convert('RGB'),None,1)

# ---- brain (bulb dims), friend (warm), machine (reused)
brain=L('img/brain.webp'); brainfg=L('img/brain_fg.png').convert('RGBA'); S_BRAIN=Scene(brain,brainfg,-1)
def dimmed(level):
    fg=S_BRAIN.fg.copy(); m=Image.new('L',fg.size,0); ImageDraw.Draw(m).ellipse([372-120,540-130,372+120,540+130],fill=255)
    m=m.filter(ImageFilter.GaussianBlur(40)).point(lambda v:int(v*level))
    dark=Image.new('RGBA',fg.size,(12,4,14,255)); out=Image.composite(dark,fg,m); out.putalpha(fg.split()[3]); return out
BRAIN_DIM=[dimmed(l/8*0.92) for l in range(9)]
S_FRIEND=Scene(L('img/friend.webp'),L('img/friend_fg.png').convert('RGBA'),1,'warm')
S_WHO=Scene(L('img/who.webp'),L('img/who_fg.png').convert('RGBA'),1)
S_MIRROR=Scene(L('img/mirror_fixed.png'),None,-1)
_shfg=L('img/shadow2_fg.png').convert('RGBA')
S_SHADOW=Scene(L('img/shadow2_clean.png'),_shfg,-1); S_SHADOWC=Scene(L('img/shadow2_clean.png'),_shfg,1,'cold')
# importance masks (source coords): what text must not cover
def boxmask(size,boxes):
    m=Image.new('L',size,0); d=ImageDraw.Draw(m)
    for b in boxes: d.rectangle(b,fill=255)
    return m
for _s in (S_MAN,S_MANC,S_WHO,S_SHADOW,S_SHADOWC,S_BRAIN,S_FRIEND,S_PROPS): _s.imp=_s.fg.split()[3]
S_MIRRORC=Scene(L('img/mirror_fixed.png'),None,1,'cold')
S_MIRROR.imp=boxmask((768,1344),[(300,150,600,650)])
from PIL import ImageChops as _IC
for _s in (S_SHADOW,S_SHADOWC): _s.imp=_IC.lighter(_s.imp,boxmask((768,1344),[(80,40,690,400)]))
S_MIRRORC.imp=boxmask((768,1344),[(300,150,600,650)])
S_PARTY.imp=boxmask((768,1344),[(150,560,620,860)])
S_PARTYP=Scene(L('img/party.webp'),None,1); S_PARTYP.imp=boxmask((768,1344),[(100,0,700,420),(150,560,620,860)])
S_LOOM=Scene(L('img/shadow.webp'),L('img/shadow_fg.png').convert('RGBA'),1,'cold')
S_LOOM.imp=_IC.lighter(S_LOOM.fg.split()[3],boxmask((768,1344),[(0,0,768,560)]))
def bubble_img(path,box,text,font,size):
    im=L(path).convert('RGB'); return im
CALM=L('img/r7_calm.png').convert('RGB'); S_CALM=Scene(CALM,None,-1,'warm'); S_CALM.imp=boxmask(CALM.size,[(150,100,700,1000)])
PHONE=L('img/r2_phone.png').convert('RGB'); S_PHONE=Scene(PHONE,None,1); S_PHONE.imp=boxmask(PHONE.size,[(150,40,650,1000)])
def glowed(level):
    fg=S_BRAIN.fg.copy(); m=Image.new('L',fg.size,0); ImageDraw.Draw(m).ellipse([372-150,540-160,372+150,540+160],fill=255)
    m=m.filter(ImageFilter.GaussianBlur(55)).point(lambda v:int(v*level))
    lit=ImageEnhance.Brightness(fg).enhance(1.9); out=Image.composite(lit,fg,m); out.putalpha(fg.split()[3]); return out
BRAIN_GLOW=[glowed(l/8*0.8) for l in range(9)]
def fgscene(n,d,g=None):
    sc=Scene(L(f'img/r04_{n}.webp'),L(f'img/r04_{n}_fg.png').convert('RGBA'),d,g); sc.imp=sc.fg.split()[3]; return sc
S_COIN=fgscene('coin',1); S_SOFA=fgscene('sofa',-1,'cold'); S_SHOT=fgscene('shot_glass',1)
S_DOM=Scene(L('img/r04_dominoes.webp'),None,1); S_DOM.imp=boxmask((768,1344),[(0,0,768,900)])
S_THREADS=Scene(L('img/r04_brain_threads.webp'),None,-1); S_THREADS.imp=boxmask((768,1344),[(60,150,720,820)])
S_BARC=Scene(L('img/r04_bar_corner_clean.png'),None,1); S_BARC.imp=boxmask((768,1344),[(360,60,768,720)])

# ---------------- text ----------------
def wrap(words,font,maxw):
    lines=[[]]
    for w in words:
        if lines[-1] and font.getlength(' '.join([x for x,_ in lines[-1]]+[w[0]]))>maxw: lines.append([])
        lines[-1].append(w)
    return lines
_cc={}
def caption(tokens,t,hl=(),y=1440,size=70,maxw=860):
    vis=[w for w,tm in tokens if tm<=t]
    if not vis: return None
    key=(tuple(tokens),len(vis),tuple(hl),y,size)
    if key in _cc: return _cc[key]
    f=F('black',size); lines=wrap(tokens,f,maxw); lay=Image.new('RGBA',(W,H),(0,0,0,0)); lh=int(size*1.77)
    for li,ln in enumerate(lines):
        shown=[w for w,tm in ln if tm<=t]
        if not shown: continue
        x0=W/2-f.getlength(' '.join(w for w,_ in ln))/2; vw=f.getlength(' '.join(shown))
        st=Image.new('RGBA',(int(vw+60),lh-6),(0,0,0,0)); sd=ImageDraw.Draw(st); sd.rectangle([0,6,st.width-1,st.height-1],fill=CREAM+(255,))
        xx=30
        for w in shown: sd.text((xx,int(size*0.26)),w,font=f,fill=ORANGE if w in hl else PLUM); xx+=f.getlength(w+' ')
        st=st.rotate((-1)**li*1.3,expand=True,resample=Image.BICUBIC)
        sh=Image.new('RGBA',st.size,(20,6,15,0)); sh.putalpha(st.split()[3].point(lambda v:int(v*0.45)).filter(ImageFilter.GaussianBlur(8)))
        yy=int(y-len(lines)*lh/2+li*lh); lay.alpha_composite(sh,(int(x0-25),yy+10)); lay.alpha_composite(st,(int(x0-30),yy))
    _cc[key]=lay; return lay
def tag(fr,text,right=False,fill=CREAM,ink=PLUM):
    f=F('xb',30); w=int(f.getlength(text))+44; tg=Image.new('RGBA',(w,62),(0,0,0,0)); d=ImageDraw.Draw(tg)
    d.rectangle([0,0,w-1,61],fill=fill+(255,)); d.text((22,13),text,font=f,fill=ink)
    tg=tg.rotate(2 if right else -2,expand=True,resample=Image.BICUBIC); fr.alpha_composite(tg,(W-50-tg.width if right else 50,90))

# ---------------- decoder card (3D flip) ----------------
CW,CH=900,430
def centered(d,words,t,box,font,fill,hl=(),hlfill=ORANGE,lh=1.18):
    x0,y0,x1,y1=box; lines=wrap(words,font,x1-x0); tot=len(lines)*font.size*lh; y=y0+((y1-y0)-tot)/2
    for ln in lines:
        x=x0+((x1-x0)-font.getlength(' '.join(w for w,_ in ln)))/2
        for w,tm in ln:
            if tm<=t: d.text((x,y),w,font=font,fill=hlfill if w in hl else fill)
            x+=font.getlength(w+' ')
        y+=font.size*lh
def card_face(back,words,t,hl=()):
    im=Image.new('RGBA',(CW,CH),(0,0,0,0)); d=ImageDraw.Draw(im)
    random.seed(7 if back else 3)
    pts=[(x,random.randint(0,7)) for x in range(0,CW+1,30)]+[(x,CH-1-random.randint(0,7)) for x in range(CW,-1,-30)]
    d.polygon(pts,fill=(PLUM if back else CREAM)+(255,))
    lab="PEELED" if back else "RELAPSE SAYS"; fl=F('xb',30)
    d.text(((CW-fl.getlength(lab))/2,40),lab,font=fl,fill=(240,150,110) if back else ORANGE)
    if back: centered(d,words,t,(50,95,CW-50,CH-30),F('black',60),CREAM,hl=hl,hlfill=(255,170,120))
    else: centered(d,words,t,(50,95,CW-50,CH-30),F('serif',82),INK)
    return im
def persp_coeffs(dst,src):
    A=[];B=[]
    for (x,y),(u,v) in zip(dst,src):
        A+= [[x,y,1,0,0,0,-u*x,-u*y],[0,0,0,x,y,1,-v*x,-v*y]]; B+=[u,v]
    return np.linalg.solve(np.array(A,float),np.array(B,float)).tolist()
def draw_card(fr,front,back,theta,pop,cy=1350):
    # theta 0..180 deg (y axis). pop = scale for the pop-in.
    th=math.radians(theta); face=front if theta<90 else back
    c=abs(math.cos(th)); k=0.22*math.sin(th)*(1 if theta<90 else -1)
    hw=CW/2*pop*max(c,0.02); hh=CH/2*pop; cx=W/2
    TL=(cx-hw,cy-hh*(1+k)); TR=(cx+hw,cy-hh*(1-k)); BR=(cx+hw,cy+hh*(1-k)); BL=(cx-hw,cy+hh*(1+k))
    co=persp_coeffs([TL,TR,BR,BL],[(0,0),(CW,0),(CW,CH),(0,CH)])
    im=face.transform((W,H),Image.PERSPECTIVE,co,Image.BICUBIC)
    sh=Image.new('RGBA',(W,H),(15,4,12,0)); sh.putalpha(im.split()[3].point(lambda v:int(v*0.5)).filter(ImageFilter.GaussianBlur(16)))
    fr.alpha_composite(sh,(12,22)); fr.alpha_composite(im.rotate(-1.5,resample=Image.BICUBIC,center=(cx,cy)))
from peel import peel
def draw_peel(fr,front,back,u,pop,cy=1350):
    c,pad=peel(front,back,u)
    if pop!=1.0: c=c.resize((int(c.width*pop),int(c.height*pop)),Image.BICUBIC)
    c=c.rotate(-1.5,resample=Image.BICUBIC)
    x=int(W/2-c.width/2); y=int(cy-c.height/2)
    sh=Image.new('RGBA',c.size,(15,4,12,0)); sh.putalpha(c.split()[3].point(lambda v:int(v*0.45)).filter(ImageFilter.GaussianBlur(14)))
    fr.alpha_composite(sh,(x+10,y+18)); fr.alpha_composite(c,(x,y))
def ws(i0,i1,strip='"'): return [(WT[i][0].strip(strip).upper(),T(i)) for i in range(i0,i1)]
DEC=[  # (start,end, quote idx range, peel idx, reveal idx range, hl words, counter)
 (T(32),T(45),(32,36),36,(38,45),('REST.',),'1/3'),
 (T(45),T(62),(45,51),51,(53,62),('RULES',),'2/3'),
 (T(62),T(75),(62,67),67,(69,75),('ALWAYS',),'3/3'),
]
def decoder(fr,t,sh=None):
    for a,b,(q0,q1),fi,(r0,r1),hl,cnt in DEC:
        if a<=t<b:
            tq=T(q0); tf=T(fi)
            if t<tq: return cnt
            k=int((t-tq)*FPS); pop={0:0.6,1:1.1,2:0.97}.get(k,1.0)
            u=max(0.0,min(1.0,(t-tf-0.05)/0.45))
            draw_peel(fr,card_face(False,ws(q0,q1),t),card_face(True,ws(r0,r1),t,hl),u,pop,cy=place_for(sh,'card',CH+40))
            return cnt
    return None

# ---------------- shots ----------------
def lerp(a,b,p): return tuple(a[i]+(b[i]-a[i])*p for i in range(len(a)))
MW=(384,672,1.0)
# words drawn into the pictures (speech bubble + phone screen), revealed with the voice
def draw_in(img,box,words,t,size,fill=PLUM):
    im=img.copy(); d=ImageDraw.Draw(im); centered(d,words,t,box,F('b',size),fill,lh=1.2); return im
BUB=[(w,T(i)) for w,i in zip(["That's","the","craving,","not","me."],range(111,116))]
TXT=[(w,T(117)+0.25+0.12*k) for k,w in enumerate("Can you talk? It's loud tonight.".split())]
SHOTS=[ # (t0,t1,scene,camA,camB,opts)
 (0.0,T(4),'man',MW,(392,660,1.04),{}),
 (T(4),T(13),'mirror',(452,560,1.2),(452,520,1.35),{}),
 (T(13),T(16),'mirrorc',(452,520,1.5),(452,510,1.65),{}),
 (T(16),T(21),'shadow',(384,672,1.0),(384,660,1.06),{'flicker':True}),
 (T(21),T(25),'who',(400,640,1.0),(410,620,1.08),{}),
 (T(25),T(32),'coin',(420,560,1.1),(410,520,1.25),{}),
 (T(32),T(36),'loom',(384,640,1.03),(384,620,1.1),{}),
 (T(36),T(45),'sofa',(384,820,1.0),(384,790,1.06),{}),
 (T(45),T(51),'props',(384,690,1.0),(384,680,1.06),{}),
 (T(51),T(62),'shot',(470,640,1.1),(470,610,1.2),{}),
 (T(62),T(67),'partyp',(384,640,1.05),(384,660,1.12),{}),
 (T(67),T(75),'dom',(384,600,1.0),(384,560,1.12),{}),
 (T(75),T(80),'brain',(384,620,1.0),(384,600,1.06),{}),
 (T(80),T(85),'threads',(400,560,1.0),(400,540,1.08),{}),
 (T(85),T(87),'partyp',(384,330,1.6),(384,320,1.7),{}),
 (T(87),T(89),'barc',(420,560,1.05),(420,540,1.12),{}),
 (T(89),T(93),'shadowc',(384,560,1.2),(384,540,1.3),{}),
 (T(93),T(103),'brain',(372,560,1.35),(372,550,1.5),{'glow':True}),
 (T(103),T(111),'calm',(384,640,1.05),(384,620,1.12),{}),
 (T(111),T(116),'calm',(470,520,1.3),(470,510,1.4),{}),
 (T(116),T(123),'phone',(440,430,1.4),(442,410,1.55),{}),
 (T(123),DUR,'manend',(392,660,1.04),MW,{}),
]
SC={'mirrorc':S_MIRRORC,'who':S_WHO,'mirror':S_MIRROR,'shadow':S_SHADOW,'shadowc':S_SHADOWC,'man':S_MAN,'manend':S_MAN,'manc':S_MANC,
    'props':S_PROPS,'partyp':S_PARTYP,'brain':S_BRAIN,'loom':S_LOOM,'calm':S_CALM,'phone':S_PHONE,'coin':S_COIN,'sofa':S_SOFA,'shot':S_SHOT,'dom':S_DOM,'threads':S_THREADS,'barc':S_BARC}
def tk(words,i0): return [(w,T(i0+k)) for k,w in enumerate(words)]
CAPS=[ # (t0,t1,tokens,hl,y,size)
 (0.0,T(4),[('“I',0),('DESERVE',0),('ONE',0),('TONIGHT.”',0)],{'TONIGHT.”'},1440,82),
 (T(4),T(13),tk(['QUICK','TEST:','DID','THAT','SOUND','LIKE','YOUR','OWN','VOICE?'],4),{'VOICE?'},1440,66),
 (T(13),T(16),tk(["THAT'S",'THE','PROBLEM.'],13),{'PROBLEM.'},1440,84),
 (T(16),T(21),tk(['RELAPSE','TALKS','IN','YOUR','VOICE.'],16),{'YOUR','VOICE.'},1440,72),
 (T(21),T(25),[('3',T(21)),('THINGS',T(22)),('IT',T(23)),('SAYS',T(24))],{'3'},1440,76),
 (T(25),T(32),[('THE',T(26)),('3RD',T(27)),('SOUNDS',T(29)),('LIKE',T(30)),('RECOVERY.',T(31))],{'RECOVERY.'},1440,68),
 (T(75),T(80),tk(['QUITTING',"DOESN'T",'ERASE','THE','WIRING.'],75),{'WIRING.'},1440,70),
 (T(80),T(85),tk(['YOUR','BRAIN','STILL','LINKS…'],80),{'LINKS…'},1440,74),
 (T(85),T(87),[('PEOPLE,',T(85))],set(),1440,96),
 (T(87),T(89),[('PLACES,',T(87))],set(),1440,96),
 (T(89),T(93),tk(['FEELINGS','TO','THE','HIGH.'],89),{'HIGH.'},1440,80),
 (T(93),T(103),[('CRAVINGS',T(94)),('GET',T(96)),('STRONGER',T(97)),('IN',T(98)),('THE',T(99)),('FIRST',T(100)),('MONTHS',T(101)),('CLEAN.',T(102))],{'STRONGER'},1440,68),
 (T(103),T(111),[('WHEN',T(104)),('IT',T(105)),('TALKS,',T(106)),('SAY',T(107)),('IT',T(108)),('OUT',T(109)),('LOUD:',T(110))],{'LOUD:'},1440,72),
 (T(116),T(123),tk(['THEN','TEXT','ONE','PERSON','BEFORE','YOU','DECIDE.'],116),{'ONE','PERSON'},1440,68),
 (T(123),T(129),tk(['SEND','THIS','TO','SOMEONE','COUNTING','DAYS.'],123),{'SEND'},1440,70),
 (T(129),DUR,tk(['BECAUSE','TONIGHT,',"IT'LL",'SAY…'],129),{'SAY…'},1440,76),
]
def voiced(t): return any(WT[i][1]<=t<WT[i][1]+0.25 for i in range(len(WT)))
def imp_screen(S,cam,p):
    cx,cy,z=cam; Sc=S.cs*z
    if S.fg is not None: k=Sc*(1.04+0.05*p); dx=S.dir*(p-0.5)*100; dy=-(p-0.5)*26
    else: k=Sc*(1.03+0.02*p); dx=S.dir*(p-0.5)*28; dy=-(p-0.5)*8
    return np.asarray(S.place(S.imp,k,cx,cy,dx,dy).resize((W//8,H//8)),np.float32)/255.0
def overlap(m,y0,y1,x0=90,x1=W-90):
    sub=m[max(0,int(y0)//8):int(y1)//8,x0//8:x1//8]; return float(sub.mean()) if sub.size else 1.0
CAP_Y=[1440,1600,1290,900,430]; CARD_Y=[1350,1500,1200,560]
_plc={}
def place_for(sh,kind,h):
    key=(sh[0],kind,h)
    if key in _plc: return _plc[key]
    t0,t1,name,ca,cb,o=sh; S=SC[name]
    ms=[imp_screen(S,lerp(ca,cb,ease(q)),q) for q in (0.1,0.5,0.9)]
    cands=CAP_Y if kind=='cap' else CARD_Y
    best=None
    for y in cands:
        ov=max(overlap(m,y-h/2,y+h/2) for m in ms)
        if ov<0.04: best=(0,y); break
        if best is None or ov<best[0]: best=(ov,y)
    _plc[key]=best[1]; return best[1]
def render(f):
    t=f/FPS; sh=[s for s in SHOTS if s[0]<=t<s[1]][0]; t0,t1,name,ca,cb,o=sh
    p=(t-t0)/(t1-t0); S=SC[name]; k=int((t-t0)*FPS)
    # loop seam: opening shot starts at parallax 0 / camera MW, closing shot runs back to exactly that
    if name=='man' and t0==0.0: pp=0.3*p
    elif name=='manend': pp=0.3*(1-p)
    else: pp=p
    cam=lerp(ca,cb,ease(p))
    shake=(0,0,0)
    if o.get('slam') and t<0.35:
        random.seed(f); a=(1-t/0.35)*14; shake=(random.uniform(-a,a),random.uniform(-a,a),random.uniform(-0.6,0.6)*(1-t/0.35))

    if k==0 and f>0 and name!='manend': cam=(cam[0],cam[1],cam[2]*1.05)
    elif k==1 and f>0 and name!='manend': cam=(cam[0],cam[1],cam[2]*1.02)
    fgimg=None
    if o.get('glow'):
        lv=ease((t-T(96))/(T(102)-T(96))); fgimg=BRAIN_GLOW[int(round(lv*8))]
    if name=='calm': S.bg=S._base_calm if t<T(111) else draw_in(S._base_calm,(400,150,650,305),BUB,t,34).convert('RGBA')
    if name=='phone': S.bg=draw_in(S._base_phone,(312,318,572,462),TXT,t,27).convert('RGBA')
    fr=S.frame(pp,cam,shake,fgimg)
    if o.get('flicker') and voiced(t):
        random.seed(f*7); fr=ImageEnhance.Brightness(fr).enhance(random.choice((1,1,0.86,1.06,0.92)))
    if o.get('tease'):   # blurred glimpse of the ending: open loop for 'stay for the 4 words'
        fr=ImageEnhance.Brightness(fr.filter(ImageFilter.GaussianBlur(18))).enhance(0.6)
    edge(fr,pp,S.dir)
    # heavy vignette for the dark beats
    if name in ('manc','props','brain','mirrorc','loom','sofa','dom','barc'):
        fr.alpha_composite(VIG)
    if t<T(16): tag(fr,"THE 3-SECOND TEST")
    elif t<T(75): tag(fr,"THE DECODER")
    cnt=decoder(fr,t,sh)
    if cnt: tag(fr,cnt,right=True,fill=ORANGE,ink=CREAM)
    for a,b,tk,hl,y,sz in CAPS:
        if a<=t<b:
            nl=len(wrap(tk,F('black',sz),860)); yy=place_for(sh,'cap',nl*int(sz*1.77)+20) if y in (1440,1500,1400) else y
            c=caption(tk,t,hl,yy,sz)
            if c: fr.alpha_composite(c)
    fr.convert('RGB').save(f'fr/f{f:04d}.png')
_v=Image.new('L',(W,H),0); ImageDraw.Draw(_v).ellipse([-200,-100,W+200,H+100],fill=255); _v=ImageChops.invert(_v.filter(ImageFilter.GaussianBlur(180)))
VIG=Image.new('RGBA',(W,H),(8,2,10,0)); VIG.putalpha(_v.point(lambda v:int(v*0.7)))
S_CALM._base_calm=S_CALM.bg; S_PHONE._base_phone=S_PHONE.bg
if __name__=='__main__':
    os.makedirs('fr',exist_ok=True)
    frames=[int(x) for x in sys.argv[1:]] or list(range(N))
    with Pool(os.cpu_count()) as pool: pool.map(render,frames,chunksize=4)
    ev=[(0.05,'pour')]
    for a,b,(q0,q1),fi,_,_,_ in DEC: ev+= [(T(fi)+0.02,'peel'),(T(fi)+0.05,'onion'),(T(q0)-0.08,'pin')]
    ev+=[(T(62)-0.1,'party'),(T(75),'heart'),(T(117)+0.25,'pin')]
    ev+=[(s[0]-0.12,'whoosh') for s in SHOTS if s[0] in (T(4),T(16),T(32),T(45),T(62),T(75),T(103),T(123))]
    json.dump(ev,open('events.json','w')); print('frames',len(frames),'events',len(ev))
