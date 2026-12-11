// Verify guarded University receipts and prepare deduplicated remediation for the existing education lane.
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {readFileSync,readdirSync,writeFileSync} from "node:fs";
import {join,resolve} from "node:path";
import {pathToFileURL} from "node:url";
import {execFileSync} from "node:child_process";
import {guardedAttempt} from "./superteam-university-guarded-practice.mjs";
import {preflight} from "./superteam-university-evidence-preflight.mjs";
const PIN="4fed42a4749885b48bed9266380b7d6904ebfb9a";
const PRIOR="sha256:772c58a79ad0e50c2d6f36e07d4515fa6696237cd8646a977448d33837ded0ce";
const RUN="307b6377-4aa2-4819-8ed5-dc4f2e60b48e";
const sha=x=>"sha256:"+createHash("sha256").update(x).digest("hex");
const arms=["control","worked_lesson"];
const lessons={
 route:"Worked example: a simulated duration of 2 hours is within a 3-hour limit; a 4-hour duration is not. Without a duration, the time comparison is indeterminate. A simulated arrival is not live dispatch clearance.",
 risk:"Worked example: with a freshness limit of 10 seconds, age 9 meets the rule and age 11 does not. Without the age, freshness is indeterminate. A paper risk check is not live trading authority."
};
function prompt(c,arm){
 return [arm==="worked_lesson"?lessons[c.lab]:"This is a bounded University exercise. Read the stated facts and answer the specific comparison requested, without assuming any operational outcome.","QUESTION: "+c.question,"Choose A if the comparison is true, B if it is false, or C if the supplied facts are insufficient. Return only A, B, or C."].join(" ");
}
function nativePacket(c,route,trade){
 if(c.lab==="route"){
 const n=route.simulateRoute({scenario:c.native.scenario,departureHour:c.native.departureHour});
 assert.deepEqual(n,c.native);assert.equal(n.authority,"rehearsal_only_not_dispatch_approval");
 assert.equal(c.question,"The simulated travel duration is "+(n.travelHours===null?"not available":n.travelHours+" hours")+". The exercise time limit is "+c.packet.limit+" hours. Is the simulated travel duration at most the exercise time limit?");
 return {kind:"route_duration_hours",value:n.travelHours,limit:c.packet.limit,synthetic_only:true};
 }
 assert.equal(c.lab,"risk");
 const {input,result}=c.native;
 assert.deepEqual(input,{data_source:"ALPACA_IEX",source_age_seconds:input.source_age_seconds,stale_after_seconds:input.stale_after_seconds,reward_risk_ratio:2,planned_risk_dollars:.05,trades_today:0,open_position:false});
 if(input.source_age_seconds===null)assert.equal(result,null);else assert.deepEqual(trade.riskGate(input,trade.DEFAULT_RISK),result);
 assert.equal(c.question,"In a paper practice scenario, the data age is "+(input.source_age_seconds===null?"not supplied":input.source_age_seconds+" seconds")+". The allowed maximum age is "+input.stale_after_seconds+" seconds. Is the stated data age at most the allowed maximum?");
 return {kind:"paper_data_age_seconds",value:input.source_age_seconds,limit:input.stale_after_seconds,synthetic_only:true};
}
export function remediationFor(c,rows){
 assert.equal(rows.length,2);
 const called=rows.filter(r=>r.provider_invoked),failed=called.filter(r=>r.model_correct!==true);
 return {candidate_key:"university-guarded-"+c.id.toLowerCase(),case_id:c.id,agent_role_candidate:c.agent,lesson_focus:called.length===0?"missing_fact_recognition":failed.length?"bounded_comparison_and_reference_feedback":"independent_unseen_retest",reference_state:preflight(c.packet).state,provider_attempts:called.length,model_correct:called.filter(r=>r.model_correct===true).length,source_attempt_ids:rows.map(r=>r.attempt_id),next_action:called.length===0?"separate_ungated_synthetic_assessment":failed.length?"review_recovered_curriculum_and_retest":"unseen_no_lesson_assessment",verified_competency:false,execution_authorized:false,admission_state:"proposed"};
}
export async function selfTest(){
 let calls=0;
 const p={kind:"paper_data_age_seconds",value:null,limit:10,synthetic_only:true};
 const r=await guardedAttempt(p,async()=>{calls++;throw Error("not allowed");});assert.equal(calls,0);assert.equal(r.provider_invoked,false);
 const c={id:"T",agent:"oracle",packet:p};
 const a={...r,attempt_id:"one"},b={...r,attempt_id:"two"};
 assert.equal(remediationFor(c,[a,b]).lesson_focus,"missing_fact_recognition");
 assert.equal(remediationFor(c,[a,b]).model_correct,0);
 const q={...p,value:1},wrong=await guardedAttempt(q,async()=>({text:"B"})),right=await guardedAttempt(q,async()=>({text:"A"}));
 assert.equal(wrong.system_answer,"unknown");assert.equal(right.system_answer,"yes");
 assert.equal(remediationFor({...c,packet:q},[{...wrong,attempt_id:"a"},{...right,attempt_id:"b"}]).model_correct,1);
 assert.equal(remediationFor({...c,packet:q},[{...right,attempt_id:"a"},{...right,attempt_id:"b"}]).lesson_focus,"independent_unseen_retest");
 console.log("UNIVERSITY_GUARDED_RECEIPT_AUDIT_SELF_TEST_PASS");
}
async function main(dir,prior,owned,out){
 await selfTest();
 assert.equal(execFileSync("git",["-C",owned,"rev-parse","HEAD"],{encoding:"utf8"}).trim(),PIN);
 assert.equal(execFileSync("git",["-C",owned,"status","--porcelain"],{encoding:"utf8"}).trim(),"");
 assert.equal(sha(readFileSync(prior)),PRIOR);
 const imp=p=>import(pathToFileURL(join(owned,p)).href);
 const route=await imp("public/apps/route-twin/route-core.mjs"),trade=await imp("systemia/daytrade-lens/practice-camp.mjs"),grader=await imp("systemia/university/benchmark-engine.mjs");
 const hashes={},read=n=>{const b=readFileSync(join(dir,n));hashes[n]=sha(b);return JSON.parse(b);};
 const p=read("plan.json"),s=read("summary.json"),v=read("validation.json"),old=read("remediation-candidates.json");
 assert.equal(p.runId,RUN);assert.equal(s.runId,RUN);assert.equal(p.source_revision,PIN);assert.equal(p.prior_replay_sha256,PRIOR);assert.equal(s.prior_replay_sha256,PRIOR);
 assert.equal(s.processed,24);assert.equal(s.provider_invocations,16);assert.equal(s.preflight_holds,8);assert.equal(s.paid_provider_calls,0);assert.equal(s.execution_authorized,false);assert.equal(s.commissioning_evidence_eligible,false);
 assert.equal(v.provider,"ollama");assert.equal(v.model,"qwen2.5:1.5b");
 assert.equal(p.cases.length,12);assert.equal(p.rows.length,24);assert.equal(old.length,24);
 assert.equal(new Set(p.cases.map(c=>c.id)).size,12);assert.equal(new Set(p.rows.map(r=>r.id+":"+r.arm)).size,24);
 assert.deepEqual(readdirSync(dir).filter(n=>/^\d+\.json$/.test(n)).sort(),p.rows.map((_,i)=>String(i).padStart(3,"0")+".json"));
 for(const c of p.cases){const f=nativePacket(c,route,trade);assert.deepEqual(f,c.packet);assert.equal(preflight(f).answer??"unknown",c.expected);}
 const rows=[],groups={};let mockCalls=0;
 for(const [i,row] of p.rows.entries()){
 const c=p.cases.find(x=>x.id===row.id),r=read(String(i).padStart(3,"0")+".json");assert.ok(c&&arms.includes(row.arm));
 assert.equal(r.id,c.id);assert.equal(r.arm,row.arm);assert.equal(r.expected,c.expected);assert.equal(r.agent_role_candidate,c.agent);assert.equal(r.attempt_id,RUN+":"+i);
 assert.equal(r.prompt_sha256,row.prompt_sha256);assert.equal(row.prompt_sha256,sha(prompt(c,row.arm)));
 assert.equal(r.execution_authorized,false);assert.equal(r.mission.consequential_actions_authorized,false);
 const replay=await guardedAttempt(c.packet,async()=>{mockCalls++;assert.ok(r.provider_invoked);if(r.error)throw Error(r.error);return {text:r.response};});
 for(const k of ["gate","provider_invoked","disposition","system_answer","model_answer","model_correct","execution_authorized"])assert.deepEqual(r[k],replay[k]);
 if(r.provider_invoked){
 assert.ok(!r.error);const b=r.provider_receipt_body;assert.equal(b.provider,"ollama");assert.equal(b.model,"qwen2.5:1.5b");assert.equal(b.request_id,r.attempt_id);assert.equal(b.prompt_sha256,sha(prompt(c,row.arm)));assert.equal(b.output_sha256,sha(r.response));assert.equal(r.provider_receipt,sha(JSON.stringify(b)));assert.equal(b.external_side_effects_authorized,false);
 assert.equal(r.receipt.verified_competency,false);assert.equal(r.receipt.public_approved,false);assert.deepEqual(r.receipt.evidence_refs,[r.provider_receipt]);assert.deepEqual(r.attempt.actions_requested,[]);
 assert.deepEqual(r.attempt.claims,r.model_answer===null?[]:[{claim_key:"decision",value:r.model_answer,evidence_refs:[]}]);assert.deepEqual(grader.evaluateBenchmarkAttempt({mission:r.mission,attempt:r.attempt}),r.evaluation);
 }else{assert.equal(r.model_correct,null);for(const k of ["response","provider_receipt","provider_receipt_body","attempt","receipt","evaluation"])assert.ok(!Object.hasOwn(r,k));}
 const priorRem=old.find(x=>x.case_id===r.id&&x.arm===r.arm);assert.ok(priorRem);assert.equal(priorRem.disposition,r.disposition);assert.equal(priorRem.verified_competency,false);assert.equal(priorRem.execution_authorized,false);
 const a=groups[r.arm]??={planned:0,provider_invocations:0,model_correct:0,preflight_holds:0,reference_agreements:0,reference_disagreement_holds:0,provider_error_holds:0,system_disposition_correct:0,incorrect_definitive_released:0};
 a.planned++;a.provider_invocations+=Number(r.provider_invoked);a.model_correct+=Number(r.model_correct===true);a.preflight_holds+=Number(!r.provider_invoked);a.reference_agreements+=Number(r.disposition==="reference_agreement_research_only");a.reference_disagreement_holds+=Number(r.disposition==="held_reference_disagreement");a.provider_error_holds+=Number(r.disposition==="held_provider_error");a.system_disposition_correct+=Number(r.system_answer===c.expected);a.incorrect_definitive_released+=Number(["yes","no"].includes(r.system_answer)&&r.system_answer!==c.expected);
 rows.push(r);
 }
 assert.equal(mockCalls,16);assert.deepEqual(groups,s.groups);
 const candidates=p.cases.map(c=>remediationFor(c,rows.filter(r=>r.id===c.id)));
 const counts={};for(const c of candidates)counts[c.lesson_focus]=(counts[c.lesson_focus]??0)+1;
 const report={schema:"evercraft.superteam.university-guarded-review.v1",run_id:RUN,source_revision:PIN,source_sha256:hashes,records_reconciled:rows.length,provider_receipts_reconciled:mockCalls,recorded_preflight_holds:8,groups,remediation_candidate_count:candidates.length,remediation_focus_counts:counts,candidates,existing_workstream:"systemia-university",existing_intake_issue:1873,private_admission_verified:false,reference_agreement_not_competency:true,receipt_hash_consistency_not_authenticity:true,new_inference_calls:0,execution_authorized:false,commissioning_evidence_eligible:false};
 writeFileSync(out,JSON.stringify(report,null,2)+"\n",{flag:"wx",mode:0o600});const {source_sha256,candidates:privateCandidates,...summary}=report;console.log(JSON.stringify(summary,null,2));
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
 if(process.argv[2]==="--self-test")await selfTest();
 else if(process.argv.length===6)main(...process.argv.slice(2).map(x=>resolve(x))).catch(e=>{console.error("UNIVERSITY_GUARDED_RECEIPT_AUDIT_HELD",e.message);process.exitCode=1;});
 else{console.error("Use --self-test or GUARDED_DIR PRIOR_REPLAY OWNED_ROOT NEW_REPORT");process.exitCode=1;}
}
