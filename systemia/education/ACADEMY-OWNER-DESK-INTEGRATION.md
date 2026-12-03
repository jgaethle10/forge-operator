# Academy owner desk | Systemia admission candidate

Founder request: one phone-first management projection for reusable lessons, learner capabilities, draft assignments, review, contributions and compensation attribution. Extend Academy PR #2695; do not replace its learner experience. This branch is intentionally stacked on its pinned launch candidate f9e680057c77a7521c9f582ffc5410340b59279e, not a new release or scheduler. Leave the immersive workspace and commercial recording lane intact.

## Existing sources and ownership
- #1873 Infinite Classroom: curriculum versions, progress and educator publishing.
- #2695 Academy: learner UI, practice receipts, device-first workflow. Existing Fabric /engineer/ launch route is gated.
- #1344 / systemia/human-mission-exchange-v0: adult work eligibility, funded scopes, consent, terms and dedupe; preflight is hypothetical only.
- Systemia University: evidence and competency review. #2712 Academy commercial training: packaging and sellable lessons, not work eligibility.
- Existing Revenue Desk / Evercraft Payments / approved compensation authority: settled money, linked costs, terms, attribution and payment receipts.
- Identity/Passport, Network, NodeSeed and Saban Compute Exchange #543: identity, separate device grants, optional compute enrollment. A learner profile never grants hardware access.

## Projection contract (proposed, not an implemented API)
Private role-gated projection from authoritative records, using stable IDs rather than names; versioned lesson ID, learner ID, scope ID, canonical project and work-item ID, reviewer ID, evidence receipt ID, outcome/settlement ID and compensation receipt ID. Separate draft, submitted, revision requested, accepted, independently verified, commercial attribution pending, settled and paid. Preserve append-only state transitions, source revision, receipt hashes, timestamps, authority, and idempotency keys. No private data in GitHub. Do not accept user-entered receipt strings as truth. Reconcile existing project work ownership/leases before assignment; never create a second work queue or duplicate scheduler. Existing Kaidance heartbeat is the only scheduled orchestration. Keep FindMyPart P0.

## Pilot acceptance gates
1. Private Systemia admits the work and confirms no overlapping scope, role authorization, current source contracts and existing runner binding.
2. Real authenticated owner and consenting adult learner, with least privilege, private storage, deletion/export, no access by default. Younger learners stay in separate noncommercial Explorer practice, with appropriate privacy and consent safeguards. Training is optional; productive work is separately scoped and fairly compensated under applicable rules, not unpaid training. Any revenue share is supplemental under explicit written terms, never a substitute for lawful pay.
3. Create/revise one lesson in canonical curriculum, assign one funded adult task only after Mission Exchange authority, review independently, reconcile immutable contribution receipt, and record actual customer settlement and contributor payment through their existing authorities. Never invent revenue or payout, automate payment, or require education purchase for work eligibility.
4. Confirm phone/desktop usability, authorization/negative tests, stale/conflicting receipt rejection, duplicate assignment prevention, cross-device continuity and rollback. Existing Yard/Compute release, TLS and external route receipt required before calling it live.

## Present deliverable
public/apps/evercraft-academy/owner-preview.html is a dependency-free fictional planning preview with local tab state and draft JSON export. No actual records, credentials, persistent storage, private API calls, verified work, money, device access or dispatch. Ten in-process assertions checked record allowlisting, required title, recommendation gates, duplicate detection and non-authoritative export. Browser acceptance and private integration are not yet verified. No new runtime/listener/scheduler. This source is not a published ChatGPT Site.
