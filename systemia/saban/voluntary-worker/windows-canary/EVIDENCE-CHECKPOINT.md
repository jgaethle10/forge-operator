# Windows hosted containment evidence checkpoint

Status: HOLD. Hosted synthetic CI only; no partner host accessed, enrolled, attested or authorized. No deployment or new scheduler.

## Pinned observations

- Source: [22778cf396cdcb2a1a2e5c82bbd9fb8a640c292a](https://github.com/jgaethle10/forge-operator/commit/22778cf396cdcb2a1a2e5c82bbd9fb8a640c292a)
- [Windows run 51093211115](https://github.com/jgaethle10/forge-operator/actions/runs/51093211115) failed. Both Windows jobs failed; the other 11 workflows passed.
- [AppContainer job 157768414176](https://github.com/jgaethle10/forge-operator/actions/runs/51093211115/job/157768414176): initial membership 1, live membership 2, complete membership list with 1 expected ID match and 1 other entry. Identity/origin of second entry unknown. Final owned job handle closure signaled the known child in HOLD cleanup; it is not a passing shutdown test. Zero capabilities, exact package, no loopback exemption before/after; bounded IPv4 loopback timeout, no unexpected connection, successful supervisor controls. Synthetic markers, creation/delete access denials and cleanup passed.
- [Job Object job 157768414776](https://github.com/jgaethle10/forge-operator/actions/runs/51093211115/job/157768414776): comparative CPU baseline 0.975267 vs capped 0.269308; fixed tree stop 2 -> 0; restricted thread file checks passed; matched unrestricted child exit 0 vs restricted primary exit 3221225794. Earlier fixed memory and process-limit canaries remain scoped to their fixtures.
- [First AppContainer file pass](https://github.com/jgaethle10/forge-operator/actions/runs/50938423952), commit 446e7012cb2bab7596122057b07651ae9a90a10c.
- [Storage-access observation](https://github.com/jgaethle10/forge-operator/actions/runs/50970190223), commit f305bdfd948d5f2a86e2e29ad8bc9cce74fb78cb.

## Existing partner-review requirements (#3009)

All eleven controls remain **inadmissible as partner evidence** on the basis of hosted CI alone. No observer or target host signature, challenge binding, current registry state, physical independence or consent is inferred.

| Existing control | Hosted result / remaining work |
|---|---|
| cpu_limit_readback | Comparative throttling; Windows job CPU rate is not millicores; need exact target resource conversion and readback. |
| memory_limit_readback | Fixed synthetic job cap; target readback absent. |
| process_limit_readback | Plain fixed-job fixture passed; detached AppContainer stop fixture observed exactly one live member; target and combined workload remain unproven. |
| scratch_quota_readback | Not proven. File access denials do not cap bytes written or private profile storage. |
| over_limit_denied | Earlier fixed memory/process probes; combined target envelope unproven. |
| protected_data_denied | Synthetic ACL/AppContainer fixtures passed; no general target-data assurance. |
| forbidden_network_denied | No loopback exemption, timeout with matched controls; explicit access denial unconfirmed. |
| independent_descendant_termination | Fixed plain job tree stopped; earlier AppContainer explicit owned-job termination produced zero kernel members. Prior extra member identity unverified; independent target descendants unproven. |
| offline_local_stop | Detached synthetic stop fixture passed final-handle close with exactly one live member and no network dependency; physical offline stop remains unproven. |
| stale_lease_rejected | No target-host proof in this sequence. |
| rollback_verified | Disposable fixture/profile removal is not target installation rollback. |

## Storage reuse

Merged [#2298](https://github.com/jgaethle10/forge-operator/pull/2298), merge 8adcee3cfb4e18622465232bae44d8f19610d0a9, proves Wing Courier application-level reservation rejection before ciphertext upload and idempotent retry. Reuse its reservation-before-write concept where appropriate. It is not a hard filesystem quota, cannot be used as scratch_quota_readback, and does not restrict AppContainer private profile writes.

Next bounded work: compare independent stop design on an explicitly approved disposable lab environment, evaluate a genuinely bounded storage volume or broker with all alternate writable locations constrained, and obtain independently attributable network policy evidence. Do not alter managed-device ACLs/firewall, add process allowances, enroll a partner, or promote CI diagnostics into partner observations to clear a gate.

Canonical review remains #3009, browser worker #3008, Windows draft #3010; Systemia issue #543. No new admission API or executor.

## Independent Wing Courier checkpoint (December 22)

- [#3013](https://github.com/jgaethle10/forge-operator/pull/3013) is open, ready for review, mergeable, but not merged; no review recorded at inspection. Exact reviewed candidate 2ec20c30c9b0a505c599b3818443669d05adf1c8 passed [Wing Courier 146/146](https://github.com/jgaethle10/forge-operator/actions/runs/51153710934) and [Forge checks](https://github.com/jgaethle10/forge-operator/actions/runs/51153710973); all six reported workflows succeeded. This is source/test evidence, not production rollout approval.
- Saban [run 51139672936](https://github.com/jgaethle10/forge-operator/actions/runs/51139672936) passed 102 negative cases and the reused brokered-storage reservation experiment: concurrent excess rejection, idempotent retry, oversized upload rejection, cleanup, reservation persistence, crash-artifact startup HOLD, uncertain bytes preserved, competing writer rejection and stale-lock preservation.
- The independent Wing Courier candidate adds disposable CLI SIGTERM/SIGINT clean shutdown and SIGKILL stale-lock retention/restart HOLD. Its exact broker blob b21a986a2a7c0a48d4ea8888998e75fb60848b7a and installer-test blob 1dfea40de70eb2c4d5f4965a83e2350d85ebeaea are now reconciled into this draft (commits 7b3fd5dd55f3261e6ed072b55dff22d6ac921c8d and 409b12981983ddb1f018746e66607880a848dbf1). Stacked exact-head CI still required. #3013 remains the independent release path; reconcile with main again after its eventual merge. No second broker.
- All broker results apply to cooperating writers and reserved payload bytes on a private local queue, not arbitrary host filesystem quotas, distributed locking, or AppContainer process containment. All eleven partner controls remain inadmissible from these synthetic records alone. Physical commissioning, hard scratch quota, independent full shutdown and network isolation remain HOLD.

## Detached-launch stop checkpoint (December 22)

- [Run 51174391969](https://github.com/jgaethle10/forge-operator/actions/runs/51174391969), source 70cfc518075ade658a6658f6727f024096447e06: explicit owned-job termination returned success, known child exit matched 79, kernel accounting and complete membership list both reached zero; previous live count two. Unknown member identity not verified; original process-count failure preserved.
- [Run 51175816572](https://github.com/jgaethle10/forge-operator/actions/runs/51175816572), source c7f51654653509084a5448be5ddcad11e7cb6336: DETACHED_PROCESS rather than CREATE_NO_WINDOW in the fixed stop fixture, same one-process cap, memory cap, AppContainer capabilities and no inherited handles. Suspended and ready complete membership lists each reported one expected child and zero other entries. Live accounting 1/1, kill-on-close exact process handle signaled, exit 0 rather than natural completion 122, network dependency false. Console-host hypothesis supported, prior extra member identity not proved. No target or production permission.
- All 12 other workflows passed; Windows workflow remains failed because fixed loopback connection times out (not explicit access denial) and the separate restricted-primary fixture still exits 3221225794. Hard scratch quota remains unproven. Do not infer arbitrary workload containment or physical offline stop.
- Commits 3ff9cb12081f735e66c7feff8d3d727312bb1e8f and 0836ac5a2bac7b78d6199c5668f72700813bdedc require exact complete membership before successful close and add three negative evidence cases (105 total expected). CI pending for these changes. All eleven partner controls remain held without independent target-host evidence. #3013 independent broker review remains open, not merged.


## December 24 recovery review of the latest hosted Windows evidence

Reviewed exact head `deaea25f33f7dafa9250ff28d10f9bd35fba00b3`: 12/13 workflows passed; [Windows run 51186772366](https://github.com/jgaethle10/forge-operator/actions/runs/51186772366) remains failed. These observations are from December 22 hosted CI, not a new physical execution.

- [Restricted primary job 158095259668](https://github.com/jgaethle10/forge-operator/actions/runs/51186772366/job/158095259668): unrestricted fixture image and all four fixed system DLL read/execute open controls succeeded. Under restricted-thread impersonation the disposable image remained accessible, but ntdll, kernel32, KernelBase and advapi32 opens each returned ERROR_ACCESS_DENIED (5). Matched unrestricted primary exited 0; restricted primary exited 3221225794 (0xC0000142). This is consistent with a loader-access/startup obstruction, not proof of the exact failing loader operation. Do not broaden the restricted SID, alter existing OS ACLs or fall back to unrestricted execution.
- [AppContainer job 158095260314](https://github.com/jgaethle10/forge-operator/actions/runs/51186772366/job/158095260314): suspended, ready and pre-close membership each returned complete lists with exactly one expected member and zero other entries. Final owned-handle close signaled the exact child, with no network dependency; synthetic protected marker and cleanup passed. Network child returned 112, timeout true, explicit denial false, no Winsock error recorded. No exact fixture SID loopback exemption before/after; no unexpected connection and successful post-control. Timeout remains a HOLD, not evidence of network denial.
- Prioritize the existing AppContainer path for further isolated Windows lab review because its synthetic file and exact-process stop controls succeeded, while keeping the separate restricted-primary route held. Hard scratch quota and independent network policy evidence remain unresolved; none of these observations are authorization for agency workstations.
- Complementary Remote Operator review: [#2654](https://github.com/jgaethle10/forge-operator/pull/2654), exact reconciled head 756e745a0ad7c6d3f0b5400e6da8340bbdf98664, [run 51650017378](https://github.com/jgaethle10/forge-operator/actions/runs/51650017378/job/159653397385) passed exact Passport single-consumption and recovery probe tests (7/7 each), plus 23/23 edge regression tests. This is gateway/owned-host software evidence, not Windows worker containment or permission to use a managed device.
- Agency office boundary: recovered Local Operator synthetic receipt shows no model calls, terminal commands, external actions or execution grant. Do not treat it as an enrolled worker. Require separate documented agency/IT scope, isolated development environment, independent device and containment receipts, authorized workload, and owner-reviewed rollback before resident or remote execution. No new office agent, scheduler, workstation changes, credentials, customer data, or spend.

Keep #3009 partner admission requirements and #3010 draft HOLD intact. No gate relaxation, production change or live activation.
