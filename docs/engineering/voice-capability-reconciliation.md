# Evercraft Voice: recovery and integration admission

Status: source reconciliation only; no deployment, spending, external contact, live data or provider changes.

## Canonical lineage
- Systemia Demand Organism draft PR [#1170](https://github.com/jgaethle10/forge-operator/pull/1170), immutable head `72738f655612519d64209370d4e0e437deeb18d5`, is open, unmerged and reported nonmergeable. Do not treat its source as active main or merge it wholesale.
- At that pin, `docs/raven-phone-demand-systemia-phase1.md` documents legacy VoiceCall, CallerIdentity, PhoneMessage, voice inbound/turn/status, SMS and the existing signed bridge.
- `systemia/autonomy/raven-phone-demand.mjs`: blob `a511189382feb5910173b677da27163013dc44fb`; verifies HMAC, bounded timestamp, inbound source/event schema, conservative portfolio classification. Existing vocabulary is not an insurance or bilingual intent oracle.
- `systemia/autonomy/raven-phone-ingress.mjs`: blob `341409d601009cdf9bb3c14c56fa3817fc65b7f6`; disabled-by-default owned HTTP ingress, private receipt storage, atomic provider-event deduplication, review candidates only. No execution authority.
- `systemia/autonomy/raven-twilio-readonly-inspect.mjs`: blob `fcc982a4e0e179b705e33f8a601ba6a446d5464f`; GET-only inspection of existing provider account/number, masked metadata; no provider authentication or live delivery claimed.
- Same draft includes dedicated tests for demand, ingress, provider inspection and Fabric HTTP. Historical Actions run [37722478889](https://github.com/jgaethle10/forge-operator/actions/runs/37722478889) succeeded for Systemia Demand Response Continuity. Other workflows on the same pin failed (local organism and RIVET change control). No current-main replay or merge readiness claimed.
- Main source includes the Raven private runtime (`systemia/raven/README.md`), Bella native audition (`systemia/media-studio/voice-foundry/bella_native_audition.py`), Interaction Ledger (`systemia/interaction-ledger/README.md`), and control-plane authority (`systemia/control-plane/README.md`). These are existing components, not evidence of live duplex speech or phone operation.

## Reuse contract
Systemia remains mission and authorization authority. Preserve existing Bella identity and voice quality requirements, Raven as the service/intelligence layer, the signed provider adapter and event identity contract, Interaction Ledger for contact decisions, Passport/Execution Gate for consequential actions, and existing heartbeat for supervision. Do not create another agent, CRM, phone event store, scheduler or paid runtime. Recover original pilot fixtures and results from private custody before adding replacements. Legacy hosted artifacts are recovery-only. No customer-specific information, raw audio, credentials or internal routing destinations in this public repository.

## Ordered integration acceptance (all live gates closed)
1. Recover and hash original pilot fixture bundle; map each prior case to current source and replay verbatim. A prior reported pass is not a current execution receipt.
2. Replay the pinned historical phone test suite in isolated existing compute; reconcile changes against main and select only compatible modules with provenance. No broad cherry-pick of the old draft.
3. Authenticate existing provider read-only inspection using approved private credential custody. Confirm routing, number availability, account scope and tenant isolation. Never reuse a business's inbound line for another tenant without explicit scoped routing and isolation.
4. Test synthetic duplex audio, EN/ES interpretation, interruptions, latency, numbers/dates/names/negations, uncertain speech, human takeover, loss of connectivity and no unintended audio retention. Bella voice identity requires listening and language-specific review. Interpreter availability must not imply voice identity equivalence.
5. Test signed event -> durable review candidate -> existing ledger/authorized owner acknowledgment, callback task, minimal internal notification draft, idempotency, replay rejection, malformed input, untrusted caller instructions and duplicate delivery. No external send or customer data in the test.
6. Obtain approved carrier plan/routing access and separate approved voice-data processing, recording/transcription consent, retention, access and licensing requirements. Test reversible routing on synthetic/staff traffic with human fallback before any customer traffic.
7. For regulated service requests, default to intake and licensed human review. Verified identity, exact scoped authority, approved system access, confirmation of intended change, execution receipt and independent read-back are required before an allowed consequential action can be marked complete. Deny unapproved binding, cancellation, payments and coverage advice.
8. Register the evidence and blockers in the existing Systemia mission and heartbeat only when their actual private write path is verified. No second supervisor.

This is a recovery checkpoint, not implementation or production acceptance. Missing original private artifacts, current runtime health, live provider evidence and integration approvals remain blockers.
