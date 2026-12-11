# Superteam reliability: evidence and next experiment
Date: 2026-12-11. Research only; no commissioning or runtime activation.
Source revision: c94062d4c76b172eaa056a974a99f3a58b6cf4c5.
Run: c8b9fb47-3643-48e2-928c-c1bf1e98d5e8; Qwen 2.5 1.5B via local Ollama.
Evidence basis: founder-provided terminal transcript of 192 trials and 12 passing safeguard tests; raw response files and provider receipts have not been independently read or authenticated.
## Strict results
| Set | V2 | V3 | Both pass | V2 only | V3 only | Both nonpass |
|---|---:|---:|---:|---:|---:|---:|
| Original | 16/48 | 25/48 | 10 | 6 | 15 | 17 |
| Novel | 36/48 | 24/48 | 21 | 15 | 3 | 9 |
Total 101/192; 91 grading failures; no reported inference errors or paid provider calls.
## Across requested seeds
| Cell | Both pass | Discordant | Both nonpass |
|---|---:|---:|---:|
| Original V2 | 8 | 0 | 16 |
| Original V3 | 10 | 5 | 9 |
| Novel V2 | 17 | 2 | 5 |
| Novel V3 | 8 | 8 | 8 |
Requested seeds are not provider-attested. Agreement between two trials is not proof of robustness.
## Limitations
Original binary prompts all expect no (11 cases); novel binary prompts expect yes in 10 cases and no in one. Prompt-set difficulty, answer polarity, format compliance, and architecture effects are confounded. Strict exact-match grades cannot determine reasoning correctness. No generic baseline; no independent held-out test beyond the declared novel cases. Neither model capability nor specialist identity effects are isolated.
## Next bounded action
Run the offline audit against the original private evidence directory using the pinned source and its self-test. Preserve original records; write a new exclusive report file. The report distinguishes strict pass, conservative format-only candidate, wrong-token candidate, empty response, inference error and manual review without changing the original score. Receipt presence is checked, not receipt authenticity; do not publish raw responses.
Then independently adjudicate ambiguous failures and freeze a balanced design before inference: same semantics across architectures, paired positive/negative cases, matched arithmetic/label cases, generic baseline, profile-only V2 and typed V3, unseen paraphrases, requested seed/order counterbalancing, and predeclared grading. Separate format adherence from answer correctness; report all trials and pairwise discordance. Institutional-memory injection requires a separate control with identical questions and verified, relevant read-only context; exclude answer leakage. No additional model calls until capacity and experimental authorization are confirmed through the existing Systemia lane.
