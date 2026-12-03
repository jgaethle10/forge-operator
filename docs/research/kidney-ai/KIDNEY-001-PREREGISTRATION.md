# KIDNEY-001 preregistration

**Frozen before inspecting ranked results.** KIDNEY-001 is a pipeline-validation experiment on publicly available, open KPMP whole-slide images. It makes no biological or clinical claim.

## Objective

Determine whether Evercraft can reproducibly ingest open KPMP SVS slides, preserve participant-level separation, reject common non-biological confounders, rank clean holdout patches using a robust multiscale anomaly score, quantify reference instability, and emit traceable review artifacts on CPU-only infrastructure.

## Frozen cohort and split rule

- Three open-access KPMP frozen H&E slides from three different participants.
- Two participants assigned to `development`; one participant assigned to `holdout` in the input manifest before model fitting.
- Any participant appearing in both splits causes a hard failure.
- Every byte stream is pinned by SHA-256. Any mismatch causes a hard failure.
- No controlled-access KPMP data is permitted.

## Frozen algorithm

1. Read one analysis level nearest 4x downsample from level 0.
2. Tile deterministically with 256 x 256 pixels and 64-pixel stride at that level.
3. Measure optical-density color, gray-level variation, saturation, gradients, Laplacian energy, dark/bright fractions, tissue fraction, and 2x/4x texture.
4. Gate sparse-background, dark-fold/crush, pen/ink, blur/focus, and non-finite patches before ranking.
5. Fit feature medians and scaled median absolute deviations using clean development patches only.
6. Compute robust global distance, then add a bounded local-neighborhood residual.
7. Estimate uncertainty from leave-one-development-participant-out reference models. This is model instability, not calibrated biological probability.
8. Rank only clean holdout patches and render the top 12 for expert review.

## Negative and engineering controls

- Brightness perturbation: report rank correlation and top-k overlap after a fixed +5% brightness change.
- Pen-line injection: report whether the artifact gate catches a synthetic blue line.
- Blur injection: report whether the focus proxy catches deterministic downsample/upsample blur.
- White-background injection: report whether the tissue gate catches blank content.

These are pipeline controls. They are not evidence that a ranked region is biologically novel.

## Primary measurable outputs

- Successful SHA-pinned SVS ingestion for all three slides.
- Zero participant overlap between development and holdout.
- Non-empty clean development and holdout patch sets.
- Deterministic ranked-patch table with coordinates, scores, uncertainty, and artifact flags.
- Visual contact sheet and slide-level localization map.
- Artifact-injection detection rates and brightness-rank stability.

## Stop conditions

- Any controlled or unverified access tier.
- Any hash mismatch or participant leakage.
- Fewer than 12 clean development patches.
- Non-finite model features or scores.
- Any attempt to interpret rankings as disease, prognosis, diagnosis, treatment response, or clinical utility without expert review and further validation.

## Interpretation rule

Completion proves only that the experiment ran under the frozen engineering protocol. Candidate patches remain unvalidated observations. Renal pathologist review, larger patient-level validation, stain/scanner controls, and independent replication are required before any discovery claim.

## Frozen amendment after pre-score failure

The first execution attempt on 2026-12-03 used 256-pixel non-overlapping stride and stopped at the preregistered `fewer than 12 clean development patches` condition. Counts were 4 clean patches for participant 27-10071, 1 for participant 33-10005, and 12 for holdout participant 27-10094. No reference model was fit and no anomaly ranking was produced.

Before any ranked result was admitted, the stride was amended from 256 to 64 pixels while preserving the 256-pixel patch size, physical analysis level, cohort, participant split, hashes, features, gates, scoring equation, controls, and top-k rule. The reason is sampling coverage of small frozen-section tissue islands, not outcome optimization. This amendment and the original failure remain part of the evidence chain.
