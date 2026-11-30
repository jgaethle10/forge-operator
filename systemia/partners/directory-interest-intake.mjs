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
