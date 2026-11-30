# Fallen Music / NextGen heartbeat lane

Status: staging only. Production admission and NextGen activation NOT verified.

- Company five-minute Kaidance heartbeat stays authoritative on Penguin. NextGen is a compute/storage worker that reads an authentic, fresh, private company receipt. There is no duplicate company scheduler.
- Existing Systemia Core resident-services.json gains one optional, default-disabled 300-second cycle: kaidance-music-nextgen-review. Core automatically disables it until its private input bindings are configured.
- Worker: systemia/media-studio/nextgen-music-heartbeat.mjs. Source proof tests: tests/nextgen-music-heartbeat.test.mjs. No network, model calls, code writes, rendered audio, service control, outreach, or publication.
- Input: authoritative company heartbeat latest.json younger than 15 minutes, and V16_REGISTER_QA_RECEIPT.json. Optional 11 WAV files: hashes verified once on change. The approved 35s piano SHA256 630efc0e8206ec7a6f4f0dac41634ab2a34da7f518f9f90be0b339b4e5a2015e remains immutable and untouched.
- Output to private NextGen state: latest.json, queue.json, state.json. Every accepted company tick is deduplicated. Source drift and stale/missing receipts halt the cycle. Priorities: raw audio custody, genuine performed legato/transitions, founder listening against protected piano, and sourcing 30 held score events. Review-only; not automatic composition or actual audio model learning.

## Stage existing V16 audio assets on NextGen

On coach@NextGen WSL2, from a dedicated checkout of this exact draft branch/commit, download the already produced V16 WAV zip and save it locally. Then run the repository-owned stage script:

    bash systemia/media-studio/nextgen-music-stage.sh --v16-zip "/actual/path/Evercraft_V16_Register_Corrected_Acoustic_Orchestra_Workprints.zip"

This performs safety tests and 11 real WAV SHA checks and stores 24-bit assets under /home/coach/.local/state/evercraft/music-engineering/v16-registered-sources. It does NOT update a live service, edit resident environment, or create a timer. No Penguin storage is needed.

## Existing resident supervisor admission (only after live readbacks)

Approved private Fabric/Wing Courier must already forward authentic company heartbeat latest.json from Penguin to NextGen on the existing five-minute cycle. This **transport is not established by the draft code**. Do not generate a second company pulse on NextGen to fake it.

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
