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