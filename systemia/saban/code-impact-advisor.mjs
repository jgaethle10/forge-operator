// Saban may consume Systemia's first-party architecture evidence, not execute it.
// Not mounted into any resident service, scheduler, or production decision path.
import {planOwnedImpact} from '../code-intelligence/owned-impact.mjs';

export function adviseSabanCodeChange({
  topology, changedFiles, expectedSourceRevision, maxDepth=3
}={}){
  const observed=topology?.source_revision;
  const holds=[];
  if(typeof expectedSourceRevision!=='string' || !expectedSourceRevision)
    holds.push('expected_snapshot_revision_required');
  if(typeof observed!=='string' || !observed)
    holds.push('snapshot_revision_unavailable');
  if(expectedSourceRevision && observed && expectedSourceRevision!==observed)
    holds.push('snapshot_revision_mismatch');
  if(holds.length)return {
    schema:'evercraft.saban.code-impact-advisory.v1',
    state:'HOLD',
    holds, observed_source_revision:observed||null,
    impact:null, code_change_authorized:false, deployment_authorized:false,
  };
  const impact=planOwnedImpact(topology,changedFiles,{maxDepth});
  return {
    schema:'evercraft.saban.code-impact-advisory.v1',
    state:impact.state==='ADVISORY_PARTIAL_STATIC'?'REVIEW_ONLY':'HOLD',
    holds:impact.state==='ADVISORY_PARTIAL_STATIC'?[]:[impact.state],
    observed_source_revision:observed,
    impact,
    code_change_authorized:false,
    deployment_authorized:false,
    tests_executed:false,
    requires_separate_review:true,
    runtime_or_receipt_proof:false,
  };
}
