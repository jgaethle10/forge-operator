import crypto from "node:crypto";
import assert from "node:assert/strict";
import {
  freezeForwardPaperCohort,
  validateFrozenProtocol,
  scoreForwardPaperCohort,
} from "./edge-forward-paper.mjs";

const review = {
  signal_key: "ai_models|sec_8_k|SOXX|1d",
  cluster_key: "ai_models|sec_8_k|SPY",
  adversarial_status: "FORWARD_PAPER_ELIGIBLE",
};
const evaluation = {
  signal_key: review.signal_key,
  rockies_range: "ai_models",
  observation_kind: "sec_8_k",
  instrument: "SOXX",
  benchmark: "SPY",
  lag_key: "1d",
  learned_direction: "POSITIVE_EXCESS_RETURN",
};
const enrolled = "2026-10-01T00:00:00.000Z";
const protocol = freezeForwardPaperCohort(review, evaluation, {
  enrolled_at: enrolled,
  transaction_cost_bps: 5,
  minimum_forward_events: 2,
  minimum_distinct_origins: 2,
});
assert.equal(validateFrozenProtocol(protocol), true);
assert.equal(protocol.live_trade_authority, false);

assert.throws(() => validateFrozenProtocol({ ...protocol, lag_key: "5d" }), /protocol_mutated/);
assert.throws(() => freezeForwardPaperCohort({ ...review, adversarial_status: "REJECT_OR_RESEARCH_MORE" }, evaluation), /candidate_not_eligible/);

const rows = [
  { signal_key: review.signal_key, observed_at: "2026-09-30T20:00:00Z", origin_entity_ref: "old", forward_return: 1, benchmark_return: 0 },
  { signal_key: review.signal_key, observed_at: "2026-10-02T20:00:00Z", origin_entity_ref: "a", forward_return: 0.02, benchmark_return: 0.005 },
  { signal_key: review.signal_key, observed_at: "2026-10-03T20:00:00Z", origin_entity_ref: "b", forward_return: 0.015, benchmark_return: 0.005 },
];
const score = scoreForwardPaperCohort(protocol, rows);
assert.equal(score.forward_events, 2);
assert.equal(score.distinct_origins, 2);
assert.equal(score.status, "FORWARD_PAPER_PASS");
assert.equal(score.live_trade_authority, false);

// Regression: expenses must worsen returns, regardless of frozen direction.
const negProtocol = freezeForwardPaperCohort(review, {
  ...evaluation, learned_direction: "NEGATIVE_EXCESS_RETURN",
}, { enrolled_at: enrolled, transaction_cost_bps: 5, minimum_forward_events: 2, minimum_distinct_origins: 2 });
function scoreMove(p, move) {
  return scoreForwardPaperCohort(p, rows.slice(1).map(row => ({
    ...row, forward_return: move, benchmark_return: 0,
  })));
}
for (const [p, move, expected, status] of [
  [protocol, -0.0002, -0.0007, "FORWARD_PAPER_PENDING_OR_FAIL"],
  [negProtocol, 0.0002, -0.0007, "FORWARD_PAPER_PENDING_OR_FAIL"],
  [protocol, 0.0002, -0.0003, "FORWARD_PAPER_PENDING_OR_FAIL"],
  [negProtocol, -0.0002, -0.0003, "FORWARD_PAPER_PENDING_OR_FAIL"],
  [protocol, 0.001, 0.0005, "FORWARD_PAPER_PASS"],
  [negProtocol, -0.001, 0.0005, "FORWARD_PAPER_PASS"],
  [protocol, 0, -0.0005, "FORWARD_PAPER_PENDING_OR_FAIL"],
  [negProtocol, 0, -0.0005, "FORWARD_PAPER_PENDING_OR_FAIL"],
]) {
  const result = scoreMove(p, move);
  assert.ok(Math.abs(result.mean_signed_excess_return_net - expected) < 1e-12);
  assert.equal(result.status, status);
  assert.equal(result.live_trade_authority, false);
}
for (const invalid of [undefined, null, "", "0.01", false, Infinity, NaN]) {
  for (const field of ["forward_return", "benchmark_return"]) {
    const result = scoreForwardPaperCohort(protocol, [rows[1], { ...rows[2], [field]: invalid }]);
    assert.equal(result.checks.valid_finite_returns, false);
    assert.equal(result.status, "FORWARD_PAPER_PENDING_OR_FAIL");
  }
}
for (const invalid of [-5, NaN, Infinity, "5"]) {
  assert.throws(() => freezeForwardPaperCohort(review, evaluation, {
    transaction_cost_bps: invalid,
  }), /transaction_cost_invalid/);
}
assert.throws(() => freezeForwardPaperCohort(review, { ...evaluation, learned_direction: "UNKNOWN" }),
  /direction_invalid/);

// Legacy protocol hashes remain unchanged, but invalid legacy parameters cannot pass.
const { protocol_hash: oldHash, cohort_id: oldId, ...legacyBody } = protocol;
for (const change of [{ transaction_cost_bps: -5 }, { learned_direction: "UNKNOWN" }]) {
  const body = { ...legacyBody, ...change };
  function stable(value) {
    if (Array.isArray(value)) return value.map(stable);
    if (value && typeof value === "object") return Object.fromEntries(Object.keys(value).sort().map(k => [k, stable(value[k])]));
    return value;
  }
  const hash = crypto.createHash("sha256").update(JSON.stringify(stable(body))).digest("hex");
  const legacy = { ...body, protocol_hash: hash, cohort_id: "edgepaper_" + hash.slice(0,20) };
  assert.equal(validateFrozenProtocol(legacy), true);
  assert.equal(scoreForwardPaperCohort(legacy, rows).status, "FORWARD_PAPER_PENDING_OR_FAIL");
}

console.log(JSON.stringify({
  ok: true,
  schema: "evercraft.daytrade.forward-paper-proof.v1",
  immutable_protocol_hash: true,
  retroactive_events_excluded: true,
  forward_only_scoring: true,
  live_trade_authority: false,
}));
