import assert from 'node:assert/strict';
import {assessContainmentEvidence,requiredContainmentControls,containmentPlanDigest} from './partner-containment-review.mjs';

const nowMs=1800000000000;
const digest=c=>'sha256:'+c.repeat(64);
const plan={platform:'windows',source_commit:'a'.repeat(40),plan_digest:digest('b'),
  scope_digest:digest('c'),challenge_digest:digest('e'),issued_at_ms:nowMs-1000,expires_at_ms:nowMs+1000,
  limits:{cpu_millicores:250,memory_bytes:268435456,process_count:4,scratch_bytes:1048576}};
plan.plan_digest=containmentPlanDigest(plan);
const readbacks={cpu_limit_readback:'cpu_millicores',memory_limit_readback:'memory_bytes',process_limit_readback:'process_count',scratch_quota_readback:'scratch_bytes'};
const evidence=Object.fromEntries(requiredContainmentControls.map(k=>[k,{
  outcome:'observed_pass',source_commit:plan.source_commit,plan_digest:plan.plan_digest,
  scope_digest:plan.scope_digest,challenge_digest:plan.challenge_digest,platform:plan.platform,observer:'independent_supervisor',
  artifact_digest:digest('d'),observed_at_ms:nowMs-1,
  ...(Object.hasOwn(readbacks,k)?{observed_limit:plan.limits[readbacks[k]]}:{}),
}]));
const check=(p=plan,e=evidence)=>assessContainmentEvidence({plan:p,evidence:e,nowMs});
const deny=(p,e)=>{const r=check(p,e);assert.equal(r.state,'HOLD');assert.equal(r.execution_authorized,false);};
const good=check();
assert.equal(good.state,'CONSISTENT_PACKET_REVIEW_REQUIRED');
assert.equal(good.controls_present,11);
for(const key of ['execution_authorized','partner_enrollment_authorized','external_evidence_authenticated','hardware_isolation_verified'])
  assert.equal(good[key],false);
for(const key of requiredContainmentControls){
  const missing={...evidence};delete missing[key];deny(plan,missing);
}
const row=evidence.independent_descendant_termination;
for(const patch of [{outcome:'unknown'},{outcome:'failed'},{observer:'worker_self_report'},
  {scope_digest:digest('e')},{source_commit:'f'.repeat(40)},{plan_digest:digest('f')},
  {platform:'linux'},{artifact_digest:'unverified'},{observed_at_ms:nowMs+1},
  {observed_at_ms:nowMs-86400001},{observed_at_ms:plan.issued_at_ms-1},{challenge_digest:digest('f')}]){
  deny(plan,{...evidence,independent_descendant_termination:{...row,...patch}});
}
deny({...plan,expires_at_ms:nowMs},evidence);
deny({...plan,limits:{...plan.limits,memory_bytes:Infinity}},evidence);
deny({...plan,limits:{...plan.limits,scratch_bytes:0}},evidence);
deny(plan,Object.create(evidence));
deny(plan,{...evidence,unexpected:row});
for(const [control,limit] of Object.entries(readbacks)){
  const r=evidence[control];
  for(const observed_limit of [plan.limits[limit]+1,plan.limits[limit]-1,Infinity,'250']){
    deny(plan,{...evidence,[control]:{...r,observed_limit}});
  }
  const missing={...r};delete missing.observed_limit;
  deny(plan,{...evidence,[control]:missing});
}
const tampered={...plan,limits:{...plan.limits,cpu_millicores:500}};
assert.equal(check(tampered).reason,'PLAN_DIGEST_MISMATCH');
const rehashed={...tampered,plan_digest:containmentPlanDigest(tampered)};
deny(rehashed,evidence);
assert.equal(containmentPlanDigest({...plan,limits:Object.fromEntries(Object.entries(plan.limits).reverse())}),plan.plan_digest);
for(const patch of [{issued_at_ms:nowMs+1},{issued_at_ms:nowMs-86400000},{challenge_digest:'invalid'}]){
  const changed={...plan,...patch};
  changed.plan_digest=containmentPlanDigest(changed);
  deny(changed,evidence);
}
const freshChallenge={...plan,challenge_digest:digest('f')};
freshChallenge.plan_digest=containmentPlanDigest(freshChallenge);
deny(freshChallenge,evidence);
const missingChallenge={...row};delete missingChallenge.challenge_digest;
deny(plan,{...evidence,independent_descendant_termination:missingChallenge});
assert.equal(assessContainmentEvidence().state,'HOLD');
console.log(JSON.stringify({ok:true,synthetic_only:true,controls:11,
  complete_packet_still_held_for_review:true,negative_cases:56,challenge_and_observation_window_bound:true,exact_numeric_readback_required:true,plan_digest_bound:true,execution_authorized:false}));
