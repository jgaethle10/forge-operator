# Medical Discovery v10 | NextGen owned resident integration

## Status

Source reconciled against the mainline company-heartbeat owner admission, **NextGen activation is not asserted**. The existing Systemia Core supervisor and its five-minute kaidance-company-heartbeat remain the sole scheduler. No second service, daemon, timer, autonomous publishing worker, new provider or paid inference is created. GitHub Actions is an independent best-effort test runner, not proof of physical NextGen runtime.

## Admission and boundaries

- Pin the reviewed canonical forge-operator GitHub release on NextGen WSL2 with Node 22. Do not alter a running release without the installation's normal authorization and rollback protocol.
- The mainline company owner admission uses SYSTEMIA_KAIDANCE_COMPANY_HEARTBEAT_ENABLED=true, which binds exactly one existing owner-private 0700 directory: <Core workspace>/kaidance-company-heartbeat. Medical admission additionally needs SYSTEMIA_MEDICAL_DISCOVERY_ENABLED=true and will hold when the company heartbeat has not been admitted.
- The existing Core derives SYSTEMIA_MEDICAL_DISCOVERY_OUT_DIR as <Core workspace>/kaidance-medical-discovery, a separate 0700 sibling of the company heartbeat directory. The workspace itself may be 0750; neither private child may have group/other permissions. The medical flag and path are injected into the Core supervisor service environment after explicit owner admission. Do not configure a second company output, restart a second scheduler, or supply a caller-selected medical directory.
- The sub-lane is OFF by default and always off on GitHub Actions. It refuses symlinks, world/group access and paths within the source checkout. Private state and receipts are mode 0600. Never place these under a public website.
- Healthy official source refresh is bounded to at most once per six hours, with a 30-minute retry floor after a held source. Every intervening company heartbeat may reconcile receipts without new HTTP research. No source calls on duplicate ticks, corrupt state or unverified clock.
- This runs the original PubMed abstracts, longitudinal triage, source review, official registry crosscheck, NCT cohort, v7 outcome audit, v8 registry history, and v9 historical-review work queue. It creates private per-stage evidence and a compact medical mission snapshot; publication is always HELD. The snapshot's existence does not prove separate resident mission publisher ingress.

## Mainline reconciliation and recovery proof

The earlier Medical v10.1 candidate `23ff2de18080f107c26fc681bfb82e10a7fb48c4` passed 32/32 isolated NextGen tests and the 34-service Core proof. This new branch reconciles that candidate to a later mainline which already controls the company heartbeat, keeping **one** publisher source for the company plus a separate optional medical source. The new branch is **source-only and must be tested again**.

The NextGen owner recovered archived November 30, 2026 research receipts with 120 triage and eight trial-registry records; a read-only handoff validator reported both families validated in isolated review directory `/home/coach/.local/share/evercraft/storage/engineering/medical-history-review.t4mufyqz`. No live Core history migration, local backup comparison, or medical activation was reported. Treat this isolated path as a review candidate, never automatic production authority.

The successful existing private document cycle (`kaidance-public-demand-documents`) is restored and remains owner-admitted. **The retired `rivet-session-freshness` scheduler is deliberately NOT registered.** Although the old owner host reports that service as disabled, the repository's stronger `owned-runtime-egress-freeze` gate explicitly forbids scheduling it. Its retired source, manifest, and history remain available for evidence, with zero outgoing requests and no reinstated hourly cadence. This revised candidate has **33** canonical resident registrations and 33 matching Compute manifest entries, not 34. The public-demand browser refresh is NOT re-enabled by this reconciliation. Any future upgrade requires a snapshot/rollback for the live 25-service owner Core and an independent Portfolio Sentinel failure review.

### Reconciliation test correction, 2026-12-02

The owner's first mainline-reconciled candidate `3e5d0f63e7469909cedc5ca6f224831534d08f1f` passed **33/33** isolated NextGen tests plus an isolated 34-service Core proof. The wider GitHub Actions security suite then discovered that the restored *disabled* RIVET registration violates the founder-frozen legacy provider scheduling rule. Source-only correction removes this registration while retaining RIVET's frozen evidence and protecting the verified private document cycle. The corrected **33-service** candidate requires fresh exact-head tests and Core integration proof; earlier 34-service results are historical proof only.

## Historical memory migration: mandatory before source refresh

Move the TWO most recent trusted pre-migration state files from a reviewed artifact bundle or existing owner-local backup, preserving an offline copy:

1. Medical abstract/triage history: artifacts/medical-evidence-triage/state.json -> <medical directory>/medical-evidence-triage/state.json
2. NCT registry change history: artifacts/medical-registered-trials/history/state.json -> <medical directory>/medical-registered-trials/history/state.json

Both destination directories must be owner-only 0700 and state files 0600, owned by the existing service account. Compare source lineage and timestamps before selecting the archive. NEVER replace a newer NextGen state with an older GitHub Actions archive. The v9 registry history state is cryptographically checked; invalid or missing handoff blocks live refresh rather than pretending the first observation was new.

### Operator preflight on NextGen

From the verified actual local checkout (the following path is illustrative; confirm the real one):

~~~bash
cd "$HOME/.local/share/evercraft/forge-operator"
node --version
git rev-parse HEAD
git status --short
node --test systemia/organism/kaidance-medical-nextgen-cycle.test.mjs
systemctl --user status evercraft-local-organism.service --no-pager
~~~

Find the existing private environment and SYSTEMIA_COMPANY_HEARTBEAT_OUT_DIR from the real installed supervisor. Do not publish, paste or commit secrets. After transferring both state ledgers into their private sibling directory, inspect without making any external requests:

~~~bash
export MEDICAL_ROOT="$(dirname "$SYSTEMIA_COMPANY_HEARTBEAT_OUT_DIR")/kaidance-medical-discovery"
node --input-type=module -e '
 import {verifyMedicalHistoryHandoff} from "./systemia/organism/kaidance-medical-nextgen-cycle.mjs";
 console.log(JSON.stringify(verifyMedicalHistoryHandoff(process.env.MEDICAL_ROOT)));
'
~~~

Required successful preflight: research_history_handoff_verified. On missing/corrupted records, stop and reconcile sources without overwriting either original.

Only after the approved deployment/rollback process, a verified handoff and one existing admitted supervisor, the owner may configure BOTH flags on the existing local-organism manager:

~~~text
SYSTEMIA_KAIDANCE_COMPANY_HEARTBEAT_ENABLED=true
SYSTEMIA_MEDICAL_DISCOVERY_ENABLED=true
~~~

Systemia Core then derives the private medical destination. Neither flag is enabled by a release installation. Do not manually assign a different medical output directory or create a second scheduler.

The already-admitted company heartbeat invokes the sub-lane on the next eligible tick. DO NOT start a separate medical timer.

## Safe private receipt readback after an eligible existing heartbeat

Run on the actual NextGen host using the existing verified environment.
This reads three private files only; it does not start/stop a service or
fetch any external source.

~~~bash
export MEDICAL_ROOT="$(dirname "$SYSTEMIA_COMPANY_HEARTBEAT_OUT_DIR")/kaidance-medical-discovery"
node --input-type=module -e '
 import {inspectMedicalNextgenReadback} from "./systemia/organism/kaidance-medical-nextgen-cycle.mjs";
 console.log(JSON.stringify(inspectMedicalNextgenReadback({
   companyOutDir:process.env.SYSTEMIA_COMPANY_HEARTBEAT_OUT_DIR,
   medicalOutDir:process.env.MEDICAL_ROOT
 }),null,2));
'
~~~

A local_medical_receipts_consistent result validates the local report,
state digest and Kaidance mission snapshot reference. It explicitly returns
supervisor_cycle_verified=false, publisher_ingress_verified=false and
owner_node_attestation_verified=false. Those additional gates need separate
real Systemia/NextGen receipts before production residency is claimed.

## Host proof required before anyone calls this live

- The exact NextGen installed release and owner node identity are independently attested.
- One existing company resident supervisor and correct service binding are observed; no overlapping scheduler controls the same medical goal.
- Two actual NextGen company heartbeat receipts, separated by one real five-minute tick, are read back with monotonic company tick and matching private state digest.
- First due source refresh is distinguished from following heartbeat_reconciliation_only, with no duplicate request.
- Original triage and NCT ledgers are retained with prior provenance, including holds and timestamps. No silent reset.
- Optional medical mission snapshot ingestion is separately acknowledged by the existing private mission publisher; a file alone is not an acknowledgment.
- No Journal/Clip publication, clinical outcome validation, hardware experiments, autonomous outreach or private patient information.

CI fixture tests are source proof only. The actual physical NextGen execution and publisher readback remain unverified until the owner-host receipts exist.
