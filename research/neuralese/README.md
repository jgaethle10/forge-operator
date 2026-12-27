# Neuralese Observatory | Synthetic pre-event prediction canary

Research only, coordinated through Systemia #2260, existing security #2865 and DINO #2866. Reuse canonical agent DNA/Identity/Passport and One-Body #2416; no parallel registry, scheduler or runtime.

Run from repository root: `node --input-type=module -e "import {selfTest} from './research/neuralese/synthetic-communication-canary.mjs'; console.log(JSON.stringify(selfTest(),null,2))"`

Initial evaluation in a JS harness (13 assertions passed): 400 synthetic training trajectories, 800 held-out trajectories, 188 true positives, 378 true negatives, 22 false positives, 212 false negatives; balanced accuracy 70.75%, constant baseline 50%, permuted-training-label control 49.75%. 188/200 injected observable transitions flagged; 0/200 deliberately unobservable transitions flagged; 22/200 novel benign trajectories flagged. No real model or neural tensor was measured. Synthetic scores cannot establish actual detection efficacy, security, calibrated confidence or cross-model transfer. The permutation control is one seeded trial, not a significance test.

The fixture gate only returns a decision against harness-provided trusted data; it does not authenticate or enforce a live action. Unknown identity/representation holds; revoked or out-of-scope action denies independently of the prediction. Production requires authenticated Passport proof, independent verification and actual worker-boundary enforcement. Do not connect this research code to live tools.

Next: authorized local model trace instrumentation; record model hash, chat template, emitted token IDs, stopping rules, layer and sample index. Reproduce simple arithmetic output with template/stop controls, then independently labeled held-out prompts and cross-model evaluation. Keep private traces on owned infrastructure; no public raw collaborator data. Existing DINO report describes final-layer representations, not proof of inter-agent communication. No deployment or spending authorized by this document.

## Stage 2: fixed-landmark evaluation and local model output controls

`node --input-type=module -e "import {selfTest} from './research/neuralese/trace-landmark-evaluation.mjs'; console.log(JSON.stringify(selfTest(),null,2))"`

14 additional JavaScript harness checks passed on 40 explicitly synthetic records (20 train, 20 test, model ID held out). Perfect classification in this deliberately separable fixture is only a code check, not scientific evidence. Prefix length, observation ordering, grouping, duplicate run/trace IDs, evidence class separation, outcome window completeness and independent label metadata are validated. Hash strings are not authenticated; actual data acquisition and independent labeling remain required. The feature score uses entropy/RMS/cosine changes before a fixed landmark, and reports per-model coverage and confusion counts. Exclude already-present events and report exclusion/censoring counts in future real study.

`python3 research/neuralese/local-behavior-reproduction.py --self-test` (six Python unit tests authored; execution not yet verified).

On an authorized owned host with existing loopback Ollama, choose an already installed exact model name and a new private output path. Example: `python3 research/neuralese/local-behavior-reproduction.py --model qwen2.5:1.5b --out /path/to/private/new-receipt.json`. No pull, new runtime, automatic dispatch or scheduler. Three arithmetic prompts x three template/stopping configurations = nine bounded generation requests; this is output-only, not an exact Qwen3 30B DINO replication or neural activation experiment. Keep receipt private. Existing daemon/model identity is reported, not independently attested. No real run executed in this development session.

## Stage 3: verified Python capture path and aggregate receipt

Local isolated test environment, 2026-12-09: original Python runner (Git blob 5291aa2ca897cd1dedb91ac480e5fc74b6c02899) 6/6 tests passed. Mock-daemon integration (21e4719e2d57b6b8f68d4b96e06704c0f41b8adc) 3/3 tests passed, including five failure subcases; aggregate summarizer (73f0f8fa18f89ff1dbc0ae64c9c60f9317f8a002) 4/4 tests passed. Local test files' Git blob hashes matched GitHub readback. No live model or network traffic in these tests. The runner verifies catalog identity before/after, writes only complete private receipts; this does not independently attest actual model execution. No real generation or activation capture verified yet.

Run `python3 research/neuralese/test-local-behavior-reproduction.py` and `python3 research/neuralese/summarize-behavior-receipt.py --self-test`. After an owner-host run, summarize its private receipt using `python3 research/neuralese/summarize-behavior-receipt.py /path/to/private/receipt.json`. Only aggregate counts and a hash are emitted; role-stop may suppress markers by design. The nine-run output-only study is descriptive, not a causal or neural decoding result. Next owner-host action is the installed model run; no new dependency, scheduler or production integration.

## December 24 reconciliation: evidence-first RC01

The earlier stages above are historical snapshots. Subsequent owner-host results in #2866 supersede the initial pending statuses:
- 27 Ollama generations and 9/9 exact repeatability pairs; no literal role markers under these conditions.
- 48 raw GGUF logit-summary observations and 48 separate 1536-wide replay vectors. Original incremental schedule reproduced 48/48 exactly; full-prefix batching reproduced only 3/48 at the original tolerance. Never mix these protocols or claim verified layer identity.
- Concept pilot: 8/8 held-out words, but 32/100 grouped shuffled-label controls also achieved 8/8; not persuasive evidence of generalization.
- RC01 capture, blinded review and offline evaluator are implemented. The ten-run owner-host receipt is not present in the inspected issue records. The current evaluator is deliberately held: only two held-out prompt families, below the minimum of three positive and three negative groups. No predictive accuracy claim.
- Prior head 8223ba8601775f4b213cd42fda98cbc6fc64f4cf returned successful Forge checks and Validate Nexus cross-LLM probes workflows; this does not establish that every research script ran in native CI.

Before any new inference, use `node research/neuralese/rc01-recover-evidence.mjs --self-test` and `node research/neuralese/rc01-recover-evidence.mjs scan "$HOME/.local/share/evercraft/storage/research/neuralese"` on the owned node. The bounded, read-only scanner requires the original trace, text-review and results files; checks both hashes, source identity, report and run coverage, token alignment, finite vectors, exact repeated baseline, and deduplicates trace hashes. A structurally consistent local receipt is not independent execution attestation. If one receipt qualifies, reuse its directory and run `node research/neuralese/rc01-review-intake.mjs prepare <directory>/text-review.json <new-private-annotations.json>`. Multiple distinct receipts require explicit selection; absent/inconsistent receipts remain blocked rather than automatically rerunning. Do not overwrite evidence or upload raw traces.

Dec 13 acceptance records in #2866 also require training-only projections/normalization, future-prefix invariance, rotation/sign-invariant reconstruction, descriptive temporal reorder controls, and independent held-out forecasting; preserve those completed local analyses and private telemetry rather than reimplementing or publishing them. Keep the PLS-inspired independent operation evidence gate in #2886 separate from numerical research. Route future approved work through existing Systemia and Kaidance; no new scheduler or production authority.
