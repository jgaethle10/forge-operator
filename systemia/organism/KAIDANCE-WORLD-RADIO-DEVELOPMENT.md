# Systemia / Kaidance: continuous World Radio engineering mission

## Objective
Make **World Radio software advancement part of Systemia**, instead of requiring the founder to say "push" for every check or follow-up. This lane is additive to the existing five-minute Kaidance company heartbeat, **not** a second scheduler or a new public service.

- Mission key: `evercraft-worlds-live-radio-development`
- Goal key: `world-radio-continuous-improvement`
- Source: pinned read-only observation of `jgaethle10/forge-operator` draft PR **#1846** and its **exact-head** GitHub Actions runs.
- Registry: `registry/kaidance-world-radio-development.v1.json`
- Adapter: `systemia/organism/kaidance-world-radio-development.mjs`
- Existing cycle: `.github/workflows/kaidance-frontier-field.yml` (GitHub `*/5`, best effort, not guaranteed every 300 seconds).
- Existing authority and UI: `kaidance-company-heartbeat-runner.mjs`, Systemia company `queue.json`, `kaidance-next-action.mjs`, mission-fabric snapshot in `kaidance-frontier-cycle.mjs`.
- Private/CI receipt: `artifacts/kaidance-world-radio-development/latest.json`, `mission-snapshot.json`, and cacheable `state.json`.

## Actual behavior after reviewed merge
At each existing heartbeat, with a read-only GitHub Actions token:
1. Fetch only the fixed GitHub PR and up to 100 action runs. Check exact repository, PR #, draft status, head branch, base branch and **current head SHA**. CI from an older head never counts as passed.
2. Distinguish `ci_pending`, `ci_failed`, `ci_green_development_queued`, `merged_release_held` and `held_source`. A failed/missing API read is HELD, not green.
3. Fingerprint the **decision**, not the tick's timestamp, so unchanged work is not repeatedly called new progress. The prior decision state is cached by the existing heartbeat workflow; cache loss can cause a first-seen replay and is not durable exactly-once delivery.
4. Admit a **non-dispatched Systemia review candidate** with stable `mission_key`, `goal_key`, `dedupe_key` and `work_key`, and nominate it in the existing next-action system. If CI is green, the next bounded technical review is station redirect/DNS safety; that work's acceptance and budget still require Systemia/Saban approval.
5. Publish its read-only mission snapshot alongside the company's existing Kaidance sources. No separate timer, prompt, independent swarm, branch writer, or automatic PR publisher is installed.

## Honest boundary
This connects **continuous observation and automatic next-action nomination**, not a permissionless AI code generator. The existing Saban/Mossmere read-only source-review and deterministic patch-candidate capabilities do not grant general-purpose PR #1846 code writes. An authenticated resident development worker with a bounded lease, stable source hash, scratch workspace, exact tests, signed review authorization and independently verified receipts is still needed for **automatic code editing and opening reviewable branches**. No code changes, production deployments, station contacts, external messages, spending, auto-merges, or releases happen in this lane.

The following remain **release-blocking regardless of CI**: actual owned HTTPS route and deployment receipt; physically audible iPhone Safari proof; broadcaster/metadata rights and privacy review; independently verified live Systemia operational admission. The source artifact is never a license or a phone test.

## Verify
```sh
node --test tests/kaidance-world-radio-development.test.mjs tests/kaidance-world-radio-heartbeat-integration.test.mjs
node systemia/organism/kaidance-world-radio-development.mjs --out artifacts/kaidance-world-radio-development
```

The second command, without a GitHub token, deliberately produces `held_source`. On the feature branch, CI validates only the integration; no scheduled mainline execution has occurred until a reviewed merge and an actual new main heartbeat receipt.
