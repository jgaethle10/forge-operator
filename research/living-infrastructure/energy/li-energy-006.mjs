// LI-ENERGY-006 synthetic anchored evidence ledger; dependency-free Node.js.
function experiment(){
 const K=[0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2];
 function sha(s){if(!/^[\x00-\x7f]*$/.test(s))throw Error("ASCII only");const b=Array.from(s,c=>c.charCodeAt(0)),bits=b.length*8;b.push(128);while(b.length%64!==56)b.push(0);for(let i=7;i>=0;i--)b.push(Math.floor(bits/2**(i*8))&255);const h=[0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19],rr=(x,n)=>(x>>>n)|(x<<(32-n));for(let p=0;p<b.length;p+=64){const w=[];for(let i=0;i<16;i++)w.push((b[p+4*i]<<24)|(b[p+4*i+1]<<16)|(b[p+4*i+2]<<8)|b[p+4*i+3]);for(let i=16;i<64;i++){let x=w[i-15],y=w[i-2];w.push((w[i-16]+(rr(x,7)^rr(x,18)^(x>>>3))+w[i-7]+(rr(y,17)^rr(y,19)^(y>>>10)))|0);}let [a,c,d,e,f,g,j,l]=h;for(let i=0;i<64;i++){const t1=(l+(rr(f,6)^rr(f,11)^rr(f,25))+((f&g)^(~f&j))+K[i]+w[i])|0,t2=((rr(a,2)^rr(a,13)^rr(a,22))+((a&c)^(a&d)^(c&d)))|0;l=j;j=g;g=f;f=(e+t1)|0;e=d;d=c;c=a;a=(t1+t2)|0;}[a,c,d,e,f,g,j,l].forEach((v,i)=>h[i]=(h[i]+v)|0);}return h.map(v=>(v>>>0).toString(16).padStart(8,"0")).join("");}
 function canon(v){if(v===null||typeof v==="boolean")return JSON.stringify(v);if(typeof v==="number"&&Number.isSafeInteger(v))return JSON.stringify(v);if(typeof v==="string"&&/^[\x20-\x7e]*$/.test(v))return JSON.stringify(v);if(Array.isArray(v))return "["+v.map(canon).join(",")+"]";if(v&&Object.getPrototypeOf(v)===Object.prototype)return "{"+Object.keys(v).sort().map(k=>canon(k)+":"+canon(v[k])).join(",")+"}";throw Error("unsupported canonical value");}
 const zero="0".repeat(64),clone=v=>JSON.parse(JSON.stringify(v));
 function append(log,stream,t,kind,payload){const body={stream,seq:log.length,t,kind,payload:clone(payload),prev:log.at(-1)?.hash??zero};const entry={...body,hash:sha(canon(body))};log.push(entry);return entry.seq;}
 function anchor(log,stream){return {stream,count:log.length,head:log.at(-1)?.hash??zero};}
 function verify(log,a){try{if(!a||log.length!==a.count)return false;let prev=zero,t=-1;for(let i=0;i<log.length;i++){const {hash,...body}=log[i];if(body.stream!==a.stream||body.seq!==i||body.prev!==prev||!Number.isSafeInteger(body.t)||body.t<t||hash!==sha(canon(body)))return false;prev=hash;t=body.t;}return prev===a.head;}catch{return false;}}
 function materialize(log){let epoch=-1,cal=null;const m=new Map(),seen=new Set();for(const r of log){const p=r.payload;
  if(r.kind==="epoch"){if(p.epoch!==epoch+1)throw Error("epoch order");epoch=p.epoch;cal=null;}
  else if(r.kind==="cal"){if(p.epoch!==epoch||p.observed!==r.t||p.expires<=r.t)throw Error("bad calibration");cal={seq:r.seq,expires:p.expires};}
  else if(r.kind==="hold"){cal=null;}
  else if(r.kind==="measurement"){if(seen.has(p.event)||p.epoch!==epoch)throw Error("duplicate or epoch");seen.add(p.event);if(p.issued!=="hold"&&(!cal||p.cal!==cal.seq||r.t>=cal.expires))throw Error("invalid issued calibration");m.set(r.seq,{...p,effective:p.issued==="hold"?"hold":"as_issued"});}
  else if(r.kind==="review"){for(const i of p.ids){if(i>=r.seq||!m.has(i)||m.get(i).epoch!==epoch)throw Error("review lineage");m.get(i).effective="review";}}
  else throw Error("unknown kind");
 }return [...m.values()];}
 const regimes=["nominal","offset","expiry_only","late_check","replacement","blind"],periods=[4,8,16],trials=8,ticks=48,seed=278807;let st=seed;const u=()=>{st=(Math.imul(st,1664525)+1013904223)>>>0;return st/4294967296};
 const ledgers=[],summary=[];
 for(const regime of regimes)for(const period of periods){let issuedFP=0,effectiveFP=0,issuedTP=0,effectiveTP=0,reviewed=0,held=0,latencies=[],nIntact=0,nDamage=0;
 for(let trial=0;trial<trials;trial++){
 const stream=`${regime}-${period}-${trial}`,log=[];let ep=-1,cal=null,pending=[],faultSeen=false,firstCheck=null;const truth=[];
 const review=t=>{if(pending.length)append(log,stream,t,"review",{ids:pending});pending=[];};
 for(let t=0;t<ticks;t++){
 const e=regime==="replacement"&&t>=25?1:0;if(e!==ep){if(ep>=0)review(t);ep=e;cal=null;append(log,stream,t,"epoch",{epoch:ep});}
 const active=t>=19,offset=(regime==="offset"&&active?120:0)+(e?100:0),blind=regime==="blind"&&active?120:0,damage=t%2?150+Math.floor(150*u()):0;
 const due=t%period===0||regime==="replacement"&&t===25;
 if(due){
 const suppressed=regime==="expiry_only"&&t>=16&&t<40;
 const late=regime==="late_check"&&t>=16&&t<40;
 if(!suppressed){
 if(late){review(t);append(log,stream,t,"hold",{reason:"late_check",observed:t-1});cal=null;}
 else{if(cal&&Math.abs(cal.offset-offset)>50){review(t);if(!faultSeen&&regime==="offset"){firstCheck=t;faultSeen=true;}}else pending=[];
 const seq=append(log,stream,t,"cal",{epoch:ep,observed:t,expires:t+period+2,offset});cal={seq,offset,expires:t+period+2};}
 }
 }
 if(cal&&t>=cal.expires){review(t);append(log,stream,t,"hold",{reason:"expired"});cal=null;}
 const signal=damage+offset+blind+Math.floor(25*u())-12,estimate=cal?signal-cal.offset:null,issued=cal?(estimate>110?"positive":estimate<40?"negative":"hold"):"hold";
 const seq=append(log,stream,t,"measurement",{event:`${stream}-${t}`,epoch:ep,cal:cal?.seq??null,signal,estimate,issued});truth.push(damage);if(cal&&issued!=="hold")pending.push(seq);
 }
 const a=anchor(log,stream);if(!verify(log,a))throw Error("anchor mismatch");const m=materialize(log);if(m.length!==ticks)throw Error("count");
 for(let i=0;i<m.length;i++){let p=m[i],d=truth[i]>0;if(d)nDamage++;else nIntact++;if(p.issued==="positive"){if(d)issuedTP++;else issuedFP++;}if(p.effective==="as_issued"&&p.issued==="positive"){if(d)effectiveTP++;else effectiveFP++;}if(p.effective==="review")reviewed++;if(p.effective==="hold")held++;}
 if(firstCheck!==null)latencies.push(firstCheck-19);
 ledgers.push({stream,regime,period,trial,anchor:a,log,truth});
 }
 summary.push({regime,period,nIntact,nDamage,issuedFP,effectiveFP,issuedTP,effectiveTP,reviewed,held,latencies});
 }
 const tests=[];function check(n,b){if(!b)throw Error(n);tests.push(n)}
 check("SHA-256 empty vector",sha("")==="e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
 check("SHA-256 abc vector",sha("abc")==="ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
 check("SHA-256 multiblock vector",sha("abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq")==="248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1");
 check("canonical nested key ordering",canon({b:[{z:1,a:2}],a:true})===canon({a:true,b:[{a:2,z:1}]}));
 const base=ledgers[0],log=base.log,a=base.anchor;
 const change=clone(log);change.find(r=>r.kind==="measurement").payload.signal+=1;
 check("payload tamper rejected",!verify(change,a));
 const reorder=clone(log);[reorder[1],reorder[2]]=[reorder[2],reorder[1]];
 check("reordering rejected",!verify(reorder,a));
 check("truncation rejected",!verify(log.slice(0,-1),a));
 check("duplicate replay rejected",!verify([...log,log[2]],a));
 check("wrong stream rejected",!verify(log,{...a,stream:"other"}));
 const rewritten=[];for(const r of change)append(rewritten,r.stream,r.t,r.kind,r.payload);
 check("fully rehashed history rejected by original anchor",!verify(rewritten,a));
 check("attacker-controlled anchor defeats hash-only check",verify(rewritten,anchor(rewritten,base.stream)));
 const semantic=clone(log),m=semantic.find(r=>r.kind==="measurement");m.payload.cal=999;const re=[];for(const r of semantic)append(re,r.stream,r.t,r.kind,r.payload);let bad=false;try{materialize(re)}catch{bad=true}check("invalid calibration link rejected even with valid chain",verify(re,anchor(re,base.stream))&&bad);
 const dup=[];for(const r of log)append(dup,r.stream,r.t,r.kind,r.payload);const last=dup.find(r=>r.kind==="measurement");append(dup,base.stream,48,"measurement",last.payload);bad=false;try{materialize(dup)}catch{bad=true}check("rehash replay rejected semantically",bad);
 check("all original ledgers verify",ledgers.every(l=>verify(l.log,l.anchor)));
 check("expiry-only exercised",ledgers.filter(l=>l.regime==="expiry_only").some(l=>l.log.some(r=>r.kind==="hold"&&r.payload.reason==="expired")));
 check("late checks never become calibration",ledgers.filter(l=>l.regime==="late_check").every(l=>l.log.some(r=>r.kind==="hold"&&r.payload.reason==="late_check")&&l.log.filter(r=>r.kind==="cal").every(r=>r.payload.observed===r.t)));
 const offsets=summary.filter(s=>s.regime==="offset");
 check("review preserves issued false alarms",offsets.every(s=>s.effectiveFP<=s.issuedFP)&&offsets.some(s=>s.effectiveFP<s.issuedFP));
 check("short interval detects before false alarm",offsets.find(s=>s.period===4).issuedFP===0);
 check("blind failure remains",summary.filter(s=>s.regime==="blind").every(s=>s.effectiveFP>0));
 check("all measurement counts",ledgers.length===144&&summary.every(s=>s.nIntact===192&&s.nDamage===192));
 return {seed,scope:"Synthetic integer scalar signal and restricted canonical ASCII JSON; simulated anchor retained separately in memory, not independently hosted, signed or timestamped. No durable storage or physical validation. Classification effective state is review/hold/as-issued, not adjudicated truth; synthetic truth used only for scoring.",initialFailedAssertion:"The initial run incorrectly required every interval to produce an issued false alarm before review. Four-tick sampling can detect the injected fault before an intact observation is affected. Corrected assertion checks nonincrease for every interval and strict reduction for at least one; added explicit short interval zero-false-alarm check. No data or model changes.",periods,regimes,ticks,trials,tests,summary,ledgers};
}
const r=experiment();if(JSON.stringify(r)!==JSON.stringify(experiment()))throw Error('replay mismatch');console.log(JSON.stringify(r));
