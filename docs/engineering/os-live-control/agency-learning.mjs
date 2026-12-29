// Isolated Evercraft OS Live Control learning experiment. Produces a modeled Context Fabric
// candidate from a fictional navigation pair, not a verified human observation.
// No persistent store, live identity, native input, grant or execution.
import {createHash} from 'node:crypto';
import {fictionalRequest,adviseAgencyStep,verifyAgencyReconciliation} from './agency-workflow.mjs';
const digest=value=>'sha256:'+createHash('sha256').update(JSON.stringify(value)).digest('hex');
const order=['account_search','account_summary','policy_detail','vehicle_detail','coverage_editor','change_review'];
export function proposeNavigationLesson(before,after){
 const req=fictionalRequest;
 // Verify BOTH observations against the original advisor, not just destination.
 const first=adviseAgencyStep(req,before);
 if(first.status!=='proposed'||!verifyAgencyReconciliation(req,before,req,after))
   return {status:'held_invalid_navigation',execution_authorized:false};
 const i=order.indexOf(before.screen),j=order.indexOf(after.screen);
 if(j<=i)return {status:'held_not_forward_navigation',execution_authorized:false};
 const last=adviseAgencyStep(req,after);
 // Only endpoint observations are known. Never invent intervening clicks.
 const evidence={schema:'evercraft.live-control.synthetic-navigation-lesson.v1',
   origin:before.screen,destination:after.screen,observed_revision_delta:after.revision-before.revision,
   next_kind:last.kind??'human_review_only',skipped_transitions_observed:false,
   evidence_state:'modeled',actual_human_work_verified:false,execution_authorized:false};
 return {status:'candidate_for_review',evidence,receipt_hash:digest(evidence)};
}
// Recompute from the fixture observations; explicit review is a TEST choice,
// not identity authentication. Context Fabric must separately authorize any write.
export function prepareNavigationContext({before,after,candidate,choice,actor_ref,observed_at}){
 if(choice!=='review_synthetic_candidate')throw Error('synthetic_review_required');
 const expected=proposeNavigationLesson(before,after);
 if(expected.status!=='candidate_for_review'||!candidate||JSON.stringify(candidate)!==JSON.stringify(expected))
   throw Error('navigation_candidate_mismatch');
 const e=expected.evidence;
 return {
   idempotency_key:'os-live-control:synthetic-navigation:'+expected.receipt_hash,
   actor_ref,namespace:'systemia',kind:'synthetic_procedure_candidate',
   title:'Evercraft OS Live Control navigation rehearsal: '+e.origin+' to '+e.destination,
   text:'Fictional same-request navigation changed from '+e.origin+' to '+e.destination+
     '. The existing advisor suggests '+e.next_kind+
     ' from the destination. Reinspect the current objective and identities before proposing another action. Intermediate steps were not observed. No action authority follows.',
   tags:['os-live-control','procedural','navigation','synthetic'],
   entity_ref:'os-live-control:synthetic-navigation:'+e.origin+':'+e.destination,
   predicate:'next_proposal_candidate',claim_value:e.next_kind,
   evidence_state:'modeled',content_trust_state:'derived_summary',visibility:'internal',
   source_ref:'os-live-control:synthetic-navigation:'+expected.receipt_hash,
   source_receipt_schema:e.schema,source_receipt_hash:expected.receipt_hash,observed_at
 };
}
