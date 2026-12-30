"""Electric-key tone benchmark. Offline audition only; no commercial approval.
Source is FreePats FM Piano 2 (CC0), a sampled Hexter synthesizer, NOT a real Rhodes.
Run: python3 pocket-tone-reference.py /path/to/fm-piano2 output-directory
"""
import hashlib,json,sys,pathlib,subprocess
import numpy as np
import scipy.signal as sig
import soundfile as sf
SR=48000
B=60/92
CHORDS=[[53,57,60,64],[53,57,62,65],[55,58,62,69],[52,55,61,67],[53,57,60,64],[53,57,62,65],[55,58,62,69],[52,55,61,67],[53,57,60,64],[55,58,62,65],[55,60,64,69],[52,55,61,67],[53,57,60,64],[53,57,62,65],[52,55,61,67],[53,57,60,64]]
PINS={54:("samples/F#3v80.flac","becb1ee57a9802546583401cdee8c38aeb1aac2c"),60:("samples/C4v80.flac","dfa0047f6e818363f7b2ae29eb01333d9a63c357"),66:("samples/F#4v80.flac","0612f810874dd87542f0795b09ab389b6474ac60"),72:("samples/C5v80.flac","c7b6f037f04feb289259becbf66fd5965c7a0659")}
META={"LICENSE.txt":"0e259d42c996742e9e3cba14c677129b2c1b6311","README.txt":"0e7bde5c0b75ae3c800759c608f24f4d7423f24f"}
def blob(b):return hashlib.sha1(b"blob "+str(len(b)).encode()+b"\0"+b).hexdigest()
def hz(n):return 440*2**((n-69)/12)
def score():
 events=[]
 for bar,ch in enumerate(CHORDS):
  hits=[(0,1.8,.65),(2.5,1.15,.49)] if bar not in [8,9,15] else [(0,3.4,.55)]
  if bar in [3,7,11,14]:hits=[(0,1.35,.61),(2.75,.8,.45)]
  for beat,d,v in hits:
   for i,n in enumerate(ch):
    events.append((round(((bar*4+beat)*B+.006*i)*SR),n,d*B,v*(.87+.07*i)))
 return events
def baseline(n,d,v):
 t=np.arange(int((d+.85)*SR))/SR;f=hz(n);p=2*np.pi*f*t
 a=np.minimum(1,t/.006)*np.exp(-t/(2.2-.004*(n-60)))*np.exp(-np.maximum(0,t-d)/.24)
 body=np.sin(p+.33*np.exp(-t/.22)*np.sin(2*p))+.19*np.sin(2*p+.4)+.065*np.sin(3*p)
 strike=(.13*np.sin(2*np.pi*f*6.98*t)+.07*np.sin(2*np.pi*f*10.07*t))*np.exp(-t/.045)*np.minimum(1,t/.002)
 return sig.sosfilt(sig.butter(2,5200,fs=SR,output="sos"),(body*a+strike*v)*v*.43)
def root(n):return 54 if n<=56 else 60 if n<=62 else 66 if n<=68 else 72
def load(bank,needed):
 records={};waves={}
 for path,expected in META.items():
  b=(bank/path).read_bytes()
  if blob(b)!=expected:raise ValueError("metadata blob mismatch "+path)
  records[path]={"git_blob":blob(b),"sha256":hashlib.sha256(b).hexdigest()}
 for r in needed:
  path,expected=PINS[r]
  if expected is None:raise ValueError("Unpinned sample "+path)
  b=(bank/path).read_bytes()
  if blob(b)!=expected:raise ValueError("sample blob mismatch "+path)
  x,rate=sf.read(bank/path,always_2d=True)
  if not np.isfinite(x).all() or len(x)<rate:raise ValueError("bad audio "+path)
  x=x.mean(axis=1)
  # Independently check audible root using autocorrelation on first second.
  q=x[int(.1*rate):int(.9*rate)];q=q-q.mean()
  corr=sig.fftconvolve(q,q[::-1],mode="full")[len(q)-1:]
  lo=int(rate/(hz(r)*1.12));hi=int(rate/(hz(r)*.89))
  lag=lo+np.argmax(corr[lo:hi+1]); cents=1200*np.log2((rate/lag)/hz(r))
  if abs(cents)>35:raise ValueError(f"audible pitch mismatch {path}: {cents}")
  records[path]={"git_blob":blob(b),"sha256":hashlib.sha256(b).hexdigest(),"sample_rate":rate,"root_midi":r,"pitch_cents":float(cents),"frames":len(x)}
  waves[r]=(x,rate)
 return waves,records
def sample(waves,n,d,v):
 r=root(n);x,rate=waves[r];t=np.arange(int((d+.85)*SR))/SR
 # Band-limited conversion to output sample rate; bounded pitch mapping per SFZ.
 from fractions import Fraction
 factor=Fraction(SR/(rate*2**((n-r)/12))).limit_denominator(256)
 y=sig.resample_poly(x,factor.numerator,factor.denominator)
 z=np.zeros(len(t));k=min(len(y),len(z));z[:k]=y[:k]
 z*=np.minimum(1,t/.004)*np.exp(-np.maximum(0,t-d)/.24)*v
 z[-min(480,len(z)):]*=np.linspace(1,0,min(480,len(z)))
 return z
def render(events,voice):
 y=np.zeros(int((64*B+2)*SR))
 for i,n,d,v in events:
  x=voice(n,d,v); k=min(len(x),len(y)-i);y[i:i+k]+=x[:k]
 return y
def match(a,b):
 target=min(np.sqrt(np.mean(a*a)),np.sqrt(np.mean(b*b)))
 a=a*target/np.sqrt(np.mean(a*a));b=b*target/np.sqrt(np.mean(b*b))
 gain=.70/max(np.max(abs(a)),np.max(abs(b)))
 return a*gain,b*gain
def main():
 bank=pathlib.Path(sys.argv[1]);out=pathlib.Path(sys.argv[2]);out.mkdir(parents=True,exist_ok=True)
 events=score(); assert len(events)==116 and all(root(n) in (54,60,66,72) for _,n,_,_ in events)
 waves,records=load(bank,{root(n) for _,n,_,_ in events})
 a,b=match(render(events,baseline),render(events,lambda n,d,v:sample(waves,n,d,v)))
 assert np.isfinite(a).all() and np.isfinite(b).all() and not np.array_equal(a,b)
 assert abs(20*np.log10(np.sqrt(np.mean(a*a))/np.sqrt(np.mean(b*b))))<1e-8
 probe=[];pos=0
 for n in (54,60,66):
  for v in (.35,.65,.9):
   probe.append((pos,n,.65,v));pos+=int(1.25*SR)
 pa,pb=match(render(probe,baseline)[:pos],render(probe,lambda n,d,v:sample(waves,n,d,v))[:pos])
 for name,x in {"A-procedural-dry":a,"B-hexter-reference-dry":b,"A-note-probe":pa,"B-note-probe":pb}.items():
  q=(np.clip(np.rint(x*2**23),-2**23,2**23-1).astype("int32")<<8)
  sf.write(out/(name+".wav"),q,SR,subtype="PCM_24")
  sf.write(out/(name+".flac"),q,SR,subtype="PCM_24")
  restored,rate=sf.read(out/(name+".flac"),dtype="int32"); wav,wavrate=sf.read(out/(name+".wav"),dtype="int32"); assert rate==wavrate==SR and np.array_equal(restored,wav) and np.array_equal(q,wav)
 files={p.name:hashlib.sha256(p.read_bytes()).hexdigest() for p in out.iterdir() if p.is_file()}
 receipt={"status":"UNAPPROVED_TONE_AUDITION","source":"https://github.com/freepats/fm-piano2","source_revision":subprocess.check_output(["git","-C",str(bank),"rev-parse","HEAD"],text=True).strip(),"license":"CC0-1.0","source_records":records,"score_events":events,"event_count":len(events),"rms_dbfs":[float(20*np.log10(np.sqrt(np.mean(x*x)))) for x in (a,b)],"files_sha256":files,"limitations":"Dry mono A/B; baseline is V3 dry voice formula, not original mastered stem. Single sampled velocity, amplitude-scaled only. RMS matched, not perceptual LUFS matched. No artistic approval, live synth, actual Rhodes, or in-mix comparison."}
 (out/"receipt.json").write_text(json.dumps(receipt,indent=2))
if __name__=="__main__":main()
