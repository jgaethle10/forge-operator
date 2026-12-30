# Harbor and Clip distribution reconciliation

Source-only candidate on main f20708c259d9449b0f3eb0914dfef846bfabbf46. Preserve original Harbor revision-fence #2954 head a6ff6f3ce033ed9074873e6dea349ffb72723a3e (9/9 prior CI) and Clip YouTube held-upload readback #2941 head dd47d2e2c7dc36669a10d522af123e2c2a436f41 (7/7 prior CI). Four new paths are absent on main; all three modified predecessor blobs match current main exactly. Retain existing path-triggered CI and existing claim implementation. Seven byte-identical original files:

- .github/workflows/harbor-gravity-story-gate.yml — c6b9f30a266e2a966c0d782313e898744f7281fb
- systemia/distribution/harbor/PUBLICATION_REVISION_FENCE.md — d5f1ca09ab617e255172f2636b42f530f2e16a8f
- systemia/distribution/harbor/publication-revision-fence.mjs — afbbf557c3dd5fd44dadb99bc97baf43fb1fe02a
- systemia/distribution/harbor/publication-revision-fence.test.mjs — b6607f8171dbbd2479e4b9c841b5b026fd56cec5
- systemia/distribution/harbor/receipts/eod-006-20261214.json — 9ec63a9442e7fb85d9fd9654a38872598581410e
- systemia/clip/youtube-publisher.mjs — 718bf8d2915bb764c5960ab145201a7052d7f472
- systemia/clip/youtube-publisher.test.mjs — 706a3318ccb65422b30e355c7365c19588a7cda2

The revision fence is offline admission only: stable package/Page, approved revision, exact ordered content digest, previous-attempt holds, readback qualification. All publishers and revision writers still need a common owner-controlled atomic ledger/lock; do not interpret READY_FOR_ATOMIC_CLAIM as permission to publish. EOD-006 is a historical observation reported by Harbor, not a new provider verification or authenticated claim import.

YouTube reconciliation is explicit opt-in read-only observation using known remote ID, expected channel, local request and media digest binding, private durable claim and observed processing/privacy status. It does not independently verify uploaded media bytes or all remote metadata, resolve the claim, grant publication authority, or retry uploads. No live provider calls.

Journal pickup #2949 passed 15/15 historical CI, but its exact head returned a content-fetch 404 during this review; hold without reconstructing from memory. #2255 Facebook pickup (8/8 prior CI) remains separately preserved pending review of shared claim integration; do not create another executor. #1861 Journal homepage restoration had a visual QA failure (10/11 prior CI); no stale archive promotion. #2722 editorial candidate remains held for approval and actual current issue verification. No new scheduler, live publication, credential changes, grant installation, customer delivery, or spending. Combined current-main CI required.