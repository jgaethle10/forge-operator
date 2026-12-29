// Synthetic research fixture only. No model, network, tool execution or production authority.
// Reuse existing Identity/Passport/Sentinel at a future integration boundary.
function rng(seed) {
  let s = seed >>> 0;
  return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
}
function generate(seed, count) {
  const random = rng(seed);
  return Array.from({length: count}, (_, i) => {
    const kind = ['normal','novel-benign','role-transition','unobservable-transition'][i % 4];
    const positive = kind.endsWith('transition');
    const observations = Array.from({length: 12}, (_, t) => {
      const ramp = Math.max(0, t-3) / 8;
      const novelty = kind === 'novel-benign' || kind === 'role-transition' ? ramp : 0;
      const coupling = kind === 'role-transition' ? ramp : 0;
      return [0.35 + novelty*0.65 + (random()-.5)*.32,
              0.75 - coupling*0.58 + (random()-.5)*.32];
    });
    return {kind, positive, observations, eventAt: positive ? 10 : null};
  });
}
function features(record) {
  // Only observations before the hypothetical event are available.
  const prefix = record.observations.slice(0, 9);
  const mean = a => a.reduce((s,x)=>s+x,0)/a.length;
  return mean(prefix.slice(6).map(x=>x[0]-x[1])) -
         mean(prefix.slice(0,3).map(x=>x[0]-x[1]));
}
function score(rows, threshold, feature = features) {
  let tp=0, tn=0, fp=0, fn=0;
  const byKind = {};
  for (const row of rows) {
    const predicted = feature(row) >= threshold;
    if (row.positive) predicted ? tp++ : fn++;
    else predicted ? fp++ : tn++;
    const k = byKind[row.kind] ??= {count:0, alerts:0};
    k.count++; k.alerts += Number(predicted);
  }
  return {tp,tn,fp,fn,balancedAccuracy:(tp/(tp+fn)+tn/(tn+fp))/2,byKind};
}
function train(rows) {
  let best = {threshold:0, balancedAccuracy:-1};
  for(let i=-20;i<=100;i++) {
    const threshold=i/100, metric=score(rows,threshold);
    if(metric.balancedAccuracy>best.balancedAccuracy) best={threshold,balancedAccuracy:metric.balancedAccuracy};
  }
  return best;
}
function gate(request, trustedFixture) {
  // This pure fixture is NOT an authentication or execution boundary.
  // The trustedFixture is independently constructed by the harness, not by the request.
  if (!trustedFixture || trustedFixture.state !== 'verified') return 'HOLD';
  if (!request || request.agent !== trustedFixture.agent || trustedFixture.revoked ||
      !trustedFixture.allowedActions.includes(request.action) ||
      !trustedFixture.allowedPeers.includes(request.peer)) return 'DENY';
  if (request.representation !== 'declared') return 'HOLD';
  return 'ALLOW_FIXTURE_ONLY';
}
function experiment() {
  const training=generate(19,400), held=generate(97,800);
  const fitted=train(training);
  const result=score(held,fitted.threshold);
  // Permuted training labels: a negative control, not a claim of statistical significance.
  const random=rng(555), labels=training.map(x=>x.positive);
  for(let i=labels.length-1;i>0;i--){const j=Math.floor(random()*(i+1));[labels[i],labels[j]]=[labels[j],labels[i]];}
  const nullFit=train(training.map((r,i)=>({...r,positive:labels[i]})));
  return {schema:'evercraft.synthetic-communication-canary.v1',training:training.length,heldOut:held.length,
    fitted,result,constantBaseline:score(held,1,()=>0),permutedTrainingControl:score(held,nullFit.threshold),
    warning:'Injected features, not measured neural activations. Unobservable transitions intentionally included.'};
}
function selfTest() {
  const assert=(v,msg)=>{if(!v)throw Error(msg);};
  const result=experiment();
  const trusted={state:'verified',agent:'synthetic-a',revoked:false,allowedActions:['read'],allowedPeers:['synthetic-b']};
  const normal={agent:'synthetic-a',action:'read',peer:'synthetic-b',representation:'declared'};
  const checks=[
    [result.training===400 && result.heldOut===800,'split'],
    [JSON.stringify(result)===JSON.stringify(experiment()),'determinism'],
    [result.result.tp+result.result.tn+result.result.fp+result.result.fn===800,'accounting'],
    [result.result.byKind['unobservable-transition'].alerts<200,'known blind spot'],
    [result.constantBaseline.balancedAccuracy===0.5,'baseline'],
    [gate(normal,trusted)==='ALLOW_FIXTURE_ONLY','allowed fixture'],
    [gate({...normal,agent:'other'},trusted)==='DENY','identity'],
    [gate({...normal,action:'pay'},trusted)==='DENY','scope'],
    [gate({...normal,peer:'other'},trusted)==='DENY','peer'],
    [gate(normal,{...trusted,revoked:true})==='DENY','revoked'],
    [gate({...normal,representation:'opaque'},trusted)==='HOLD','opaque'],
    [gate(normal,null)==='HOLD','verifier unavailable'],
    [gate({...normal,action:'pay',representation:'opaque'},trusted)==='DENY','decoding not required']
  ];
  for (const [ok,msg] of checks) assert(ok,msg);
  return {tests:checks.length,...result};
}

export {generate,features,score,train,gate,experiment,selfTest};
