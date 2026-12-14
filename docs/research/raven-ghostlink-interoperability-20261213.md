# Raven / Ghostlink interoperability study (2026-12-13)

Status: proposed, offline contract experiment only. No relationship, integration,
external node admission, provider activation, or live inference is established.

## Source pins

- Ghostlink MIT repository revision [0225fa1](https://github.com/rwilliamspbg-ops/Ghostlink/tree/0225fa1c8be1fc974dfb5d37926c4885aedcba24), [API reference](https://github.com/rwilliamspbg-ops/Ghostlink/blob/0225fa1c8be1fc974dfb5d37926c4885aedcba24/docs/API_REFERENCE.md) and [benchmark notes](https://github.com/rwilliamspbg-ops/Ghostlink/blob/0225fa1c8be1fc974dfb5d37926c4885aedcba24/docs/BENCHMARKS.md).
- Evercraft [Raven gateway](https://github.com/jgaethle10/forge-operator/blob/8c0e53213177452368130caef220161c204f9b75/systemia/raven/inference-gateway.mjs), pinned main 8c0e53213177452368130caef220161c204f9b75.

The documented Ghostlink interface accepts bearer authentication, a single
prompt represented as a user message, and returns a chat completion. Its
stateless endpoint documents that it consumes the last message only. Raven
currently dispatches single bounded prompts, but its OpenAI adapter uses
Responses and explicitly restricts the origin to api.openai.com. Do not
relax that restriction or substitute credentials. Ghostlink needs its own
reviewed provider boundary. Its benchmark notes distinguish capacity
splitting from usable generation throughput; transport benchmarks are not
generation benchmarks.

## Experiment GL-RAVEN-001

The standalone test models only a proposed request/response contract using
synthetic data. It has no production import and no network access. Reject
unknown or wrong model, malformed completion, ambiguous choices, partial
finish, and oversized or empty output. This deliberately stricter proposed
policy is not an assertion that the upstream server enforces it.

Next owner-reviewed stages: inspect upstream implementation at the pinned
revision; use an isolated locally owned endpoint and dedicated inference-only
credential (no admin keys); verify model listing before any prompt; use
one synthetic prompt only after explicit admission; independently compare
provider output, timing, worker evidence, resource usage and Raven receipt.
Hold on failure, do not fall back to paid or remote inference. No third-party
node enrollment, tool calls, workspace access, private data, or public bind.
A response receipt is not hardware attestation, model integrity or proof of
correct computation. Compare same model/quantization/settings in repeated
single-node and split-node runs; measure end-to-end throughput, latency,
memory and network traffic. No performance claim without physical results.

Run: node --test systemia/raven/ghostlink-contract.research.test.mjs
