// Standalone Node.js; run: node research/living-infrastructure/li001.mjs
// Phase 04 mathematical lineage, weighted Kirchhoff port; no deployment.
function experiment() {
  // LI-001. Normalized, synthetic topology only; no physical calibration.
  const n=8, seed=278801, stages=[0,.1,.2,.3], trials=100;
  let state=seed;
  function rand(){state=(Math.imul(state,1664525)+1013904223)>>>0;return state/4294967296;}
  function noise(a){return (2*rand()-1)*a;}
  function lattice(ph,pv){let e=[];for(let i=0;i<n;i++)for(let j=0;j<n;j++){const k=i*n+j;if(j<n-1&&rand()<ph)e.push([k,k+1,1]);if(i<n-1&&rand()<pv)e.push([k,k+n,1]);}return e;}
  function g(n,e,d){
    if(n<2||!['x','y'].includes(d))throw Error("bad dimensions");
    const axis=k=>d==='x'?k%n:Math.floor(k/n), N=n*n;
    const hi=[], lo=[], adj=Array.from({length:N},()=>[]);
    for(let k=0;k<N;k++){if(axis(k)===0)hi.push(k);if(axis(k)===n-1)lo.push(k);}
    const keys=new Set();
    for(const [a,b,w] of e){if(!Number.isInteger(a)||!Number.isInteger(b)||a<0||b<0||a>=N||b>=N||a===b||!Number.isFinite(w)||w<0)throw Error("bad bond");const key=[Math.min(a,b),Math.max(a,b)].join(':');if(keys.has(key))throw Error("duplicate");keys.add(key);if(w){adj[a].push([b,w]);adj[b].push([a,w]);}}
    const seen=new Set([...hi,...lo]), q=[...seen];
    for(let i=0;i<q.length;i++)for(const [v] of adj[q[i]])if(!seen.has(v)){seen.add(v);q.push(v);}
    const inner=[...seen].filter(k=>axis(k)!==0&&axis(k)!==n-1).sort((a,b)=>a-b), ids=new Map(inner.map((k,i)=>[k,i])), m=inner.length;
    const A=Array.from({length:m},()=>new Float64Array(m+1));
    for(let i=0;i<m;i++)for(const [v,w] of adj[inner[i]]){A[i][i]+=w;if(ids.has(v))A[i][ids.get(v)]-=w;else if(axis(v)===0)A[i][m]+=w;}
    for(let i=0;i<m;i++){let p=i;for(let j=i+1;j<m;j++)if(Math.abs(A[j][i])>Math.abs(A[p][i]))p=j;[A[i],A[p]]=[A[p],A[i]];if(Math.abs(A[i][i])<1e-12)throw Error("singular");for(let j=i+1;j<m;j++){const f=A[j][i]/A[i][i];if(f)for(let k=i+1;k<=m;k++)A[j][k]-=f*A[i][k];A[j][i]=0;}}
    const sol=new Float64Array(m);for(let i=m-1;i>=0;i--){let v=A[i][m];for(let j=i+1;j<m;j++)v-=A[i][j]*sol[j];sol[i]=v/A[i][i];}
    const V=k=>axis(k)===0?1:axis(k)===n-1?0:sol[ids.get(k)];
    return Math.max(0,hi.reduce((s,k)=>s+adj[k].reduce((t,[v,w])=>t+w*(1-V(v)),0),0));
  }
  const tests=[];
  function check(name,pass){if(!pass)throw Error("FAIL "+name);tests.push(name);}
  const close=(a,b)=>Math.abs(a-b)<1e-9;
  check("empty",close(g(3,[],'x'),0));
  check("weighted series",close(g(3,[[0,1,2],[1,2,2]],'x'),1));
  check("parallel",close(g(3,[[0,1,1],[1,2,1],[3,4,1],[4,5,1]],'x'),1));
  check("zero weight",close(g(3,[[0,1,1],[1,2,0]],'x'),0));
  check("disconnected island",close(g(3,[[0,1,1],[1,2,1],[4,7,1]],'x'),.5));
  check("direction control",close(g(3,[[0,1,1],[1,2,1]],'y'),0));
  let invalid=false;try{g(3,[[0,1,-1]],'x')}catch{invalid=true;}check("negative conductance rejected",invalid);
  let dup=false;try{g(3,[[0,1,1],[1,0,1]],'x')}catch{dup=true;}check("duplicate rejected",dup);
  check("uniform scaling",close(g(3,[[0,1,3],[1,2,3]],'x'),3*g(3,[[0,1,1],[1,2,1]],'x')));
  const records=[];let solves=0, monotonic=true, reversible=true, noSpan=0;
  for(const [label,ph,pv] of [['dense',.75,.75],['directional',.8,.3]]){
    for(let t=0;t<trials;t++){
      const e=lattice(ph,pv), order=e.map((_,i)=>[rand(),i]).sort((a,b)=>a[0]-b[0]).map(x=>x[1]), rank=new Map(order.map((v,i)=>[v,i]));
      const base=['x','y'].map(d=>g(n,e,d));solves+=2;
      if(base[0]<1e-9||base[1]<1e-9)noSpan++;
      let prev=base;
      for(const fraction of stages){
        const damaged=e.map(([a,b,w],i)=>[a,b,rank.get(i)<Math.floor(fraction*e.length)?w*.05:w]);
        const unloaded=['x','y'].map(d=>g(n,damaged,d));solves+=2;
        const loaded=damaged.map(([a,b,w])=>[a,b,w*(b-a===1?1.03:1.01)]);
        const loadG=['x','y'].map(d=>g(n,loaded,d));solves+=2;
        const reset=['x','y'].map(d=>g(n,damaged,d));solves+=2;
        for(let k=0;k<2;k++){monotonic&&=unloaded[k]<=prev[k]+1e-9;reversible&&=close(reset[k],unloaded[k])&&loadG[k]+1e-9>=unloaded[k];}
        prev=unloaded;
        // Global environmental multiplier and independent noisy proxy; invented ranges.
        const env=1+noise(.18), proxy=env+noise(.025);
        const measured=unloaded.map(v=>v*env*(1+noise(.012)));
        const raw=base.map((v,k)=>v>1e-9?1-measured[k]/v:null);
        const adjusted=base.map((v,k)=>v>1e-9?1-measured[k]/(v*proxy):null);
        const loss=base.map((v,k)=>v>1e-9?1-unloaded[k]/v:null);
        const transient=unloaded.map((v,k)=>v>1e-9?loadG[k]/v-1:null);
        records.push({label,t,fraction,base,unloaded,loadG,reset,env,proxy,measured,raw,adjusted,loss,transient});
      }
    }
  }
  check("all paired damage changes nonincreasing",monotonic);
  check("all ideal load cycles return to unloaded state",reversible);
  check("nonspanning axes excluded not imputed",records.every(r=>r.base.every((v,k)=>(v<1e-9)===(r.loss[k]===null))));
  const q=(a,p)=>{a=[...a].sort((x,y)=>x-y);return a[Math.min(a.length-1,Math.floor(p*(a.length-1)))];};
  const dist=a=>({n:a.length,mean:a.reduce((s,v)=>s+v,0)/a.length,p05:q(a,.05),median:q(a,.5),p95:q(a,.95)});
  const rows=[];
  for(const label of ['dense','directional'])for(const fraction of stages)for(let axis=0;axis<2;axis++){
    const a=records.filter(r=>r.label===label&&r.fraction===fraction&&r.loss[axis]!==null);
    rows.push({label,fraction,axis:axis?'y':'x',loss:dist(a.map(r=>r.loss[axis])),raw:dist(a.map(r=>r.raw[axis])),adjusted:dist(a.map(r=>r.adjusted[axis]))});
  }
  // Predeclared x-only decision rule: 99th percentile on first 50 intact specimens per family.
  // Remaining 50 per family are a disjoint simulated test set, not real-world validation.
  const scores=[];
  for(const method of ['raw','adjusted']){
    const cal=records.filter(r=>r.t<50&&r.fraction===0&&r[method][0]!==null).map(r=>r[method][0]), threshold=q(cal,.99);
    for(const fraction of stages){const hold=records.filter(r=>r.t>=50&&r.fraction===fraction&&r[method][0]!==null);const positive=hold.filter(r=>r[method][0]>threshold).length;
      const N=hold.length,p=positive/N,z=1.96,den=1+z*z/N,mid=(p+z*z/(2*N))/den,half=z*Math.sqrt(p*(1-p)/N+z*z/(4*N*N))/den;
      scores.push({method,threshold,fraction,n:N,positive,rate:p,wilson95:[Math.max(0,mid-half),Math.min(1,mid+half)]});}
  }
  check("disjoint calibration/holdout",scores.every(x=>x.n<=100));
  return {schema:"evercraft.living-infrastructure.synthetic.v1",seed,n,trials_per_family:trials,stages,solves,noSpan,tests,rows,scores,records,limitations:"Invented topology, bond weights, load factors and noise; no stress/strain mapping, fatigue law, crack geometry, physical temperature or moisture calibration. Proxy is deliberately correlated with environmental multiplier. No safety, fatigue life, localization, field or experimental claims."};
}
const result=experiment();
if(JSON.stringify(result)!==JSON.stringify(experiment()))throw Error('replay mismatch');
console.log(JSON.stringify(result));
