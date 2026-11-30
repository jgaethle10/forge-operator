# SkyOps Parking owned rebuild

SkyOps is admitted to the existing `revenue` lane of the Kaidance company
heartbeat under mission `skyops-owned-rebuild-and-buyer-discovery-v1`.
This adds no scheduler and grants no outreach, payment, deployment or customer
data authority.

## Verified in this source stage

- The public product record remains discovery-only.
- `domain.mjs` supplies tenant/facility validation, server-side price math,
  overlap-aware capacity admission, idempotent reservation creation and a
  fail-closed actor authorization contract.
- `buyer-discovery.mjs` converts explicit public-source evidence into held
  Systemia review candidates. It does not crawl, contact or enroll prospects.
- `registry/skyops-prospect-evidence.v1.json` preserves the first four public
  operator observations. Ajax and Spotted Road currently carry the strongest
  visible workflow-fit signals; all buyer need, authority and budget remain
  unverified.
- The previous Base44 application is reference material, not runtime authority.

## Production gates still held

1. Durable tenant-scoped persistence and migrations.
2. Authenticated owner, manager and employee access matrix.
3. Transactional capacity locking around public booking.
4. Stripe checkout, verified webhooks, refunds and receipts.
5. Twilio consent, delivery, STOP/HELP and failure handling.
6. Two consecutive phone-based end-to-end acceptance runs.
7. Founder-approved first-operator pilot and controlled cutover.

Passing source tests is not proof of deployment, live payments, contacted
buyers, a signed customer or production readiness.
