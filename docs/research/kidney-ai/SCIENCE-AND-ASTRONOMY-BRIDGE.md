# Kidney science and astronomy-method bridge

## What the images represent

The nephron is the kidney's functional unit. A glomerulus filters blood; proximal and distal tubules, loops of Henle, and collecting ducts modify the filtrate. Interstitium and blood vessels provide the supporting environment. The cortex contains glomeruli and tubules, while medullary tissue is dominated by tubular structures. An algorithm must therefore know anatomical compartment before treating rarity as suspicious.

Light microscopy is only one view. H&E provides general morphology; PAS accentuates carbohydrate-rich structures and basement membranes; Jones silver improves basement-membrane visualization; trichrome highlights fibrosis. KPMP also exposes other imaging and molecular technologies. A pattern that appears anomalous in one stain can be ordinary stain behavior or a preparation effect in another.

## Ordinary tissue versus technical artifact

| Source | Examples | Control principle |
| --- | --- | --- |
| Biology | glomeruli, tubular segments, vessels, inflammatory cells, fibrosis, sclerosis | Compare within anatomical compartment and across participants; seek expert and cross-modality support |
| Tissue preparation | folds, crush, chatter, tears, freezing effects, uneven thickness | Dedicated artifact labels/gates; never score rejected regions as discoveries |
| Staining | precipitate, uneven intensity, color drift, pen/ink | Stain-aware normalization plus synthetic and real negative controls |
| Scanning | blur, focus bands, tiling seams, dust, compression | Focus maps, scanner-quality checks, acquisition metadata, and perturbation tests |
| Sampling | tissue edge, sparse fragments, repeated overlapping patches | Interior-distance mask, minimum context, and spatial duplicate suppression |

## What astronomy contributes

Astronomical source discovery begins by modeling background and instrument behavior before declaring a faint source. The transferable ideas are:

1. **Robust background estimation:** learn what ordinary tissue looks like within the correct compartment rather than using a single global threshold.
2. **Multiscale transforms:** compare cell-, structure-, and neighborhood-scale evidence, analogous to wavelet or scale-space source detection.
3. **Point-spread/instrument controls:** treat stain, preparation, and scanner effects like telescope/sensor effects that must be separated from signal.
4. **Rare-object retrieval:** rank candidates for experts instead of forcing every patch into a known class.
5. **Active learning:** use expert feedback to improve retrieval while preserving a locked independent test group.
6. **Selection-function accounting:** report which tissue was eligible, rejected, or never sampled so rarity is not confused with pipeline bias.

## Current experimental ladder

- **KIDNEY-001:** hand-engineered, interpretable baseline; three participants; exposes edge and blur failures.
- **KIDNEY-002:** interior-tissue selection, spatial deduplication, stronger focus rejection, larger participant split.
- **KIDNEY-003 candidate:** self-supervised multiscale embeddings trained only on development participants, compared against the interpretable baseline.
- **Expert gate:** a renal pathologist labels ordinary morphology, artifacts, and review-worthy unknowns without seeing model confidence first.
- **Independent gate:** freeze all thresholds, then test on never-seen participants and stains; report abstentions and failures.

## Founder teaching version

The telescope lesson is simple: **something being unusual does not mean it is a new star, and something looking unusual in kidney tissue does not mean it is disease.** First prove the camera, background, and sample did not create the oddity. Then show the oddity repeats in the right biological context, survives independent data, and makes sense to experts.

## Source anchors

- NIH/NLM nephron histology: https://www.ncbi.nlm.nih.gov/books/NBK554411/
- NIH/NLM kidney and glomerulus histology: https://www.ncbi.nlm.nih.gov/books/NBK554544/
- KPMP data types and pathology scoring: https://www.kpmp.org/help-docs/data-types
- KPMP technology inventory: https://www.kpmp.org/help-docs/technologies
- Astronomy source-detection review: https://doi.org/10.1111/j.1365-2966.2012.20742.x
- Multiscale histopathology anomaly detection: https://pubmed.ncbi.nlm.nih.gov/36268071/
- Patient-level uncertainty in digital pathology: https://pmc.ncbi.nlm.nih.gov/articles/PMC9630455/
