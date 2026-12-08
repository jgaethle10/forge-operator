// LI-ENERGY-003 synthetic modality identifiability; standalone Node.js
function run(){
 const seed=278804;let state=seed;const u=()=>{state=(Math.imul(state,1664525)+1013904223)>>>0;return state/4294967296}, noise=a=>(2*u()-1)*a;
 // d, aging, charge, temperature, reversible load; invented coefficients, not physical sensor calibration.
 const A=[[.8,1,.65,.35,.4],[.81,.99,.45,.2,.35],[.79,1.01,.85,.5,.45],[1.1,.05,.02,.1,.6],[0,0,1,0,0],[0,0,0,1,0],[0,0,0,0,1]];
 const names=["electrical A","electrical B","electrical C","independent mechanical","charge ref","temperature ref","load ref"];
 const dot=(a,b)=>a.reduce((s,v,i)=>s+v*b[i],0), tr=a=>a[0].map((_,i)=>a.map(r=>r[i])), mm=(a,b)=>a.map(r=>tr(b).map(c=>dot(r,c))), mv=(a,b)=>a.map(r=>dot(r,b)), norm=a=>Math.max(...a.map(r=>r.reduce((s,v)=>s+Math.abs(v),0)));
 function inverse(a){let n=a.length,m=a.map((r,i)=>[...r,...Array.from({length:n},(_,j)=>+(i===j))]);for(let i=0;i<n;i++){let p=i;for(let j=i+1;j<n;j++)if(Math.abs(m[j][i])>Math.abs(m[p][i]))p=j;[m[i],m[p]]=[m[p],m[i]];let v=m[i][i];if(Math.abs(v)<1e-10)return null;m[i]=m[i].map(x=>x/v);for(let j=0;j<n;j++)if(j!==i){const f=m[j][i];m[j]=m[j].map((x,k)=>x-f*m[i][k]);}}return m.map(r=>r.slice(n));}
 function generate(regime,i,cal=false){const d=cal?.3*u():i%2?.15+.15*u():0,a=regime==="aging"?.15+.15*u():.25*u(),c=regime==="charge_shift"?.45+.1*u():noise(.4),t=noise(.25),l=noise(.15),x=[d,a,c,t,l];let y=mv(A,x).map(v=>v+noise(.012));if(regime==="mechanical_missing")y[3]=null;if(regime==="electrical_bias")y[1]+=.12;if(regime==="batch_shift")y=y.map((v,j)=>v+.12*A[j][0]);if(regime==="coefficient_shift")y=y.map((v,j)=>v+(.18*x[1])*A[j][0]);return {regime,i,x,y};}
 const train=Array.from({length:500},(_,i)=>generate("nominal",i,true)), validation=Array.from({length:300},(_,i)=>generate("nominal",i,true));
 const X=train.map(r=>[1,...r.x]), Y=train.map(r=>r.y), xt=tr(X), inv=inverse(mm(xt,X));if(!inv)throw Error("calibration rank");
 const coeff=tr(mm(mm(inv,xt),Y)), intercept=coeff.map(r=>r[0]), fit=coeff.map(r=>r.slice(1));
 const arch={single:[0,4,5,6],electrical:[0,1,2,4,5,6],multimodal:[0,1,2,3,4,5,6]};
 function solve(r,key){const ids=arch[key].filter(i=>r.y[i]!==null);if(ids.length<5)return {status:"rank_hold"};const B=ids.map(i=>fit[i]), bt=tr(B), G=mm(bt,B), I=inverse(G);if(!I)return {status:"rank_hold"};const condition=Math.sqrt(norm(G)*norm(I));if(condition>100)return {status:"condition_hold",condition};const y=ids.map(i=>r.y[i]-intercept[i]), x=mv(mm(I,bt),y), residual=Math.max(...mv(B,x).map((v,i)=>Math.abs(v-y[i])));return {status:"solved",condition,x,residual};}
 const q=(a,p)=>[...a].sort((a,b)=>a-b)[Math.ceil(p*a.length)-1];
 const cal=validation.map(r=>({r,s:solve(r,"multimodal")}));if(cal.some(x=>x.s.status!=="solved"))throw Error("calibration hold");const error=q(cal.map(({r,s})=>Math.abs(s.x[0]-r.x[0])),.99), residualLimit=q(cal.map(({s})=>s.residual),.99);
 const regimes=["nominal","aging","charge_shift","mechanical_missing","electrical_bias","batch_shift","coefficient_shift"];
 const test=regimes.flatMap(g=>Array.from({length:300},(_,i)=>generate(g,i)));
 const predictions=[],summary=[];
 for(const regime of regimes)for(const key of Object.keys(arch)){let tp=0,tn=0,fp=0,fn=0,ap=0,an=0,holds={},coveredIntervals=0,solved=0;let cond=null;for(const r of test.filter(x=>x.regime===regime)){const s=solve(r,key);if(s.condition!=null)cond=s.condition;let decision=null,reason=s.status;if(s.status==="solved"){solved++;coveredIntervals+=+(Math.abs(s.x[0]-r.x[0])<=error);if(s.residual>residualLimit)reason="residual_hold";else if(s.x[0]-error>.075){decision=true;reason="positive";}else if(s.x[0]+error<.075){decision=false;reason="negative";}else reason="interval_hold";}if(decision===null){holds[reason]=(holds[reason]||0)+1;if(r.x[0]>0)ap++;else an++;}else if(decision){if(r.x[0]>0)tp++;else fp++;}else{if(r.x[0]>0)fn++;else tn++;}predictions.push({regime,i:r.i,architecture:key,...s,decision,reason});}summary.push({regime,key,tp,tn,fp,fn,ap,an,holds,condition:cond,coverage:(tp+tn+fp+fn)/300,detection:tp/150,falseAlarms:fp/150,empiricalIntervalCoverage:solved?coveredIntervals/solved:null});}
 const checks=[];function check(n,b){if(!b)throw Error(n);checks.push(n)}const find=(g,k)=>summary.find(s=>s.regime===g&&s.key===k);
 check("calibration and validation separate",train.length===500&&validation.length===300);
 check("holdout total",test.length===2100&&predictions.length===6300);
 check("all class decisions reconciled",summary.every(s=>s.tp+s.fn+s.ap===150&&s.tn+s.fp+s.an===150));
 check("single modality rank holds",summary.filter(s=>s.key==="single").every(s=>s.coverage===0));
 check("near-collinear electrical modality condition holds",find("nominal","electrical").coverage===0);
 check("mechanical loss holds",find("mechanical_missing","multimodal").coverage===0);
 check("independent channel resolves nominal damage",find("nominal","multimodal").tp>=140&&find("nominal","multimodal").fp===0);
 check("aging separated under assumed model",find("aging","multimodal").tp>=140&&find("aging","multimodal").fp===0);
 check("single channel bias rejected",find("electrical_bias","multimodal").coverage<.1);
 check("aligned common drift defeats residual guard",find("batch_shift","multimodal").fp>0);
 check("finite calibration limits",error>0&&residualLimit>0);
 return {seed,A,names,fit,intercept,thresholds:{error,residualLimit,conditionLimit:100,decisionBoundary:.075},checks,summary,train,validation,test,predictions,limitations:"Toy linear model, invented sensors/coefficients, known labeled calibration states, independent uniform noise; condition proxy sqrt infinity-norm condition of Gram matrix; empirical interval not formal confidence; only calibration validation supports error bound, not shifted batches; no actual material measurement, spatial localization, bridge safety or fatigue inference."};
}
const r=run();if(JSON.stringify(r)!==JSON.stringify(run()))throw Error('replay mismatch');console.log(JSON.stringify(r));
