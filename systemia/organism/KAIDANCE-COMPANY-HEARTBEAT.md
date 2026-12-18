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

## Native daily EOD close

Founder correction Dec 16: Systemia owns EOD, not ChatGPT tasks. The separate ChatGPT Midnight EOD task was paused. The existing 300-second company cycle can nominate the prior Pacific calendar day using exact DST-aware UTC bounds, with stable date work/dedup keys in the existing review queue and next-action planner. The cutover starts with Dec 16's report (EOD 007 for Dec 15 was already assigned). Default off; CI has no live enablement. Existing revenue priority and authority gates remain.

This is the **date-close trigger and review nomination**, not a complete report generator or publisher. Before enabling on the owner runtime, wire the existing durable goal ledger to retain outstanding date keys across ticks/restarts, reconcile previous packages/Harbor receipts, admit source-evidence aggregation, actual Visual Desk/Graphics Command/Fallen production and authenticated Harbor delivery. The bounded missed-day nomination is not a durable backlog ledger; do not rely on it alone. The company Page only; no personal or LinkedIn writes. No new scheduler, provider grant or ChatGPT runtime. Prove actual rollover, duplicate/restart/outage behavior, evidence-backed caption/graphics, Harbor ACK and provider readback before claiming automatic EOD.

The owner-side `eod-goal-admission.mjs` library now supplies bounded admission into the existing private canonical Goal Runtime store. An explicitly supplied closed Pacific date (including a missed date) has one stable goal key and exact DST-aware evidence window. Admission defaults to zero new goals; explicit residual capacity permits up to seven dates, oldest first. Existing matching records are preserved byte-for-byte; conflicts hold. Each new goal is waiting at a signed human gate with zero attempts, not a publication order. This is a library, not a commissioned consumer: the existing owner cycle must still reconcile unresolved dates and existing packages/provider receipts, invoke it with the real canonical goal directory and allocated capacity, and connect evidence aggregation, real media production and authenticated Harbor handoff. No parallel queue, new scheduler or provider authority is created. The isolated regressions are wired through the existing EOD test file in Kaidance CI.

The existing CLI now invokes `runEodAdmissionTick` after the committed company watermark. Both `SYSTEMIA_KAIDANCE_EOD_CLOSE_ENABLED=true` and `SYSTEMIA_KAIDANCE_EOD_ADMISSION_ENABLED=true` are required outside GitHub Actions, plus an independently provisioned canonical goal root (`SYSTEMIA_KAIDANCE_EOD_GOAL_DIR`) and explicit residual admission capacity (`SYSTEMIA_KAIDANCE_EOD_ADMISSION_MAX_NEW`, default 0, maximum 7 per invocation). The root must be owner-private and disjoint from company artifacts. The reconciliation scans closed dates from cutover, oldest missing first; a bounded 366-day history limit holds for operator review rather than silently discarding older obligations. Duplicate company ticks defer to the next tick; existing goal records are never rewritten. CLI emits aggregate admission counts. The binding and capacity are not provisioned or enabled by this change; actual execution remains signed-gate held. Provider reconciliation, report generation, asset production, and delivery remain separate requirements.
