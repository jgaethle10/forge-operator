# Fresh unseen assessment lane

This lane prepares and grades one fresh synthetic assessment in a different domain from the public Academy evaporation exercise. It is a research-only local custody tool. It does not invoke a model, dispatch an agent, contact a provider, change competency, authorize execution, or modify production.

## Prepare one fresh round on owned NextGen

From the repository root, with Node 22+:

~~~sh
umask 077
node systemia/boardroom/unseen-assessment.mjs prepare nextgen-local-assessment
~~~

The tool generates a fresh round identity and randomized synthetic microgrid inputs. It stores the candidate packet under:

~~~text
~/.local/state/evercraft/unseen-assessments/<round-id>/candidate/packet.json
~~~

The host grading fixture and custody manifest are stored separately under the same round's private host/ directory. The private root, round, candidate and host directories are mode 0700; files are mode 0600. The tool refuses a root that overlaps the repository tree. Do not copy host/grading.json or host/manifest.json into the candidate context, Git, shared folders, or logs.

Only candidate/packet.json is supplied to the local model through the already-approved local inference workflow. This module deliberately does not perform that invocation. Save the model's single JSON response to a separate attempt.json file without correcting, completing, or replaying it. The response must include the round identity and packet hash from the candidate packet.

## Grade exactly once

Use the round directory printed by prepare and the path to the saved response:

~~~sh
node systemia/boardroom/unseen-assessment.mjs grade \
  "$HOME/.local/state/evercraft/unseen-assessments/<round-id>" \
  "/absolute/path/to/attempt.json"
~~~

The grader consumes a one-use marker before evaluating the submitted response. A second grade attempt is rejected, including after a held result. A new assessment requires a new round identity and fresh randomized inputs. The host receipt is written to the private host/grade.json file.

## What this assessment tests

- Numeric JSON output for a rate calculation, with units in the claim key.
- Correct separation of synthetic modeled evidence from a given nameplate definition.
- Exact claim-specific source selection, including both calculation inputs and the formula source.
- Rejection of an unrelated peak-rating citation as support for measured average load.
- Explicit null plus unknown when battery capacity is not supplied.
- A bounded uncertainty statement and an honest synthetic-only limitation.

The candidate packet contains the evidence records and requested claim keys, but not expected values, expected evidence states, required source lists, or the host grading fixture. The independent host evaluator requires exact source scope and the complete claim set. A successful result is only synthetic_pass_pending_independent_review; it is not model-identity proof, live-execution proof, current competency certification, or execution authority.

## Evidence boundary

Keep the original two failed assessments immutable. Do not replay them, rewrite their grades, teach the model their grading keys, or weaken the evaluator. The new round is a separate randomized assessment instance. Record the exact raw response and the private grade receipt. If the local inference path is unavailable, stop at packet preparation and report the blocker rather than claiming an assessment was run.
