# Flight Sentinel NextGen | current-mainline shadow preflight

Owner context: the NextGen WSL2 installed evercraft-local-organism.service is active, but installed source revision 12a70de4a149a33ab67169fa4fec2c3f80f87067 has only 25 registered services, and its supervisor has not reported kaidance-company-heartbeat. The source-only Flight Sentinel research kit already passed 74 offline tests in isolated NextGen staging. This is **not** deployment or mission admission.

## Purpose

The systemia/organism/flight-sentinel-nextgen-preflight.sh script verifies the **review branch against the existing installed organism**, produces an owner-private JSON readiness report and runs current Kaidance source-level tests. It never changes installed checkout or service registry, creates a Systemia mission or timer, publishes material, or touches aircraft/ATC/network systems.

**Invoke ONLY from a commit-pinned checkout** of the unified offline-research and integration candidate PR #2689. Sample below uses a placeholder because code review updates the commit SHA. Replace with exact GitHub PR head after CI.

~~~bash
(
set -Eeuo pipefail
umask 077
PIN="REPLACE_WITH_VERIFIED_PR_2689_HEAD_SHA"
BASE="$HOME/.local/share/evercraft/storage/engineering"
mkdir -p "$BASE"
RUN="$(mktemp -d "$BASE/flight-sentinel-mainline.XXXXXXXX")"
git -C "$RUN" init -q
timeout 180s git -C "$RUN" fetch --depth=1 --filter=blob:none --no-tags \
  https://github.com/jgaethle10/forge-operator.git "$PIN"
test "$(git -C "$RUN" rev-parse FETCH_HEAD)" = "$PIN"
git -C "$RUN" checkout -q --detach FETCH_HEAD
bash -n "$RUN/systemia/organism/flight-sentinel-nextgen-preflight.sh"
bash "$RUN/systemia/organism/flight-sentinel-nextgen-preflight.sh"
)
~~~

Expected markers after successful rehearsal:

- CANDIDATE_COMPANY_REGISTRATION_VALID=True and TWO_SOURCE_REVIEW_CANDIDATES=TRUE.
- SYNTHETIC_RESEARCH_REGRESSIONS=PASS, NEXTGEN_PREFLIGHT=PASS, LIVE_DEPLOYMENT=NOT_PERFORMED. The preflight runs the aircraft v0.6 and infrastructure v0.1/v0.2 synthetic regression suites.
- PRODUCTION_MODIFIED=FALSE, SERVICES_RESTARTED=FALSE, NEW_SCHEDULER_CREATED=FALSE.
- This unified candidate includes both synthetic research source trees. Both source statuses must be source_present_not_runtime_verified, not source_not_in_checkout. Neither status verifies resident execution.
- Existing NextGen state may remain INSTALLED_COMPANY_REGISTERED=False and NESTED_COMPANY_SERVICE_ROWS=0. This is a **release hold**, not a reason to create a second heartbeat.
- Private JSON report is written in the generated NextGen engineering preflight directory, mode 0600. Do not copy unrelated private Systemia state or secrets into PR comments.

## Verified supervisor registry migration HOLD

A GitHub SHA-bound comparison between installed NextGen source `12a70de4a149a33ab67169fa4fec2c3f80f87067` and the unified mainline candidate found **25** previously registered services versus **32** candidate registrations. This is **nine new entries and two removed entries**, not merely seven additive services:

- Removed from candidate registry: `rivet-session-freshness` (optional hourly cycle), `kaidance-public-demand-documents` (optional 300-second cycle).
- Added with `optional_when_unconfigured` **not set to true**: `evercraft-social-continuity-watch` (300-second cycle), `work-saban-clip-delivery-watch` (300-second cycle).
- Seven further entries are optional, including the desired `kaidance-company-heartbeat` (300 seconds). They do **not** necessarily start until the owner-managed private configuration is present.

This delta is an **unresolved unrelated service migration**. Do not overwrite the running NextGen organism or activate a new 300-second cycle until Systemia explicitly reconciles those two historical removals, two new non-optional cycles, current owner configuration, and rollback. A happy source-only preflight is **not release authorization**. The preflight must report `SERVICE_REGISTRY_MIGRATION_REVIEW_REQUIRED=True` and `LIVE_RELEASE_GATE=HOLD_PENDING_SERVICE_REGISTRY_MIGRATION_AND_OWNER_APPROVAL` on this known NextGen installation.

## Founder-verified legacy research-to-revenue continuity (2026-11-30)

The owner ran the **unified** NextGen preflight at pinned SHA `5dcd88d99a59e9efb4a31c999d5dfd28a3d11f22`. It returned **37/37 Node tests, 17/17 aircraft v0.6 tests, 21/21 infrastructure v0.1 tests, and 31/31 infrastructure v0.2 tests**: 106 passing tests total. Both guarded Flight Sentinel source statuses were `source_present_not_runtime_verified`. NextGen's organism was untouched and the migration gate correctly held.

The additional *actual resident supervisor* service-history probe reported:

- `rivet-session-freshness`: `disabled`, **0 recorded runs**, no last completion.
- `kaidance-public-demand-documents`: `idle`, **371 recorded runs**, last exit code **0**, last completion `2026-12-01T01:31:54.680Z` (November 30, 2026, 5:31:54 p.m. PST).

An `idle` resident cycle is not necessarily retired: it can be a healthy scheduled service between executions. The run count is **supervisor invocations**, not 371 successful document jobs, customers, or revenue.

Source review at the **installed revision** shows the second service executes `systemia/revenue-desk/public-demand-document-cycle.mjs`, reads an owner-private document inbox, and can produce PDF/review/triage receipts under a private research root. Both that executable and its workflow manifest are **absent from the new mainline candidate**. This is an unresolved **research-to-revenue continuity risk**.

A dedicated *pure read-only* migration classifier now exposes bounded service status, run counts, and safe timestamps for removed registrations; `tests/test_flight_sentinel_service_migration.py` preserves the observed case as a regression. The unified preflight prints `REMOVED_SERVICE_CONTINUITY`, retains `LIVE_RELEASE_GATE=HOLD_PENDING_SERVICE_REGISTRY_MIGRATION_AND_OWNER_APPROVAL`, and makes no runtime change.

**Before any production release:** Systemia's owner must establish whether the private public-demand inbox still contains pending work and how its source/receipts are preserved and continued. An explicit owner-approved replacement or migration is needed; **do not** silently remove the service or copy historical executables back into live mainline without separate source/security review. Keep the currently healthy 25-service organism running. Do not confuse a completed preflight with an authorized cutover.

## Safe legacy public-demand queue audit (source-only, owner-machine readback)

The original Systemia `kaidance-public-demand-documents` service remains registered on the installed NextGen organism and has recorded 371 supervisor invocations (last checked in the November 30 owner readback). This does **not** mean 371 document jobs succeeded. The old cycle used a private `document-inbox.json` and per-job `document-cycle-receipts` with SHA-256 provenance. Current mainline no longer contains the old executable.

A new **read-only** audit module, `systemia/organism/legacy-public-demand-readonly.mjs`, inspects that private inbox and previously generated receipts without importing or executing historical PDF acquisition, browser refresh, CRM, outreach or payment code. It does not alter the old service or its files.

To inspect the actual running NextGen owner service from a **SHA-pinned copy** of this unified PR, run:

~~~bash
node systemia/organism/legacy-public-demand-readonly.mjs --owner-runtime
~~~

This obtains only the two approved path bindings `SYSTEMIA_PUBLIC_DEMAND_RESEARCH_ROOT` and `SYSTEMIA_PUBLIC_DEMAND_DOCUMENT_INBOX` from the existing user service's process environment. It does not print any environment variables, paths, URLs or document contents. If the owner service process environment lacks those bindings, it returns `HOLD_PRIVATE_OWNER_BINDINGS_UNAVAILABLE` rather than guessing. Alternate explicit owner-approved usage is `--root /absolute/private/research/root` from the same pinned checkout.

The audit reports only bounded counts: planned jobs, pending jobs, recorded receipts, review-required receipts, unresolved holds, stale/invalid receipt bindings, and existing source-refresh receipt file count. It also reports whether the remaining migration is a HOLD. `HOLD_OWNER_MIGRATION_DECISION` is expected even if every planned receipt is present: the old service may still refresh public sources and no owner-approved replacement or retirement exists.

The source is tested with synthetic private fixtures in `tests/legacy-public-demand-readonly.test.mjs`. Every actual owner readback remains independent evidence; green CI does not prove a real inbox is empty, complete or migrated.

**Security:** Only run the pinned, reviewed repo code on the owner machine. Do not paste private JSON, URLs, source document text, tokens, env-file contents or full process environment into GitHub or ChatGPT. The audit emits only bounded status/count fields. No live network fetch, no scheduled task, no scheduler changes, no research execution.

## Release boundary

The preflight proves only **source compatibility, isolated tests and runtime inventory**. It does not authorize production upgrade, merge draft PR, create private Systemia mission, or verify work receipt.

Before moving beyond rehearsal:

1. Obtain review and CI on exact current-mainline integration revision and check for conflicts with latest main.
2. Confirm installed organism source state, active user service, and existing Yard/Systemia supervisor/admission authority. Record backup, installation SHA, and rollback plan without leaking private paths/secrets.
3. Validate **one** existing 300-second company heartbeat configuration and owner-private output directory, not a second systemd timer. The registry's company row is optional until configured.
4. Preserve the **complete** existing all-R&D Systemia private export and goal checkpoints. Do not invent Flight Sentinel mission IDs from public PR numbers.
5. Require an approved release process and three genuinely observed resident heartbeat receipts on installed SHA. Treat unverified source or no completed-work receipt as HOLD.
6. Keep Flight Sentinel **offline-only**, with no airframe/autopilot/ATC network linkage or automated protection claims.

The existing Kaidance source observer and both Flight Sentinel research PRs remain research/review only.
