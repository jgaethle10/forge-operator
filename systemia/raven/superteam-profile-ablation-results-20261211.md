# Profile component ablation: observed results
2026-12-11. Research only. Source a469eb3203a234c0c3a3ad2be1ad5a5d75674811; run 9e0a6074-2833-421e-bfe6-c71835e326bc; local evidence basename profile-ablation-YZnrPm. Founder transcript reports self-test pass, 192 trials, no inference errors or paid provider calls. Raw evidence not independently accessed.
| Arm (common, name, mandate) | Strict /24 | Format candidate | Wrong token |
|---|---:|---:|---:|
| 000 | 16 | 0 | 8 |
| 001 | 16 | 1 | 7 |
| 010 | 16 | 0 | 8 |
| 011 | 18 | 0 | 6 |
| 100 | 10 | 6 | 8 |
| 101 | 6 | 7 | 11 |
| 110 | 10 | 6 | 8 |
| 111 | 6 | 7 | 11 |
Total strict 98/192, format candidates 27, wrong-token candidates 67. Common text off: 66/96 strict, 67/96 including candidates; on: 32/96 strict, 58/96 including candidates. Across 96 paired comparisons, common text off alone passed 34 times, on alone never passed. Identity name on alone passed 6, off alone 4; mandate on alone passed 5, off alone 11. These are descriptive matched comparisons, not independent observations. All 48 negative trials in the Kaidance, Maple and Sable domains (16 per domain) failed under every arm, so even minimal prompting does not suffice for these fixtures. Full profile 111 strict negative answers 1/12; 011 6/12. The pilot cannot separate wording, prompt length, or interactions among individual common clauses; no conclusion about effectiveness of actual runtime safeguards. No claim that historical identity is restored or any agent commissioned.
## Engineering implication and next test
Separate model proposal from deterministic evidence adjudication on synthetic typed fixtures. Keep governance outside the prompt as independently enforced controls, not as a removed runtime safety boundary. Evaluate a mock, pure, no-I/O decision evaluator for exact receipt revision, duplicate keys, payment settlement and load bounds. Test wrong/missing/malformed facts, unknown task type, unsupported model answers and disagreement. The evaluator must abstain on invalid input and never create an action authorization. Compare independently labeled expected outcomes; separate deterministic solver accuracy from model accuracy and do not attribute deterministic success to the model. Future held-out multi-step tasks, length-matched common-clause ablation and relevant-memory controls remain outstanding.
