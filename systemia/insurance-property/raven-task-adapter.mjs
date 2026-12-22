// Insurance task planning only. This module cannot open a browser, dispatch a worker,
// grant authority, or modify a carrier record. Systemia owns admission and execution.
const TASKS=Object.freeze({
 property_research:Object.freeze({capability:"property.research",mode:"public_evidence",steps:["resolve_property","collect_dossier","prepare_review"]}),
 quote_preparation:Object.freeze({capability:"quote.prepare",mode:"private_draft",steps:["resolve_property","collect_dossier","select_verified_quote_profile","prepare_draft_fields","human_review"]}),
 billing_review:Object.freeze({capability:"billing.review",mode:"private_read_only",steps:["read_authorized_record","reconcile_billing","prepare_review"]}),
 cancellation_review:Object.freeze({capability:"cancellation.review",mode:"private_read_only",steps:["read_authorized_record","identify_notice_and_dates","prepare_followup_draft","human_review"]}),
 correspondence_draft:Object.freeze({capability:"correspondence.draft",mode:"private_draft",steps:["read_approved_context","prepare_bilingual_draft","human_review"]})
});
const opaque=v=>typeof v==="string"&&/^[A-Za-z0-9][A-Za-z0-9_-]{7,95}$/.test(v);
function planInsuranceTask(request){
 if(!request||Object.keys(request).some(k=>!["schema","task_id","tenant_ref","kind","private_context_ref"].includes(k))||request.schema!=="evercraft.insurance.task.v1"||!opaque(request.task_id)||!opaque(request.tenant_ref)||!opaque(request.private_context_ref)||!Object.hasOwn(TASKS,request.kind))throw Error("invalid_insurance_task");
 const t=TASKS[request.kind];
 return {schema:"evercraft.insurance.admission-candidate.v1",task_id:request.task_id,tenant_ref:request.tenant_ref,private_context_ref:request.private_context_ref,kind:request.kind,required_capability:t.capability,mode:t.mode,steps:[...t.steps],destination:"Systemia",proposed_role:"Raven",admission_state:"not_admitted",worker_started:false,required_controls:["tenant_bound_passport_scope","private_context_access","execution_gate","juniper_read_before_act","sentinel_spawn_boundary","signed_receipt_reconciliation",...(t.mode==="public_evidence"?[]:["authorized_provider_session","provider_permission","human_review"]),...(request.kind==="quote_preparation"?["verified_carrier_profile","human_granted_draft_delegation"]:[])],prohibited_actions:["bind_coverage","submit_application","change_policy","take_payment","promise_reinstatement","send_message","enter_credentials","bypass_mfa","export_customer_data"],human_review_required:true,execution_authorized:false};
}
function prepareQuoteReview({dossier,workflow}={}){
 if(dossier?.schema!=="evercraft.property-dossier.v1"||workflow?.quote_submission_authorized!==false||!Array.isArray(workflow.pages))throw Error("dossier_and_workflow_required");
 const fields=[];
 for(const page of workflow.pages){
  if(!Array.isArray(page.questions))throw Error("invalid_page");
  for(const q of page.questions){
   if(typeof q.id!=="string"||typeof q.prompt!=="string")throw Error("invalid_question");
   const f=q.field&&Object.hasOwn(dossier.fields,q.field)?dossier.fields[q.field]:null;
   const candidate=f?.status==="evidence_candidate"&&f.source_ref&&f.value!==null&&q.status==="review_source_candidate"&&Object.is(q.value,f.value);
   fields.push({question_id:q.id,question:q.prompt,field:q.field??null,candidate_value:candidate?f.value:null,source_ref:candidate?f.source_ref:null,disposition:candidate?"review_candidate":"manual_review_required",reason:candidate?"source_candidate_not_carrier_answer":q.status??"missing"});
  }
 }
 return {schema:"evercraft.insurance.quote-review.v1",profile:workflow.profile,profile_version:workflow.version,fields,template_verification:"unverified",carrier_fill_authorized:false,quote_submission_authorized:false,human_review_required:true};
}

// Use the existing Systemia control plane. These scopes are PROPOSED, not a Passport grant.
// A missing Capability Mesh contract must remain a hold, never a reason to omit product_key.
function buildInsuranceMissionRequest(request){
 const candidate=planInsuranceTask(request);
 const workType=request.kind==="property_research"?"research":"analyze";
 return {
  objective:"Prepare review-only insurance task: "+candidate.kind,
  success_condition:"Produce a sourced private review artifact, with unresolved items and no carrier action.",
  context_refs:["insurance-tenant:"+candidate.tenant_ref,"insurance-task:"+candidate.task_id,"private-context:"+candidate.private_context_ref],
  tasks:[{work_key:"insurance-"+candidate.task_id,title:"Review-only "+candidate.kind,work_type:workType,product_key:"raven-nexus",action_scope:candidate.required_capability,context_required:true,human_gate_required:true,execution_gate_required:true,authorization_refs:[]}],
  direct_specialist_dispatch:false,emergency_direct_dispatch:false
 };
}
async function planThroughSystemia(request,{rootDir,now}={}){
 const {admitMission,assertControlPlane}=await import("../control-plane/control-plane.mjs");
 const plan=admitMission({request:buildInsuranceMissionRequest(request),rootDir,now});
 assertControlPlane(plan);
 if(plan.receipt.execution_authority_granted!==false||plan.receipt.direct_specialist_dispatch_granted!==false)throw Error("unexpected_execution_authority");
 return plan;
}

export {planInsuranceTask,prepareQuoteReview,buildInsuranceMissionRequest,planThroughSystemia};
