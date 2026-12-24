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


## December 2 source-bound engineering review advancement

The existing 300-second Kaidance GitHub cycle now also has a **bounded read-only source reviewer**, not a separate schedule:

- Fixed allowlist: \`public/worlds/world-radio-core.mjs\`, \`public/worlds/world-radio.mjs\`, \`tests/world-radio.test.mjs\`, and \`scripts/probe-worlds-radio-public.mjs\`.
- Each GET pins the exact current Radio PR head SHA; GitHub Content API path, blob type, base64 length and Git blob SHA-1 are checked before interpreting file text. Source code is never evaluated or executed by this reviewer.
- The reviewer inspects source-shape evidence for HTTPS-only station URL policy, rejection of local/IP destinations, cookie/referrer-free directory GETs, click-to-play, existing regression tests and the separate owned-asset probe.
- It explicitly **cannot verify** the final URL following a broadcaster redirect, DNS rebinding or resolved private IP, audio heard from a physical device, broadcaster rights, or live public deployment. All remain held.
- The private \`source-review.json\` caches the immutable reviewed head and SHA-256 receipt for subsequent cycles. A new head forces one new bounded review; a failed/missing blob produces \`source_read_or_integrity_hold\` and a reconciliation action in Systemia, not a false green.
- \`review_complete_release_held\` means the bounded source-shape check is finished; **it does not mean stream safety or release acceptance is complete**.
- The next work remains \`world-radio:stream-redirect-dns-security-review\`; a real Saban code-writing worker, reviewable patch, and release gates still require independent admission and authority. Nothing in this feature submits or modifies a PR, invokes a model to edit code, changes DNS, records broadcast content, sends messages or spends money.
- The existing five-minute workflow calls the same radio observer with \`--review-source\`; the required four-source review is triggered only for current-head green CI. Cache loss may repeat a harmless read-only review. GitHub scheduled runs are best-effort and owner-resident live activation still needs separately observed receipts.

Unit and company integration proof:
\`\`\`sh
node --test tests/kaidance-world-radio-source-review.test.mjs tests/kaidance-world-radio-source-review-integration.test.mjs
\`\`\`


## December 7: bounded code-candidate generator inside the existing heartbeat

Systemia now has a deterministic **candidate authoring** step attached to the already-pinned World Radio source review. When current-head CI is green and the exact GitHub blobs match, `kaidance-world-radio-patch-candidate.mjs` recognizes one source-level weakness: untrusted Radio Browser vote counts can contain non-finite, negative, fractional, or unbounded values, upsetting station ranking.

The module creates a two-file proposed change **in memory only**, to `public/worlds/world-radio-core.mjs` and `tests/world-radio.test.mjs`. It records old and proposed SHA-256 hashes, a stable repair ID, exact-head identity, and the proposed regression, but does not write the candidate into the repository or run draft-branch code inside an unrestricted host process. Every cycle with the same head reuses the private source-review receipt and stable candidate digest.

The existing Kaidance company queue receives `review_radio_vote_patch_candidate_for_sandbox_proof` when a candidate can be proposed. A valid source where the defect has already been fixed returns `no_change_required`; source drift or missing verified blobs produces an explicit hold. The unchanged action for unresolved redirect/DNS safety remains separate and is **not** declared solved by this vote-count improvement.

**Acceptance still pending:** a separately admitted Saban owner-worker with actual OS-enforced network/file isolation, red/green tests on the exact candidate, signed authorization to create a draft branch, post-write provider readback, and human review. The receipt explicitly records `red_green_proof_executed=false`, `worker_dispatched=false`, `code_write_authorized=false`, `pr_created=false`, and `release_authorized=false`. No model inference, paid API requests, new scheduler, broadcast playback, GitHub writes, or deployment is introduced.

This is deterministic, pre-reviewed **patch proposal generation**, not an unrestricted AI programmer or proof of an autonomous code merge.
