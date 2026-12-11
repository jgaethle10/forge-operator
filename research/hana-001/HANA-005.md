# HANA-005 | Archive handoff and fail-closed ingestion (2026-12-07)

Current draft: PR #2793; source-only; no production authorization.
Fresh curl attempt to the pinned Zenodo archive failed DNS (exit 6). Zero raw anatomy bytes acquired. No anatomical results.

Changes:
- acquire-forearm.py accepts --local-archive to avoid dependence on live download. Existing publisher MD5, ZIP member size/path guards and SHA256 generation apply equally. Adds observed timestamp and acquisition mode.
- acquisition-manifest.mjs compares original receipt with separately supplied rehash metadata, detects mismatch, unsafe paths, duplicates, absent OBJ and invalid mesh bounds, rejects false unit/frame admission. 12 new authored JS synthetic checks passed in ChatGPT tool. No actual archive used. This is metadata consistency, NOT cryptographic attestation of host or data.
- replay-fixtures.mjs combines 66 prior/current JS checks, 1,600 simulated trials, and Python acquisition self-test in one offline command. Committed source, NOT executed as a combined suite. Python patch also not executed here. No CI status asserted.

## NextGen owner handoff
Use reviewed checkout of existing branch. No new timers, no service restart, no new paid inference. First run offline:
    node research/hana-001/replay-fixtures.mjs

After existing Systemia research admission and permission for the source download, choose NEW output directories outside repository in existing owner-private parent. Example (set OUT and RECHECK to different nonexistent paths under that parent):
    python3 research/hana-001/acquire-forearm.py --out "$OUT"
    python3 research/hana-001/acquire-forearm.py --local-archive "$OUT/forearm_model.zip" --out "$RECHECK"

The two receipts provide separate reads of archive and members. Compare both via verifyManifest by constructing inventory from RECHECK receipt, and calculate MD5 from actual RECHECK archive bytes independently, not from a claimed field. Preserve SHA256 and publisher MD5. Never accept owner path or receipt alone as attestation. No rights expansion, no annotation, registration or clinical inference. Real geometry review must follow (units, specimen provenance, mesh validity, labels, coverage and independent point localization). Forearm dataset is not a vascular/nervous atlas; separate same-frame upper limb source required before any primary hypothesis test. No patient data.
