# NextGen V6+ read-only Systemia evidence gate

Purpose: one locally executed source-backed observation of the running Evercraft organism and its existing private Core supervisor. This is NOT a deployment, scheduler, new worker, approval for external operations, agent dispatch, revenue assertion, or Atlas activation.

## Source and authority

The script in scripts/nextgen/read-only-systemia-gate.mjs is read-only. It invokes only systemctl --user show for a fixed allowlist of unit status/PIDs, git rev-parse for source identity, and private filesystem reads at the configured organism root. It reads no environment variables, tokens, customer details, raw messages, amounts, or external endpoints. It emits fixed status fields, approved unit names, source commit hashes, receipt counts, and timestamps.

A successful invocation does NOT establish authenticated owner/deployment identity; even valid unkeyed local SHA256 receipts are insufficient for independent Yard attestation or commercial execution authority.

## NextGen execution

Run it from a reviewed, pinned GitHub commit with the script present, preferably in a fresh independent checkout or extracted through git show; do not run arbitrary main from an existing production checkout.

The canonical installed organism default root is:
$HOME/.local/state/evercraft/organism

If the existing private service is configured with a different EVERCRAFT_LOCAL_ORGANISM_ROOT, supply the already verified root via --root /private/absolute/path. Do not print systemd Environment / EnvironmentFile contents to locate it.

Usage from an existing reviewed local checkout:
node scripts/nextgen/read-only-systemia-gate.mjs

## Interpretation

- unit_status gives only process presence and, when a readable PID cwd is in a Git checkout, a source SHA. Unknown source_commit is not evidence a service is down.
- supervisor_evidence.supervisor = FRESH_BOUND_LOCAL_STATE requires fresh private health.json and matching deployment-receipt binding. Missing, stale or unsafe files yield a HOLD.
- services.<key>.status = LOCAL_CYCLE_RECEIPTS_VERIFIED requires 2 separate correctly hashed cycle.completed receipts, 2–60 minutes apart, last within 15 minutes, one successful exit and consistent supervisor health run metadata. It is not independent attestation or full Kaidance heartbeat acceptance.
- private_heartbeat_evidence remains NOT_FULLY_VERIFIED until the existing canonical systemia/organism/kaidance-owned-readback.mjs gate is run against verified private supervisor, company, Worlds and publisher ledger roots and reviewed alongside Yard evidence.
- revenue_desk_private_state reports only presence and latest direct-file timestamp; qualified buyers, sales and paid revenue remain NOT_ASSESSED. File counts or liveness are not commercial claims.
- atlas_private_api_activation = NOT_ASSESSED means the presence of Atlas code in the running release is not a deployment.
- runtime_mutations = 0 and scheduler_mutations = 0 refer only to this script's actions, not outside activity.

## Safety/recovery

No production promotion or live checkout merge; preserve all prior staged releases, resident identities, and pre-existing state. Compare freshly observed PID release with GitHub before considering an upgrade. No full private receipts should be posted publicly; share only the sanitized JSON.

Tests (synthetic, no host claims):
node --test scripts/nextgen/read-only-systemia-gate.test.mjs
