# Phone bridge: one resident canary (review candidate)

Purpose: an alternate ChatGPT → GitHub → existing Kaidance company heartbeat → NextGen → GitHub receipt path. This is a read-only **heartbeat canary**, not a remote shell, OAuth workaround that bypasses authentication, or a new mission authority. It uses the already-connected GitHub app as carrier. No new service or schedule.

## Actual resident placement

The verified existing company clock runs on NextGen, not Penguin (see [#1426 owner readback](https://github.com/jgaethle10/forge-operator/issues/1426#issuecomment-7636247041)). Do not activate a second clock on Penguin. NextGen's documented existing identity is evercraft-node002-nextgen; verify its current locally held NodeSeed receipt before commissioning. The first phone roundtrip terminates at NextGen. Penguin remains reachable through its separate commissioned broker and status gateway; a later Passport-admitted Yard dispatch is a distinct proof.

## Admission

The existing resident runner calls the sub-lane only after a committed company tick. It is off by default, inert in GitHub Actions, rejects root and duplicate ticks, and requires an independently owner-approved private policy at ~/.config/evercraft/phone-bridge-canary.json (regular file, mode 0600, owned by the resident). Exact keys: schema=evercraft.phone-bridge.owner-canary-policy.v1, enabled=true, request_actor_id (numeric), receipt_actor_id (numeric), node_id=evercraft-node002-nextgen, device_fingerprint (matches local NodeSeed receipt), token_file (existing owner-approved protected GitHub credential inside home), expires_at (future finite time). No credentials or raw fingerprint in GitHub/chat. A GitHub user token's /user must match the configured receipt actor; an installation token without that identity is not supported. Do not create permissions merely to force a green result. No policy or token is provided by this PR.

The only request is one fresh unedited comment on existing issue #1332, with exact JSON keys schema, operation, nonce. Schema evercraft.phone-bridge.canary-request.v1; operation resident-heartbeat-canary; nonce 32 lowercase hex characters. Request author must match the independently bound GitHub numeric ID. 15-minute age limit, no extra fields, no command, path, URL, executable, dynamic code, payment, publication or external action authority. Multiple eligible requests hold. One bounded request per existing tick.

The local private claim is persisted and synced before posting; uncertainty is held and never blindly retried. The reply contains only nonce, request reference/hash, observation timestamp, committed heartbeat tick, two narrow observation booleans, execution_authorized=false, and receipt digest. The exact GitHub reply is read back by ID and actor. No raw host identity, private path or control credential leaves the node. GitHub receipt hashes are integrity evidence, not standalone cryptographic hardware attestation. This limited canary uses GitHub identity plus the locally configured device binding and owner policy; it is not a Passport execution grant.

## Acceptance

1. Review this PR and tests; verify existing actual resident source/version and owner-local GitHub identity and credential scope before installation. Use the existing deployment process, not an additional scheduler. Confirm the actual resident can read the protected NodeSeed receipt.
2. Owner enables only this expiring canary policy on the existing resident and checks permissions. No change to broker, Fabric, NextGen, Remote Operator or customer/insurance systems.
3. ChatGPT submits a fresh nonce via the connected GitHub app. Read the matching reply through that app. Verify request and receipt hashes, exact IDs and timestamps; reconcile the local pre-POST claim and readback privately when needed.
4. Disable/remove the expiring policy after the canary. A successful receipt proves a bounded resident callback, not arbitrary command execution, remote status via MCP, or unattended long-term reliability.

Later work must route typed jobs through actual Passport/Execution Gate and the existing Yard/Saban grant path. No free-text shell, no auto-deploy of GitHub content, no bypass of owner consent. A reviewed source release and a live physical receipt are separate gates.
