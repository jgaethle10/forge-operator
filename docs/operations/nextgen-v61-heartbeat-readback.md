# NextGen V6.1 heartbeat readback, before owned code-intelligence admission

**State:** isolated read-only proof candidate; no resident installation, no production heartbeat change, no scheduler, no MCP access. Tracking: Systemia ownership issue #2694; owned impact PR #2693; incremental graph PR #2750.

## Source-grounded runtime layout

The owner's observed `evercraft-local-organism.service` (PID 274224 at the Dec 4 audit) has process working directory
`~/.local/share/evercraft/releases/forge-operator/0da5355a4cd918221b561bb30a8ac59973f4aad3`.
Its local checkout `~/.local/share/evercraft/forge-operator` remains at `12a70de4`. Those are distinct.
The worker, Fabric, Demand, AIW, and Internal Ops services have independent systemd units.
`evercraft-fabric-nextgen.service` and `evercraft-fabric-nextgen-preview.service` are the actual Fabric names.

In the **pinned active V6.1 source**:
- `systemia/compute/local-organism.mjs` chooses `~/.local/state/evercraft/organism` if the owner did not override `--root`.
- It sets `compute/services/systemia-core` as the Core state directory.
- `systemia/compute/runtime-node.mjs` writes Core supervisor health/receipts into `supervisor/` and company `latest.json` / `state.json` into `workspace/kaidance-company-heartbeat/`.
- `systemia/core/resident-supervisor.mjs` uses `sha256(JSON.stringify(body))` for unkeyed local receipt hashes.
- `systemia/organism/kaidance-owned-readback.mjs` already performs a more comprehensive four-surface private state proof (includes Worlds goal and publisher acknowledgment). Reuse it for complete Worlds acceptance; this new narrower inspector does not replace it.

## This preflight's evidence boundary

`systemia/organism/nextgen-heartbeat-readback.mjs` reads only **the default private state layout** described above. CLI accepts no arbitrary paths or options; its exported function supports synthetic test roots. It checks owner-private non-symlink files, bounded JSON and ledger tail, valid local receipt hashes, fresh supervisor health/deployment binding, two separated successful completed cycles, exact latest company heartbeat state and five-minute tick consistency.

Output is restricted to statuses, reasons, timestamps and counts. No raw private file contents, environment variables, tokens, customer records or NodeSeed keys are emitted. If the owner configured a nondefault organism root, the result is a **HOLD**, not evidence the service is stopped.

Its two independent views are:
- `COMPANY_HEARTBEAT_VERIFIED` if recent receipt, supervisor and company latest/state checks all pass. This is **local private evidence** only, not independently authenticated remote or process-at-launch proof.
- `worlds_review_cycle_state`: recent successful **supervised cycle** evidence, or `OPTIONAL_NOT_ADMITTED` only when the supervisor reports disabled/unconfigured with zero runs and a verified recent `cycle.disabled` receipt, or `HOLD_SEPARATE_GATE` for other unavailable evidence. Optional non-admission never counts as a successful Saban run. Both non-success states retain a separate review gate. This is **not** proof Saban completed a particular task, published, or delivered anything. Use the existing owned-resident readback for deeper Worlds/publisher proof.

The inspector does not run tests from the existing release; it does not execute scanned source, change systemd, restart anything, alter paths, create a database, or attach Saban/graph to Kaidance. The receipt hashes are **unkeyed** and must never be called device identity signatures. Live deployment SHA attestation, scheduler uniqueness, and signed downstream work receipts remain separate gates.

## Safe NextGen invocation (after this PR passes review)

Run only from a pinned, reviewed scratch checkout of this PR, **not** by updating the running organism or checking out a new source tree over it:

```bash
node systemia/organism/nextgen-heartbeat-readback.mjs
```

Output `state=HOLD` is expected when the default state path is wrong, configured heartbeat is disabled, receipts are older than 15 minutes, files have unsafe permissions, or evidence cannot be reconciled. Do not change permissions or restart services to force a green result. Review owner-private configuration out of band to locate an explicitly configured state root if necessary.

## Validation

```bash
node --test tests/nextgen-heartbeat-readback.test.mjs
```

Nine synthetic tests exercise valid supervisor and company receipt evidence, missing ledger, stale evidence, company tick mismatch, tampering, symlinks and a separate Worlds-only HOLD. The existing architecture-intelligence CI validates this contract as a source-level test; it cannot read the owner's NextGen private state.

**Promotion gate:** after owner-host verified heartbeat and separate source release readback, reconcile owned code-intelligence PRs #2693 and #2750 against current main/active V6.1 without losing FindMyPart P0, NodeSeed identity, private R&D, existing Core clock or commercial services. No automatic activation.
