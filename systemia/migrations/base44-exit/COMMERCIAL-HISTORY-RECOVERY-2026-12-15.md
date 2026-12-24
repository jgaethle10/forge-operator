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

## Owned recovery and native candidate crosswalk

Owner-provided NextGen receipt in #2948 and a separate Penguin transcript
confirm 1,223 records, 51 chunks and 15 verified drafts recovered into private
owned storage. The Penguin snapshot digest matches its reported SHA-256.
These are owner-provided execution observations, not independent host access.

The offline `commercial-native-crosswalk.mjs` reviewer accepts the recovered
snapshot, its independently recorded SHA-256, and an explicitly selected
existing native `organization-registry.json` in a private state directory.
It validates both input files and uses exact email routes, historical target
keys, thread IDs and prospect links; it does not guess identities from domains,
names, positional array alignment or legacy authorization flags. Conflicting
candidate organizations remain ambiguous. Native subject references require
explicit existing bindings. Historical holds flag every matched candidate
organization for review, even if the current registry says clear.

```sh
node systemia/migrations/base44-exit/commercial-native-crosswalk.mjs \
  /absolute/private/legacy-recovery-20261215/snapshot.json \
  <owner-observed-snapshot-sha256> \
  /absolute/canonical/interaction-ledger/organization-registry.json
```

Only aggregate counts and fingerprints are printed. The per-record private
review plan is written exclusively to `native-crosswalk-review.json` beside
the snapshot; existing files are never overwritten. No registry edits,
provider verification, permit grants, ledger imports or dispatch. An exact
match is a review candidate, not authoritative identity reconciliation.
Keep private reports out of GitHub and public UI. Explicit owner review of
canonical bindings, historical provider outcomes and unresolved hold evidence
is required before any authorized native migration. No competing writer or
additional scheduler is introduced.

## Initial native registry commissioning review

When an existing canonical registry has not been located, an independently reviewed proposed mapping can now be checked without treating that mapping as live authority. Use the existing private snapshot and a separate mode-0600 proposal containing explicit organization keys, verified exact routes, subject bindings and evidence references; obtain both digests independently. This does not create identities from historical data.

```sh
node systemia/migrations/base44-exit/commercial-native-crosswalk.mjs \\
  --prepare-commissioning /absolute/private/snapshot.json \\
  <snapshot-sha256> /absolute/private/reviewed-proposal.json <proposal-sha256>
```

The exclusive private review output is `native-registry-commissioning-review.json`. Prior contact, explicit no-followup, legacy holds and ambiguous links can downgrade proposed clear entries to review-required; existing stronger restrictions are never weakened. Exact route bindings are required. A candidate clear entry remains a proposal, not proven provider history or permission. Independently verify owner approval, complete provider history, canonical runtime custody, existing ledger migration and exact Passport scope before installing any native registry. The command never installs a registry, creates a grant, sends email or prints customer data. Do not use the proposal to replace an existing registry.
