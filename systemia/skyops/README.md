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
- `store.mjs` adds a private SQLite persistence boundary with schema versioning,
  full durability settings, an immediate write transaction around capacity
  admission, tenant/facility-scoped reads and append-only operational audit
  events. Customer identity remains an opaque reference in this stage.
- `auth.mjs` defines the owned staff trust boundary: short-lived HS256 sessions,
  strict tenant/facility/role claims, an eight-hour maximum lifetime and
  fail-closed verification. Raw frontend role fields are never authorization.
- `buyer-discovery.mjs` converts explicit public-source evidence into held
  Systemia review candidates. It does not crawl, contact or enroll prospects.
- `registry/skyops-prospect-evidence.v1.json` preserves the first four public
  operator observations. Ajax and Spotted Road currently carry the strongest
  visible workflow-fit signals; all buyer need, authority and budget remain
  unverified.
- The previous Base44 application is reference material, not runtime authority.

## Production gates still held

1. Versioned migration runner beyond the initial schema and backup/restore proof.
2. Identity-provider exchange, secret rotation/revocation and server middleware.
3. HTTP booking boundary plus multi-process contention and failure-injection proof.
4. Stripe checkout, verified webhooks, refunds and receipts.
5. Twilio consent, delivery, STOP/HELP and failure handling.
6. Two consecutive phone-based end-to-end acceptance runs.
7. Founder-approved first-operator pilot and controlled cutover.

Passing source tests is not proof of deployment, live payments, contacted
buyers, a signed customer or production readiness.
