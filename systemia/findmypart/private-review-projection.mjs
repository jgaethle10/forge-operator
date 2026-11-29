// Private owner-only, read-only review projection. Never mount on a public
// route, pass the intake key to Raven, or treat contact consent as AI consent.
import {createRecoveryCase,summarizeRecovery} from './recovery-engine.mjs';
import {readFindMyPartPrivateInquiry} from '../mcp/findmypart-public-inquiry.mjs';

export function reviewPrivateInquiry({storeDir,key,reference}={}){
 const record=readFindMyPartPrivateInquiry({storeDir,key,reference});
 if(record.consent!==true||record.state!=='NEW_HUMAN_REVIEW_REQUIRED'||
    record.agent_execution_authorized!==false||record.payment_created!==false)
   throw Error('review_state_required');
 if(typeof record.part_description!=='string'||record.part_description.length<10||
    record.part_description.length>1200||typeof record.equipment_context!=='string'||
    record.equipment_context.length<4||record.equipment_context.length>240)
   throw Error('invalid_private_review_fields');
 // Unstructured customer text stays in this operator process. Never create
 // artificial photo/manual references from a customer description.
 const recovery=createRecoveryCase({description:record.part_description,equipment:record.equipment_context});
 const summary=summarizeRecovery(recovery);
 return {schema:'evercraft.findmypart.owner-review-projection.v1',
   status:'held_for_human_review',reason:'no_authorized_evidence_processing_scope',
   source_count:summary.source_count,tracks:summary.tracks,
   safety_review_required:summary.safety_review_required,
   attachment_count:recovery.references.length,contains_buyer_pii:false,
   inference_performed:false,agent_execution_authorized:false,payment_created:false,
   fulfillment:recovery.fulfillment};
}


// Explicit operator assessment is not persisted as customer authentication.
// No customer details are copied into the draft or aggregate.
export function buildClarificationReview(record,{provenance='unknown'}={}){
 if(!['unknown','test','real'].includes(provenance))throw Error('invalid_owner_provenance');
 if(record?.consent!==true||record.state!=='NEW_HUMAN_REVIEW_REQUIRED'||record.agent_execution_authorized!==false||record.payment_created!==false||
 typeof record.part_description!=='string'||record.part_description.length<10||record.part_description.length>1200||
 typeof record.equipment_context!=='string'||record.equipment_context.length<4||record.equipment_context.length>240)throw Error('review_state_required');
 const recovery=createRecoveryCase({description:record.part_description,equipment:record.equipment_context});
 const flags={contains_buyer_pii:false,review_only:true,contact_authorized:false,agent_execution_authorized:false,payment_created:false,payment_verified:false,quote_authorized:false};
 if(provenance!=='real')return {schema:'evercraft.findmypart.clarification-review.v1',provenance,provenance_verified:false,state:provenance==='test'?'test_excluded':'confirm_inquiry_provenance',draft:null,...flags};
 // A text cue is never identity verification. Ask the owner to reconcile any
 // information already supplied, then ask only for still missing specifics.
 const combined=record.part_description+' '+record.equipment_context;
 const checklist=[
 {key:'equipment_identity',text:'Equipment manufacturer, model, year if applicable, and model or serial label',cue:/\b(?:model|serial|manufacturer|make)\b/i.test(combined)},
 {key:'part_identity',text:'Any part number, stamped markings, or label from the original part',cue:/\b(?:part\s*(?:number|no\.?|#)|oem|p\/n)\b/i.test(combined)},
 {key:'location_and_function',text:'Where the part fits and what it does; whether the complete assembly or a smaller component is needed',cue:/\b(?:assembly|component|left|right|front|rear|upper|lower)\b/i.test(combined)},
 {key:'photo_or_document',text:'A clear photo of the part and equipment label, or a manual diagram if available',cue:/\b(?:photo|picture|diagram|manual)\b/i.test(combined)}
 ].map(x=>({key:x.key,question:x.text,possible_text_cue:x.cue,state:'owner_check_required'}));
 const body=['Thanks for reaching out to FindMyPart. Before we recommend a replacement or a paid sourcing search, we want to make sure we understand exactly which part you need. Could you share any of the following details that you have not already provided?',...checklist.map(x=>'- '+x.question),'We can review these details first and let you know what sourcing options may be available. No purchase is required for this clarification.','FindMyPart | Evercraft LLC'].join('\n');
 return {schema:'evercraft.findmypart.clarification-review.v1',provenance,provenance_verified:false,state:'owner_review_clarification',checklist,safety_review_required:recovery.safety.review_required,draft:{subject:'A few details to identify your part',body,review_required:true},required_before_contact:['confirm_inquiry_authenticity_and_current_status','remove_questions_already_answered','verify_interaction_history_and_suppression','owner_approve_exact_response'],...flags};
}
export function clarifyPrivateInquiry({storeDir,key,reference,provenance}={}){
 return buildClarificationReview(readFindMyPartPrivateInquiry({storeDir,key,reference}),{provenance});
}
