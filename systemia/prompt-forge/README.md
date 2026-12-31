# Prompt Forge: persistent company intelligence loop (first vertical slice)

Prompt Forge is an intelligence interface, not a second orchestration or execution authority. The founder can enter through an eventual authenticated Evercraft page, ChatGPT via the reviewed GitHub carrier, or another approved interface. Closing an interface never means canceling an admitted mission. Actual pause, revocation, cancellation and emergency stop must remain explicit controls.

## Reuse, not parallel infrastructure

- Existing NextGen Kaidance company heartbeat is the only company clock; Penguin does not acquire a second heartbeat.
- Existing Kaidance next-action report nominates one evidence-bound review candidate; Prompt Forge validates its exact decision digest and freshness. No source text or provider credentials are fed into prompts.
- Existing Systemia goal-runtime, goal-store, capability-runtime and durable-dispatch persist the two planning turns (draft then critique). Goal completion means only that both private draft receipts exist, not that the nominated company work is done.
- Existing Raven loopback gateway is the sole inference route in this experiment. Requires Ollama, exact configured model, local_only, no external actions, no credentials returned. No hosted provider fallback.
- Existing GitHub is canonical for reviewed source and sanitized evidence. No private prompts or responses are published.
- This is not a new agent scheduler, executor, website deployment, OpenAI API binding, Codex session or unrestricted tool access.

## Default-off owner admission

The existing heartbeat CLI calls the sub-lane only on newly committed ticks. CI and duplicate ticks are inert. The owner must independently review the current actual NextGen resident release, then provide a private regular 0600 file ~/.config/evercraft/prompt-forge-local-planning.json, in a 0700 owner-controlled directory, with exact fields:
schema=evercraft.prompt-forge.local-planning-policy.v1, enabled=true, decision_ref (exact current sha256 decision), expected_model (existing locally served Ollama model), token_file (existing protected Raven token within home), expires_at (future timestamp). No live policy or credentials are supplied by this PR. Do not grant new privileges to force a green test.

First admitted tick creates the private goal. Each subsequent newly committed tick can make at most one local inference call, with a 45-second request timeout, exact durable attempt fencing, and a private append-only intent and output record. Second turn consumes the first draft only after verifying its hash against the goal receipt. If the nominated decision changes or expires, the previous session remains preserved and no further calls are made; re-admission is required. Disabling the policy prevents new turns, not guaranteed cancellation of already-in-flight inference. No automatic retries of uncertain outcomes. One approved decision and two turns only, not yet unrestricted continuous planning.

## Shared session readback

The owner-local readPromptForgeSession function returns a revision-bound projection of the existing persisted goal and both private draft receipts. It validates the immutable decision projection, goal binding, draft hashes and receipt references, and refuses a concurrent revision change. Reading never starts work or calls a model. A future Home/Prompt Forge/ChatGPT transport must independently authenticate and authorize the read, and render all draft text as untrusted content. No public endpoint or browser authentication is supplied. The policy and token are rechecked just before inference; a changed policy holds the precommitted attempt for reconciliation rather than replaying it. Closing an interface is separate from pausing the policy or reconciling an in-flight attempt.

## Acceptance and next increments

1. Synthetic contract tests and existing heartbeat CI. Verify no new schedules, no external execution, no provider spending.
2. Reconcile into actual resident release lineage and explicitly commission one local two-turn session. Observe physical receipts on separate committed ticks with the browser closed.
3. Recover actual Prompt Forge prototype source; add a private authenticated owner UI via existing Identity/Passport, rendering drafts as inert text. Add explicit pause/resume/cancel and founder input with revision-bound state. Do not treat a chat message as a grant.
4. Add event-driven session selection and an owner-defined global turn/concurrency/time budget; support multiple turns per cycle only after bounded resource and recovery tests.
5. Add optional Codex/OpenAI provider adapters only after approved authentication, eligibility and cost gates; maintain local operation when external providers are unavailable.
6. Add separate Systemia Intake/Passport admission for proposed actions, existing execution adapters and independently verified result feedback. Do not let model drafts supply approval, command strings, dynamic code or self-certify work. Reuse existing #2982 GitHub carrier for external connectivity where appropriate.

Current release truth: source-only candidate, no deployed website or physical model invocation verified. The two-turn planning loop is a narrow proof of persistence, not the full self-sustaining company loop.
