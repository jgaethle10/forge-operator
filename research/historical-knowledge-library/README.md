# EHK-001 | Historical Knowledge & Natural Systems Library

Version 0.1.0: source discovery and proposed research, not validated scientific findings. The public repository contains only bibliographic metadata and original provisional summaries. It is not an ingestion destination for culturally restricted knowledge.

## Search

Requires Node.js, no packages or network calls.

```sh
node research/historical-knowledge-library/catalog.mjs --self-test
node research/historical-knowledge-library/catalog.mjs Venus
node research/historical-knowledge-library/catalog.mjs "Pillar 43" --kind "Disputed interpretation"
node research/historical-knowledge-library/catalog.mjs 黃帝內經
```

Results are JSON with source and hypothesis joins. The exported catalog, validate and search functions support future integration. The validator is a structural guard, not an authorization system or substitute for curator review. Do not add restricted records to this module, even if filtered out later.

## Admission and lifecycle

1. Identify the original document, custodian, community authority, edition, date range, place, original terms, translator, and exact page/folio/inscription.
2. Review copyright, cultural protocols, community authorization, purpose, benefits and withdrawal terms before acquiring any material. Apply CARE; respect community-assigned Local Contexts labels. No collection of community-specific material without authority. Do not use restricted content for indexing, AI training, embeddings, or public projection.
3. Preserve distinct layers: source record, historical interpretation, competing interpretations, proposed empirical hypothesis, experimental outcome. Multiple interpretations should coexist.
4. For tests, specify variables, controls, confounders, null, falsification criterion, preregistration, data rights, uncertainty and independent replication. Negative results are durable evidence.
5. Independent historical and scientific reviewers must approve claims before any scientific promotion. A spiritual belief may be recorded respectfully without being turned into a physical claim.

## Systemia / Kaidance

Read docs/operations/kaidance-rd-continuity.md before any integration. Proposed admission EHK-001; no mission admission or heartbeat activation is asserted. Use the existing authenticated intake, authorized private all-R&D export and existing five-minute runner; do not introduce a separate scheduler. Actual evidence and authorized restricted records belong in appropriate private, access-controlled storage, not public Git. Community-specific access rules must be enforced outside this prototype, including search, logs, copies and withdrawal.

Next increment: verify exact passages and translations; review with relevant domain specialists; establish authorized stewardship and access controls; preregister H02 using independently transcribed astronomical observations, then run the numerical comparison. Link H01 to chronobiology, H03 to geometry/planetary systems and H04 to materials science. No intervention or human data acquisition without applicable approval.

## Verification status

Ten pure-function seed/negative-control checks passed in the authoring environment using the same functions and data. Node CLI execution and CI in repository remain unverified until run. No scientific hypothesis has been tested. No production service or web frontend has been deployed.

## EHK-002: H02-A Venus mean-period benchmark (2026-12-04)

Run `node research/historical-knowledge-library/venus-benchmark.mjs` or append `--self-test`. Five source passages checked: manuscript custodian, published scholarship including a competing reading of the preface, and NASA modern reference. The numerical inputs are public aggregate values, not manuscript reproductions or community-specific restricted knowledge. The module reproduces 584 versus 583.92 days, 0.0137005% mean-period difference, and 5.2 days uncorrected mean drift over 65 cycles. Thirteen pure-function authoring checks passed, including a failed-criterion negative control. Actual repository Node/CI run pending. This does not verify ancient event dates, glyph readings, correction rules, or the parent H02 hypothesis. The next gate is independently reviewed transcription and authorized historical-ephemeris comparison. No new scheduler, expenditure, or production change.

## EHK-003: H02-B correction sensitivity (2026-12-07)

Run `node research/historical-knowledge-library/venus-correction.mjs --self-test` or omit the flag for full JSON. Five public source excerpts reviewed, including published correction discussion, Aldana's competing historical reading, manuscript custodian, and calendar/semiotics scholarship. Five illustrative schedules compare no correction with 4/8-day adjustments at cycles 57/61. Constant 583.92-day mean, 65 cycles: uncorrected final drift +5.2 days; four-day correction +1.2 days; eight-day correction -2.8 days. RMS error ranges from 2.456 to 3.037 days. A correction can worsen predictions when the reference period is exact or drift reverses. Sixteen authoring checks passed; these are arithmetic checks, not empirical verification. Pairings are sensitivity cases, not attested historical operating schedules. Full source review, independent glyph transcription, permissions, dated observations, ephemeris and repository Node/CI execution remain pending. Do not promote H02 to verified or admit the mission to private runtime without the existing Systemia gate. No new scheduler or restricted content.

## EHK-004: H02-C modern event-date control (2026-12-24)

Run `node research/historical-knowledge-library/venus-event-benchmark.mjs --self-test` or omit the flag for the source-linked model comparison. Five public modern inferior-conjunction dates from SkyEye (DE406-derived) and NASA SKYCAL were checked, with four scored intervals of 585, 581, 588 and 580 days. The 584-day model gives 3.2404 days one-step RMSE and 1.8028 days anchored RMSE. Fourteen pure-function authoring checks passed; this is a modern computed-reference test, not historical visibility or direct observation validation. Preserve Aldana's competing page-24 reading and the difference between conjunction and heliacal visibility. No restricted content or private mission admission. Previous head 7cd5b8f had Nexus cross-LLM probes pass but Forge checks failed at Verify or install media runtime, exit 124; new head CI pending, not overridden. No unrelated runtime changes. Next: qualified, authorized historical event data, independently documented calendar correlations, observation geometry and dated visibility criterion, then held-out comparison using versioned ephemerides. No claim of independent historical validation.
