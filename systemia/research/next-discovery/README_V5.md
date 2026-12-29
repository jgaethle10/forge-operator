# Next Discovery V5: portfolio evidence ledger

V5 is a standard-library-only local ledger for multiple Evercraft research programs. It separates historical imports from prospective plans and observations, and it keeps project provenance and missing measurements explicit.

## Capabilities

- Pre-execution plan, external-anchor reference, observation and separate review events.
- Historical imports permanently marked non-prospective and ineligible for policy learning.
- Provenance classes for owner terminal transcripts, owner files, system receipts, external sources, synthetic simulations and chat-host execution.
- Resource vectors for wall time, CPU time, bytes read/written, micro-dollar cost and energy. Unknown remains null, never zero.
- Rejection of held candidates, over-budget recommendations, observations without a prior anchor, mismatched projects, unselected work and invalid timestamps.
- SHA-256 event chain, POSIX advisory writer lock, no-follow file opening and private 0600 ledger files.
- Project-separated report with historical and prospective outcomes and resource totals kept in separate buckets.

## Historical seed

The optional seed script imports three explicitly historical records: owner-pasted KIDNEY-002K and KIDNEY-002K-B feasibility outcomes, and the V4 V3-package regression replay performed on the chat analysis host. The kidney data retains the overlapping-grid caveat. The V4 replay is not represented as NextGen runtime evidence. All imported records remain review-pending, non-prospective and ineligible for policy learning. Owner-terminal transcript references are unhashed and unauthenticated.

On a private Linux/WSL directory:

    umask 077
    mkdir -m 700 -p "$HOME/.local/state/evercraft/next-discovery"
    python seed_owner_reports_v5.py "$HOME/.local/state/evercraft/next-discovery/portfolio.jsonl"
    python portfolio_ledger_cli_v5.py verify "$HOME/.local/state/evercraft/next-discovery/portfolio.jsonl"
    python portfolio_ledger_cli_v5.py report "$HOME/.local/state/evercraft/next-discovery/portfolio.jsonl"

The seed script refuses to seed a non-empty ledger.

## Verify

    python -m unittest -v

No third-party packages are required. Tests use synthetic fixtures and temporary local files; they do not read private research datasets or contact external services.

## Limitations and safety

This is an isolated engineering ledger, not a production authority. Hash chaining is not a digital signature or tamper-proof custody. A GitHub anchor URL is a reference, not proof that the external page was independently fetched. Reviewer identity is asserted, not authenticated. No automatic model training, policy promotion, scheduling, resource admission, data acquisition or execution is implemented. Scientific information gain and counterfactual utility remain unmeasured. Cross-domain transfer is not inferred from a shared schema.

The writer lock requires POSIX flock, suitable for WSL/Linux. Distributed concurrency, crash recovery, signed attestations and live Systemia admission remain out of scope.
