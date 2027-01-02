"""16 lane streamed signed INT8 GEMV candidate; cycle model, no RTL execution."""
import random,json
class Engine:
 def __init__(self): self.reset()
 def reset(self): self.remaining=0; self.mask=0; self.acc=[0]*16; self.output=[0]*16; self.done=False
 def edge(self, start=None, data=None, reset=False):
  self.done=False
  if reset: self.reset(); return
  if self.remaining:
   if data is not None:
    x,w=data
    assert -128<=x<=127 and len(w)==16 and all(-128<=v<=127 for v in w)
    self.acc=[a+x*b if self.mask>>i&1 else 0 for i,(a,b) in enumerate(zip(self.acc,w))]
    assert all(-2**31<=v<2**31 for v in self.acc)
    self.remaining-=1
    if not self.remaining: self.output=self.acc[:]; self.done=True
  elif start is not None:
   k,mask=start
   if 1<=k<=65535 and 0<mask<65536: self.remaining=k; self.mask=mask; self.acc=[0]*16

def test():
 r=random.Random(3037); e=Engine(); cases=0; outputs=0; stalls=0; busy_starts=0
 for k in [1,2,3,4,7,16,32,63,128,257,1024,65535]+[r.randint(1,64) for _ in range(2048)]:
  mask=r.randint(1,65535); old=e.output[:]; e.edge(start=(k,mask)); expected=[0]*16
  for t in range(k):
   if r.randrange(4)==0: e.edge(start=(1,65535)); assert not e.done and e.output==old; stalls+=1
   x=r.choice([-128,127]) if k==65535 else r.randint(-128,127)
   w=[r.choice([-128,127]) if k==65535 else r.randint(-128,127) for _ in range(16)]
   for i in range(16): expected[i]+=x*w[i] if mask>>i&1 else 0
   e.edge(start=(1,65535),data=(x,w)); busy_starts+=1
   assert e.done==(t==k-1)
   if t<k-1: assert e.output==old
  assert e.output==expected; cases+=1; outputs+=16
  e.edge(); assert not e.done
 for val in [-128,127]:
  e.edge(start=(65535,65535))
  for _ in range(65535): e.edge(data=(val,[val]*16))
  assert e.output==[65535*val*val]*16; cases+=1; outputs+=16
 e.edge(start=(3,1)); e.edge(data=(2,[3]*16)); e.edge(reset=True); assert e.output==[0]*16 and e.remaining==0 and not e.done
 for cmd in [(0,1),(1,0),(65536,1)]: e.edge(start=cmd); assert not e.remaining
 report={'model_cases':cases,'output_lanes_checked':outputs,'stall_edges':stalls,'busy_start_ignored_edges':busy_starts,'reset_abort':True,'invalid_commands':3,'rtl_simulation':'NOT_RUN','synthesis':'NOT_RUN','spend':0,'example':{'shape':[1,32,16],'useful_macs':512,'v2_edges':352,'v3_edges':33,'v2_payload_bytes':3072,'v3_payload_bytes':608,'v2_utilization':512/(16*352),'v3_utilization':512/(16*33)}}
 open('receipt.json','w').write(json.dumps(report,indent=2)+'\n');print(json.dumps(report,indent=2))
if __name__=='__main__':test()
