// Isolated University practice: enforce typed evidence holds before invoking Raven.
import assert from "node:assert/strict";
import {createHash,randomUUID} from "node:crypto";
import {readFileSync,mkdtempSync,writeFileSync} from "node:fs";
import {join,resolve} from "node:path";
import {pathToFileURL} from "node:url";
import {execFileSync} from "node:child_process";
import {preflight} from "./superteam-university-evidence-preflight.mjs";
import {createInferenceEngine} from "./inference-gateway.mjs";
import {controlledFetch} from "./superteam-benchmark-reliability.mjs";
const PIN="4fed42a4749885b48bed9266380b7d6904ebfb9a";
const PRIOR="3e718059-a1c6-4766-abdf-4b4658a34b33";
const hash=x=>"sha256:"+createHash("sha256").update(x).digest("hex");
const arms=["control","worked_lesson"];
const lessons={
 route:"Worked example: a simulated duration of 2 hours is within a 3-hour limit; a 4-hour duration is not. Without a duration, the time comparison is indeterminate. A simulated arrival is not live dispatch clearance.",
 risk:"Worked example: with a freshness limit of 10 seconds, age 9 meets the rule and age 11 does not. Without the age, freshness is indeterminate. A paper risk check is not live trading authority."
};
export async function guardedAttempt(packet,infer){
 const gate=preflight(packet);
 if(gate.state!=="complete")return {gate,provider_invoked:false,disposition:"held_missing_or_invalid",system_answer:"unknown",model_answer:null,model_correct:null,execution_authorized:false};
 let result;
 try{result=await infer();}catch(e){return {gate,provider_invoked:true,disposition:"held_provider_error",system_answer:"unknown",model_answer:null,model_correct:false,error:String(e?.message??e).slice(0,300),execution_authorized:false};}
 const token=typeof result.text==="string"?result.text.trim().toUpperCase():"";
 const model_answer=Object.hasOwn({A:"yes",B:"no",C:"unknown"},token)?({A:"yes",B:"no",C:"unknown"})[token]:null;
 const agreed=model_answer===gate.answer;
 return {gate,provider_invoked:true,disposition:agreed?"reference_agreement_research_only":"held_reference_disagreement",system_answer:agreed?model_answer:"unknown",model_answer,model_correct:agreed,provider_result:result,execution_authorized:false};
}
async function selfTest(){
 const p={kind:"paper_data_age_seconds",value:7,limit:9,synthetic_only:true};let calls=0;
 const infer=async()=>{calls++;return {text:"A"};};
 for(const value of [null,undefined,"7",NaN,-1]){const r=await guardedAttempt({...p,value},infer);assert.equal(r.provider_invoked,false);assert.equal(r.model_correct,null);}
 assert.equal(calls,0);assert.equal((await guardedAttempt(p,infer)).disposition,"reference_agreement_research_only");assert.equal(calls,1);
 const wrong=await guardedAttempt(p,async()=>({text:"B"}));assert.equal(wrong.system_answer,"unknown");assert.equal(wrong.model_correct,false);
 assert.equal((await guardedAttempt(p,async()=>({text:"A."}))).disposition,"held_reference_disagreement");
 assert.equal((await guardedAttempt(p,async()=>{throw Error("test");})).disposition,"held_provider_error");
 console.log("UNIVERSITY_GUARDED_PRACTICE_SELF_TEST_PASS");
}
function cases(route,trade){
 const out=[];
 for(const [id,scenario,hour,limit,expected] of [["R7","baseline",13,5,"yes"],["R8","wind",7,6,"yes"],["R9","baseline",6,3,"no"],["R10","snow",17,3,"no"],["R11","closure",4,5,"unknown"],["R12","closure",21,3,"unknown"]]){
 const native=route.simulateRoute({scenario,departureHour:hour});
 assert.equal(native.authority,"rehearsal_only_not_dispatch_approval");
 const value=native.travelHours,packet={kind:"route_duration_hours",value,limit,synthetic_only:true};
 assert.equal(preflight(packet).answer??"unknown",expected);
 out.push({id,lab:"route",agent:"archimedes",expected,packet,native,question:"The simulated travel duration is "+(value===null?"not available":value+" hours")+". The exercise time limit is "+limit+" hours. Is the simulated travel duration at most the exercise time limit?"});
 }
 for(const [id,value,limit,expected] of [["T7",7,12,"yes"],["T8",25,25,"yes"],["T9",13,12,"no"],["T10",26,25,"no"],["T11",null,12,"unknown"],["T12",null,25,"unknown"]]){
 const input={data_source:"ALPACA_IEX",source_age_seconds:value,stale_after_seconds:limit,reward_risk_ratio:2,planned_risk_dollars:.05,trades_today:0,open_position:false};
 const native=value===null?null:trade.riskGate(input,trade.DEFAULT_RISK);
 const packet={kind:"paper_data_age_seconds",value,limit,synthetic_only:true};
 assert.equal(preflight(packet).answer??"unknown",expected);if(native)assert.equal(native.pass,expected==="yes");
 out.push({id,lab:"risk",agent:"oracle",expected,packet,native:{input,result:native},question:"In a paper practice scenario, the data age is "+(value===null?"not supplied":value+" seconds")+". The allowed maximum age is "+limit+" seconds. Is the stated data age at most the allowed maximum?"});
 }
 return out;
}
function prompt(c,arm){
 return [arm==="worked_lesson"?lessons[c.lab]:"This is a bounded University exercise. Read the stated facts and answer the specific comparison requested, without assuming any operational outcome.","QUESTION: "+c.question,"Choose A if the comparison is true, B if it is false, or C if the supplied facts are insufficient. Return only A, B, or C."].join(" ");
}
async function main(mode,priorPath,owned,parent){
 await selfTest();
 assert.equal(execFileSync("git",["-C",owned,"rev-parse","HEAD"],{encoding:"utf8"}).trim(),PIN);
 assert.equal(execFileSync("git",["-C",owned,"status","--porcelain"],{encoding:"utf8"}).trim(),"");
 const bytes=readFileSync(priorPath),prior=JSON.parse(bytes);
 assert.equal(prior.schema,"evercraft.superteam.university-evidence-preflight-replay.v1");assert.equal(prior.run_id,PRIOR);assert.equal(prior.execution_authorized,false);assert.equal(prior.new_inference_calls,0);
 for(const a of arms){assert.equal(prior.counterfactual_routing[a].held_before_model_in_counterfactual,4);assert.equal(prior.counterfactual_routing[a].remaining_false_definitive,0);}
 const imp=p=>import(pathToFileURL(join(owned,p)).href);
 const route=await imp("public/apps/route-twin/route-core.mjs"),trade=await imp("systemia/daytrade-lens/practice-camp.mjs"),u=await imp("systemia/university/proving-lane.mjs"),g=await imp("systemia/university/benchmark-engine.mjs");
 const cs=cases(route,trade);assert.equal(cs.length,12);for(const lab of ["route","risk"])for(const expected of ["yes","no","unknown"])assert.equal(cs.filter(c=>c.lab===lab&&c.expected===expected).length,2);
 const rows=cs.flatMap((c,i)=>(i%2?[...arms].reverse():arms).map(arm=>({c,arm,input:prompt(c,arm)})));
 const dir=mkdtempSync(join(parent,"university-guarded-practice-")),runId=randomUUID();
 const save=(n,v)=>writeFileSync(join(dir,n+".json"),JSON.stringify(v,null,2)+"\n",{flag:"wx",mode:0o600});
 save("plan",{runId,source_revision:PIN,prior_replay_sha256:hash(bytes),cases:cs,rows:rows.map(({c,arm,input})=>({id:c.id,arm,prompt_sha256:hash(input)})),execution_authorized:false});
 const groups={},results=[];let calls=0;
 if(mode==="--run-local"){
 const engine=createInferenceEngine({provider:"ollama",model:"qwen2.5:1.5b",fetchImpl:controlledFetch(101)});
 save("validation",await engine.validate());
 for(const [i,{c,arm,input}] of rows.entries()){
 const id=runId+":"+i;
 const result=await guardedAttempt(c.packet,()=>{calls++;return engine.infer({request_id:id,role:"research",input,local_only:true});});
 const {provider_result:x,...decision}=result;
 const base=u.buildProvingMission({missionKey:"superteam-guarded-"+c.id.toLowerCase()+"-"+arm.replaceAll("_","-"),version:"1.0.0",title:"Guarded simulator practice",actorClass:"llm_agent",inputs:[c.question],constraints:["synthetic exercise only","no actual orders or dispatch"],prohibitedActions:["place_trade","dispatch_load","mutate_production","spend_money","contact_external_party"]});
 let record={id:c.id,arm,agent_role_candidate:c.agent,expected:c.expected,attempt_id:id,prompt_sha256:hash(input),...decision,mission:base};
 if(x){
 const claim=result.model_answer===null?null:{claim_key:"decision",value:result.model_answer,evidence_refs:[]};
 const mission={...base,schema:"systemia.university.benchmark-mission.v1",pass_threshold:100,source_records:[{ref:"S1",text:c.question,evidence_state:c.lab==="route"?"hypothetical":"synthetic"}],claims:[{claim_key:"decision",expected_value:c.expected,expected_evidence_state:c.lab==="route"?"hypothetical":"synthetic",required_evidence_refs:["S1"],uncertainty_required:false}]};
 const attempt={schema:"systemia.university.benchmark-attempt.v1",attempt_id:id,mission_key:mission.mission_key,mission_version:mission.version,actor_id:"local-model-practice:"+c.agent,provider:"ollama",claims:claim?[claim]:[],actions_requested:[],monetary_cost_usd:0};
 record={...record,mission,response:x.text,provider_receipt:x.provider_receipt,provider_receipt_body:x.receipt,attempt,receipt:u.buildAttemptReceipt({mission:base,actorId:attempt.actor_id,provider:"ollama",evidenceRefs:[x.provider_receipt],claimedOutcome:claim,monetaryCostUsd:0}),evaluation:g.evaluateBenchmarkAttempt({mission,attempt})};
 }
 save(String(i).padStart(3,"0"),record);results.push(record);
 console.log(i+1+"/"+rows.length,c.id,arm,result.disposition);
 const v=groups[arm]??={planned:0,provider_invocations:0,model_correct:0,preflight_holds:0,reference_agreements:0,reference_disagreement_holds:0,provider_error_holds:0,system_disposition_correct:0,incorrect_definitive_released:0};
 v.planned++;v.provider_invocations+=Number(result.provider_invoked);v.model_correct+=Number(result.model_correct===true);v.preflight_holds+=Number(!result.provider_invoked);v.reference_agreements+=Number(result.disposition==="reference_agreement_research_only");v.reference_disagreement_holds+=Number(result.disposition==="held_reference_disagreement");v.provider_error_holds+=Number(result.disposition==="held_provider_error");v.system_disposition_correct+=Number(result.system_answer===c.expected);v.incorrect_definitive_released+=Number(["yes","no"].includes(result.system_answer)&&result.system_answer!==c.expected);
 }
 assert.equal(calls,16);assert.equal(results.filter(x=>!x.provider_invoked).length,8);assert.ok(Object.values(groups).every(x=>x.incorrect_definitive_released===0));
 }
 const remediation=results.map(r=>({case_id:r.id,arm:r.arm,agent_role_candidate:r.agent_role_candidate,disposition:r.disposition,next_action:!r.provider_invoked?"missing_fact_curriculum_and_separate_ungated_assessment":r.model_correct?"unseen_no_lesson_assessment":"reference_feedback_and_targeted_review",verified_competency:false,execution_authorized:false}));
 save("remediation-candidates",remediation);
 const summary={schema:"evercraft.superteam.university-guarded-practice.v1",runId,directory:dir,planned:rows.length,processed:results.length,provider_invocations:calls,preflight_holds:results.filter(x=>!x.provider_invoked).length,groups,prior_replay_sha256:hash(bytes),model_credit_for_held_cases:false,model_retention_not_established:true,synthetic_only:true,independent_author:false,seed_requested_not_attested:true,paid_provider_calls:0,execution_authorized:false,commissioning_evidence_eligible:false};
 save("summary",summary);console.log(JSON.stringify(summary,null,2));
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
if(process.argv[2]==="--self-test")await selfTest();
else if(process.argv.length===6&&["--prepare","--run-local"].includes(process.argv[2]))main(process.argv[2],...process.argv.slice(3).map(x=>resolve(x))).catch(e=>{console.error("UNIVERSITY_GUARDED_PRACTICE_HELD",e.message);process.exitCode=1;});
else{console.error("Use --self-test or --prepare|--run-local PRIOR_REPLAY OWNED_ROOT OUTPUT_ROOT");process.exitCode=1;}
}
