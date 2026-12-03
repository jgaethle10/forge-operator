# NIH Kidney AI submission readiness tracker

**Competition submission remains unauthorized.** This tracker separates completed infrastructure from evidence that still needs scientific and founder approval.

| Requirement | Current state | Evidence / next gate |
| --- | --- | --- |
| Title (50 characters) | Draft | `Kidney Atlas Anomaly Discovery Engine`; freeze only after findings exist |
| Short description (140 characters) | Draft | Artifact-aware multiscale ranking of rare patterns in open KPMP slides with explicit uncertainty and expert review |
| Eligibility and entity | Hold | Verify Evercraft LLC US incorporation, US primary place of business, entity POC, roster, adult/conflict/funding answers |
| Public abstract | Hold | Must contain no proprietary information and must describe only expert-verified findings |
| Three numbered findings | Not established | KIDNEY-001 produced engineering evidence, not a biological finding |
| Discovery and novelty | Not established | Needs rarity controls, ordinary-histology controls, expert confirmation, and independent replication |
| Technical approach | Baseline exists | Artifact-aware WSI pipeline, participant holdout, hashes, negative controls, and failure receipt exist |
| Performance | Incomplete | No labeled discovery truth; blur rejection and brightness stability are insufficient |
| Scientific interpretability | Incomplete | Localized candidates exist; renal pathology review and biological context do not |
| Visual evidence | Engineering only | Contact sheet and slide map exist; current top candidates are edge-confounded |
| Dataset provenance CSV | Pilot complete | Three open KPMP slides, participant roles, source URLs, package IDs, and SHA-256 hashes recorded |
| Prior models / references | Partial | No pretrained model in KIDNEY-001; GEMS transfer boundaries and scientific sources recorded |
| Executable software | Baseline complete | Python pipeline, requirements, Dockerfile, one-command interface, and tests exist |
| Docker reproduction | Pending verification | Build and run container against fixtures and a public SVS input directory |
| Unreleased-SVS generalization | Future gate | Shortlisted-code gate; requires pinned exact commit and HeroX access |
| Independent validation | Not started | New participant cohort and frozen KIDNEY-002+ protocols required |
| Expert review | Not started | Renal pathologist first; nephrologist and spatial-omics expert follow as evidence warrants |
| Final founder approval | Required | No submission, publication, clinical claim, or external outreach is authorized by this tracker |

## Proprietary separation

The competition repository may contain only the minimal reproducible research pipeline, declared models, documentation, and evidence required to reproduce numbered findings. Systemia orchestration, Kaidance company controls, Decision Lab internals, proprietary confidence engines, commercial systems, and unrelated Evercraft code remain outside the submission deliverable.
