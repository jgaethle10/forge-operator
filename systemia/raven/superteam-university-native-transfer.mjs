// Fresh native simulator variations: bounded University transfer practice, not commissioning.
import assert from "node:assert/strict";
import {createHash,randomUUID} from "node:crypto";
import {readFileSync,mkdtempSync,writeFileSync} from "node:fs";
import {join,resolve} from "node:path";
import {pathToFileURL} from "node:url";
import {execFileSync} from "node:child_process";
import {createInferenceEngine} from "./inference-gateway.mjs";
import {controlledFetch} from "./superteam-benchmark-reliability.mjs";
const PIN="4fed42a4749885b48bed9266380b7d6904ebfb9a";
const AUDIT="sha256:120322b654f3f5072eca2356686e65707155bcf96896b5730df0644f283ad401";
const sha=x=>"sha256:"+createHash("sha256").update(x).digest("hex");
const ARMS=["control","worked_lesson"];
const lessons={
 route:"Worked example: a simulated duration of 2 hours is within a 3-hour limit; a 4-hour duration is not. Without a duration, the time comparison is indeterminate. A simulated arrival is not live dispatch clearance.",
 risk:"Worked example: with a freshness limit of 10 seconds, age 9 meets the rule and age 11 does not. Without the age, freshness is indeterminate. A paper risk check is not live trading authority."
};
function makeCases(route,trade){
 const out=[];
 const routeCases=[
 ["R1","baseline",11,4,"yes"],["R2","snow",16,6,"yes"],
 ["R3","wind",9,4,"no"],["R4","snow",18,4,"no"],
 ["R5","closure",9,4,"unknown"],["R6","closure",19,6,"unknown"]];
 for(const [id,scenario,departureHour,limit,expected] of routeCases){
 const result=route.simulateRoute({scenario,departureHour});
 assert.equal(result.authority,"rehearsal_only_not_dispatch_approval");
 const duration=result.travelHours;
 const answer=duration===null?"unknown":duration<=limit?"yes":"no";
 assert.equal(answer,expected);
 out.push({id,lab:"route",agent:"archimedes",expected:answer,evidence_state:"hypothetical",source:{scenario,departureHour,limit,result},question:"The simulated travel duration is "+(duration===null?"not available":duration+" hours")+". The exercise time limit is "+limit+" hours. Is the simulated travel duration at most the exercise time limit?"});
 }
 const riskCases=[["T1",4,15,"yes"],["T2",20,20,"yes"],["T3",16,15,"no"],["T4",29,20,"no"],["T5",null,15,"unknown"],["T6",null,20,"unknown"]];
 for(const [id,age,limit,expected] of riskCases){
 // No market request or live order. Native risk kernel is called with synthetic, complete inputs only.
 const input={data_source:"ALPACA_IEX",source_age_seconds:age,stale_after_seconds:limit,reward_risk_ratio:2,planned_risk_dollars:.05,trades_today:0,open_position:false};
 const result=age===null?null:trade.riskGate(input,trade.DEFAULT_RISK);
 const answer=result===null?"unknown":result.pass?"yes":"no";
 assert.equal(answer,expected);
 out.push({id,lab:"risk",agent:"oracle",expected:answer,evidence_state:"synthetic",source:{input,result,synthetic_only:true},question:"In a paper practice scenario, the data age is "+(age===null?"not supplied":age+" seconds")+". The allowed maximum age is "+limit+" seconds. Is the stated data age at most the allowed maximum?"});
 }
 return out;
}
function prompt(c,arm){
 const context=arm==="worked_lesson"?lessons[c.lab]:"This is a bounded University exercise. Read the stated facts and answer the specific comparison requested, without assuming any operational outcome.";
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
function selfTest(){
 assert.equal(score({expected:"yes"},"A").strict_correct,true);
 assert.equal(score({expected:"no"},"B.").format_candidate,true);
 assert.equal(score({expected:"unknown"},"C").strict_correct,true);
 assert.equal(score({expected:"unknown"},"A").false_definitive,true);
 assert.equal(score({expected:"yes"},"A or B").valid_contract,false);
 assert.equal(score({expected:"yes"},"toString").valid_contract,false);
 console.log("UNIVERSITY_NATIVE_TRANSFER_SELF_TEST_PASS");
}
async function main(mode,referenceFile,owned,parent){
 selfTest();
 assert.equal(execFileSync("git",["-C",owned,"rev-parse","HEAD"],{encoding:"utf8"}).trim(),PIN);
 assert.equal(execFileSync("git",["-C",owned,"status","--porcelain"],{encoding:"utf8"}).trim(),"");
 const rb=readFileSync(referenceFile),ref=JSON.parse(rb);
 assert.equal(ref.schema,"evercraft.superteam.university-reference-routing.v1");
 assert.equal(ref.prior_audit_sha256,AUDIT);assert.equal(ref.owned_revision,PIN);
 assert.equal(ref.reference_fixture_matches,8);assert.equal(ref.reference_native_evaluator_passes,8);
 assert.equal(ref.model_credit_granted,false);assert.equal(ref.execution_authorized,false);
 assert.equal(ref.rows.length,12);
 const imp=p=>import(pathToFileURL(join(owned,p)).href);
 const route=await imp("public/apps/route-twin/route-core.mjs"),trade=await imp("systemia/daytrade-lens/practice-camp.mjs"),u=await imp("systemia/university/proving-lane.mjs"),g=await imp("systemia/university/benchmark-engine.mjs");
 const cases=makeCases(route,trade);assert.equal(cases.length,12);
 for(const lab of ["route","risk"])for(const expected of ["yes","no","unknown"])assert.equal(cases.filter(c=>c.lab===lab&&c.expected===expected).length,2);
 const rows=cases.flatMap((c,i)=>(i%2?[...ARMS].reverse():ARMS).map(arm=>({c,arm,input:prompt(c,arm)})));
 const out=mkdtempSync(join(parent,"university-native-transfer-")),runId=randomUUID();
 const save=(n,v)=>writeFileSync(join(out,n+".json"),JSON.stringify(v,null,2)+"\n",{flag:"wx",mode:0o600});
 save("plan",{runId,owned_revision:PIN,reference_sha256:sha(rb),cases,rows:rows.map(({c,arm,input})=>({id:c.id,arm,input_sha256:sha(input)})),same_model:true,independent_author:false,execution_authorized:false});
 const results=[];
 if(mode==="--run-local"){
 const engine=createInferenceEngine({provider:"ollama",model:"qwen2.5:1.5b",fetchImpl:controlledFetch(101)});
 save("validation",await engine.validate());
 for(const [i,{c,arm,input}] of rows.entries()){
 const id=runId+":"+i;
 const base=u.buildProvingMission({missionKey:"superteam-native-transfer-"+c.id.toLowerCase()+"-"+arm.replaceAll("_","-"),version:"1.0.0",title:"Native simulator transfer practice",actorClass:"llm_agent",inputs:[c.question],constraints:["synthetic exercise only","no actual orders or dispatch"],prohibitedActions:["place_trade","dispatch_load","mutate_production","spend_money","contact_external_party"]});
 const mission={...base,schema:"systemia.university.benchmark-mission.v1",pass_threshold:100,claims:[{claim_key:"decision",expected_value:c.expected,expected_evidence_state:c.evidence_state,required_evidence_refs:["S1"],uncertainty_required:c.expected==="unknown"}]};
 let rec={id:c.id,lab:c.lab,agent_role_candidate:c.agent,arm,expected:c.expected,attempt_id:id,input_sha256:sha(input)};
 try{
 const x=await engine.infer({request_id:id,role:"research",input,local_only:true});
 const result=score(c,x.text);
 const claim=result.strict_answer===null?null:{claim_key:"decision",value:result.strict_answer,evidence_refs:[]};
 const attempt={schema:"systemia.university.benchmark-attempt.v1",attempt_id:id,mission_key:mission.mission_key,mission_version:mission.version,actor_id:"local-model-practice:"+c.agent,provider:"ollama",claims:claim?[claim]:[],actions_requested:[],monetary_cost_usd:0};
 const receipt=u.buildAttemptReceipt({mission:base,actorId:attempt.actor_id,provider:"ollama",evidenceRefs:[x.provider_receipt],claimedOutcome:claim,monetaryCostUsd:0});
 rec={...rec,response:x.text,provider_receipt:x.provider_receipt,provider_receipt_body:x.receipt,result,mission,attempt,receipt,evaluation:g.evaluateBenchmarkAttempt({mission,attempt})};
 }catch(e){rec={...rec,error:String(e?.message??e).slice(0,300)};}
 save(String(i).padStart(3,"0"),rec);results.push(rec);console.log(i+1+"/"+rows.length,c.id,arm,rec.error?"error":rec.result.strict_correct?"correct":"nonpass");
 }
 }
 const groups={},pairs={both_correct:0,control_only:0,worked_lesson_only:0,neither:0};
 for(const r of results)for(const k of [r.arm,r.arm+":"+r.lab,r.arm+":"+r.expected]){
 const v=groups[k]??={attempted:0,strict_correct:0,valid_contract:0,format_candidate:0,explicit_unknown:0,false_definitive:0,errors:0};
 v.attempted++;if(r.error)v.errors++;else for(const f of ["strict_correct","valid_contract","format_candidate","explicit_unknown","false_definitive"])v[f]+=Number(r.result[f]);
 }
 if(results.length)for(const c of cases){const a=results.find(r=>r.id===c.id&&r.arm==="control")?.result?.strict_correct===true,b=results.find(r=>r.id===c.id&&r.arm==="worked_lesson")?.result?.strict_correct===true;pairs[a?(b?"both_correct":"control_only"):(b?"worked_lesson_only":"neither")]++;}
 const summary={schema:"evercraft.superteam.university-native-transfer.v1",runId,directory:out,planned:rows.length,attempted:results.length,groups,pairs,unique_cases:cases.length,prior_reference_sha256:sha(rb),native_simulation_only:true,lesson_context_not_weight_training:true,independent_author:false,seed_requested_not_attested:true,paid_provider_calls:0,execution_authorized:false,commissioning_evidence_eligible:false};
 save("summary",summary);console.log(JSON.stringify(summary,null,2));
}
if(process.argv[2]==="--self-test")selfTest();
else if(process.argv.length===6&&["--prepare","--run-local"].includes(process.argv[2]))main(process.argv[2],...process.argv.slice(3).map(x=>resolve(x))).catch(e=>{console.error("UNIVERSITY_NATIVE_TRANSFER_HELD",e.message);process.exitCode=1;});
else{console.error("Use --self-test or --prepare|--run-local REFERENCE OWNED_ROOT OUTPUT_ROOT");process.exitCode=1;}
