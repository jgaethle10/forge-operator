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
