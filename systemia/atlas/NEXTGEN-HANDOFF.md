# Systemia Atlas → NextGen: pinned, proof-first engineering stage

**Status:** stage-only handoff. Atlas public demo, private ledger, and authenticated Home API share the canonical GitHub repository. This handoff does **not** deploy a service, edit a running Systemia worker, promote a public route, add a Kaidance scheduler, or grant authority to real freight operations.

## Source and operational route

1. **Systemia owns admission.** Existing issue [#2147](https://github.com/jgaethle10/forge-operator/issues/2147) remains the Atlas continuity record and P0/priority review surface. This is not a new project, operator, queue, heartbeat, or daemon.
2. **NextGen hosts the engineering candidate.** Use the existing `~/.local/share/evercraft/storage/engineering` directory with an isolated, timestamp-independent `atlas-nextgen.XXXXXXXX` staging directory. Leave any existing `systemia`, `kaidance`, `evercraft-home`, and release checkout untouched.
3. **GitHub is canonical.** Source is fetched at one explicit, immutable 40-character commit SHA. No `git pull` in a live working directory and no deployment directly from branch HEAD.
4. **Kaidance stays unchanged.** Do not install a second scheduler. Future liveness/exception receipts should be attached to the *existing* five-minute cycle **after** Systemia admission and capacity review, not before.
5. **No live freight** until encryption, backup/restore, authenticated private UI, carrier/insurance verification, controlled authority and owner-approved pilot.

## From a NextGen WSL shell

Choose a verified 40-character git commit containing `systemia/atlas/nextgen-stage.sh`, normally the merge SHA of the approved stage PR. Never use the unreviewed latest branch head.

```bash
(
  set -Eeuo pipefail
  umask 077
  PIN="<verified-40-char-merge-sha>"
  ROOT="$HOME/.local/share/evercraft/storage/engineering"
  mkdir -p "$ROOT"
  B="$(mktemp -d "$ROOT/atlas-bootstrap.XXXXXXXX")"

  git -C "$B" init -q
  git -C "$B" fetch --depth=1 --filter=blob:none --no-tags \
    https://github.com/jgaethle10/forge-operator.git "$PIN"
  test "$(git -C "$B" rev-parse FETCH_HEAD)" = "$PIN"

  git -C "$B" show FETCH_HEAD:systemia/atlas/nextgen-stage.sh > "$B/stage.sh"
  bash -n "$B/stage.sh"
  bash "$B/stage.sh" --stage "$PIN"
)
```

**Outputs:** `ATLAS_NEXTGEN_STAGE=PASS`, the exact `STAGED_SOURCE` path, and `ATLAS_RECEIPT` under `.../atlas-nextgen.XXXXXXXX/evidence/stage-receipt.json`. The receipt records the pinned commit and hashes of local synthetic tests and source-contract checks. If anything fails, the command exits nonzero with a hold marker. It leaves a failed candidate directory for safe local investigation; it does not overwrite the prior working release or automatically promote a fallback.

The staging procedure runs:
- Home API identity/session and Origin/tenant/CSRF-like negative HTTP tests
- private-ledger hash and idempotency tests
- Atlas and RouteTwin synthetic regressions
- module syntax checks and no-auto-dispatch contract inspection

This is **not** a claim that every physical NextGen service is healthy, nor does it prove a public URL, browser GPU graphics, official trucking routes or a commercial pilot.

## Proof acceptance

A real NextGen stage is accepted only after the engineer/operator shares the stage receipt and it is reconciled against a verified GitHub commit and test output. GitHub Actions passing is a separate CI claim and does not prove installation on NextGen.

Acceptance checks:
- commit in NextGen stage equals approved pin
- test log shows zero failures
- local source-contract receipt says private API default off and dispatch prohibited
- no existing services, cron jobs, or user units were changed
- Systemia continuity issue tracks the candidate and owner-approved next action

## Private activation is a separate release

`EVERCRAFT_ATLAS_PRIVATE_ENABLED` defaults to `false`. Do not set it to true during this stage. The prototype ledger uses private file permissions and hash chaining, **not encryption at rest**. Do not import actual customers, carrier agreements, driver details, payment records, or BOL/POD documents. No real load booking/dispatch is authorized by this handoff.

Follow-on sequence: Systemia admission/QA → protected storage and independent backup/restore verification → owner-credentialed, localhost-only Home proof with separate exact tenant grant → authenticated Atlas cockpit integration → limited, documented private pilot → human-led carrier/route validation. All of this must reuse existing Systemia/Compute/Identity/Passport and Kaidance, not build a second nervous system.

## Failure / rollback

This stage has no running services to roll back. Do not delete candidate evidence until its failure is recorded. If a test fails, leave the current production install untouched and fix the source in GitHub with fresh CI. If the NextGen host has insufficient space or network connectivity, hold rather than moving to an unapproved provider.

