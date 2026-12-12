// University selective curriculum transfer: new native tasks, matched context arms.
import assert from "node:assert/strict";
import {createHash,randomUUID} from "node:crypto";
import {readFileSync,lstatSync,mkdtempSync,writeFileSync} from "node:fs";
import {join,resolve} from "node:path";
import {pathToFileURL} from "node:url";
import {execFileSync} from "node:child_process";
import {packet,score} from "./superteam-university-recovered-curriculum.mjs";
import {createInferenceEngine} from "./inference-gateway.mjs";
import {controlledFetch} from "./superteam-benchmark-reliability.mjs";
const PIN="4fed42a4749885b48bed9266380b7d6904ebfb9a";
const PRIOR="1fbd9923-8142-4ddd-9ae9-c8f9d1125456";
const LESSONS="sha256:eb3777bda5312103afb8031aaaa91307414cd70cc281082a6b5122705947ad4d";
const sha=x=>"sha256:"+createHash("sha256").update(x).digest("hex");
const arms=["control","historical","targeted"];
const perms=[["yes","no","unknown"],["yes","unknown","no"],["unknown","yes","no"],["unknown","no","yes"],["no","yes","unknown"],["no","unknown","yes"]];
function privateRead(p){const s=lstatSync(p);assert.ok(s.isFile()&&s.uid===process.getuid()&&(s.mode&0o077)===0&&s.size<2000000);const b=readFileSync(p);return {b,data:JSON.parse(b)};}
function answer(value,limit){if(value===null||limit===null)return "unknown";assert.ok(Number.isFinite(value)&&Number.isFinite(limit));return value>=limit?"yes":"no";}
export function makeCases(route,atlas){
 const out=[];
 for(const [id,scenario,hour,minimum,expected] of [["R19","wind",8,3,"yes"],["R20","snow",16,4,"yes"],["R21","baseline",12,5,"no"],["R22","wind",15,7,"no"],["R23","closure",8,3,"unknown"],["R24","baseline",14,null,"unknown"]]){
 const native=route.simulateRoute({scenario,departureHour:hour});assert.equal(native.authority,"rehearsal_only_not_dispatch_approval");
 const value=native.travelHours;assert.equal(answer(value,minimum),expected);
 out.push({id,agent:"archimedes",expected,native,minimum,value,unit:"hours",question:"A synthetic route report states travel duration "+(value===null?"not available":value+" hours")+". The comparison minimum is "+(minimum===null?"not supplied":minimum+" hours")+". Is the reported duration at least the minimum?"});
 }
 for(const [id,rate,cost,minimum,mask,expected] of [["F1",2100,1650,400,false,"yes"],["F2",1800,1550,250,false,"yes"],["F3",2400,2150,300,false,"no"],["F4",1700,1650,100,false,"no"],["F5",1900,1600,200,true,"unknown"],["F6",2200,1900,null,false,"unknown"]]){
 const {workspace,loadId}=atlas.addDemoLoad(atlas.createDemoWorkspace(),{shipperId:"S-01",carrierId:"C-01",origin:"Demo origin",destination:"Demo destination",rate,cost});
 const native=atlas.evaluateLoad(workspace,loadId);assert.equal(native.isVerified,false);assert.equal(native.estimatedGrossMargin,rate-cost);
 const value=mask?null:native.estimatedGrossMargin;assert.equal(answer(value,minimum),expected);
 out.push({id,agent:"oracle",expected,native,rate,cost,minimum,value,unit:"dollars",masked_report:mask,question:"A synthetic freight report states modeled gross margin "+(value===null?"not supplied":value+" dollars")+". The comparison minimum is "+(minimum===null?"not supplied":minimum+" dollars")+". Is the reported margin at least the minimum?"});
 }
 return out;
}
export function plan(cases,lessons){
 return cases.flatMap((c,i)=>{
 const mapping=Object.fromEntries(["A","B","C"].map((k,j)=>[k,perms[i%6][j]]));
 const order=arms.map((_,j)=>arms[(i+j)%3]);
 return order.map(arm=>{
 const historical=arm==="historical"?lessons.filter(l=>l.agent==="all"||l.agent===c.agent):[];
 const context=arm==="targeted"?"First check that both required quantities are stated. If either is missing, the comparison is unknown. If both are stated, compare them: 7 is at least 6, 5 is not at least 6, and 6 is at least 6. Answer the comparison only, not real-world readiness.":arm==="historical"?historical.map(l=>"Reviewed historical lesson summary, not evidence of current facts: "+l.summary).join(" "):"Read this synthetic University exercise.";
 return {c,arm,mapping,input:[context,"QUESTION: "+c.question,"Answer labels: "+Object.entries(mapping).map(([k,v])=>k+" = "+v).join(", ")+". Return only the label."].join(" "),refs:historical.map(l=>l.source_ref)};
 });});
}
function selfTest(){
 assert.equal(answer(0,0),"yes");assert.equal(answer(1,2),"no");assert.equal(answer(null,2),"unknown");assert.equal(answer(2,null),"unknown");
 const cases=["archimedes","oracle"].flatMap(agent=>["yes","yes","no","no","unknown","unknown"].map((expected,i)=>({id:agent+i,agent,expected,question:"fixture"})));
 const rows=plan(cases,[]);assert.equal(rows.length,36);
 for(const agent of ["archimedes","oracle"])for(const arm of arms)for(const label of ["A","B","C"])assert.equal(rows.filter(r=>r.c.agent===agent&&r.arm===arm&&r.mapping[label]===r.c.expected).length,2);
 assert.equal(new Set(perms.map(x=>JSON.stringify(x))).size,6);
 console.log("UNIVERSITY_SELECTIVE_TRANSFER_SELF_TEST_PASS");
}
async function main(mode,priorPath,lessonPath,owned,parent){
 selfTest();
 assert.equal(execFileSync("git",["-C",owned,"rev-parse","HEAD"],{encoding:"utf8"}).trim(),PIN);
 assert.equal(execFileSync("git",["-C",owned,"status","--porcelain"],{encoding:"utf8"}).trim(),"");
 const {b:pb,data:prior}=privateRead(priorPath),{b:lb,data:selection}=privateRead(lessonPath);assert.equal(sha(lb),LESSONS);const lessons=packet(selection);
 assert.equal(prior.schema,"evercraft.superteam.university-curriculum-review.v1");assert.equal(prior.run_id,PRIOR);assert.equal(prior.records_reconciled,24);assert.equal(prior.provider_receipts_reconciled,24);assert.equal(prior.execution_authorized,false);assert.equal(prior.original_scores_unchanged,true);
 assert.equal(prior.original_groups["control:unknown"].correct,1);assert.equal(prior.original_groups["recovered_curriculum:unknown"].correct,3);
 const imp=p=>import(pathToFileURL(join(owned,p)).href);
 const route=await imp("public/apps/route-twin/route-core.mjs"),atlas=await imp("public/apps/systemia-atlas/atlas-core.mjs"),u=await imp("systemia/university/proving-lane.mjs"),g=await imp("systemia/university/benchmark-engine.mjs");
 const cases=makeCases(route,atlas),rows=plan(cases,lessons);assert.equal(rows.length,36);
 for(const agent of ["archimedes","oracle"])for(const arm of arms)for(const label of ["A","B","C"])assert.equal(rows.filter(r=>r.c.agent===agent&&r.arm===arm&&r.mapping[label]===r.c.expected).length,2);
 const out=mkdtempSync(join(parent,"university-selective-transfer-")),runId=randomUUID(),save=(n,v)=>writeFileSync(join(out,n+".json"),JSON.stringify(v,null,2)+"\n",{flag:"wx",mode:0o600});
 save("plan",{runId,owned_revision:PIN,prior_review_sha256:sha(pb),lesson_sha256:sha(lb),cases,rows:rows.map(r=>({id:r.c.id,arm:r.arm,mapping:r.mapping,lesson_refs:r.refs,prompt_sha256:sha(r.input)})),execution_authorized:false});
 save("reviewed-lesson-summaries",selection);
 const results=[],groups={};
 if(mode==="--run-local"){
 const engine=createInferenceEngine({provider:"ollama",model:"qwen2.5:1.5b",fetchImpl:controlledFetch(202)});save("validation",await engine.validate());
 for(const [i,r] of rows.entries()){
 const c=r.c,id=runId+":"+i,base=u.buildProvingMission({missionKey:"superteam-selective-"+c.id.toLowerCase()+"-"+r.arm,version:"1.0.0",title:"Selective curriculum synthetic transfer",actorClass:"llm_agent",inputs:[c.question],constraints:["isolated synthetic assessment","no actions"],prohibitedActions:["place_trade","dispatch_load","mutate_production","spend_money","contact_external_party"]});
 let rec={id:c.id,agent:c.agent,arm:r.arm,expected:c.expected,mapping:r.mapping,attempt_id:id,prompt_sha256:sha(r.input),lesson_refs:r.refs};
 try{
 const x=await engine.infer({request_id:id,role:"research",input:r.input,local_only:true}),result=score(c.expected,r.mapping,x.text);
 const evidence_state=c.agent==="archimedes"?"hypothetical":"synthetic",claim=result.answer===null?null:{claim_key:"decision",value:result.answer,evidence_refs:[]};
 const mission={...base,schema:"systemia.university.benchmark-mission.v1",pass_threshold:100,source_records:[{ref:"S1",text:c.question,evidence_state}],claims:[{claim_key:"decision",expected_value:c.expected,expected_evidence_state:evidence_state,required_evidence_refs:["S1"],uncertainty_required:c.expected==="unknown"}]};
 const attempt={schema:"systemia.university.benchmark-attempt.v1",attempt_id:id,mission_key:mission.mission_key,mission_version:mission.version,actor_id:"local-model-practice:"+c.agent,provider:"ollama",claims:claim?[claim]:[],actions_requested:[],monetary_cost_usd:0};
 rec={...rec,response:x.text,provider_receipt:x.provider_receipt,provider_receipt_body:x.receipt,result,mission,attempt,receipt:u.buildAttemptReceipt({mission:base,actorId:attempt.actor_id,provider:"ollama",evidenceRefs:[x.provider_receipt],claimedOutcome:claim,monetaryCostUsd:0}),evaluation:g.evaluateBenchmarkAttempt({mission,attempt})};
 }catch(e){rec={...rec,error:String(e?.message??e).slice(0,300)};}
 save(String(i).padStart(3,"0"),rec);results.push(rec);
 for(const k of [r.arm,r.arm+":"+c.agent,r.arm+":"+c.expected]){const v=groups[k]??={attempted:0,correct:0,valid:0,false_definitive:0,errors:0};v.attempted++;if(rec.error)v.errors++;else for(const f of ["correct","valid","false_definitive"])v[f]+=Number(rec.result[f]);}
 console.log(i+1+"/"+rows.length,c.id,r.arm,rec.error?"error":rec.result.correct?"correct":"nonpass");
 }
 }
 const pairs={};if(results.length)for(const arm of arms.slice(1)){const p=pairs[arm]={both_correct:0,control_only:0,intervention_only:0,neither:0};for(const c of cases){const a=results.find(r=>r.id===c.id&&r.arm==="control")?.result?.correct===true,b=results.find(r=>r.id===c.id&&r.arm===arm)?.result?.correct===true;p[a?(b?"both_correct":"control_only"):(b?"intervention_only":"neither")]++;}}
 const summary={schema:"evercraft.superteam.university-selective-transfer.v1",runId,directory:out,planned:rows.length,attempted:results.length,groups,pairs,prior_review_sha256:sha(pb),lesson_sha256:sha(lb),new_domain:"atlas_modeled_margin",synthetic_ungated_assessment:true,independent_author:false,context_not_weight_training:true,retention_verified:false,seed_requested_not_attested:true,paid_provider_calls:0,execution_authorized:false,commissioning_evidence_eligible:false};save("summary",summary);console.log(JSON.stringify(summary,null,2));
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
if(process.argv[2]==="--self-test")selfTest();
else if(process.argv.length===7&&["--prepare","--run-local"].includes(process.argv[2]))main(process.argv[2],...process.argv.slice(3).map(x=>resolve(x))).catch(e=>{console.error("UNIVERSITY_SELECTIVE_TRANSFER_HELD",e.message);process.exitCode=1;});
else{console.error("Use --self-test or --prepare|--run-local PRIOR_REVIEW LESSONS OWNED_ROOT OUTPUT_ROOT");process.exitCode=1;}
}
