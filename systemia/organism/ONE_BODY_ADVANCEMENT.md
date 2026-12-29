# One Body advancement feedback

This extends the existing Portfolio Sentinel cycle. It is not another resident, scheduler, deployment agent, authority store or source-of-truth registry.

## Input and evidence

An owner or existing Systemia/Lineage export supplies `advancement-review-input.json` in the existing Sentinel output directory, regular owner-only file (0600), no symlink. Example:

```json
{
  "schema": "evercraft.one-body.advancement-review-input.v1",
  "contributions": [
    {
      "key": "circular-recovery",
      "base": "6d2395f2988c162df3226cfcbeaa962f31e79e50",
      "head": "9e4a2ea93fa3bec25a63b97e6bfea70bbd379305",
      "consumers": ["towi", "kaidance", "portfolio-sentinel", "findmypart"]
    }
  ]
}
```

Consumers are declared review recipients, not independently inferred dependencies or proof of work. The caller must preserve provenance, review the exact contribution and deduplicate against the existing mission ledger. The reviewer verifies base-to-head ancestry, compares exact Git tree entries for every changed path against the current checkout revision, and never fetches code or mutates refs. Missing ancestry (including shallow clones), dirty tracked worktree, and unsafe or malformed input are held. Fetch source objects on a separate owner-authorized integration checkout, not by pulling a live tree.

- `source_update_needed`: the exact base content is present and the advancement has not been applied.
- `reconciliation_required`: at least one unresolved path has independent changes or a deletion requiring review. Do not choose ours/theirs wholesale.
- `exact_delta_present`: every changed path matches the advancement head exactly. This is **not** runtime or consumer adoption proof; later legitimate changes require semantic review, not rollback.

The existing Sentinel finding, delta, repair queue and mission snapshot provide durable deduplication for unresolved contributions. Exact source inclusion reduces the finding to medium severity; it remains open for live release and consumer receipt verification rather than silently resolving. Each declared consumer gets a review next action in the inventory; consumer acknowledgment remains false until downstream receipt integration exists. The report explicitly leaves portfolio coverage incomplete.

## Owner convergence

1. Preserve verified local One Body candidate and all independent contribution pins.
2. Reconcile exact deltas in a separate clean checkout; never discard unknown concurrent improvements.
3. Run focused tests and whole-company regressions, including FindMyPart P0.
4. Use existing Shipping/Yard immutable-release and rollback contract for deployment.
5. Independently bind the running process and two genuine heartbeat cycles to the approved source; verify consumer work receipts before calling the advance absorbed.

No automatic branch discovery, semantic dependency inference, consumer acknowledgment persistence, release promotion or deployment is provided by this first slice. Connect those to existing Systemia, Lineage, Shipping and Kaidance rather than inventing new stores. No private input file should be uploaded to a public repository or CI artifact.

## Owned source freshness (opt-in)

The existing online Portfolio Sentinel scan can also observe the exact public main ref when `PORTFOLIO_SENTINEL_OWNER_SOURCE_DRIFT=true` on the authorized owner service (disabled in CI). This sends no local revision or private topology to GitHub. It compares the local checkout HEAD with that upstream observation and, if both commits and full ancestry are locally present, distinguishes ahead, behind and divergence. Missing objects, shallow history, unavailable upstream observation and dirty tracked source are explicit holds. It does not fetch missing objects or reset/merge the active checkout.

Main is not a release authorization. An exact match verifies only checkout identity, not the running process or downstream adoption. The existing immutable-release and live readback gates still apply. The owner must configure this opt-in in the verified unified release; this change does not modify installed services.

## Returning owned peer

From the verified tooling checkout on either authorized owner machine, capture its existing source checkout with `node systemia/organism/one-body-peer-rejoin.mjs /absolute/owned/checkout node-id`. This reads Git HEAD, worktree cleanliness (including untracked files), shallow status and observation time; no paths, filenames, secrets, service control or network calls are emitted. Use the established authenticated owner transport to exchange observations. Do not invent or enroll a new peer.

On the receiving machine, the existing Sentinel can review an owner-only `peer-source-observation.json` (0600, outside the checkout, in its existing private output directory). Enable the existing owner drift opt-in and configure `PORTFOLIO_SENTINEL_OWNER_PEER_NODE` to the receiving node's owner-selected identifier. Reports older than 15 minutes, duplicate node IDs, dirty worktrees, unsafe files, missing commits and shallow histories cannot authorize convergence. Exact parity is still held for independently verified identity, live health, release binding and downstream receipts.

This slice does not implement transport scheduling, authenticated node attestation, automatic observation exchange, source object transfer, merging or deployment. Use existing Lineage/Network/owner transports for those steps. The existing Sentinel finding remains visible, with redacted status and counts only. No new resident or timer.


## Adoption feedback (source diagnostic)

The existing Sentinel cycle renders the Capability Mesh once on the normal
successful path and passes that same mesh into the local scan. It compares
the new per-product declaration snapshot against the last valid baseline
in the existing `state.json` and exposes `inventory.adoption_feedback`.
The first valid observation establishes a baseline, not a completion.
A failed or inconsistent observation retains the last usable baseline;
the next comparison may therefore span several cycles. Invalid prior
baseline data establishes a replacement baseline with an explicit status,
not an inferred improvement. Catalog removal, new debt and closure of
existing declaration debt remain distinct.

This is source-level accounting, not authenticated historic evidence,
live deployment proof, consumer acknowledgment, or measured execution
throughput. The diagnostic does not change findings, repair admission,
scheduling or priorities. The existing ratchet and release gates remain
authoritative.

**Apprentice lesson:** If a measuring instrument stops reporting, do not
record zero. Preserve the last valid measurement and mark the missing
interval. When measurements resume, compare them to the actual previous
baseline rather than inventing progress.


## Consumer impact (explicit source references)

For each reviewed contribution, Sentinel compares its exact changed paths with
the already-rendered Capability Mesh's lane evidence and Kaidance's existing
company-lane source/proof references and product memberships. Owner-declared
recipients remain visible. The result includes stable per-contribution/per-
recipient review keys, matching evidence paths, and unmapped paths, in
`inventory.advancement_feedback.consumer_impact`.

This is bounded candidate discovery, not a complete dependency graph. A shared
contract reference can indicate a review obligation without proving behavioral
impact. Unmapped files require further dependency analysis. Missing or malformed
inputs hold the mapping. No downstream execution, acknowledgment, release,
publication, or deployment is inferred. Consumer keys can support later
deduplication in existing Systemia admission; this slice only reports them.


## Consumer review admission boundary

`prepareConsumerReview` recomputes the reference-backed recipient mapping
from owner-reviewed observations, selects one exact review key, and returns
an inert candidate and its fingerprint. The owner composition root preserves
the underlying observations and reviews the fingerprint before calling
`stageConsumerReview`. The latter requires existing private Intake and
Passport directories and an existing `intake.write.agent` grant. It stores
only a candidate via the existing Intake Fabric; it does not issue grants,
accept candidates, dispatch work, or acknowledge adoption.

The same contribution and recipient remain one candidate even as installed
source revisions advance. Changes to matching references or reasons require
a new review; conflicting payloads with the same identity fail closed under
existing Intake replay rules. Independent source custody, admission decisions,
the durable work result, and downstream adoption must still be verified.
No automatic consumer dispatch or runtime hookup is introduced here.

## Consumer decision readback

`observeConsumerReview` is an owner-private observation of the existing Intake Fabric, using the recomputed review fingerprint, exact candidate identity, independent reader's existing Passport permission, and separate private Intake/Passport directories. It distinguishes missing or unreadable candidates, mismatched source binding, pending/held/rejected review, and accepted review. The accepted path checks the existing decision and Systemia admission-packet receipt hashes and their candidate, source, content and mission references. It does not write a new decision or create a goal. Receipt hashes are consistency checks, not signatures or independent proof of custody; do not upload returned private identifiers to public Sentinel artifacts. Reader access does not establish original decision authority or trusted source custody by itself.

Intake acceptance remains `intake_accepted_mission_admission_unverified`. The next review must bind the actual original Systemia control-plane admission and durable goal checkpoint using existing owner-private continuation inventory, not infer a mission from a candidate. Actual work completion and downstream reuse evidence remain separate. No scheduler, automatic dispatch, new state store, activation or execution authority is introduced.

## Durable mission readback

`observeConsumerMission` calls the existing consumer decision observer and existing private continuation inventory. It requires the exact accepted mission reference and an owner-reviewed original admission digest and canonical goal locator. For new, explicitly bound plans, the original and current goal must both contain five context references: `systemia:intake:<candidate_id>`, `systemia:intake-packet:<packet_receipt_hash>`, `systemia:intake-decision:<decision_receipt_hash>`, `systemia:one-body-review:<fingerprint>`, and `systemia:one-body-review-key:<review_key>`. Every route in this dedicated mission must reference that candidate via existing `intake_candidate_ref`. The optional inventory binding is checked against the same private snapshots as the original admission and durable goal contract. Existing unbound census records retain their previous behavior, but cannot count as consumer-linked missions. Never retrofit old source records or create a substitute mission to satisfy this observation.

A successful `consumer_mission_checkpoint_reconciled` reports local consistency of the original admission and checkpoint, not an authenticated deployment, source provenance, worker lease, execution, result, downstream adoption, or heartbeat connection. Keep output private. Existing admission custody and original owner-approved planning remain prerequisites. Next connect independently verified work-result and consumer reuse receipts using current contracts. No new scheduler or data store.

## Read-only work outcome correlation

An owner-reviewed mission locator may optionally supply `outcome: {work_key, receipt_relpath, receipt_sha256}` to `observeConsumerMission`. This reuses the private continuation inventory's file custody checks and the existing `evercraft.goal.durable-dispatch-receipt.v1` result. It checks exact receipt bytes, the same mission, goal, work and first attempt, the persisted start/end revisions, the actual completed task timestamp, the receipt's full goal snapshot against the current checkpoint, and a nonempty recorded evidence reference. Only ungated local read-only completion is in scope. A subsequent goal revision, retry, provider outcome, missing or nonprivate receipt, or conflicting data holds the outcome; independent mission reconciliation is retained. No retroactive receipt reconstruction. The caller must separately establish receipt producer provenance and preserve actual returned bytes. This is a local consistency observation, not cryptographic attestation of producer identity, external effect verification, live execution, downstream adoption, or company heartbeat admission. No new runtime, ledger or dispatch authority.

## Signed consumer disposition

`observeConsumerDisposition` extends the existing read-only mission/outcome observer. It verifies an Ed25519 Lineage attestation using a separately owner-pinned active consumer reviewer identity scoped to the exact recipient kind/key. The signed claims bind the review key, source fingerprint, mission and goal identity, goal revision and digest, original admission digest, outcome digest, work key, disposition and reported evidence digest. The attestation must be issued no earlier than the reconciled outcome timestamp and not in the future. An untrusted envelope cannot install its own trust anchor. The three allowed dispositions are `reuse_reported`, `not_applicable_reported`, and `further_review_required`. Missing trust, wrong actor, revoked key, wrong receipt, stale or future timestamp, and signature failure hold the observation. A signed disposition identifies an accountable report; it does not verify the referenced evidence artifact, prove actual operational reuse, or close a Sentinel finding. Actual owner-controlled trust provisioning, original receipt custody, recipient artifact readback and release/heartbeat integration remain separate gates. No new trust store, scheduler, grants, deployment, or signing service is introduced.

## Shared Execution Gate consumer reference recovery (Dec 28)

Review of the existing #1167 gate change and the real #2986 registry/Capability Mesh inputs found only AliEV and its energy-infrastructure lane mapped by explicit references (69 catalog products, 12 contracts at pinned #2986 head 8e5af98f98e34a6ca10d10b2c69d83176b97a6b7). Direct source inspection also found OS launcher and Academy admission calling startExecution. Add those source paths and existing Passport/Meter/Gate source and proof references to the existing systemia-core observation lane; keep its products, services, priority, mode and 300-second cadence unchanged. No new lane, public contract, scheduler, mission, or implied execution. A regression renders the actual repository mesh and checks source-bound review recipients for the gate delta. These references are review dependencies, not a complete dependency graph. #1167 exact interrupted-start candidate b814fcc785e27b69bfd07b4d7236b3aa16985910 passed 35/35 dedicated tests (run 52379165752 job 162014928288); whole-head CI and live adoption are separate. Related agency #2972 and lab #2937; private owner review intake/mission/adoption receipts remain required. No private input or live heartbeat mutation.

## Estate recovery, shared knowledge, and canonical routing review (Dec 29)

Founder direction: preserve and reconcile lost, dormant and fragmented work; make it usable by the whole authorized team, including human operators and agents on other providers. Review duplicate implementations, competing entrypoints and unexpected routing. The existing One Body doctrine and mission #2416 govern this work; #1426 covers liveness and #2858 research census. This is an additive review protocol, not a new registry, mission ledger, scheduler, authority store or execution permission.

### Where to look first

- Identity and public discovery: `registry/public-products.json`, existing MCP catalog and Capability Mesh. Shared registry names can deliberately represent one multi-product endpoint; distinguish aliases, adapters and underlying implementations.
- Source and historical work: exact Git revisions, PRs/issues, original retained assets and validation receipts. Base44 recovery stays read-only and private; do not recreate recovered source or publish protected inventories.
- Work and ownership: existing Systemia mission ledger and Kaidance continuation inventory, not a second task database.
- Shared knowledge: existing HUDSON/Context and evidence ledger, with scoped references to original assets and decisions. GitHub is the canonical source/engineering record, not a destination for secrets, customer records or private artifacts.
- Runtime and authority: resident service registry, Passport, Execution Gate, Saban/Yard, Shipping and actual authenticated release/consumer receipts.

For each recovered capability or contribution, attach a concise human-readable summary to the existing canonical record and preserve a machine-readable evidence reference in the existing scoped inventory. Resolve canonical ID, purpose, aliases, source revision/path, original asset reference and digest when available, author/owner and access scope, dependencies and consumers, expected route and observed route, latest proof and observation date, unresolved gaps, disposition, approved next action and rollback reference. Do not invent absent fields. Keep source presence, test success, runtime deployment, consumer adoption and measured benefit separate. Humans and agents should start from the same canonical record and retrieve only authorized evidence; no assumption of equal permissions between agents.

### Routing audit

Trace an actual request from ingress through product identity, Systemia/Passport admission, authorized specialist or bounded compute, result and receipt. Compare to the existing declared contracts. Treat exact duplicate code, equivalent behavior, duplicate registration, duplicate scheduling and competing authority as distinct findings. A shared gateway, deliberate redundancy, test fixture or legacy migration adapter is not inherently a duplicate. First reproduce misrouting with an isolated fixture or observed authorized receipt, identify the canonical implementation and all affected consumers, preserve both source histories, and propose a scoped regression-tested correction. No deletion, redirect, promotion or live change until dependencies, owner approval, rollback and independent acceptance are established. Preserve FindMyPart and other P0 priorities. Existing Portfolio Sentinel and the single Kaidance heartbeat should surface bounded next actions and unresolved exceptions; no broad autonomous scan or private-state access is authorized by this document.

### Initial pinned audit

Inspected source commit 237dc8e56169158b1e59717f84fb0aa7aca11eda: 69 catalog products, 19 company lanes, 32 resident service declarations. No repeated product keys, canonical URLs, GitHub record references, lane keys, lane product/service/source/test references, resident service keys or executable paths in the respective inspected registries. All 21 lane product references resolve to the catalog. Nine products share the existing `io.github.jgaethle10/evercraft-machine-commerce` registry name; the shared read-only machine-commerce routing contract is an intentional candidate explanation, not proof that all live paths behave correctly. Eight lanes have no direct product/service/source reference in the lane manifest; source inspection confirms several specialized runner paths (Earth Pulse, AirCore, forest, cemetery, hackathons), so do not classify these as dormant or create new services on that basis. Establish the actual route and proof for each. This is limited declaration-level evidence, not a whole-estate function duplication scan or live routing certification.

Next review: reconcile original source assets and existing mission/census records first, then test canonical routing against real consumer contracts; distinguish genuine redundant work from intentional shared infrastructure. Keep every result and negative finding in its existing mission/PR record and send only scoped adoption evidence through the existing feedback loop.

## Owned reasoning and bounded external assistance (Dec 29)

Founder clarification: Jesse retains final authority; ChatGPT is the primary engineering collaborator. Systemia's owned intelligence, native reasoning, memory, specialist engines and decision methods develop as first-class capabilities. Claude, Harbor and Grok are infrequently consulted specialist resources, not peer orchestrators or default reasoning dependencies. This is the intended operating model and founder-reported practice, not proof of every runtime route. Prefer a validated reusable result or owned method when its scope, freshness, provenance, permissions and measured suitability match the task; otherwise use the existing authorized reasoning or review path, including external assistance only where justified. Do not infer competence from model locality, provider prestige, agent agreement or registration. Preserve counterexamples and observed outcomes; do not promote simulated results as observed performance.

Recovered original offline Raven route policy and its 17 test declarations from #1867 exact head d512c8d1cd8ac2899aa63724ae0ef7640b3620ac; original policy blob 20dcd76f62d137d74b6e8955da9bd4ab31aa4cf3, test blob f9a96cad70b0bd345ec45c7bbd38a7f32d799746. These paths were absent on predecessor 70f13da31901fe0da3ee1fcb4f80a42b8ec3f243. Historical #1867 documents an earlier 20/20 offline/synthetic workflow run 41988555277; exact recovered head has no returned workflow runs at this inspection. Reuse existing Raven Private Runtime Core CI, with one isolated test step; no new workflow, router, scheduler, provider or model invocation. Candidate is disconnected, accepts only host-supplied inventory claims, uses locality/cost/latency/capability/privacy predicates and proposes a route without authorizing execution. It does not measure task quality, independently validate inventory, prove knowledge reuse, or establish current model availability. Do not wire it into production until comparison with actual inference gateway, Superteam (#2802), existing Decision Lab (#2649), and shared HUDSON/One Body evidence confirms a single route, verified evaluation and authorized admission. Separate original Superteam historical roster and recovered role/proof corpus from the already-present team-review runtime; no bulk copy or replacement before per-path comparison. For reasoning reuse, compare against no-reuse and simple baselines, record held-out accuracy, coverage, latency, cost and failures, and preserve the existing review and execution gates. No provider expansion or new spend authorized.

### Superteam learning evaluation recovery (Dec 29)

Recovered the bounded candidate roster/compiler/curriculum and scoped public memory assessment dependency closure (12 exact blobs from #2802 57e784086c4435dbed837d9cebb4f3f2f6fe57f1, source head 10/10 returned workflows). Earlier 22/26/24 counts are historical snapshots; the pinned modern roster overlay materializes 28 uncommissioned candidates, 24 baseline plus four additions, not 28 active agents. Preserve original Sentinel and Juniper doctrine and identity uncertainties in #2802; Saban and retired Rivet are not agents. Existing memory exam plans 72 synthetic trials / 24 matched triplets across six candidates (no context, irrelevant context, relevant context); curriculum plans 112 authored assessments. This is a recovered evaluation design, not a new measured improvement or blinded benchmark. Existing Raven workflow executes only test modules using disposable Context Fabric/Passport fixtures; no exam CLI, live inference, private retrieval, training, scheduling or authority activation. All 12 paths absent in predecessor. No replacement of existing team-review-runtime. Next use exact-head CI and review prior owner-run receipts before any new exam; compare current shared dependencies and maintain independent holdout and reality checks. Existing visual mission-control preview #2989 remains separately review-only (10/10 workflows); do not present draft identities, private data or simulated results as live company state.

### Original campaign and negative evidence retained (Dec 29)

Exact predecessor d32929c3cb934fb7d4c51515bff123ef911b39ae passed Raven workflow 52584305551/job 162709070061: recovered candidate tests 66/66, routing 17/17, existing team/secret tests 33/33 and resident wiring 5/5. Restore remaining six exact team/peer-exchange/campaign blobs from #2802 57e784086c4435dbed837d9cebb4f3f2f6fe57f1 (original 87/87 native fixture tests in run 49668091674); existing CI gains 21 test declarations, not inference. One existing campaign plans 360 calls across individual 112, ensemble 96, exchange 80 and memory 72, no new launcher or scheduler. Prior owner-reported actual qwen2.5:1.5b runs on NextGen (#2802 comments 7631871792, 7632018393, 7632129504, 7633260353) were 0/24, 9/24, 8/24 strict passes, zero inference errors after inspection; only 4/24 pass in both V2/V3. Preserve negative evidence, prompt conflict, and uncontrolled sampling limits; no best-of-case scoring, no stable qualification claim. Existing paired reliability study 192 planned calls and expanded campaign remain separate evaluation plans, not executed results. Last recorded Dec24 owner-side campaign execution still held; no duplicate experiment, inference, production activation or permission change here. Existing mission and owned spare-capacity admission remain required. Visual #2989 remains review-only and distinct from live estate status.
