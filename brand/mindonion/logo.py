import sys
F="file:///home/user/ai-reels-bot/render/public/fonts/"
CX,CY=540,600
def bulb(s,cx=CX,cy=CY,rot=0):
    pts=[(0,-360),(20,-280),(160,-210),(200,-90),(250,60),(150,220),(0,220),(-150,220),(-250,60),(-200,-90),(-160,-210),(-20,-280)]
    # tip, c1,c2,end ...
    p=lambda i:(pts[i][0]*s,pts[i][1]*s)
    d="M%.1f,%.1f "%p(0)
    for k in range(1,12,3):
        a,b,c=p(k),p(k+1),p((k+2)%12)
        d+="C%.1f,%.1f %.1f,%.1f %.1f,%.1f "%(*a,*b,*c)
    return f'<path d="{d}Z" transform="translate({cx},{cy}) rotate({rot})" '
DEFS=f'''<defs>
<style>@font-face{{font-family:M;src:url({F}montserrat-latin-900-normal.woff2)}}@font-face{{font-family:C;src:url({F}cormorant-garamond-latin-700-normal.woff2)}}</style>
<filter id="cut" x="-100%" y="-100%" width="300%" height="300%">
 <feTurbulence type="fractalNoise" baseFrequency="0.035" numOctaves="2" seed="4" result="n"/>
 <feDisplacementMap in="SourceGraphic" in2="n" scale="7" result="w"/>
 <feDropShadow in="w" dx="2" dy="9" stdDeviation="7" flood-color="#2a1420" flood-opacity="0.38"/>
</filter>
<filter id="grain"><feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves="3" seed="2"/>
 <feColorMatrix values="0 0 0 0 0.2  0 0 0 0 0.15  0 0 0 0 0.1  0 0 0 0.16 0"/></filter>
<filter id="fib"><feTurbulence type="fractalNoise" baseFrequency="0.012 0.5" numOctaves="2" seed="9"/>
 <feColorMatrix values="0 0 0 0 0.3  0 0 0 0 0.2  0 0 0 0 0.1  0 0 0 0.10 0"/></filter>
<radialGradient id="glow"><stop offset="0" stop-color="#FFF6D6" stop-opacity="1"/><stop offset="0.25" stop-color="#FFD36B" stop-opacity="0.95"/><stop offset="0.6" stop-color="#F2A93B" stop-opacity="0.35"/><stop offset="1" stop-color="#F2A93B" stop-opacity="0"/></radialGradient></defs>'''
def heart(x,y,s,fill):
    return (f'<g transform="translate({x},{y+85*s}) scale({1.2*s})">'
      '<circle cx="0" cy="-70" r="75" fill="url(#glow)" opacity="0.8"/>'
      '<g filter="url(#cut)"><path d="M0,-104 C10,-86 20,-70 14,-56 C10,-46 -10,-46 -14,-56 C-20,-70 -10,-86 0,-104Z" fill="#F29A2E"/>'
      '<path d="M0,-84 C5,-74 9,-64 6,-56 C3,-51 -3,-51 -6,-56 C-9,-64 -5,-74 0,-84Z" fill="#FFE08A"/></g></g>')
def _old(x,y,s,fill):
    return f'<path filter="url(#cut)" fill="{fill}" transform="translate({x},{y}) scale({s})" d="M0,30 C-55,-5 -45,-55 -15,-55 C-5,-55 0,-45 0,-38 C0,-45 5,-55 15,-55 C45,-55 55,-5 0,30Z"/>'
def sprout(x,y,c1="#5E8F4E",c2="#7DB067"):
    return (f'<path filter="url(#cut)" fill="{c1}" d="M{x},{y} C{x-10},{y-70} {x-70},{y-120} {x-95},{y-150} C{x-40},{y-140} {x+5},{y-90} {x+8},{y}Z"/>'
            f'<path filter="url(#cut)" fill="{c2}" d="M{x+2},{y} C{x+5},{y-80} {x+50},{y-150} {x+85},{y-175} C{x+70},{y-120} {x+30},{y-60} {x+14},{y}Z"/>')
def roots(x,y,c):
    return ''.join(f'<path filter="url(#cut)" fill="none" stroke="{c}" stroke-width="7" stroke-linecap="round" d="M{x+dx},{y} q{dx*0.6},{28} {dx*1.4},{44}"/>' for dx in (-30,-12,6,24))
def svg(body,bg):
    return f'<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1080" viewBox="0 0 1080 1080">{DEFS}<rect width="1080" height="1080" fill="{bg}"/><rect width="1080" height="1080" filter="url(#fib)"/>{body}<rect width="1080" height="1080" filter="url(#grain)"/></svg>'
def layers(cx=CX,cy=CY,k=1.0):
    cols=["#4B1D4F","#7A3B73","#B4628F","#E6A3BC","#F7DCE3"]
    rots=[0,-2.5,2,-1.5,2.5]
    out=roots(cx,cy+220*k,"#C9A36A")+sprout(cx,cy-350*k)
    for i,(s,c) in enumerate(zip([1,.8,.62,.45,.3],cols)):
        out+=bulb(s*k,cx,cy+ (1-s)*60*k,rots[i])+f'fill="{c}" filter="url(#cut)"/>'
    out+=heart(cx,cy+40*k,0.95*k,"#E8A13A")
    return out
# A: layered onion on cream
A=svg(layers(540,610,1.12),"#F3E6D3")
# B: cross-section rings on deep plum
rings=""
cols=["#F3E6D3","#E9B9C9","#F3E6D3","#D58AA6","#F3E6D3","#B4628F"]
for i,r in enumerate([330,275,222,170,120,75]):
    rings+=f'<circle cx="540" cy="540" r="{r}" fill="{cols[i]}" filter="url(#cut)" transform="rotate({(-1)**i*3} 540 540)"/>'
rings+=heart(540,548,1.05,"#E8A13A")
B=svg(rings,"#4B1D4F")
# C: badge with wordmark on kraft
C=svg(layers(540,470,0.72)+'<text x="540" y="900" text-anchor="middle" font-family="M" font-size="112" fill="#4B1D4F" letter-spacing="2" filter="url(#cut)">mind onion</text>',"#D8B98B")
for n,s in (("A",A),("B",B),("C",C)):
    open(f"logo_{n}.svg","w").write(s)
