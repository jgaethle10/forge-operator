// Offline-only policy gate: a document receipt filename never certifies work.
// Accepts bounded aggregate evidence from legacy-public-demand-readonly.mjs.
// No network, filesystem, dispatch, timer, CRM or write capability.
export const RECOVERY_POLICY_SCHEMA='evercraft.public-demand.recovery-decision.v1';
const STAGES=['acquisition','extraction','review','triage','unknown'];
function count(value){
 if(!Number.isSafeInteger(value)||value<0||value>100000)return null;
 return value;
}
function holdStageSum(x){
 if(!x||typeof x!=='object'||Array.isArray(x)||
    Object.keys(x).length!==STAGES.length||
    !STAGES.every(k=>count(x[k])!==null))return null;
 return STAGES.reduce((sum,k)=>sum+x[k],0);
}
export function classifyDocumentRecovery(report){
 if(!report||report.schema!=='evercraft.public-demand.legacy-continuity-readonly.v1')
  throw Error('HOLD_UNTRUSTED_AUDIT_SCHEMA');
 const fields=[
  'planned_jobs','pending_jobs','receipt_files_present','recorded_receipts',
  'held_receipts','human_review_receipts','other_receipts',
  'historical_inbox_lineage_unverified_receipts',
  'historical_held_receipts_unverified',
  'historical_human_review_receipts_unverified',
  'historical_other_receipts_unverified','invalid_receipt_bindings'
 ];
 const n={};
 for(const key of fields){
  if(count(report[key])===null)throw Error('HOLD_UNTRUSTED_AUDIT_COUNTS');
  n[key]=report[key];
 }
 const currentStages=holdStageSum(report.current_hold_stage_counts);
 const historicalStages=holdStageSum(report.historical_hold_stage_counts_unverified);
 if(currentStages===null||historicalStages===null||
    n.pending_jobs+n.receipt_files_present!==n.planned_jobs||
    n.recorded_receipts+n.historical_inbox_lineage_unverified_receipts+
      n.invalid_receipt_bindings!==n.receipt_files_present||
    n.held_receipts+n.human_review_receipts+n.other_receipts!==n.recorded_receipts||
    n.historical_held_receipts_unverified+
      n.historical_human_review_receipts_unverified+
      n.historical_other_receipts_unverified!==
        n.historical_inbox_lineage_unverified_receipts||
    currentStages!==n.held_receipts||
    historicalStages!==n.historical_held_receipts_unverified)
  throw Error('HOLD_INCONSISTENT_AUDIT_EVIDENCE');
 if(report.owner_review_required!==true||
    report.legacy_service_retirement_authorized!==false||
    report.outreach_authorized!==false||
    report.real_revenue_verified!==false||
    report.private_files_modified!==false||
    report.private_content_disclosed!==false||
    report.network_performed!==false)
  throw Error('HOLD_AUDIT_AUTHORITY_INCONSISTENT');
 const held=n.held_receipts+n.historical_held_receipts_unverified;
 const humanReview=n.human_review_receipts+
  n.historical_human_review_receipts_unverified;
 const unknownHistory=n.historical_inbox_lineage_unverified_receipts+
  n.invalid_receipt_bindings;
 const workRemaining=n.pending_jobs+held+humanReview+
  n.other_receipts+n.historical_other_receipts_unverified+
  n.invalid_receipt_bindings;
 return {
  schema:RECOVERY_POLICY_SCHEMA,
  disposition:'OWNER_REVIEW_HOLD',
  receipt_files_present:n.receipt_files_present,
  planned_jobs:n.planned_jobs,
  pending_receipt_files:n.pending_jobs,
  held_document_jobs:held,
  historically_unverified_held_jobs:n.historical_held_receipts_unverified,
  potential_human_review_jobs:humanReview,
  historically_unverified_human_review_jobs:
    n.historical_human_review_receipts_unverified,
  historically_unverified_or_invalid_receipts:unknownHistory,
  reviewed_commercial_opportunities_verified:0,
  document_work_completion_verified:false,
  completed_jobs_claim_authorized:false,
  historical_inbox_lineage_certified:false,
  review_recommended:workRemaining>0,
  retry_authorized:false,
  automatic_retry_authorized:false,
  external_source_fetch_authorized:false,
  outreach_authorized:false,
  payment_authorized:false,
  production_deployment_authorized:false,
  legacy_service_retirement_authorized:false,
  new_scheduler_authorized:false,
  owner_approval_required:true,
  next_action:'classify_holds_and_independently_revalidate_historical_review',
  non_qualifying_evidence:'receipt_files_and_supervisor_cycles_are_not_completed_research',
  private_content_disclosed:false,
  runtime_changes_made:false
 };
}
