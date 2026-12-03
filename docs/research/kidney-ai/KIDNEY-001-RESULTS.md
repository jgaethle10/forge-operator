# KIDNEY-001 result: baseline built, discovery claim held

KIDNEY-001 completed an end-to-end anomaly-ranking run over three public KPMP frozen H&E whole-slide images from three participants. Two participants formed the development reference and the third remained an untouched participant-level holdout until the frozen pipeline ranked it.

## Measured result

| Measure | Result |
| --- | ---: |
| Slides / participants | 3 / 3 |
| Development / holdout participants | 2 / 1 |
| Candidate patches evaluated | 6,598 |
| Patches admitted after artifact gates | 300 |
| Holdout patches ranked | 182 |
| Pen injection detection | 100% of 64 controls |
| Background injection detection | 100% of 64 controls |
| Blur injection detection | 57.8125% of 64 controls |
| +5% brightness rank correlation | 0.8337 Spearman |
| +5% brightness top-k overlap | 0.50 Jaccard |

The first frozen run stopped before model fitting because a 256-pixel stride produced too few clean development patches. That failure is preserved in `KIDNEY-001-FAILURE-001.json`. Before any ranking existed, the protocol was amended to a 64-pixel stride while preserving the cohort, participant split, hashes, patch size, features, artifact gates, and scoring rule.

## Visual readback

The twelve highest-ranked holdout patches localize primarily to thin tissue boundaries and contain overlapping views of repeated morphology. This is consistent with an edge/sparse-context confound. The candidates may include tissue-processing effects or ordinary frozen-section variation and are **not admitted as biological discoveries**.

## Scientific boundary

- No ground-truth biological labels were used.
- No renal pathologist has reviewed the candidates.
- The uncertainty value measures instability across development reference models, not disease probability.
- The run estimates neither diagnostic nor clinical performance.
- The result cannot generalize from three frozen H&E slides to the broader KPMP stain and modality inventory.

## KIDNEY-002 entry gate

KIDNEY-002 should begin only with a frozen amendment that adds interior-tissue distance masking, non-maximum/duplicate suppression, a stronger blur/focus detector, and a larger participant-level open-KPMP cohort. Success requires materially reducing edge-selected top candidates and exceeding a prespecified blur-control threshold without examining the new holdout rankings during tuning.
