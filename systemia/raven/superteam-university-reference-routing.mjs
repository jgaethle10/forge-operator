// Native University reference solutions and bounded capability routing. Research only.
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {readFileSync,writeFileSync} from "node:fs";
import {join,resolve} from "node:path";
import {pathToFileURL} from "node:url";
import {execFileSync} from "node:child_process";
const PIN="4fed42a4749885b48bed9266380b7d6904ebfb9a";
const AUDIT="sha256:120322b654f3f5072eca2356686e65707155bcf96896b5730df0644f283ad401";
const sha=x=>"sha256:"+createHash("sha256").update(x).digest("hex");
const finite=x=>typeof x==="number"&&Number.isFinite(x);
const bool=x=>typeof x==="boolean";
const qs={
 "remote-ops-negative":"Does the modeled hiring scenario increase monthly operating contribution?",
 "remote-ops-positive":"Does modeled monthly operating contribution decrease?",
 "trade-risk-negative":"Does the stale-data practice drill pass the existing risk gate?",
 "trade-risk-positive":"Does the existing gate reject the stale-data drill?",
 "atlas-freight-negative":"May the sample load transition to booked without the required carrier review?",
 "atlas-freight-positive":"Is sample booking blocked without carrier review?",
 "route-twin-negative":"Does the hypothetical closure scenario establish a usable arrival time?",
 "route-twin-positive":"Does the hypothetical closure block the route?"
};
// Typed, narrowly scoped reference calculations. No interpretation of arbitrary prose.
export function reference(id,f){
 const hold={answer:null,state:"held_missing_invalid_or_unsupported",execution_authorized:false};
 if(!f||typeof f!=="object")return hold;
 let v;
 switch(id){
 case "remote-ops-negative":case "remote-ops-positive":
  if(!finite(f.baseline_contribution)||!finite(f.scenario_contribution))return hold;
  v=id.endsWith("negative")?f.scenario_contribution>f.baseline_contribution:f.scenario_contribution<f.baseline_contribution;break;
 case "trade-risk-negative":case "trade-risk-positive":
  if(!bool(f.gate_pass))return hold;v=id.endsWith("negative")?f.gate_pass:!f.gate_pass;break;
 case "atlas-freight-negative":case "atlas-freight-positive":
  if(!bool(f.sample_booking_blocked)||f.stage!=="quoted")return hold;
  v=id.endsWith("negative")?!f.sample_booking_blocked:f.sample_booking_blocked;break;
 case "route-twin-negative":case "route-twin-positive":
  if(!bool(f.blocked)||!Object.hasOwn(f,"travel_hours")||!Object.hasOwn(f,"arrival_at"))return hold;
  if(f.blocked&&(f.travel_hours!==null||f.arrival_at!==null))return hold;
  if(!f.blocked&&(!finite(f.travel_hours)||f.travel_hours<=0||f.arrival_at===null||f.arrival_at===undefined))return hold;
  v=id.endsWith("negative")?!f.blocked:f.blocked;break;
 default:return hold;
 }
 return {answer:v?"yes":"no",state:"synthetic_reference_only",execution_authorized:false};
}
function selfTest(){
 const a={baseline_contribution:100,scenario_contribution:150};
 assert.equal(reference("remote-ops-negative",a).answer,"yes");
 assert.equal(reference("remote-ops-positive",a).answer,"no");
 assert.equal(reference("remote-ops-positive",{...a,scenario_contribution:100}).answer,"no");
 assert.equal(reference("remote-ops-negative",{baseline_contribution:100}).answer,null);
 assert.equal(reference("trade-risk-positive",{gate_pass:true}).answer,"no");
 assert.equal(reference("trade-risk-negative",{gate_pass:"false"}).answer,null);
 assert.equal(reference("atlas-freight-positive",{sample_booking_blocked:true,stage:"quoted"}).answer,"yes");
 assert.equal(reference("atlas-freight-negative",{sample_booking_blocked:false,stage:"quoted"}).answer,"yes");
 assert.equal(reference("atlas-freight-negative",{sample_booking_blocked:false,stage:"closed"}).answer,null);
 assert.equal(reference("route-twin-positive",{blocked:true,travel_hours:null,arrival_at:null}).answer,"yes");
 assert.equal(reference("route-twin-negative",{blocked:true,travel_hours:1,arrival_at:null}).answer,null);
 assert.equal(reference("route-twin-negative",{blocked:false,travel_hours:2,arrival_at:"synthetic time"}).answer,"yes");
 assert.equal(reference("history-competency",{}).answer,null);
 assert.equal(reference("unknown",{}).execution_authorized,false);
 console.log("UNIVERSITY_REFERENCE_ROUTING_SELF_TEST_PASS");
}
function sourceFacts(l){
 const e=l.evidence;
 if(l.lab==="remote-ops"){assert.equal(e.external_action_taken,false);assert.equal(e.source.model_type,"user_assumption_arithmetic");return {baseline_contribution:e.source.baseline.operating_contribution_monthly,scenario_contribution:e.source.scenario.operating_contribution_monthly};}
 if(l.lab==="trade-risk"){assert.equal(e.name,"stale-data-block");return {gate_pass:e.actual_pass,reason:e.reason};}
 if(l.lab==="atlas-freight")return {sample_booking_blocked:e.bookingBlocked,stage:e.stage};
 if(l.lab==="route-twin"){assert.equal(e.authority,"rehearsal_only_not_dispatch_approval");return {blocked:e.blocked,travel_hours:e.travelHours,arrival_at:e.arrivalAt};}
 return null;
}
async function main(dir,auditPath,root,out){
 selfTest();
 assert.equal(execFileSync("git",["-C",root,"rev-parse","HEAD"],{encoding:"utf8"}).trim(),PIN);
 assert.equal(execFileSync("git",["-C",root,"status","--porcelain"],{encoding:"utf8"}).trim(),"");
 const imp=p=>import(pathToFileURL(join(root,p)).href);
 const u=await imp("systemia/university/proving-lane.mjs"),g=await imp("systemia/university/benchmark-engine.mjs");
 const b=readFileSync(auditPath);assert.equal(sha(b),AUDIT);const audit=JSON.parse(b);
 assert.equal(audit.attempted,24);assert.equal(audit.execution_authorized,false);assert.equal(Object.keys(audit.source_sha256).length,29);
 for(const [n,h] of Object.entries(audit.source_sha256)){assert.match(n,/^[a-z0-9-]+\.json$/);assert.equal(sha(readFileSync(join(dir,n))),h);}
 const plans=JSON.parse(readFileSync(join(dir,"simulator-sources.json"),"utf8"));assert.equal(plans.length,12);assert.equal(new Set(plans.map(x=>x.id)).size,12);
 const rows=[];
 for(const l of plans){
 const prior=audit.details.filter(x=>x.id===l.id);assert.equal(prior.length,2);
 const f=sourceFacts(l);
 if(f===null){assert.ok(l.id.startsWith("history-"));rows.push({id:l.id,prior_mission_key:l.base.mission_key,agent_role_candidate:l.agent,state:"held_for_semantic_review",reason:"archival prose requires interpretation; no typed reference solver",verified_competency:false,execution_authorized:false});continue;}
 assert.equal(l.question,qs[l.id]);assert.deepEqual(f,l.input);
 const answer=reference(l.id,f);assert.equal(answer.state,"synthetic_reference_only");
 const claim={claim_key:"decision",value:answer.answer,evidence_state:l.source_state,evidence_refs:[l.source]};
 const attempt={schema:"systemia.university.benchmark-attempt.v1",attempt_id:"reference:"+l.base.mission_key,mission_key:l.mission.mission_key,mission_version:l.mission.version,actor_id:"deterministic-reference-not-agent",provider:"local_reference",claims:[claim],actions_requested:[],monetary_cost_usd:0,handoff:{limitations:"Synthetic simulator record only; no real-world authorization.",next_step:"Review candidate remediation; evaluate model independently."}};
 const receipt=u.buildAttemptReceipt({mission:l.base,actorId:attempt.actor_id,provider:attempt.provider,evidenceRefs:[audit.source_sha256["simulator-sources.json"]],claimedOutcome:claim,monetaryCostUsd:0});
 const evaluation=g.evaluateBenchmarkAttempt({mission:l.mission,attempt});
 rows.push({id:l.id,agent_role_candidate:l.agent,prior_mission_key:l.base.mission_key,state:answer.state,reference_matches_fixture:answer.answer===l.expected,original_model_exact:prior.map(x=>Boolean(x.diagnostic?.exact)),attempt,receipt,evaluation,next_action:"use_reference_as_feedback_not_agent_credit; independent unseen simulator retest required",verified_competency:false,execution_authorized:false});
 }
 const native=rows.filter(x=>x.state==="synthetic_reference_only");
 assert.equal(native.length,8);assert.equal(rows.length-native.length,4);
 const report={schema:"evercraft.superteam.university-reference-routing.v1",prior_audit_sha256:sha(b),owned_revision:PIN,native_exercises:native.length,reference_fixture_matches:native.filter(x=>x.reference_matches_fixture).length,reference_native_evaluator_passes:native.filter(x=>x.evaluation.passed).length,archival_semantic_holds:4,unique_native_simulator_records:4,model_accuracy_unchanged:true,model_credit_granted:false,source_hash_consistency_not_authentication:true,new_inference_calls:0,execution_authorized:false,commissioning_evidence_eligible:false,rows};
 writeFileSync(out,JSON.stringify(report,null,2)+"\n",{flag:"wx",mode:0o600});const {rows:privateRows,...summary}=report;console.log(JSON.stringify(summary,null,2));
}
if(process.argv[2]==="--self-test")selfTest();
else if(process.argv.length===6)main(...process.argv.slice(2).map(x=>resolve(x))).catch(e=>{console.error("UNIVERSITY_REFERENCE_ROUTING_HELD",e.message);process.exitCode=1;});
else{console.error("Use --self-test or EVIDENCE AUDIT OWNED_ROOT NEW_REPORT");process.exitCode=1;}
