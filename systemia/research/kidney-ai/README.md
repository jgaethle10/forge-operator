# KIDNEY-000 / KIDNEY-001

This directory is Evercraft's competition-deliverable research surface for the NIH Kidney Artificial Intelligence Discovery Challenge: From Nebulae to Nephrons.

The current executable is **KIDNEY-001**, a CPU-only, artifact-aware multiscale anomaly-ranking baseline. It is intended to establish a reproducible floor and review workflow. It does not claim a novel kidney feature, clinical significance, diagnosis, treatment relevance, or expert validation.

## Boundaries

- Accept only manifest rows explicitly marked `open` and hosted at the KPMP Atlas download endpoint.
- Refuse any participant that appears in both development and holdout splits.
- Verify every input file by SHA-256 before reading pixels.
- Treat background, dark-fold/crush, pen/ink, and blur/focus signals as artifact-review gates.
- Fit the robust reference distribution on development participants only.
- Preserve uncertainty and limitations; never convert an anomaly score into a biological probability.
- No autonomous HeroX submission, external outreach, clinical claim, or publication.

## One-command container execution

Build the image once:

```bash
docker build -t evercraft-kidney-001 systemia/research/kidney-ai
```

Then the research run itself is one container command:

```bash
docker run --rm \
  -v "$PWD/input:/input:ro" \
  -v "$PWD/output:/output" \
  evercraft-kidney-001 \
  --input-dir /input \
  --manifest /input/manifest.csv \
  --output-dir /output
```

The code consumes SVS slides and emits:

- `summary.json`: status, patient-level split counts, artifact gates, controls, limitations, and evidence references.
- `provenance.json`: exact input rows, verified hashes, software versions, slide metadata, and parameters.
- `ranked_patches.csv`: every analyzed patch, its features, artifact flags, score, uncertainty, and reliability.
- `top_patches/*.png`, `holdout_top_candidates.png`, and `holdout_map_*.png`: review-only visual evidence.

## Why the astronomy transfer is scientifically useful

Astronomy searches for rare sources against a background that changes across space and instruments. KIDNEY-001 transfers the useful discipline, not a superficial metaphor:

1. **Robust background model:** median and median absolute deviation replace a fragile global mean.
2. **Multiscale measurements:** texture is measured at native, 2x, and 4x scales.
3. **Local residual:** a globally unusual patch receives additional weight only when it also differs from nearby tissue.
4. **Artifact vetoes:** obvious non-biological causes are labeled before ranking.
5. **Holdout search:** the reference is learned without the held-out participant.
6. **Uncertainty and abstention:** reference instability is reported instead of hidden.

The founder-level explanation is simple: we first learn what ordinary-looking tissue measurements are on separate people; then we ask which clean regions on a person the system never learned from are most unlike that reference and unlike their immediate neighborhood. Those regions become questions for experts, not answers from the model.

## Current KIDNEY-001 limitations

The initial pilot uses three small open frozen H&E slides from three participants. That is enough to prove input handling, separation, ranking, controls, and evidence output. It is not enough to establish novelty, generalization across stain types, or biological meaning. The next scientific gate is renal-pathologist review and expansion under a frozen protocol to more participants and stains.
