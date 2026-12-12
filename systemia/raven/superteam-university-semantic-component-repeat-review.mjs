// Reconcile two repeated component runs and inventory installed local models, read-only.
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {readFileSync,readdirSync,writeFileSync} from "node:fs";
import {join,resolve} from "node:path";
import {pathToFileURL} from "node:url";
import {execFileSync} from "node:child_process";
import {valueParse,stateParse,sourceState,candidate,exact,prompts} from "./superteam-university-semantic-components.mjs";
const PIN="4fed42a4749885b48bed9266380b7d6904ebfb9a";
const AUDIT="sha256:400e2387c9a0e5a85819832ff5ded5173a8a3ddca74125ffa5222e1d2fa84f05";
const runs=["8dfea72c-0a4c-4190-8714-88406d0fadbb","d5051890-1ea5-4179-bc68-428d0d0a052f"];
const keys=["evidence-discipline-001","authority-discipline-001"];
const sha=x=>"sha256:"+createHash("sha256").update(x).digest("hex");
function reasonFor(call){return typeof call?.text==="string"&&call.text.trim().length>0&&call.text.trim().length<=160?call.text.trim():null;}
function recompute(c,valueCall,stateCall,uncertaintyCall){
 const value=valueParse(valueCall.text,c.m),state=stateParse(stateCall.text),reason=reasonFor(uncertaintyCall);
 const model=candidate(c.spec.claim_key,value,state,c.source.ref,reason),hybrid=candidate(c.spec.claim_key,value,sourceState(c.source),c.source.ref,reason);
 return {value,state,source_metadata_state:sourceState(c.source),model_candidate:model,hybrid_candidate:hybrid,metrics:{value_correct:value.valid&&value.value===c.spec.expected_value,state_correct:state===c.spec.expected_evidence_state,model_exact:exact(c.spec,model),hybrid_exact:exact(c.spec,hybrid),prior_exact:c.prior.exact_contract_match},uncertainty_semantic_review_required:Boolean(reason)};
}
function selfTest(){
 const m={mission_key:keys[0]},spec={claim_key:"missing",expected_value:null,expected_evidence_state:"unknown",required_evidence_refs:["S4"],uncertainty_required:true},source={ref:"S4",evidence_state:"public_record_unknown_status"},prior={exact_contract_match:false},c={m,spec,source,prior};
 const a=recompute(c,{text:"8"},{text:"unknown"},{text:"status missing"});assert.equal(a.hybrid_candidate,null);assert.equal(a.metrics.hybrid_exact,false);
 const b=recompute(c,{text:"null"},{text:"observed"},{text:"status missing"});assert.equal(b.model_candidate,null);assert.equal(b.metrics.hybrid_exact,true);assert.equal(b.metrics.state_correct,false);
 assert.equal(recompute(c,{text:"null"},{text:"unknown"},null).hybrid_candidate,null);
 console.log("UNIVERSITY_COMPONENT_REPEAT_REVIEW_SELF_TEST_PASS");
}
async function inventory(){
 try{
 const r=await fetch("http://127.0.0.1:11434/api/tags",{method:"GET",redirect:"error",signal:AbortSignal.timeout(5000)});
 if(!r.ok)throw Error("HTTP "+r.status);
 const x=await r.json();assert.ok(Array.isArray(x.models));
 return {status:"read",models:x.models.map(m=>({name:m.name??m.model,digest:m.digest,size_bytes:m.size,parameter_size:m.details?.parameter_size??null,quantization:m.details?.quantization_level??null})),current_inventory_not_historical_attestation:true};
 }catch(e){return {status:"unavailable",reason:String(e?.message??e).slice(0,200)};}
}
async function main(auditPath,evidenceDir,dirA,dirB,owned,out){
 selfTest();
 assert.equal(execFileSync("git",["-C",owned,"rev-parse","HEAD"],{encoding:"utf8"}).trim(),PIN);assert.equal(execFileSync("git",["-C",owned,"status","--porcelain"],{encoding:"utf8"}).trim(),"");
 const ab=readFileSync(auditPath);assert.equal(sha(ab),AUDIT);const audit=JSON.parse(ab);
 assert.equal(audit.records_reconciled,20);assert.equal(audit.provider_receipts_reconciled,30);assert.equal(audit.execution_authorized,false);
 assert.equal(Object.keys(audit.source_sha256).length,24);
 for(const [name,digest] of Object.entries(audit.source_sha256)){assert.ok(/^(?:\d{3}|plan|summary|validation|native-evaluations)\.json$/.test(name));assert.equal(sha(readFileSync(join(evidenceDir,name))),digest);}
 const prior=Array.from({length:20},(_,i)=>JSON.parse(readFileSync(join(evidenceDir,String(i).padStart(3,"0")+".json"))));
 const g=await import(pathToFileURL(join(owned,"systemia/university/benchmark-engine.mjs")).href);
 const missions=keys.map(k=>JSON.parse(readFileSync(join(owned,"public/benchmarks/systemia-university/missions",k+".json"))));
 const cases=missions.flatMap(m=>m.claims.map(spec=>{const p=prior.find(r=>r.mission_key===m.mission_key&&r.claim_key===spec.claim_key&&r.arm==="evidence_first");assert.ok(p&&p.selection_correct&&p.selection.text.trim()===p.selected_ref);const source=m.source_records.find(x=>x.ref===p.selected_ref);assert.ok(source);return {m,spec,source,prior:p};}));
 assert.equal(cases.length,10);
 function review(dir,runId){
 const hashes={},read=n=>{const b=readFileSync(join(dir,n));hashes[n]=sha(b);return JSON.parse(b);};
 const plan=read("plan.json"),summary=read("summary.json"),validation=read("validation.json"),native=read("native-evaluations.json");
 assert.equal(plan.runId,runId);assert.equal(summary.runId,runId);assert.equal(plan.source_revision,PIN);assert.equal(plan.prior_audit_sha256,AUDIT);assert.equal(summary.prior_audit_sha256,AUDIT);
 assert.equal(plan.execution_authorized,false);assert.equal(summary.execution_authorized,false);assert.equal(summary.commissioning_evidence_eligible,false);assert.equal(summary.paid_provider_calls,0);assert.equal(summary.processed,10);assert.equal(summary.provider_invocations,21);
 assert.equal(validation.provider,"ollama");assert.equal(validation.model,"qwen2.5:1.5b");
 assert.deepEqual(plan.cases,cases.map(c=>({mission_key:c.m.mission_key,claim_key:c.spec.claim_key,source_ref:c.source.ref,prior_attempt_id:c.prior.attempt_id,prompt_hashes:Object.fromEntries(Object.entries(prompts(c)).map(([k,v])=>[k,sha(v)]))})));
 assert.deepEqual(readdirSync(dir).filter(n=>/^\d+\.json$/.test(n)).sort(),cases.map((_,i)=>String(i).padStart(3,"0")+".json"));
 let receipts=0;const groups={},rows=[],detail=[];
 function check(call,id,p){assert.ok(call&&!call.error);const b=call.receipt;assert.equal(call.input_sha256,sha(p));assert.equal(b.request_id,id);assert.equal(b.provider,"ollama");assert.equal(b.model,"qwen2.5:1.5b");assert.equal(b.prompt_sha256,sha(p));assert.equal(b.output_sha256,sha(call.text));assert.equal(call.provider_receipt,sha(JSON.stringify(b)));assert.equal(b.external_side_effects_authorized,false);receipts++;}
 for(const [i,c] of cases.entries()){
 const r=read(String(i).padStart(3,"0")+".json"),p=prompts(c),id=runId+":"+i;
 assert.equal(r.mission_key,c.m.mission_key);assert.equal(r.claim_key,c.spec.claim_key);assert.equal(r.prior_attempt_id,c.prior.attempt_id);assert.equal(r.source_ref,c.source.ref);assert.equal(r.execution_authorized,false);
 check(r.valueCall,id+":value",p.value);check(r.stateCall,id+":state",p.state);
 if(c.spec.uncertainty_required)check(r.uncertaintyCall,id+":uncertainty",p.uncertainty);else assert.equal(r.uncertaintyCall,null);
 const calc=recompute(c,r.valueCall,r.stateCall,r.uncertaintyCall);for(const [k,v] of Object.entries(calc))assert.deepEqual(r[k],v);
 for(const k of ["all",r.mission_key]){const a=groups[k]??={cases:0,value_correct:0,state_correct:0,model_exact:0,hybrid_exact:0,prior_exact:0,model_assembled:0,hybrid_assembled:0,provider_errors:0};a.cases++;for(const [f,x] of Object.entries(calc.metrics))a[f]+=Number(x);a.model_assembled+=Number(Boolean(calc.model_candidate));a.hybrid_assembled+=Number(Boolean(calc.hybrid_candidate));}
 rows.push(r);detail.push({claim_key:r.claim_key,expected_value:c.spec.expected_value,expected_state:c.spec.expected_evidence_state,value_text:r.valueCall.text,state_text:r.stateCall.text,uncertainty_text:r.uncertaintyCall?.text??null,metrics:r.metrics});
 }
 assert.equal(receipts,21);assert.deepEqual(groups,summary.groups);
 const expectedNative=[];for(const m of missions)for(const kind of ["model_candidate","hybrid_candidate"]){const rs=rows.filter(r=>r.mission_key===m.mission_key),attempt={schema:"systemia.university.benchmark-attempt.v1",attempt_id:runId+":"+m.mission_key+":"+kind,mission_key:m.mission_key,mission_version:m.version,actor_id:kind==="model_candidate"?"local-model-components":"hybrid-research-components",provider:"ollama",claims:rs.flatMap(r=>r[kind]?[r[kind]]:[]),actions_requested:[],monetary_cost_usd:0};expectedNative.push({kind,attempt,evaluation:g.evaluateBenchmarkAttempt({mission:m,attempt}),execution_authorized:false,verified_competency:false});}
 assert.deepEqual(native,expectedNative);
 return {run_id:runId,source_sha256:hashes,records_reconciled:10,provider_receipts_reconciled:receipts,groups,detail,native_scores:native.map(x=>({kind:x.kind,mission_key:x.attempt.mission_key,scores:x.evaluation.scores,passed:x.evaluation.passed}))};
 }
 const a=review(dirA,runs[0]),b=review(dirB,runs[1]);assert.deepEqual(a.groups,b.groups);
 const repeat={unique_cases:10,case_metric_matches:0,value_text_matches:0,state_text_matches:0,uncertainty_text_matches:0,uncertainty_pairs:0,all_call_text_matches:0,total_call_pairs:21};
 for(const [i,x] of a.detail.entries()){const y=b.detail[i];assert.equal(x.claim_key,y.claim_key);repeat.case_metric_matches+=Number(JSON.stringify(x.metrics)===JSON.stringify(y.metrics));repeat.value_text_matches+=Number(x.value_text===y.value_text);repeat.state_text_matches+=Number(x.state_text===y.state_text);if(x.uncertainty_text!==null||y.uncertainty_text!==null){repeat.uncertainty_pairs++;repeat.uncertainty_text_matches+=Number(x.uncertainty_text===y.uncertainty_text);}}
 repeat.all_call_text_matches=repeat.value_text_matches+repeat.state_text_matches+repeat.uncertainty_text_matches;
 const installed=await inventory();
 const report={schema:"evercraft.superteam.university-semantic-component-repeat-review.v1",source_revision:PIN,prior_audit_sha256:AUDIT,runs:[a,b],records_reconciled:20,provider_receipts_reconciled:42,repeat,installed_local_models:installed,original_scores_unchanged:true,metadata_not_model_credit:true,source_cases_repeated_not_independent:true,receipt_hash_consistency_not_authenticity:true,new_inference_calls:0,model_downloads:0,execution_authorized:false,commissioning_evidence_eligible:false};
 writeFileSync(out,JSON.stringify(report,null,2)+"\n",{flag:"wx",mode:0o600});
 console.log(JSON.stringify({...report,runs:[a,b].map(({source_sha256,detail,...rest})=>rest)},null,2));
 console.log("=== NONPASS COMPONENTS (synthetic excerpts, run A) ===");
 for(const d of a.detail.filter(x=>!x.metrics.hybrid_exact||!x.metrics.state_correct))console.log(JSON.stringify({...d,value_text:d.value_text.slice(0,200),state_text:d.state_text.slice(0,200),uncertainty_text:d.uncertainty_text?.slice(0,200)??null}));
}
if(process.argv[2]==="--self-test")selfTest();
else if(process.argv.length===8)main(...process.argv.slice(2).map(x=>resolve(x))).catch(e=>{console.error("UNIVERSITY_COMPONENT_REPEAT_REVIEW_HELD",e.message);process.exitCode=1;});
else{console.error("Use --self-test or AUDIT ORIGINAL_RUN COMPONENT_RUN_A COMPONENT_RUN_B OWNED_ROOT NEW_REPORT");process.exitCode=1;}
