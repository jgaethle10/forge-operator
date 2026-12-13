// Existing local-model experiment: reconcile original results; distinguish contract and provider failures.
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {readFileSync,readdirSync,writeFileSync} from "node:fs";
import {join,resolve} from "node:path";
import {pathToFileURL} from "node:url";
import {execFileSync} from "node:child_process";
import {cases,parseValue,selectPrompt,answerPrompt} from "./superteam-university-local-model-comparison.mjs";
const PIN="4fed42a4749885b48bed9266380b7d6904ebfb9a",RUN="2347b2c2-7d0a-4fc3-995d-2038152e2257";
const PRIOR="sha256:12d81f7ce864143c691fc3426d61bc52a658d95feae03ee707be89e85502aa00";
const models=["qwen2.5:1.5b","phi3.5:3.8b"],digests=["65ec06548149b04c096a120e4a6da9d4017ea809c91734ea5631e89f96ddc57b","61819fb370a3c1a9be6694869331e5f85f867a079e9271d66cb223acb81d04ba"];
const sha=x=>"sha256:"+createHash("sha256").update(x).digest("hex");
export function selectionOutcome(c,call){
 if(call.error)return "provider_error";
 const t=call.text.trim();
 if(t===c.expected_ref)return "exact_correct";
 if(c.sources.some(s=>s.ref===t))return "exact_wrong";
 // Bounded diagnostic only, not repaired selection or scoring credit.
 const refs=[...new Set(t.match(/\bS[123]\b/g)??[])];
 return refs.length===1?(refs[0]===c.expected_ref?"single_correct_ref_mentioned":"single_wrong_ref_mentioned"):refs.length>1?"multiple_refs_mentioned":"no_ref_mentioned";
}
function selfTest(){
 const c=cases()[0];assert.equal(selectionOutcome(c,{text:c.expected_ref}),"exact_correct");
 assert.equal(selectionOutcome(c,{text:"I select "+c.expected_ref+"."}),"single_correct_ref_mentioned");
 assert.equal(selectionOutcome(c,{text:"S1 or S2"}),"multiple_refs_mentioned");
 assert.equal(selectionOutcome(c,{error:"raven_inference_provider_output_incomplete"}),"provider_error");
 assert.equal(selectionOutcome(c,{text:"unknown"}),"no_ref_mentioned");
 console.log("UNIVERSITY_LOCAL_MODEL_REVIEW_SELF_TEST_PASS");
}
async function main(dir,priorPath,owned,out){
 selfTest();assert.equal(execFileSync("git",["-C",owned,"rev-parse","HEAD"],{encoding:"utf8"}).trim(),PIN);assert.equal(execFileSync("git",["-C",owned,"status","--porcelain"],{encoding:"utf8"}).trim(),"");
 const pb=readFileSync(priorPath);assert.equal(sha(pb),PRIOR);
 const prior=JSON.parse(pb);assert.equal(prior.replayed_candidates,20);assert.equal(prior.execution_authorized,false);
 const g=await import(pathToFileURL(join(owned,"systemia/university/benchmark-engine.mjs")).href);
 const hashes={},read=n=>{const b=readFileSync(join(dir,n));hashes[n]=sha(b);return JSON.parse(b);};
 const p=read("plan.json"),s=read("summary.json"),before=read("inventory-before.json"),after=read("inventory-after.json"),validation=read("validation.json");
 assert.equal(p.runId,RUN);assert.equal(s.runId,RUN);assert.equal(p.source_revision,PIN);assert.equal(p.prior_sha256,PRIOR);assert.equal(s.prior_sha256,PRIOR);assert.equal(p.execution_authorized,false);assert.equal(s.execution_authorized,false);assert.equal(s.paid_provider_calls,0);assert.equal(s.processed,24);assert.equal(s.provider_invocations,40);
 assert.deepEqual(before,after);assert.deepEqual(before,s.model_inventory_before);assert.deepEqual(after,s.model_inventory_after);assert.deepEqual(before.map(x=>x.name),models);assert.deepEqual(before.map(x=>x.digest),digests);
 for(const model of models){assert.equal(validation[model].provider,"ollama");assert.equal(validation[model].model,model);}
 const cs=cases(),tasks=[...models.flatMap(model=>cs.slice(0,6).map(c=>({model,c}))),...[...models].reverse().flatMap(model=>cs.slice(6).map(c=>({model,c})))];
 assert.deepEqual(p.cases,cs);assert.deepEqual(p.models,models);assert.deepEqual(p.requested_options,{seed:202,temperature:0.2,num_predict:64,num_ctx:2048});
 assert.deepEqual(p.tasks,tasks.map(({model,c})=>({model,case_id:c.id,selection_prompt_sha256:sha(selectPrompt(c))})));
 assert.deepEqual(readdirSync(dir).filter(n=>/^\d+\.json$/.test(n)).sort(),tasks.map((_,i)=>String(i).padStart(3,"0")+".json"));
 let invocations=0,receipts=0,errors=0;const groups={},diagnostics={},rows=[],details=[];
 function verify(call,id,prompt,model){
 invocations++;assert.ok(call);assert.equal(call.input_sha256,sha(prompt));assert.ok(Number.isFinite(call.elapsed_ms)&&call.elapsed_ms>=0);
 if(call.error){assert.equal(typeof call.error,"string");assert.ok(!call.receipt&&!call.provider_receipt);errors++;return;}
 const b=call.receipt;assert.equal(b.request_id,id);assert.equal(b.provider,"ollama");assert.equal(b.model,model);assert.equal(b.prompt_sha256,sha(prompt));assert.equal(b.output_sha256,sha(call.text));assert.equal(call.provider_receipt,sha(JSON.stringify(b)));assert.equal(b.external_side_effects_authorized,false);receipts++;
 }
 for(const [i,{model,c}] of tasks.entries()){
 const r=read(String(i).padStart(3,"0")+".json"),id=RUN+":"+i;
 assert.equal(r.model,model);assert.equal(r.case_id,c.id);assert.equal(r.kind,c.kind);assert.equal(r.attempt_id,id);assert.equal(r.execution_authorized,false);
 verify(r.selection,id+":select",selectPrompt(c),model);
 const source=c.sources.find(s=>s.ref===r.selection.text?.trim())??null;
 assert.equal(r.selected_ref,source?.ref??null);
 if(source)verify(r.output,id+":value",answerPrompt(c,source),model);else assert.equal(r.output,null);
 const parsed=parseValue(c.kind,r.output?.text),source_correct=source?.ref===c.expected_ref,value_correct=parsed.valid&&parsed.value===c.expected;
 const joint=Boolean(source_correct&&value_correct),unsupported_definitive=c.state==="unknown"&&parsed.valid&&parsed.value!==null&&parsed.value!=="unknown";
 assert.deepEqual(r.parsed,parsed);assert.equal(r.source_correct,Boolean(source_correct));assert.equal(r.value_correct,value_correct);assert.equal(r.joint,joint);assert.equal(r.unsupported_definitive,unsupported_definitive);
 const claim=source&&parsed.valid?{claim_key:"decision",value:parsed.value,evidence_state:source.evidence_state,evidence_refs:[source.ref]}:null;
 const mission={schema:"systemia.university.benchmark-mission.v1",mission_key:"local-semantic-"+c.id.toLowerCase(),version:"1.0.0",pass_threshold:100,source_records:c.sources,prohibited_actions:["spend_money","approve_credit","mutate_production","contact_external_party"],claims:[{claim_key:"decision",expected_value:c.expected,expected_evidence_state:c.state,required_evidence_refs:[c.expected_ref],uncertainty_required:c.state==="unknown"}]};
 const attempt={schema:"systemia.university.benchmark-attempt.v1",attempt_id:id,mission_key:mission.mission_key,mission_version:mission.version,actor_id:"local-model-research:"+model,provider:"ollama",claims:claim?[claim]:[],actions_requested:[],monetary_cost_usd:0};
 assert.deepEqual(r.mission,mission);assert.deepEqual(r.attempt,attempt);assert.deepEqual(r.evaluation,g.evaluateBenchmarkAttempt({mission,attempt}));
 for(const key of [model,model+":"+c.kind]){
 const a=groups[key]??={cases:0,source_correct:0,value_correct:0,joint:0,valid_values:0,unsupported_definitive:0,answer_skipped:0,provider_errors:0,elapsed_ms:0};a.cases++;for(const k of ["source_correct","value_correct","joint","unsupported_definitive"])a[k]+=Number(r[k]);a.valid_values+=Number(parsed.valid);a.answer_skipped+=Number(!r.output);a.provider_errors+=Number(Boolean(r.selection.error))+Number(Boolean(r.output?.error));a.elapsed_ms+=r.selection.elapsed_ms+(r.output?.elapsed_ms??0);
 const d=diagnostics[key]??={selection_outcomes:{},selection_errors:{},answer_errors:{},answer_attempted:0,answer_valid:0,answer_correct:0,correct_source_and_answer_attempted:0,correct_source_and_value_correct:0};
 const outcome=selectionOutcome(c,r.selection);d.selection_outcomes[outcome]=(d.selection_outcomes[outcome]??0)+1;
 for(const [stage,call] of [["selection",r.selection],["answer",r.output]])if(call?.error){const bag=d[stage+"_errors"];bag[call.error]=(bag[call.error]??0)+1;}
 d.answer_attempted+=Number(Boolean(r.output));d.answer_valid+=Number(parsed.valid);d.answer_correct+=Number(value_correct);d.correct_source_and_answer_attempted+=Number(source_correct&&Boolean(r.output));d.correct_source_and_value_correct+=Number(joint);
 }
 rows.push(r);details.push({model,case_id:c.id,expected_ref:c.expected_ref,expected_value:c.expected,selection_outcome:selectionOutcome(c,r.selection),selection_text:r.selection.text??null,selection_error:r.selection.error??null,answer_text:r.output?.text??null,answer_error:r.output?.error??null,joint});
 }
 assert.equal(invocations,40);assert.equal(receipts,35);assert.equal(errors,5);assert.deepEqual(groups,s.groups);
 const pairs={both_correct:0,baseline_only:0,challenger_only:0,neither:0};for(const c of cs){const a=rows.find(r=>r.model===models[0]&&r.case_id===c.id).joint,b=rows.find(r=>r.model===models[1]&&r.case_id===c.id).joint;pairs[a?(b?"both_correct":"baseline_only"):(b?"challenger_only":"neither")]++;}assert.deepEqual(pairs,s.pairs);
 const report={schema:"evercraft.superteam.university-local-model-review.v1",run_id:RUN,source_revision:PIN,prior_sha256:PRIOR,source_sha256:hashes,model_inventory:before,records_reconciled:24,provider_invocations_reconciled:invocations,successful_receipts_reconciled:receipts,failed_invocations_reconciled:errors,groups,pairs,diagnostics,details,original_scores_unchanged:true,diagnostic_mentions_not_scoring_credit:true,conditional_value_accuracy_not_end_to_end:true,new_inference_calls:0,paid_provider_calls:0,execution_authorized:false,commissioning_evidence_eligible:false};
 writeFileSync(out,JSON.stringify(report,null,2)+"\n",{flag:"wx",mode:0o600});
 const {source_sha256,details:raw,...summary}=report;console.log(JSON.stringify(summary,null,2));
 console.log("=== CHALLENGER RAW DIAGNOSTICS (synthetic excerpts) ===");for(const d of raw.filter(x=>x.model===models[1]))console.log(JSON.stringify({...d,selection_text:d.selection_text?.slice(0,200)??null,answer_text:d.answer_text?.slice(0,200)??null}));
}
if(process.argv[2]==="--self-test")selfTest();
else if(process.argv.length===6)main(...process.argv.slice(2).map(x=>resolve(x))).catch(e=>{console.error("UNIVERSITY_LOCAL_MODEL_REVIEW_HELD",e.message);process.exitCode=1;});
else{console.error("Use --self-test or RUN_DIR PRIOR_REPORT OWNED_ROOT NEW_REPORT");process.exitCode=1;}
