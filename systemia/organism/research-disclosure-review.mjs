// Public-safe, source-only policy evaluator. No I/O, signatures, release or dispatch.
// Review inputs are assertions; authenticate them outside this pure evaluator.
export function reviewResearchDisclosure(record) {
  const held = (reasons) => ({status:"held_review_required",reasons,external_release_authorized:false,dispatch_authorized:false});
  if (!record || typeof record !== "object" || Array.isArray(record)) return held(["invalid_record"]);
  const reasons = [];
  const digest = x => typeof x === "string" && /^[a-f0-9]{64}$/.test(x);
  const nonempty = x => typeof x === "string" && x.trim().length > 0;
  const kinds = ["competition_submission","publication","commercial_license","humanitarian_license","open_source"];
  if (record.schema !== "evercraft.research-disclosure-review.v1") reasons.push("schema_invalid");
  if (!digest(record.artifact_sha256) || !digest(record.agreement_sha256) || !digest(record.dependency_manifest_sha256)) reasons.push("evidence_digest_missing");
  if (!kinds.includes(record.release_kind) || !nonempty(record.destination_id)) reasons.push("release_scope_missing");
  for (const field of ["ownership_verified","agreement_reviewed","dependency_rights_verified","confidentiality_reviewed","prior_disclosure_reviewed","patent_review_complete","required_deliverables_complete","privacy_and_safety_reviewed"]) if (record[field] !== true) reasons.push(field+"_required");
  const approval = record.review;
  if (!approval || approval.decision !== "reviewed_for_owner_decision" || !nonempty(approval.reviewer_id) || !nonempty(approval.evidence_id) || approval.artifact_sha256 !== record.artifact_sha256 || approval.agreement_sha256 !== record.agreement_sha256 || approval.dependency_manifest_sha256 !== record.dependency_manifest_sha256 || approval.release_kind !== record.release_kind || approval.destination_id !== record.destination_id) reasons.push("review_scope_not_bound");
  if (reasons.length) return held(reasons);
  return {status:"candidate_for_owner_decision",reasons:[],external_release_authorized:false,dispatch_authorized:false};
}
