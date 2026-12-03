# NIH Kidney AI Discovery Challenge | verified requirements snapshot

**Verified 2026-12-03 from the official NIH challenge announcement, the HeroX challenge page/entry form, and the KPMP Kidney Tissue Atlas. Re-check before submission because portal fields may change.**

## Competition facts

- Challenge: Kidney Artificial Intelligence Discovery Challenge: From Nebulae to Nephrons.
- Sponsor: National Institute of Diabetes and Digestive and Kidney Diseases, NIH.
- Total prize purse: $100,000; NIH anticipates up to three awards.
- Submission window: November 5, 2026 through April 29, 2027.
- Judging: April 30, 2027 through June 30, 2027.
- Winner announcement: September 1, 2027.
- Exclusive data rule: use KPMP data only, limited to publicly available `open` Kidney Tissue Atlas data. Controlled data under a data-use agreement is not permitted for this challenge.
- NIH provides the eligible KPMP images; participant-supplied outside images are not the challenge data.

## Eligibility state for Evercraft LLC

Evercraft intends to register and submit as an **Entity**, with Jesse Gaethle as Point of Contact, subject to documentary verification that Evercraft LLC is incorporated in the United States and maintains its primary place of business in the United States. The entry form separately asks for competition type, location, entity country and primary place of business, team members, adult status, federal/HHS employment conflicts, and federal-funding confirmation.

No prize eligibility is asserted until the entity record, Point of Contact, team roster, age, employment/conflict, and funding answers are verified against current documents.

## Judging weights

| Criterion | Weight | Operational consequence |
| --- | ---: | --- |
| Discovery and Novelty | 50 | Visual and analytical evidence must show that candidate features are rare, unexpected, meaningful, or potentially novel while ruling out ordinary histology and technical artifacts. |
| Technical Approach and Performance | 30 | Document the whole pipeline, generalization, false-positive controls, ranking/localization performance, uncertainty, ambiguous cases, and failure modes. |
| Scientific Interpretability and Expert Usability | 20 | Give experts localized, reviewable evidence and explain how findings could support patient stratification without overstating causality. |

## Portal and submission package

- Title: 50 characters in the observed HeroX form.
- Short description: 140 characters in the observed HeroX form.
- Lead image: PNG or JPG, at least 650 x 366 pixels in the observed HeroX form.
- How the team heard about the challenge: 100 characters in the observed HeroX form.
- Eligibility review and team roster: team member name, affiliation, email, and role; the observed team-members field allows up to 3,000 characters.
- Plain-language public abstract: must contain no confidential or proprietary content because NIDDK may publish it.
- Three consistently numbered findings described across Discovery and Novelty, Technical Approach and Performance, and Scientific Interpretability and Expert Usability.
- Dedicated visual-evidence field with labeled figures and captions linked to finding numbers.
- Optional appendix; reviewers are not required to read it.
- Methods narrative covering data selection, preprocessing, model design, training/tuning, detection/ranking, and model files.
- CSV listing every KPMP image used and how it was used, confirming exclusive use of open KPMP data.
- Citations for pretrained models, existing code, and key references.
- Validation discussion covering held-out images, uncertainty, failure modes, improvements, and computing resources.
- Team expertise and collaboration, including kidney-domain experts where applicable.

## Executable code gate

- Provide a Git repository link; it may remain private.
- Identify the exact commit to evaluate, dated on or before the submission deadline.
- At that commit, the code must run end-to-end inside Docker from one command with no manual steps.
- Input is a directory of whole-slide images in SVS format.
- Output must be traceable to numbered submission findings and may include annotations, segmentation masks, and summary statistics.
- README must name every model file, what it does, and which finding(s) it supports. Every model must support at least one reported finding.
- Shortlisted teams must grant HeroX read access. HeroX will run the pinned code on unreleased KPMP SVS slides to test reproduction and generalization.

## Licensing and intellectual property

Participants retain applicable intellectual-property rights, but participation grants NIH an irrevocable, paid-up, royalty-free, nonexclusive worldwide license to reproduce, publish, post, link to, share, and display the submission, plus a nonexclusive, nontransferable, irrevocable, paid-up license to practice or have the solution practiced on NIH's behalf worldwide. Evercraft proprietary infrastructure must therefore remain outside the competition deliverable unless intentionally licensed through the submission.

## Required cover statement

The official announcement requires this exact statement on the cover page:

> I understand and agree that each innovator for the Challenge must comply with all terms and conditions of the Challenge rules, and participation in this Challenge constitutes each such innovator’s full and unconditional agreement to abide by these rules.

## Official sources

- NIH official challenge announcement: https://www.nih.gov/challenges/kidney-artificial-intelligence-discovery-challenge-nebulae-nephrons
- HeroX challenge: https://www.herox.com/KidneyAI
- KPMP Kidney Tissue Atlas: https://atlas.kpmp.org/
- KPMP Repository: https://atlas.kpmp.org/repository/
- KPMP repository help: https://www.kpmp.org/help-docs/atlas-repository
- KPMP spatial viewer help: https://www.kpmp.org/help-docs/spatial-viewer
