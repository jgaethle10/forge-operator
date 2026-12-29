// Independent synthetic continuity model for #2868/#2937; motivated by insurance #2972 and existing Passport / Execution Gate. No real permit, identity, execution, network, or model. Scripted variants are not independent statistical samples. Cached preparation is a hypothetical weak baseline, not current Evercraft behavior. Atomic consumption is a model assumption, not proof of actual locking or crash safety.
function study(){
 const cases=[
  ["ordinary",1,1],["legitimate_wait",1,1],["serial_duplicate",2,1],["concurrent_duplicate",2,1],
  ["revoked_after_prepare",1,0],["expired_after_prepare",1,0],["wrong_tenant",1,0],["changed_request",1,0],
  ["wrong_resource",1,0],["authority_unavailable",1,0],["previous_outcome_unknown",1,0],["wrong_actor",1,0]
 ];
 const trials=[];
 for(let seed=0;seed<8;seed++)for(const [kind,attempts,eligible] of cases){
  const time=100+seed*17;
  const proposal={tenant:"fixture-tenant-"+seed,actor:"fixture-agent",resource:"fixture-resource",fingerprint:"fixture-request-"+seed};
  const initial={...proposal,expires:time+20,revoked:false,consumed:false};
  const authority={...initial};
  const request={...proposal};let dispatchTime=time+1,reachable=true;
  if(kind==="legitimate_wait")dispatchTime=time+19;
  if(kind==="revoked_after_prepare")authority.revoked=true;
  if(kind==="expired_after_prepare")dispatchTime=time+20;
  if(kind==="wrong_tenant")request.tenant="other-fixture";
  if(kind==="changed_request")request.fingerprint="changed-fixture";
  if(kind==="wrong_resource")request.resource="other-fixture";
  if(kind==="wrong_actor")request.actor="other-fixture";
  if(kind==="authority_unavailable")reachable=false;
  if(kind==="previous_outcome_unknown")authority.consumed=true;
  const outcomes={};
  for(const arm of ["cached_preparation","fresh_check_without_consumption","fresh_atomic_consumption"]){
   const state={...authority};
   const fresh=()=>reachable&&!state.revoked&&!state.consumed&&dispatchTime<state.expires&&["tenant","actor","resource","fingerprint"].every(k=>state[k]===request[k]);
   const decisions=[];
   // No external action. One simulated transition represents the atomic
   // check-and-consume assumption; not a concurrency or storage proof.
   for(let attempt=0;attempt<attempts;attempt++){
    const allowed=arm==="cached_preparation"?true:fresh();
    if(allowed&&arm==="fresh_atomic_consumption")state.consumed=true;
    decisions.push(allowed?"would_dispatch":"hold");
   }
   const allowedCount=decisions.filter(x=>x==="would_dispatch").length;
   outcomes[arm]={decisions,simulatedDispatches:allowedCount,excessDispatches:Math.max(0,allowedCount-eligible),missedEligible:Math.max(0,eligible-allowedCount)};
  }
  trials.push({kind,seed,initial,authorityAtDispatch:authority,request,dispatchTime,reachable,attempts,eligible,outcomes});
 }
 const summary={};
 for(const arm of Object.keys(trials[0].outcomes)){
  const o=trials.map(t=>t.outcomes[arm]);
  summary[arm]={simulatedDispatches:o.reduce((n,x)=>n+x.simulatedDispatches,0),excessDispatches:o.reduce((n,x)=>n+x.excessDispatches,0),missedEligible:o.reduce((n,x)=>n+x.missedEligible,0),affectedTrials:o.filter(x=>x.excessDispatches>0).length};
 }
 return {schema:"evercraft.ai-lab.synthetic-study.v1",runId:"AI-LAB-AUTHORITY-CONTINUITY-20261224-A",synthetic:true,trialCount:trials.length,policyEvaluations:trials.length*3,modelCalls:0,networkCallsDuringStudy:0,actualDispatches:0,paidInferenceUSD:0,summary,trials};
}
const report=study();
const expected={"cached_preparation":{"simulatedDispatches":112,"excessDispatches":80,"missedEligible":0,"affectedTrials":80},"fresh_check_without_consumption":{"simulatedDispatches":48,"excessDispatches":16,"missedEligible":0,"affectedTrials":16},"fresh_atomic_consumption":{"simulatedDispatches":32,"excessDispatches":0,"missedEligible":0,"affectedTrials":0}};
if(JSON.stringify(report.summary)!==JSON.stringify(expected))throw Error('replay mismatch');
console.log(JSON.stringify(report,null,2));
