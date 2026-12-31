# Fallen Studios / Graphics Command production reconciliation

Review-only current-main candidate at f20708c259d9449b0f3eb0914dfef846bfabbf46. Reuses previously developed commercial jobpack #1690 (9/9 prior workflows), exact-master Signature gate #2567 (9/9) and evidence visual compiler #2947 (6/6). Nine new paths were absent at main; the four modified predecessor paths match the exact current main blobs, so retain the original changes without replacing newer source. Keep the current Visual Desk workflow and its Harbor/Radar coverage; reapply only original production receipt checks and targeted tests, and add the existing evidence visual suite. No new scheduler or renderer.

- #1690 systemia/graphics-command/production-mesh.mjs — e78d48e4924405593dbfc1a2a9d41cf1e8644c57
- #1690 systemia/graphics-command/production-mesh.test.mjs — 62b1bf3b2a1502a116fa7f8c4da6fafa9868e790
- #1690 systemia/graphics-command/build-commercial.mjs — 78a014eea2cc9fe245ffe816ffff3cb4ab37a572
- #2567 systemia/media-studio/FALLEN-SIGNATURE-STANDARD.md — 5a68ec4822024c6a0b2f08395204e4f6bef41882
- #2567 systemia/media-studio/fallen-signature-gate.mjs — c6b9f22dd18f21e23e02626e73064a505dfa5349
- #2567 systemia/media-studio/fallen-signature-gate.test.mjs — 645386364471516b3b5cc4d6a4874a9cd9a99058
- #2567 systemia/media-studio/customer-commercial-gate.mjs — 1b5b5903e58be122bed50b0b418e820ec12a6c57
- #2567 systemia/media-studio/customer-commercial-gate.test.mjs — 5ad9a64e3319bca771264363504e354d5535497c
- #2567 .github/workflows/fallen-commercial-audio-lab.yml — 1ab96d0905e0699137531157fc72e014b52c4b36
- #2947 systemia/media-studio/evidence-visual-batch.mjs — fa2d2faedb32ec3a544c52998f0056c30e53cfcc
- #2947 systemia/media-studio/evidence-visual-batch.test.mjs — 18be1b37fe435dbf2d234de9fd6303e342e1abb9
- #2947 systemia/media-studio/evidence-visual-examples.json — d7ac8edae5c0f6dc65883fe59fe384109bc83f04
- #2947 systemia/media-studio/evidence-visual-preview-receipt.json — 600bd42b9a303f3f8ad79f93935b5f3a1d4e49d0

Commercial jobpack produces preproduction evidence, not customer-ready media. Final-master Signature review gates technical acceptance, not actual publication or delivery; caller-supplied human-review evidence is not independently authenticated here. Evidence visual examples and preview receipts are historical candidates, not new research or independently verified claims. No customer assets, actual master rendering, voice generation, provider calls, spending, dispatch or production activation. Combined CI and integration proof required. Preserve #2922 native World Forge (35/35 prior CI) separately; it is already a reconciliation, not another editor to build. #1569 Visual Floor dailies has overlapping jobpack changes and a prior plumbing failure; preserve it for semantic review, not a wholesale merge. Do not separately merge overlapping predecessors.

## Visual Floor and shot dailies reconciliation

Prior #1569 38ed408f2cea62c9fdb7d49bcccca9db3f9c3d2a: six of seven historical workflows passed; plumbing gate failed. Preserve eleven absent original blobs including the existing PR/manual-only CI, no timer. Reapply the original planFloor work order and missing human-review gate to the current 14-role council and scoped source identity registry; do not import the stale ten-role council, global module inventory or family/cartoon changes. Current jobpack tests and specimen CI assert the shared work-order digest and shot IDs; actual dailies require a separately rendered matching MP4. No artistic approval or release authority; review IDs and input frame evidence are caller asserted, not authenticated. No real media decoded during this edit; synthetic decoding is queued in hosted CI. The original local file evaluation still needs independent input/receipt authority review before any operational release.

- .github/workflows/evercraft-visual-floor.yml — d86d7bbe7b2c7d8126b34f0d979c1ddd1163a682
- .github/workflows/visual-floor-shot-dailies.yml — 729b8a6a15d8dd086b55dc0997daa5fa563c36c0
- scripts/visual-floor/README.md — 4a59a1b04ef7b628d5ecd4fd1f1f1cf5f72c92ac
- scripts/visual-floor/SHOT-DAILIES.md — ab4c7249d701772d9a1790c6884ece3f83eaf64a
- scripts/visual-floor/frame-audit.py — dfa3c6835940ce683dfbd80b7ccf496105356ccf
- scripts/visual-floor/requirements-shot-dailies.txt — 5c975b03b8db83d5b1f8f7a8065746fbfa86d21b
- scripts/visual-floor/requirements.txt — d1f7213a33dde88c9586321b615f20c09eb0c506
- scripts/visual-floor/shot-dailies.py — 60f0059546ccaa67456ebfc06a7def998a750492
- scripts/visual-floor/test_shot_dailies.py — 8fcea3c25eb2ca34deabeefde361aae18f62232c
- scripts/visual-floor/visual-floor.mjs — db526abfe40429395cca87df419e05868892200e
- scripts/visual-floor/visual-floor.test.mjs — 8bb694d406e5fcb4f67e7252f882dbb81b57d2d6

Music #2666 head d12ae2f8b64339a6d9db8e363453391309974635 has prior recorded owner-host integration: two Dec 2 isolated 36-service candidates, 16/16 music and 11/11 company tests, 11 source WAV custody checks; not verified live. Its later branch has 23/25 CI with supervisor and observatory failures. Do not restage those assets or duplicate the existing optional worker. Reconcile the actual current unified release #2992 and private heartbeat transport before activation. Old fixed 35-service staging assumption is historical, not a current admission rule.
