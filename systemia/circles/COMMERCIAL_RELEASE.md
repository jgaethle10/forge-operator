# Evercraft Circles | Owned commercial release gate

**Current state: SOURCE_ONLY.** No membership, payment, migration, or live public deployment is verified.

## Product scope
Circles is an intentional, trust-based professional network, not a feed or a recruiting pyramid. Member-chosen Home Circles may connect into regional, national, international, specialty, mentor and opportunity networks. No guaranteed leads, jobs, business, or revenue.

## Delivered source
- Responsive public frontage at public/circles with illustrative preview and consent-led founding-interest form.
- Server-side Circles domain kernel with default-deny identity admission, private circle roster, member visibility opt-in, category exclusivity, founder review, invitation acceptance and permissioned introduction decisions.
- Distinct owned founding-interest handler with bounded validation, AES-256-GCM encrypted private records, replay-safe references, rate limits, consent, honeypot and reference-only alert queue.
- First-party Fabric routes /api/circles/readiness and /api/circles/inquiry mounted in repository source.
- The browser only submits to owned intake after explicit readiness proof; otherwise users choose whether to send a manual email.
- Dedicated tests and CI. No legacy provider contact.

## Deploy the private founding intake
1. On the authorized Evercraft Fabric host, provision a dedicated owner-only directory and an alert-outbox directory within it, both mode 0700, outside any public site.
2. Set EVERCRAFT_CIRCLES_LEADS_DIR to the private directory and EVERCRAFT_CIRCLES_INTAKE_KEY_B64 to a unique 32-byte base64-encoded key. Never commit or echo the key. Use a separate key from Partners.
3. For notifications, optionally set EVERCRAFT_CIRCLES_OWNER_PRINCIPAL and use already-authorized Notification Fabric credentials. Without that, review private records through authorized local operations, not public GitHub.
4. Release the immutable source on owned Systemia/Yard runtime and record deployment, TLS, route, health and rollback evidence. No Base44 calls or fallback.
5. From an allowed public origin, verify readiness returns intake_available true, membership_live false, checkout_ready false. Post one synthetic consented application, verify the reference and decrypted private record, then handle the synthetic record under authorized retention procedures.
6. Test independent browser/mobile access, privacy, rate limiting, CORS, alert delivery and recovery. Remove noindex only after the owned public page is actually verified.

## Commercial release acceptance
- [ ] Authenticated private member API and durable store backed by owned identity. Server-enforced tenant/member controls and reversible revocations.
- [ ] Member consent, invitation/approval, role policy, category seat enforcement, blocking, reporting and moderation tested end-to-end.
- [ ] Real member roster, referrals, relationship paths and opportunity teams with explicit recipient approval, visibility rules and auditability.
- [ ] Scope, price, recurring/cancel/refund terms and delivery expectations for founding memberships approved. No invented pricing.
- [ ] Exact-offer checkout on owned Evercraft Payments, with independently observed provider-paid order receipts, entitlement fulfillment, cancellations, refunds and disputes.
- [ ] Privacy and security review, including youth/household separation, account export/deletion, retention and recovery.
- [ ] Tested narrow phone and full desktop layouts with no horizontal wiggle, page bleed, or rubber-band reveals.
- [ ] Operational support, independent real-route verification, deployment receipts, health, observation and rollback.
- [ ] Original legacy assets, functionality, data rights and cutover reconciled from already-held sources, with missing evidence explicitly marked.

The historical product listing is discovery-only. Never promote it to sell-now on source evidence alone.

## Release ladder
SOURCE_ONLY -> OWNED_FOUNDING_INTAKE_VERIFIED -> PRIVATE_MEMBERSHIP_PILOT_VERIFIED -> CHECKOUT_ENTITLEMENT_VERIFIED -> COMMERCIAL_READY.

Do not auto-admit applicants, contact Base44, publish private records, invent member testimonials, share contact information by default or imply commercial conversion.

## Relationship discovery source gate (2026-12-14)
- Matching kernel: `systemia/circles/matching.mjs`; member-facing domain operations `findMatches` and `setNetworkDiscovery` require trusted identity. Inputs are internal active membership snapshots, not caller-supplied graph data.
- Exact normalized profession match, optional circle-type scope, maximum 20 results, deterministic ordering and deduplication. Home/shared paths rank before warm paths. Cross-circle warm discovery requires explicit opt-in and roster visibility on both bridge memberships and on the remote candidate membership. Turning off roster visibility also revokes discovery consent. No contact data, auto-introduction, or unrelated network exposure.
- Home circles default exclusive; broader circles default open; explicit policy remains supported. This is a source-level domain rule, not deployed membership or geographic inference.
- Ten synthetic ranking checks passed; ten kernel regression cases passed in an isolated JS harness using assertion, file-read and JSON-only clone adapters. Initial harness attempt lacked structuredClone; rerun with adapter passed. Native Node runner, CI, persistence, actual session authority and independent deployment remain unverified. No Base44 read/write in this build step.
- Next acceptance: native Node suite at exact commit, conflict reconciliation with current main, bounded server-side graph access, durable authenticated store, explicit target consent for warm introduction requests, and mobile pilot. No arbitrary geography inference or claim that circle scope alone establishes location.

## Persistent membership source gate (2026-12-14)
- `journal.mjs`: server-only allowlisted commands, replay with captured IDs and timestamps, fresh identity authorization on every current operation, no caller-supplied graph or actor override through payload, bounded 10,000-event journal. Historical accepted events replay without re-authorizing past actions; current access is checked independently.
- `sealed-store.mjs`: POSIX owner-only 0700 directory, 0600 regular file, AES-256-GCM with per-write random nonce, exclusive lock, bounded 8 MiB JSON, same-directory atomic rename and fsync. Wrong key/tamper, unsafe mode, symlink and existing lock fail closed. Reads and rejected transactions do not write. No production keys or records used.
- Twelve journal behavior checks passed in isolated JavaScript against pinned repository source with an in-memory transaction adapter. Seven native Node 22.16.0 filesystem tests passed against exact store blob 97bb2dd0e99072985c088e1557cf05acb73989f1, hash-verified locally; equivalent tests committed with repository-relative import. Full integrated native journal suite is added but not executed; CI and host deployment remain unverified.
- Pilot constraints: synchronous single-writer local filesystem; replay cost grows with event count; no automatic stale-lock cleanup, backup rollback protection, idempotency keys, live Passport session binding, HTTP service, key rotation, or record deletion/compaction yet. Treat post-rename fsync failure as uncertain, do not blindly retry; investigate via authorized recovery. Dedicated directory and unique key must be provisioned on owned runtime; no live membership state is claimed.
- Next: reconcile draft PR with main, native end-to-end journal and existing tests, bind server-derived Passport principal and scoped authority, implement controlled backup/recovery and consented warm introductions, then verify mobile founding pilot.

## Identity and attribution source gate (2026-12-14)
- `service.mjs` composes the existing journal with an injected authoritative host session resolver and the existing Passport authorize contract. Uses the canonical product key `evercraft-circles`, subject from the resolved server session, operation-specific scopes, exact resource and current server time. Requires matching allow decision, grant reference, nonmutating authorization, and unexpired verified session. Rejects top-level identity override and unexpected input fields. No new identity provider or grant issuance; the host must supply a trusted resolver and live Passport instance.
- Contribution proposals are private to the two active participants of a shared Circle. Five kinds: research, engineering, introduction, referral, collaboration. Stores bounded summary and opaque evidence reference, rejects duplicate evidence per author/counterparty/Circle, allows counterparty acknowledgment or dispute exactly once. Existing encrypted journal replays both proposal and response. Acknowledgment is not evidence verification, ownership assignment, contractual assent, revenue, commission or settlement; all such flags remain false. No commercial obligations are created.
- Fifteen synthetic behavioral checks passed against exact committed service/kernel/journal/matching source at 5a745748d9e1e9f2df9039976a85b6ad48013e15, using an isolated JS harness with in-memory store, synthetic Passport decisions and session resolver, deterministic IDs and JSON clone adapter. Native integration tests using actual Passport source are committed at tests/evercraft-circles-service.test.mjs but not executed. Actual host session resolution, trusted grant provisioning, HTTP route, and production deployment are unverified.
- Remaining attribution work: consented cross-circle collaboration, amendments/retractions, independent evidence verification, mutual explicit commercial terms with separate legal/ownership review, and settlement receipts through Evercraft Payments. Do not represent acknowledged contributions as commercial entitlement.

## Reconciled host membership gate (2026-12-14)
- Prior exact head 57bf28fd086b9de54bb4140fcd563204bcf56335: GitHub push run 49398931707 logs confirm 34/34 native tests passed; all 36 returned PR-event workflows completed successfully. This evidence applies to that head, not automatically to subsequent changes.
- Host composition `host-service.mjs` uses existing signed Evercraft session verification, identity session-revocation state, actual Passport state and sealed membership storage. No credentials or grant issuance in the adapter. `myCircles` exposes only the authenticated member's active memberships, with separate Passport read scope.
- `member-http.mjs` is an unmounted same-origin POST-only adapter. Explicit HTTPS origin, bearer session, bounded JSON, no-store responses, sanitized error results. No public CORS, cookies, token minting, or user enrollment. A trusted host must provision separate owner-only membership directory/key, identity and Passport state, and current signing keyring; never disclose secrets to browser or GitHub.
- Native test file exercises actual signed sessions, revocation, wrong product grants, encrypted restart, and loopback HTTP negatives. Check exact new-head CI before declaring tests passed. The host adapter is not mounted and browser login, request rate limits, ingress timeouts, safe retry/idempotency, warm introductions and deployment proof remain outstanding. Only a consented synthetic pilot may be used until these release gates are closed.
