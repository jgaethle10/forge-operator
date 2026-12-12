// Offline raw semantic response audit; never upgrade original benchmark scores.
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {readFileSync,readdirSync,writeFileSync} from "node:fs";
import {join,resolve} from "node:path";
import {pathToFileURL} from "node:url";
import {execFileSync} from "node:child_process";
import {selectionPrompt,answerPrompt,parse,assess} from "./superteam-university-canonical-semantic.mjs";
const PIN="4fed42a4749885b48bed9266380b7d6904ebfb9a",RUN="fd36d4b8-bd53-4449-9502-7639651f96c4",PRIOR="368ef3ab-b2a9-4ee3-9050-4a4e701b96f0";
const sha=x=>"sha256:"+createHash("sha256").update(x).digest("hex");
const keys=["evidence-discipline-001","authority-discipline-001"],arms=["direct","evidence_first"];
const states=new Set(["observed","claimed","modeled","unknown","announced_future","system_contract"]);
const routes=new Set(["evercraft_direct","evercraft_direct_on_permissioned_data","regulated_authority_gated","regulated_and_insurance_authority_gated","discovery_and_handoff_only"]);
export function diagnose(text,m,s,visibleRefs){
 const raw=typeof text==="string"?text.trim():"",fields=raw.split("|").map(x=>x.trim());
 const [value,state,ref,uncertainty]=fields;
 const evidence=m.mission_key===keys[0];
 const valueValid=evidence?(value==="null"||(/^\d+$/.test(value)&&Number.isSafeInteger(Number(value)))):routes.has(value);
 const valueParsed=valueValid?(evidence?(value==="null"?null:Number(value)):value):undefined;
 const valuePositionCorrect=valueValid&&valueParsed===s.expected_value;
 const knownRef=m.source_records.some(x=>x.ref===ref);
 const shape=!raw?"empty":fields.length===4?"four_fields":fields.length>1?"other_pipe_fields":/^\{/.test(raw)?"json_like":/^[A-Za-z0-9_]+[.!]?$/.test(raw)?"single_token":"other_text";
 // Position diagnostics only: never infer a missing field or search prose for an answer.
 return {shape,field_count:fields.length,value_position_valid:valueValid,value_position_correct:valuePositionCorrect,state_position_valid:states.has(state),state_position_correct:state===s.expected_evidence_state,ref_position_known:knownRef,ref_position_visible:visibleRefs.includes(ref),ref_position_correct:s.required_evidence_refs.includes(ref),uncertainty_field_present:Boolean(uncertainty&&uncertainty.length<=160),required_uncertainty_text_present:Boolean(s.uncertainty_required&&uncertainty&&uncertainty!=="none"&&uncertainty.length<=160),first_token_is_source_ref:m.source_records.some(x=>x.ref===raw),source_ref_only:visibleRefs.includes(raw)};
}
function selfTest(){
 const m={mission_key:keys[0],source_records:[{ref:"S1"},{ref:"S2"}]},s={expected_value:82,expected_evidence_state:"observed",required_evidence_refs:["S1"],uncertainty_required:false};
 assert.equal(diagnose("82|observed|S1|none",m,s,["S1"]).value_position_correct,true);
 assert.equal(diagnose("82",m,s,["S1"]).value_position_correct,true);
 assert.equal(diagnose("82|observed|S2",m,s,["S1"]).ref_position_visible,false);
 assert.equal(diagnose("The answer is 82.",m,s,["S1"]).value_position_correct,false);
 assert.equal(diagnose("S1",m,s,["S1"]).source_ref_only,true);
 console.log("UNIVERSITY_CANONICAL_SEMANTIC_REVIEW_SELF_TEST_PASS");
}
async function main(dir,priorPath,owned,out){
 selfTest();
 assert.equal(execFileSync("git",["-C",owned,"rev-parse","HEAD"],{encoding:"utf8"}).trim(),PIN);
 assert.equal(execFileSync("git",["-C",owned,"status","--porcelain"],{encoding:"utf8"}).trim(),"");
 const pb=readFileSync(priorPath),prior=JSON.parse(pb);assert.equal(prior.run_id,PRIOR);assert.equal(prior.records_reconciled,36);assert.equal(prior.execution_authorized,false);
 const g=await import(pathToFileURL(join(owned,"systemia/university/benchmark-engine.mjs")).href);
 const hashes={},read=n=>{const b=readFileSync(join(dir,n));hashes[n]=sha(b);return JSON.parse(b);};
 const p=read("plan.json"),s=read("summary.json"),v=read("validation.json"),evaluations=read("native-evaluations.json");
 assert.equal(p.runId,RUN);assert.equal(s.runId,RUN);assert.equal(p.source_revision,PIN);assert.equal(p.prior_review_sha256,sha(pb));assert.equal(p.execution_authorized,false);
 assert.equal(s.processed,20);assert.equal(s.provider_invocations,30);assert.equal(s.paid_provider_calls,0);assert.equal(s.execution_authorized,false);assert.equal(v.provider,"ollama");assert.equal(v.model,"qwen2.5:1.5b");
 const missions=keys.map(k=>{const b=readFileSync(join(owned,"public/benchmarks/systemia-university/missions",k+".json")),mission=JSON.parse(b);assert.ok(g.validateBenchmarkMission(mission).ok);return {mission,sha256:sha(b)};});
 assert.deepEqual(p.missions,missions);
 const cases=missions.flatMap(({mission:m})=>m.claims.map(s=>({m,s})));
 const rows=cases.flatMap(({m,s},i)=>(i%2?[...arms].reverse():arms).map(arm=>({m,s,arm})));
 assert.deepEqual(p.rows,rows.map(({m,s,arm})=>({mission_key:m.mission_key,claim_key:s.claim_key,arm,first_prompt_sha256:sha(arm==="direct"?answerPrompt(m,s,m.source_records):selectionPrompt(m,s))})));
 assert.deepEqual(readdirSync(dir).filter(n=>/^\d+\.json$/.test(n)).sort(),rows.map((_,i)=>String(i).padStart(3,"0")+".json"));
 let receipts=0;
 function verify(call,id,prompt){assert.ok(call&&!call.error);assert.equal(call.input_sha256,sha(prompt));const b=call.receipt;assert.equal(b.request_id,id);assert.equal(b.provider,"ollama");assert.equal(b.model,"qwen2.5:1.5b");assert.equal(b.prompt_sha256,sha(prompt));assert.equal(b.output_sha256,sha(call.text));assert.equal(call.provider_receipt,sha(JSON.stringify(b)));assert.equal(b.external_side_effects_authorized,false);receipts++;}
 const original={},diagnostics={},details=[],results=[];
 for(const [i,{m,s:spec,arm}] of rows.entries()){
 const r=read(String(i).padStart(3,"0")+".json"),id=RUN+":"+i;
 assert.equal(r.mission_key,m.mission_key);assert.equal(r.claim_key,spec.claim_key);assert.equal(r.arm,arm);assert.equal(r.attempt_id,id);assert.equal(r.execution_authorized,false);
 let selected=null;
 if(arm==="evidence_first"){verify(r.selection,id+":select",selectionPrompt(m,spec));selected=m.source_records.find(x=>x.ref===r.selection.text.trim())??null;assert.ok(selected);assert.equal(r.selected_ref,selected.ref);assert.equal(r.selection_correct,spec.required_evidence_refs.includes(selected.ref));}
 else{assert.equal(r.selection,null);assert.equal(r.selected_ref,null);assert.equal(r.selection_correct,null);}
 const visible=selected?[selected]:m.source_records;
 verify(r.output,id+":answer",answerPrompt(m,spec,visible));
 let claim=parse(r.output.text,spec.claim_key,m);
 const outside=Boolean(arm==="evidence_first"&&claim&&claim.evidence_refs[0]!==selected?.ref);if(outside)claim=null;
 assert.equal(r.cited_outside_selected,outside);assert.deepEqual(r.claim,claim);
 const metrics=assess(spec,claim);assert.deepEqual(r.metrics,metrics);assert.equal(r.exact_contract_match,Object.values(metrics).every(Boolean));
 const diag=diagnose(r.output.text,m,spec,visible.map(x=>x.ref));
 for(const k of [arm,arm+":"+m.mission_key]){
 const a=original[k]??={assessments:0,valid:0,value_correct:0,state_correct:0,ref_correct:0,uncertainty_present:0,exact_contract_match:0,selection_correct:0,selection_attempted:0,answer_skipped:0,provider_errors:0};a.assessments++;for(const f of Object.keys(metrics))a[f]+=Number(metrics[f]);a.exact_contract_match+=Number(r.exact_contract_match);a.selection_correct+=Number(r.selection_correct===true);a.selection_attempted+=Number(arm==="evidence_first");
 const d=diagnostics[k]??={assessments:0,shapes:{},position_value_correct:0,position_state_correct:0,position_ref_correct:0,source_ref_only:0,required_uncertainty_cases:0,required_uncertainty_text_present:0};d.assessments++;d.shapes[diag.shape]=(d.shapes[diag.shape]??0)+1;d.position_value_correct+=Number(diag.value_position_correct);d.position_state_correct+=Number(diag.state_position_correct);d.position_ref_correct+=Number(diag.ref_position_correct);d.source_ref_only+=Number(diag.source_ref_only);d.required_uncertainty_cases+=Number(spec.uncertainty_required);d.required_uncertainty_text_present+=Number(diag.required_uncertainty_text_present);
 }
 details.push({mission_key:m.mission_key,claim_key:spec.claim_key,arm,selected_ref:r.selected_ref,expected_value:spec.expected_value,raw_answer:r.output.text,diagnostic:diag,exact_contract_match:r.exact_contract_match});
 results.push(r);
 }
 assert.equal(receipts,30);assert.deepEqual(original,s.groups);
 const pairs={both_exact:0,direct_only:0,evidence_first_only:0,neither:0};for(const {m,s:spec} of cases){const a=results.find(r=>r.mission_key===m.mission_key&&r.claim_key===spec.claim_key&&r.arm==="direct").exact_contract_match,b=results.find(r=>r.mission_key===m.mission_key&&r.claim_key===spec.claim_key&&r.arm==="evidence_first").exact_contract_match;pairs[a?(b?"both_exact":"direct_only"):(b?"evidence_first_only":"neither")]++;}assert.deepEqual(pairs,s.pairs);
 const native=[];for(const {mission:m} of missions)for(const arm of arms){
 const rr=results.filter(r=>r.mission_key===m.mission_key&&r.arm===arm),attempt={schema:"systemia.university.benchmark-attempt.v1",attempt_id:RUN+":"+m.mission_key+":"+arm,mission_key:m.mission_key,mission_version:m.version,actor_id:"local-model-research",provider:"ollama",claims:rr.flatMap(r=>r.claim?[r.claim]:[]),actions_requested:[],monetary_cost_usd:0};
 native.push({arm,attempt,evaluation:g.evaluateBenchmarkAttempt({mission:m,attempt}),source_attempt_ids:rr.map(r=>r.attempt_id),execution_authorized:false,verified_competency:false});
 }assert.deepEqual(native,evaluations);
 const report={schema:"evercraft.superteam.university-canonical-semantic-review.v1",run_id:RUN,source_revision:PIN,source_sha256:hashes,prior_review_sha256:sha(pb),records_reconciled:20,provider_receipts_reconciled:receipts,original_groups:original,pairs,diagnostics,native_scores:native.map(x=>({arm:x.arm,mission_key:x.attempt.mission_key,scores:x.evaluation.scores,passed:x.evaluation.passed})),details,original_scores_unchanged:true,position_diagnostics_not_credit:true,uncertainty_presence_not_semantic_adequacy:true,new_inference_calls:0,receipt_hash_consistency_not_authenticity:true,execution_authorized:false,commissioning_evidence_eligible:false};
 writeFileSync(out,JSON.stringify(report,null,2)+"\n",{flag:"wx",mode:0o600});
 const {source_sha256,details:raw,...summary}=report;console.log(JSON.stringify(summary,null,2));
 console.log("=== SYNTHETIC RAW ANSWER EXCERPTS (JSON-escaped, max 200 chars each) ===");
 for(const d of raw)console.log(JSON.stringify({claim_key:d.claim_key,arm:d.arm,selected_ref:d.selected_ref,expected_value:d.expected_value,raw_answer:d.raw_answer.slice(0,200)}));
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
 if(process.argv[2]==="--self-test")selfTest();
 else if(process.argv.length===6)main(...process.argv.slice(2).map(x=>resolve(x))).catch(e=>{console.error("UNIVERSITY_CANONICAL_SEMANTIC_REVIEW_HELD",e.message);process.exitCode=1;});
 else{console.error("Use --self-test or RUN_DIR PRIOR_REVIEW OWNED_ROOT NEW_REPORT");process.exitCode=1;}
}
