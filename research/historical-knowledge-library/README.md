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
