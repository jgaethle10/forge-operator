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
| process_limit_readback | Plain fixed-job fixture passed; AppContainer one-process gate HOLD (two members). |
| scratch_quota_readback | Not proven. File access denials do not cap bytes written or private profile storage. |
| over_limit_denied | Earlier fixed memory/process probes; combined target envelope unproven. |
| protected_data_denied | Synthetic ACL/AppContainer fixtures passed; no general target-data assurance. |
| forbidden_network_denied | No loopback exemption, timeout with matched controls; explicit access denial unconfirmed. |
| independent_descendant_termination | Fixed plain job tree stopped; AppContainer second member not attested or observed terminated. |
| offline_local_stop | Known child closed during HOLD cleanup; no full local stop verification. |
| stale_lease_rejected | No target-host proof in this sequence. |
| rollback_verified | Disposable fixture/profile removal is not target installation rollback. |

## Storage reuse

Merged [#2298](https://github.com/jgaethle10/forge-operator/pull/2298), merge 8adcee3cfb4e18622465232bae44d8f19610d0a9, proves Wing Courier application-level reservation rejection before ciphertext upload and idempotent retry. Reuse its reservation-before-write concept where appropriate. It is not a hard filesystem quota, cannot be used as scratch_quota_readback, and does not restrict AppContainer private profile writes.

Next bounded work: compare independent stop design on an explicitly approved disposable lab environment, evaluate a genuinely bounded storage volume or broker with all alternate writable locations constrained, and obtain independently attributable network policy evidence. Do not alter managed-device ACLs/firewall, add process allowances, enroll a partner, or promote CI diagnostics into partner observations to clear a gate.

Canonical review remains #3009, browser worker #3008, Windows draft #3010; Systemia issue #543. No new admission API or executor.
