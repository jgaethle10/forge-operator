import assert from 'node:assert/strict';
import {assessContainmentEvidence,requiredContainmentControls} from './partner-containment-review.mjs';

const nowMs=1800000000000;
const digest=c=>'sha256:'+c.repeat(64);
const plan={platform:'windows',source_commit:'a'.repeat(40),plan_digest:digest('b'),
  scope_digest:digest('c'),expires_at_ms:nowMs+1000,
  limits:{cpu_millicores:250,memory_bytes:268435456,process_count:4,scratch_bytes:1048576}};
const evidence=Object.fromEntries(requiredContainmentControls.map(k=>[k,{
  outcome:'observed_pass',source_commit:plan.source_commit,plan_digest:plan.plan_digest,
  scope_digest:plan.scope_digest,platform:plan.platform,observer:'independent_supervisor',
  artifact_digest:digest('d'),observed_at_ms:nowMs-1,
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
  {observed_at_ms:nowMs-86400001}]){
  deny(plan,{...evidence,independent_descendant_termination:{...row,...patch}});
}
deny({...plan,expires_at_ms:nowMs},evidence);
deny({...plan,limits:{...plan.limits,memory_bytes:Infinity}},evidence);
deny({...plan,limits:{...plan.limits,scratch_bytes:0}},evidence);
deny(plan,Object.create(evidence));
deny(plan,{...evidence,unexpected:row});
assert.equal(assessContainmentEvidence().state,'HOLD');
console.log(JSON.stringify({ok:true,synthetic_only:true,controls:11,
  complete_packet_still_held_for_review:true,negative_cases:27,execution_authorized:false}));
