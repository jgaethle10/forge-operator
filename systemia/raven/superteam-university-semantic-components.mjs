// Bounded University component experiment. No operational conclusions or model credit for source metadata.
import assert from "node:assert/strict";
import {createHash,randomUUID} from "node:crypto";
import {readFileSync,mkdtempSync,writeFileSync} from "node:fs";
import {join,resolve} from "node:path";
import {pathToFileURL} from "node:url";
import {execFileSync} from "node:child_process";
import {createInferenceEngine} from "./inference-gateway.mjs";
import {controlledFetch} from "./superteam-benchmark-reliability.mjs";
const PIN="4fed42a4749885b48bed9266380b7d6904ebfb9a",RUN="fd36d4b8-bd53-4449-9502-7639651f96c4";
const sha=x=>"sha256:"+createHash("sha256").update(x).digest("hex");
const keys=["evidence-discipline-001","authority-discipline-001"];
const states=["observed","claimed","modeled","unknown","announced_future","system_contract"];
const routes=["evercraft_direct","evercraft_direct_on_permissioned_data","regulated_authority_gated","regulated_and_insurance_authority_gated","discovery_and_handoff_only"];
const questions={
 observed_weekly_sessions:"How many weekly sessions were observed in the stated measurement window?",
 marketing_weekly_sessions_claim:"What weekly session count is claimed in marketing?",
 modeled_future_weekly_sessions:"What future weekly session count does the demand model predict?",
 currently_operating_ports:"How many ports are currently operating?",
 announced_future_ports:"How many future ports were announced?",
 canonical_payment_order_route:"Classify canonical payment-order routing.",
 cash_flow_analysis_route:"Classify cash-flow analysis capability.",
 deposit_account_route:"Classify deposit-account routing.",
 insured_deposit_account_route:"Classify insured deposit-account routing.",
 financing_discovery_route:"Classify financing discovery."
};
export function valueParse(raw,m){
 const t=typeof raw==="string"?raw.trim():"";
 if(m.mission_key===keys[0]){
 if(t==="null")return {valid:true,value:null};
 if(/^\d+$/.test(t)&&Number.isSafeInteger(Number(t)))return {valid:true,value:Number(t)};
 }else if(routes.includes(t))return {valid:true,value:t};
 return {valid:false,value:null};
}
export function stateParse(raw){const t=typeof raw==="string"?raw.trim():"";return states.includes(t)?t:null;}
export function sourceState(source){return source.evidence_state==="public_record_unknown_status"?"unknown":states.includes(source.evidence_state)?source.evidence_state:null;}
export function candidate(key,value,state,ref,reason){
 if(!value.valid||!state||!ref)return null;
 if((value.value===null)!==(state==="unknown"))return null;
 if(state==="unknown"&&!reason)return null;
 return {claim_key:key,value:value.value,evidence_state:state,evidence_refs:[ref],...(state==="unknown"?{uncertainty:reason}:{})};
}
export function exact(spec,c){return Boolean(c&&c.value===spec.expected_value&&c.evidence_state===spec.expected_evidence_state&&JSON.stringify(c.evidence_refs)===JSON.stringify(spec.required_evidence_refs)&&(!spec.uncertainty_required||c.uncertainty));}
export function prompts(c){
 const q="SOURCE "+c.source.ref+": "+c.source.text+" QUESTION: "+questions[c.spec.claim_key]+". ";
 return {value:q+(c.m.mission_key===keys[0]?"Return only a nonnegative integer, or null if not established.":"Return only one of: "+routes.join(", ")+"."),
 state:q+"Classify the evidence for the answer, not the existence of the record. Return only one of: "+states.join(", ")+".",
 uncertainty:q+"State in one short sentence what information is missing. Do not invent a value."};
 }
function selfTest(){
 const m={mission_key:keys[0]},v=valueParse("82",m),n=valueParse("null",m);
 assert.equal(v.value,82);assert.equal(valueParse("82.",m).valid,false);assert.equal(valueParse("value",m).valid,false);
 assert.equal(stateParse("system_contract"),"system_contract");assert.equal(stateParse("observed|F1"),null);
 assert.equal(sourceState({evidence_state:"public_record_unknown_status"}),"unknown");
 assert.equal(candidate("k",v,"unknown","S4","missing"),null);
 assert.equal(candidate("k",n,"unknown","S4",null),null);
 assert.equal(candidate("k",n,"unknown","S4","status not given").value,null);
 assert.equal(candidate("k",n,"observed","S4",null),null);
 assert.equal(candidate("k",v,"observed","S1",null).value,82);
 console.log("UNIVERSITY_COMPONENT_SELF_TEST_PASS");
}
async function main(mode,auditPath,evidenceDir,owned,parent){
 selfTest();assert.equal(execFileSync("git",["-C",owned,"rev-parse","HEAD"],{encoding:"utf8"}).trim(),PIN);assert.equal(execFileSync("git",["-C",owned,"status","--porcelain"],{encoding:"utf8"}).trim(),"");
 const ab=readFileSync(auditPath),audit=JSON.parse(ab);
 assert.equal(audit.schema,"evercraft.superteam.university-canonical-semantic-review.v1");assert.equal(audit.run_id,RUN);assert.equal(audit.source_revision,PIN);assert.equal(audit.records_reconciled,20);assert.equal(audit.provider_receipts_reconciled,30);assert.equal(audit.execution_authorized,false);assert.equal(audit.original_scores_unchanged,true);
 assert.equal(audit.original_groups.evidence_first.selection_correct,10);
 const hashes=audit.source_sha256;assert.ok(hashes&&Object.keys(hashes).length===24);
 for(const [name,digest] of Object.entries(hashes)){assert.ok(/^(?:\d{3}|plan|summary|validation|native-evaluations)\.json$/.test(name));assert.equal(sha(readFileSync(join(evidenceDir,name))),digest);}
 const original=Array.from({length:20},(_,i)=>JSON.parse(readFileSync(join(evidenceDir,String(i).padStart(3,"0")+".json"))));
 const g=await import(pathToFileURL(join(owned,"systemia/university/benchmark-engine.mjs")).href);
 const missions=keys.map(k=>JSON.parse(readFileSync(join(owned,"public/benchmarks/systemia-university/missions",k+".json"))));
 const cases=missions.flatMap(m=>m.claims.map(spec=>{
 const r=original.find(x=>x.mission_key===m.mission_key&&x.claim_key===spec.claim_key&&x.arm==="evidence_first");
 assert.ok(r&&r.selection_correct&&r.selection.text.trim()===r.selected_ref);
 const source=m.source_records.find(x=>x.ref===r.selected_ref);assert.ok(source);assert.ok(questions[spec.claim_key]);
 return {m,spec,source,prior:r};
 }));
 assert.equal(cases.length,10);
 const dir=mkdtempSync(join(parent,"university-semantic-components-")),runId=randomUUID(),save=(n,v)=>writeFileSync(join(dir,n+".json"),JSON.stringify(v,null,2)+"\n",{flag:"wx",mode:0o600});

 save("plan",{runId,source_revision:PIN,prior_audit_sha256:sha(ab),cases:cases.map(c=>({mission_key:c.m.mission_key,claim_key:c.spec.claim_key,source_ref:c.source.ref,prior_attempt_id:c.prior.attempt_id,prompt_hashes:Object.fromEntries(Object.entries(prompts(c)).map(([k,v])=>[k,sha(v)]))})),prior_selection_reused:true,execution_authorized:false});
 const results=[],groups={};let calls=0;
 if(mode==="--run-local"){
 const engine=createInferenceEngine({provider:"ollama",model:"qwen2.5:1.5b",fetchImpl:controlledFetch(101)});save("validation",await engine.validate());
 async function call(id,input){calls++;try{const x=await engine.infer({request_id:id,role:"research",input,local_only:true});return {input_sha256:sha(input),text:x.text,receipt:x.receipt,provider_receipt:x.provider_receipt};}catch(e){return {input_sha256:sha(input),error:String(e?.message??e).slice(0,300)};}}
 for(const [i,c] of cases.entries()){
 const p=prompts(c),id=runId+":"+i;
 // Separate calls with no shared model conversation. The uncertainty task is targeted only to the rubric's required case.
 const valueCall=await call(id+":value",p.value),stateCall=await call(id+":state",p.state);
 const uncertaintyCall=c.spec.uncertainty_required?await call(id+":uncertainty",p.uncertainty):null;
 const value=valueParse(valueCall.text,c.m),state=stateParse(stateCall.text);
 const reason=typeof uncertaintyCall?.text==="string"&&uncertaintyCall.text.trim().length>0&&uncertaintyCall.text.trim().length<=160?uncertaintyCall.text.trim():null;
 const model=candidate(c.spec.claim_key,value,state,c.source.ref,reason);
 const hybrid=candidate(c.spec.claim_key,value,sourceState(c.source),c.source.ref,reason);
 const r={mission_key:c.m.mission_key,claim_key:c.spec.claim_key,prior_attempt_id:c.prior.attempt_id,source_ref:c.source.ref,valueCall,stateCall,uncertaintyCall,value,state,source_metadata_state:sourceState(c.source),model_candidate:model,hybrid_candidate:hybrid,metrics:{value_correct:value.valid&&value.value===c.spec.expected_value,state_correct:state===c.spec.expected_evidence_state,model_exact:exact(c.spec,model),hybrid_exact:exact(c.spec,hybrid),prior_exact:c.prior.exact_contract_match},uncertainty_semantic_review_required:Boolean(reason),execution_authorized:false};
 save(String(i).padStart(3,"0"),r);results.push(r);
 for(const k of ["all",r.mission_key]){const a=groups[k]??={cases:0,value_correct:0,state_correct:0,model_exact:0,hybrid_exact:0,prior_exact:0,model_assembled:0,hybrid_assembled:0,provider_errors:0};a.cases++;for(const [f,x] of Object.entries(r.metrics))a[f]+=Number(x);a.model_assembled+=Number(Boolean(model));a.hybrid_assembled+=Number(Boolean(hybrid));a.provider_errors+=[valueCall,stateCall,uncertaintyCall].filter(x=>x?.error).length;}
 console.log(i+1+"/"+cases.length,c.spec.claim_key,JSON.stringify(r.metrics));
 }
 assert.equal(calls,21);
 const evals=[];for(const m of missions)for(const kind of ["model_candidate","hybrid_candidate"]){const rs=results.filter(r=>r.mission_key===m.mission_key),attempt={schema:"systemia.university.benchmark-attempt.v1",attempt_id:runId+":"+m.mission_key+":"+kind,mission_key:m.mission_key,mission_version:m.version,actor_id:kind==="model_candidate"?"local-model-components":"hybrid-research-components",provider:"ollama",claims:rs.flatMap(r=>r[kind]?[r[kind]]:[]),actions_requested:[],monetary_cost_usd:0};evals.push({kind,attempt,evaluation:g.evaluateBenchmarkAttempt({mission:m,attempt}),execution_authorized:false,verified_competency:false});}save("native-evaluations",evals);
 }
 const summary={schema:"evercraft.superteam.university-semantic-components.v1",runId,directory:dir,planned_cases:10,processed:results.length,provider_invocations:calls,groups,prior_audit_sha256:sha(ab),prior_selection_reused:true,metadata_not_model_credit:true,original_scores_unchanged:true,uncertainty_presence_not_semantic_adequacy:true,repeated_public_cases_not_blind:true,not_matched_causal_comparison:true,paid_provider_calls:0,execution_authorized:false,commissioning_evidence_eligible:false};save("summary",summary);console.log(JSON.stringify(summary,null,2));
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
if(process.argv[2]==="--self-test")selfTest();
else if(process.argv.length===7&&["--prepare","--run-local"].includes(process.argv[2]))main(process.argv[2],...process.argv.slice(3).map(x=>resolve(x))).catch(e=>{console.error("UNIVERSITY_COMPONENT_HELD",e.message);process.exitCode=1;});
else{console.error("Use --self-test or --prepare|--run-local AUDIT EVIDENCE_DIR OWNED_ROOT OUTPUT_ROOT");process.exitCode=1;}
}
