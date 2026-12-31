# Opportunity Studio

Standalone, local-first research workbench. Read [proof-first sales](../proof-first-sales/README.md) before use. The 2026-12-13 founder standard governs this lane.

Open index.html locally. Run `node --test systemia/opportunity-studio/opportunity-studio.test.mjs` from the repository root. No dependencies, no dispatch, no scheduler, no credentials. Do not publish business records or exports into this public repository.

## Stage semantics

Researching → Prepared / authority pending → Awaiting response (historical manual attestation) → Converted (manually confirmed outcome, not payment). Local preparation requires a traceable observation, bounded solution, implementation steps, recipient, confidence, message, visual concept, next action and local duplicate check. Local contact counts are not provider receipts. A due date does not authorize a follow-up.

## Integration gate (not implemented)

- Identify the existing private Systemia opportunity and Interaction Ledger interfaces; reuse them rather than creating a competing ledger.
- Authenticate and scope access before moving records off-device. Preserve raw notes, sources, stage events and provenance. Reconcile duplicate identities and existing contact history; conflicts hold, not overwrite.
- Require canonical suppression, sender capacity, atomic reservation, exact-message Passport permit, approved price or quote basis and actual inline mobile rendering evidence before dispatch. No alternate-channel workaround or repeat pitch based on a timer.
- Read provider receipts and distinguish attempted, sent, delivered, bounced, replies, accepted work, and cleared funds. Track Pacific-day cohorts without inventing zeros for unknown values.
- Keep existing revenue dashboards and heartbeat untouched. No new scheduler. Admit the workbench through existing Systemia continuity only after integration tests, auth checks and owner-approved release.

## Verification

Syntax and seven local model assertions executed against the committed HTML in an isolated JavaScript harness: empty record blocked, missing visual blocked, prepared record allowed locally, duplicate blocked, draft not contact, manual contact counted, stage explicitly pending authority. Browser end-to-end tests and production integration remain outstanding. Only synthetic records used.
