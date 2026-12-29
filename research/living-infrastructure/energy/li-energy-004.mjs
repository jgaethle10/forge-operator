// LI-ENERGY-004: standalone deterministic synthetic batch-transfer experiment.
function experiment(){
 const seed=278805;let state=seed;const u=()=>{state=(Math.imul(state,1664525)+1013904223)>>>0;return state/4294967296},noise=a=>(2*u()-1)*a;
 // Scalar damage-axis projection of LI-ENERGY-003, not a physical material model.
 // Each batch has a hidden offset. Known-intact coupon readings are independent of evaluation observations.
 const makeBatch=(id)=>({id,offset:noise(.14)});
 const train=Array.from({length:8},(_,i)=>makeBatch("train-"+i)),valid=Array.from({length:6},(_,i)=>makeBatch("validation-"+i)),test=Array.from({length:12},(_,i)=>makeBatch("test-"+i));
 const qualify=b=>{const coupons=Array.from({length:24},()=>b.offset+noise(.02));return {...b,coupons,estimatedOffset:coupons.reduce((s,v)=>s+v,0)/coupons.length};};
 const training=train.map(qualify),validation=valid.map(qualify),batches=test.map(qualify);
 const pooled=training.reduce((s,b)=>s+b.estimatedOffset,0)/training.length;
 const regimes=["nominal","unknown_batch","stale_calibration","common_drift","witness_missing","shared_witness_failure","local_drift","gain_shift"];
 function observation(b,regime,i){const d=i%2?.15+.15*u():0;
 const common=["common_drift","witness_missing","shared_witness_failure"].includes(regime)?.12:0;
 const local=regime==="local_drift"?.12:0, gain=regime==="gain_shift"?.55:1;
 const signal=gain*d+b.offset+common+local+noise(.02);
 const witness=regime==="witness_missing"?null:(regime==="shared_witness_failure"?0:common)+noise(.012);
 const cert=regime==="unknown_batch"?"missing":regime==="stale_calibration"?"stale":"valid";
 return {batch:b.id,i,regime,d,signal,witness,certificate:cert,estimatedOffset:cert==="missing"?null:b.estimatedOffset};}
 const validationRows=validation.flatMap(b=>Array.from({length:40},(_,i)=>observation(b,"nominal",i)));
 const methods=["pooled","batch_gate","witness_corrected","witness_guarded"];
 function infer(r,m){if(m==="pooled")return {estimate:r.signal-pooled};if(r.certificate!=="valid"||r.estimatedOffset===null)return {hold:"calibration_lineage"};let estimate=r.signal-r.estimatedOffset;if(m==="batch_gate")return {estimate};if(r.witness===null)return {hold:"witness_missing"};if(m==="witness_guarded"&&Math.abs(r.witness)>.06)return {hold:"witness_drift"};return {estimate:estimate-r.witness};}
 const q=(a,p)=>[...a].sort((a,b)=>a-b)[Math.ceil(a.length*p)-1];
 const bounds=Object.fromEntries(methods.map(m=>[m,q(validationRows.map(r=>Math.abs(infer(r,m).estimate-r.d)),.99)]));
 const rows=batches.flatMap(b=>regimes.flatMap(g=>Array.from({length:40},(_,i)=>observation(b,g,i))));
 const predictions=[],summary=[];
 for(const g of regimes)for(const m of methods){let tp=0,tn=0,fp=0,fn=0,ap=0,an=0,solved=0,intervalHits=0;const holds={},perBatch={};for(const r of rows.filter(x=>x.regime===g)){const s=infer(r,m),positive=r.d>0,bb=perBatch[r.batch]??={tp:0,tn:0,fp:0,fn:0,ap:0,an:0};let decision=null,reason=s.hold??"interval_overlap";if(s.estimate!==undefined){solved++;intervalHits+=+(Math.abs(s.estimate-r.d)<=bounds[m]);if(s.estimate-bounds[m]>.075){decision=true;reason="positive";}else if(s.estimate+bounds[m]<.075){decision=false;reason="negative";}}let k;if(decision===null){holds[reason]=(holds[reason]||0)+1;k=positive?"ap":"an";}else k=positive?(decision?"tp":"fn"):(decision?"fp":"tn");bb[k]++;switch(k){case"tp":tp++;break;case"tn":tn++;break;case"fp":fp++;break;case"fn":fn++;break;case"ap":ap++;break;case"an":an++;break;}predictions.push({batch:r.batch,i:r.i,regime:g,method:m,...s,decision,reason});}
 summary.push({regime:g,method:m,tp,tn,fp,fn,ap,an,holds,coverage:(tp+tn+fp+fn)/480,detection:tp/240,falseAlarms:fp/240,intervalCoverage:solved?intervalHits/solved:null,batchesWithFalseAlarm:Object.values(perBatch).filter(x=>x.fp>0).length,perBatch});}
 const checks=[];function check(n,b){if(!b)throw Error(n);checks.push(n)}const get=(g,m)=>summary.find(r=>r.regime===g&&r.method===m);
 check("disjoint material batches",new Set([...training,...validation,...batches].map(b=>b.id)).size===26);
 check("independent qualification readings",batches.every(b=>b.coupons.length===24));
 check("held-out rows and decisions",rows.length===3840&&predictions.length===15360);
 check("all labels accounted",summary.every(r=>r.tp+r.fn+r.ap===240&&r.tn+r.fp+r.an===240));
 check("unknown and stale batch hold",["unknown_batch","stale_calibration"].every(g=>get(g,"witness_guarded").coverage===0));
 check("missing witness holds",get("witness_missing","witness_guarded").coverage===0);
 check("independent witness corrects modeled common drift",get("common_drift","witness_corrected").tp>=230&&get("common_drift","witness_corrected").fp===0);
 check("conservative witness gate refuses large drift",get("common_drift","witness_guarded").coverage===0);
 check("shared failure can defeat both witness policies",get("shared_witness_failure","witness_guarded").fp>0&&get("shared_witness_failure","witness_corrected").fp>0);
 check("local drift invisible to witness",get("local_drift","witness_guarded").fp>0);
 check("gain shift reduces interval coverage",get("gain_shift","witness_guarded").intervalCoverage<get("nominal","witness_guarded").intervalCoverage);
 check("nominal batch calibration improves coverage over pooled",get("nominal","batch_gate").coverage>get("nominal","pooled").coverage);
 return {seed,scope:"Reduced scalar damage-axis model derived conceptually from LI-ENERGY-003; no reuse of prior numerical outputs as physical data. Batch offsets, noise, drift, gain and witnesses invented; certificate status assumed authentic, witness calibration and independence not physically demonstrated.",training,validation,batches,validationRows,pooled,bounds,decisionBoundary:.075,witnessGate:.06,checks,summary,rows,predictions};
}
const r=experiment();if(JSON.stringify(r)!==JSON.stringify(experiment()))throw Error('replay mismatch');console.log(JSON.stringify(r));
