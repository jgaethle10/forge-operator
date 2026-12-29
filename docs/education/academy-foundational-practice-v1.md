# First principles before tools | foundational practice companion v1
Refs #2712, #2790, #1873 and #2695. Founder direction Dec 7: prioritize transferable mathematical, physical, scientific and systems reasoning while retaining computing literacy. This is a review-only teaching companion to the existing shared evidence catalog v2026-12-05.3, not another curriculum registry, learner application, assessment service or paid offer. Do not project this companion automatically. Existing lesson IDs below are anchors for review; the catalog owner decides whether to extend lessons or add genuinely distinct units after reconciliation with current main. No changes to existing UI, research runtime or scheduler.

## Teaching cycle
Observe → define variables and units → predict without AI → calculate or model → use AI/software to implement if helpful → test → explain disagreement → transfer to a new context.
Use phone, paper or ordinary calculator first. Code is still taught: reading, tracing, modifying, testing, data structures, computational cost, security and ownership. Do not equate AI access with understanding, or lack of advanced math with lack of ability.

## Ten small practice exercises
All quantities below are invented for learning; none represents actual Evercraft operations, measured geology, medical evidence or commercial results. No physical electrical experiments, field deployment, customer work or sensitive information is needed.

| Exercise / project context | Independent problem | Answer and reasoning | Transfer / existing anchor |
|---|---|---|---|
| Units / Atlas | A fictional vehicle travels 1,200 m in 60 s at constant speed. How far in another 30 s? | 20 m/s; 600 m, assuming unchanged speed. | Unit checking and model assumptions; EC-FOUND-001 |
| Energy / Compute | A hypothetical 50 W computer operates four hours a day for 30 days. Energy use? | 0.05 kW × 4 h × 30 = 6 kWh. This excludes other equipment; cost requires a tariff. | Resource budgets; EC-SYS-005 |
| Geometry / Reality Engine | Perpendicular offsets are 3 m and 4 m. Straight-line distance? | sqrt(3²+4²)=5 m in Euclidean geometry. | Spatial modeling; EC-FOUND-001 |
| Signals / Earth Pulse | Four synthetic sensor values: 2, 4, 6, 8. Mean? Is the mean evidence of an earthquake? | 5; no. Need calibration, units, baseline, noise controls and independent observations. | EC-RES-007 |
| Probability / quality testing | Ten independent trials each have a 10% chance of failure. Chance of at least one failure? | 1−0.9^10 ≈ 65.13%; independence is an assumption. | EC-ENG-002 |
| Base rates / research | In 1,000 fictional cases, 100 have a condition. A classifier flags 90 of these and 90 of the remaining 900. What share of flagged cases actually have the condition? | 90/(90+90)=50%. Sensitivity is 90%, not the answer. Fictional nonclinical task. | EC-RES-011 |
| Logic / Systemia | A task may proceed only if permission AND a valid test are present. What if only one is present? | HOLD. Construct all four truth-table cases and verify. | EC-SYS-005 |
| Economics / Remote Ops | Hypothetical contribution before fixed costs is $25 per order; fixed cost $1,200. Compare 80 and 60 orders. | $800 and $300 after stated costs; no guarantee of demand or complete profit. | EC-OPS-012 |
| Bottlenecks / FindMyPart | Three serial steps can process 12, 5 and 9 cases per hour. What is the steady-state upper bound? | 5/hour assuming one pass per case and no other constraints. More capacity at step one alone cannot raise this bound. | EC-PART-006 |
| Experimental controls / Living Infrastructure | Synthetic paired baseline values 10,12,8; candidate 14,16,12. Mean paired difference? What does it establish? | +4 in the supplied units; three identical differences do not prove a causal effect, generalization or real material performance. | EC-MAT-010, EC-RES-007 |

For each, ask the learner to name one assumption, one possible failure and one new scenario where the principle transfers. After independent attempt, allow an AI explanation or small script; compare against the learner's reasoning. Do not require uploading the worksheet.

## Pilot: measure learning, not artifact volume
Adult voluntary introductory cohort; target 10–20 participants is a planning assumption, not enrolled learners. Offer accessible text/audio and calculator alternatives; reasonable accommodations remain available during independent assessment. No AI during the first reasoning attempt and delayed transfer assessment; use AI during practice. No employment credential or work eligibility decision based on this pilot. No collection of unnecessary personal data. Any research use of learner results requires separate consent, review and an appropriate privacy/retention plan.

Baseline: three short unfamiliar problems (units, probability, logic), with parallel but different questions at immediate post-test and 7–14 day follow-up. Four rubric dimensions each 0–2: correct model/assumptions, valid reasoning and units, numerical/conceptual result, explanation of limits. Maximum 8 per problem. Score independent work separately from AI-assisted output. Record hint usage and time only with consent. Predefine missing-data handling: report denominator and attrition; never silently replace missing tests with zero or exclude low performers. Report paired changes, spread, and limitations, not a causal claim from a small uncontrolled pilot. If comparing lesson methods, use predeclared allocation, equivalent practice time, and parallel assessments; avoid withholding useful instruction permanently. Evaluate whether students can explain, detect errors and transfer, not just reproduce an answer.

## Integration acceptance
- Existing #2790 catalog/generator and #1873 shared learning foundation remain the owners; no second progress store.
- Existing Engineer Learn → practice → My work path; only add approved content after current-main reconciliation and browser tests, preserve device-first workflow and Home navigation.
- Existing Fallen production contract for media; no generated footage or voice claimed here.
- Optional paid education, independently scoped compensated work, and revocable compute consent remain distinct.
- No production change, enrollment, survey, commercial assignment, or research collection authorized by this companion.

Authoring arithmetic/logic checks: ten exact or tolerance-based assertions matched expected values in isolated JS evaluation; not learner results, repository CI or live release. Educational content and pilot protocol require review before use.
