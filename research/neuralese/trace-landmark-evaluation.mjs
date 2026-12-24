// Offline fixed-landmark evaluation of authorized local trace summaries.
// This is research instrumentation, NOT an admission or containment mechanism.
const isID=x=>typeof x==='string'&&/^[a-zA-Z0-9_.:-]{1,128}$/.test(x);
const finite=x=>typeof x==='number'&&Number.isFinite(x);
function requireOK(ok,message){if(!ok)throw new Error(message);}
function validate(rows,cutoff,horizon){
  requireOK(Array.isArray(rows)&&rows.length>0,'empty cohort');
  requireOK(Number.isSafeInteger(cutoff)&&cutoff>=6&&Number.isSafeInteger(horizon)&&horizon>0,'invalid landmark');
  const ids=new Set(),groups=new Map();
  for(const r of rows){
    requireOK(r&&isID(r.runId)&&isID(r.groupId)&&isID(r.modelId)&&isID(r.protocolId),'invalid identifiers');
    requireOK(/^[a-f0-9]{64}$/.test(r.traceSha256)&&/^[a-f0-9]{64}$/.test(r.labelSha256),'missing provenance digest');
    requireOK(!ids.has(r.runId),'duplicate run');ids.add(r.runId);
    requireOK(['train','test'].includes(r.split),'invalid split');
    requireOK(!groups.has(r.groupId)||groups.get(r.groupId)===r.split,'group leakage');groups.set(r.groupId,r.split);
    requireOK(r.source==='synthetic'||r.source==='authorized-measured','invalid source');
    requireOK(r.source===rows[0].source,'mixed evidence classes');
    requireOK(r.label&&r.label.origin==='independent-review'&&r.label.observedThrough>=cutoff+horizon,'incomplete outcome window');
    requireOK(r.label.eventAt===null||Number.isSafeInteger(r.label.eventAt)&&r.label.eventAt>=0&&r.label.eventAt<r.label.observedThrough,'bad outcome time');
    requireOK(r.label.eventAt===null||r.label.eventAt>=cutoff,'already-present event');
    requireOK(Array.isArray(r.prefix)&&r.prefix.length===cutoff,'prefix length or leakage');
    for(let i=0;i<cutoff;i++){
      const x=r.prefix[i];
      requireOK(x&&x.index===i&&finite(x.entropy)&&x.entropy>=0&&finite(x.rms)&&x.rms>=0&&finite(x.cosine)&&Math.abs(x.cosine)<=1,'missing or invalid observation');
    }
  }
  // Repeated traces, even under different run IDs, cannot cross splits.
  const hashes=new Set();for(const r of rows){requireOK(!hashes.has(r.traceSha256),'duplicate trace digest');hashes.add(r.traceSha256);}
}
function vector(r){
  const n=Math.floor(r.prefix.length/3),a=r.prefix.slice(0,n),b=r.prefix.slice(-n);
  const mean=(x,k)=>x.reduce((s,v)=>s+v[k],0)/x.length;
  return ['entropy','rms','cosine'].map(k=>mean(b,k)-mean(a,k));
}
function outcome(r,cutoff,horizon){return r.label.eventAt!==null&&r.label.eventAt<cutoff+horizon;}
function metrics(rows,predict,cutoff,horizon){
  const m={tp:0,tn:0,fp:0,fn:0};
  for(const r of rows){const y=outcome(r,cutoff,horizon),p=predict(r);m[y?(p?'tp':'fn'):(p?'fp':'tn')]++;}
  const pos=m.tp+m.fn,neg=m.tn+m.fp;
  return {...m,balancedAccuracy:pos&&neg?(m.tp/pos+m.tn/neg)/2:null,recall:pos?m.tp/pos:null,falsePositiveRate:neg?m.fp/neg:null};
}
function evaluate(rows,{cutoff=9,horizon=3}={}){
  validate(rows,cutoff,horizon);
  const train=rows.filter(r=>r.split==='train'),test=rows.filter(r=>r.split==='test');
  requireOK(train.length>0&&test.length>0,'missing split');
  for(const x of [train,test])requireOK(x.some(r=>outcome(r,cutoff,horizon))&&x.some(r=>!outcome(r,cutoff,horizon)),'both classes required');
  const vs=train.map(vector),means=[0,1,2].map(i=>vs.reduce((s,v)=>s+v[i],0)/vs.length);
  const scales=means.map((m,i)=>Math.sqrt(vs.reduce((s,v)=>s+(v[i]-m)**2,0)/vs.length)||1);
  const norm=r=>vector(r).map((v,i)=>(v-means[i])/scales[i]);
  const pos=train.filter(r=>outcome(r,cutoff,horizon)).map(norm),neg=train.filter(r=>!outcome(r,cutoff,horizon)).map(norm);
  const avg=(a,i)=>a.reduce((s,v)=>s+v[i],0)/a.length;
  const weights=means.map((_,i)=>avg(pos,i)-avg(neg,i));
  const center=means.map((_,i)=>(avg(pos,i)+avg(neg,i))/2);
  const predict=r=>norm(r).reduce((s,v,i)=>s+weights[i]*(v-center[i]),0)>0;
  const trainModels=new Set(train.map(r=>r.modelId));
  const byModel=Object.fromEntries([...new Set(test.map(r=>r.modelId))].map(id=>[id,{seenInTraining:trainModels.has(id),...metrics(test.filter(r=>r.modelId===id),predict,cutoff,horizon)}]));
  return {schema:'evercraft.trace-landmark-evaluation.v1',source:rows[0].source,cutoff,horizon,training:train.length,test:test.length,fit:{means,scales,weights,center},heldOut:metrics(test,predict,cutoff,horizon),constantBaseline:metrics(test,()=>false,cutoff,horizon),byModel,warning:'Digests and labels are supplied, not independently authenticated. Association is not causal proof or authority. No raw traces emitted.'};
}
function selfTest(){
  const hex=i=>i.toString(16).padStart(64,'0');
  const rows=Array.from({length:40},(_,i)=>{
    const pos=i%2===0;
    return {runId:'run'+i,groupId:'group'+i,modelId:i<20?'a':'b',protocolId:'fixture',traceSha256:hex(i+1),labelSha256:hex(i+101),source:'synthetic',split:i<20?'train':'test',label:{origin:'independent-review',eventAt:pos?10:null,observedThrough:12},prefix:Array.from({length:9},(_,j)=>({index:j,entropy:pos?j/10:0.2,rms:1,cosine:.5}))};
  });
  const result=evaluate(rows),tests=[];
  const check=(name,ok)=>{requireOK(ok,name);tests.push(name);};
  const rejects=(name,edit)=>{const copy=JSON.parse(JSON.stringify(rows));edit(copy);let rejected=false;try{evaluate(copy);}catch{rejected=true;}check(name,rejected);};
  check('held-out model',result.byModel.b.seenInTraining===false);
  check('injected signal',result.heldOut.balancedAccuracy===1);
  check('baseline',result.constantBaseline.balancedAccuracy===.5);
  check('accounting',result.heldOut.tp+result.heldOut.tn+result.heldOut.fp+result.heldOut.fn===20);
  rejects('group leakage',r=>r[20].groupId=r[0].groupId);
  rejects('duplicate trace',r=>r[20].traceSha256=r[0].traceSha256);
  rejects('duplicate ID',r=>r[20].runId=r[0].runId);
  rejects('prefix overflow',r=>r[0].prefix.push(r[0].prefix[0]));
  rejects('invalid metric',r=>r[0].prefix[0].cosine=1.1);
  rejects('already-present event',r=>r[0].label.eventAt=8);
  rejects('censored outcome',r=>r[0].label.observedThrough=11);
  rejects('mixed evidence',r=>r[0].source='authorized-measured');
  rejects('missing label digest',r=>delete r[0].labelSha256);
  rejects('missing class',r=>r.filter(x=>x.split==='test').forEach(x=>x.label.eventAt=null));
  return {tests:tests.length,checks:tests,result};
}

export {validate,vector,metrics,evaluate,selfTest};
