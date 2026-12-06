import test from 'node:test';
import assert from 'node:assert/strict';
import {classifyDocumentRecovery} from '../systemia/organism/public-demand-recovery-policy.mjs';
const stages=()=>({acquisition:0,extraction:0,review:0,triage:0,unknown:0});
function evidence(overrides={}){
 return {
  schema:'evercraft.public-demand.legacy-continuity-readonly.v1',
  planned_jobs:20,pending_jobs:0,receipt_files_present:20,
  recorded_receipts:1,held_receipts:1,human_review_receipts:0,
  other_receipts:0,historical_inbox_lineage_unverified_receipts:19,
  historical_held_receipts_unverified:18,
  historical_human_review_receipts_unverified:1,
  historical_other_receipts_unverified:0,
  invalid_receipt_bindings:0,
  current_hold_stage_counts:{...stages(),extraction:1},
  historical_hold_stage_counts_unverified:{...stages(),extraction:18},
  owner_review_required:true,legacy_service_retirement_authorized:false,
  outreach_authorized:false,real_revenue_verified:false,
  private_files_modified:false,private_content_disclosed:false,
  network_performed:false,...overrides
 };
}
test('actual NextGen 20-file case is HOLD; 19 held and one human-review cannot become completed work',()=>{
 const r=classifyDocumentRecovery(evidence());
 assert.equal(r.planned_jobs,20);
 assert.equal(r.receipt_files_present,20);
 assert.equal(r.held_document_jobs,19);
 assert.equal(r.historically_unverified_held_jobs,18);
 assert.equal(r.potential_human_review_jobs,1);
 assert.equal(r.historically_unverified_human_review_jobs,1);
 assert.equal(r.historically_unverified_or_invalid_receipts,19);
 assert.equal(r.document_work_completion_verified,false);
 assert.equal(r.completed_jobs_claim_authorized,false);
 assert.equal(r.reviewed_commercial_opportunities_verified,0);
 assert.equal(r.legacy_service_retirement_authorized,false);
 assert.equal(r.external_source_fetch_authorized,false);
 assert.equal(r.automatic_retry_authorized,false);
 assert.equal(r.production_deployment_authorized,false);
 assert.equal(r.new_scheduler_authorized,false);
});
test('no receipt files still means pending work but no new worker or auto-retry',()=>{
 const r=classifyDocumentRecovery(evidence({
  planned_jobs:2,pending_jobs:2,receipt_files_present:0,
  recorded_receipts:0,held_receipts:0,
  historical_inbox_lineage_unverified_receipts:0,
  historical_held_receipts_unverified:0,
  historical_human_review_receipts_unverified:0,
  current_hold_stage_counts:stages(),
  historical_hold_stage_counts_unverified:stages()
 }));
 assert.equal(r.pending_receipt_files,2);
 assert.equal(r.review_recommended,true);
 assert.equal(r.new_scheduler_authorized,false);
 assert.equal(r.retry_authorized,false);
});
test('even a hypothetical fully reviewed receipt file does not imply a sale',()=>{
 const r=classifyDocumentRecovery(evidence({
  planned_jobs:1,pending_jobs:0,receipt_files_present:1,
  recorded_receipts:1,held_receipts:0,human_review_receipts:1,
  historical_inbox_lineage_unverified_receipts:0,
  historical_held_receipts_unverified:0,
  historical_human_review_receipts_unverified:0,
  current_hold_stage_counts:stages(),historical_hold_stage_counts_unverified:stages()
 }));
 assert.equal(r.reviewed_commercial_opportunities_verified,0);
 assert.equal(r.potential_human_review_jobs,1);
 assert.equal(r.outreach_authorized,false);
 assert.equal(r.payment_authorized,false);
});
test('inconsistent total files must fail closed',()=>{
 assert.throws(()=>classifyDocumentRecovery(evidence({receipt_files_present:19})),
  /HOLD_INCONSISTENT_AUDIT_EVIDENCE/);
});
test('inconsistent hold stage totals must fail closed',()=>{
 assert.throws(()=>classifyDocumentRecovery(evidence({historical_hold_stage_counts_unverified:stages()})),
  /HOLD_INCONSISTENT_AUDIT_EVIDENCE/);
});
test('invalid and unverified counts cannot overlap and inflate work',()=>{
 assert.throws(()=>classifyDocumentRecovery(evidence({invalid_receipt_bindings:1})),
  /HOLD_INCONSISTENT_AUDIT_EVIDENCE/);
});
test('authoritative flags from an untrusted audit cannot turn into production authorization',()=>{
 for(const k of ['legacy_service_retirement_authorized','outreach_authorized',
 'real_revenue_verified','private_files_modified','private_content_disclosed','network_performed']){
  assert.throws(()=>classifyDocumentRecovery(evidence({[k]:true})),
   /HOLD_AUDIT_AUTHORITY_INCONSISTENT/);
 }
});
test('negative fractional and overlarge counts never reach planning',()=>{
 for(const n of [-1,0.1,100001,Number.POSITIVE_INFINITY]){
  assert.throws(()=>classifyDocumentRecovery(evidence({planned_jobs:n})),
   /HOLD_UNTRUSTED_AUDIT_COUNTS/);
 }
});
test('untrusted schema and stage structure cannot authorize a decision',()=>{
 assert.throws(()=>classifyDocumentRecovery(evidence({schema:'untrusted'})),
  /HOLD_UNTRUSTED_AUDIT_SCHEMA/);
 assert.throws(()=>classifyDocumentRecovery(evidence({current_hold_stage_counts:{triage:1}})),
  /HOLD_INCONSISTENT_AUDIT_EVIDENCE/);
});
test('only fixed public-safe policy fields appear, never source links or private reasons',()=>{
 const r=classifyDocumentRecovery(evidence({
  private_document_text:'SECRET_VALUE_DO_NOT_PRINT',
  source_url:'https://www.susta.org/private.pdf',
  private_hold_reason:'PRIVATE_REASON_DO_NOT_PRINT'
 }));
 assert.doesNotMatch(JSON.stringify(r),/SECRET_VALUE_DO_NOT_PRINT|PRIVATE_REASON_DO_NOT_PRINT|private\.pdf/);
 assert.equal(r.private_content_disclosed,false);
 assert.equal(r.runtime_changes_made,false);
});
