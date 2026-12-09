# Neuralese Observatory | Synthetic pre-event prediction canary

Research only, coordinated through Systemia #2260, existing security #2865 and DINO #2866. Reuse canonical agent DNA/Identity/Passport and One-Body #2416; no parallel registry, scheduler or runtime.

Run from repository root: `node --input-type=module -e "import {selfTest} from './research/neuralese/synthetic-communication-canary.mjs'; console.log(JSON.stringify(selfTest(),null,2))"`

Initial evaluation in a JS harness (13 assertions passed): 400 synthetic training trajectories, 800 held-out trajectories, 188 true positives, 378 true negatives, 22 false positives, 212 false negatives; balanced accuracy 70.75%, constant baseline 50%, permuted-training-label control 49.75%. 188/200 injected observable transitions flagged; 0/200 deliberately unobservable transitions flagged; 22/200 novel benign trajectories flagged. No real model or neural tensor was measured. Synthetic scores cannot establish actual detection efficacy, security, calibrated confidence or cross-model transfer. The permutation control is one seeded trial, not a significance test.

The fixture gate only returns a decision against harness-provided trusted data; it does not authenticate or enforce a live action. Unknown identity/representation holds; revoked or out-of-scope action denies independently of the prediction. Production requires authenticated Passport proof, independent verification and actual worker-boundary enforcement. Do not connect this research code to live tools.

Next: authorized local model trace instrumentation; record model hash, chat template, emitted token IDs, stopping rules, layer and sample index. Reproduce simple arithmetic output with template/stop controls, then independently labeled held-out prompts and cross-model evaluation. Keep private traces on owned infrastructure; no public raw collaborator data. Existing DINO report describes final-layer representations, not proof of inter-agent communication. No deployment or spending authorized by this document.
