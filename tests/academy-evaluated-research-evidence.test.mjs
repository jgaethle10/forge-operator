import test from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {createRavenTeamReviewExecutor} from "../systemia/raven/team-review-runtime.mjs";
import {classifyResearchEvidence} from "../systemia/university/evaluated-research-evidence.mjs";
const hash=s=>"sha256:"+createHash("sha256").update(s).digest("hex");
const request=()=>({schema:"evercraft.nexus.team-review.request.v1",request_id:"fixture",mission_key:"fixture",work_key:"fixture",work_type:"research",requested_team:"commissioned",review_profile:"academy_research_v1",objective:"Synthetic plan review",experimental_plan:{schema:"evercraft.research.experimental-plan.v1",geometry:"vertical_sided_water_container",factors:{area_cm2:"varied",depth_cm:"fixed",volume_cm3:"fixed"},conditions:[{area_cm2:100,depth_cm:1,volume_cm3:100},{area_cm2:200,depth_cm:1,volume_cm3:100}],metrics:["mass_loss_rate_g_per_h"],replicates_per_condition:1,environment:{temperature:"controlled",humidity:"unknown",airflow:"unknown"}},constraints:Object.fromEntries(["internal_analysis_only","read_only","no_external_messages","no_publication","no_deployment","no_purchase","no_payment","no_account_changes","no_credential_return","local_only"].map(k=>[k,true]))});
async function fixture(fail){
 const q=request();
 const execute=createRavenTeamReviewExecutor({inferenceAdapter:{local_only_constraint_supported:true,async infer(x){
 if(x.role===fail)throw Error("synthetic abort");
 return {text:"Synthetic unverified draft",provider:"ollama"};
 }}});
 return {q,r:await execute(q)};
}
test("completed evidence is reproducibly classified without authorizing memory, science or training",async()=>{
 const {q,r}=await fixture();const before=JSON.stringify({q,r});
 const e=classifyResearchEvidence(q,r);
 assert.deepEqual(e,classifyResearchEvidence(q,r));
 assert.equal(JSON.stringify({q,r}),before);
 assert.equal(e.integrity,"receipt_and_deterministic_readback_consistent");
 assert.equal(e.source_receipt_sha256,r.raven_receipt.receipt_hash);
 assert.equal(e.provenance,"caller_supplied_not_authenticated");
 assert.equal(e.request_objective_receipt_bound,false);
 assert.equal(e.entries.filter(x=>x.classification==="hypothetical_design").length,2);
 assert.equal(e.entries.filter(x=>x.classification==="unverified_model_draft").length,7);
 assert.equal(e.entries.filter(x=>x.classification==="deterministic_rule_output").length,1);
 for(const k of ["human_verified","trusted_memory_admission","training_authorized","execution_authorized","external_side_effects_authorized"])assert.equal(e[k],false);
 const {receipt_hash,...core}=e;assert.equal(receipt_hash,hash(JSON.stringify(core)));
});
for(const [name,tamper] of [
 ["synthesis",r=>r.summary+=" changed"],
 ["role",r=>r.results[0].text+=" changed"],
 ["context",r=>r.context_evidence[0].prompt_bytes++],
 ["correction",r=>r.geometry_correction_review.candidates[0].plan.conditions[1].volume_cm3++],
 ["disposition",r=>r.protocol_disposition.execution_authorized=true],
 ["receipt",r=>r.raven_receipt.scientific_validation="verified"],
 ["role order",r=>r.results.reverse()]
])test("rejects altered "+name,async()=>{
 const {q,r}=await fixture();tamper(r);
 assert.throws(()=>classifyResearchEvidence(q,r),/evaluated_research_evidence:/);
});
for(const stage of ["evidence","synthesis"])test("blocked "+stage+" classified as incomplete evidence, never completion",async()=>{
 const {q,r}=await fixture(stage);
 const e=classifyResearchEvidence(q,r);
 assert.equal(e.integrity,"partial_evidence_no_completion_receipt");
 assert.equal(e.source_receipt_sha256,null);
 assert.equal(e.entries.at(-1).classification,"failure_evidence");
 assert.equal(e.entries.at(-1).reuse,"diagnostic_only");
 assert.equal(e.trusted_memory_admission,false);
});
test("wrong request identity or plan cannot be admitted as the same completed record",async()=>{
 const {q,r}=await fixture();
 assert.throws(()=>classifyResearchEvidence({...q,request_id:"other"},r),/receipt_identity/);
 q.experimental_plan.conditions[1].area_cm2=300;
 assert.throws(()=>classifyResearchEvidence(q,r),/deterministic_report_mismatch/);
});
test("blocked output cannot claim completion or conceal unattempted roles",async()=>{
 const {q,r}=await fixture("evidence");
 r.summary="fake success";
 assert.throws(()=>classifyResearchEvidence(q,r),/blocked_result_claims_completion/);
 delete r.summary;r.not_attempted_reviewers=[];
 assert.throws(()=>classifyResearchEvidence(q,r),/blocked_role_coverage/);
});
test("changed objective is not authenticated by legacy receipt; classification cannot confer trust",async()=>{
 const {q,r}=await fixture();
 const a=classifyResearchEvidence(q,r),b=classifyResearchEvidence({...q,objective:"Different supplied question"},r);
 assert.notEqual(a.source_request_sha256,b.source_request_sha256);
 assert.equal(b.request_objective_receipt_bound,false);
 assert.equal(b.trusted_memory_admission,false);
});
