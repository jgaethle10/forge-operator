// ESHS-001 source-only advisory evaluator. Never grants an execution lease.
// Caller must independently authenticate current mission state and the complete decision,
// verify signatures, reviewer identity/independence, revocation, replay and budget reservations.
// No trusted verifier or production integration is provided here. Times are UTC epoch ms.
export function assessResearchStewardship(input, verifyDecision) {
  const hold = reason => Object.freeze({status:"hold",reason,execution_authorized:false});
  const actions = ["research","disclose","deploy"];
  const tiers = ["R0","R1","R2","R3"];
  try {
    if (!input || typeof input !== "object" || typeof verifyDecision !== "function") return hold("unverified_context");
    const {mission,decision,now} = input;
    const validText = x => typeof x === "string" && x.trim() === x && x.length > 0 && x.length <= 512;
    if (!mission || !decision || !Number.isSafeInteger(now) || now < 0) return hold("missing_context");
    if (mission.stop_work !== false || decision.stop_work !== false) return hold("stop_or_unknown");
    if (!tiers.includes(mission.risk) || mission.risk === "R3") return hold("risk_hold");
    if (!actions.includes(mission.action) || !validText(mission.id) || !validText(mission.scope_digest) || !validText(mission.owner)) return hold("invalid_scope");
    if (decision.policy !== "ESHS-001-v1" || decision.mission_id !== mission.id || decision.scope_digest !== mission.scope_digest || decision.owner !== mission.owner || decision.risk !== mission.risk || decision.action !== mission.action) return hold("decision_binding_mismatch");
    if (!Number.isSafeInteger(decision.issued_at) || !Number.isSafeInteger(decision.expires_at) || decision.issued_at > now || decision.expires_at <= now || decision.expires_at <= decision.issued_at) return hold("decision_time_invalid");
    if (!validText(decision.receipt_ref) || verifyDecision(input) !== true) return hold("authority_unverified");
    if (decision.data_rights !== "cleared" || decision.ip_rights !== "cleared" || decision.safety !== "cleared") return hold("clearance_missing");
    if (decision.external_review !== "cleared_or_not_required") return hold("external_review_missing");
    if (!Number.isFinite(mission.compute_budget) || mission.compute_budget < 0 || !Number.isFinite(mission.compute_used) || mission.compute_used < 0 || !Number.isFinite(mission.compute_requested) || mission.compute_requested < 0 || mission.compute_used + mission.compute_requested > mission.compute_budget) return hold("compute_budget_hold");
    if (mission.risk !== "R0" && decision.human_review !== "verified") return hold("human_review_missing");
    if (mission.risk === "R2" && decision.independent_review !== "verified") return hold("independent_review_missing");
    if (mission.action !== "research" && (decision.independent_validation !== "verified" || decision.release_review !== "verified")) return hold("release_review_missing");
    if (mission.action === "deploy" && (decision.deployment_review !== "verified" || decision.rollback_plan !== "verified" || decision.access_plan !== "verified")) return hold("deployment_review_missing");
    return Object.freeze({status:"eligible_for_existing_authorization_review",reason:"policy_checks_passed",execution_authorized:false});
  } catch {
    return hold("verification_error");
  }
}
