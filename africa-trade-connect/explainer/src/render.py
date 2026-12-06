import asyncio, subprocess, sys, os
from playwright.async_api import async_playwright
CUTS=[0,7.65,16.2,29.55,41.9,48.9,55.5,67.0,76.5]; FPS=30
async def main(i):
    a,b=CUTS[i],CUTS[i+1]; f0,f1=round(a*FPS),round(b*FPS); tmp=f"seg/tmp{i}.mp4"; out=f"seg/s{i}.mp4"
    ff=subprocess.Popen(["ffmpeg","-y","-loglevel","error","-f","image2pipe","-framerate",str(FPS),"-c:v","mjpeg","-i","-","-c:v","libx264","-crf","18","-preset","veryfast","-pix_fmt","yuv420p","-r",str(FPS),tmp],stdin=subprocess.PIPE)
    async with async_playwright() as p:
        br=await p.chromium.launch(); pg=await br.new_page(viewport={"width":1080,"height":1920})
        await pg.goto("http://127.0.0.1:8766/index.html"); await pg.wait_for_function("window.READY===true",timeout=20000); await pg.evaluate("document.fonts.ready"); await pg.wait_for_timeout(300)
        for f in range(f0,f1):
            await pg.evaluate(f"render({f/FPS})")
            ff.stdin.write(await pg.screenshot(type="jpeg",quality=92))
        await br.close()
    ff.stdin.close(); rc=ff.wait()
    if rc==0: os.replace(tmp,out); print("scene",i,f1-f0,"frames ok")
    else: print("scene",i,"ffmpeg failed",rc)
asyncio.run(main(int(sys.argv[1])))
