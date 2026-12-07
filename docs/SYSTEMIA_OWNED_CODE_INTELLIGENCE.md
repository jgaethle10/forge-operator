> **December 7, 2026 source reconciliation:** ported as first-party review-only code intelligence from prior draft #2757 onto current `main`. This is not installed or activated on NextGen. The code-intelligence branch deliberately leaves Core, Kaidance, One Body, Capability Mesh and resident MCP permissions unchanged. The design below includes historical prototype instructions and should not be interpreted as current deployment authority.\n\n> Reconciled on current main (Dec 4, 2026): standalone review-only source intelligence, not attached to live Saban/Core. Original design references PR #2693; this copy is the owned-main reconciliation candidate.\n\n# Systemia Code Intelligence: Owned Stack Roadmap
Status: **first-party impact-advisory prototype**, review-only. This is not a production deployment or an active Saban tool binding.

## The ownership decision

Evercraft will own the code-intelligence plane: evidence schema, source index, graph persistence, querying, revision controls, Saban/Systemia interfaces, audit trail, and visual presentation. Graphtia Explorer 0.1.101, installed on NextGen, remains an **optional external comparison and research instrument**; it is not a runtime requirement, source of truth, or foundation to reverse engineer. Do not clone or copy its proprietary implementation.

**Reuse what already exists**. The canonical foundation is `tools/systemia_architecture_scan.py` (Python AST + conservative JS/TS literal imports), `tools/systemia_architecture_reconcile.py` (declared / observed / receipted), `tools/systemia_architecture_health.py`, `tools/systemia_architecture_query.py`, and existing architecture CI. We are extending this owned architecture rather than creating a second scanner or scheduler.

## What this PR actually adds

- `systemia/code-intelligence/owned-impact.mjs`: deterministic reverse-import discovery over an **already supplied** Systemia static topology snapshot. It maps changed files to direct/indirect importer candidates and test candidates, retaining every import location along each path. It resolves only unambiguous relative literal imports to already indexed files. Reports unresolved paths and bounds; no guess of completeness.
- `systemia/code-intelligence/owned-impact-cli.mjs`: local read-only CLI over one supplied JSON topology. No installation, network request, source execution, test invocation, or production changes.
- `systemia/saban/code-impact-advisor.mjs`: **unmounted** Saban adapter requiring the caller's expected snapshot revision to match the supplied topology; emits REVIEW_ONLY or HOLD. No new privileges.
- Existing `architecture-intelligence.yml` CI extended with two Node test suites (no new workflow or scheduler).

### Try on a disposable public source snapshot, not the live Systemia checkout

From a clean review checkout of this PR on NextGen, using the already registered **public-only** Graphtia fixture:

```bash
FIXTURE="/mnt/c/Users/coach/AppData/Local/Evercraft/Engineering/GraphtiaPilot/evercraft-public-heartbeat.OeFou1oA"
# Commands below are to be run in the clean PR checkout; scan only FIXTURE.
node --test systemia/code-intelligence/owned-impact.test.mjs systemia/saban/code-impact-advisor.test.mjs
python3 tools/systemia_architecture_scan.py --root "$FIXTURE" --out /tmp/evercraft-owned-code-graph.json
node systemia/code-intelligence/owned-impact-cli.mjs \
  --topology /tmp/evercraft-owned-code-graph.json \
  --changed systemia/organism/kaidance-company-heartbeat.mjs \
  --max-depth 3
```

The expected result is an `ADVISORY_PARTIAL_STATIC` report with a pinned `source_revision` and any source-located reverse-import dependents available in the five-file fixture. These are **test-selection candidates**, not completed test runs. The source scanner itself must be reviewed before expanding beyond the five-file copy.

### Evidence boundaries

- Scanner `source_revision` is a fingerprint of scanned files, **not** a signed Git commit or proof the live runtime loaded those files. Saban's exact revision comparison prevents mismatched snapshots but not untrusted-source spoofing.
- The JS/TS scanner is intentionally partial: no full call graph, no dynamic/bundler resolution, no type-specific inference; the owned impact planner does not relabel these as complete.
- Missing imports, unindexed files, truncation, unresolved ambiguities, and stale Graphtia revisions must be shown explicitly.
- No new code writer, deployment authority, Saban dispatch, webhook, timer, production reader, runtime probe or customer-data ingestion is created.
- No graph query can substitute for an existing CI proof, signed task receipt, or Systemia approval.

## Phased ownership work

**P0, underway: first-party evidence-backed impact.** Preserve source locators, exact scan revision, bounded reverse-dependency paths, fail-closed missing files, repeatable test candidates, and existing CI.

**P1: real language semantics.** Evaluate Tree-sitter (MIT) and separately vetted grammar licenses, plus compiler/LSP evidence where supported. Compare accuracy with Graphtia but do not copy its internal code, scrape proprietary caches, or infer a license to redistribute vendor output. Add resolved symbol calls and imports only when source-backed. Compare precision/recall on a curated public benchmark.

**P2: incremental graph and storage.** Own a content-hash change journal, snapshot/delta reconciliation, SQLite or an already owned datastore, and revision rollback. Prefer integration with the *existing* Systemia/Kaidance engineering cycle rather than a new five-minute scheduler. First demonstrate deterministic added/removed relations and crash recovery on disposable source.

**P3: Saban access, no execution.** Route an opt-in read-only query through the current Systemia/Fabric MCP security boundaries. Scope each request to an admitted snapshot, explicit repository, expected revision, bounded graph slice, and audit receipt. Deny private workspaces unless separately authorized. All results remain advisory; Saban writes/deploys only through its existing approvals.

**P4: Evercraft-owned visual studio.** Visualize typed nodes (files/symbols/services/workflows), typed directed edges, change previews, test candidates, and source evidence. Layer in runtime and receipted evidence as distinct views. Aim eventually for cross-repository/customer architecture visualization while enforcing tenant boundaries and licensing.

**P5: remove vendor critical-path dependence.** Prove the owned path can index, query, update, and visualize the same approved benchmark without Graphtia running. Graphtia may continue as a side-by-side comparator, never as an undocumented production dependency.

## Optional Graphtia evaluation (separate gate)

Graphtia documents a local stdio MCP server with read-only structural operations, project approval, exact project/revision metadata, coverage and truncation markers, plus one-hour project grants. The adapter is **not connected by this PR**. For a future controlled test, use the same five-file public fixture and a disposable MCP client with a unique identity. Approve only that workspace for one hour in Explorer, inspect exact responses, then revoke. Never install a global MCP config in Saban's resident environment or open a public Graphtia port.

Docs: https://graphtia.com/docs/integrations/universal-mcp and https://graphtia.com/docs/integrations/mcp-reference . First-party candidate parser: https://github.com/tree-sitter/tree-sitter (MIT). Each third-party component must receive an individual license/security review.

## Acceptance gates

1. Real NextGen Node tests and disposable-source scan pass.
2. Reviewed source evidence points to actual pinned source lines, with missing edges never silently counted as absent.
3. Impact queries deterministic and bounded across repeated identical scans.
4. Saban adapter **read-only**, revision pinned, no automatic dispatch.
5. Only after approval, separately review a one-hour local MCP pilot and/or owned Fabric read surface; record permissions and revocation.
6. No production promotion or broad repository ingestion without private-data access review and actual receipts.
