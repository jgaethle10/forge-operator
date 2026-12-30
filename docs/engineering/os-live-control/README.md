# OS Live Control: synthetic interaction sandbox

Refs #3011 and draft #3012. Test-only, independent from any production adapter.

From the repository checkout:
```sh
node docs/engineering/os-live-control/sandbox-model.test.mjs
node docs/engineering/os-live-control/sandbox-planner.test.mjs
node --test docs/engineering/os-live-control/session-contract.proof.mjs
cd docs/engineering/os-live-control
python3 -m http.server 8765 --bind 127.0.0.1
```
Open http://127.0.0.1:8765/sandbox.html locally. Stop the server with Ctrl+C. Do not expose the server to LAN/public access. No installation, provider credentials, or host-input permission needed.

Start session → propose next → apply proposal, or run the four-step mock workflow. While a proposal is pending, press Stop, Human takeover, Escape, or Change mock view. Observe the pending action disappear and the mock application remain unchanged after cancellation. Start a new session explicitly to run again.

22 deterministic model assertions passed against the same model and test functions before committing. Browser UI interaction and timing have not yet been verified in an actual browser; 850 ms is an illustrative delay, not measured latency. Local loopback preview is not deployed or remotely accessible. No model, live capture, native input, production grant, or persistence. The opaque in-memory ticket is a fixture mechanism, not authentication.

Remaining: exact archive/hash and private Systemia mission reconciliation; review actual authority interfaces before implementing any real adapter. No changes to existing runtime or heartbeat.

## Structured observation planning
The automatic run now requests a mock provider proposal from a reduced synthetic application-state observation. The planner checks session epoch, view revision, action kind and current state again after awaiting the reply. Late replies after stop, takeover, changed view, expiry or cancellation are discarded. The provider is deterministic and receives no raw title or screen/audio. Cancellation is cooperative; this does not prove native asynchronous input cancellation, model inference, or real image understanding. 22/22 additional planner assertions passed in the isolated JS test environment before the model/test files were committed. Browser validation, exact remote test execution, and latest CI remain pending.


## Browser acceptance gate
On an authorized development machine with Python Playwright and Chromium already available, run `python3 docs/engineering/os-live-control/browser-proof.py --chromium /path/to/chromium` (omit the flag for an already provisioned Playwright browser). The harness starts a temporary loopback-only server and checks manual/automatic tasks, Stop, Takeover, Escape, view change, restart, layout, runtime errors and external requests at desktop and mobile viewport sizes. No install or network service required beyond loopback. On Dec 22 the four browser source files were independently reconstructed and Git blob hashes matched head 67090068cbb430a83f8f8c588bdfb0b8d354d49b exactly. Chromium 144.0.7559.96 could not navigate to the loopback preview due to ERR_BLOCKED_BY_ADMINISTRATOR. No behavior assertions executed; browser proof remains blocked, not failed application behavior or passed validation. The revised harness classifies this as startup/environment blockage. Latest harness has not been executed. Do not circumvent environment restrictions. Previous head's Forge checks and Nexus cross-LLM probes both completed successfully, but neither establishes browser or desktop certification.


## Synthetic pixel grounding fixture
Run `node docs/engineering/os-live-control/sandbox-visual.test.mjs`. A generated RGB frame contains a single exact-color marker representing the next simulated action. The locator independently scans pixels for a complete, unique marker, rejects ambiguous/occluded/invalid frames, and reports a bounding box and center. The automatic sandbox run now uses this fixture provider, and its canvas displays the synthetic marker and detected box. The provider receives structured mock state and generates its own pixels; it does not observe a captured desktop, interpret natural images, or execute pixel-coordinate input. 23/23 isolated fixture assertions passed before committing the corresponding functions and tests. Browser integration and exact remote checkout test execution remain unverified. No native input, screen/audio capture, external model, device authority or deployment. No new runtime or scheduler.


## Existing Forge CI browser gate
The draft PR now uses the existing Forge checks Chromium/Playwright installation, with a branch-scoped acceptance step and a three-minute step timeout. No new workflow, runner, scheduler or provider is introduced. The Node browser runner (`node docs/engineering/os-live-control/browser-proof.mjs`) uses an ephemeral loopback-only allowlisted fixture server and rejects external page requests. It checks 18 behaviors across two viewport sizes, including a screenshot of the actual rendered synthetic canvas decoded independently in a blank browser page. Only the screenshot hash and marker pixel count are retained in the CI log, not image bytes. This still tests synthetic marker perception, not general desktop vision or real-device input. Previous head 8dd823c893e799a28441255e97f13121e0c121fb had both existing CI workflows successful; neither included this new gate. The new browser runner and new CI step are committed but not yet observed running. Keep draft pending verification and reconciliation; the previously staged Python harness is available for local developer use.


## CI dependency isolation update (Dec 22)
Forge checks run 51135811658 failed at the unrelated FFmpeg package-install step (420-second timeout, exit 124). The Live Control step was skipped; this is not an application test failure or a browser pass. Five other workflows on d260df5f completed successfully. The draft-only Live Control gate is now a separate, bounded job inside the existing Forge checks workflow, preserving the main job unchanged apart from moving the former late acceptance step. It runs deterministic tests first, then provisions pinned Playwright/Chromium on its temporary CI runner and executes the browser proof. This adds a transient CI job and may consume existing GitHub Actions quota; it creates no persistent host, provider subscription, or scheduler. New job execution and results are not yet verified. Do not promote or merge while archive/mission reconciliation and browser evidence remain outstanding.


## Verified browser milestone and synthetic transcript commands (Dec 22)
Forge checks run 51139826161, job 157932485371, succeeded for Live Control on PR head 8a69c21d8bb9cd806d6ab746ee6e988a916404f1 (CI merge revision db8dd0df31ee095dc59037a72f2e2d29422d3394). Logs report 28+22+22+23 deterministic assertions and 18/18 browser cases (113 total), Chromium 153.0.8010.12, independent screenshot marker counts 6273 and 3800. The main Forge job still failed at media setup; five other workflows passed. The new synthetic command gate accepts only explicitly typed transcript fixtures, not microphone audio or real speech recognition. Exact partial stop/takeover can cancel; start/run must be final. Twenty local command assertions passed before committing. UI and CI runner now include the fixture and four additional planned browser checks, for 22 browser cases. Current head CI and updated browser integration remain unverified. The input source label and sequence are local fixture conventions, not identity or authentication. No audio capture, service, native input, real model, production deployment, or new scheduler. Archive/mission-ledger reconciliation still required.


## Bounded provider wait (Dec 24)
Previous head c0f8fb2e4b720aac973bdebf805ea728f74695b2: all six workflows completed successfully (Forge run 51164567127). The synthetic planner now resolves local pending waits on cancellation even when the provider never returns, passes an AbortSignal to cooperative providers, imposes a configurable bounded deadline (2 seconds by default), and rejects late completion after synchronous overrun. The timeout does not kill a provider, guarantee remote cancellation, or preempt a blocked JS event loop. Manual stop still invalidates sandbox action tickets separately. Existing 22 planner regressions and 8 new deadline tests passed in actual local Node v22.16.0. Model and original test reconstruction hashes matched GitHub; updated planner blob 84916cff71382842f172eac3f14bfdcce27f01f7 and new test blob 3f4d0686fc68eec8dfbbbb40cf8cafcddddde30a match tested bytes. Existing draft CI job now runs the extra tests. New full CI and browser regression remain unverified. No device access or actual model binding, no additional runtime or scheduler; NextGen inventory and archive/mission reconciliation remain held.

## December 29: native Evercraft OS Live Control identity and supervised lab

The founder clarified this is an integrated Evercraft OS capability, not a separately branded product. Preserve the OS-LIVE-CONTROL-001 mission and historical draft lineage. Experimental schema and context identifiers now use the Evercraft Live Control namespace; only ephemeral test records were exercised, so no production migration is claimed. Do not create a second operator, store, or runtime.

At `f62610624569a66c3606a0386d810361d376aa9a`, all six workflows succeeded. [Live Control acceptance job](https://github.com/jgaethle10/forge-operator/actions/runs/52637519057/job/162890974098) reported 51+22+22+8+23+20+28 = 174 passing checks including the wired procedural browser lab at two viewport sizes. Context Fabric and Passport tests are isolated and use fictional data. The next revision adds checkpoint-bound continuation, Escape takeover and protection against resetting an unresolved fixture operation. Fresh CI pending. Browser state is in memory; refresh/close does not establish durable recovery. Neither general visual recognition nor actual native input, real policy servicing, production identity, or learned generalization is verified.

## Semantic grounding experiment

The preceding identity/continuity revision `97bc73495f7ea497443647da409414dba04287f7` passed all six workflows, including 179/179 acceptance checks (52+22+22+8+23+20+32) in [the Live Control job](https://github.com/jgaethle10/forge-operator/actions/runs/52640733337/job/162901590811). This experiment extends that existing browser gate with an explicit vocabulary-based DOM locator for one fictional intent. Four rearranged layouts and six refusal cases per viewport compare the locator against a fixed first-button baseline. Labels, DOM geometry, visibility, and center hit-testing are observed in Chromium; no click is dispatched by the locator. The fixed baseline is intentionally simple, not representative of all RPA or commercial AI. Unknown aliases and ambiguous matches are held. Test results pending. This is neither general visual reasoning nor an accessibility-tree/native input implementation. No real application, data, new runtime or authority.
