/** Yakima Tax Pros | pure decision engine, no network, storage, PII or sending.
 * Decisions are only candidate routing suggestions. A separate authorized,
 * authenticated service and human review are required before any handoff.
 */
const SERVICES = new Set(['individual_tax','business_tax','bookkeeping','employer_support']);
const SAFE_ID = /^[a-zA-Z0-9_-]{1,80}$/;
function fail(reason) { return { status: 'held', reason, candidates: [] }; }
function validId(value) { return typeof value === 'string' && SAFE_ID.test(value); }
export function evaluateInquiry(input, professionals = [], partners = []) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return fail('invalid_inquiry');
  if (!SERVICES.has(input.service)) return fail('invalid_service');
  if (input.consentToIntroduction !== true) return fail('no_explicit_consent');
  if (typeof input.region !== 'string' || !input.region.trim() || input.region.length > 80) return fail('invalid_region');
  // Never handle tax records or personal identifiers in this pure routing layer.
  if (['ssn','taxId','taxDocuments','w2','bankAccount','email','phone','address'].some(k => k in input)) return fail('sensitive_payload_not_allowed');
  const region = input.region.trim().toLowerCase();
  const collection = input.service === 'employer_support' ? partners : professionals;
  if (!Array.isArray(collection)) return fail('invalid_directory');
  const eligible = collection.filter(p => p && typeof p === 'object'
    && validId(p.id) && p.active === true && p.verified === true
    && p.available === true && p.approvedForPublication === true
    && Array.isArray(p.services) && p.services.includes(input.service)
    && Array.isArray(p.regions) && p.regions.some(r => typeof r === 'string' && r.trim().toLowerCase() === region)
    && (input.service !== 'employer_support' || p.partnerApproval === true));
  if (!eligible.length) return fail('no_verified_available_participant');
  // No ranking/scoring by demographics, financial or sensitive attributes.
  return { status: 'review_required', reason: 'qualified_candidates_found', candidates: eligible.map(p=>p.id).sort() };
}

export function prepareIntroduction(decision, authorization) {
  if (!decision || decision.status !== 'review_required' || !Array.isArray(decision.candidates)) return fail('not_eligible');
  if (!authorization || authorization.humanApproved !== true || authorization.customerConsentCurrent !== true
    || !validId(authorization.selectedParticipantId)
    || !decision.candidates.includes(authorization.selectedParticipantId)) return fail('authorization_required');
  // Return a non-sending handoff instruction, not customer details.
  return { status: 'authorized_not_sent', participantId: authorization.selectedParticipantId };
}
