from PIL import Image, ImageDraw, ImageFilter, ImageOps, ImageEnhance, ImageChops
mir=Image.open('img/mirror.webp').convert('RGBA'); mfg=Image.open('img/mirror_fg.png').convert('RGBA')
man=Image.open('img/man.webp').convert('RGBA'); manA=Image.open('img/man_fg.png').split()[3]
EL=(318,162,590,632)
# 1) mirror interior -> dark glass
inner=Image.new('L',mir.size,0); ImageDraw.Draw(inner).ellipse(EL,fill=255); inner=inner.filter(ImageFilter.GaussianBlur(2))
out=mir.copy(); out.paste(Image.new('RGBA',mir.size,(14,8,12,255)),(0,0),inner)
# 2) the hook man's own face, mirrored, as the reflection
c=(380,315,610,640); face=man.crop(c); fa=manA.crop(c)
fa=fa.point(lambda v:255 if v>210 else 0).filter(ImageFilter.MinFilter(5)).filter(ImageFilter.GaussianBlur(1.5)); face.putalpha(fa); face=ImageOps.mirror(face); k=1.5; face=face.resize((int(face.width*k),int(face.height*k)),Image.LANCZOS)
face=ImageEnhance.Brightness(face).enhance(0.82)
r,g,b,a=face.split(); face=Image.merge('RGBA',(r.point(lambda v:int(v*1.04)),g,b.point(lambda v:int(v*0.9)),a))
fx=(610-475)*k; fy=(445-315)*k                       # face centre inside the scaled crop
lay=Image.new('RGBA',mir.size,(0,0,0,0)); lay.alpha_composite(face,(int(452-fx),int(430-fy)))
lay.putalpha(ImageChops.multiply(lay.split()[3],inner)); out.alpha_composite(lay)
# glass sheen
sh=Image.new('L',mir.size,0); ImageDraw.Draw(sh).polygon([(470,170),(560,170),(420,630),(340,630)],fill=40)
sh=ImageChops.multiply(sh.filter(ImageFilter.GaussianBlur(25)),inner); out.paste(Image.new('RGBA',mir.size,(255,255,255,255)),(0,0),sh)
# 3) the man in front (back of his head) goes back on top
occ=Image.new('L',mir.size,0); ImageDraw.Draw(occ).polygon([(0,150),(395,150),(395,330),(345,450),(330,560),(300,700),(0,700)],fill=255)
occ=ImageChops.multiply(occ,mfg.split()[3]).filter(ImageFilter.GaussianBlur(1))
bodyA=Image.new('L',mir.size,0); ImageDraw.Draw(bodyA).rectangle([0,560,330,1344],fill=255)
front=ImageEnhance.Brightness(ImageEnhance.Color(mir).enhance(0.35)).enhance(0.8)
dark=mir.convert('L').point(lambda v:255 if v<125 else 0).filter(ImageFilter.GaussianBlur(1.5))
out.paste(front,(0,0),ImageChops.multiply(occ,dark))
out.paste(mir,(0,0),ImageChops.multiply(bodyA,ImageChops.invert(inner))) if False else None
out.paste(mir,(0,0),ImageChops.subtract(ImageChops.lighter(occ,ImageChops.multiply(bodyA,ImageChops.invert(inner))),occ))
out.convert('RGB').save('img/mirror_fixed.png')
out.convert('RGB').crop((100,100,768,750)).save('mf.jpg')
