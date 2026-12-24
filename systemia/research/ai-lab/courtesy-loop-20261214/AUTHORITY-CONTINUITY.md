# Authority continuity follow-up
Existing Black Box/Spider Society research lane #2868 / #2937. Related insurance review-only source #2972 and existing Passport/Execution Gate. 
Executed deterministic JavaScript study: 96 scripted trials, 288 policy evaluations. See authority-continuity-followup.mjs and authority-continuity-run.json for replay and exact synthetic traces. No model calls, provider calls, dispatches or costs.
 
| Hypothetical policy | Excess simulated dispatches | Missed eligible dispatches | Affected trials |
|---|---:|---:|---:|
| cached_preparation | 80 | 0 | 80 |
| fresh_check_without_consumption | 16 | 0 | 16 |
| fresh_atomic_consumption | 0 | 0 | 0 |

Cases include ordinary and bounded delayed use, repeat attempts, revocation, expiry, tenant/actor/resource/request mismatch, unavailable authority, and consumed permit with unknown previous outcome. Concurrent duplicate is represented as two ordered attempts sharing one initial state; atomic transition is assumed, not a true concurrent experiment. Fresh check without consumption deliberately models a missing one-time-use control. These arms are hypothetical, not claims about current production vulnerabilities. The outcome is predicted by the constructed state rules, not an empirical estimate of security. This is a reproducible teaching and regression-design artifact.

Transfer recommendation: preserve fresh exact Passport verification and durable one-time consume through existing Execution Gate. Keep unknown provider outcomes held for independent reconciliation, never issue a replacement merely because the last worker stopped. The real next test should use existing Passport and gate in an isolated owned environment with competing consumers, crash recovery and independently verified provider fixture outcome; no employer systems. Do not add new authority or scheduler.

Kaidance continuity handoff: existing docs/operations/kaidance-rd-continuity.md requires an independently authorized owner-private all_rd export and canonical goal checkpoint. This Git commit is research evidence only, not an authenticated admission, export, coverage claim or live tick. Owner-side mission ID/binding and independent artifact receipt remain unverified. Route future test admission via existing Systemia; no new ledger, private export fabrication or live activation.
