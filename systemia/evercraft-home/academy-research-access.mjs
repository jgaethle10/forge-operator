// Operator-only activation of one limited research pilot per enrolled subject.
// Existing Identity, Passport and Meter are canonical. Never purchase capacity,
// assert payment, grant owner access or start an inference here.
import {EvercraftIdentity} from "../identity/identity.mjs";
import {EvercraftExecutionGate} from "../execution-gate/gate.mjs";
import {RESEARCH_SCOPE} from "./academy-research-pilot.mjs";
import {createHash} from "node:crypto";
const hash=x=>"sha256:"+createHash("sha256").update(JSON.stringify(x)).digest("hex");
const isHash=x=>typeof x==="string"&&/^sha256:[a-f0-9]{64}$/.test(x);
const product="evercraft-home",metric="academy_research_requests";
export const PILOT_MAX_REQUESTS=10;
export const PILOT_MAX_WINDOW_MS=7*24*60*60*1000;
export function createAcademyResearchAccess({identity,gate,verifyAccessApproval}={}){
 if(!(identity instanceof EvercraftIdentity)||!(gate instanceof EvercraftExecutionGate)||typeof verifyAccessApproval!=="function")throw Error("operator_research_authority_required");
 return function activate({ownerSubjectRef,subjectRef,approvalReceiptRef,startsAt,endsAt,requestLimit}={}){
  const owner=identity.getSubject(ownerSubjectRef),subject=identity.getSubject(subjectRef);
  if(owner?.status!=="active"||!owner.bootstrap_authority_receipt_ref||identity.subjectForLogin(owner.login)?.subject_ref!==ownerSubjectRef||
     subject?.status!=="active"||!/^user:academy:[a-f0-9]{64}$/.test(subjectRef)||!isHash(subject.enrollment_consent_receipt_ref)||
     !isHash(subject.enrollment_authority_receipt_ref)||identity.subjectForLogin(subject.login)?.subject_ref!==subjectRef)throw Error("enrolled_participant_required");
  if(!isHash(approvalReceiptRef)||approvalReceiptRef===subject.enrollment_authority_receipt_ref||approvalReceiptRef===subject.enrollment_consent_receipt_ref||
     !Number.isInteger(requestLimit)||requestLimit<1||requestLimit>PILOT_MAX_REQUESTS)throw Error("pilot_terms_invalid");
  const start=Date.parse(startsAt),end=Date.parse(endsAt),now=Date.now();
  if(!Number.isFinite(start)||!Number.isFinite(end)||start>now||end<=now||end<=start||end-start>PILOT_MAX_WINDOW_MS)throw Error("pilot_window_invalid");
  const terms=Object.freeze({owner_subject_ref:ownerSubjectRef,subject_ref:subjectRef,
    enrollment_receipt_ref:subject.enrollment_authority_receipt_ref,consent_receipt_ref:subject.enrollment_consent_receipt_ref,
    approval_receipt_ref:approvalReceiptRef,product,scope:RESEARCH_SCOPE,metric,limit:requestLimit,
    starts_at:new Date(start).toISOString(),ends_at:new Date(end).toISOString(),local_only:true,zero_spend_only:true});
  const proof=verifyAccessApproval(terms);
  if(proof?.approved!==true||proof.adult_eligibility_verified!==true||!Object.keys(terms).every(k=>proof[k]===terms[k])||
     typeof proof.expires_at!=="string"||!(Date.parse(proof.expires_at)>Date.now()))throw Error("pilot_approval_denied");
  // One stable idempotency key per subject, NOT per attempt or approval. This
  // intentionally supports no renewal or stacking without a separate policy.
  const key="academy:first-pilot:"+hash(subjectRef).slice(7);
  const binding=hash(terms);
  const authority={subject_ref:subjectRef,product,starts_at:terms.starts_at,ends_at:terms.ends_at,authority_receipt_ref:binding};
  // Record quota before access. If grant creation fails, the quota alone has
  // no execution authority; retry identical approved terms only.
  const e=gate.meter.registerEntitlement({...authority,idempotency_key:key+":quota",metric,limit:requestLimit,
    authority_state:"authoritative_verified",source:"academy-zero-spend-pilot"}).entitlement;
  if(e.subject_ref!==subjectRef||e.product!==product||e.metric!==metric||e.limit!==requestLimit||e.authority_receipt_ref!==binding||
     e.starts_at!==terms.starts_at||e.ends_at!==terms.ends_at)throw Error("pilot_entitlement_mismatch");
  const g=gate.passport.issueGrant({...authority,idempotency_key:key+":access",issuer_ref:ownerSubjectRef,
    scopes:[RESEARCH_SCOPE],max_delegation_depth:0,authority_state:"verified_identity_authority",purpose:"bounded-local-academy-research"}).grant;
  if(g.subject_ref!==subjectRef||g.product!==product||g.issuer_ref!==ownerSubjectRef||g.authority_receipt_ref!==binding||
     g.starts_at!==terms.starts_at||g.ends_at!==terms.ends_at||g.max_delegation_depth!==0||g.delegation_depth!==0||
     g.scopes.length!==1||g.scopes[0]!==RESEARCH_SCOPE||g.resource_refs.length!==0)throw Error("pilot_grant_mismatch");
  // Replaying a revoked grant never recreates it. Read back canonical state.
  const decision=gate.passport.authorize({subject_ref:subjectRef,product,scope:RESEARCH_SCOPE});
  if(decision.decision!=="allow"||decision.grant_id!==g.grant_id||!gate.passport.getGrantState(g.grant_id).active)throw Error("pilot_access_not_active");
  const quota=gate.meter.getEntitlementState(e.entitlement_id);
  if(!quota.active)throw Error("pilot_entitlement_not_active");
  return {state:"research_access_recorded",subject_ref:subjectRef,grant_id:g.grant_id,entitlement_id:e.entitlement_id,
    available_requests:quota.available,ends_at:terms.ends_at,terms_receipt_ref:binding,
    physical_compute_reserved:false,live_inference_verified:false,payment_verified:false,external_spend_authorized:false};
 };
}
