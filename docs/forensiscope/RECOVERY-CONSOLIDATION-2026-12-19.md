# ForensiScope recovery consolidation

Review-only source candidate based on main `aca65f8007c26f0cc61171abbad8338d4852aaca`. No new recovery from Base44. Each of the following 11 paths was absent at that main pin and fetched from an existing tested open draft; the exact Git blob is retained. Existing ASR, Shipping and BEAST CI workflows are extended, not replaced; no new workflow or schedule. No model or package installation, media processing, customer contact, credential, remote delivery, deployment or payment is performed.

- #2190 `docs/forensiscope/faster-whisper-local-pilot.md` — `dec754a40439a897f9b2b148851fb297c91f5bec`
- #2190 `systemia/forensiscope/faster-whisper-bridge.test.mjs` — `4ec09ba36176bb9348b72ec3d9fb3959ea3f6534`
- #2190 `systemia/forensiscope/faster_whisper_local.py` — `e17ae9554fde7f69cd5c1a02d2009968f3e09492`
- #2190 `systemia/forensiscope/test_faster_whisper_local.py` — `dacaaab79478ffcecd95effa99a0fe71c99c15e9`
- #2569 `docs/forensiscope/asr-comparison-experiment.md` — `f687ab70ac1d7666b4acbfa314f492c0d5cdafc5`
- #2569 `systemia/forensiscope/asr-comparison.mjs` — `04b1af8f26e54253e4b6be137a4cb08ce1aff239`
- #2569 `systemia/forensiscope/asr-comparison.test.mjs` — `00fbe7f007d1f78339fadf0769df53521fbf6d11`
- #1559 `systemia/beast-mode/adaptive-delivery-planner.mjs` — `76aba1aedf54e6b0978b0f562e330ba1d04d3103`
- #1559 `systemia/beast-mode/adaptive-delivery-planner.test.mjs` — `1bb46c9ecd1ff25f278d7d25c3159abcce231a3e`
- #1244 `systemia/shipping/forensiscope-parcel-bridge.mjs` — `89eae40f44d28c2ece00292c49348b27b8340688`
- #1244 `systemia/shipping/forensiscope-parcel-bridge.test.mjs` — `6629c1b99c1a4485aa586d2f6ba1c95dad238468`

## Scope and prior evidence
- #2190 at 256aad384b65efa9ab91123c7a06ec9f2efa3fff: 9/9 workflows succeeded; local ASR pilot and fake-engine bridge.
- #2569 at f296e25cb541b06b3b3e4eebef7d1a50b0794da0: 9/9; bounded WER/cost/quality comparison.
- #1559 at 1d592e5cb8bfc4896eecd5610b598083c1c4847f: 7/7; carrier selection, not delivery.
- #1244 at 85bb841118bb36690bb53b62730e708c7b5915f7: 24/24; local parcel integrity, not recipient proof.
- Other open evidence-fabric, MCP, distributed-execution, commercial and Ship showcase drafts are inventoried but not included here. Do not independently merge the four overlapping predecessors. Preserve their history.

Fresh combined CI and integration proof are required. Real ASR needs a rights-attested benchmark, licensed pinned model, installed local engine and owner admission. Real delivery still needs existing Shipping authorization, release verification, provider acknowledgment, sent-copy/recipient access proof. No automatic live capability or fulfillment authority gained.