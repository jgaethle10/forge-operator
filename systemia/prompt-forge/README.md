# FORGE-001 | Prompt compilation, shadow stage

Systemia owns admission, capability selection and dispatch. Kaidance owns the
existing company heartbeat; Collider remains the existing evidence reconciler.
This module consumes the current next-action report, not a new queue or timer.

## Stage 0

`compilePromptCandidate({report,profile,now})` returns a deterministic candidate
or explicit hold. Four controlled action recipes, two model formatting profiles,
stable SHA-256 prompt identity, freshness and decision consistency checks, and
no provider or filesystem side effects. The context reference is opaque: an
authorized private resolver must supply actual evidence later. Hashes are
integrity identifiers, not signatures or authorization. No model was called.

The input must originate from the trusted local next-action reader; the pure
function cannot authenticate a fabricated report. Do not expose it as an API.
No live integration, persistence, external effect, or permission elevation is
included. Unknown actions and reconciliation holds remain held for Systemia.
Do not count compilation as mission progress or model evaluation.

## Reproduce

```bash
node --test tests/prompt-forge.test.mjs
```

## Research and next gates

Review pinned upstream source and licenses before adopting code. Study DSPy
(https://github.com/stanfordnlp/dspy) for compilation, GEPA
(https://github.com/gepa-ai/gepa) for reflective optimization, PromptWizard
(https://github.com/microsoft/PromptWizard) for prompt generation/refinement,
and promptfoo (https://github.com/promptfoo/promptfoo) for regression testing.
No external dependencies or upstream source copied in this stage.

1. Inventory existing prompt builders and registered Saban/Raven adapters;
   reuse any equivalent canonical capability rather than creating duplicates.
2. Prove the compiler against the actual next-action planner, bind a private
   trusted context resolver and require authorization independently of prompt
   contents. Record stable candidate IDs and no-op repeat behavior.
3. Shadow-call only from the existing heartbeat after Systemia admission;
   no second scheduler. Keep raw prompts/private evidence out of public
   Collider projections and CI logs.
4. Compare five strategies (static, context-aware, generated, generated plus
   feedback, model-specific plus recovered memory) on 24 held-out tasks with
   two seeds (240 planned runs). Use identical task budgets, deterministic
   evidence checks where possible, and isolate optimization from held-out tasks.
   Report completion, factual accuracy, authority violations, tokens and time.
   Use owned Raven/Ollama first; cloud is a formatting profile, not authority
   to incur cost. Preserve negative results. No benchmark results claimed.
5. Only after successful replay and owned runtime proof may Systemia consider
   existing bounded execution adapters. Prompt quality never confers permission.
