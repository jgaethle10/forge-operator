# Fallen Music / NextGen heartbeat lane

Status: staging only. Production admission and NextGen activation NOT verified.

- The existing canonical five-minute Kaidance company heartbeat remains the only authority, wherever the owner-approved release actually runs. Do not assume the heartbeat is running on Penguin or NextGen without an owner-host, fresh private receipt. NextGen music is a read-only worker, not a duplicate company scheduler.
- Existing Systemia Core resident-services.json gains one optional, default-disabled 300-second cycle: kaidance-music-nextgen-review. Core automatically disables it until its private input bindings are configured.
- Worker: systemia/media-studio/nextgen-music-heartbeat.mjs. Source proof tests: tests/nextgen-music-heartbeat.test.mjs. No network, model calls, code writes, rendered audio, service control, outreach, or publication.
- Input: authoritative company heartbeat latest.json younger than 15 minutes, and V16_REGISTER_QA_RECEIPT.json. Optional 11 WAV files: hashes verified once on change. The approved 35s piano SHA256 630efc0e8206ec7a6f4f0dac41634ab2a34da7f518f9f90be0b339b4e5a2015e remains immutable and untouched.
- Output to private NextGen state: latest.json, queue.json, state.json. Every accepted company tick is deduplicated. Source drift and stale/missing receipts halt the cycle. Priorities: raw audio custody, genuine performed legato/transitions, founder listening against protected piano, and sourcing 30 held score events. Review-only; not automatic composition or actual audio model learning.

## Stage existing V16 audio assets on NextGen

On coach@NextGen WSL2, from a dedicated checkout of this exact draft branch/commit, download the already produced V16 WAV zip and save it locally. Then run the repository-owned stage script:

    bash systemia/media-studio/nextgen-music-stage.sh --v16-zip "/actual/path/Evercraft_V16_Register_Corrected_Acoustic_Orchestra_Workprints.zip"

This performs safety tests and 11 real WAV SHA checks and stores 24-bit assets under /home/coach/.local/state/evercraft/music-engineering/v16-registered-sources. It does NOT update a live service, edit resident environment, or create a timer. No Penguin storage is needed.

## Real NextGen staging readback, November 30, 2026

Owner readback: `evercraft-local-organism.service` was running from
`/home/coach/.local/share/evercraft/forge-operator` at
`12a70de4a149a33ab67169fa4fec2c3f80f87067`, with **25** services
and NO company, Worlds, or music child registered in its live supervisor.
This does NOT prove the authoritative company pulse is absent elsewhere.

Owner scan of 46 separate engineering checkouts found the One Body recovery
at `/home/coach/.local/share/evercraft/storage/engineering/one-body-recovery.HT097dfl/repo`.
It is a linked Git worktree (`.git` is a FILE), actual HEAD
`1664fd116b1c4fc668804928e783a3a867b95b7a`, 35 services in the
WORKING tree, with **5 tracked modifications**. Do not reset this worktree.
Neither the earlier pin `6aec295c...` nor the live 25-service checkout
is a valid automatic target for overwriting.

`stage-unified-music-integration.sh` accepts a user-verified `--base-pin`;
it clones that exact local commit into a NEW isolated engineering checkout,
replays the source's staged and unstaged TRACKED modifications there,
and appends the optional music review child. It never modifies its source,
does not import untracked files, and refuses code-file collisions.
Only when the resulting base has precisely 35 services does it produce
a 36-service review-only candidate and run music and company QA.
If untracked files exist, they are excluded and explicitly counted.
This is **NOT** an approved release, authenticated receipt transport,
or proof of a running five-minute music workflow.

Operator call from the reviewed pinned music source checkout:

```bash
bash systemia/media-studio/stage-unified-music-integration.sh \
  --base "$HOME/.local/share/evercraft/storage/engineering/one-body-recovery.HT097dfl/repo" \
  --base-pin 1664fd116b1c4fc668804928e783a3a867b95b7a \
  --output-root "$HOME/.local/share/evercraft/storage/engineering"
```

Synthetic CI verifies that a dirty local 35-service fixture becomes an
isolated 36-service candidate while preserving tracked changes and excluding
untracked files; it cannot assert the actual NextGen sources have passed.
Production deployment and the existing Systemia Core private environment
remain unchanged until separately reviewed and authorized.

## Verified owner-host source integration, December 2, 2026

The earlier example `--base-pin 1664fd...` describes a historical owner-host
revision. The owner later advanced recovery to
`40237968df3141e12559fe61374a8d8a524b002e`, a clean 35-service
committed baseline. Re-running staging against the historical SHA would
correctly halt.

The owner executed the reviewed local stage **twice**, each time from that
same exact clean 35-service baseline plus music source commit
`7ba4c1fe7fc2b5c77d55415d8da023f9726f975d`:

- `music-one-body-integration.4hZVdUTh/repo`
- `music-one-body-integration.4g8ho5lo/repo`

Both readbacks: **35 recovered + 1 optional music = 36 staged services**;
music safety tests 16/16 PASS; company heartbeat continuity tests 11/11 PASS.
Both reported zero source changes, zero live-service restarts, zero new
schedulers, zero production deployments, and **heartbeat transport unverified**.
V16 source WAV custody was verified earlier (11/11) and is staged privately.

These are legitimate NextGen *source integration* receipts, not acceptance of
a live release. The last observed running local organism still used
`12a70de4a149a33ab67169fa4fec2c3f80f87067` and 25 services, with
neither company nor music heartbeat registered. A previously reported
`TRACKED_UNCOMMITTED_CHANGES_INCLUDED=TRUE` on zero dirty paths was a
misleading unconditional diagnostic flag, corrected in the staging script
after these successful runs. The integrated files do not need to be re-staged
solely to correct that label.

**Next approval gate:** establish the currently running and approved One Body
release identity, reconcile other active branches/work, prove a fresh canonical
private company receipt on the intended node, and then admit the optional music
child via the existing private supervisor release path. Do not promote either
staging checkout directly to the live organism.

## Release-admission readback (no live changes)

After the December 2 owner-host proof, we have a verified **36-service
review-only candidate** at
`/home/coach/.local/share/evercraft/storage/engineering/music-one-body-integration.4g8ho5lo/repo`,
based on source commit `40237968df3141e12559fe61374a8d8a524b002e`.
The second candidate `music-one-body-integration.4hZVdUTh/repo` also passed.

The repository now provides a **read-only** source/host gate:

```bash
python3 systemia/media-studio/nextgen-music-release-readback.py \
  --candidate "$HOME/.local/share/evercraft/storage/engineering/music-one-body-integration.4g8ho5lo/repo" \
  --base-pin 40237968df3141e12559fe61374a8d8a524b002e
```

Execute this script from a checked-out, pinned music review source after
independent verification of its Git commit. It checks that the candidate
preserves all 35 existing service definitions and appends exactly one
optional music cycle at 300 seconds; requires the source delta to touch
only allowlisted music files; verifies the locally staged private QA
receipt against its pinned digest and independently hashes all 11 WAV files;
and reads
the actual `evercraft-local-organism.service` PID/CWD, its current
source checkout and private supervisor health. It does not print secret
environment variables or run the candidate.

A separate optional `--company-receipt /ABS/PATH/latest.json` checks
only that a user-designated file is private, fresh and structurally
consistent. **It never certifies transport or identity from unsigned JSON.**
Missing company evidence is a hold, not permission to create a second
heartbeat. The result always reports `release_state=HOLD` and
`production_deployment_authorized=false`; no running service, repo,
scheduler, audio, or state is changed.

The readback is an *admission diagnostic*, not production deployment or
a substitute for reviewing all the other outstanding One Body changes.
The source and private-transport gates must be independently satisfied
before any existing supervisor is updated.

## Existing resident supervisor admission (only after live readbacks)

The approved existing private Fabric/Wing Courier must supply an authentic company heartbeat latest.json to NextGen if that authority is remote. Alternatively, the music worker may read the authoritative private receipt locally if it is actually produced by the admitted NextGen supervisor. This **transport is not established by the draft code**. Do not generate a second company pulse on NextGen to fake it.

After confirming the bridge, installed release and live environment, configure these in the existing NextGen local-organism/Core supervisor through the standard One Body release and private configuration path, not a second unit:

    SYSTEMIA_MUSIC_COMPANY_HEARTBEAT_FILE=/actual/NextGen/private/forwarded/kaidance-company-heartbeat/latest.json
    SYSTEMIA_MUSIC_V16_QA_FILE=/home/coach/.local/state/evercraft/music-engineering/v16-registered-sources/V16_REGISTER_QA_RECEIPT.json
    SYSTEMIA_MUSIC_V16_AUDIO_DIR=/home/coach/.local/state/evercraft/music-engineering/v16-registered-sources
    SYSTEMIA_MUSIC_NEXTGEN_OUT_DIR=/home/coach/.local/state/evercraft/music-engineering/heartbeat

For a verified fresh receipt, one manual read-only probe:

    node systemia/media-studio/nextgen-music-heartbeat.mjs --heartbeat "$SYSTEMIA_MUSIC_COMPANY_HEARTBEAT_FILE" --qa "$SYSTEMIA_MUSIC_V16_QA_FILE" --audio-dir "$SYSTEMIA_MUSIC_V16_AUDIO_DIR" --out "$SYSTEMIA_MUSIC_NEXTGEN_OUT_DIR"

Review heartbeat/latest.json and queue.json for source-readback, hashes, 0 production mutations, 0 render jobs, and 0 publication. Never restart a healthy resident service or replace production checkout based only on the draft PR.

## Status and limits

V16: twelve source note roots audibly confirmed, seventeen registered note events, thirty held notes, eleven workprint WAVs. Not genuine played legato, approved orchestral audio, or finished sound. The heartbeat continuously audits evidence and queues bounded improvements; actually sounding better requires performed phrase recording, harmony revision, and founder listening approval. FindMyPart P0 and other Kaidance priorities remain unchanged.
