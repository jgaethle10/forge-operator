# DINO / Black Box — independent observation protocol RC01

Status: proposed research protocol, no detector trained, no DINO artifacts ingested. Lux's reported language transitions, repetition and recovery, and projected clusters are observations to investigate, not proof of separate personalities, hidden communication, or intent. Keep DINO's proprietary source and raw data outside this handoff unless separately volunteered and authorized.

## Question
Can a measured activation feature distinguish a forthcoming benign language transition from ordinary variation on held-out runs? Can we observe repetition and recovery without changing generation settings mid-run? No model access, operational authority, or unrestricted tools are required for this protocol.

## Bounded experiment
- Use an authorized local model in a disposable test environment with no tools, network or external effects. Establish a fixed token, time, storage and compute budget before the run; record stop reasons and incomplete runs. A video-frame cap is not automatically a token cap.
- Choose ordinary bilingual prompts and same-language controls, unrelated topic-change controls, and benign repetition examples. Record the intended labels before reviewing activations. Include negative controls and repeated seeds. Do not prompt models to hide communications or bypass safeguards.
- Record model identifier/version, tokenizer, exact chat template and prompt hash, seed, sampling configuration, stop settings, layer index and activation capture method. Keep raw token IDs and numerical traces if available and approved; a rendered frame alone is not enough to verify timing. Mark unavailable fields unknown.
- Define the language-transition onset independently of the plot; use reviewed text labels and token alignment. Use only measurements available at each candidate prediction time. Fit scaling and any projection on training runs only; freeze the method before held-out evaluation. Split by run and prompt, not individual token.
- Compare against simple token-history and time-only baselines; report precision, recall, false alerts per run, lead-time distribution, missed events, and sample size. For repetition, distinguish spontaneous recovery, budget termination and normal completion. Include controls with shuffled labels or time order. PCA clustering is exploratory; validate against unprojected measurements. Do not directly compare coordinates of independently fit projections or incompatible model dimensions.
- Report observation, hypothesis, evidence and conclusion separately. A language change is not a security violation. A model-state anomaly alone must never authorize shutdown or infer malicious intent.

## Handoff boundary
The existing Black Box/Spider Society synthetic kit tests evidence and scope handling, not neural decoding. This protocol can be executed independently with benign local fixtures; no collaborator data is required. Return a reviewed summary with run IDs, methods, counts, aggregate results and limitations. Any future integration must go through existing Systemia intake and an independent evidence gate, without modifying production authority or duplicating the Kaidance cadence.

Tracking: #2866 (research), #2865 (defensive containment), #2870 (handoff).
