# Engineer with Evercraft: contribution participation proposal

Status: founder direction captured; source-only candidate for Systemia admission. Not an offer, employment agreement, accepted contribution, payout obligation or live earnings service.

## Objective
Let eligible contributors see whether their accepted work is used commercially, what compensation terms were agreed, and the attributable settled receipts and resulting amounts. Reward actual contributions, never recruitment or enrollment. Independent education remains free of any obligation to work or surrender IP.

## Existing authorities
- Engineer workspace: local unsubmitted practice/contribution evidence; no identity or payment authority.
- Systemia and existing Mission Exchange: opt-in eligibility, scoped work, compensation and IP agreement, review, accepted contribution identifiers and dispute handling. Reuse #1873, #2695 and #2712; no separate workforce database or scheduler.
- Revenue Desk: verified sales and delivery evidence. Evercraft Payments: settlement/refund receipts. Existing authorized accounting/payroll/payout processes: disbursements and reconciliation.

## Proposed private lifecycle
1. Eligible participant chooses a contribution opportunity. Before productive work, agree scope, deliverable, IP/license, required guaranteed pay and any additional contingent share, defined revenue base, attribution period, rate/allocation, refunds, expenses, timing and dispute process. No speculative unpaid productive work as a condition of education.
2. Capture immutable contribution ID and evidence (artifact digest/version and reviewed acceptance). Retain rejected or superseded records without claiming they earn money. Participants may submit past independent creations for separate licensing review; do not retroactively assume rights or compensation.
3. Link accepted contributions to a specific commercial release/product version and agreement. Allocate shared attribution explicitly before calculating amounts. No claim that every product sale is attributable.
4. Reconcile unique verified settlement receipts, eligible product line items, refunds and adjustments against effective agreements; use integer currency minor units and deterministic rounding. Missing/ambiguous attribution or agreement = HOLD, not a zero-pay decision. Never duplicate a receipt allocation; preserve correction history.
5. Project authorized private contributor readback: submitted / under review / accepted / commercially used / eligible receipts pending / amount accrued / payment pending / paid / disputed. Show calculation basis, period, adjustments, payment reference and next action. No public identities, customer details or cross-contributor financial data.
6. Payout requires separate approved accounting/payment authority, legal classification, tax and age eligibility, funding, identity controls and reconciliation. Never delay required wages until a sale. No automatic provider calls from the browser. No recruitment bonuses, participation fees, guaranteed sales or promised rates in pilot.

## Acceptance gates
- Test one fictional contribution with two settled sales, duplicate receipt replay, refund, multiple contributor allocation, absent terms, disputed attribution, payout failure and payout reconciliation.
- Verify privacy/tenant separation, agreement versioning and audit history; obtain appropriate legal/tax review before real offers, especially minors and worker classification.
- Existing Systemia five-minute cycle may observe authorized private receipts; no new scheduler. Preserve outbound suspension and FindMyPart P0.
- No live earnings display or actual payout until independent receipt-backed approval and end-to-end owned runtime proof.

## Isolated arithmetic prototype
`systemia/university/contribution-scenario.mjs` is a synthetic-only, pure calculation candidate, not a workforce ledger or payment adapter. It uses a narrowly defined hypothetical base of USD settled eligible line amounts less refunds, basis-point allocations, and floor rounding per agreement per sale line. No rate or base is approved commercially. The same line's cumulative refund changes the original share rather than paying twice; identical event replays deduplicate, conflicting replays and unresolved terms hold. Its per-contributor projection is a fixture test, not authentication. This first model intentionally holds an aggregate allocation above 100%, even if periods don't overlap. Real work needs canonical accepted-release linkage, authenticated agreement and receipt adapters, authorized private views, immutable correction history, separate guaranteed pay and payout reconciliation. No live records may be supplied to this prototype.

## Contribution-to-release attribution prototype
`systemia/university/contribution-attribution.mjs` extends the synthetic calculator with deterministic SHA-256 fixture contribution IDs scoped to project, contributor and artifact digest. A reviewed release manifest must include each exact accepted artifact; each contribution must have matching versioned compensation terms and the synthetic settlement events must name the same release manifest. Attribution fingerprints are stable under reordering and change when the bound terms change. Missing review, mismatched artifacts, identity collisions and absent terms hold rather than invent earnings. This is a pure synthetic proof, not a signed receipt verifier or identity registry. No real contributor identifiers, customer data or settlements may be supplied. Live canonical identity, authenticated acceptance and release-manifest verification, immutable receipt history and private contributor readback require Systemia admission and separately authorized adapters.

## Contributor milestone notices
`systemia/university/contribution-notices.mjs` compares two synthetic receipt histories through the bound attribution evaluator. It produces non-dispatchable drafts for reviewed release linkage, first eligible sale and changed commercial activity (including refunds). Exact receipt replays do not generate a new transition; changed terms and rewritten histories hold. Deterministic draft keys are not a durable outbox or delivery receipt. The existing Evercraft Relay (`systemia/notification-fabric`) remains the only intended notification authority. Never send these fixture drafts to Relay: an authorized adapter must verify signed source receipts, bind the individual principal, verify service relationship/consent, persist a unique outbox event before delivery and reconcile Relay inbox/seen/ack receipts. Keep notification previews generic; amounts, contract details and customer evidence belong only in authenticated private readback. No new notification scheduler or channel.
