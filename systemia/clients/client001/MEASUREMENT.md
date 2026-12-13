# Client 001 | On The Go | zero-homework measurement architecture

**State: SOURCE-STAGED, DISABLED, NOT SERVING, NOT BILLABLE.**
Juan's website design was approved, per the founder. This is not a request to
re-approve it. Website design approval does not grant access to payment records,
visitor telemetry, customer contacts, or a performance fee. Real domain/DNS/TLS
customer publication is a different release gate.

## What is built

- `growth-ledger.mjs`: evidence-tiered stages from distribution through
  completed paid services; no invented causality or fees.
- `measurement-runtime.mjs`: **dormant** first-party POST handler at
  `/__client001/measure` (NOT mounted on any public router).
  No server starts by importing it. When an authorized operator explicitly
  constructs the handler with `enabled:true`, exact approved hostname,
  private directory, and approved campaign registry, it accepts ONLY
  `page_visit` and `cta_intent` events. There is no customer identity,
  phone, email, VIN, IP, user-agent, referrer, path history, cookie, browser ID,
  session, payment or free-form text. It stores daily source/campaign/event
  counts in private mode 0600 files under a mode 0700 directory.
- `draftCampaignLink`: creates human-review **draft** source-tagged URLs for
  the EXACT configured HTTPS host. A tagged link can be copied, edited, shared
  or forged and is not verified referral attribution or a customer sale.
- `scripts/client001-monthly-impact.mjs`: read-only aggregate report showing
  Not evidenced for missing signals, and categorically declining to assert
  incremental customer revenue or Evercraft commission absent independent
  proof and a separate compensation agreement.

## Safety/limitations

The handler is NOT wired into `fabric-local-runtime.mjs`, Caddy, the
customer preview or a public `<script>`. Nothing collects visits as a
result of merging this code. Its default is disabled/404. No new daemon,
scheduler, port, payment link, analytics vendor, third-party cookie, or
commercial invoice is created. Daily event counts, not unique visitors,
and source tags, not payment evidence, are all it can produce. Reloads,
bots and forged Host/Origin headers can bias counts. Do not use counters
to bill a client or assert a causal business lift.

The module itself never stores IP addresses or visitor records. This does
**not** imply that any eventual reverse proxy, firewall or other infrastructure
logs no IP addresses. Those layers need a separate retention/privacy review.
The current file cleanup deletes data older than 31 days upon a **new accepted
event**, so an inactive site needs an operator-approved retention maintenance
hook in the existing Systemia heartbeat (NOT a second scheduler).

## Admission checklist BEFORE enabling any production event collection

1. Explicitly establish Juan's scoped authorization for measurement (separate
   from previously confirmed website approval), the minimal on-site privacy
   notice, purpose, retention, contact/privacy request process and applicable
   consent/opt-out handling. Confirm local legal obligations separately.
2. Verify client-owned/delegated DNS authority and exact customer hostname,
   trusted HTTPS and independent browser QA, and rule out unapproved hosts.
   Test the Caddy + reverse proxy path; no assumption that a source merge
   creates public ingress.
3. Secure an owner-authorized, client-specific private state directory on the
   chosen production host (mode 0700), make Caddy/Fabric logs privacy-aware,
   and verify deployment and rollback plans without affecting Fabric routes.
4. Wire POST `/__client001/measure` **only through a separate authorized
   release** into the exact owned customer hostname. Test oversized payload,
   same-origin policy, bad content-type, forged event fields, global rate cap,
   storage failure and rollback. Public endpoints remain unauthenticated and
   susceptible to fabricated signals: maintain a risk flag in reporting.
5. Only then add a reviewable minimal first-party browser emitter that sends
   the three enum fields; no cookies, user IDs, personal data or payment
   events. Check accessibility, EN/ES UX, and whether the customer can opt out.
6. Record a date-stamped **pre** baseline using Evercraft's existing
   distribution and site observations. Where completed-work counts were
   never supplied, mark pre-revenue and pre-bookings **unknown**, not zero.

## Operating model for Juan

No new login, spreadsheets, Square/bank connection, customer export or daily
reporting. Evercraft can observe *its own* published links and approved,
aggregate site signals. If Juan naturally volunteers a monthly aggregate
of completed jobs or revenue, record that separately as client-reported,
without customer identifiers. Silence means unknown. Only a separate signed
commercial agreement could justify a performance-based fee, with precise
attribution period, exclusions, cancellations, refunds, profitability and
dispute handling.

## Operator-only offline source tests

```bash
node --test tests/client001-growth-ledger.test.mjs \
  tests/client001-measurement-runtime.test.mjs \
  tests/client001-monthly-impact-cli.test.mjs

# After an approved production measurement installation, NEVER before,
# with stateDir privately provisioned, generate an operator report:
node scripts/client001-monthly-impact.mjs \
  --month 2026-12 \
  --state-dir /absolute/path/to/private/client001/aggregates
```

A real monthly report explicitly shows `Not evidenced` until authorized
observations exist. It must never claim a paid job from a CTA tap, that
an aggregate owner-reported sale was created by Evercraft, or that Juan
owes money absent agreed and documented compensation terms.
