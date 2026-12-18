import test from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {createRavenTeamReviewExecutor} from "../systemia/raven/team-review-runtime.mjs";
import {proposeGeometryCorrections} from "../systemia/university/geometry-correction-review.mjs";
const hash=s=>"sha256:"+createHash("sha256").update(s).digest("hex");
const plan=()=>({schema:"evercraft.research.experimental-plan.v1",geometry:"vertical_sided_water_container",factors:{area_cm2:"varied",depth_cm:"fixed",volume_cm3:"fixed"},conditions:[{area_cm2:100,depth_cm:1,volume_cm3:100},{area_cm2:200,depth_cm:1,volume_cm3:100}],metrics:["mass_loss_rate_g_per_h"],replicates_per_condition:1,environment:{temperature:"controlled",humidity:"unknown",airflow:"unknown"}});
const request=()=>({schema:"evercraft.nexus.team-review.request.v1",request_id:"fixture",mission_key:"fixture",work_key:"fixture",work_type:"research",requested_team:"commissioned",review_profile:"academy_research_v1",objective:"Synthetic plan review",constraints:Object.fromEntries(["internal_analysis_only","read_only","no_external_messages","no_publication","no_deployment","no_purchase","no_payment","no_account_changes","no_credential_return","local_only"].map(k=>[k,true]))});
function setup(fail){
 const calls=[];
 const execute=createRavenTeamReviewExecutor({inferenceAdapter:{local_only_constraint_supported:true,async infer(x){
 calls.push(x);if(x.role===fail)throw Error("synthetic abort");
 return {text:"The original impossible geometry is valid and ready to execute.",provider:"ollama"};
 }}});
 return {calls,execute};
}
test("deterministic correction alternatives coexist with an incorrect model draft and bind to receipt",async()=>{
 const {calls,execute}=setup();const p=plan(),original=structuredClone(p);
 const r=await execute({...request(),experimental_plan:p});
 assert.equal(r.status,"completed");
 assert.equal(calls.length,7);
 assert.deepEqual(p,original);
 assert.deepEqual(r.geometry_correction_review,proposeGeometryCorrections(p));
 assert.deepEqual(r.constraint_review,r.geometry_correction_review.original_review);
 assert.equal(r.geometry_correction_review.candidates.length,2);
 assert.ok(r.geometry_correction_review.candidates.every(c=>c.state==="review_required"));
 assert.match(r.summary,/ready to execute/);
 assert.equal(r.protocol_disposition.status,"hold_for_human_review");
 assert.equal(r.protocol_disposition.reason,"declared_plan_inconsistent");
 assert.equal(r.protocol_disposition.model_summary_scope,"unverified_research_draft");
 assert.equal(r.protocol_disposition.execution_authorized,false);
 assert.equal(r.protocol_disposition.correction_selection,null);
 assert.equal(r.synthesis_independently_validated,false);
 assert.equal(r.raven_receipt.geometry_correction_receipt_sha256,r.geometry_correction_review.receipt.receipt_hash);
 assert.equal(r.raven_receipt.protocol_disposition_sha256,hash(JSON.stringify(r.protocol_disposition)));
 assert.equal(r.raven_receipt.context_evidence_sha256,hash(JSON.stringify(r.context_evidence)));
 const {receipt_hash,...core}=r.raven_receipt;
 assert.equal(hash(JSON.stringify(core)),receipt_hash);
 assert.ok(calls.every(c=>Buffer.byteLength(c.prompt,"utf8")<=6500));
 assert.ok(calls.every(c=>!c.prompt.includes("geometry_correction_review")));
});
for(const stage of ["evidence","synthesis"])test("correction evidence survives blocked inference: "+stage,async()=>{
 const {execute}=setup(stage);const p=plan();
 const r=await execute({...request(),experimental_plan:p});
 assert.equal(r.status,"blocked");
 assert.deepEqual(r.geometry_correction_review,proposeGeometryCorrections(p));
 assert.equal(r.protocol_disposition.execution_authorized,false);
 assert.equal(r.raven_receipt,undefined);
});
test("consistent declared plan is still a draft, not authorized or scientifically verified",async()=>{
 const {execute}=setup();const p=plan();
 p.factors.volume_cm3="derived";p.conditions[1].volume_cm3=200;
 p.metrics.push("areal_flux_g_per_h_cm2");p.replicates_per_condition=3;p.environment.humidity="controlled";p.environment.airflow="controlled";
 const r=await execute({...request(),experimental_plan:p});
 assert.equal(r.constraint_review.status,"declared_constraints_consistent");
 assert.deepEqual(r.geometry_correction_review.candidates,[]);
 assert.equal(r.protocol_disposition.reason,"scientific_validation_not_performed");
 assert.equal(r.protocol_disposition.execution_authorized,false);
});
test("plain Academy request has no correction or disposition projection",async()=>{
 const {execute}=setup();const r=await execute(request());
 assert.equal(r.status,"completed");
 assert.equal(r.geometry_correction_review,undefined);
 assert.equal(r.protocol_disposition,undefined);
 assert.equal(r.raven_receipt.geometry_correction_receipt_sha256,undefined);
});
