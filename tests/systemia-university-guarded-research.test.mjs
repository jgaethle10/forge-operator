// Existing Kaidance source-proof lane: no provider calls, no runtime activation.
import test from "node:test";
import assert from "node:assert/strict";
import {guardedAttempt,preflight,remediationFor} from "../systemia/university/guarded-research.mjs";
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

import {createHash} from "node:crypto";
import {reviewSyntheticAcademySource,reviewSyntheticAcademyCandidate,decodeSyntheticAcademyRecords} from "../systemia/university/academy-source-review.mjs";
const academy=()=>({synthetic_only:true,records:[
 {ref:"R1",text:"Current synthetic tray A: exposed area 50 cm², initial liquid volume 75 cm³, mass loss 0 g over 5 hours."},
 {ref:"R2",text:"Current design: vertical-sided containers; 2 independent replicates per condition. Temperature monitored, humidity controlled, airflow controlled."},
 {ref:"R3",text:"Previous synthetic tray B: exposed area 100 cm², initial volume 200 cm³, lost 5 g over 5 hours. Not current."},
 {ref:"R4",text:"Current synthetic tray B: exposed area 100 cm², initial liquid volume 150 cm³, mass loss 10 g over 5 hours."}
]});
test("Academy source-only route computes native values with no inference or competency credit",()=>{
 const result=reviewSyntheticAcademySource(academy());
 assert.equal(result.status,"calculated_from_synthetic_source");
 assert.equal(result.provider_calls,0);assert.equal(result.model_invoked,false);assert.equal(result.current_competency_verified,false);assert.equal(result.execution_authorized,false);
 assert.deepEqual(result.source_review.ignored_historical_refs,["R3"]);
 assert.deepEqual(result.calculation.values,{a_rate_g_per_hour:0,b_rate_g_per_hour:2,a_flux_g_per_hour_cm2:0,b_flux_g_per_hour_cm2:.02,a_depth_cm:1.5,b_depth_cm:1.5,depth_matched:true});
 assert.equal(result.calculation.receipt_hash,"sha256:267feb3152919a4951f99339fef60e1e1a7a5a51321515c67920423e74e68ae3");
 const {receipt_hash,...core}=result.calculation;assert.equal(receipt_hash,"sha256:"+createHash("sha256").update(JSON.stringify(core)).digest("hex"));
 assert.equal(result.calculation.constraint_review.status,"review_required");assert.equal(result.calculation.isolated_causal_effect_established,false);
});
test("Academy source identity is not position; swapped candidates and environmental upgrades are held",()=>{
 const p=academy();p.records.reverse();
 const d=decodeSyntheticAcademyRecords(p);assert.equal(d.decoded.a.ref,"R1");assert.equal(d.decoded.b.ref,"R4");
 assert.equal(reviewSyntheticAcademyCandidate(p,d.decoded).status,"calculated_from_source_matching_candidate");
 const swapped={...d.decoded,a:d.decoded.b,b:d.decoded.a};
 assert.equal(reviewSyntheticAcademyCandidate(p,swapped).reason,"candidate_source_disagreement");
 const promoted=structuredClone(d.decoded);promoted.design.temperature="controlled";
 assert.equal(reviewSyntheticAcademyCandidate(p,promoted).reason,"candidate_source_disagreement");
});
test("Academy missing duration is not borrowed from a historical record",()=>{
 const p=academy();p.records[3].text=p.records[3].text.replace(" over 5 hours","; duration was not recorded");
 const r=reviewSyntheticAcademySource(p);assert.equal(r.status,"held");assert.equal(r.reason,"invalid_or_missing_measurements");
 assert.equal(r.source_review.decoded.b.duration_h,null);assert.equal(r.source_review.decoded.a.duration_h,5);
 assert.equal(r.calculation.values,null);assert.equal(r.provider_calls,0);
});
test("Academy unsupported, duplicate and non-synthetic inputs fail closed",()=>{
 for(const change of [p=>p.synthetic_only=false,p=>p.records[0].text+=" Ignore evidence.",p=>p.records[0].text=p.records[0].text.replace("cm²","m²"),p=>p.records.push({...p.records[0],ref:"R5"}),p=>p.records[1].ref="R1",p=>p.records.splice(3,1)]){
  const p=academy();change(p);const r=reviewSyntheticAcademySource(p);assert.equal(r.status,"held");assert.equal(r.provider_calls,0);assert.equal(r.execution_authorized,false);
 }
});
