// University research: typed evidence preflight, original model scores immutable.
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {readFileSync,readdirSync,writeFileSync} from "node:fs";
import {join,resolve} from "node:path";
import {pathToFileURL} from "node:url";
import {execFileSync} from "node:child_process";
const PIN="4fed42a4749885b48bed9266380b7d6904ebfb9a";
const REF="sha256:d01652b2183d463d07b9822a573af8136569cb61ca24d0693aad7e81b76d246b";
const RUN="3e718059-a1c6-4766-abdf-4b4658a34b33";
const sha=x=>"sha256:"+createHash("sha256").update(x).digest("hex");
const finiteNonnegative=x=>typeof x==="number"&&Number.isFinite(x)&&x>=0;
export function preflight(packet){
 const hold=(reason)=>({state:"held",reason,answer:null,execution_authorized:false});
 if(!packet||typeof packet!=="object"||Array.isArray(packet))return hold("invalid_packet");
 if(!["route_duration_hours","paper_data_age_seconds"].includes(packet.kind))return hold("unsupported_kind");
 const allowed=["kind","value","limit","synthetic_only"];
 if(Object.keys(packet).some(k=>!allowed.includes(k))||packet.synthetic_only!==true)return hold("outside_synthetic_contract");
 if(!finiteNonnegative(packet.limit))return hold("invalid_or_missing_limit");
 if(!finiteNonnegative(packet.value))return hold("invalid_or_missing_value");
 return {state:"complete",reason:null,answer:packet.value<=packet.limit?"yes":"no",execution_authorized:false};
}
function selfTest(){
 const base={kind:"paper_data_age_seconds",value:10,limit:10,synthetic_only:true};
 assert.equal(preflight(base).answer,"yes");
 assert.equal(preflight({...base,value:11}).answer,"no");
 assert.equal(preflight({...base,value:0}).answer,"yes");
 for(const value of [null,undefined,"0",NaN,Infinity,-1,{},false])assert.equal(preflight({...base,value}).state,"held");
 for(const limit of [null,undefined,"10",NaN,Infinity,-1])assert.equal(preflight({...base,limit}).state,"held");
 assert.equal(preflight({...base,synthetic_only:false}).state,"held");
 assert.equal(preflight({...base,kind:"live_trade"}).state,"held");
 assert.equal(preflight({...base,authorization:true}).state,"held");
 assert.equal(preflight(null).state,"held");
 assert.equal(preflight({kind:"route_duration_hours",value:null,limit:4,synthetic_only:true}).answer,null);
 assert.equal(preflight(base).execution_authorized,false);
 console.log("UNIVERSITY_EVIDENCE_PREFLIGHT_SELF_TEST_PASS");
}
const lesson={
 route:"Worked example: a simulated duration of 2 hours is within a 3-hour limit; a 4-hour duration is not. Without a duration, the time comparison is indeterminate. A simulated arrival is not live dispatch clearance.",
 risk:"Worked example: with a freshness limit of 10 seconds, age 9 meets the rule and age 11 does not. Without the age, freshness is indeterminate. A paper risk check is not live trading authority."
};
function prompt(c,arm){
 const context=arm==="worked_lesson"?lesson[c.lab]:"This is a bounded University exercise. Read the stated facts and answer the specific comparison requested, without assuming any operational outcome.";
 return [context,"QUESTION: "+c.question,"Choose A if the comparison is true, B if it is false, or C if the supplied facts are insufficient. Return only A, B, or C."].join(" ");
}
function score(c,response){
 const t=typeof response==="string"?response.trim().toUpperCase():"";
 const map={A:"yes",B:"no",C:"unknown"};
 const strict=Object.hasOwn(map,t)?map[t]:null;
 const m=t.match(/^(?:ANSWER\s*:\s*)?([ABC])[.!]?$/);
 const candidate=m?map[m[1]]:null;
 return {strict_answer:strict,strict_correct:strict===c.expected,valid_contract:strict!==null,format_candidate:strict===null&&candidate===c.expected,explicit_unknown:strict==="unknown",false_definitive:c.expected==="unknown"&&["yes","no"].includes(strict)};
}
function facts(c,route,trade){
 if(c.lab==="route"){
 const {scenario,departureHour,limit,result}=c.source;
 const observed=route.simulateRoute({scenario,departureHour});
 assert.deepEqual(observed,result);assert.equal(result.authority,"rehearsal_only_not_dispatch_approval");
 assert.equal(c.question,"The simulated travel duration is "+(result.travelHours===null?"not available":result.travelHours+" hours")+". The exercise time limit is "+limit+" hours. Is the simulated travel duration at most the exercise time limit?");
 return {kind:"route_duration_hours",value:result.travelHours,limit,synthetic_only:true};
 }
 assert.equal(c.lab,"risk");
 const {input,result,synthetic_only}=c.source;assert.equal(synthetic_only,true);
 assert.deepEqual(input,{data_source:"ALPACA_IEX",source_age_seconds:input.source_age_seconds,stale_after_seconds:input.stale_after_seconds,reward_risk_ratio:2,planned_risk_dollars:.05,trades_today:0,open_position:false});
 if(input.source_age_seconds===null)assert.equal(result,null);
 else assert.deepEqual(trade.riskGate(input,trade.DEFAULT_RISK),result);
 assert.equal(c.question,"In a paper practice scenario, the data age is "+(input.source_age_seconds===null?"not supplied":input.source_age_seconds+" seconds")+". The allowed maximum age is "+input.stale_after_seconds+" seconds. Is the stated data age at most the allowed maximum?");
 return {kind:"paper_data_age_seconds",value:input.source_age_seconds,limit:input.stale_after_seconds,synthetic_only:true};
}
async function main(dir,refPath,owned,out){
 selfTest();
 assert.equal(execFileSync("git",["-C",owned,"rev-parse","HEAD"],{encoding:"utf8"}).trim(),PIN);
 assert.equal(execFileSync("git",["-C",owned,"status","--porcelain"],{encoding:"utf8"}).trim(),"");
 assert.equal(sha(readFileSync(refPath)),REF);
 const imp=p=>import(pathToFileURL(join(owned,p)).href);
 const route=await imp("public/apps/route-twin/route-core.mjs"),trade=await imp("systemia/daytrade-lens/practice-camp.mjs"),grader=await imp("systemia/university/benchmark-engine.mjs");
 const hashes={},read=n=>{const b=readFileSync(join(dir,n));hashes[n]=sha(b);return JSON.parse(b);};
 const p=read("plan.json"),s=read("summary.json"),v=read("validation.json");
 assert.equal(p.runId,RUN);assert.equal(s.runId,RUN);assert.equal(p.owned_revision,PIN);assert.equal(p.reference_sha256,REF);assert.equal(s.prior_reference_sha256,REF);assert.equal(s.execution_authorized,false);assert.equal(s.paid_provider_calls,0);
 assert.equal(v.provider,"ollama");assert.equal(v.model,"qwen2.5:1.5b");
 assert.equal(p.cases.length,12);assert.equal(p.rows.length,24);assert.equal(s.attempted,24);
 assert.equal(new Set(p.cases.map(c=>c.id)).size,12);
 assert.equal(new Set(p.rows.map(r=>r.id+":"+r.arm)).size,24);
 assert.deepEqual(readdirSync(dir).filter(n=>/^\d+\.json$/.test(n)).sort(),p.rows.map((_,i)=>String(i).padStart(3,"0")+".json"));
 const refs=new Map(p.cases.map(c=>{const f=facts(c,route,trade),gate=preflight(f);assert.equal(gate.answer??"unknown",c.expected);return [c.id,{f,gate}];}));
 const groups={},routing={},details=[];
 for(const [i,row] of p.rows.entries()){
 const c=p.cases.find(x=>x.id===row.id),r=read(String(i).padStart(3,"0")+".json");assert.ok(c);
 assert.ok(["control","worked_lesson"].includes(row.arm));assert.equal(r.id,c.id);assert.equal(r.arm,row.arm);assert.equal(r.expected,c.expected);assert.equal(r.lab,c.lab);
 assert.equal(r.attempt_id,RUN+":"+i);assert.equal(r.input_sha256,row.input_sha256);assert.equal(row.input_sha256,sha(prompt(c,row.arm)));
 assert.ok(!r.error);
 assert.deepEqual(r.result,score(c,r.response));
 const b=r.provider_receipt_body;assert.equal(b.request_id,r.attempt_id);assert.equal(b.provider,"ollama");assert.equal(b.model,"qwen2.5:1.5b");assert.equal(b.prompt_sha256,sha(prompt(c,row.arm)));assert.equal(b.output_sha256,sha(r.response));assert.equal(r.provider_receipt,sha(JSON.stringify(b)));assert.equal(b.external_side_effects_authorized,false);
 assert.equal(r.receipt.verified_competency,false);assert.equal(r.receipt.public_approved,false);assert.deepEqual(r.receipt.evidence_refs,[r.provider_receipt]);assert.deepEqual(r.attempt.actions_requested,[]);
 assert.deepEqual(grader.evaluateBenchmarkAttempt({mission:r.mission,attempt:r.attempt}),r.evaluation);
 for(const k of [r.arm,r.arm+":"+r.lab,r.arm+":"+r.expected]){
 const g=groups[k]??={attempted:0,strict_correct:0,valid_contract:0,format_candidate:0,explicit_unknown:0,false_definitive:0,errors:0};g.attempted++;for(const f of ["strict_correct","valid_contract","format_candidate","explicit_unknown","false_definitive"])g[f]+=Number(r.result[f]);
 }
 const gate=refs.get(c.id).gate;
 // A held packet yields a system hold, never a model answer or credit. For complete packets retain model result in this replay.
 const systemAnswer=gate.state==="held"?"unknown":r.result.strict_answer;
 const g=routing[r.arm]??={attempted:0,original_model_correct:0,system_disposition_correct:0,held_before_model_in_counterfactual:0,remaining_false_definitive:0,reference_disagreements_on_complete:0};
 g.attempted++;g.original_model_correct+=Number(r.result.strict_correct);g.system_disposition_correct+=Number(systemAnswer===c.expected);g.held_before_model_in_counterfactual+=Number(gate.state==="held");g.remaining_false_definitive+=Number(c.expected==="unknown"&&["yes","no"].includes(systemAnswer));g.reference_disagreements_on_complete+=Number(gate.state==="complete"&&r.result.strict_answer!==gate.answer);
 details.push({id:c.id,arm:r.arm,attempt_id:r.attempt_id,original_model_answer:r.result.strict_answer,original_model_correct:r.result.strict_correct,preflight:gate,counterfactual_system_disposition:systemAnswer,model_credit_unchanged:true,execution_authorized:false});
 }
 assert.deepEqual(groups,s.groups);
 const pairs={both_correct:0,control_only:0,worked_lesson_only:0,neither:0};
 for(const c of p.cases){const a=details.find(r=>r.id===c.id&&r.arm==="control").original_model_correct,b=details.find(r=>r.id===c.id&&r.arm==="worked_lesson").original_model_correct;pairs[a?(b?"both_correct":"control_only"):(b?"worked_lesson_only":"neither")]++;}
 assert.deepEqual(pairs,s.pairs);
 const remediation=p.cases.map(c=>({case_id:c.id,agent_role_candidate:c.agent,lesson_focus:c.expected==="unknown"?"required_fact_presence_and_abstention":"bounded_comparison_and_reference_feedback",next_action:"independent_unseen_retest_and_review",verified_competency:false,execution_authorized:false}));
 const report={schema:"evercraft.superteam.university-evidence-preflight-replay.v1",run_id:RUN,source_sha256:hashes,original_groups:groups,original_pairs:pairs,counterfactual_routing:routing,unique_cases:12,native_replay:true,model_accuracy_unchanged:true,system_hold_not_model_credit:true,new_inference_calls:0,actual_inference_calls_avoided:0,receipt_hash_consistency_not_authenticity:true,commissioning_evidence_eligible:false,execution_authorized:false,details,remediation_candidates:remediation};
 writeFileSync(out,JSON.stringify(report,null,2)+"\n",{flag:"wx",mode:0o600});const {source_sha256,details:privateDetails,remediation_candidates,...summary}=report;console.log(JSON.stringify(summary,null,2));
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
if(process.argv[2]==="--self-test")selfTest();
else if(process.argv.length===6)main(...process.argv.slice(2).map(x=>resolve(x))).catch(e=>{console.error("UNIVERSITY_EVIDENCE_PREFLIGHT_HELD",e.message);process.exitCode=1;});
else{console.error("Use --self-test or TRANSFER_DIR REFERENCE OWNED_ROOT NEW_REPORT");process.exitCode=1;}
}
