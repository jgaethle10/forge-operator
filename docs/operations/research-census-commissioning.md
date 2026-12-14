# Research Census | owned-host commissioning gate

Tracks #2260, #2858, #2859 and #2861. Not a service, scheduler, authorization grant, deployment approval, or claim of live execution.

## Verified source baseline, 2026-12-08

- Courier/heartbeat parent: `c51ab05c442a04301035b6d9403c0a0bb8412ec4`, 14/14 workflows passed.
- Census lifecycle: `52e020543da1cec293a16b2695488d45666c6328`, 8/8 workflows passed; Passport 12, Meter 8, Gate 32 tests passed; 0 failed or skipped. Execution Gate run 48157569170.
- Current main observed at `3685a5df4dbaaf30ae45e7e16785939b792ef6d1`: parent is 11 commits behind, nine ahead. Main changes since the original parent branch point do not overlap the parent modified files. This does not establish a merge result. Both drafts require review and current-base validation.
- Core resident service registry already points at the company heartbeat runner CLI and its 300-second cycle, optional owner configuration. No second scheduler is needed.
- Existing live Evercraft plugin invocation remains read-only directory discovery. A public runtime-extension listing is not private host access. Do not invoke paid runtime extension or treat a catalog match as authority.

## Commissioning sequence (stop at first unmet gate)

| Gate | Existing evidence/control | Required acceptance |
| --- | --- | --- |
| C1 source | #2859 then #2861 | Review, reconcile current main, test immutable combined release. Do not deploy a draft as trusted. |
| C2 local resident | existing local-organism release-admission observer and Core supervisor | Stable process and startup receipt bound to reviewed installed SHA; actual private heartbeat output and cycle receipts. |
| C3 research identity | existing Wing Courier private research peers and receiver-auth-canary | Distinct owner-enrolled research keys and direction-scoped tokens. Anonymous denied; correct peer accepted. Do not reuse Harbor/Fallen identity. |
| C4 transport | existing company heartbeat custody tick | Actual benign inert package and result on the two owned endpoints, independently compared digests and ACK; no execution authorization inferred. |
| C5 scanner | existing installed `evercraft-research-census.py` | Obtain exact source bytes in owner-private review, record SHA-256 and reviewed source revision; reconcile actual CLI and schema. No caller-provided paths. |
| C6 physical admission | existing Saban/Compute supervisor, Passport, Meter, Execution Gate | Real allocation, node and release identity, approved-root manifest, enforced CPU/wall/byte/file limits, read-only sources, network disabled, bounded output, no paid compute. Merely receiving asserted booleans is insufficient. |
| C7 request lifecycle | #2861 existing Intake and goal-store adapters | Private authenticated request resolves real principal and grants, accepted packet stages exactly one goal, resident consumes permit just before start; queued cancel and revocation deny; no auto replay of uncertain attempts. |
| C8 return | existing Courier, goal and Gate receipts | Actual scanner runs once on NextGen; independently re-read exact preserved output bytes, bind manifest/source/attempt and immutable verification receipt, reconcile Kaidance. |
| C9 plugin | existing owner-private plugin release | Connect authenticated private backend; test unauthorized principal, exact scopes, duplicate request, status and receipt retrieval in ChatGPT; preserve public discovery surface. |

The known scanner was previously invoked for approved research roots using `--root`, `--limit 100000`, and `--out`; this does not establish its source integrity or enforcement. The proposal sets a 120-second wall time, 90-second CPU time, at most 100,000 files and 16 MiB output. Verify or revise those limits with actual supervisor evidence before enabling dispatch. Candidate inventory is not a reconciled scientific experiment census.

## Owner intervention boundary

GitHub can retrieve source, commit, and read CI; it has not demonstrated private host execution. No available private execution tool was identified in the connected Evercraft plugin. No credential values, private config, scanner data, or raw host paths belong in GitHub or chat. Prepare a single owner-local enrollment through the existing release/identity process only after the complete reviewed binding is ready. Keep default-off configuration and retain rollback to the previously verified release.

Do not claim C2-C9 as complete on a source test or a synthetic broker fixture. The completion criterion is a ChatGPT-originated, owner-authorized request that executes on NextGen and returns a verifiable, redacted result here without routine terminal/file relay.

## Consolidated owner-local observation

Use the new `systemia/execution-gate/research-census-commissioning-preflight.mjs` from a reviewed checkout. It wraps the existing release observer and Courier receiver canary, and on NextGen computes the digest of the fixed owner-home scanner copy. It never executes the scanner, modifies configuration, transfers files, starts a service or prints keys, token values, raw paths or research data.

```sh
node systemia/execution-gate/research-census-commissioning-preflight.mjs \
  --wing nextgen-research --expected-release REVIEWED_INSTALLED_SHA \
  --not-before VERIFIED_STARTUP_UTC
```

The same command with `--wing systemia-research` observes the peer configuration (no scanner digest). A separately authorized `--authorize-owned-network-check` adds the existing read-only receiver canary, anonymous denial before token use. The installed SHA and startup threshold must come from the actual owner-controlled release procedure, not a draft or guessed timestamp. Missing config is an explicit hold, never permission to create it. A digest is not source review; a receiver canary pass is not two-way custody, resource admission, or verified host execution. The helper returns observation-only results even when an individual check passes. No additional scheduler.

Reconciled release candidate CI: Courier `6dcf9d45801e17f5243df150cc5db577d6c81e07` 14/14 workflows, 143/143 targeted tests (run 48235446284); Census `98b60c9e91d60892118f4f8c0589cb29abf125a0` 8/8 workflows, 52/52 targeted tests (run 48235457952), zero failures/skips. The later preflight changes require fresh CI. Actual host observations remain pending.

## Dec 13 allocation integration fence

The existing Compute node grants logical authenticated leases via /v1/leases and checks workload, expiry and token on /v1/jobs. Saban's NodeSeed intent executor already holds uncertain remote outcomes and releases existing leases. Neither is evidence of an exclusive physical reservation or descendant containment. Research Census is not registered in Compute. Do not add a second scheduler or expose a public scanner route.

The resident completion contract now requires an attempt-bound cleanup receipt from the trusted allocation finalizer before Gate completion. That receipt must bind the allocation and independent output verification receipts, confirm descendant cleanup and capacity release, and carry a distinct digest preserved in the durable goal evidence. An ambiguous finalizer result holds the started attempt without automatic replay or a second finalization call. Fixture evidence is not host proof; the real Compute/Saban binding must implement authenticated lease issuance, capacity accounting, independent cgroup observation, supervisor teardown and durable receipt readback. A cgroup ceiling alone is not guaranteed CPU or memory capacity. Keep commissioning default-off until those bindings and actual owner-host evidence are reviewed.

### Private Compute registration candidate

The existing Compute node now has a default-off, in-process-only Census lease binding on the owned zero-cost NextGen identity. It inserts a single commissioning slot into the same lease map before awaiting trusted admission/reservation, uses the existing expiry monitor and shutdown lifecycle, and exposes no HTTP workload, token or scanner route. The owner-resident must supply independently implemented admission lookup, physical reservation and finalization bindings. Uncertain cleanup holds the slot and is not automatically replayed. Current slot state is in memory; durable restart quarantine, cross-workload physical accounting, supervisor implementation, descendant proof, and resident wiring remain required before activation. The fixture suite does not establish those properties on NextGen.

### Restart quarantine candidate

The optional owner-resident NodeSeed construction passes private Census bindings through to the existing Compute instance. An explicitly provisioned absolute owner-only persistent directory is required; no CLI, environment-only activation or automatic creation. Before any physical reservation the Compute lease writes an exclusive active marker and fsyncs both file and parent directory. The marker is removed only after verified allocation teardown, with exact file identity and contents checked. A stale, partial, or uncertain marker denies new reservation across process replacement and multiple instances using the same directory; no automatic expiry or force-clear. This is a conservative crash fence, not a recovery executor. Owner reconciliation must independently establish physical cleanup before any removal; persistent supervisor reconciliation and cross-workload accounting remain open. Existing durable goal attempts remain the mission-level replay authority. All fixture tests are synthetic until independently exercised on the owner host.

### Compute-owned worker dispatch candidate

Resident execution no longer accepts a separate scanner callback. It invokes only the single-use run closure returned by its actual allocation binding. Compute checks live capacity, remaining wall budget, closing state and trusted start verification immediately before the physical invocation; it binds output to the exact Compute lease and attempt and denies replay after an uncertain invocation. A real-Gate verifier reads the committed Passport/Meter start receipts and recomputes the exact allocation-bound start evidence; the owner resident must supply this verifier (not an asserted Boolean from a caller). Completion requires a matching worker receipt before teardown. No public worker registration, scanner source execution, supervisor implementation or deployment in this revision. Fixture tests include actual Gate record verification but not actual physical execution.

### Gate/Compute regression correction

CI run 49165111323 on 43dfc7e2f0efa7132755c2e12cb7f279766395d9 failed the real Gate start verifier (52/53 Gate group tests passed; subsequent Compute suite did not execute). Source inspection found that the generic append-only Gate transition omitted the authorizing grant ID from the started event. Preserve the original grant binding across subsequent events instead of relaxing the verifier or re-deriving authority from a newer grant. Historical started records lacking that field still fail closed. Added explicit persisted grant checks and a composed Intake/goal/Passport/Meter/Gate/Compute fixture with synthetic physical reserve/run/readback/release, including duplicate-dispatch denial. Fresh CI is required; no actual physical reservation or execution is established by these tests.

### Attempt-specific kernel observation

The independent observer now supports the actual private Compute lease ID, deriving a fixed attempt service name rather than accepting arbitrary service names. It binds two stable reads of the kernel resource ceilings, process start identity, exact cgroup inode, boot ID and systemd invocation. The observation also requires control-group kill mode, no delegation and no-new-privileges. After the owned supervisor stops the invocation, a separate read-only observation requires stable inactive manager state on the same boot and the exact prior leaf to be empty (recursive cgroup.events populated=0) or absent; mismatched invocation, replacement leaf, remaining population, and reboot hold. These observations explicitly do not prove reserved capacity, prevention of descendant escape, network or source isolation, or release of the supervisor's accounting reservation. They are building blocks for the physical supervisor, not authorization to run the scanner. Fresh CI and owner-host observation are required.

### Concrete inert physical lifecycle canary

Prior candidate 3fbd9d177bf685b0433d4913dbc094fe8ca55bc0 passed 46/46 workflows. Added a deliberately separate one-shot owner-local commissioning command in the existing execution-gate package. It starts only a randomly named, fixed /usr/bin/sleep transient user service on NextGen, with the Census CPU, memory, task and wall ceilings, no shell, no scanner and no public route. The independent attempt observer verifies exact kernel/invocation identity, rechecks before stop, then verifies the old cgroup is empty or collected. Unknown starts or changed observations are held without a blind stop or retry; RuntimeMaxSec is a requested backstop, not a cleanup proof. The command requires explicit --commission-owned-canary and a reviewed immutable checkout. It must not be scheduled or wired as a physical capacity grant. Run only after fresh CI and owner approval: node systemia/execution-gate/research-census-physical-canary.mjs --commission-owned-canary. It returns redacted observation digests only. Real capacity reservation across workloads, actual scanner containment, network/read-only policy, durable accounting and resident integration remain open. Fixture tests do not execute systemd on CI.

### Inert sandbox-policy verification extension

The first NextGen canary established real cgroup limits and empty-subtree cleanup, while explicitly leaving network isolation and source read-only unverified. The next candidate requests PrivateNetwork=yes, RestrictAddressFamilies=AF_UNIX, ProtectSystem=strict, ProtectHome=read-only and an exact ReadOnlyPaths bind of the immutable checkout. The independent observer now requires distinct network and mount namespace identities, a read-only root mount and a read-only most-specific mount covering the exact checkout path, alongside the existing cgroup and systemd policy checks. A path may inherit read-only state from an ancestor mount, so an exact mountpoint entry is not required. Held results expose a bounded failed-check label without raw host diagnostics. Results are labeled as namespace separation and checkout read-only observation, not as proof that arbitrary scanner code cannot escape or that egress is impossible. The canary remains a fixed inert sleep process and does not execute research. Owner-host validation is required because unprivileged user namespaces and systemd sandbox properties vary by host configuration.
\nA failed active observation remains held and is not blindly stopped. The commissioning output now includes the generated transient unit name and a bounded observer failure label so the owner can inspect the exact unit and failed boundary before any further action. The requested RuntimeMaxSec remains the automatic ceiling; it is not a cleanup receipt.\n

### Dec 13 follow-up: explicit network and descendant-containment readback

The follow-up inert canary tightens the earlier sandbox candidate. It now requests \`PrivateNetwork=yes\`, \`RestrictAddressFamilies=none\`, \`SystemCallArchitectures=native\`, and \`SystemCallFilter=~@network-io io_uring_setup\`. The independent observer requires a distinct network namespace, exactly the loopback interface, no IPv4 or IPv6 routes through non-loopback interfaces, the expected systemd properties, and an active seccomp filter. This is a bounded network-egress observation for the fixed inert service; it does not certify arbitrary future scanner code or host filesystem IPC paths.

For descendant containment, the user-service canary does not rely on \`ProtectControlGroups\`, which is not supported for per-user service-manager units. Instead it requests \`ReadOnlyPaths=/sys/fs/cgroup\` and independently reads the process mount table to require every visible cgroup/cgroup2 mount to be read-only. The process readback also requires \`NoNewPrivs=1\`, seccomp mode 2, and zero effective, permitted and ambient capabilities, while the unit policy requires \`Delegate=no\` and \`KillMode=control-group\`. The inert service now runs a two-process shell/sleep tree. After a short settle, the observer requires exactly two PIDs in the exact cgroup, verifies both process start identities and both /proc cgroup memberships, confirms both processes share the expected network and mount namespaces and each has seccomp mode 2, no-new-privileges and zero effective/permitted/ambient capabilities, then stops the exact invocation. Cleanup requires the same-boot cgroup leaf empty or absent and both original PIDs absent, reused with a different start time, or in a dead/zombie state. Only when these checks and the read-only cgroup/namespace/seccomp controls all pass does this bounded canary report descendant_escape_excluded=true. This proves cleanup for the fixed benign two-process tree, not arbitrary future scanner code. Any missing or contradictory readback remains held.

These are stronger, explicit kernel and systemd observations for the fixed \`/usr/bin/sleep\` canary only. They still do not reserve or release physical capacity, execute the scanner, certify the scanner's full behavior, or authorize production dispatch. A fresh exact-head CI run and a new owner-approved NextGen canary at the new immutable pin are required before claiming the upgraded physical result.


### Dec 13 follow-up: close mount, namespace and inherited IPC paths

The fixed inert service now additionally requests RestrictNamespaces=yes, PrivateMounts=yes, SystemCallFilter=~@network-io @mount io_uring_setup, and StandardInput/StandardOutput/StandardError=null. The observer requires those exact effective properties, a deny-list seccomp filter, and null standard streams before it will accept the bounded network and cgroup controls. This prevents the fixed process from creating or switching namespaces, using mount-related syscalls, opening network sockets or using io_uring setup, and receiving inherited journal socket descriptors. The source checkout and cgroup hierarchy remain read-only in the private mount namespace. Missing or contradictory properties remain held.

This remains a bounded inert shell plus /usr/bin/sleep child canary. It is not a certification of arbitrary scanner code, all host IPC paths, all host mount-propagation races, physical capacity reservation, or production execution authority. Fresh exact-head CI and a new owner-approved NextGen canary are required.

The observer additionally requires a Linux x86-64 Node runtime before accepting the namespace filter, because systemd documents RestrictNamespaces as architecture-limited. A different architecture remains held rather than treating the configured property as proof.


The final child-process refinement now creates a benign shell parent plus /usr/bin/sleep child, verifies exactly two process identities in the private cgroup, and checks both original processes are no longer executing after systemd stops the unit. The cleanup receipt binds the observed process count and same-boot/invocation cgroup evidence. The claim remains scoped to this fixed inert process tree; it does not certify arbitrary scanner code or grant execution authority.
