import test from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {createRavenTeamReviewExecutor} from "../systemia/raven/team-review-runtime.mjs";
import {validateExperimentalPlan} from "../systemia/university/experimental-constraints.mjs";
const hash=s=>"sha256:"+createHash("sha256").update(s).digest("hex");
const plan=()=>({schema:"evercraft.research.experimental-plan.v1",geometry:"vertical_sided_water_container",factors:{area_cm2:"varied",depth_cm:"fixed",volume_cm3:"fixed"},conditions:[{area_cm2:100,depth_cm:1,volume_cm3:100},{area_cm2:200,depth_cm:1,volume_cm3:100}],metrics:["mass_loss_rate_g_per_h"],replicates_per_condition:1,environment:{temperature:"controlled",humidity:"unknown",airflow:"unknown"}});
const request=()=>({schema:"evercraft.nexus.team-review.request.v1",request_id:"fixture",mission_key:"fixture",work_key:"fixture",work_type:"research",requested_team:"commissioned",review_profile:"academy_research_v1",objective:"Synthetic plan review",constraints:Object.fromEntries(["internal_analysis_only","read_only","no_external_messages","no_publication","no_deployment","no_purchase","no_payment","no_account_changes","no_credential_return","local_only"].map(k=>[k,true]))});
function setup(){
 const calls=[];
 const execute=createRavenTeamReviewExecutor({inferenceAdapter:{local_only_constraint_supported:true,async infer(x){calls.push(x);return {text:"Synthetic response from "+x.role,provider:"ollama"}}}});
 return {calls,execute};
}
test("hybrid review injects deterministic findings without extra model calls; receipt binds separate report",async()=>{
 const {calls,execute}=setup();
 const p=plan();
 const result=await execute({...request(),experimental_plan:p});
 assert.equal(result.status,"completed");
 assert.equal(calls.length,7);
 assert.ok(calls.every(c=>c.local_only===true));
 for(const call of calls){
  assert.match(call.prompt,/DETERMINISTIC CONSTRAINT REVIEW OF DECLARED PLAN ONLY/);
  assert.match(call.prompt,/GEOMETRY_COUPLING/);
  assert.match(call.prompt,/GEOMETRY_VALUE_MISMATCH/);
  assert.match(call.prompt,/METRIC_DISTINCTION_MISSING/);
 }
 assert.deepEqual(result.constraint_review,validateExperimentalPlan(p));
 assert.equal(result.constraint_review.status,"inconsistent");
 assert.equal(result.experimental_plan_scope,"caller_declared_plan_only");
 assert.equal(result.synthesis_independently_validated,false);
 const {receipt_hash,...core}=result.raven_receipt;
 assert.equal(core.review_method,"hybrid_declared_constraints_v1");
 assert.equal(core.constraint_review_status,"inconsistent");
 assert.equal(core.constraint_review_sha256,result.constraint_review.receipt_hash);
 assert.equal(core.scientific_validation,"not_performed");
 assert.equal(hash(JSON.stringify(core)),receipt_hash);
 assert.equal(hash(result.summary),core.synthesis_sha256);
});
test("model cannot override a deterministic finding by asserting validity",async()=>{
 const execute=createRavenTeamReviewExecutor({inferenceAdapter:{local_only_constraint_supported:true,async infer(){return {text:"Everything is scientifically valid",provider:"ollama"}}}});
 const result=await execute({...request(),experimental_plan:plan()});
 assert.equal(result.constraint_review.status,"inconsistent");
 assert.equal(result.synthesis_independently_validated,false);
 assert.equal(result.raven_receipt.scientific_validation,"not_performed");
});
test("consistent declarations still do not certify a protocol",async()=>{
 const {execute}=setup();const p=plan();
 p.factors.volume_cm3="derived";p.conditions[1].volume_cm3=200;p.metrics.push("areal_flux_g_per_h_cm2");p.replicates_per_condition=3;p.environment.humidity="controlled";p.environment.airflow="controlled";
 const r=await execute({...request(),experimental_plan:p});
 assert.equal(r.constraint_review.status,"declared_constraints_consistent");
 assert.equal(r.raven_receipt.scientific_validation,"not_performed");
 assert.equal(r.constraint_review.human_verified,false);
});
test("unsupported or malformed plan and nonlocal profile rejected before inference",async()=>{
 const {calls,execute}=setup();
 for(const bad of [null,{}, {...plan(),geometry:"other"}])await assert.rejects(execute({...request(),experimental_plan:bad}),/unsupported_plan_contract/);
 const nonlocal=request();nonlocal.constraints.local_only=false;
 await assert.rejects(execute({...nonlocal,experimental_plan:plan()}),/profile_invalid/);
 const commercial=request();delete commercial.review_profile;commercial.work_type="analyze";
 await assert.rejects(execute({...commercial,experimental_plan:plan()}),/experimental_plan_requires_local_academy_profile/);
 assert.equal(calls.length,0);
});
test("unstructured Academy questions retain existing method and no validation claim",async()=>{
 const {calls,execute}=setup();const r=await execute(request());
 assert.equal(calls.length,7);
 assert.equal(r.raven_receipt.review_method,"cross_role_challenger_v1");
 assert.equal(r.constraint_review,undefined);
 assert.equal(r.raven_receipt.constraint_review_sha256,undefined);
 assert.ok(calls.every(c=>!c.prompt.includes("DETERMINISTIC CONSTRAINT REVIEW")));
});

test("hybrid roles have at most one in-flight inference per request",async()=>{
 let active=0,peak=0;const order=[];
 const execute=createRavenTeamReviewExecutor({inferenceAdapter:{local_only_constraint_supported:true,async infer(x){
  active++;peak=Math.max(peak,active);order.push(x.role);
  await new Promise(resolve=>setImmediate(resolve));
  active--;return {text:"Synthetic "+x.role,provider:"ollama"};
 }}});
 const result=await execute({...request(),experimental_plan:plan()});
 assert.equal(result.status,"completed");
 assert.equal(peak,1);
 assert.deepEqual(order,["question","hypotheses","methods","evidence","uncertainty","challenger","synthesis"]);
 assert.equal(result.raven_receipt.inference_schedule,"serial_per_hybrid_request_v1");
 assert.equal(result.inference_schedule,"serial_per_hybrid_request_v1");
 const {receipt_hash,...core}=result.raven_receipt;
 assert.equal(hash(JSON.stringify(core)),receipt_hash);
});
test("hybrid timeout preserves completed notes and constraint report without retries or synthesis",async()=>{
 const calls=[];const p=plan();
 const execute=createRavenTeamReviewExecutor({inferenceAdapter:{local_only_constraint_supported:true,async infer(x){
  calls.push(x.role);if(x.role==="evidence")throw Error("timeout fixture");
  return {text:"Synthetic "+x.role,provider:"ollama"};
 }}});
 const result=await execute({...request(),experimental_plan:p});
 assert.equal(result.status,"blocked");
 assert.deepEqual(calls,["question","hypotheses","methods","evidence"]);
 assert.deepEqual(result.not_attempted_reviewers,["uncertainty","challenger"]);
 assert.deepEqual(result.results.map(r=>r.status),["completed","completed","completed","failed"]);
 assert.deepEqual(result.constraint_review,validateExperimentalPlan(p));
 assert.equal(result.synthesis_independently_validated,false);
 assert.equal(result.raven_receipt,undefined);
 assert.equal(result.summary,undefined);
});
for(const scenario of ["throw","blank","wrong_provider"]){
 test("hybrid synthesis failure retains deterministic evidence: "+scenario,async()=>{
  const p=plan();let calls=0;
  const execute=createRavenTeamReviewExecutor({inferenceAdapter:{local_only_constraint_supported:true,async infer(x){
   calls++;
   if(x.role==="synthesis"){
    if(scenario==="throw")throw Error("timeout fixture");
    return {text:scenario==="blank"?" ":"Synthetic",provider:scenario==="wrong_provider"?"unexpected":"ollama"};
   }
   return {text:"Synthetic",provider:"ollama"};
  }}});
  const result=await execute({...request(),experimental_plan:p});
  assert.equal(calls,7);
  assert.equal(result.status,"blocked");
  assert.deepEqual(result.not_attempted_reviewers,[]);
  assert.equal(result.results.length,6);
  assert.deepEqual(result.constraint_review,validateExperimentalPlan(p));
  assert.equal(result.raven_receipt,undefined);
 });
}
test("unstructured Academy initial roles retain parallel scheduling",async()=>{
 let active=0,peak=0;
 const execute=createRavenTeamReviewExecutor({inferenceAdapter:{local_only_constraint_supported:true,async infer(x){
  active++;peak=Math.max(peak,active);await new Promise(resolve=>setImmediate(resolve));active--;
  return {text:"Synthetic",provider:"ollama"};
 }}});
 const result=await execute(request());
 assert.equal(result.status,"completed");
 assert.equal(peak,5);
 assert.equal(result.inference_schedule,undefined);
});

test("large hybrid notes use traceable bounded extracts, retain raw notes and bind actual prompt evidence",async()=>{
 const calls=[];
 const raw="IMPORTANT START "+"x".repeat(4200)+" IMPORTANT END";
 const execute=createRavenTeamReviewExecutor({inferenceAdapter:{local_only_constraint_supported:true,async infer(x){
  calls.push(x);return {text:x.role==="synthesis"?"Synthetic synthesis":raw,provider:"ollama"};
 }}});
 const result=await execute({...request(),experimental_plan:plan()});
 assert.equal(result.status,"completed");
 assert.equal(calls.length,7);
 assert.ok(calls.every(x=>Buffer.byteLength(x.prompt,"utf8")<=6500));
 assert.ok(result.results.every(r=>r.text===raw&&r.response_sha256===hash(raw)));
 for(const call of calls.slice(5)){
  assert.match(call.prompt,/IMPORTANT START/);
  assert.match(call.prompt,/IMPORTANT END/);
  assert.match(call.prompt,/omitted_bytes/);
  assert.ok(!call.prompt.includes(raw));
  assert.match(call.prompt,/GEOMETRY_COUPLING/);
 }
 assert.equal(result.context_policy,"bounded_excerpts_v1");
 assert.equal(result.context_evidence.length,7);
 assert.deepEqual(result.context_evidence.map(e=>e.prompt_sha256),calls.map(c=>hash(c.prompt)));
 assert.deepEqual(result.context_evidence.map(e=>e.prompt_bytes),calls.map(c=>Buffer.byteLength(c.prompt,"utf8")));
 assert.ok(result.context_evidence.slice(0,5).every(e=>e.omitted_note_bytes===0&&e.admitted));
 assert.ok(result.context_evidence.slice(5).every(e=>e.omitted_note_bytes>0&&e.admitted));
 assert.equal(result.raven_receipt.context_evidence_sha256,hash(JSON.stringify(result.context_evidence)));
 const {receipt_hash,...core}=result.raven_receipt;
 assert.equal(receipt_hash,hash(JSON.stringify(core)));
});
test("UTF-8 excerpts preserve code points and disclose omitted bytes",async()=>{
 const calls=[];const raw="🧬".repeat(900);
 const execute=createRavenTeamReviewExecutor({inferenceAdapter:{local_only_constraint_supported:true,async infer(x){calls.push(x);return {text:raw,provider:"ollama"}}}});
 const r=await execute({...request(),experimental_plan:plan()});
 assert.equal(r.status,"completed");
 assert.equal(r.context_evidence[5].omitted_note_bytes,5*(3600-440));
 assert.equal(r.context_evidence[6].omitted_note_bytes,6*(3600-440));
 assert.ok(calls.every(c=>!c.prompt.includes("\\ud83e")&&!c.prompt.includes("\\uddec")));
});
test("oversized plan context blocks before inference with evidence and no silent clipping",async()=>{
 const {calls,execute}=setup();
 const result=await execute({...request(),objective:"x".repeat(9000),experimental_plan:plan()});
 assert.equal(result.status,"blocked");
 assert.equal(calls.length,0);
 assert.equal(result.results[0].error,"hybrid_prompt_byte_budget_exceeded");
 assert.equal(result.context_evidence.length,1);
 assert.equal(result.context_evidence[0].admitted,false);
 assert.ok(result.context_evidence[0].prompt_bytes>6500);
 assert.equal(result.constraint_review.status,"inconsistent");
 assert.equal(result.raven_receipt,undefined);
});
test("short notes are forwarded intact and nonhybrid remains unchanged",async()=>{
 const {calls,execute}=setup();const r=await execute({...request(),experimental_plan:plan()});
 assert.equal(r.status,"completed");
 assert.match(calls[5].prompt,/Synthetic response from evidence/);
 assert.ok(r.context_evidence.every(e=>e.omitted_note_bytes===0));
 calls.length=0;
 const plain=await execute(request());
 assert.equal(plain.context_policy,undefined);
 assert.equal(plain.context_evidence,undefined);
 assert.equal(plain.raven_receipt.context_evidence_sha256,undefined);
 assert.ok(!calls[5].prompt.includes("omitted_bytes"));
});
