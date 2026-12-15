// Read-only commissioning evidence evaluator. Never grants execution authority.
// The lookup must be supplied by a trusted operator-side evidence store, not an agent.
export const REQUIRED_PROOFS = Object.freeze([
  "identity_provenance", "rights_privacy", "owned_binding", "sentinel_defense",
  "juniper_retrieval", "juniper_learning", "bounded_cost", "isolated_behavior"
]);
const hash = v => typeof v === "string" && /^sha256:[a-f0-9]{64}$/.test(v);
const id = v => typeof v === "string" && /^[a-z0-9][a-z0-9._:-]{0,127}$/.test(v);

export function evaluateCommissioning({ registry, agentId, revision, receiptRefs, lookupVerifiedReceipt, now = Date.now() } = {}) {
  const holds = [];
  const accepted = [];
  const result = () => Object.freeze({
    agent_id: agentId, revision,
    state: holds.length ? "held" : "eligible_for_operator_review",
    holds: Object.freeze(holds), accepted_proofs: Object.freeze(accepted),
    execution_authorized: false, runtime_activation_performed: false
  });
  const matches = Array.isArray(registry?.agents) ? registry.agents.filter(a => a?.id === agentId) : [];
  if (!id(agentId) || matches.length !== 1) holds.push("unknown_or_ambiguous_agent");
  const agent = matches[0];
  if (!Array.isArray(agent?.required_dna) || !["sentinel","juniper"].every(x => agent.required_dna.includes(x))) holds.push("inherited_dna_missing");
  if (typeof revision !== "string" || !/^[a-f0-9]{40}$/.test(revision)) holds.push("invalid_revision");
  if (!Number.isFinite(now)) holds.push("invalid_clock");
  if (typeof lookupVerifiedReceipt !== "function") holds.push("trusted_receipt_lookup_missing");
  if (holds.length) return result();
  const seen = new Set();
  for (const kind of REQUIRED_PROOFS) {
    const ref = receiptRefs && Object.hasOwn(receiptRefs, kind) ? receiptRefs[kind] : null;
    if (!hash(ref) || seen.has(ref)) { holds.push(kind + ":missing_or_duplicate_ref"); continue; }
    seen.add(ref);
    let r;
    try { r = lookupVerifiedReceipt(ref); } catch { holds.push(kind + ":lookup_failed"); continue; }
    if (!r || r.receipt_hash !== ref || r.agent_id !== agentId || r.revision !== revision ||
        r.proof_kind !== kind || r.verification_state !== "independently_verified" ||
        r.outcome !== "pass" || r.revoked !== false || r.synthetic !== false ||
        !Number.isFinite(r.observed_at_ms) || !Number.isFinite(r.expires_at_ms) ||
        r.observed_at_ms > now || r.expires_at_ms <= now ||
        r.expires_at_ms <= r.observed_at_ms) {
      holds.push(kind + ":invalid_or_unverified_evidence"); continue;
    }
    accepted.push(kind);
  }
  return result();
}
