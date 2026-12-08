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
