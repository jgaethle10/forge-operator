# Evercraft Evidence Review — Codegeist 2026

Evidence Review is a read-only Forge UI Kit issue panel for Jira. It recursively reviews visible upstream `blocks` relationships and subtasks, then presents direct and transitive unresolved work, dependency cycles, inaccessible or malformed references, and traversal-budget uncertainty.

The panel calls Jira through `requestJira` as the current user. It has no resolver, storage, trigger, write scope, external API, export, or production dependency. A clear result means only that no blockers were visible in the bounded snapshot; it is never a release authorization.

## Verified engineering state

- Registered Forge application: `evercraft-evidence-review`.
- Development deployment reported at version 2.0.0.
- Jira development installation reported current at app version 2.
- Official `forge lint` reported clean.
- Local graph and presentation suite: run `npm test` and require every assertion to pass.
- Live Jira UI behavior and judge-sharing URL remain gated on authenticated tenant validation.

The source keeps `manifest.yml` private because it contains the registered application ID. `manifest.yml.template` is the canonical public shape. Do not invent or commit an app ID or credentials.

## Local test

```bash
npm test
```

The tests exercise transitive blockers, cycles, permission failures, duplicate references, depth/request/relationship budgets, malformed relationships, and the user-facing state model.

## Development-only deployment guardrail

Use only the dedicated Codegeist development site. Verify the account, destination URL, environment, usage, and installation list before any deploy or install. Do not deploy to production, start paid services, share a judge link, publish a video, or submit to Devpost without founder approval.

## Known boundaries

- The graph recognizes Jira's default English `blocks` / `is blocked by` relationship labels. Custom or localized equivalents fail closed as an incomplete review.
- Jira may omit relationships the current user cannot see.
- Multiple Jira reads are not an atomic snapshot.
- Default limits are 30 issue reads, depth 5, and 250 relationship visits.
- Evidence Review is decision support. It does not verify cryptographic receipts or authorize release.

See `SUBMISSION_DRAFT.md` for the private competition description, judge testing instructions, and demo plan.
