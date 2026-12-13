# Saban live signed-source readback | one-shot, fail closed

This command bridges the existing **Yard → authorized outbound broker → NodeSeed Ed25519 challenge → paged Remote Operator read → Saban SHA-256 verification**. It does not create a second scheduler, deploy code, execute shell commands on the node, or bypass Systemia/Passport authorization.

It is deliberately restricted to one *public-source canary* under the NodeSeed's already-admitted `evercraft` filesystem root:

```text
systemia/saban/attested-remote-source.mjs
```

The expectation is computed from an **explicitly pinned Git commit in the coordinator's existing local repository** using read-only Git commands. No fetch, checkout, pull, or credential retrieval is performed. The exact file bytes and digest must match the admitted remote file. The caller must independently trust the pinned Git commit's origin. Merely naming a commit is not a signed release attestation.

## Preflight: existing authority only

Use on an authorized *coordinator host* that already has both a local copy of `forge-operator` and the private Yard deployment state for an existing outbound remote-capacity broker. This may be NextGen or another authorized owner-controlled coordinator. Do **not** assume Penguin's Crostini instance is a field-certified physical node.

Require all of these facts **before** running: exact broker deployment ID, exact connected/authorized node ID, its independently admitted device fingerprint, a verified HTTPS broker route, and a local pinned Git commit containing the canary. Never copy an allocator token into this command or a chat message.

The CLI verifies a preexisting, owned and non-group-writable Yard state directory with its existing private authority subdirectories. It refuses to initialize an empty Yard state. Only the fixed public canary can be requested. No arbitrary paths, remote commands, sudo, or loopback override are accepted.

```bash
cd "$HOME/.local/share/evercraft/forge-operator"

node systemia/saban/live-source-readback.mjs \
  --repo "$PWD" \
  --yard-state /ABSOLUTE/PATH/TO/EXISTING/PRIVATE/YARD/STATE \
  --broker-deployment EXISTING_BROKER_DEPLOYMENT_ID \
  --node-id EXACT_ADMITTED_NODE_ID \
  --device-fingerprint INDEPENDENTLY_ADMITTED_SHA256_FINGERPRINT \
  --git-commit FULL_REVIEWED_40_CHARACTER_COMMIT_SHA
```

The command prints a JSON receipt to standard output and exits **0 only for** `signed_live_session_canary_matched`; otherwise it exits **3** and reports HOLD. Do not run it from an unreviewed Git checkout. Use the actual pinned commit reviewed for the intended NodeSeed release, not blindly whatever `main` currently points at.

### Evidence semantics

A successful run proves that, **at observation time**, a Yard-authorized broker session for the selected device fingerprint completed a fresh NodeSeed signed challenge, and the authorized node's requested public-source canary returned complete byte-accurate pages matching the pinned Git commit.

The JSON receipt deliberately keeps these independent boundaries:

- `remote_node_identity_attested` and `source_bytes_verified`: only true after signature and complete-source checks
- `live_running_process_verified: false`: the canary is an installed/source file check, **not** proof which source path a currently running systemd process loaded
- `physical_hardware_verified: false` and `field_verified: false`: no Node 001 physical acceptance without separate real field evidence
- `local_git_object_pinned: true`: **not** proof the coordinator committed or signed that source in advance
- `live_workload_or_deployment_mutated: false`: the command does not write remote source files, restart services or dispatch tasks
- `node_and_broker_metadata_receipts_may_append: true`: the existing attestation, control-grant and read endpoints may append **audit receipts** to their ordinary internal journals
- `source_content_returned: false` and `credentials_returned: false`: private payloads/tokens are not included in the displayed receipt

This readback does not establish that model-written code is correct, a task is finished, an arbitrary file is safe to expose, or physical hardware has passed field certification. It cannot bypass missing Yard authority or fix stale releases. A mismatch is diagnostic evidence, not permission to deploy automatically.

## CI and scope

```bash
node --test systemia/saban/live-source-readback.test.mjs
node systemia/saban/attested-remote-source.proof.mjs
```

The first command tests deterministic Git-pinned expectations and fail-closed preflight conditions. The second runs a real **synthetic loopback** Yard/broker/NodeSeed proof, which is intentionally separate from the HTTPS-only live CLI. They are included in the **existing** Saban multiplier CI, not a new workflow or resident heartbeat.

If no existing authorized broker or live Remote Operator is available, the truthful status is **HOLD**. Do not manufacture a control grant, expose a port, substitute cloud compute, install another scheduler or restart the running company machine just to make this proof green.

### Coordinator identity pin

The live CLI requires the expected `sha256:` device fingerprint from an independently trusted existing admission record, not from the inventory being tested. A mismatched inventory holds before requesting a control grant or reading any source pages. A successful fresh signed challenge must match this pin and reports `coordinator_device_pin_matched: true`. This is an explicit caller expectation, not proof that its origin was independently attested. Historical source pins still refer to the actual remote release; changing this collector does not authorize updating the remote file.

## Local running-dispatcher entrypoint witness (separate evidence)

The existing `evercraft-saban-dispatch.service` is a short-lived systemd oneshot. On the authorized Linux host/account, while it is already running, invoke:

```bash
node systemia/saban/dispatch-entrypoint-witness.mjs /ABSOLUTE/INSTALLED/REPO REVIEWED_40_CHAR_COMMIT
```

The observer reads only the fixed dispatcher unit, current MainPID, bounded process metadata, and the fixed dispatcher source. It compares the process's entrypoint argument, process-root file identity, stable PID/start ticks, file metadata and current source bytes with the pinned Git blob. No restart, artificial job, remote command, new timer or private arguments in output. If the service is not active or permissions prevent observation, HOLD is correct.

A successful result proves a local observation of the process and **current entrypoint bytes**, not the JavaScript already loaded, all dependencies, immutable launch-time bytes, physical hardware, or task completion. The observer cannot authenticate its own host or eliminate all process/filesystem races. The next stage requires independently recorded launch-time and task-bound evidence through the existing worker and receipt path. Do not publish private host data or use this as execution authority.

## Task-bound signed hash completion (opt-in source proof)

Existing NodeSeed `/v1/jobs` supports an optional `completion_nonce` for the existing registered `systemia.content-hash.v1` workload only: 48 lowercase hex characters generated by the coordinator. The request still needs the existing valid lease. Invalid challenges hold before execution. The node signs the exact worker and Compute receipt digests, nonce, lease, idempotency key, device identity, workload and replay status using its existing Ed25519 identity. No arbitrary signing endpoint or new authority is added.

The separate strict `verifySignedNodeSeedHashCompletion` first runs the canonical independent content-hash verifier, then checks the expected lease, fresh nonce and independently established device fingerprint. A newly signed replay is explicitly not a new execution. An unsigned response or rehashed forged receipt cannot pass the strict path. Existing consumers remain unchanged; this does not claim live broker transport support, live admission, physical hardware, code-at-launch identity or a malicious signing host's honesty. The signing and verification source must be reviewed and separately installed before any real test. No service activation or scheduler added.


### Optional operating-system identity expectation

For the fixed local dispatcher witness, the operator may supply an
independently established non-root numeric UID as a third argument after
the repository and commit. This is the UID intended by the reviewed
service configuration, not a value copied from the process being tested.
The witness compares all four Linux UID fields (real, effective, saved-set,
filesystem) before and after its bounded observation. A mismatch holds.
Without this opt-in, the original source witness works as before but
`os_uid_matched` remains false. No account names or raw UID fields are
returned. Do not change service permissions to make this observation pass.

This is a point-in-time identity comparison, not a filesystem sandbox
test, proof of effective capabilities, full privilege audit, historical
filesystem event attribution, or proof that a specific process created a
directory. Both `filesystem_confinement_verified` and
`filesystem_write_attribution_verified` remain false. A separately
authorized OS audit would be needed for historical write attribution.

**Apprentice lesson:** the application account you intended to use is a
configuration claim. The operating-system identity you independently
observe is evidence. Neither alone establishes the complete permission
boundary.


### Kernel privilege readback and workspace boundary experiment

The existing dispatcher installer declares `NoNewPrivileges=true`.
The fixed local witness now separately reads Linux's `NoNewPrivs` field
before and after its process observation. Two matching enabled samples
produce `kernel_no_new_privileges_verified:true`; disabled samples or
unavailable/inconsistent observations do not. This is a point-in-time
main-process observation, not a launch attestation, thread-wide check,
capability audit, or filesystem confinement check. Existing source
witness status semantics are unchanged; an entrypoint match is not a
privilege-policy pass.

The existing test suite also launches a disposable child under the
test account and opens/writes synthetic files in two temporary sibling
directories. The independent parent compares the child's open descriptor
device/inode and access flags with each exact fixture and reads the
resulting bytes. No live user directories or installed service are
touched. This illustrates why correct account identity alone does not
restrict access to a designated workspace. An open descriptor is not
a historical syscall audit, and the witness continues to report both
filesystem confinement and write attribution as unverified.

**Apprentice lesson:** a process can run under the right account and
still have access to the wrong directory. Identity, privilege escalation
restrictions and filesystem authorization must be evaluated separately.
