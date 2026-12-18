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

## Low-friction inquiry-source handoff (source change only, December 17)

We reconciled the existing unmerged source-to-paid proposal #2778 with this
already-merged growth measurement system instead of activating a second ledger.
The reviewed bilingual site code now adds a **bounded source code** to the
*prepared email subject only for explicitly tagged campaign visits*, based on a strict allowlist
of `?otg_source=...` campaign tags:

| Web link query | Prepared email source code |
| --- | --- |
| `?otg_source=fb-post` | `OTG-FB-POST` |
| `?otg_source=fb-reel` | `OTG-FB-REEL` |
| `?otg_source=ig-reel` | `OTG-IG-REEL` |
| `?otg_source=qr` | `OTG-QR` |
| `?otg_source=partner` | `OTG-PARTNER` |
| Omitted/invalid | No visible source code in the prepared email |

`draftCampaignLink` now emits the matching `otg_source` parameter **only**
for a compatible predeclared campaign/source pairing and still labels every
link `DRAFT_DO_NOT_PUBLISH`. Existing UTM source/campaign tags are preserved
for later aggregate reporting. Generic unrecognized campaigns correctly
provide no claimable email-specific source code.

The ordinary direct/untagged inquiry subject and bilingual body remain
unchanged. No tracking jargon is inserted into an email body. The customer
can edit, cancel, copy, or forward an email. An optional campaign-specific
subject marker does **not** establish a sent email, an inquiry,
a booked service, a paid visit, reliable attribution, or Evercraft revenue.
The customer still sends to Juan's existing business email and can phone
him directly. The phone path is not source-attributed. Evercraft neither
intercepts nor gets access to Juan's inbox. There is no analytics script,
tracking pixel, unique visitor ID, customer file or new scheduler.

This change can update a source-controlled preview when deployed by its
existing publishing mechanism. **It is not evidence of live customer-domain
deployment or activation of the separate measurement collector.** Do not
enable either without the existing independent release/consent gates. Existing
historical #2778 source-to-paid records remain available for reconciliation;
do not deploy its separate JSONL ledger in parallel with the merged
`growth-ledger.mjs` unless a reviewed integration explicitly requires it.

## Source-to-paid reconciliation (December 17, source-only)

The existing **single** \`growth-ledger.mjs\` now handles a stricter kind of
aggregate outcome, without a second tracker or customer workload:

- \`stage:"completed_paid"\`, \`source_type:"owner_aggregate"\` with
  \`first_time_only:true\` requires evidence of an **owner-supported first
  completed paid service**, not a click, sent-email assumption, or appointment.
- A matching \`source_signal:"owner_reported_campaign"\` or
  \`source_signal:"coded_email_and_owner"\` plus a previously allowlisted
  \`campaign:"fb-reel"\` (for example) allows the result to be classified
  as **source-associated**. The reported source must match the campaign
  allowlist. It is not proof Evercraft caused the job.
- Owner-reported first-time paid jobs without a supported campaign remain
  **unattributed**. Missing outcomes and missing sales amounts remain unknown.
  A source code by itself never creates a sale.
- Each owner paid-outcome evidence reference can be credited **once** in a
  consolidated report, regardless of whether the same reference is repeated
  against different campaigns or dates. This checks reused references, not
  hidden overlap between independently reported aggregates.
- The monthly report separately lists owner-supported first paid jobs,
  campaign-associated first paid jobs, and associated gross customer sales.
  It never asserts independently verified incremental revenue, an Evercraft
  commission, or invoice authority.

The following is **synthetic test-format JSON, not a real Juan outcome**:

\`\`\`json
[
  {
    "day":"2026-12-17",
    "source":"evercraft_social",
    "source_type":"owner_aggregate",
    "stage":"completed_paid",
    "campaign":"fb-reel",
    "source_signal":"owner_reported_campaign",
    "first_time_only":true,
    "count":2,
    "evidence":"client_reported",
    "evidence_ref":"synthetic-owner-summary",
    "amount_cents":19000,
    "currency":"USD"
  }
]
\`\`\`

A *real* private aggregate file must be prepared only from an
owner-volunteered aggregate and reviewed by an authorized Evercraft operator,
with no customer identity, bank record, VIN, customer email, phone, IP address,
or claim of causal uplift. The existing read-only reporting script accepts
such a file with \`--owner-aggregates /absolute/private/file.json\`; it
never contacts Juan, sends a message, edits the website or charges anyone.
The example above must NEVER be entered as business evidence.

If Juan does not volunteer results, the report states **Not evidenced**.
The existing page's email campaign marker improves source communication,
but is not itself a record of an email being sent. The disabled aggregate
web collector is still not activated; customer domain, DNS, TLS, privacy,
analytics permission and production rollback remain independent release gates.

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
