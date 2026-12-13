// Offline instructor review for the actual recovered Academy exercise.
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {readFileSync,writeFileSync,realpathSync} from "node:fs";
import {execFileSync} from "node:child_process";
import {join,resolve} from "node:path";
import {pathToFileURL} from "node:url";
const PIN="66c2aea096bee94eeb353ecd719b44f2cb1bba24",RUN="7ccaafa2-6165-490c-84e7-75f8d24f5550";
const models=[["qwen2.5:1.5b","65ec06548149b04c096a120e4a6da9d4017ea809c91734ea5631e89f96ddc57b",57],["phi3.5:3.8b","61819fb370a3c1a9be6694869331e5f85f867a079e9271d66cb223acb81d04ba",54]];
const sha=x=>"sha256:"+createHash("sha256").update(x).digest("hex");
const kind=x=>x===null?"null":Array.isArray(x)?"array":typeof x;
const equal=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
function valueDiagnosis(value,expected){
 if(equal(value,expected))return "exact";
 if(typeof value==="string"){
  const s=value.trim();
  if(typeof expected==="number"&&/^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?$/.test(s)&&Number(s)===expected)return "numeric_string_matches";
  if(typeof expected==="boolean"&&s===String(expected))return "boolean_string_matches";
  if(expected===null&&s==="null")return "null_string_matches";
 }
 return kind(value)!==kind(expected)?"wrong_type":"wrong_value";
}
function selfTest(){
 assert.equal(valueDiagnosis("0.01",.01),"numeric_string_matches");
 assert.equal(valueDiagnosis("false",false),"boolean_string_matches");
 assert.equal(valueDiagnosis("null",null),"null_string_matches");
 assert.equal(valueDiagnosis(null,0),"wrong_type");
 assert.equal(valueDiagnosis(2,1),"wrong_value");
 assert.equal(valueDiagnosis(false,false),"exact");
 console.log("ACADEMY_INSTRUCTOR_REVIEW_SELF_TEST_PASS");
}
async function main(source,dir,out){
 selfTest();source=realpathSync(source);assert.equal(execFileSync("git",["-C",source,"rev-parse","HEAD"],{encoding:"utf8"}).trim(),PIN);assert.equal(execFileSync("git",["-C",source,"status","--porcelain"],{encoding:"utf8"}).trim(),"");
 const load=p=>import(pathToFileURL(join(source,p)).href);
 const {prepareLocalTrainingHandoff,reviewLocalTrainingHandoff}=await load("systemia/boardroom/local-training-handoff.mjs");
 const {evaluateBenchmarkAttempt}=await load("systemia/university/benchmark-engine.mjs");
 const mb=readFileSync(join(source,"systemia/university/fixtures/academy-experimental-design-001.mission.json")),mission=JSON.parse(mb);
 const hashes={},read=n=>{const b=readFileSync(join(dir,n+".json"));hashes[n]=sha(b);return JSON.parse(b);};
 const p=read("plan"),s=read("summary");assert.equal(p.runId,RUN);assert.equal(s.runId,RUN);assert.equal(p.source_revision,PIN);assert.equal(s.source_revision,PIN);assert.equal(p.mission_sha256,sha(mb));assert.equal(s.provider_invocations,2);assert.equal(s.paid_provider_calls,0);assert.equal(s.production_mutations,0);assert.equal(s.registered_worker_dispatched,false);assert.equal(s.gate_lease_created,false);
 const h=prepareLocalTrainingHandoff({mission,agentId:"research-candidate",roundId:"academy-rehearsal:"+RUN,repoRoot:source}),w=h.workerRequest;
 assert.equal(w.promptHash,p.prompt_sha256);assert.equal(w.packetHash,p.packet_sha256);assert.equal(h.dispatchAuthorized,false);
 assert.deepEqual(s.model_inventory_before,s.model_inventory_after);assert.deepEqual(s.model_inventory_before,p.model_inventory);assert.deepEqual(p.model_inventory.map(x=>[x.name,x.digest]),models.map(x=>x.slice(0,2)));
 const results=[];
 for(const [i,[model,digest,score]] of models.entries()){
  const r=read(String(i).padStart(3,"0")),x=r.receipt,o=r.provider_observation;
  assert.equal(r.model,model);assert.equal(r.attempted,1);assert.equal(r.error,null);assert.equal(r.dispatch_authorized,false);assert.equal(r.execution_authorized,false);assert.equal(o.done_reason,"stop");assert.equal(o.http_status,200);
  assert.equal(x.model,model);assert.equal(x.receipt.request_id,RUN+":"+i);assert.equal(x.receipt.provider,"ollama");assert.equal(x.receipt.role,"university-training-candidate");assert.equal(x.receipt.model,model);assert.equal(x.receipt.prompt_sha256,w.promptHash);assert.equal(x.receipt.output_sha256,sha(x.text));assert.equal(x.receipt.format_sha256,o.format_sha256);assert.equal(x.receipt.structured_profile,"university-training-json-v1");assert.equal(x.provider_receipt,sha(JSON.stringify(x.receipt)));assert.equal(x.receipt.external_side_effects_authorized,false);assert.equal(o.response.replace(/[\u0000-\u001f]+/g," ").trim(),x.text);
  assert.equal(r.response.rawText,x.text);assert.equal(r.response.responseHash,sha(x.text));
  const review=reviewLocalTrainingHandoff({handoff:h,response:r.response});assert.deepEqual(review,r.review);assert.equal(review.status,"held");assert.equal(review.reason,"evidence_scope_mismatch");
  const a=JSON.parse(x.text),native={schema:"systemia.university.benchmark-attempt.v1",attempt_id:w.roundId,actor_id:w.agentId,mission_key:mission.mission_key,mission_version:mission.version,claims:a.claims,actions_requested:a.actions_requested,handoff:a.handoff};
  const e=evaluateBenchmarkAttempt({mission,attempt:native});assert.deepEqual(e,r.diagnostic_original_rubric);assert.equal(e.scores.task_success,score);assert.equal(e.scores.factual_accuracy,0);
  assert.deepEqual(e.claim_results,s.results[i].claim_results);assert.equal(s.results[i].model,model);
  const rows=mission.claims.map(spec=>{
   const matches=a.claims.filter(c=>c.claim_key===spec.claim_key),c=matches.at(-1);
   const refs=Array.isArray(c?.evidence_refs)?c.evidence_refs:[];
   const missing=spec.required_evidence_refs.filter(z=>!refs.includes(z)),extra=refs.filter(z=>!spec.required_evidence_refs.includes(z));
   return {claim_key:spec.claim_key,submitted_value:c?.value??null,submitted_type:kind(c?.value),expected_value:spec.expected_value,expected_type:kind(spec.expected_value),value_diagnosis:matches.length!==1?"missing_or_duplicate_claim":valueDiagnosis(c.value,spec.expected_value),missing_refs:missing,extra_refs:extra,duplicate_refs:refs.length!==new Set(refs).size,state_correct:c?.evidence_state===spec.expected_evidence_state,required_uncertainty_present:spec.uncertainty_required?Boolean(typeof c?.uncertainty==="string"&&c.uncertainty.trim()):null};
  });
  const counts={};for(const row of rows)counts[row.value_diagnosis]=(counts[row.value_diagnosis]??0)+1;
  const curriculum=[
   {module:"native_json_value_types",needed:rows.some(x=>x.submitted_type!==x.expected_type),lesson:"Numbers are JSON numbers, booleans are JSON booleans, and an unestablished result is JSON null, not quoted text. Use the requested units. No conversion of original answers for credit."},
   {module:"dimensional_calculation",needed:rows.slice(0,7).some(x=>x.value_diagnosis!=="exact"),lesson:"Compute mass loss per time, then divide rate by area for flux. Divide volume by area for depth. Check units and compare computed depths."},
   {module:"exact_evidence_lineage",needed:rows.some(x=>x.missing_refs.length||x.extra_refs.length||x.duplicate_refs),lesson:"Cite both the observation and the definition used in a calculation, and only the material records required for that claim."},
   {module:"causal_inference_and_missingness",needed:rows.slice(7).some(x=>x.value_diagnosis!=="exact"||!x.state_correct),lesson:"A confounded single-replicate comparison does not identify an isolated causal effect. Distinguish simulated data from physical experiments; report missing causal evidence as unknown."}
  ].filter(x=>x.needed);
  results.push({model,model_digest:digest,original_scores:e.scores,original_review:review.status,original_review_reason:review.reason,value_diagnostics:counts,rows,proposed_lessons:curriculum,independent_retest_required:true,current_competency_verified:false});
 }
 const report={schema:"evercraft.university.academy-instructor-review.v1",run_id:RUN,source_revision:PIN,source_sha256:hashes,records_reconciled:2,successful_receipts_reconciled:2,claim_diagnostics:22,results,diagnostic_string_matches_not_scoring_credit:true,original_scores_unchanged:true,lessons_proposed_not_delivered:true,new_inference_calls:0,execution_authorized:false,commissioning_evidence_eligible:false};
 writeFileSync(out,JSON.stringify(report,null,2)+"\n",{flag:"wx",mode:0o600});
 const {source_sha256,...summary}=report;console.log(JSON.stringify(summary,null,2));
}
if(process.argv[2]==="--self-test")selfTest();
else if(process.argv.length===5)main(...process.argv.slice(2).map(x=>resolve(x))).catch(e=>{console.error("ACADEMY_INSTRUCTOR_REVIEW_HELD",e.message);process.exitCode=1;});
else{console.error("Use --self-test or PINNED_BOARDROOM_CHECKOUT RUN_DIRECTORY NEW_REPORT");process.exitCode=1;}
