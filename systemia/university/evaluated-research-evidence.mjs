import {createHash} from "node:crypto";
import {isDeepStrictEqual} from "node:util";
import {proposeGeometryCorrections} from "./geometry-correction-review.mjs";

const hashText=value=>"sha256:"+createHash("sha256").update(value).digest("hex");
const hash=value=>hashText(JSON.stringify(value));
const ROLES=["question","hypotheses","methods","evidence","uncertainty","challenger"];
const CONSTRAINTS=["internal_analysis_only","read_only","no_external_messages","no_publication","no_deployment","no_purchase","no_payment","no_account_changes","no_credential_return","local_only"];
const same=(a,b)=>isDeepStrictEqual(a,b);
function requireThat(condition,reason){
 if(!condition)throw Error("evaluated_research_evidence:"+reason);
}
function verifyReceipt(r){
 requireThat(r&&typeof r==="object"&&!Array.isArray(r),"receipt_missing");
 const {receipt_hash,...core}=r;
 requireThat(receipt_hash===hash(core),"receipt_integrity");
}

// Pure, local classification of a V4 result. Hashes attest consistency, not
// authorship, origin authentication, human verification or scientific truth.
// No writes, retrieval admission, network calls or model training occur here.
export function classifyResearchEvidence(request,result){
 requireThat(request?.schema==="evercraft.nexus.team-review.request.v1"&&request.review_profile==="academy_research_v1"&&request.work_type==="research"&&request.requested_team==="commissioned","unsupported_request");
 requireThat(CONSTRAINTS.every(k=>request.constraints?.[k]===true),"constraints");
 requireThat(["request_id","mission_key","work_key"].every(k=>typeof request[k]==="string"&&request[k].length>0),"identity");
 requireThat(result?.status==="completed"||result?.status==="blocked","result_status");
 const corrections=proposeGeometryCorrections(request.experimental_plan);
 requireThat(same(result.constraint_review,corrections.original_review)&&same(result.geometry_correction_review,corrections),"deterministic_report_mismatch");
 const disposition={
  status:"hold_for_human_review",
  reason:corrections.original_review.status==="inconsistent"?"declared_plan_inconsistent":corrections.original_review.status==="review_required"?"declared_plan_has_unresolved_findings":"scientific_validation_not_performed",
  model_summary_scope:"unverified_research_draft",correction_selection:null,execution_authorized:false,scientific_validation:"not_performed"
 };
 requireThat(same(result.protocol_disposition,disposition)&&result.synthesis_independently_validated===false,"disposition");
 requireThat(result.inference_schedule==="serial_per_hybrid_request_v1"&&result.context_policy==="bounded_excerpts_v1","runtime_policy");
 requireThat(Array.isArray(result.results)&&Array.isArray(result.context_evidence),"evidence_missing");
 const completed=result.status==="completed";
 const rows=result.results;
 requireThat(rows.length<=ROLES.length&&rows.every((r,i)=>r.reviewer_id===ROLES[i]&&(r.status==="completed"||r.status==="failed")),"role_order");
 requireThat(rows.every(r=>r.status!=="completed"||(r.provider==="ollama"&&typeof r.text==="string"&&r.text.trim()&&r.response_sha256===hashText(r.text))),"role_integrity");
 const receipt=result.raven_receipt;
 if(completed){
  verifyReceipt(receipt);
  requireThat(receipt.schema==="evercraft.raven.team-review-receipt.v1"&&receipt.review_profile===request.review_profile&&receipt.review_method==="hybrid_declared_constraints_v1","receipt_scope");
  requireThat(["request_id","mission_key","work_key"].every(k=>receipt[k]===request[k]),"receipt_identity");
  requireThat(receipt.scientific_validation==="not_performed"&&receipt.base44_used===false&&receipt.external_side_effects_authorized===false,"receipt_authority");
  requireThat(receipt.constraint_review_status===corrections.original_review.status&&receipt.constraint_review_sha256===corrections.original_review.receipt_hash&&receipt.geometry_correction_receipt_sha256===corrections.receipt.receipt_hash&&receipt.protocol_disposition_sha256===hash(disposition),"receipt_deterministic_binding");
  requireThat(receipt.context_policy===result.context_policy&&receipt.inference_schedule===result.inference_schedule&&receipt.context_evidence_sha256===hash(result.context_evidence),"receipt_context_binding");
  requireThat(result.context_evidence.length===7&&result.context_evidence.every((e,i)=>e.role===[...ROLES,"synthesis"][i]&&e.admitted===true&&Number.isInteger(e.prompt_bytes)&&e.prompt_bytes>0&&e.prompt_bytes<=6500),"context_budget");
  requireThat(rows.length===6&&rows.every(r=>r.status==="completed")&&same(receipt.completed_reviewers,ROLES)&&same(receipt.failed_reviewers,[])&&same(receipt.reviewer_hashes,rows.map(r=>r.response_sha256)),"receipt_role_binding");
  requireThat(result.provider==="ollama"&&typeof result.summary==="string"&&result.summary.trim()&&receipt.synthesis_sha256===hashText(result.summary),"receipt_synthesis_binding");
 }else{
  requireThat(receipt===undefined&&result.summary===undefined,"blocked_result_claims_completion");
  requireThat(rows.every((r,i)=>r.status==="completed"||i===rows.length-1),"blocked_role_order");
  requireThat(same(result.not_attempted_reviewers,ROLES.slice(rows.length)),"blocked_role_coverage");
 }
 const core={
  schema:"evercraft.research.evaluated-evidence.v1",
  classifier:"v4_local_evidence_v1",
  source_request_sha256:hash(request),source_result_sha256:hash(result),
  source_receipt_sha256:completed?receipt.receipt_hash:null,
  provenance:"caller_supplied_not_authenticated",
  request_objective_receipt_bound:false,
  integrity:completed?"receipt_and_deterministic_readback_consistent":"partial_evidence_no_completion_receipt",
  execution_status:result.status,
  constraint_review_sha256:corrections.original_review.receipt_hash,
  correction_review_sha256:corrections.receipt.receipt_hash,
  protocol_disposition_sha256:hash(disposition),
  entries:[
   {kind:"declared_plan",classification:"unverified_input",sha256:hash(request.experimental_plan),reuse:"review_only"},
   {kind:"constraint_review",classification:"deterministic_rule_output",sha256:corrections.original_review.receipt_hash,reuse:"declared_geometry_rule_scope_only"},
   ...corrections.candidates.map(c=>({kind:"correction_proposal",classification:"hypothetical_design",sha256:hash(c),reuse:"review_only"})),
   ...rows.filter(r=>r.status==="completed").map(r=>({kind:"role_note",role:r.reviewer_id,classification:"unverified_model_draft",sha256:r.response_sha256,reuse:"review_only"})),
   ...(completed?[{kind:"synthesis",classification:"unverified_model_draft",sha256:receipt.synthesis_sha256,reuse:"review_only"}]:[{kind:"incomplete_execution",classification:"failure_evidence",sha256:hash(result),reuse:"diagnostic_only"}])
  ],
  scientific_validation:"not_performed",human_verified:false,
  trusted_memory_admission:false,training_authorized:false,execution_authorized:false,
  external_side_effects_authorized:false
 };
 return {...core,receipt_hash:hash(core)};
}
