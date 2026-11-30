# Earth Pulse ↔ Kaidance: one canonical 300-second heartbeat

Status: source integration candidate, **not deployed or independently resident-verified**.

## Authority and identities

- Company clock: existing Systemia Core resident `kaidance-company-heartbeat`, target 300 seconds.
- Canonical research continuity and privacy rule: [#1426](https://github.com/jgaethle10/forge-operator/issues/1426), merged integration [#2588](https://github.com/jgaethle10/forge-operator/pull/2588).
- Earth Pulse research code: draft [#2115](https://github.com/jgaethle10/forge-operator/pull/2115).
- Field pilot release gate: [#2179](https://github.com/jgaethle10/forge-operator/issues/2179).
- Owner-private R&D exporter: `systemia/organism/kaidance-rd-continuity.mjs` (already exists, opt-in, no new scheduler).

Earth Pulse is a **public-safe project name**, but contributor media, precise geotags, site-to-gauge associations, unreviewed findings, Systemia mission details, raw research records and owner configuration remain **private**.

## New source-only integration

The company lanes registry contains one `earth-pulse` `observe_existing_workflows` lane. No new service, timer, provider, GitHub Actions schedule, queue daemon, or research worker is introduced. The existing company heartbeat runner calls a bounded source readback only **once per new tick**:

- `source_not_in_checkout`: one or more Earth Pulse files are absent from the installed checkout. Hold; inspect the installed source SHA and #2115. The consolidated integration branch contains the source files but installed owner compute may not.
- `held_invalid_source`: a file is malformed/symlinked/oversized/inaccessible. Hold.
- `source_present_not_runtime_verified`: all three expected files are in this particular checkout; their bytes are fingerprinted. **This is not execution or admission.**

The report has explicit `mission_admission_verified:false`, `researcher_execution_verified:false`, `field_data_validated:false`, `public_release_authorized:false`, and `worker_dispatched:false`. Every tick emits one stable **review-only** candidate with key `earth-pulse:kaidance-research-continuity`, `execution_authorized:false`, and no automatic alerts. This makes Earth Pulse visible in the portfolio clock without inflating actual research progress.

The existing R&D reconciliation remains the **sole** path for verifying an admitted Earth Pulse mission. Do not create a second exporter, queue, or mission ledger.

## Remaining owner-runtime gates

1. The consolidated successor branch carries source material from #2115 and integration material from #2589. Complete source/CI/privacy review of the current consolidated PR before merging; do not separately merge the historical, conflicting draft branches.
2. On the authorized Evercraft-owned resident, verify the deployed source SHA, real Systemia Core service and **single** 300-second scheduler using the existing [owned resident readback contract](kaidance-owned-resident-readback.md). Do not activate or restart services based on a GitHub green badge.
3. Systemia must resolve Earth Pulse's canonical mission identity and existing work history. Only Systemia may mark the mission admitted and set owner, priority, bounded next action, due time, receipt SLA, dependencies, budget, and disposition. Proposed work must not be counted as admitted.
4. Existing private canonical exporter must include the admitted Earth Pulse row in the full all-R&D snapshot. This export must remain in owner-private mode-0600 state; enable the existing `SYSTEMIA_KAIDANCE_RD_CONTINUITY_ENABLED` option through authorized private configuration, not a public commit. A missing or incomplete export is **HOLD**.
5. Prove three successive real resident cycles and independent actual Earth Pulse research receipts. Distinguish source review, checked, dispatched, executed, verified. A test pass, fingerprint, or receipt from unrelated research cannot satisfy Earth Pulse's actual work criterion.
6. Only after #2179's independent site, consent, validation, human review and release gates can any public scientific finding or visualization be published.

## Next bounded desk-only research action (not auto-authorized)

Reconcile #2115, #2179 and adjacent Evercraft Earth #1589 / Watershed Intelligence #1949. Identify one independently reviewable, consent-safe repeat-photo pilot study; verify any USGS station-to-photo context mapping before presentation. Preserve gaps and source dates, and require an authenticated Systemia work lease for any actual run.

## Tests and negative controls

`node --test tests/kaidance-earth-pulse-source.test.mjs tests/kaidance-company-heartbeat.test.mjs tests/kaidance-rd-continuity.test.mjs`

The tests fail closed on absent/partial/symlinked sources and verify one heartbeat candidate, duplicate-tick idempotence and no implicit execution. Existing private R&D tests cover missing exports, stale receipts, duplicate missions, paused work and privacy. GitHub CI is an offline source proof, **not evidence of five-minute resident liveness**.

Never introduce a second timer to compensate for a missing owned-runtime readback. Escalate to #1426 instead.

## November 29 integration reconciliation

Historical PRs #2115 and #2589 passed their prior CI suites but became unmergeable as main evolved. The consolidated branch ports both against newer main. The company runner retains subsequent GEMS and event-opportunity research lanes. No proprietary resident state, public uploads, environmental conclusions or deployment controls are changed. Merge of GitHub source is not proof of deployed Systemia Core resident, exporter admission or verified field research.


## NextGen owner-resident gap and opt-in remediation (Nov 30)

Owner's read-only NextGen report verified that `evercraft-local-organism.service` is running and its owned KAIDANCE plus Systemia Core supervisor are active. The runtime release reported `12a70de4a149a33ab67169fa4fec2c3f80f87067`, predating the Earth Pulse merge `e3191377b8455a5668a6436ac1e6201826bed646`. At that time the installed supervisor had **no** `kaidance-company-heartbeat` service and no company receipt. Isolated source staging had passed 24 tests but is **not** the installed runtime. The old release's service registry did not contain the new company cycle.

**Enable only on a reviewed controlled release, never by copying an isolated engineering checkout over the running organism.** The existing local organism can receive owner-managed user environment flag `SYSTEMIA_KAIDANCE_COMPANY_HEARTBEAT_ENABLED=true`, which it transmits as a boolean through the existing Yard deployment of Systemia Core. The Core plans **one existing** `kaidance-company-heartbeat` cycle from the canonical `resident-services.json` (300 seconds) and places output in its private owned workspace with `0700` directory permission. It adds the existing snapshot to the current mission-publisher config. The flag defaults **off**, creates no systemd unit/timer/scheduler, and does not enable private all-R&D exports or authorize any work, publication or alert.

Before owner-authorized rollout, check current organism's installation identity, private config, release and rollback; preserve existing service continuity. Do not run `install-local-organism-user.sh` casually: it deletes and replaces the installed source directory and activates user services. Only after independent CI, source review and explicit owner activation should an approved deploy update the in-use organism. Verify the installed source commit, a single current Core service, at least three real owner-host 300-second ticks and **actual** `earth_pulse.status=source_present_not_runtime_verified` in company heartbeat private receipts. That status proves presence only. Research execution remains a distinct Systemia-mission admission with receipt and human field gates.
