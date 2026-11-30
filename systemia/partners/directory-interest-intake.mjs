// Owner-side only. Read encrypted applications, project minimal candidate metadata,
// and use the existing Intake Fabric. No scheduler, CRM write or outreach here.
import {createHash} from 'node:crypto';
import {readPrivatePartnerApplication} from '../mcp/partners-public-inquiry.mjs';
import {validateOpportunityContext} from '../../public/opportunity-directory/interest-context.mjs';
const REF=/^EVP-[A-F0-9]{24}$/;
export function buildDirectoryIntakeCandidate(record,{adapterActorRef,receivedAt}={}){
 if(!record||record.schema!=='evercraft.partners.application.v1'||!REF.test(record.reference||'')||record.state!=='PENDING_HUMAN_REVIEW'||record.consent!==true||record.partner_activated!==false||record.outbound_authorized!==false||record.payment_created!==false)throw Error('directory_application_not_eligible');
 const context=validateOpportunityContext(record.opportunity_context);
 if(!context)throw Error('directory_context_invalid');
 if(!/^adapter:[a-z0-9-]{3,72}$/.test(adapterActorRef||'')||typeof receivedAt!=='string'||!Number.isFinite(Date.parse(receivedAt)))throw Error('directory_adapter_context_invalid');
 const key='directory-interest:'+record.reference;
 const digest=createHash('sha256').update(JSON.stringify([record.reference,context])).digest('hex');
 return {idempotency_key:key,adapter_actor_ref:adapterActorRef,source_type:'agent',source_ref:'evercraft-partners:directory-interest',external_event_id:key,source_trust_state:'untrusted_external',claimed_source_identity_ref:null,verified_source_identity_ref:null,content_ref:'private:partner-application:'+record.reference,content_fingerprint:'sha256:'+digest,intent_excerpt:'Founding sales or distribution interest. Review encrypted application and verify product fit, eligibility and terms. No agreement or outbound authority.',requested_capability_hints:['evercraft-partners','opportunity-fabric','partner-screening',...context.ids],claimed_priority:'normal',received_at:new Date(receivedAt).toISOString(),attachments:[]};
}
export function reconcileDirectoryApplication({reference,storeDir,key,intake,adapterActorRef,receivedAt=new Date().toISOString()}={}){
 if(!intake||typeof intake.ingest!=='function'||!REF.test(reference||''))throw Error('directory_reconciliation_invalid');
 const record=readPrivatePartnerApplication({storeDir,key,reference});
 if(!record.opportunity_context)return {state:'not_directory_application'};
 const candidate=buildDirectoryIntakeCandidate(record,{adapterActorRef,receivedAt});
 const result=intake.ingest(candidate);
 return {state:result.state,candidate_id:result.candidate?.candidate_id,receipt:result.receipt,execution_authority_granted:false,contains_applicant_pii:false};
}

/** Owner-side bridge for actual received directory fit/business emails.
 * Caller must resolve a real private interaction and review permission outside
 * this pure mapping. Nothing in an email or envelope authorizes execution.
 * References are opaque local identifiers, never email addresses or raw text.
 */
const REVIEW_SCHEMA='evercraft.directory-inquiry-review.v1';
const REVIEW_KEYS=new Set(['schema','caseId','revision','lane','topic','region']);
const WORK_TOPICS=new Set(['field','logistics','business','technical','creative','research','unsure']);
const BUSINESS_TOPICS=new Set(['hiring','payroll','safety','benefits','tax','bookkeeping','operations']);
const REGIONS=new Set(['Yakima','Washington','Other','Unspecified']);
const CASE=/^[a-f0-9]{24}$/;
function normalizeDirectoryReview(input){
 if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).some(k=>!REVIEW_KEYS.has(k))||input.schema!==REVIEW_SCHEMA||!CASE.test(input.caseId||'')||!Number.isInteger(input.revision)||input.revision<1||input.revision>9999||!REGIONS.has(input.region))throw Error('directory_review_envelope_invalid');
 if(!(input.lane==='workforce'?WORK_TOPICS:input.lane==='business'?BUSINESS_TOPICS:new Set()).has(input.topic))throw Error('directory_review_topic_invalid');
 return {schema:REVIEW_SCHEMA,caseId:input.caseId,revision:input.revision,lane:input.lane,topic:input.topic,region:input.region};
}
/** Receipt reference is only a pointer; authenticated owner-side code must
 * independently verify it against the private ledger before invoking this.
 * This module does not create a new inbox, classify email or make a hire.
 */
export function buildDirectoryInquiryCandidate(input,{adapterActorRef,receivedAt,sourceReceiptRef}={}){
 const r=normalizeDirectoryReview(input);
 if(!/^adapter:[a-z0-9-]{3,72}$/.test(adapterActorRef||'')||typeof receivedAt!=='string'||!Number.isFinite(Date.parse(receivedAt))||!/^private:interaction:[a-f0-9]{24}$/.test(sourceReceiptRef||''))throw Error('directory_review_source_invalid');
 const id='directory-inquiry:'+r.caseId+':v'+r.revision;
 const hints=r.lane==='workforce'?['opportunity-fabric','evercraft-workforce-review','skill:'+r.topic]:
 ['opportunity-fabric','evercraft-business-review','business-need:'+r.topic,...(r.topic==='operations'?[]:['ytp-resource-review'])];
 return {idempotency_key:id,adapter_actor_ref:adapterActorRef,source_type:'agent',source_ref:'evercraft-directory:owner-reviewed-inquiry',external_event_id:id,source_trust_state:'untrusted_external',claimed_source_identity_ref:null,verified_source_identity_ref:null,content_ref:sourceReceiptRef,content_fingerprint:'sha256:'+createHash('sha256').update(JSON.stringify([r,sourceReceiptRef])).digest('hex'),intent_excerpt:r.lane==='workforce'?'Review received workforce interest. No vacancy, placement or external referral authorized.':'Review received business resource inquiry. No provider assignment or third-party introduction authorized.',requested_capability_hints:hints,claimed_priority:'normal',received_at:new Date(receivedAt).toISOString(),attachments:[]};
}
export function reconcileDirectoryInquiry({input,intake,adapterActorRef,receivedAt,sourceReceiptRef}={}){
 if(!intake||typeof intake.ingest!=='function')throw Error('directory_review_intake_required');
 const candidate=buildDirectoryInquiryCandidate(input,{adapterActorRef,receivedAt,sourceReceiptRef});
 const result=intake.ingest(candidate);
 // Intake deduplicates by operation before checking content; reject changed
 // material under the same revision rather than accepting a stale receipt.
 if(result.candidate?.content_fingerprint!==candidate.content_fingerprint)throw Error('directory_review_revision_conflict');
 return {state:result.state,candidate_id:result.candidate.candidate_id,receipt:result.receipt,execution_authority_granted:false,external_referral_authorized:false,contains_applicant_pii:false};
}
