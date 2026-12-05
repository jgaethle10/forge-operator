# Becoming Worlds → Systemia → NextGen: one existing 300-second heartbeat

**Release status:** source-only PR, **not installed, not activated, not producing live receipts**. No NextGen SSH/API connection is available in this execution. This document does not authorize a service restart, mainline merge, live customer rollout, outreach or automatic code writes.

## The founder's goal

Becoming Worlds should evolve over years on owned NextGen compute, with Systemia and Kaidance reviewing useful engineering work every five minutes. Its private habit/sobriety check-ins must never leak into Worlds, Saban, public logs or development prompts. A difficult day must never erase a lifetime facility.

**Reuse:** exactly one existing resident service key **`kaidance-worlds-saban-review`**, with `cadence_seconds:300` in `systemia/core/resident-services.json`. Its runtime remains under the existing `evercraft-local-organism.service`, subject to current admission and activation. No second cron/timer/workflow scheduler is created.

## What is implemented in this PR

1. `systemia/organism/kaidance-becoming-worlds-continuity.mjs`: optional, bounded source-proof child of the existing Worlds/Saban cycle, with explicit pinned checkout identity, clean Git state, source fingerprint, dedupe per 300-second tick and one of four rotating regression proofs. Source changes prompt new review. If a proof fails, the mission is **held**; nothing is silently changed.
2. `systemia/organism/kaidance-worlds-saban-runner.mjs`: calls that child **after** a successful existing Systemia/Saban Worlds goal, only when the exact opt-in environment values are set.
3. `systemia/organism/becoming-worlds-nextgen-stage.sh`: owner-run preflight that fetches draft PR #1902 at a **fixed commit**, runs Node 22 source tests, and stores only an isolated engineering checkout. It does not modify the installed organism, service registry, scheduler, ingress or production code.
4. `tests/kaidance-becoming-worlds-continuity.test.mjs`: mocks the source stage to verify private receipts, four-phase proof rotation, duplicate-tick rejection, wrong-commit/dirty/missing stage holds, source changes and no duplicate scheduler.
5. CI workflow is **pull-request-only**, with a manual dispatch option, never a five-minute GitHub cron.

### Pinned prototype source

- Source repository: `jgaethle10/forge-operator`.
- Draft source PR: **#1902** (`feature/art-of-becoming-mvp-20261109`), based on an **older** repository release.
- Reviewed source pin: `81f67a1e50d0cf7246b02d1207dc665b9adab865`.
- Stage destination: `$HOME/.local/share/evercraft/storage/engineering/becoming-worlds-pinned-81f67a1e50d0`.
- Never replace the current NextGen `~/.local/share/evercraft/forge-operator` checkout with the old prototype branch. Reconcile its product files into a current-main release separately.

## November 30 private recovery rehearsal (before any cutover)

Owner's NextGen state inventory is small: **267 files, 43 directories, 0 symlinks, 0 scan errors, approximately 0.097 GiB**, and private source root `0700` and service environment file `0600`. The original organism and 60-second health watcher remained active with PID 320.

The code in `systemia/compute/becoming-nextgen-recovery-snapshot.py` creates an explicit **local owner-private backup** of the existing organism state, its private environment file and the three existing systemd user service/timer unit files. It requires the old live Git source commit, refuses symlinks and unexpected live source pins, checks private-state file metadata before/after copying and does a **separate byte-for-byte restore rehearsal** in an isolated temporary directory. It records a SHA-256 archive hash, protects the backup directory as `0700` and files as `0600`, and does not restart a service or change the live source. The output retains sensitive credentials as raw archive contents: **this is not encrypted and must never be uploaded or shared**. Keep it only on the trusted owner-controlled NextGen machine and move it to a verified encrypted/off-device recovery system under separate authorization.

The critical limitation is intentional: **the organism is still running and can mutate state while the archive is copied**. Even with no observed metadata changes, the copied files may be inconsistent across database/transaction boundaries. The proof explicitly says `APPLICATION_CONSISTENCY=NOT_VERIFIED_LIVE_SOURCE` and `OFF_DEVICE_RECOVERY=NOT_VERIFIED`. This is an **online rehearsal**, not a release-ready cold backup. Do not stop the service, disable its health watcher, edit its environment or switch live code as part of this procedure.

Only after the backup has passed, arrange a controlled maintenance gate in Systemia: temporarily quiesce the existing service and its separate health watcher together, produce a second **cold** protected snapshot, test rollback using an isolated restore and service health validation, and only then authorize atomic cutover with automatic rollback. A cold file copy alone still requires application-level integrity checks and off-device encrypted custody before being called independently recoverable.

### Verified owner-state rehearsal and controlled service quiescence

On NextGen (owner terminal, November 30 PST / December 1 UTC), the protected **online** archive was created under `~/.local/share/evercraft/storage/engineering/becoming-recovery-private/recovery-20261201T060116Z-0058d553`. It contains 271 state/config/systemd files and 44 directories. The byte restore rehearsal passed with archive SHA-256 `68daf37588a17a643b9616664eb74494b870bd600acca02d4294193e1a7210e8`; live source stayed at `12a70de4...`, PID 320 stayed up, no service restarted and no production code changed.

**New optional owner maintenance procedure:** `systemia/compute/becoming-nextgen-cold-rehearsal.sh`, with two strictly separate modes:

- `--preflight-only NEW_SOURCE_SHA OLD_LIVE_SHA`: read-only program identity, private state and systemd unit checks. Prints no secrets, stops nothing.
- `--quiesce-and-rehearse NEW_SOURCE_SHA OLD_LIVE_SHA`: **planned production interruption**. Checks a hash-verified owner-private prior online archive before stopping anything, takes an exclusive private lock, stops the existing health timer first, then its oneshot health service and original organism. Only after verifying that the owner's service and timer are down does it invoke the same independently tested archive/isolated-restore routine. An EXIT trap attempts to restart the **original unchanged** service and health timer on either success or failure. It never swaps code, changes the environment, starts a second heartbeat, or deploys a release. Test harness simulations ensure old services are rearmed on both success and archival failure.

**Do not casually run the second mode during revenue, customer, or other critical work.** It deliberately interrupts the one existing organism, and even an automated restart cannot guarantee all services or NodeSeed will recover. If the restart fails, investigate the current owner service's systemd/journal status and restore from the unchanged old source; the script prints a critical failure. A clean isolated bytes-only archive does **not** independently prove transaction consistency across unrelated processes or a recoverable off-device backup. Store sensitive archive bytes only on trusted encrypted storage; never upload them or share the complete path as a public artifact. The cold maintenance step is separate from and **does not authorize** the new-Systemia release cutover.

### Recovery gate correction after owner-host restart (November 30 PST)

The 275-file cold snapshot and isolated file restoration **passed** on NextGen, but the first immediate `--observe-only` NodeSeed check after restarting the unchanged old organism returned `degraded` even as systemd was `active/running`. A later independent NodeSeed direct HTTP check returned 200 and `ok=true`; the exact original release and MainPID were stable. This is consistent with a startup readiness gap, but does **not** independently prove the cause.

For future **owner-only** quiesced rehearsals, `becoming-nextgen-cold-rehearsal.sh` now invokes `becoming-nextgen-original-readiness.py` from its EXIT cleanup after rearming the *original* systemd service and health timer. The helper performs bounded (75-second default) read-only direct NodeSeed HTTP probes, requires a **post-restart** seed receipt timestamp, the expected original release, a strict loopback endpoint, and matching NodeSeed identity and runtime. If NodeSeed does not become ready, recovery exits nonzero with `CRITICAL=ORIGINAL_RUNTIME_READINESS_NOT_VERIFIED`, even if the service is active. The helper neither writes the owner-private state nor asks the existing health watcher to restart any process. Synthetic unit tests cover healthy, unhealthy, stale, non-loopback, mismatched release/identity and symlink rejection; the service restart simulation checks success and failure in the recovery trap. **No new timer or duplicate scheduler.**

**Separate truth boundary:** Later owner live-read checks confirmed NodeSeed, KAIDANCE and Fabric healthy, but Core's `portfolio-sentinel` cycle returned exit 1 because its matching report contained nine failed GitHub workflow findings and one generated Playwright CLI path. The one path is fixed in draft PR #2700, but nine real external/production release gates remain. Core portfolio policy may still report `failed_count=1`; a healthy NodeSeed and passing recovery script do **not** mean all Systemia Core portfolio policy blockers were resolved. Track that at #2699. Do not suppress real fail-closed behavior or start Becoming production admission.

## Actual local-organism → Yard → Systemia Core admission

**New current-mainline successor integration, source-only:** registered Worlds review code alone is insufficient. The existing Core supervisor deliberately skips `kaidance-worlds-saban-review` until its required `SYSTEMIA_KAIDANCE_SABAN_WORLD_REVIEW_OUT_DIR` binding is supplied from owner-approved Core environment. The earlier PR #2688 could stage source and prove tests, but did **not** include the missing owner-to-Core admission path.

The successor now uses `systemia/compute/becoming-worlds-resident-admission.mjs`, plus exact controlled bindings in `local-organism.mjs` and `runtime-node.mjs`. Only when the installed existing **user systemd service** is explicitly configured for all three values does the current **one existing** Core supervisor admit its already registered Worlds/Saban 300-second cycle:

```text
SYSTEMIA_BECOMING_CONTINUITY_ENABLED=true
SYSTEMIA_BECOMING_STAGE_SOURCE_DIR=/home/coach/.local/share/evercraft/storage/engineering/becoming-worlds-pinned-81f67a1e50d0
SYSTEMIA_BECOMING_STAGE_COMMIT=81f67a1e50d0cf7246b02d1207dc665b9adab865
```

These are configuration **values**, not a command to run or permission to restart services. With the flag absent, no Becoming source binding, work or scheduler is authorized. The admitted Core derives its own Worlds review output directory from the existing owner-private workspace and adds Becoming as an **optional** Collider source; it never accepts a caller-selected output path. A missing/wrong-commit/stale/redirected source stage is held. The actual review child checks Git source HEAD and clean stage again before testing.

**Production status remains HOLD:** the NextGen installed runtime is the old release `12a70de4...`, which does not have this admission code. The user has staged source and tests only, and no continuous feature development has been established. Before rollout, preserve private state and have a full-system atomic release/rollback plan that accounts for the substantial mainline changes. Do not copy partial modules into PID 320's live checkout.

## NextGen owner-controlled procedure (no duplicate service)

1. **Inspect the current live organism first** and make sure `kaidance-worlds-saban-review` already exists in the installed supervisor config and is admitted in the existing Systemia Core. A repository entry does **not** prove this is active on NextGen.
2. Once this PR's staging script is available in a verified current-main or separately staged engineering checkout, run it on **NextGen as the non-root owner**:

   ```bash
   bash systemia/organism/becoming-worlds-nextgen-stage.sh
   ```

   It emits `NEXTGEN_BECOMING_STAGING=PASS`, `SOURCE_STAGE=...`, `SOURCE_QA=PASS`, `LIVE_ORGANISM_MODIFIED=FALSE`, and `NEW_SCHEDULERS=0` only after passing all source checks. If the draft head moves, it holds until an explicitly reviewed pin is updated.

3. After the updated **mainline-compatible** Systemia runtime has been reviewed, integrated and deployed with rollback protections, configure the **existing** Worlds/Saban resident only:

   ```bash
   SYSTEMIA_BECOMING_CONTINUITY_ENABLED=true
   SYSTEMIA_BECOMING_STAGE_SOURCE_DIR="$HOME/.local/share/evercraft/storage/engineering/becoming-worlds-pinned-81f67a1e50d0"
   SYSTEMIA_BECOMING_STAGE_COMMIT="81f67a1e50d0cf7246b02d1207dc665b9adab865"
   ```

   These are **configuration values**, not a command that activates a service. The existing resident environment must actually inherit them through its reviewed owner-controlled configuration. Do not create a new systemd service or cron entry.

4. Verify at least **two separate real NextGen 300-second resident receipts** from the *same* existing service before saying it is continuously active:

   ```text
   <private-organism-state>/kaidance-worlds-saban-review/latest.json
   <private-organism-state>/kaidance-becoming-worlds-continuity/state.json
   <private-organism-state>/kaidance-becoming-worlds-continuity/latest.json
   <private-organism-state>/kaidance-becoming-worlds-continuity/queue.json
   <private-organism-state>/kaidance-becoming-worlds-continuity/mission-snapshot.json
   ```

   Check `proof_key` rotates on successful ticks, source pin matches, status is `proof_passed`, and no new scheduler exists. An unconfigured or failed parent Saban Worlds goal **holds** the Becoming child.

## What each actual tick accomplishes

A tick performs one bounded source proof: lifetime ownership → walkable geometry → interior experience → private data/backup behavior. A changed source fingerprint creates a new review identity. Receipt data and a single proposed improvement remain owner-private for Systemia review.

**It does not automatically edit code, generate new art, run the local Qwen model, create PRs, merge, deploy, or guarantee five-minute source improvement.** Those require a separately admitted branch-only development worker with budget, path allowlist, isolated worktree, positive tests, rollback, GitHub proof and founder review. On an unchanged source, the real achievement is repeated verified QA and tracked next actions, **not fabricated feature progress**.

## Product safety, capacity and activation gates

- Existing company revenue and FindMyPart P0 capacity take priority over Becoming creative polish.
- Enforce one bounded proof per 300-second tick with ≤30-second subprocess timeout and no model inference in the current phase. The reviewed source tests are intended to be offline and receive no provider credentials; however, OS-level network isolation is **not yet proven** and must be enforced before approving any untrusted source or autonomous writer.
- No routine shared source mutation and no automated direct writes to `main`, the live NextGen checkout or the existing World Engine assets.
- The pinned source must be a clean Git checkout of the exact founder-reviewed SHA; any mismatch is a hold, not an auto-pull.
- Output must be a protected, absolute owner-private path with `0700` directory and `0600` receipt files. Never send sobriety check-ins, health data, private JSON backups or live user state to the heartbeat or Saban review.
- Actual live admission remains blocked until the installed NextGen release is reconciled with the current source/PR changes, and the existing Systemia service is verified healthy.
- No guaranteed recurring code improvements are possible without an authorized, instrumented branch-only development worker. This proposal provides the first safe, measurable five-minute substrate, not a pretend autonomous coder.

## November 30 field evidence and mainline reconciliation

The owner staged the Becoming source on NextGen (31/31 source tests) and a separate prior Systemia integration candidate (12/12 integration tests). The live organism remained healthy (PID 320) on old release 12a70de4, with no Worlds/Saban service, no Becoming admission, and no file/service mutation. The prior candidate was forked before PR #2685 brought the verified company-heartbeat admission changes into main. This successor retains the merged current mainline changes and adds only scoped Becoming continuity. Old integration draft PR #2688 is superseded after this successor passes validation. No live NextGen service upgrade has yet taken place. The user's source staging remains read-only and unchanged.
