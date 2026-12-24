# Systemia Revenue Desk: Gmail receipt reconciliation (P0)

**Mandatory commercial handoff:** Before any new or resumed revenue task, read the [Founder recognition-first, solution-first operating standard](../proof-first-sales/README.md#founder-operating-standard-recognition-first-solution-first-2026-12-13) and the current authorized private Revenue Radar. Record the version read, actual outcomes, outstanding blockers and next action. Do not replace the solution-first inline visual standard with assessment-first or text-only outreach; do not treat a daily target as permission to contact anyone. Existing contact and payment gates remain binding. This documentation is not proof of runtime enforcement.

**Status:** committed **read-only owned-source** integration with offline synthetic tests. Not a live Gmail synchronization, not an automatic sender, and not proof of 400 emails/day. This implements the first source-side slice of canonical GitHub issue #2251, with Systemia Interaction Ledger and Passport remaining the contact authority. No independent CRM or third-party runtime.

## Mission

Five-minute Systemia scouts, Grok, Harbor, Saban and any human operator need **one grounded view of prior outreach** before any new recipient is contacted. A researched prospect is not a buyer. Gmail SENT is not delivered mail. Reply is not an acceptance. A link click, quote, or checkout session is not paid revenue.

The reconciliation takes two **private, locally exported** arrays:

- `messages`: `message_id,thread_id,direction,occurred_at,from_address,to_addresses[]`, optionally `is_auto_reply`, `is_bounce`, `content_fingerprint`. Each row must be sourced from actual Gmail history; export SENT and INBOX across all team sender lanes, including founder replies, quotations, operations and marketing. Preserve page cursors and record completeness. Never publish raw mail or contact exports to GitHub.
- `prospects`: `prospect_key,business_email,stage,contact_state,source_ref,pain_evidence_ref,official_contact_verified,provider_status_verified,legal_requirements_verified,delivery_scope_verified,passport_exact_message_permit_verified`, plus `opted_out,unfulfilled_commitment`. Any true verification field requires an independent evidence receipt in the private business/Passport ledger; an untrusted input boolean does not grant authority.

The pure `reconcileGmailOutreach` function HMAC-protects recipient, prospect and source references using a private per-organization secret, groups by verified contact and opportunity (including unsent duplicate prospects from Grok/Harbor and alternate verified mailboxes for an already-contacted opportunity), detects recent sends, auto-reply and bounce, marks reply receipts independently, and computes **rolling last-24h provider units** across ALL Gmail messages. Each multi-recipient outbound consumes conservatively one unit per recipient. The target is at most 400 new qualified business contacts/day and a default 100 slots held for replies/quotes/operational email, subject to whichever smaller cap the actual provider enforces.

### Fail-closed operational holds

No source-backed Gmail history coverage => **cold capacity unknown**, not 400 available. An incomplete Gmail export, an invalid outbound record, a missing provider cap, a negative compliance check or absent 100-slot reserve blocks new cold outreach. The existing Interaction Ledger then still independently enforces Passport authority, exact-message single-use permits, no-repeat rules, opt-outs, bounce suppressions, outstanding customer commitments, cooldown, and send receipts before any provider send.

`checkOutboundCandidate` is explicitly **non-authoritative**. It checks personalized business-specific opening, bounded fulfillment scope, proof, owner sampling, sender authentication, a legally valid physical postal address, working opt-out, suppressions and bounce health. Even on success it returns `ready_to_send:false`; final live authority requires a fresh verified Gmail history, the actual Passport exact-message permit and provider action.

### Private execution: report only

An owned operator can materialize **mode 0600**, absolute-path files within an owned mode 0700 directory:

```bash
node systemia/revenue-desk/reconcile-private-gmail.mjs \
  --mail-file /private/systemia/gmail-sent-inbox.json \
  --prospects-file /private/systemia/qualified-businesses.json \
  --hmac-key-file /private/systemia/reconciliation.key \
  --out-file /private/systemia/reconciled-gmail-report.json \
  --provider-cap 500
```

This is a private **shadow** result by default. The optional `--history-complete 1` is a statement by the operator after independent Gmail pagination and coverage checks. **A CLI flag is not proof of completeness**, so deployment must independently verify it before treating any capacity figure as live. No job should automatically contact anyone based solely on this report.

Reconciliation output deliberately omits unmasked customer emails and raw message content. Console output is aggregate counts only. Never commit private exports, HMAC secrets, customer addresses, or prospect identities.


## New source slice: shared cold outreach reservation and owned Gmail metadata import

`atomic-send-reservations.mjs` implements a **single-owned-filesystem, cross-process, atomic cold-target reservation**, coupled to the real `EvercraftInteractionLedger.prepareContactPermit` method and Passport. It requires a *private HMAC-signed*, fresh, complete Gmail reconciliation report from an independently trusted authorized backfill agent, legal footer actually present in the exact outgoing email, an explicitly verified first-party buyer, recent QA signoff, scope/fulfillment evidence, sender authentication, suppression health, and available rolling quota after the 100 reserved customer-reply units. It persists no raw email address or message body. A second attempt from another agent, same customer, or same opportunity is rejected. Reservations do **not** send mail or finalize a Passport permit. Unknown outcomes remain reserved; recovery needs authoritative Gmail reconciliation.

The shared reservation directory and Passport/Interaction Ledger directories **must reside on one genuinely shared, POSIX-atomic owned filesystem**. Separate Penguin and NextGen local storage, or separate agent copies of the directory, are NOT one shared global ledger. A cluster-safe durable transaction store or single authoritative owned coordinator must be proven before distributed worker rollout. The lock never auto-expires or self-heals a process crash; a stale lock is a hard hold needing controlled owner recovery.

`owned-gmail-import.mjs` is an **independent read-only Gmail REST metadata collector** that can be executed on an Evercraft-owned compute node using a valid user-authorized Google OAuth token stored in a mode-0600 file. It paginates through the selected mailbox and fetches `format=metadata` only; it does not ask Gmail for email bodies, attachments or any send privilege. Google documents `users.messages.list` pagination and `users.messages.get` metadata headers; for the filtered query the account needs `gmail.readonly` or another authorized non-metadata-only read scope, because Google's `gmail.metadata` scope does not allow the `q` parameter. **OAuth authorization and restricted-scope Google app verification are independent deployment requirements.** The existing connected Gmail app in ChatGPT is not itself an owned-node OAuth credential, and neither this PR nor the current conversation exports or obtains its secrets.

```bash
# All files and directory private, owned by Evercraft's operator account.
node systemia/revenue-desk/owned-gmail-import.mjs \
  --oauth-token-file /private/systemia/google-gmail-readonly.token \
  --full-history 1 \
  --out-file /private/systemia/gmail-history.json
```

Default is a bounded 30-hour window; it is sufficient to analyze recent activity but **not sufficient to claim complete historical de-duplication**. `--full-history 1` enumerates the accessible mailbox until pagination is fully exhausted; if its bounded page limit is reached, ingestion fails closed. All sending accounts and aliases still need cross-verified scope, and Gmail history collection alone cannot establish a provider's real effective sending limit or delivery complaints.

The importer writes its snapshot privately but does NOT sign a Gmail coverage authority receipt. No general source-controlled CLI or synthetic flag can grant itself permission to send: an independently reviewed owned signer and provider quota/DSN integration must be implemented before live sends. In current source tests the signature is generated from fixture data; fixtures are not production authorization.

Source tests:
```bash
node --test systemia/revenue-desk/gmail-reconciliation.test.mjs \
  systemia/revenue-desk/atomic-send-reservations.test.mjs \
  systemia/revenue-desk/owned-gmail-import.test.mjs
```

## December 2026 authorization state clarification

The founder superseded the November 25 **global** outbound pause on December 2. A
historical suspended-reservation review must not report that pause as a
current cause of every hold. This does **not** remove organization-level
do-not-contact, Circle H/Circle K timing, opt-out, failed delivery, duplicate
contact, per-recipient Passport, sender authentication, or legal footer gates.

**Why live 350–400/day does not currently execute:** source-level Gmail
metadata importing and atomic reservations are not an installed send system.
The current `reviewSuspendedReservations` is a non-dispatch reviewer,
not a provider executor. There is no proven owned OAuth send credential,
authenticated complete Gmail coverage + signed freshness, cross-node atomic
reservation authority, live pre-send Passport recheck, Gmail provider
idempotency/receipt reconciliation, verified suppression and DSN handling,
or an actual approved set of hundreds of fresh buyer-specific prospects.
The Google personal Gmail public 500-message ceiling is **not** a guaranteed
entitlement or observed daily capacity. A reply reserve remains necessary.

**Next executable stage (same Systemia/Passport/Interaction Ledger,
no duplicate scheduler):** prove one owned authorized send-to-self canary
on the exact Gmail sender and compare API message ID to an independently
fetched Sent receipt; then a real recipient who explicitly requested the
contact with current consent and verified compliance footer; enforce
single shared reservation/receipt atomicity, bounce + opt-out test, and
escalating owner-approved batches only while provider/deliverability signals
are healthy. Do not treat an automatic message creation in one unrelated
ChatGPT-connected tool as an owned NextGen OAuth grant.

**Business strategy is not an email quota:** pursue actual inbound requests,
repeat paid customers, no-fee buyer-invited engineering contracts, agency
referral/white-label relationships, consented FindMyPart shop demand,
owned search/agent discovery and verified offer-to-payment conversion in
parallel. Track qualified buyers, written acceptances, collected accessible
cash, and fulfilled outcomes rather than artificial send volume.

## Release gates to true owned 400/day operation

1. DONE IN SOURCE ONLY: authorized read-only Gmail metadata importer with paging, private storage and synthetic tests. STILL NEEDED: provider OAuth/read-scope verification on owned compute, complete coverage and truthful scoped signer, DSN/opt-out handling, full cross-sender and alias inventory and independent live canary. Verify all accounts/agents that share quota; the existing connected Gmail connector is not an owned runtime adapter.
2. DONE IN SOURCE ONLY: atomic single-filesystem reservation that calls the real Interaction Ledger/Passport exact-message permit on an admitted private report. STILL NEEDED: shared authoritative owned runtime across all agents/nodes, live provider execution that rechecks consent/expiry and second-stage atomic finalization with Gmail provider-retrieved send receipts. Source-only reservation is not sending authority.
3. Verify all legal email disclosures, physical business mailing address, opt-out channel, real suppression/complaint health and sender SPF/DKIM/DMARC. Stop if any gate is missing. Validate recipient geography/marketplace rules.
4. Controlled sender canary and gradual deliverability-based ramp. Strong source-grounded uniqueness checks per actual buyer and role. A target is not required quota use. Never turn on 400/day blindly.
5. Reconcile received Gmail provider receipts and replies, quoted/accepted contracts, actual Stripe or other verified payment rails, and delivery. Keep `researched / verified / contact-ready / sent / replied / quoted / accepted / invoiced / paid` separate.

Source conformance: `node --test systemia/revenue-desk/gmail-reconciliation.test.mjs`.

**Truth boundary:** PR source/CI checks, when green, demonstrate the pure logic and private-file report only. They do not mean any real Gmail synchronization, contact reservation, send automation, new customer or revenue occurred.

## P0 organization suppression (issue #2561)

The private reconciliation CLI accepts `--organization-registry-file /private/systemia/organization-registry.json` (absolute mode-0600 file). Its `organizations` array contains explicit canonical organization_key, contact_emails (verified aliases), state (clear, customer_hold, do_not_contact, review_required), and evidence_ref. No name or domain inference. Missing registry, missing mapping, conflicting mappings or malformed entries hold readiness. A seasonal review date never clears a hold. Only an authorized, evidence-backed registry revision can change the state. The source does not authenticate the registry independently; the existing trusted signer must verify its provenance, completeness, freshness, and current revision before signing. Never commit private registry contents. Reports contain only opaque organization references and state.

The reservation requires a unique signed contact/opportunity row and clear signed organization state. This is cold-email reservation only, not a deployed all-channel send gate. Existing stale reports lack organization evidence and will be denied. Provider dispatch, final fresh recheck, shared runtime enforcement, queue cancellation, verified owner-only registry ingestion and all-channel canaries remain required before releasing any outbound hold.

### Signed mailbox / Passport identity binding (#2561)

The private organization registry may now include explicit `contact_bindings: [{email, subject_ref}]` entries. Each pair must refer to a verified `contact_emails` entry and an opaque `contact_subject_refs` entry in that same organization. No positional or domain-based inference. The signed reconciliation row includes a subject fingerprint and its report includes a fingerprint of the full registry array. The shared reservation gate requires the exact subject and freshly reads the canonical private ledger registry under the reservation lock; missing binding or revision drift holds the reservation. Legacy reports can still support observation but cannot mint a reservation without this binding. These fingerprints are private operational metadata, not publishable evidence. The check is not atomic with independent registry writers or provider calls; final serialized dispatch and queue cancellation remain separate, mandatory deployment gates. No send authority is granted.

### Suspension-only queue reconciliation (#2561)

`reviewSuspendedReservations({stateDir, ledger})` reviews the existing private reservation journal under the same reservation lock, with the current canonical Interaction Ledger and live Passport authority. It preserves the original 72-hour cooldown and treats every local reservation as held under the founder suspension, even if other checks pass. It produces opaque private cancellation-review candidates and reason counts; a missing journal or busy lock is unknown coverage rather than zero work. It never cancels provider work, changes a permit, modifies the journal, releases the suspension, or contacts a customer. Provider/scheduler queues must be independently enumerated, reconciled and actually quarantined by the existing authorized owner runtime. No claim of global queue completeness or provider cancellation may be derived from this report. No new scheduler or sender.


## Recognition-first visual transport — 2026-12-14

The owned self-only Gmail API path has demonstrated real iPhone inline PNG,
animated GIF and commercial-size GIF playback. The commercial-size Magnolia
V3 self-send was independently reconciled against the staged private draft:
670,540 bytes, exact Base64 payload match, INBOX + SENT, nested
multipart/related, inline disposition, no ordinary attachment. Evidence is
recorded in PR #2939. This is not production send authorization or proof of
automated receipt finalization.

`owned-draft-visual-asset.mjs` exposes `recoverPrivateDraftAsset` for the
existing owned Revenue Desk runtime. It reads an explicitly selected self-addressed
private Gmail draft using the read-only binding, authenticates the mailbox,
checks the exact message and MIME part, enforces a 1 MiB GIF budget, verifies
length and SHA-256, and reuses the existing animated MIME validation.
No private identifiers or assets belong in Git. The runtime supplies a private
spec with schema `evercraft.revenue.private-draft-asset.v1`, message_id,
filename, bytes and sha256; optional CLI output is exclusive, owner-private.
Retrieval does not send or edit mail, grant authority, qualify a buyer, or
create a scheduler. Do not resend the already verified test assets.

`visual_message_package.py` now prepares and verifies buyer-specific MIME
with the visual first, exact subject/plain body, escaped HTML, single
recipient and matching inline image. Its message_sha256, mime_sha256 and
visual_sha256 fields match the recognition review contract. It has no
network or send authority. Preserve the exact generated raw bytes for review;
rebuilding them can change the MIME fingerprint. Source and synthetic tests
are not proof of a buyer's readiness or real mobile rendering.

The shared reservation now persists the signed message, MIME and visual
fingerprints. `reviewReservedVisualPackage` checks the actual package,
canonical private registry recipient and current Passport/Interaction Ledger
under the reservation lock. Prior head cbc711d passed all eight reported
workflows. This review is not atomic with a subsequent network operation.

`visual-provider-receipt.mjs` independently retrieves an exact provider
message via GET only. It requires the approved package fingerprints, private
attempt metadata, owned mailbox identity, SENT label and bounded provider
timestamp. It rechecks the exact decoded message and visual while preserving
both the approved raw MIME hash and the provider's raw MIME hash (Gmail may
add transport headers). Missing provider ID, mismatches and uncertain outcomes
hold without retry. This is evidence-only: the intent must originate from
trusted runtime custody and the result does not establish authorization,
recipient delivery, animation playback or permit consumption.

Durable attempt custody is now implemented in the existing reservation
module. `claimReservedVisualAttempt` reuses the exact package, current
relationship and permit review under the existing lock and writes an
exclusive, fsynced private attempt record. It deliberately begins in
provider_outcome_unknown. It is not a send permit and should only be called
by a future authorized adapter immediately before its single provider
operation. Never clear or retry an abandoned or uncertain claim automatically.
`recordReservedVisualProviderId` binds an observed, still-unverified provider
ID to that attempt, rejects replacement or reuse across reservations, and
`readReservedVisualProviderIntent` reconstructs the input for independent
readback. No provider ID means unknown outcome. Neither custody operation
sends, consumes a permit, releases quota or proves receipt. Existing
reservation journal semantics remain conservative and unchanged.

The previous attempt-custody head f0efb86 passed all eight reported GitHub
workflows. `finalizeReservedVisualReceipt` now connects the existing owned
read-only binding to the receipt verifier and canonical Interaction Ledger.
It reconstructs the private intent, retrieves provider evidence rather than
accepting a caller-asserted SENT flag, then rechecks custody under the shared
lock. It persists verified evidence before consuming the permit and recording
the outbound interaction, with stable idempotency keys and a finalization
marker. A synthetic interruption between consumption and event recording is
covered by regression testing. A retry reconciles the same provider ID; it
does not send mail. Provider evidence changes, absent IDs and expired or
mismatched authority require review. The verified provider timestamp cannot
predate the durable attempt. No recipient-delivery claim or quota release
is made. This is not full crash recovery across every filesystem failure;
corrupt or incomplete records hold, and independent readback has a 24-hour
attempt window.

Prior head 934b63b passed all eight reported workflows, including the
synthetic interrupted-finalization test.

`dispatchReservedVisualOnce` now implements the single-message provider
operation behind the existing exact reservation and durable attempt claim.
It requires an exact recipient/MIME approval with a five-minute freshness
window, a separate temporary send token identifying the same owned mailbox,
a verified resident read-only binding, and fresh signed coverage, registry,
recognition, sender, contact and quota checks. A durable claim precedes the
sole Gmail POST; an unknown response never permits a resend. A reported
provider ID is independently reconciled through the existing finalizer.
The six synthetic scenarios cover success, network uncertainty, stale
coverage, altered approval, exhausted quota and opt-out.

The approval object is NOT owner authentication. The function is not an
unattended or batch entrypoint. Remaining deployment gates: wire it only
through an authenticated owner-operated approval and explicit scoped OAuth
consent path, verify the exact caller and shared runtime state, review fresh
CI and perform an authorized release. The grant must come from the existing
temporary consent flow; merely passing a token to this function does not
prove its scope. The fresh contact/registry checks are not an atomic lock
across independent writers and the provider. No live customer submission
or production activation is claimed. Reservation quota accounting remains
conservative until separately validated reconciliation of confirmed sends. No blanket or inferred authority is
conferred by the live self-test.


### Local interactive owner dispatch integration

The founder recognition-first standard dated 2026-12-13 remains mandatory.
Head f43ddf8 passed all eight reported workflows, including the six
synthetic single-message transport scenarios.

`ownerDispatchReviewedVisual` in `owned-reviewed-visual-dispatch.mjs`
connects the previously implemented transport to the existing local
owner-operated online PKCE consent flow. It requires an interactive local
terminal, existing owner-private read-only credentials, exact package
review, a fresh random challenge bound to the reservation and raw MIME hash,
and a separately scoped temporary Google send grant. It does not accept a
caller-supplied token, approval object, or network/consent hook. Terminal
confirmation displays the exact recipient, subject, plain body and visual
fingerprint; the actual visual must already have been reviewed through the
existing private recognition review. The owner-local trusted OS/runtime is
the security boundary, not a claim of independent remote identity
authentication. The function is a library handoff, not a deployed CLI or a
scheduler. It reuses the same Passport, Interaction Ledger and reservation
state; no new credentials are persisted.

Remaining: validate the new CI revision; integrate on the canonical
owner-operated runtime with genuine private coverage, current Revenue Radar,
sender and contact authority; perform a controlled approved release.
A stale report after interactive approval/consent must hold rather than
silently refresh or bypass review. No actual customer contact, live
activation, revenue, or unattended dispatch is established by this change.


### One-body commercial continuity / Next Dollar OS

The existing Kaidance company heartbeat can now project the same private
Revenue Desk historical reconciliation receipt and 30-hour owned Gmail
metadata snapshot into `commercial_continuity` in its existing report.
`commercial-continuity-review.mjs` validates both sources and emits aggregate
counts, scope, source fingerprints, freshness, explicit unknown cash and
outreach fields, and one stable revenue review task. It does not create a
second opportunity database, change prior-contact restrictions, infer
complete Gmail coverage, or advance an opportunity from a metadata match.
Historical and recent message populations can overlap and must not be added.

Existing heartbeat configuration, on the single canonical owner runtime only:
- `SYSTEMIA_KAIDANCE_COMMERCIAL_CONTINUITY_ENABLED=true`
- `SYSTEMIA_COMMERCIAL_CONTINUITY_ROOT`: existing owned mode-0700 Revenue Desk root
- `SYSTEMIA_COMMERCIAL_HISTORICAL_RECEIPT`: existing private historical receipt JSON
- `SYSTEMIA_COMMERCIAL_RECENT_SNAPSHOT`: existing private owned Gmail metadata JSON

No auto-discovery of secrets or selection of competing records. The owner
runtime must explicitly bind the authoritative files. CI cannot enable this
private adapter; missing or invalid binding results in a review hold. The
projection is a report of supplied evidence, not cryptographic authentication
of the receipt issuer. A read-only source match is not delivery or authorization.

Next Dollar OS (#2891) and the existing Revenue Radar, daily operations
dashboard, and research/offer views consume the same canonical review
projection; they do not acquire send or payment authority. Deployment requires
an authenticated private route to the existing heartbeat report, current
source refresh through the existing runtime, and stable opportunity/organization
mapping through Passport and Interaction Ledger. No public data publication,
new scheduler, payment, outreach, or new CRM is implied. Inbound buyer,
accepted-work, payment/refund and fulfillment receipts remain separate
authoritative inputs. Missing payment evidence is unknown, never zero.

### Resumable owned Gmail historical archive (Dec 16)

NextGen enumerated 55,481 distinct message IDs across 111 pages; a later metadata 403 rate-limit hold occurred after 500 completed metadata reads were reported. The earlier all-or-nothing importer did not save a completed snapshot. Do not repeat that full scan as a blocking commercial preflight.

The existing importer now exports `collectOwnedGmailArchiveSlice`. The owned caller must first authenticate the existing read-only binding and independently verify the provider mailbox, then supply an owner-private pre-existing checkpoint directory, a SHA-256 binding reference for the verified client/mailbox pair, and scope `sent` (default) or `all`. Use distinct checkpoint directories for different scopes. The collector writes the private listing checkpoint after each page and durably appends each validated metadata row. It resumes only the next unsaved page/row; a concurrent or stale lock, malformed journal, binding mismatch or changed message identity/label holds. No automatic retry on provider failure, 150 requests by default (max 500), sequential pacing with minimum 1 second between starts. A rate-limit hold is a stop signal; do not loop on it, switch credentials, or restart until the provider restriction has cleared.

This is an archive/recovery lane, not the fresh signed coverage report. Even if all initially listed IDs have been collected, `full_history_confirmed`, `coverage_verified`, `provider_quota_verified` and `send_authority` remain false. Sent-only scope is not inbox/bounce/suppression coverage. Fresh deltas, changes during collection, other senders, aliases, provider limits and verified native authority remain separate gates. The archive does not initiate a new scheduler or send action and does not make any registry changes. Never commit checkpoint contents or OAuth credentials. Prefer scoped commercial evidence and current buyer replies over collecting unrelated mail. Existing read-only credential and source verification remain in effect.

### Existing company heartbeat: owned archive sub-lane

Physical NextGen acceptance: 13 listing pages, 6,155 distinct SENT IDs, 37 then 87 durable metadata rows across separate processes, each with 50 requests and no repeated listing. The existing company heartbeat CLI can now advance this same checkpoint. No additional timer, service or independent sender.

Default off, inert in CI, restricted to NextGen and the existing owner-private `$HOME/.local/state/evercraft-revenue-desk` root. On the canonical company heartbeat only, after verifying its runtime host, service account, current source pin, private checkpoint and existing binding, set `SYSTEMIA_KAIDANCE_GMAIL_ARCHIVE_ENABLED=true` in the existing Local Organism's private service environment, with the existing company heartbeat admitted. Core accepts only the local owner configuration for the local Kaidance resident and passes the fixed owner-home Revenue Desk root as `SYSTEMIA_GMAIL_ARCHIVE_ROOT` solely to the company child. Remote inputs and unrelated child environments cannot supply this binding. Do not enable on another host or create a duplicate service. Collection starts only after a newly committed company tick, with a minimum 15-minute interval, max 50 archive requests and 1.5-second request-start spacing. Existing OAuth refresh/profile verification is separate from the archive request count. No unattended archive initialization. The private checkpoint's heartbeat receipt and lock prevent duplicate execution. A provider hold or uncertain attempt remains durably held, including across restarts; do not automatically clear or repeatedly retry it. Operator must inspect and reconcile provider restrictions and checkpoint integrity before an explicit recovery action. Completed archives stop. Aggregate CLI receipt contains no contact routes, tokens, message IDs or body. Archive failure does not stop other heartbeat lanes.

This only advances historical recovery. Signed current coverage, alias/cross-sender completeness, provider quota, suppression, identity registry, Passport and exact dispatch permission remain independent. No customer outreach or settlement is inferred. Source integration alone is not proof of resident enablement or execution.
