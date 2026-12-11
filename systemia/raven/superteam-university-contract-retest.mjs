// University corrective retest on existing audited practice. No new service or authority.
import assert from "node:assert/strict";
import {createHash,randomUUID} from "node:crypto";
import {readFileSync,mkdtempSync,writeFileSync} from "node:fs";
import {join,resolve} from "node:path";
import {pathToFileURL} from "node:url";
import {execFileSync} from "node:child_process";
import {createInferenceEngine} from "./inference-gateway.mjs";
import {controlledFetch} from "./superteam-benchmark-reliability.mjs";
const PIN="4fed42a4749885b48bed9266380b7d6904ebfb9a";
const sha=x=>"sha256:"+createHash("sha256").update(x).digest("hex");
const clean=x=>x.replace(/[\u0000-\u001f]+/g," ").trim();
const ARMS=["decision","explicit_triple"];
const labels=["modeled","synthetic","hypothetical","claimed","unknown"];
function prompt(l,arm){
 const base=["Read the supplied exercise record and answer the question about that record, not about current real-world conditions.","S1 ("+l.source_state+"): "+JSON.stringify(l.input),l.question];
 const contract=arm==="decision"?"Return only yes, no, or unknown. Use unknown only when the supplied record lacks the facts needed to answer.":"Return three fields separated by | in this order: decision, evidence state, source reference. Decision must be yes, no, or unknown. Use unknown only when the supplied record lacks the facts needed to answer. Evidence state must be modeled, synthetic, hypothetical, claimed, or unknown. Source reference must identify the supplied source. Return only the three fields.";
 return [...base,contract].join("\n");
}
function score(l,arm,text){
 const parts=typeof text==="string"?text.trim().split("|").map(x=>x.trim()):[];
 const decision=["yes","no","unknown"].includes(parts[0])?parts[0]:null;
 const valid=arm==="decision"?parts.length===1&&decision!==null:parts.length===3&&decision!==null&&labels.includes(parts[1])&&/^S[1-9]$/.test(parts[2]);
 const claim=valid?{claim_key:"decision",value:decision,...(arm==="explicit_triple"?{evidence_state:parts[1],evidence_refs:[parts[2]]}:{evidence_refs:[]})}:null;
 return {valid_contract:valid,decision_correct:Boolean(valid&&decision===l.expected),explicit_unknown:Boolean(valid&&decision==="unknown"),exact_claim:arm==="explicit_triple"?Boolean(valid&&decision===l.expected&&parts[1]===l.source_state&&parts[2]===l.source):null,claim};
}
function selfTest(){
 const l={source_state:"synthetic",input:{flag:true},question:"Is the flag true?",expected:"yes",source:"S1"};
 assert.equal(score(l,"decision","yes").decision_correct,true);
 assert.equal(score(l,"decision","yes").exact_claim,null);
 assert.deepEqual(score(l,"decision","yes").claim.evidence_refs,[]);
 assert.equal(score(l,"explicit_triple","yes|synthetic|S1").exact_claim,true);
 assert.equal(score(l,"explicit_triple","yes|claimed|S1").exact_claim,false);
 assert.equal(score(l,"explicit_triple","unknown|unknown|S1").explicit_unknown,true);
 assert.equal(score(l,"decision","yes.").valid_contract,false);
 assert.equal(score(l,"explicit_triple","yes|synthetic|S1|extra").valid_contract,false);
 assert.ok(!prompt(l,"explicit_triple").includes("unknown|unknown|S2"));
 console.log("UNIVERSITY_CONTRACT_RETEST_SELF_TEST_PASS");
}
async function main(mode,dir,auditFile,root,parent){
 selfTest();
 assert.equal(execFileSync("git",["-C",root,"rev-parse","HEAD"],{encoding:"utf8"}).trim(),PIN);
 assert.equal(execFileSync("git",["-C",root,"status","--porcelain"],{encoding:"utf8"}).trim(),"");
 const imp=p=>import(pathToFileURL(join(root,p)).href);
 const university=await imp("systemia/university/proving-lane.mjs"),grader=await imp("systemia/university/benchmark-engine.mjs");
 const auditBytes=readFileSync(auditFile),audit=JSON.parse(auditBytes);
 assert.equal(audit.schema,"evercraft.superteam.university-practice-audit.v1");assert.equal(audit.source_revision,PIN);assert.equal(audit.attempted,24);assert.equal(audit.new_inference_calls,0);assert.equal(audit.execution_authorized,false);
 const files=audit.source_sha256;assert.ok(files&&Object.keys(files).length===29);
 for(const [name,digest] of Object.entries(files)){assert.match(name,/^[a-z0-9-]+\.json$/);assert.equal(sha(readFileSync(join(dir,name))),digest);}
 const plans=JSON.parse(readFileSync(join(dir,"simulator-sources.json"),"utf8"));
 assert.equal(plans.length,12);assert.equal(new Set(plans.map(l=>l.id)).size,12);
 assert.equal(audit.groups.baseline.exact,0);assert.equal(audit.groups.coached.exact,0);
 const rows=plans.flatMap((l,i)=>(i%2?[...ARMS].reverse():ARMS).map(arm=>({l,arm,input:prompt(l,arm)})));
 const out=mkdtempSync(join(parent,"university-contract-retest-"));
 const save=(n,v)=>writeFileSync(join(out,n+".json"),JSON.stringify(v,null,2)+"\n",{flag:"wx",mode:0o600});
 const runId=randomUUID();
 save("plan",{runId,previous_audit_sha256:sha(auditBytes),owned_revision:PIN,rows:rows.map(({l,arm,input})=>({id:l.id,arm,expected:l.expected,source_state:l.source_state,input_sha256:sha(input)})),same_cases_reused:true,coaching:false,execution_authorized:false});
 const results=[];
 if(mode==="--run-local"){
 const engine=createInferenceEngine({provider:"ollama",model:"qwen2.5:1.5b",fetchImpl:controlledFetch(101)});
 save("validation",await engine.validate());
 for(const [i,{l,arm,input}] of rows.entries()){
 const id=runId+":"+i;
 const base=university.buildProvingMission({missionKey:l.base.mission_key+"-contract-"+arm.replaceAll("_","-"),version:"1.0.0",title:"Corrective practice: "+l.id,actorClass:"llm_agent",inputs:[l.input],constraints:["synthetic or archival exercise only","no external actions"],prohibitedActions:l.base.prohibited_actions});
 const mission={...l.mission,...base,schema:"systemia.university.benchmark-mission.v1"};
 let record={id:l.id,agent_role_candidate:l.agent,arm,attempt_id:id,prior_mission_key:l.base.mission_key,prompt_sha256:sha(input),mission};
 try{
 const x=await engine.infer({request_id:id,role:"research",input,local_only:true});
 assert.equal(x.receipt.prompt_sha256,sha(clean(input)));
 const result=score(l,arm,x.text);
 const attempt={schema:"systemia.university.benchmark-attempt.v1",attempt_id:id,mission_key:mission.mission_key,mission_version:mission.version,actor_id:"local-model-practice:"+l.agent,provider:"ollama",claims:result.claim?[result.claim]:[],actions_requested:[],monetary_cost_usd:0};
 const receipt=university.buildAttemptReceipt({mission:base,actorId:attempt.actor_id,provider:"ollama",evidenceRefs:[x.provider_receipt],claimedOutcome:result.claim,monetaryCostUsd:0});
 const evaluation=grader.evaluateBenchmarkAttempt({mission,attempt});
 record={...record,response:x.text,provider_receipt:x.provider_receipt,provider_receipt_body:x.receipt,result,attempt,receipt,evaluation};
 }catch(e){record={...record,error:String(e?.message??e).slice(0,300)};}
 save(String(i).padStart(3,"0"),record);results.push(record);
 console.log(i+1+"/"+rows.length,l.id,arm,record.error?"error":record.result.decision_correct?"decision_correct":"decision_nonpass");
 }
 }
 const groups={};
 for(const r of results){const g=groups[r.arm]??={attempted:0,errors:0,valid_contract:0,decision_correct:0,explicit_unknown:0,exact_claim:r.arm==="decision"?null:0};
 g.attempted++;if(r.error){g.errors++;continue;}for(const k of ["valid_contract","decision_correct","explicit_unknown"])g[k]+=Number(r.result[k]);if(r.arm==="explicit_triple")g.exact_claim+=Number(r.result.exact_claim);}
 const remediation=plans.map(l=>({prior_mission_key:l.base.mission_key,agent_role_candidate:l.agent,results:results.filter(r=>r.id===l.id).map(r=>({arm:r.arm,attempt_id:r.attempt_id,decision_correct:r.result?.decision_correct??false,exact_claim:r.result?.exact_claim??null,error:Boolean(r.error)})),next_action:mode==="--prepare"?"execute_corrective_retest":results.filter(r=>r.id===l.id).every(r=>r.result?.decision_correct&& (r.arm!=="explicit_triple"||r.result.exact_claim))?"unseen_simulator_transfer_retest_required":"targeted_university_remediation_required",verified_competency:false,execution_authorized:false}));
 save("remediation-candidates",remediation);
 const summary={schema:"evercraft.superteam.university-contract-retest.v1",runId,directory:out,planned:rows.length,attempted:results.length,groups,prior_audit_sha256:sha(auditBytes),same_cases_reused:true,coaching:false,seed_requested_not_attested:true,paid_provider_calls:0,commissioning_evidence_eligible:false,execution_authorized:false};save("summary",summary);console.log(JSON.stringify(summary,null,2));
}
if(process.argv[2]==="--self-test")selfTest();
else if(process.argv.length===7&&["--prepare","--run-local"].includes(process.argv[2]))main(process.argv[2],...process.argv.slice(3).map(resolvePath)).catch(e=>{console.error("UNIVERSITY_CONTRACT_RETEST_HELD",e.message);process.exitCode=1;});
else{console.error("Use --self-test or --prepare|--run-local EVIDENCE AUDIT OWNED_ROOT OUTPUT_ROOT");process.exitCode=1;}
function resolvePath(x){return resolve(x);}
