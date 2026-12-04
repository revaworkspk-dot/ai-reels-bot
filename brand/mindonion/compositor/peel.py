"""Sticker-corner peel: front card peels from bottom-right toward top-left, revealing the back."""
import numpy as np, math
from PIL import Image, ImageFilter
_TEX={}
def onion_tex(w,h):
    if (w,h) in _TEX: return _TEX[(w,h)]
    rng=np.random.default_rng(11); x=np.arange(w,dtype=np.float32)
    veins=np.zeros(w,np.float32)
    for c in rng.uniform(0,w,42):                     # fine vertical veins, uneven spacing
        veins+=np.exp(-((x-c)/rng.uniform(0.9,2.0))**2)*rng.uniform(0.35,1.0)
    y=np.arange(h,dtype=np.float32)[:,None]
    wob=np.sin(y/37.0+x[None,:]/90.0)*0.15              # veins drift a little, like real skin
    v=np.clip(veins[None,:]+wob*veins[None,:],0,1)
    base=np.array([164,96,150],np.float32); dark=np.array([118,56,106],np.float32); light=np.array([214,170,205],np.float32)
    g=(y/h)*0.25                                        # faint top-to-bottom gradient
    col=base*(1-g[...,None])+light*g[...,None]
    col=col*(1-0.45*v[...,None])+dark*(0.45*v[...,None])
    noise=rng.normal(0,6,(h,w,1)).astype(np.float32)
    _TEX[(w,h)]=np.clip(col+noise,0,255); return _TEX[(w,h)]
def peel(front, back, u, under=None):
    """front/back RGBA same size. u in 0..1. returns RGBA canvas (padded) and pad."""
    w,h=front.size; pad=int(max(w,h)*0.35); W,H=w+2*pad,h+2*pad
    F=np.zeros((H,W,4),np.float32); B=np.zeros((H,W,4),np.float32)
    F[pad:pad+h,pad:pad+w]=np.asarray(front,np.float32); B[pad:pad+h,pad:pad+w]=np.asarray(back,np.float32)
    yy,xx=np.mgrid[0:H,0:W].astype(np.float32)
    d=np.array([-w,-h],np.float32)/math.hypot(w,h)          # from BR corner toward TL
    cx,cy=pad+w,pad+h
    p=(xx-cx)*d[0]+(yy-cy)*d[1]                              # distance from BR along d
    D=math.hypot(w,h)*1.02; e=u*u*(3-2*u)
    s=e*D*0.62                                              # fold line position
    out=B.copy()
    keep=(p>=s)[...,None]; out=np.where(keep,F,out)         # unpeeled front stays
    # flap: pixel Q at p in [s,2s] shows the underside of source P = reflect(Q)
    pr=2*s-p; sx=xx+(pr-p)*d[0]; sy=yy+(pr-p)*d[1]          # source coords (on the peeled side)
    ix=np.clip(sx.round().astype(int),0,W-1); iy=np.clip(sy.round().astype(int),0,H-1)
    srcA=F[iy,ix,3]; flap=(p>=s)&(pr<s)&(srcA>0)
    # flap also covers area where p<s beyond the fold? reflection maps p<s -> p>s only, so flap lies over the front
    dist=np.clip((p-s)/max(1.0,s),0,1)                      # 0 at fold -> 1 at tip
    shade=0.78+0.22*dist                                     # darker near the fold = curl
    tex=onion_tex(W,H)                                     # sample skin at the flap's source pixel
    col=tex[iy,ix]*shade[...,None]
    sheen=np.clip(1-np.abs(dist-0.35)/0.25,0,1)[...,None]*28   # glossy band across the curl
    col=np.clip(col+sheen,0,255)
    fade=1.0 if e<0.8 else max(0.0,1-(e-0.8)/0.2)
    # shadow of the flap onto the card
    fm=Image.fromarray((flap*255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(10))
    sh=np.asarray(fm,np.float32)/255.0
    sh=np.roll(np.roll(sh,10,0),-6,1)*0.45*fade
    out[...,:3]*=(1-sh[...,None]*(out[...,3:4]>0))
    a=(flap*fade*0.88)[...,None]                         # slightly see-through skin
    out[...,:3]=out[...,:3]*(1-a)+col*a; out[...,3:4]=np.maximum(out[...,3:4],a*255)
    if e>=0.999: out=B.copy()
    return Image.fromarray(out.clip(0,255).astype(np.uint8)),pad
