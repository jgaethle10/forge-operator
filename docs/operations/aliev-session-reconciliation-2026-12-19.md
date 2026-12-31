# AliEV observed-session reconciliation

Review-only source candidate on current main aca65f8007c26f0cc61171abbad8338d4852aaca. Preserve exact previously developed source. #2764 (f3be1cd6113ab7e1c8fec6e092bd5462e7227c79) 8/8 previous workflows; #2759 (6775d115fdf0502a89c1ff59675d14e9cd2c458d) 13/13 previous workflows. Four exact blobs, all absent from pinned main:

- systemia/aliev/collectors/nyc-session-publisher.mjs — ea084d9079e7cf985d06be8be275d877c4cc952b
- systemia/aliev/collectors/nyc-session-publisher.test.mjs — c3cb4f2c8b5e8bfb0cc1d9ccae9a83a44e90ded9
- systemia/organism/kaidance-aliev-session-continuity.mjs — 522cadf55d95d448ff4d4e88079018ea36569783
- systemia/organism/kaidance-aliev-session-continuity.test.mjs — 38a70b96aa52a091a9adc5b4b76567d2935c3709

Reapply only the existing review-only heartbeat/next-action integration and tests, retaining newer inventory and atmosphere changes. Source publisher probe remains a separate bounded GET library, not called by heartbeat. Existing CI only; no added clock, live probe, data ingest, paid source, release or customer contact. Historical 685235 represented sessions, 224 sites, five jurisdictions as of 2026-09-29; not a current observation. Frozen resident source route remains frozen pending authenticated owned-source reconciliation and report-consumption proof.

This candidate overlaps the heartbeat runner/next-action paths with unified continuity #2992 and must be reconciled into that reviewed release before any activation; do not independently install or merge competing runtime candidates. Commercial truth draft #2985 already exists and passed its prior CI; keep it as the commercial review authority, not a newly invented checkout. Older RIVET variants, partner-controlled source, legacy refresh/shadow schedule #1166 and brand/site-plan branches remain separately held for ownership, source parity and duplicate-work review. No claim of complete portfolio recovery.