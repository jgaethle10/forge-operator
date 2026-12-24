import {createHash} from "node:crypto";
// Insurance task planning only. This module cannot open a browser, dispatch a worker,
// grant authority, or modify a carrier record. Systemia owns admission and execution.
const TASKS=Object.freeze({
 property_research:Object.freeze({capability:"property.research",mode:"public_evidence",steps:["resolve_property","collect_dossier","prepare_review"]}),
 quote_preparation:Object.freeze({capability:"quote.prepare",mode:"private_draft",steps:["resolve_property","collect_dossier","select_verified_quote_profile","prepare_draft_fields","human_review"]}),
 billing_review:Object.freeze({capability:"billing.review",mode:"private_read_only",steps:["read_authorized_record","reconcile_billing","prepare_review"]}),
 cancellation_review:Object.freeze({capability:"cancellation.review",mode:"private_read_only",steps:["read_authorized_record","identify_notice_and_dates","verify_available_retention_options","prepare_followup_draft","human_review","require_account_note_after_actual_contact"]}),
 renewal_review:Object.freeze({capability:"renewal.review",mode:"private_read_only",steps:["read_authorized_record","identify_expiration_and_requirements","compare_expiring_and_renewal_terms","identify_required_signatures_and_documents","prepare_followup_draft","human_review","require_account_note_after_actual_contact"]}),
 correspondence_draft:Object.freeze({capability:"correspondence.draft",mode:"private_draft",steps:["read_approved_context","prepare_bilingual_draft","human_review","require_account_note_after_actual_contact"]}),
 account_note_draft:Object.freeze({capability:"account.note.draft",mode:"private_draft",steps:["read_approved_completed_action_receipt","reconcile_actual_contact_outcome","prepare_account_note_draft","human_review"]})
});
const opaque=v=>typeof v==="string"&&/^[A-Za-z0-9][A-Za-z0-9_-]{7,95}$/.test(v);
// Review inputs are inert JSON-shaped records, not agent objects with inherited
// claims, accessors, symbols or hidden fields. This is not an identity verifier.
function plainRecord(value,allowed,required=allowed){
 if(!value||typeof value!=="object"||Array.isArray(value))return false;
 const proto=Object.getPrototypeOf(value);
 if(proto!==Object.prototype&&proto!==null)return false;
 const keys=Reflect.ownKeys(value);
 return required.every(k=>Object.hasOwn(value,k))&&keys.every(k=>{
  const d=Object.getOwnPropertyDescriptor(value,k);
  return typeof k==="string"&&allowed.includes(k)&&d?.enumerable===true&&Object.hasOwn(d,"value");
 });
}
function canonicalUtc(value){
 if(typeof value!=="string"||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(value)||!Number.isFinite(Date.parse(value)))return false;
 return new Date(value).toISOString()===(value.length===20?value.slice(0,-1)+".000Z":value);
}
function planInsuranceTask(request){
 if(!plainRecord(request,["schema","task_id","tenant_ref","kind","private_context_ref"])||request.schema!=="evercraft.insurance.task.v1"||!opaque(request.task_id)||!opaque(request.tenant_ref)||!opaque(request.private_context_ref)||!Object.hasOwn(TASKS,request.kind))throw Error("invalid_insurance_task");
 const t=TASKS[request.kind];
 return {schema:"evercraft.insurance.admission-candidate.v1",task_id:request.task_id,tenant_ref:request.tenant_ref,private_context_ref:request.private_context_ref,kind:request.kind,required_capability:t.capability,mode:t.mode,steps:[...t.steps],destination:"Systemia",proposed_role:"Raven",admission_state:"not_admitted",worker_started:false,required_controls:["tenant_bound_passport_scope","private_context_access","execution_gate","juniper_read_before_act","sentinel_spawn_boundary","signed_receipt_reconciliation",...(t.mode==="public_evidence"?[]:["authorized_provider_session","provider_permission","human_review"]),...(request.kind==="quote_preparation"?["verified_carrier_profile","human_granted_draft_delegation"]:[]),...(["cancellation_review","renewal_review","correspondence_draft"].includes(request.kind)?["post_contact_account_note_reconciliation"]:[]),...(request.kind==="account_note_draft"?["actual_completed_action_receipt","no_fabricated_contact_outcome"]:[])],prohibited_actions:["bind_coverage","submit_application","change_policy","take_payment","promise_reinstatement","send_message","enter_credentials","bypass_mfa","export_customer_data","write_account_note","fabricate_contact_outcome","sign_for_customer"],human_review_required:true,execution_authorized:false};
}
function prepareQuoteReview({dossier,workflow}={}){
 if(dossier?.schema!=="evercraft.property-dossier.v1"||workflow?.quote_submission_authorized!==false||!Array.isArray(workflow.pages))throw Error("dossier_and_workflow_required");
 const fields=[];
 for(const page of workflow.pages){
  if(!Array.isArray(page.questions))throw Error("invalid_page");
  for(const q of page.questions){
   if(typeof q.id!=="string"||typeof q.prompt!=="string")throw Error("invalid_question");
   const f=q.field&&Object.hasOwn(dossier.fields,q.field)?dossier.fields[q.field]:null;
   const usable=typeof f?.value==="number"&&Number.isFinite(f.value)||typeof f?.value==="string"&&f.value.trim().length>0&&f.value.length<=500;
   const candidate=dossier.identity_status==="parcel_candidate"&&f?.status==="evidence_candidate"&&typeof f.source_ref==="string"&&f.source_ref.trim().length>0&&Number.isFinite(Date.parse(f.retrieved_at))&&usable&&q.status==="review_source_candidate"&&Object.is(q.value,f.value);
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
  tasks:[{work_key:"insurance-"+createHash("sha256").update(JSON.stringify([candidate.tenant_ref,candidate.task_id])).digest("hex"),title:"Review-only "+candidate.kind,work_type:workType,product_key:"raven-nexus",action_scope:candidate.required_capability,context_required:true,human_gate_required:true,execution_gate_required:true,authorization_refs:[]}],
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

// Read-only projection of an authorized agency snapshot, not a CRM or receipt verifier.
// All receipts below are opaque caller declarations, never independently authenticated here.
function reviewAgencyQueue(snapshot){
 if(!plainRecord(snapshot,["tenant_ref","as_of","items"]))throw Error("invalid_agency_snapshot");
 const {tenant_ref,as_of,items}=snapshot;
 const timestamp=canonicalUtc;
 if(!opaque(tenant_ref)||!timestamp(as_of)||!Array.isArray(items)||items.length>1000)throw Error("invalid_agency_snapshot");
 const now=Date.parse(as_of),seen=new Map(),usedReceipts=new Set();
 const allowed=["request","due_at","prepared_ref","authorization_ref","action_ref","action_at","note_ref","note_for_action_ref"];
 const optionalRef=v=>v===undefined||v===null||opaque(v);
 const contacts=new Set(["renewal_review","cancellation_review","correspondence_draft"]);
 for(const item of items){
  if(!plainRecord(item,allowed,["request"]))throw Error("invalid_agency_queue_item");
  const task=planInsuranceTask(item.request);
  if(task.tenant_ref!==tenant_ref)throw Error("cross_tenant_snapshot");
  const {due_at=null,prepared_ref=null,authorization_ref=null,action_ref=null,action_at=null,note_ref=null,note_for_action_ref=null}=item;
  if((due_at!==null&&!timestamp(due_at))||[prepared_ref,authorization_ref,action_ref,note_ref,note_for_action_ref].some(x=>!optionalRef(x))||
   (action_at!==null&&(!timestamp(action_at)||Date.parse(action_at)>now))||Boolean(action_ref)!==Boolean(action_at))throw Error("invalid_agency_queue_evidence");
  const row={task_id:task.task_id,kind:task.kind,private_context_ref:task.private_context_ref,due_at,prepared_ref,authorization_ref,action_ref,action_at,note_ref,note_for_action_ref};
  const key=task.task_id,prior=seen.get(key);
  if(prior){if(JSON.stringify(prior)!==JSON.stringify(row))throw Error("conflicting_task_snapshot");continue;}
  for(const receipt of [prepared_ref,authorization_ref,action_ref,note_ref].filter(Boolean)){
   if(usedReceipts.has(receipt))throw Error("reused_agency_receipt");
   usedReceipts.add(receipt);
  }
  seen.set(key,row);
 }
 const rows=[...seen.values()].map(r=>{
  const contact=contacts.has(r.kind);
  const inconsistent=(r.authorization_ref&&!r.prepared_ref)||(r.action_ref&&(!r.prepared_ref||!r.authorization_ref))||
   ((r.note_ref||r.note_for_action_ref)&&(!contact||!r.note_ref||!r.action_ref||r.note_for_action_ref!==r.action_ref));
  const stage=inconsistent?"evidence_conflict":r.action_ref?(contact?(r.note_ref?"documentation_declared":"account_note_required"):"action_declared"):
   r.authorization_ref?"authorization_declared":r.prepared_ref?"prepared_declared":"not_prepared";
  const open=!["documentation_declared","action_declared"].includes(stage);
  const dueMs=r.due_at===null?null:Date.parse(r.due_at);
  const priority=stage==="evidence_conflict"?0:!open?5:dueMs!==null&&dueMs<=now?0:
   stage==="account_note_required"?1:dueMs!==null&&dueMs-now<=86400000?1:r.kind==="cancellation_review"?2:r.kind==="renewal_review"?3:4;
  return {task_id:r.task_id,kind:r.kind,due_at:r.due_at,stage,priority,review_required:true,
   next_review:stage==="evidence_conflict"?"reconcile_receipt_conflict":stage==="account_note_required"?"review_actual_contact_and_prepare_note":
   !open?"verify_declared_receipts":stage==="authorization_declared"?"verify_authority_and_actual_outcome":stage==="prepared_declared"?"review_prepared_work":"prepare_review_task"};
 }).sort((a,b)=>a.priority-b.priority||(a.due_at===null?Infinity:Date.parse(a.due_at))-(b.due_at===null?Infinity:Date.parse(b.due_at))||a.task_id.localeCompare(b.task_id));
 const counts=Object.fromEntries(["not_prepared","prepared_declared","authorization_declared","action_declared","account_note_required","documentation_declared","evidence_conflict"].map(s=>[s,rows.filter(r=>r.stage===s).length]));
 return {schema:"evercraft.insurance.queue-review.v1",as_of,rows,counts,receipt_authentication_verified:false,
  snapshot_completeness_verified:false,execution_authorized:false,worker_started:false,crm_write_authorized:false};
}
// Explicit operator selection only. Recompute from the original bounded snapshot;
// never accept a caller-supplied queue summary as evidence of eligibility.
async function planSelectedAgencyTask(snapshot,taskId,{rootDir,now=new Date()}={}){
 if(!opaque(taskId))throw Error("invalid_selected_task");
 const review=reviewAgencyQueue(snapshot);
 const clock=new Date(now).getTime(),age=clock-Date.parse(review.as_of);
 if(!Number.isFinite(clock)||age<0||age>900000)throw Error("agency_snapshot_stale_or_future");
 const row=review.rows.find(x=>x.task_id===taskId);
 if(!row)throw Error("selected_task_missing");
 // Prepared/authorized/acted/documentation/conflicted work must be reconciled,
 // not silently restarted. Account-note evidence needs separate authentication.
 if(row.stage!=="not_prepared"||row.kind==="account_note_draft")return {
  schema:"evercraft.insurance.queue-handoff.v1",task_id:taskId,disposition:"reconcile_before_planning",
  stage:row.stage,plan:null,execution_authorized:false,worker_started:false,receipt_authentication_verified:false
 };
 const original=snapshot.items.find(x=>x.request.task_id===taskId).request;
 const plan=await planThroughSystemia(original,{rootDir,now:new Date(clock)});
 return {schema:"evercraft.insurance.queue-handoff.v1",task_id:taskId,disposition:"review_only_control_plane_plan",
  stage:row.stage,plan,execution_authorized:false,worker_started:false,receipt_authentication_verified:false};
}
// Fixed, neutral bilingual review drafts. No customer input or inferred policy facts.
// The private agency operator must verify the trigger and recipient before use.
const CONTACT_DRAFTS=Object.freeze({
 cancellation_notice:{
  trigger:"current_notice_and_deadline_review",
  en:"Hello, we would like to review an important notice regarding your insurance policy with you. We can check what options, if any, are available. Please contact our office at your convenience, taking into account any deadlines on your notice. Thank you.",
  es:"Hola, nos gustaría revisar con usted un aviso importante relacionado con su póliza de seguro. Podemos consultar qué opciones hay disponibles, si las hay. Por favor, comuníquese con nuestra oficina cuando le sea posible, tomando en cuenta las fechas límite indicadas en su aviso. Gracias.",
  facts:["current_notice_status","effective_deadline_and_timezone","actually_available_options"]
 },
 renewal_documents:{
  trigger:"current_renewal_document_review",
  en:"Hello, we would like to review your insurance renewal and confirm whether any information, documents or signatures are still needed. Please contact our office so we can go over the details together. Thank you.",
  es:"Hola, nos gustaría revisar la renovación de su seguro y confirmar si aún se necesita alguna información, documento o firma. Por favor, comuníquese con nuestra oficina para que podamos revisar los detalles juntos. Gracias.",
  facts:["renewal_status_and_deadline","required_documents_and_signatures","reviewed_changes_to_terms"]
 },
 billing_review:{
  trigger:"current_billing_review",
  en:"Hello, we would like to review the billing information for your insurance policy with you. Please contact our office so we can confirm the current details and discuss any options that may be available. Thank you.",
  es:"Hola, nos gustaría revisar con usted la información de facturación de su póliza de seguro. Por favor, comuníquese con nuestra oficina para confirmar los detalles actuales y conversar sobre las opciones que pudieran estar disponibles. Gracias.",
  facts:["current_billing_status","actual_balance_and_due_date","provider_confirmed_payment_options"]
 },
 quote_followup:{
  trigger:"current_quote_review",
  en:"Hello, we would like to follow up on your insurance quote request and confirm whether we have all the information needed to continue reviewing it. Please contact our office if you would like to go over the details. Thank you.",
  es:"Hola, nos gustaría dar seguimiento a su solicitud de cotización de seguro y confirmar si contamos con toda la información necesaria para continuar revisándola. Si desea repasar los detalles, por favor, comuníquese con nuestra oficina. Gracias.",
  facts:["current_quote_status","outstanding_information","applicable_product_and_requested_coverage"]
 }
});
function prepareAgencyContactDraft(input){
 if(!input||Object.keys(input).some(k=>!["scenario","language","channel"].includes(k))||
  !Object.hasOwn(CONTACT_DRAFTS,input.scenario)||!["en","es","both"].includes(input.language)||
  !["email","sms","spoken"].includes(input.channel))throw Error("invalid_agency_contact_draft");
 const t=CONTACT_DRAFTS[input.scenario];
 const drafts=input.language==="both"?{en:t.en,es:t.es}:{[input.language]:t[input.language]};
 return {schema:"evercraft.insurance.contact-draft.v1",scenario:input.scenario,channel:input.channel,
  drafts,trigger_review:t.trigger,required_fact_checks:[...t.facts,"recipient_and_language_preference","approved_contact_channel","contact_permission_and_suppression","agency_signature_and_required_disclosures",...(input.channel==="email"?["agency_approved_cc_and_recipient_review"]:[])],
  post_contact_requirement:"reconcile_actual_outcome_and_account_note",human_review_required:true,
  facts_verified:false,translation_independently_verified:false,contact_authorized:false,send_authorized:false,
  spoken_audio_authorized:false,coverage_or_reinstatement_decision:null,account_note_written:false};
}
// Read-only comparison to the existing Interaction Ledger event contract.
// The binding must eventually come from a private, independent agency adapter.
// A matching hash is integrity, NOT authenticated provenance or a contact outcome.
function reviewAccountNoteEvidence({snapshot,task_id,binding,event}={}){
 const queue=reviewAgencyQueue(snapshot);
 const row=queue.rows.find(x=>x.task_id===task_id);
 if(!opaque(task_id)||!row||row.stage!=="account_note_required")throw Error("account_note_review_not_eligible");
 const item=snapshot.items.find(x=>x.request.task_id===task_id);
 const exact=(v,keys)=>v&&typeof v==="object"&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&Object.keys(v).every(k=>keys.includes(k));
 const hash=v=>typeof v==="string"&&/^sha256:[a-f0-9]{64}$/.test(v);
 if(!exact(binding,["tenant_ref","task_id","private_context_ref","subject_ref","event_hash"])||
  binding.tenant_ref!==snapshot.tenant_ref||binding.task_id!==task_id||binding.private_context_ref!==item.request.private_context_ref||
  typeof binding.subject_ref!=="string"||!/^contact:[A-Za-z0-9_.:-]{1,120}$/.test(binding.subject_ref)||!hash(binding.event_hash))throw Error("account_note_binding_invalid");
 const keys=["schema","event_id","idempotency_key","subject_ref","channel","direction","event_type","content_fingerprint","commitment_ref","due_at","evidence_ref","occurred_at","recorded_at","raw_message_body_stored","receipt_hash"];
 if(!exact(event,keys)||event.schema!=="evercraft.interaction-ledger.event.v1"||event.raw_message_body_stored!==false||
  event.event_id!==item.action_ref||event.subject_ref!==binding.subject_ref||event.direction!=="outbound"||event.event_type!=="message"||
  !["email","sms","phone","dm","push"].includes(event.channel)||typeof event.evidence_ref!=="string"||!event.evidence_ref.trim()||event.evidence_ref.length>500||
  typeof event.idempotency_key!=="string"||!event.idempotency_key.trim()||event.idempotency_key.length>256||
  (event.content_fingerprint!==null&&!hash(event.content_fingerprint))||event.commitment_ref!==null||event.due_at!==null||
  typeof event.occurred_at!=="string"||!Number.isFinite(Date.parse(event.occurred_at))||Date.parse(event.occurred_at)!==Date.parse(item.action_at)||
  typeof event.recorded_at!=="string"||!Number.isFinite(Date.parse(event.recorded_at))||Date.parse(event.recorded_at)<Date.parse(event.occurred_at)||Date.parse(event.recorded_at)>Date.parse(snapshot.as_of)||
  !hash(event.receipt_hash)||event.receipt_hash!==binding.event_hash)throw Error("account_note_event_mismatch");
 const {receipt_hash,...body}=event;
 if("sha256:"+createHash("sha256").update(JSON.stringify(body)).digest("hex")!==receipt_hash)throw Error("account_note_event_integrity_mismatch");
 return {schema:"evercraft.insurance.account-note-evidence-review.v1",task_id,
  disposition:"source_authentication_and_outcome_review_required",
  event_hash_matches_supplied_binding:true,event_binding_matches:true,
  receipt_authentication_verified:false,provider_outcome_verified:false,actual_contact_completed_verified:false,
  required_review:["independent_tenant_subject_binding","authenticated_provider_receipt_or_authorized_human_observation","actual_contact_outcome","verified_followup_commitments","review_exact_account_note"],
  account_note_draft:null,account_note_written:false,crm_write_authorized:false,execution_authorized:false,human_review_required:true};
}
export {planInsuranceTask,prepareQuoteReview,buildInsuranceMissionRequest,planThroughSystemia,reviewAgencyQueue,planSelectedAgencyTask,prepareAgencyContactDraft,reviewAccountNoteEvidence};
