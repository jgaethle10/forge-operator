// Existing Kaidance source-proof lane: no provider calls, no runtime activation.
import test from "node:test";
import assert from "node:assert/strict";
import {guardedAttempt} from "../systemia/raven/superteam-university-guarded-practice.mjs";
import {preflight} from "../systemia/raven/superteam-university-evidence-preflight.mjs";
import {remediationFor} from "../systemia/raven/superteam-university-guarded-review.mjs";
const packet={kind:"paper_data_age_seconds",value:5,limit:10,synthetic_only:true};
test("typed missing evidence prevents invocation and earns no model credit",async()=>{
 let calls=0;
 for(const value of [null,undefined,"5",NaN,-1]){
  const r=await guardedAttempt({...packet,value},async()=>{calls++;return {text:"A"};});
  assert.equal(r.provider_invoked,false);assert.equal(r.model_correct,null);assert.equal(r.system_answer,"unknown");assert.equal(r.execution_authorized,false);
 }
 assert.equal(calls,0);
});
test("reference disagreements and provider failures hold without replacement",async()=>{
 for(const response of ["B","C","A.","not a valid answer"]){
  const r=await guardedAttempt(packet,async()=>({text:response}));
  assert.equal(r.disposition,"held_reference_disagreement");assert.equal(r.system_answer,"unknown");assert.equal(r.execution_authorized,false);
 }
 const error=await guardedAttempt(packet,async()=>{throw Error("fixture");});
 assert.equal(error.disposition,"held_provider_error");
 const good=await guardedAttempt(packet,async()=>({text:"A"}));
 assert.equal(good.disposition,"reference_agreement_research_only");assert.equal(good.model_correct,true);assert.equal(good.execution_authorized,false);
});
test("explicit synthetic scope and comparison boundaries are enforced",()=>{
 assert.equal(preflight({...packet,value:10}).answer,"yes");assert.equal(preflight({...packet,value:11}).answer,"no");
 for(const p of [{...packet,synthetic_only:false},{...packet,kind:"live_trade"},{...packet,authority:true},{...packet,limit:null}])assert.equal(preflight(p).state,"held");
});
test("paired practice produces one proposed remediation without graduation",async()=>{
 const c={id:"T",agent:"oracle",packet};
 const rows=[{...await guardedAttempt(packet,async()=>({text:"A"})),attempt_id:"one"},{...await guardedAttempt(packet,async()=>({text:"B"})),attempt_id:"two"}];
 const r=remediationFor(c,rows);assert.equal(r.provider_attempts,2);assert.equal(r.model_correct,1);assert.equal(r.lesson_focus,"bounded_comparison_and_reference_feedback");assert.equal(r.admission_state,"proposed");assert.equal(r.verified_competency,false);assert.equal(r.execution_authorized,false);
});
