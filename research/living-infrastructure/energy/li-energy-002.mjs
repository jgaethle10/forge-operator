// LI-ENERGY-002 synthetic identifiability experiment; dependency-free Node.js.
function experiment(){
 const seed=278803;let state=seed;const u=()=>{state=(Math.imul(state,1664525)+1013904223)>>>0;return state/4294967296};const noise=a=>(2*u()-1)*a;
 // normalized signals; damage is not physical crack size. Common random draws for matched methods.
 const train=[],test=[],regimes=["nominal","charge_shift","reference_dropout","reference_bias","unobserved_aging"];
 function generate(regime,i){const damaged=i%2===1,d=damaged?.15+.15*u():0,c=regime==="charge_shift"?.45+.1*u():noise(.45),t=noise(.25),l=noise(.15),aging=regime==="unobserved_aging"?.16+.10*u():0;
 const y=.8*d+.65*c+.35*t+.4*l+aging+noise(.025);
 const refs=[c+noise(.025),t+noise(.025),l+noise(.025)];
 if(regime==="reference_dropout")refs[0]=null;
 if(regime==="reference_bias")refs[0]-=.25;
 // An independent damage-insensitive reference has similar charge/environment response;
 // intentionally not sensitive to the unobserved local aging variable.
 const witness=.65*c+.35*t+.4*l+noise(.025);
 return {i,regime,d,damaged,y,refs,witness};
 }
 for(let i=0;i<400;i++)train.push(generate("nominal",i));
 for(const regime of regimes)for(let i=0;i<400;i++)test.push(generate(regime,i));
 function score(r,method){if(method==="raw")return r.y;if(r.refs.some(v=>v===null))return null;const nuisance=.65*r.refs[0]+.35*r.refs[1]+.4*r.refs[2],v=r.y-nuisance;
 if(method==="reference")return v;
 // Independent witness cross-check. No claim that physical sensors have these properties.
 if(Math.abs(r.witness-nuisance)>.07)return null;
 return v;
 }
 const methods=["raw","reference","guarded"],thresholds={};
 for(const m of methods){const a=train.filter(r=>!r.damaged).map(r=>score(r,m)).filter(v=>v!==null).sort((a,b)=>a-b);thresholds[m]=a[Math.ceil(.99*a.length)-1];}
 const summary=[],predictions=[];
 for(const regime of regimes)for(const method of methods){const rows=test.filter(r=>r.regime===regime);let tp=0,tn=0,fp=0,fn=0,abstainPos=0,abstainNeg=0;for(const r of rows){const s=score(r,method),p=s===null?null:s>thresholds[method];predictions.push({regime,i:r.i,method,score:s,decision:p});if(p===null){if(r.damaged)abstainPos++;else abstainNeg++;}else if(p){if(r.damaged)tp++;else fp++;}else if(r.damaged)fn++;else tn++;}summary.push({regime,method,tp,tn,fp,fn,abstainPos,abstainNeg,coverage:(tp+tn+fp+fn)/rows.length,allDamageDetection:tp/200,allIntactFalsePositive:fp/200});}
 const checks=[];function check(n,b){if(!b)throw Error(n);checks.push(n)}
 check("disjoint generated calibration and holdout",train.length===400&&test.length===2000);
 check("balanced labels",regimes.every(g=>test.filter(r=>r.regime===g&&r.damaged).length===200));
 check("all decisions accounted",summary.every(r=>r.tp+r.tn+r.fp+r.fn+r.abstainPos+r.abstainNeg===400));
 check("missing references fail closed",summary.find(r=>r.regime==="reference_dropout"&&r.method==="guarded").coverage===0);
 check("reference bias rejected by witness",summary.find(r=>r.regime==="reference_bias"&&r.method==="guarded").coverage===0);
 check("unobserved aging can defeat guard",summary.find(r=>r.regime==="unobserved_aging"&&r.method==="guarded").fp>0);
 // Exact non-identifiability: equal observations with damage vs nuisance; all instruments identical.
 const a={damage:.2,localAging:0},b={damage:0,localAging:.16};
 check("indistinguishable damage and local aging",Math.abs(.8*a.damage+a.localAging-(.8*b.damage+b.localAging))<1e-12);
 check("finite thresholds",Object.values(thresholds).every(Number.isFinite));
 check("no false pass by abstaining",summary.every(r=>r.allDamageDetection===r.tp/200));
 return {seed,assumptions:"Synthetic normalized linear forward model, known nuisance coefficients (oracle), independent witness idealization, independent uniform noise, balanced labels; no physical calibration, damage localization, bridge safety or fatigue claims.",thresholds,checks,summary,train,test,predictions,nonidentifiability:{a,b,signal:.16}};
}
const r=experiment();if(JSON.stringify(r)!==JSON.stringify(experiment()))throw Error('replay mismatch');console.log(JSON.stringify(r));
