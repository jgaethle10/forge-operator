# Medical Discovery v10 | NextGen owned resident integration

## Status

Source integrated, **NextGen activation is not asserted**. The existing Systemia Core supervisor and its five-minute kaidance-company-heartbeat remain the sole scheduler. No second service, daemon, timer, autonomous publishing worker, new provider or paid inference is created. GitHub Actions is an independent best-effort test runner, not proof of physical NextGen runtime.

## Admission and boundaries

- Pin the reviewed canonical forge-operator GitHub release on NextGen WSL2 with Node 22. Do not alter a running release without the installation's normal authorization and rollback protocol.
- On a **local-organism** deployment, Systemia Core is a Yard-managed service *inside* evercraft-local-organism.service, NOT an independently named systemd unit. The checked NextGen host had Systemia Core running (25 services) but no kaidance-company-heartbeat registered, while its installed release was older than v10.1. The failed portfolio-sentinel is a separate existing host issue, not evidence of a missing Core.
- The v10.1 local-organism opt-in is **one** explicit private service-environment flag, SYSTEMIA_MEDICAL_DISCOVERY_ENABLED=true. The local organism forwards only {medical_discovery:{enabled:true}} to its existing Yard-managed Core lease. Core derives both fixed 0700 output sibling paths under <core-state>/workspace/.private-medical-discovery. It forwards the three necessary private environment bindings to its existing supervisor. No independent service, scheduler, user-supplied arbitrary directory, or shadow Core instance is installed.
- The medical directory basename is kaidance-medical-discovery, a sibling of kaidance-company-heartbeat under their owner-private 0700 parent. Neither this admission nor a code merge implies that the historical handoff is complete or that the host has been upgraded.
- The sub-lane is OFF by default and always off on GitHub Actions. It refuses symlinks, world/group access and paths within the source checkout. Private state and receipts are mode 0600. Never place these under a public website.
- Healthy official source refresh is bounded to at most once per six hours, with a 30-minute retry floor after a held source. Every intervening company heartbeat may reconcile receipts without new HTTP research. No source calls on duplicate ticks, corrupt state or unverified clock.
- This runs the original PubMed abstracts, longitudinal triage, source review, official registry crosscheck, NCT cohort, v7 outcome audit, v8 registry history, and v9 historical-review work queue. It creates private per-stage evidence and a compact medical mission snapshot; publication is always HELD. The snapshot's existence does not prove separate resident mission publisher ingress.

## NextGen 25-service continuity gate (owner host verified 2026-11-30)

The current owner's running Systemia Core reports 25 registered services:
17 healthy, seven disabled, one failed portfolio-sentinel. It reports a
running kaidance-mission-publisher, a successfully completed
kaidance-public-demand-documents service at 300 seconds, and a disabled
rivet-session-freshness service with
`optional_environment_not_configured`.

The original Medical Discovery v10 staged release omitted BOTH old service
registrations and the public-demand module chain. This v10.1 candidate
restores the exact archived private document receipt pipeline and its tests,
restores the registered demand service with owner-only existing inbox
admission, and preserves the Rivet registration. The **current Rivet
implementation deliberately rejects every legacy external endpoint**;
restoring its disabled registration does NOT re-authorize Base44 egress.

The document cycle remains an owner-admitted private source-processing lane.
Legacy browser-driven automatic source refresh is deliberately NOT
re-enabled by this candidate. Do not claim uninterrupted browser-source
capture until the owner verifies that separate source authority. No
outreach, application, payment or new prospect conversion is authorized.

The existing portfolio-sentinel runner deliberately exits 1 on critical or
high findings under health enforcement. A failed supervisor exit code alone
cannot distinguish a genuine process error from intended blocking-finding
signaling. Inspect the actual private latest.json and safe service stderr
before deciding on a repair; never silence health enforcement for a green
service count.

DO NOT replace the actively installed `12a70de4` revision with the
old `30a1030` medical-only staging pin. Only consider a new, fully
reviewed, reconciled upgrade candidate with all legacy continuity checks
green, private state backed up and rollback ready. The newer registry
contains additional optional services; source registration is NOT activation.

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

The owner-host Core root is inside the existing local organism, by default under ~/.local/state/evercraft/organism/compute/services/systemia-core. Verify that real path from its installed service before using the examples. The medical handoff destination on that host is <core-state>/workspace/.private-medical-discovery/kaidance-medical-discovery. Do not publish, paste or commit secrets. After copying and verifying both state ledgers, inspect without making any external requests:

~~~bash
export MEDICAL_ROOT="$HOME/.local/state/evercraft/organism/compute/services/systemia-core/workspace/.private-medical-discovery/kaidance-medical-discovery"
node --input-type=module -e '
 import {verifyMedicalHistoryHandoff} from "./systemia/organism/kaidance-medical-nextgen-cycle.mjs";
 console.log(JSON.stringify(verifyMedicalHistoryHandoff(process.env.MEDICAL_ROOT)));
'
~~~

Required successful preflight: research_history_handoff_verified. On missing/corrupted records, stop and reconcile sources without overwriting either original.

Only after a **separately verified, rollback-capable upgrade of the EXISTING local-organism installed release**, both historical ledgers validated, one supervisor with no duplicate medical source worker, and the owner confirms the blast radius of all registered current-release services, the owner may put SYSTEMIA_MEDICAL_DISCOVERY_ENABLED=true in the private local-organism systemd EnvironmentFile (for example ~/.config/evercraft/local-organism.env). The v10.1 Core module derives the output paths; do NOT manually inject arbitrary medical output paths into a new service. Do not rerun install-local-organism-user.sh against a running production checkout: that installer removes and replaces its installation root and restarts services. Source merge and source tests alone grant no deployment authorization.

The already-admitted company heartbeat invokes the sub-lane on the next eligible tick. DO NOT start a separate medical timer.

## Safe private receipt readback after an eligible existing heartbeat

Run on the actual NextGen host using the existing verified environment.
This reads three private files only; it does not start/stop a service or
fetch any external source.

~~~bash
export MEDICAL_ROOT="$HOME/.local/state/evercraft/organism/compute/services/systemia-core/workspace/.private-medical-discovery/kaidance-medical-discovery"
node --input-type=module -e '
 import {inspectMedicalNextgenReadback} from "./systemia/organism/kaidance-medical-nextgen-cycle.mjs";
 console.log(JSON.stringify(inspectMedicalNextgenReadback({
   companyOutDir:process.env.SYSTEMIA_COMPANY_HEARTBEAT_OUT_DIR || process.env.MEDICAL_ROOT.replace('kaidance-medical-discovery', 'kaidance-company-heartbeat'),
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
