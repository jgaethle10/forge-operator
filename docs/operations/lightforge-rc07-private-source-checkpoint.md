# LightForge RC07: private NextGen source checkpoint

Owner-governed source admission, not a public source release or a second Kaidance scheduler.

## Current evidence

- Source-level company-heartbeat intake: [draft PR #2574](https://github.com/jgaethle10/forge-operator/pull/2574), reconciled commit `2917cd0998a9169cd3cdc1304d5640fe5def58fd`.
- Owner-reported NextGen integration proof: 31/31 selected Node tests passed; active resident checkout was untouched.
- Owner-reported Windows smoke: RC07 executable launched; local UI and session protection passed; unauthorized output denied. No physical WLED command or clean consumer installation was proved.
- GitHub private source repository: **not yet established**. The accessible owner repositories at this review were public; the unpublished Go and UI source must **not** be pushed to `forge-operator`.

## Protected local checkpoint kit

The isolated owner-run `nextgen_lightforge_private_source.py` tool is distributed privately with SHA-256:

`ccb7eae5c9c1b88769014bf50f2b2da9d3dc74969a54945c5913a814154fc7e4`

It reads the existing immutable NextGen RC07 source staging and receipt, verifies the complete eight-file source manifest and Windows binary against fixed SHA-256s, then creates a new **local-only** Git checkpoint without any configured remote at:

`~/.local/share/evercraft/storage/engineering/lightforge/private-source/lightforge-studio`

A local `pre-push` hook holds remote publication by default. The kit runs Node syntax and, only when Go is already available, `go test -race -count=1 ./...` and `go vet ./...` with Go network dependency resolution disabled. Results are recorded in:

`~/.local/state/evercraft/lightforge-nextgen/rc07-private-source-checkpoint.json`

The isolated kit was tested twice consecutively in a throwaway environment with RC07 source, and source integrity, idempotency, Go race tests, vet, and Node syntax passed. **These are Work-container results, not NextGen results.** No service restart, hardware command, GitHub push, payment, deployment or new scheduler is performed.

## Next Systemia handoff

1. Execute the pinned kit on NextGen and inspect the real private receipt.
2. Provision and independently verify a GitHub repository with **private visibility** before attempting any remote publication of the proprietary source. Never send source to an unverified URL or this public PR.
3. Bind its immutable Git revision to the existing `lightforge-consumer-beta-2026` Systemia mission, with explicit evidence/proof and owner-controlled code-write authority.
4. Use the existing 300-second Kaidance company tick only; no parallel background loop.
5. Keep Windows clean-install, physical WLED, network/power recovery, fixture mapping, signed installer and customer beta as separate unverified release gates until new field proof exists.

A clean local Git commit is not canonical GitHub admission. A passing source test is not a customer acceptance test. Neither should automatically change `shipping_authorized` or `development_worker_dispatched`.
