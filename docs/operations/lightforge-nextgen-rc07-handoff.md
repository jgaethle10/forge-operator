# LightForge RC07 → NextGen private source handoff

**Status:** verified reproducible staging *kit*, not an observed deployment to the owner's NextGen computer. This document is public-safe; the unpublished LightForge application source and Windows binary are **not** committed here.

## Identity and lineage

- Application: Evercraft LightForge RC07 experimental consumer lighting beta.
- ZIP application archive SHA-256: `0d74b7df2b5a2be1b9f3709b8ca99d42600f09d2889490b1f05bfb22821b5cf3`.
- NextGen handoff kit SHA-256: `14b74e611b78eb2169de62b9b541f28c55f1af6a284ccc0d1e77ef518aa21220`.
- App binary inside archive SHA-256: `ac00a0f303566be896a5544fef815bd2b05ab2cfb38c3902f9b6f2b329672828`.
- Kit input is distributed privately by the owner. It includes `stage-lightforge-nextgen.sh` and the RC07 archive.

## Handoff procedure

Place the kit in the owner's Windows Downloads folder, then run the hash-pinned import from the NextGen WSL2 shell. The importer checks the archive SHA, rejects unknown archive members, traversal and symlinks, and stages to:

`~/.local/share/evercraft/storage/engineering/lightforge/rc07-0d74b7df2b5a/`

Its private receipt is:

`~/.local/state/evercraft/lightforge-nextgen/rc07-intake.json`

The importer uses a temporary working directory, checks Go tests with the race detector and `go vet` when Go is installed, checks JS syntax when Node is installed, compiles a **local** Linux test executable and smoke-tests its loopback-only HTTP surface without pairing any lights. It records missing test tools honestly; the Windows binary remains untested on actual Windows, and physical WLED compatibility is also untested. Re-runs must not overwrite a staged release.

## Authority and safety boundary

This transfer must **not** restart Systemia, install a new service, add a scheduler, bind WLED hardware, create a checkout, send outreach, publish or merge a PR. A successfully staged copy does **not** prove that Kaidance has ingested the receipt, that Saban developed anything or that consumer launch is authorized.

LightForge source-level Kaidance intake remains in draft PR #2574 pending human review, private-source admission and owned-host runtime proof. Existing five-minute Kaidance company heartbeat stays canonical; no duplicate timer is permitted.

## Next handoff

Read the NextGen receipt, separately verify the owner-resident's configured paths, and admit exactly one bounded private LightForge engineering goal with stable dedupe keys, isolated branch tests and signed evidence. Production and physical-light actions remain separately gated.
