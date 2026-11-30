// Source-only MicroCommerce review candidate; no IO, credentials, provider traffic or live authorization.
// Inputs are owner-supplied, not independently verified. Never use as dispatch or payment authority.
export function reviewMicrocommerce(candidates, { nowMs, budgetCents = 0 } = {}) {
  if (!Array.isArray(candidates) || !Number.isFinite(nowMs) || !Number.isSafeInteger(budgetCents) || budgetCents < 0) throw new Error("invalid review inputs");
  const lanes = ["affiliate", "dropship", "print-on-demand", "digital"];
  const counts = new Map();
  for (const c of candidates) if (c && typeof c.id === "string") counts.set(c.id, (counts.get(c.id) ?? 0) + 1);
  const cents = x => Number.isSafeInteger(x) && x >= 0 && x <= 100000000;
  const rows = candidates.map(c => {
    c = c && typeof c === "object" ? c : {};
    const blockers = [];
    if (!/^[a-z0-9][a-z0-9-]{0,79}$/.test(c.id ?? "")) blockers.push("invalid_id");
    if (counts.get(c.id) > 1) blockers.push("duplicate_id");
    if (!lanes.includes(c.lane)) blockers.push("invalid_lane");
    const evidence = Array.isArray(c.evidence) && c.evidence.length > 0 && c.evidence.every(e => {
      if (!e || typeof e.url !== "string" || !/^https:\/\/[a-z0-9-]+(?:\.[a-z0-9-]+)+(?:\/[^\s]*)?$/i.test(e.url) || typeof e.observedAt !== "string") return false;
      const age = nowMs - Date.parse(e.observedAt);
      return Number.isFinite(age) && age >= 0 && age <= 7 * 86400000;
    });
    if (!evidence) blockers.push("missing_or_stale_evidence");
    for (const field of ["channelEligibility", "assetRights", "fulfillment", "consumerTerms"]) if (c[field] !== "documented") blockers.push("missing_" + field);
    const fields = ["unitReceiptCents", "supplierCostCents", "shippingCents", "feesCents", "refundReserveCents", "otherVariableCents", "peakCashCents"];
    const complete = fields.every(k => cents(c[k]));
    let contributionCents = null;
    if (!complete) blockers.push("incomplete_economics");
    else {
      contributionCents = c.unitReceiptCents - c.supplierCostCents - c.shippingCents - c.feesCents - c.refundReserveCents - c.otherVariableCents;
      if (contributionCents <= 0) blockers.push("nonpositive_contribution");
      if (c.peakCashCents > budgetCents) blockers.push("cash_gate");
      // Only allow documented customer-funded POD models as review hypotheses.
      // Provider documentation does not establish account enrollment or actual cash exposure.
      const fundingTerms = {
        "printify-pop-up": "https://help.printify.com/hc/en-us/articles/12051129478417-What-is-Printify-Pop-Up-Store",
        "printful-quick-stores": "https://help.printful.com/hc/en-us/articles/50265775755281-How-do-Quick-Stores-payments-work"
      };
      const fundingUrl = Object.hasOwn(fundingTerms,c.fundingProvider) ? fundingTerms[c.fundingProvider] : null;
      const customerFunded = c.lane === "print-on-demand" && c.fundingModel === "customer_payment_provider_deducts" &&
        c.fundingAccountTerms === "documented" && evidence && fundingUrl !== null &&
        c.evidence.some(e=>e.url===fundingUrl);
      if (c.fundingModel === "customer_payment_provider_deducts" && !customerFunded) blockers.push("unverified_funding_model");
      if (["dropship","print-on-demand"].includes(c.lane) && !customerFunded && c.peakCashCents < c.supplierCostCents + c.shippingCents) blockers.push("cash_reserve_understated");
    }
    if (!Number.isSafeInteger(c.prepMinutes) || c.prepMinutes < 1 || c.prepMinutes > 100000) blockers.push("unknown_preparation_time");
    if (!Number.isSafeInteger(c.payoutLagDays) || c.payoutLagDays < 0 || c.payoutLagDays > 365) blockers.push("unknown_payout_lag");
    return { id: typeof c.id === "string" && /^[a-z0-9][a-z0-9-]{0,79}$/.test(c.id) ? c.id : null, lane: lanes.includes(c.lane) ? c.lane : null, status: blockers.length ? "held" : "review_candidate", blockers, simulatedContributionCents: contributionCents, peakCashCents: complete ? c.peakCashCents : null, prepMinutes: Number.isSafeInteger(c.prepMinutes) ? c.prepMinutes : null, payoutLagDays: Number.isSafeInteger(c.payoutLagDays) ? c.payoutLagDays : null, dispatch_authorized: false, spend_authorized: false, publication_authorized: false, live_checkout_authorized: false };
  });
  rows.sort((a,b) => Number(b.status === "review_candidate") - Number(a.status === "review_candidate") || (a.payoutLagDays ?? Infinity) - (b.payoutLagDays ?? Infinity) || (b.simulatedContributionCents ?? -Infinity) - (a.simulatedContributionCents ?? -Infinity) || (a.prepMinutes ?? Infinity) - (b.prepMinutes ?? Infinity) || String(a.id).localeCompare(String(b.id)));
  return { schema: "evercraft.microcommerce.review.v1", evidence_class: "self_reported_inputs_simulated_economics_not_provider_verification", candidates: rows, next_review_id: rows.find(r=>r.status==="review_candidate")?.id ?? null, lanes: lanes.map(lane=>({lane, candidates:rows.filter(r=>r.lane===lane).length, reviewable:rows.filter(r=>r.lane===lane && r.status==="review_candidate").length})), actual_revenue_cents: null, dispatch_authorized: false, spend_authorized: false, publication_authorized: false, live_checkout_authorized: false };
}
