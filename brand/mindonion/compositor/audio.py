import json, numpy as np, subprocess, wave
SR=44100; D=42.0; n=int(SR*D)
def raw(p): return np.frombuffer(subprocess.run(['ffmpeg','-loglevel','error','-i',p,'-f','f32le','-ac','1','-ar',str(SR),'-'],capture_output=True).stdout,np.float32).copy()
def fit(a,loop=False):
    if loop and len(a)<n:
        xf=int(SR*0.5); out=a.copy()
        while len(out)<n:
            r=np.linspace(0,1,xf); out[-xf:]=out[-xf:]*(1-r)+a[:xf]*r; out=np.concatenate([out,a[xf:]])
        a=out
    o=np.zeros(n,np.float32); o[:min(n,len(a))]=a[:n]; return o
v=fit(raw('voice.mp3')); m=fit(raw('../reel/music.mp3'),True); room=fit(raw('sfx/room.mp3'),True)
env=np.convolve(np.abs(v),np.ones(int(SR*0.25))/int(SR*0.25),mode='same'); duck=1-0.55*np.clip(env/0.05,0,1)
mix=v+m*0.38*duck+room*0.22
vol={'onion':0.8,'peel':0.7,'knot':0.7,'slam':0.9,'crank':0.7,'flip':0.8,'pin':0.6,'pour':0.6,'party':0.45,'heart':0.7,'whoosh':0.45}
FX={k:raw(f'sfx/{k}.mp3')*vol[k] for k in vol}
for tm,k in json.load(open('events.json')):
    a=max(0,int(tm*SR)); s=FX[k]; b=min(n,a+len(s)); mix[a:b]+=s[:b-a]
e=int(SR*0.03); mix[:e]*=np.linspace(0,1,e); mix[-e:]*=np.linspace(1,0,e)
mix=mix/max(1.0,np.abs(mix).max()/0.95)
with wave.open('mix.wav','wb') as w: w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR); w.writeframes((mix*32767).astype('<i2').tobytes())
