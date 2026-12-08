// Living Archive: read-only proposal preflight. No admission, dispatch, writes or network.
// Call only from an authorized Systemia-owned adapter. Resolver callbacks are trusted
// boundary dependencies, not proof of their own authenticity.
const DRAFT = 'evercraft.archive.review-drafts.v1';
const TOKEN = /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/;
const HASH = /^[a-f0-9]{64}$/;
const ISSUE = /^https:\/\/github\.com\/jgaethle10\/[A-Za-z0-9_.-]+\/issues\/[1-9]\d*$/;
const ROUTES = new Set(['review','revenue','research','recovery_rebuild','engineering','continuity','hold']);
const DISPOSITIONS = new Set(['request_evidence','candidate_lesson','record_hypothesis','resolve_decision_review','propose_work','hold','no_action']);
const FIELDS = ['record_id','source_stream','source_sequence','record_sha256','archive_ref','disposition','route','next_action','priority','github_issue','rationale','state','requires_conflict_check','requires_authorized_review'];
const safe = s => typeof s === 'string' && s.length <= 240 && !/[\x00-\x1f]/.test(s);
const tok = s => typeof s === 'string' && TOKEN.test(s);
const ident = d => JSON.stringify([d.source_stream,d.record_id]);
const hold = (d,reason) => ({identity:ident(d),status:'hold',reason,admitted:false});
function check(d) {
  if(!d || typeof d!=='object' || Object.keys(d).length!==FIELDS.length || FIELDS.some(k=>!Object.hasOwn(d,k))) throw Error('invalid_draft_shape');
  if(!tok(d.record_id)||!tok(d.source_stream)||!tok(d.archive_ref)||typeof d.record_sha256!=='string'||!HASH.test(d.record_sha256)||!Number.isSafeInteger(d.source_sequence)||d.source_sequence<0) throw Error('invalid_provenance');
  if(!ROUTES.has(d.route)||!DISPOSITIONS.has(d.disposition)||!safe(d.next_action)||!d.next_action.trim()||!safe(d.rationale)||!Number.isInteger(d.priority)||d.priority<0||d.priority>5||typeof d.github_issue!=='string'||(d.github_issue&&!ISSUE.test(d.github_issue))) throw Error('invalid_review');
  if(d.state!=='draft_not_admitted'||d.requires_conflict_check!==true||d.requires_authorized_review!==true) throw Error('invalid_authority');
}
export async function preflightReviewDrafts(batch,{resolveEvidence,resolveWork,authorizeReview}={}) {
  if(!batch||batch.schema!==DRAFT||batch.authority!=='none'||batch.requires_systemia_admission!==true||!Array.isArray(batch.drafts)||batch.drafts.length>250||Object.keys(batch).some(k=>!['schema','exported_at','authority','requires_systemia_admission','drafts'].includes(k))) throw Error('invalid_batch');
  if(typeof resolveEvidence!=='function'||typeof resolveWork!=='function'||typeof authorizeReview!=='function') throw Error('trusted_resolvers_required');
  const seen=new Set();
  // Validate whole batch before contacting any boundary; snapshot against mutation.
  const rows=batch.drafts.map(d=>{check(d);const k=ident(d);if(seen.has(k))throw Error('duplicate_draft_identity');seen.add(k);return Object.freeze({...d})});
  const results=[], proposedActions=new Set();
  for(const d of rows) {
    try {
      // Never forward historical text to an external connector. These callbacks
      // must run locally and enforce the caller's permissions and redaction.
      const auth=await authorizeReview(d);
      if(auth?.allowed!==true||!tok(auth.review_receipt)) {results.push(hold(d,'authorized_review_required'));continue}
      const evidence=await resolveEvidence({source_stream:d.source_stream,record_id:d.record_id,archive_ref:d.archive_ref});
      if(evidence?.verified!==true||evidence.privacy!=='approved_internal_metadata'||!tok(evidence.verification_receipt)||!tok(evidence.project_ref)||evidence.source_stream!==d.source_stream||evidence.record_id!==d.record_id||evidence.source_sequence!==d.source_sequence||evidence.archive_ref!==d.archive_ref||evidence.record_sha256!==d.record_sha256){results.push(hold(d,'evidence_mismatch_or_unverified'));continue}
      if(d.disposition!=='propose_work'||['review','hold'].includes(d.route)){results.push({identity:ident(d),status:'review_only',review_receipt:auth.review_receipt,admitted:false});continue}
      // Work resolver must compare active GitHub issues/PRs, mission, pending
      // dispatch, owner and action identity; lack of coverage is a HOLD.
      const work=await resolveWork({project_ref:evidence.project_ref,route:d.route,next_action:d.next_action,github_issue:d.github_issue,source_stream:d.source_stream,record_id:d.record_id,record_sha256:d.record_sha256});
      if(work?.coverage_complete!==true||!tok(work.check_receipt)||!tok(work.action_ref)||!tok(work.owner_ref)||!['existing','none','conflict','unknown'].includes(work.status)){results.push(hold(d,'work_coverage_incomplete'));continue}
      if(work.status==='conflict'||work.status==='unknown'){results.push(hold(d,'work_conflict_or_unknown'));continue}
      if(work.status==='existing'&&(!ISSUE.test(work.github_issue||'')||!tok(work.mission_ref)||!tok(work.action_ref))){results.push(hold(d,'existing_work_reference_invalid'));continue}
      if(d.github_issue&&(work.status!=='existing'||d.github_issue!==work.github_issue)){results.push(hold(d,'requested_issue_not_reconciled'));continue}
      // Stable action identity comes from existing Systemia resolver, not free text.
      // Existing admission must atomically recheck current evidence, coverage and
      // action identity before issuing a durable receipt. This is not a permit.
      const actionIdentity=JSON.stringify([evidence.project_ref,work.action_ref]);
      if(proposedActions.has(actionIdentity)){results.push(hold(d,'duplicate_action_in_batch'));continue}
      proposedActions.add(actionIdentity);
      results.push({identity:ident(d),status:work.status==='existing'?'propose_link_existing':'propose_new_work_review',admitted:false,
        proposal:{schema:'evercraft.archive.action-proposal.v1',project_ref:evidence.project_ref,owner_ref:work.owner_ref,action_ref:work.action_ref,
          idempotency_material:actionIdentity,
          source_stream:d.source_stream,record_id:d.record_id,source_sequence:d.source_sequence,record_sha256:d.record_sha256,archive_ref:d.archive_ref,
          route:d.route,next_action:d.next_action,review_receipt:auth.review_receipt,verification_receipt:evidence.verification_receipt,work_check_receipt:work.check_receipt,
          github_issue:work.status==='existing'?work.github_issue:null,mission_ref:work.status==='existing'?work.mission_ref:null,
          requires_atomic_recheck:true,requires_systemia_admission:true,external_action_authorized:false}});
    } catch {results.push(hold(d,'resolver_unavailable'))}
  }
  return {schema:'evercraft.archive.preflight.v1',authority:'none',admitted_count:0,results};
}
