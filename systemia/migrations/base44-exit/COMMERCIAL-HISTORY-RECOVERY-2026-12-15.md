# Legacy commercial history recovery — 2026-12-15

Existing native destinations: Revenue Desk, Interaction Ledger, organization registry,
Passport, Kaidance and Next Dollar (#2939, #2942, #2891). Continue #1426.
Base44 is a historical source, not a runtime or authority.

## Observed read-only source reconciliation

The authenticated Base44 connector returned eight unfiltered bounded entity
populations below its 500-row cap. These are observed result counts, not
proof of full provider history. The actual source queries and exact-key joins
were performed in the connector session; no raw customer rows were committed.

| Source | Returned rows |
|---|---:|
| RevenueProspect | 392 |
| RevenueReceipt | 401 |
| ExternalOutreachReceipt | 93 |
| EmailThreadControl | 86 |
| OutboundContactLedger | 84 |
| OutboundTargetIdentity | 84 |
| RecoveryOutreachLedger | 54 |
| RecoveryTargetIdentity | 29 |

Exact prospective receipt crosswalk: 317 unambiguous source ID/key links,
38 orphaned supplied links, 46 with neither link, zero conflicting/partial
links observed on this query. 274 prospect rows carry prior-contact indicators.
The ledger has 74 distinct target keys, 11 absent from the returned registry
(12 affected rows), one repeated provider-ID group (two rows).
There are 82 thread hard stops. Radar overlaps the global ledger at 23
distinct provider-ID strings and 27 recovery target keys. Exact route overlap
between independently stored populations is sparse; no match is not proof
of no relationship. Do not publish contact records or treat count totals as
unique people, sends, or revenue. No payment_verified type in returned revenue
receipts. Provider receipts and settlement must be verified independently.

Original Command Center OUTBOUND_CONTACT_COORDINATION_STANDARD.md and
outboundContactGate policy/coordination-policy source preserve business-wide
holds, bounce/decline suppression, explicit target identity, exact-route
seven-day cooldown and three-day target cooldown. Written global default
seven days must be reconciled conservatively with native 72-hour minimum.
Historical audit is amber (Oct 15), not clearance. Radar is a mirror.

## Owner-private review

`commercial-history-review.mjs` accepts one owner-private JSON snapshot
with schema `evercraft.migration.base44-commercial-history.v1`,
`observed_at` (offset-aware ISO), `read_only: true`, and `sources`.
Each source has `app_id`, `entity_name`, `rows` (original source records),
`count`, `limit` (1–500), `skip:0`, `listing_exhausted:true`.
Use only the eight exact app/entity pairs in SOURCE_ENTITIES.
Capped or missing sources, duplicate source IDs and incorrect application
bindings fail closed. This checks the export contract, not its issuer or
provider authenticity. Source owner must attest completeness of this
bounded export. Preserve raw files in existing owner-private storage,
never GitHub or public UI. Do not overwrite existing native state.

```sh
node systemia/migrations/base44-exit/commercial-history-review.mjs --private-snapshot /absolute/private/snapshot.json
```

Outputs aggregate diagnostic counts and a file fingerprint, no raw IDs or
customer routes. Does not create an authoritative crosswalk, migrate
identities, contact customers, clear holds, make payments or grant
permissions. Existing source data remains untouched. Four synthetic
regression tests run in existing Revenue Desk CI.

Next: establish a secure owner-private export transfer to the existing
native runtime; reconcile exact original record IDs and provider evidence,
review ambiguous identities manually and preserve all existing suppression
and thread holds before a native ledger migration. Do not silently create
native subject bindings from legacy email or target keys. No legacy
authority is inherited. No new database, scheduler, or Base44 runtime.
