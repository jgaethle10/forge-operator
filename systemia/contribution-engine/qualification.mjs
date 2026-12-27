// Review-only classifier. No network, claims, assignments, scheduling or payments.
export function classifyContribution(row, now = Date.now()) {
  const reasons = [];
  const isUrl = x => { try { const u = new URL(x); return u.protocol === 'https:' && !u.username && !u.password; } catch { return false; } };
  const date = Date.parse(row?.checkedAt);
  if (!isUrl(row?.sourceUrl) || !isUrl(row?.policyUrl)) reasons.push('source_or_policy_missing');
  if (!Number.isFinite(date) || date > now || now - date > 24 * 3600 * 1000) reasons.push('stale_or_missing_verification');
  if (row?.open !== true || row?.unclaimed !== true || row?.noCompetingPR !== true) reasons.push('availability_unverified');
  if (row?.eligible !== true || row?.noFee !== true || row?.rightsCleared !== true) reasons.push('eligibility_cost_or_rights_unverified');
  if (row?.deliveryVerified !== true || row?.isolatedWorkspace !== true) reasons.push('delivery_or_isolation_unverified');
  if (row?.aiPolicy !== 'assisted_allowed') reasons.push('ai_policy_restricted_or_unknown');
  if (row?.maintainerApproved !== true) reasons.push('maintainer_approval_missing');
  if (row?.deadline != null && (!Number.isFinite(Date.parse(row.deadline)) || Date.parse(row.deadline) <= now)) reasons.push('deadline_invalid_or_passed');
  const funded = row?.fundingVerified === true && Number.isSafeInteger(row?.amountMinor) && row.amountMinor > 0 && /^[A-Z]{3}$/.test(row?.currency ?? '') && isUrl(row?.fundingUrl) && row?.payoutTermsVerified === true;
  if (!funded) reasons.push('funding_or_payout_unverified');
  return { state: reasons.length ? 'hold' : 'review_candidate', reasons, funded, externalActionAuthorized: false, paymentVerified: false };
}
