# Original classical audio control; no network or third-party recordings.
import math, wave, struct, hashlib, json, sys
from pathlib import Path
fs=48000; n=fs*2; theta=math.pi/2; f=220
a=math.cos(theta/2); b=math.sin(theta/2)
def signal(phi, matched=False):
    out=[]
    for i in range(n):
        t=i/fs; x=2*math.pi*f*t; y=2*x
        env=min(1,i/2400,(n-1-i)/2400)
        value=.35*env*(a*math.sin(x)+b*(math.sin(y+phi) if matched else math.cos(phi)*math.sin(y)+math.sin(phi)*math.cos(y)))
        out.append(round(32767*value))
    return out
samples=[signal(0),signal(math.pi/2),signal(math.pi/2,True)]
pcm=samples[0]+[0]*(fs//2)+samples[1]+[0]*(fs//2)+samples[2]
out=Path(sys.argv[1])
with wave.open(str(out),'wb') as w:
    w.setparams((1,2,fs,0,'NONE','not compressed'))
    w.writeframes(struct.pack('<'+'h'*len(pcm),*pcm))
print(json.dumps(dict(sha256=hashlib.sha256(out.read_bytes()).hexdigest(),duration_sec=7,sample_rate_hz=fs,pcm_equal_segments_2_3=samples[1]==samples[2],publication_authority=False)))
