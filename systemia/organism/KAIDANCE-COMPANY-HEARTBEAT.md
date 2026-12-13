# KAIDANCE: one-company heartbeat bridge (300 seconds)

**Status: source implementation and test gates only until a real scheduled run and owned resident receipt are observed.**

## Why this exists
Kaidance's pulse is the company clock, not an independent fleet of cron jobs. Systemia is the mission authority, Saban supplies admitted execution capacity, and each specialist owns its delivery/proof contract. The product catalog and resident service configuration already exist; this bridge connects their truthful inventory to the existing Kaidance mission-fabric snapshot shape.

## What the first lane actually does
The existing `kaidance-frontier-field.yml` five-minute GitHub Actions schedule runs the company bridge before the existing frontier cycle. It:
1. Reads the canonical 69-item public product catalog (count may change), all configured resident service bindings and explicitly declared company lanes.
2. Discovers workflow-manifest file counts without treating source files as running services.
3. Identifies products with no named responsible lane and emits an **unexecuted** adapter-admission queue. A product is observed, **not automatically assigned a running worker**.
4. Fingerprints bounded Worlds source files. When code changes or the last proof ages beyond 60 minutes, an explicitly enabled, bounded Node source-proof adapter runs existing Worlds tests and records pass/fail. The code is never silently rewritten or deployed by that QA step.
5. Writes `latest.json`, `queue.json`, `state.json` and a true `evercraft.kaidance.mission-snapshot.v1` to the configured private/CI output directory. A same-five-minute duplicate exits without minting new progress.
6. Adds that optional mission snapshot to the existing Kaidance frontier cycle's *same* run, rather than constructing a replacement collider.

The bridge deliberately reports `code_changes:0`, `autonomous_development_workers_launched:0` and `counts.admitted:0` until actual dispatch and independently checked progress exist. A source test pass is not a feature, production release, sales outcome or verified human-facing improvement.

## Deployment path and scheduler accuracy
- The existing GitHub `*/5` cron is best effort. Delay, skip, cancellation, rate limits and backlog are possible. Do not advertise a guaranteed 300-second production wake from GitHub Actions.
- The existing **Systemia Core Resident Supervisor** now has an optional `kaidance-company-heartbeat` cycle service, cadence 300. It is **inactive until the owner provisions `SYSTEMIA_COMPANY_HEARTBEAT_OUT_DIR` and redeploys** the reviewed supervisor on admitted Evercraft-owned Compute. That directory must be private, durable and writable by the service user, not the read-only source checkout. No service restart, deployment, lease or public pulse was performed in this PR.
- The resident Kaidance mission publisher must be explicitly configured to ingest the same private snapshot root. The committed optional `systemia/collider/mission-sources.json` path is a source/default staging reference; a different private resident output location requires a matching private config before activation.
- The current `public/kaidance` observatory is a separately authorized projection. Do not project company-private receipts, worker state or customer information into it without the signed/revocable publication gate.
- Example local source proof (does not start a scheduler):
  `node systemia/organism/kaidance-company-heartbeat-runner.mjs --out artifacts/kaidance-company-heartbeat --prove-worlds`
- Unit tests:
  `node --test tests/kaidance-company-heartbeat.test.mjs`


## Government funding evidence sub-lane (source implementation only)

The optional `systemia/revenue-desk/us-award-history.mjs` adapter is invoked from this same company-heartbeat runner only when the owner-private resident environment explicitly sets `SYSTEMIA_KAIDANCE_US_FUNDING_HISTORY_ENABLED=true`. It does not add a scheduler or a second CRM. GitHub Actions/CI remains inert for this source poll.

The adapter uses the public USAspending v2 API for award types A-D and 02-05 with place of performance in WA, OR, ID, MT and AK. It reads bounded award-search pages, then retrieves transaction history and reported subawards for at most eight selected prime awards. Source refresh is six hours; the five-minute heartbeat only revalidates the most recent private receipt between source refreshes.

Amount semantics remain separate:
- `Award Amount` is stored as the source-reported award amount, not an inferred ceiling or available budget.
- `Total Outlays` remains source-reported outlays.
- `cumulative_transaction_obligation_usd` is summed only when the selected award's transaction history is fully returned and every federal-action-obligation value is classified.
- `reported_subaward_amount_usd` reflects reported subaward records only; it is not available subcontract budget.
- No source row proves delivered aid, an active buyer need, a named purchasing decision-maker, an available subcontract, or Evercraft revenue.

Private output is written to the sibling `kaidance-us-funding-history` directory with restricted file permissions and append-only content-hash history. A source error clears active review candidates. All resulting Kaidance queue items are review-only with outreach, bids, applications, payments and production mutation disabled.

**Live activation is not established by this source merge.** The resident environment flag, private durable output path, authorized owned-resident run, two independent heartbeat receipts and mission-publisher readback must be verified before calling this source lane active. No service configuration, restart, deployment or resident environment variable was changed by the source PR.

Source proof:
`node --test tests/us-award-history.test.mjs`

## Next engineering phase: real continuous development
A company-wide loop should not indiscriminately execute all projects every 300 seconds. Each cycle should reconcile one canonical goal ledger and dispatch a bounded number of **fresh, dependency-ready** work leases. Implement with existing Systemia durable goal dispatcher and Saban capacity/admission, not a new privileged agent platform.

Required before enabling any new autonomous code-building adapter:
- Stable `mission_key / goal_key / work_key / dedupe_key`; owner, product, result criterion and explicit input evidence.
- Fresh source/release checks, memory preflight, dependency gating, maximum active work, CPU/token/time budgets and retry limits.
- Named adapter exists, side effects declared and a durable lease checkpoint saved **before** executing. No replays of uncertain remote effects.
- Changes occur on isolated branches with tests and reviewable PRs. Never allow a raw model output to directly rewrite `main`, publish, spend, email, access private customer data, or alter security authority.
- Reconcile independently verified execution receipts back into the one Systemia goal and then into the next Kaidance heartbeat. Idle or failed jobs must **not** count as progress.
- Product onboarding should include **unpublished research and internal projects**, not just the public 69-product index. The current coverage count is explicitly a **partial company inventory**, not proof all Evercraft work is connected.

Target: a heartbeat that knows what changed, which job moved, what actually shipped and what needs a next bounded action, without an ungoverned five-minute churn machine.
