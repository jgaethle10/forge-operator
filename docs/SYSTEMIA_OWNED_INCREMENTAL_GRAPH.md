> **December 7, 2026 source reconciliation:** ported as first-party review-only code intelligence from prior draft #2757 onto current `main`. This is not installed or activated on NextGen. The code-intelligence branch deliberately leaves Core, Kaidance, One Body, Capability Mesh and resident MCP permissions unchanged. The design below includes historical prototype instructions and should not be interpreted as current deployment authority.\n\n> Reconciled on current main (Dec 4, 2026): manually-invoked, public-five-file pilot only. No private-source indexing, new timers, or production admission. Original design references stacked PR #2750.\n\n# Evercraft-owned Incremental Graph | Public-Fixture Proof Gate

**Status:** isolated first-party engineering prototype; manual one-shot only. This does not deploy, watch source in the background, send MCP requests, run applications, alter Saban authority, or install another heartbeat.

Canonical ownership mission: #2694. Existing first-party source scanner/query/reconciler/impact planner: draft #2693. Graphtia remains a benchmark, not a required library.

## Capability added

`tools/systemia_architecture_incremental.py` extends the **existing Systemia Architecture Intelligence scanner**. Given the original pinned five-file public Graphtia fixture, it:

- hashes only the five explicitly allowlisted source files;
- rescans only new/modified files with the same existing static scanner routines;
- reuses unchanged file-level node/edge/coverage records;
- recognizes missing files as deletions, and their return as additions;
- rebuilds the aggregate static graph and scanner-compatible source revision;
- persists immutable historical graph snapshots in **Evercraft-owned SQLite** outside the indexed source directory;
- provides an explicit history listing and read-only export of a chosen revision;
- emits the same graph shape consumed by `systemia/code-intelligence/owned-impact-cli.mjs` and the unmounted Saban advisory adapter.

This is **selective static re-indexing on invocation**, not yet automatic OS file watching. The application code is never executed, and no new scheduler is created. Revision history persists in SQLite, not in Graphtia.

## Exact scope and safety

The tool recognizes only `GRAPHTIA-PILOT-NOTES.txt` containing the pinned source commit `19e22bf941df9ed4dec9527409bb391f2e975d76` and `SHA256SUMS.txt` listing exactly the original five public fixture paths. The manifest is used to define scope and original provenance; its original SHA values are not compared against changed files, since modification detection is the test. Treat these two local files as scope markers, **not cryptographic attestation of the local workspace**.

Only regular, UTF-8, size-bounded, allowlisted files may be read. Symlinked source files and a cache/export path inside the fixture are refused. Cache and history may contain source excerpts, so this pilot must not ingest private repositories or customer data. Do not move the tool's scope checks to a live Systemia worktree without a separate threat model, privacy/tenant design and explicit founder approval.

A successful scan proves only declared, partially parsed imports and related static source evidence. It does **not** prove running-process state, test success, completeness of inferred effects, or actual code execution. `source_revision` is a deterministic content fingerprint, not a signed Git release.

## NextGen review command

Run only from a reviewed checkout of the **incremental graph PR**, not from the five-file fixture itself:

```bash
FIXTURE="/mnt/c/Users/coach/AppData/Local/Evercraft/Engineering/GraphtiaPilot/evercraft-public-heartbeat.OeFou1oA"
STATE="$HOME/.local/state/evercraft-owned-code-intel"
mkdir -p "$STATE"
chmod 700 "$STATE"

python3 -m unittest discover -s tests -p 'test_systemia_architecture_*.py' -v

python3 tools/systemia_architecture_incremental.py \
  --root "$FIXTURE" \
  --db "$STATE/public-fixture.sqlite3" \
  --export "$STATE/public-topology.json"

node systemia/code-intelligence/owned-impact-cli.mjs \
  --topology "$STATE/public-topology.json" \
  --changed systemia/organism/kaidance-company-heartbeat.mjs

python3 tools/systemia_architecture_incremental.py \
  --root "$FIXTURE" \
  --db "$STATE/public-fixture.sqlite3" \
  --history
```

On a first invocation, `rescanned` should list five files and `state=UPDATED`. On an unchanged second invocation, `rescanned=[]`, `reused` should list all five, and no history revision should be appended.

After a **separate disposable one-line source change** (not done by this tool), the next invocation must rescan exactly one file, retain four unchanged files, and append one graph revision. After restoring, it must append another revision and recover the original source revision fingerprint. Deletion/readdition and failure-path coverage are exercised only on synthetic fixtures in unit tests, not on the founder's existing public fixture.

## Current evidence gates

- Unit tests: scanner-parity on synthetic five-file fixture; no-op reuse, one-file delta, add/remove, historical export, symlink fail-closed, mid-scan mutation rollback, destination boundary and pinned marker.
- GitHub Actions: extend the **existing** `architecture-intelligence.yml` unit-test job. No new scheduled task.
- NextGen: verify real five-file read-only cache and source-located impact output, then record official terminal receipt. Do not assume CI means the founder's workstation has run the new code.
- Later: approved content-addressed persistence for expanded repositories, crash-consistent partial updates, signed scope admission, background orchestration through **existing** Kaidance workflow, private-data governance, code symbol parsing and owned visual UI. No Graphtia reverse-engineering.

All downstream decisions remain **REVIEW_ONLY or HOLD** until separate authority is supplied through Systemia.
