# NextGen Legacy Public-Demand Research Continuity Audit

**Purpose:** Determine whether the already-running Systemia `kaidance-public-demand-documents` service has unprocessed owner-private inbox jobs, retained review receipts or unresolved document holds, **without restarting it or recovering its removed executable**.

## Verified historical evidence

Founder NextGen WSL2 readback on November 30, 2026:
- Installed local organism source `12a70de4a149a33ab67169fa4fec2c3f80f87067`; nested supervisor healthy.
- The existing 300-second `kaidance-public-demand-documents` cycle was `idle` between invocations, with `run_count=371`, last exit code `0`, and most recent recorded completion `2026-12-01T01:31:54.680Z`.
- This is a **count of supervisor runs, not 371 completed documents, buyers, or sales**.
- The old service's source at that installed SHA reads an owner-private `document-inbox.json`, parent capture receipts, per-document cycle receipts and optional source-refresh receipts. Its old source had explicit deny-by-default outreach and payment flags.
- Current mainline does **not** contain the original `systemia/revenue-desk/public-demand-document-cycle.mjs`. Its removal is a **production migration hold**, tracked in issue #2690. The unified Flight Sentinel source review is draft PR #2689 and must not be blindly installed.

## December 5 owner-host readback correction

The verified owner-host command at the previously pinned SHA `acec79a22df2a102d3083d3eacb75e89ad83cfbb` returned `HOLD_OWNER_INSTALL_ROOT_UNRECOGNIZED` before any private inbox was opened. **That is a strict identity-check rejection, not evidence of absent or corrupted research data.** A past owner readback had shown the expected installed working directory, but the exact formatting/reason for this mismatch is not yet established.

The hardened audit now authenticates the actual live owner process with the kernel's `/proc/<MainPID>/cwd`, its entrypoint and installed Git revision **`12a70de4a149a33ab67169fa4fec2c3f80f87067`** rather than trusting exact text equality of the `systemctl` WorkingDirectory property. It still fails closed if any of those identities disagree. Command-line values and private environment data are never printed. A normal 0644 public source registry is now read with separate trusted-source rules; private health, inbox and receipts still require owner-only permissions. The legacy inbox guard now permits up to 20 indices, matching the installed old planner's schema, with per-job source checks.

The small PR's CI and isolated tests validate code safety, **not** the actual NextGen backlog. The live organism has not been modified or restarted. Stop if the next SHA-pinned probe returns a new HOLD; do not bypass the check or browse private paths manually.

## December 5 follow-up: mutable process working directory is not a release identity

The owner ran the previous pinned inspector at `8e66d68a24e2b47d966a4b49bef7c4093b12309d`; it stopped with `HOLD_OWNER_PROCESS_CWD_UNVERIFIED` without disclosing private data, writing files or making a network request. This means the live process's kernel-resolved working directory did not match the checkout path the inspector expected. **It does not establish that the document workspace is missing or damaged.**

A running application can change its current working directory. That property is not an immutable service identity. The corrected inspector now relies on four existing authority boundaries instead: loaded and active user service's **systemd MainPID**, the exact absolute `node <installed>/systemia/compute/local-organism.mjs` entrypoint at `/proc/<MainPID>/cmdline`, the previously verified installed source SHA `12a70de4a149a33ab67169fa4fec2c3f80f87067`, and the nested Systemia resident service registry/health. It does **not** bypass the private owner-directory and receipt provenance gates.

The exact matching Node entrypoint must be `argv[1]`, not an arbitrary later argument. An unexpected PID, entrypoint, release revision, absent nested supervisor or missing private records still fails closed. The next owner-local inspection is required to establish the actual queue counts. No service restarts or new timers.

## December 5: first real document backlog readback

A founder-executed, SHA-pinned explicit-root readback using `887674cba86cdc8c7e398f1ac522e05abbbffe2e` **successfully reached** NextGen's retained owner-private research files and reported:

- `inbox_capture_entries=6` and `planned_jobs=20`.
- `pending_jobs=0`, which means **all 20 job keys have cycle receipt filenames**, not that all 20 documents were successfully researched.
- `recorded_receipts=1` and `held_receipts=1` under the inspector's original *strict current inbox SHA* check.
- `invalid_receipt_bindings=19` from that first strict inspection.
- `source_refresh_receipt_count=30`, a count of retained refresh filenames, **not** 30 successful or fresh source updates.
- `owner_review_required=true`, `legacy_service_retirement_authorized=false`, `real_revenue_verified=false`, and no private disclosure, file writes, or network use.

**Important code-contract correction:** The installed historical `public-demand-document-cycle.mjs` creates each cycle receipt with `inbox_sha256=SHA256(manifestRaw)` at **that run's time**. It later decides which jobs are pending by checking for an existing receipt file with the **stable document job key**. When the inbox is expanded or reformatted, prior receipts remain valid for that job key yet may have an older inbox fingerprint. Therefore `19` mismatches under the original check **do not establish 19 corrupted documents or missing work**.

The corrected audit now distinguishes stable-field provenance failures (`invalid_receipt_bindings`) from receipts that match their stable job identity and safety flags but refer to an **unverified historical inbox SHA** (`historical_inbox_lineage_unverified_receipts`). It also reports the number of distinct historical inbox fingerprint values **without printing the hashes**, historical hold/review counts, and count of existing receipt files. These are inspection classifications only. **They do not authenticate old inbox bytes, certify historical receipts, or infer new customers or revenue.** Explicit review and the NextGen release HOLD remain mandatory.

## December 5: historical receipt lineage resolved to bounded classifications

The second founder NextGen explicit-root readback at pinned source `e0944c7b8b4c1eba9668dfcb44b20acc785ca79f` reported 6 capture entries, 20 planned document job keys, **20 existing receipt files and 0 missing receipt filenames**. Exactly **one** current-inbox receipt satisfied strict current-manifest binding and has an unresolved HOLD. **Nineteen** older receipts matched their stable job key/parent/safety flags but reference **six distinct historical inbox fingerprints**, whose original manifest bytes remain unverified. Within those 19, **18 have a historical hold state** and **one carries a historical human-review state**. **Zero** receipts failed the stable identity/safety checks in that readback. These classifications are neither confirmed completed research nor verified customers, sales or permission to contact anyone.

There are 30 source-refresh receipt filenames. No freshness or content validity was established. The installed 300-second document service must remain protected until explicit reviewed migration and independent R&D admission evidence. **No files were mutated, no private content or paths disclosed, and no network calls made.**

A further source-only enhancement aggregates historical and current document-cycle HOLD stages into five hard-coded categories (`acquisition`, `extraction`, `review`, `triage`, `unknown`) without outputting raw private error reasons, document paths or source URLs. Stage information may reveal a systematic missing dependency but does not certify the earlier inbox, PDF extraction, triage outcomes, commercial opportunities or a successful migration. The historical counts remain labelled *unverified*. Preserve original receipt bytes and avoid retrying held documents merely because receipt files exist.

## Recovery policy: presence is not progress

The owner-host evidence shows the underlying liveness problem: the installed `public-demand-document-cycle.mjs` computes pending work solely from **absence of a receipt filename**. Its 20 current plan keys have 20 receipt files, so the timer can be `idle` even while **19 receipts carry held states** (one current, 18 with unverified older inbox provenance). The one other historical receipt carries `commercial_review_required`, **not** a validated buyer or outreach permission. This issue is tracked in #2791.

A separate, pure, **read-only** `systemia/organism/public-demand-recovery-policy.mjs` now turns the existing aggregate audit into an explicit safety decision. It checks that all aggregate totals reconcile, including current versus historically unverified hold stages, and fails closed on inconsistent counts or any asserted write, outreach, revenue or deployment authority. The embedded `recovery_policy` summary distinguishes `receipt_files_present` from `document_work_completion_verified` (always false), and identifies **held jobs, unverified historical jobs and possible owner review work**.

The default outcome is `OWNER_REVIEW_HOLD`. Automatic retry, external document downloads, source refresh, outreach, payments, new timers, production deployment and legacy service retirement all remain **unauthorized**. Successful receipt-file inventory cannot certify work completion, date freshness, commercial relevance or safe migration. The policy never emits source URLs, private paths, free-text error reasons or document contents. Test fixtures replicate the founder's actual 20-receipt aggregate readback without incorporating private records.

**What the owner must resolve before any repair:** which hold stages share a recoverable dependency, whether an older manifest can be independently authenticated, and whether the single historical human-review item is currently relevant. Retained original receipts are immutable evidence; any future attempt at research recovery requires a separate owner-authorized workflow that does not overwrite them.

## Private, read-only inspector

The module `systemia/organism/legacy-public-demand-readonly.mjs` is a new, non-executing audit in this current-mainline PR. It is **NOT** the historical document-cycle implementation and never imports it. It reads only the exact old inbox/capture/receipt structure and performs zero remote requests, new document acquisition, outreach, payments, publication, scheduler operations or writes.

After checking out the **exact reviewed SHA** of this PR into a private, isolated NextGen engineering directory, use:

```bash
node systemia/organism/legacy-public-demand-readonly.mjs --owner-runtime
```

**Correction after founder NextGen readback (December 5, 2026):** the first owner-runtime probe returned `HOLD_PRIVATE_OWNER_BINDINGS_UNAVAILABLE`, with no disclosure or mutation. Inspection of the exact installed `12a70de4` Compute code showed why: the two public-demand path bindings are constructed inside the **nested Systemia Core supervisor's in-process `serviceEnv`**, and are not exported to the parent organism process environment. The new owner-runtime mode reads only the existing user unit's `LoadState`, `ActiveState`, `MainPID` and `WorkingDirectory`, validates the installed historical service registry and the nested supervisor's bounded health record, and only then derives the **fixed admitted private workspace path** specified by the installed source (`compute/services/systemia-core/workspace/public-demand-research`). It never reads a process environment, prints private paths/contents, searches for alternate roots, or executes the historical document cycle. Unknown installations, missing admission, invalid supervisor health, and unsafe private files produce a HOLD. An owner can still use `--root` explicitly if authorized.

Alternatively, a trusted owner can run:

```bash
node systemia/organism/legacy-public-demand-readonly.mjs --root /absolute/owner-private/public-demand-research-root
```

The default expected manifest is `<root>/document-inbox.json`. The inspector is limited to owner-only private directories and owner-only files, verifies capture hashes and existing document-cycle receipt bindings, counts only known source-refresh receipt filenames, and emits bounded counters and HOLD states. It never prints the private paths.

### What the counters mean

- `planned_jobs`: Number of unique document plans derived from currently recorded parent captures.
- `pending_jobs`: Plans without a matching cycle receipt file.
- `recorded_receipts`: Cycle receipts with verified binding to the current inbox/capture/job.
- `held_receipts`: Recorded outcomes whose state begins `hold_`.
- `human_review_receipts`: Documents labeled `commercial_review_required`. This is **not** a qualified customer, sale or authorized outreach.
- `invalid_receipt_bindings`: Existing receipt files that do not match the current inbox/parent provenance.
- `source_refresh_receipt_count`: Existing source-refresh receipt filenames; neither current public-source freshness nor successful refresh is established.

Every successful audit still returns a **migration HOLD**. An empty pending queue is insufficient for retirement because optional source refresh, private owner missions, and dependent workers need independent review. Actual owner-authorized replacement, historical receipt preservation and one responsible Systemia heartbeat must be verified before promotion.

### Operator safety boundaries

The operator runs this only from a pinned, reviewed commit of the source. Do not paste private inbox JSON, source URLs, private environment variables, receipt bodies or tokens into chat or GitHub. A small bounded counter/status output is sufficient for further review.

The companion tests `tests/legacy-public-demand-readonly.test.mjs` exercise synthetic pending/complete/held/invalid/symlink/URL-scope fixtures and nested Systemia supervisor admission verification. CI is pull-request-only and **does not schedule any NextGen work**.

**Current status:** source-level review only. This does not deploy or upgrade the organism, does not restore the historical cycle, does not merge Flight Sentinel PR #2689, and does not grant a new Systemia mission.
