# Research disclosure review (source-only)

This generic policy evaluator uses synthetic tests only. It is not an authorization service, an ownership determination, legal advice, or a deployed release gate. It never grants dispatch or external release authority.

The existing Systemia/Kaidance research continuity lane remains the integration point. No new scheduler, remote call, publication path, or competition submission is introduced. Keep real evidence and reviewer identities in an owner-approved private evidence store; do not commit them here. Authenticate reviewer assertions and verify artifact, agreement and dependency digests against the private evidence store before consuming this evaluator's result. A candidate is only eligible for a separate owner decision; a trusted execution gate must independently validate the exact artifact, destination, obligations, required deliverables and authorization before any external action.

A changed artifact, agreement, dependency manifest, release kind or destination invalidates the bound review. Missing ownership, legal, confidentiality, safety, privacy or patent review holds the candidate. Preserve applicable obligations and deadlines; review is not permission to omit required deliverables.

Run `node --test tests/research-disclosure-review.test.mjs`. Before any runtime integration, require CI, authenticated private evidence, existing execution-gate integration and resident readback. No release, license or deployment is authorized by this source checkpoint.
