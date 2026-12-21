# Property services intake, independent estimator verification and spatial bridge

Pinned main e9491486f4e4795e2e6069691c8029c119aa2537. Source-only draft. Reuse #1695 Havenly intake (8/8 historical CI), #1274 EPS independent route gate (10/10) and #1363 Kennedy geometry ingress (7/7). All 12 original paths checked absent at pinned main. Eleven exact blobs and one adapted EPS workflow (original df932d49b1bed3a907652e27914debc342df347c; explicit manual-only guard for live smoke). Add isolated PR/manual-only Kennedy CI exercising the existing actual World Engine parser, avoiding shared Visual Desk workflow overlap with #3001. No new runtime scheduler.

- .github/workflows/havenly-private-intake.yml — cb96e61b248e70aa3f92e4671dad46dcb1d42fd2
- systemia/havenly/README.md — e55b56216913a0c452824985764c9e29a9984766
- systemia/havenly/public-quote-intake.mjs — 07f15478b9d74d44f929a53604a022be55d0f64d
- systemia/havenly/public-quote-intake.test.mjs — 6b43906bfe2d7eaffc7d4407b1268e02e21811b0
- scripts/eps-sales-owned-route-gate.mjs — 53f8faa2e3fffc15d9e7883705e24b0e920fdeec
- systemia/migrations/base44-exit/eps-sales-release-contract.md — 7a1052e73ac72b377acbf9004ddde56f84e0f03e
- tests/eps-sales-owned-route-gate.test.mjs — dea1c86bf83b80cf8b4688be7ac5d0d2f7b0d782
- systemia/graphics-command/KSS_EXTRACTION_README.md — 08ccd43be7753f3f9c4b69dceaadb1ceaca8416c
- systemia/graphics-command/kss-spatial-ingress.mjs — 1dbd451c0056e8d2e1976967934aee13ef9c6971
- systemia/graphics-command/kss-spatial-ingress.test.mjs — 641ce796902436fe1b4e1efe07e9263c6355e649
- systemia/graphics-command/kss-world-import.test.mjs — 84d460d96450e2de6d4b2188451f0fa5632e0a5b

Havenly is contract-only: private raw payload and fingerprint, no authenticated intake, storage or delivery. Treat fingerprints as private linkable data; supplied actor, external event ID and receipt timestamp are not verified authority. Public design #1664 passed 11/11 historical CI, remains separate pending brand/founder approval, no new live route. EPS RC3 private ZIP d4aac5feb227668303c1f0f76d25a564dd3607daa3fc192cdf8a06ef3a90030a has six historical local tests; not recovered here or exposed. Existing independent smoke gate is not proof of authentication, persistence, physical phone, actual pricing, backup restoration or deployment. No private ZIP ingestion or public probe in this change.

Kennedy bridge handles synthetic already-adjudicated metric geometry and preserves source/rights declaration, not professional survey, engineering or permitting; rights require external verification. Existing importer systemia/world-engine/fallen-geometry.ts blob 3a41055cbf7a0c66535e1e9f96b491e0b49f2b84 exports geometryFromFallenAsset. No GPU render or real property import. #2312 independent KSS/Site Planner source (6/6 historical CI) and #2582 actual pixel receipt producer remain distinct. #2669 Kennedy review intake (28/28 historical CI) overlaps unified Kaidance supervisor/runner reconciliation; defer shared modifications to #2992/#2995/#2997 consolidation, not a new heartbeat. Original generic solver recovery remains incomplete; do not equate this bridge with the original solver.

No customer data, prices, binding estimate, booking, payment, provider mutation, deployment or spending. Combined current-main CI pending.

## Geometry CI setup repair
Run 50698827492, job 156442738941, failed at npm ci (EUSAGE: no package-lock.json or npm-shrinkwrap.json), before either geometry test executed. Match existing Visual Desk npm install setup; no tests removed or weakened, no dependency lockfile introduced. Fresh CI required.

## Kennedy quality contract reconciliation
Preserve original producer and fixture test from #2582 b1a287cf7f6420a0b9bb3547eacba2e41e6df675 and original isolated consumer from #2669 455a72b04083d6894ba04d6ae3c25c29f135e500. All four original source/test paths checked absent on main. Three exact blobs: products/kennedy-space-station/emit_kaidance_quality_receipt.py 768d62944b4da67c0ae09ee84ab569884e16657b; products/kennedy-space-station/test_kaidance_quality_receipt.py 0fcd69b4acb517de2311d91652272284d0693c03; systemia/organism/kaidance-kennedy-quality-review.mjs d3f4a18fafaaf6d2e9b17ac0fb84c852ae3496a7. Consumer unit tests derive from 570bbde269dab8311b8bd8634117d4c46c941218. Original resident integration test remains on #2669, not run in this isolated candidate since shared runner changes are deliberately deferred. Retain all three isolated classifier tests, add actual Python-to-Node fixture contract test (fresh digest, stale time, tampered payload, held authority). CI does not render any real PDF in this slice; the fixture contains minimal PDF markers, not raster proof. Original full render and UI suite remains in #2281 → #2312 → #2582; do not treat this subset as their replacement. Producer validates supplied QA metadata, not independent producer identity or a signed media-bound raster receipt; content hash alone is not trusted provenance. Do not activate based on fixture results. No new scheduler, private receipt transfer, site data or execution.
