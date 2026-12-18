# Systemia Radar

Systemia Radar is Evercraft's owned, evidence-first world-state publication engine.

It is not a headline scraper. It is a closed-loop system that continuously collects authoritative observations, routes them through Systemia's shared worldstate fabric, preserves provenance, computes material state changes, applies adversarial checks, and stages evidence packets for Evercraft Journal and platform derivatives.

## Operating loop

```
INGEST
  -> NORMALIZE
  -> DEDUPLICATE
  -> CLASSIFY TRUTH STATE
  -> DIFF AGAINST PRIOR STATE
  -> ADVERSARIAL REVIEW
  -> SCORE MATERIALITY
  -> BUILD CHANGE WALL
  -> STAGE JOURNAL + SOCIAL PACKETS
  -> VERIFY
  -> PUBLISH THROUGH SEPARATE AUTHORITY
  -> WATCH + CORRECT
```

Publication authority is deliberately separate from observation and drafting authority.

## Truth states

- `OBSERVED`
- `CORROBORATED`
- `REPORTED`
- `CONTESTED`
- `INFERRED`
- `PENDING`
- `CLOSED`
- `UNKNOWN`

Political statements are held at `REPORTED` unless the system is recording a distinct verifiable action. Forecasts remain `PENDING` until an outcome is observed. Modeled data cannot silently become observation.

## Change Wall

Each subject stream is compared with its previous trusted state. Radar records:

- `NEW`
- `INTENSIFIED`
- `WEAKENED`
- `CORROBORATED`
- `CONTESTED`
- `ROLLED_OFF`
- `CLOSED`
- `UNCHANGED`

Only material, fresh, adversarially clean changes enter an edition candidate.

## Resident cycle

The resident cycle runs on a five-minute default interval in production.

Current owned collectors:

- USGS Magnitude 4.5+ past-day earthquake feed
- NOAA Space Weather Prediction Center alerts

Every collector emits receipts. A failed collector does not fabricate a replacement observation.

The worldstate subscription mesh also offers every admitted observation to `systemia_radar`, so Rockies, FAIE, TOWI, Evermaps, infrastructure systems, markets, policy monitors, and future desks can feed the same engine without duplicating the Radar core.

## Owned runtime surfaces

- `GET /api/radar/health`
- `GET /api/radar/latest`
- `GET /api/radar/change-wall`
- `POST /api/radar/run` requires `RADAR_INTERNAL_TOKEN`
- `POST /api/radar/ingest` requires `RADAR_INTERNAL_TOKEN`
- `/radar/` public control-room view

The public API exposes a sanitized projection. Raw provenance and internal evidence packets remain in the resident state directory.

## State and receipts

Default runtime state:

```
.runtime/radar/
  state.json
  latest-edition.json
  public-latest.json
  journal-editorial-packet.json
  linkedin-draft.json
  facebook-draft.json
  receipts.jsonl
```

Set `RADAR_STATE_DIR` to a persistent mounted path in production.

## Environment

- `RADAR_RESIDENT_ENABLED=true|false`
- `RADAR_INTERVAL_MS=300000`
- `RADAR_MATERIALITY_THRESHOLD=0.58`
- `RADAR_MAX_SIGNALS=8`
- `RADAR_STATE_DIR=/persistent/path`
- `RADAR_INTERNAL_TOKEN=...`
- `RADAR_JOURNAL_URL=https://fabric.systemiacommandcenters.com/journal/`

Production defaults the resident on. Development defaults it off unless explicitly enabled.

## Editorial handoff

Radar stages two kinds of publication derivatives:

1. a Journal editorial packet containing claims, source bindings, Change Wall, evidence ledger, uncertainties, and required gates;
2. bounded social drafts derived from the same canonical edition.

Neither packet carries publication authority. Evercraft Journal's existing freshness, source, visual-rights, Fallen production, and 10/10 editorial gates remain authoritative.

## Commands

```bash
npm run test:radar
npm run radar:once
npm run radar:resident
```

`radar:once` performs one live official-source cycle and writes receipts. `radar:resident` keeps the process alive on the configured interval.

## Doctrine

A headline is not the event. A statement is not a policy action. A policy action is not its predicted consequence. A market move is not proof of a single cause. A model is not an observation. A cluster is not a forecast. A forecast is not an outcome. Unknown is a legitimate state.

Truth has a timestamp.


## Propagation Lab

Radar now searches for cross-domain signals that share a meaningful context boundary and occur close together in time. A weather observation and an aviation disruption in the same region may become a propagation candidate, for example.

The engine deliberately does **not** infer causation from timing alone. Every propagation candidate carries:

- `relationship_state: co_occurrence_candidate`
- `truth_state: INFERRED`
- `causal_claim: false`
- the participating signal IDs
- domain and region boundaries
- independent source-family count
- an explicit statement of what evidence would be required to strengthen the relationship

Unrelated global signals are not linked merely because they occurred near one another.

## Source-health watchdog

Every collector is audited across cycles. Radar tracks total runs, successes, failures, consecutive failures, last success, last failure, and current collector state.

A source enters `warning` after a failed cycle and `degraded` after three consecutive failures by default. A later successful run recovers the source to `healthy`. Missing collection therefore becomes visible state rather than invisible absence.

Public source-health state is available at:

`GET /api/radar/source-health`

## Emission discipline

A resident cycle does not republish the same observation every five minutes. Radar remembers the last emitted observation/change-state pair. If nothing materially changed, the next edition is quiet.

Fast-moving signals are also re-evaluated for freshness at compile time. When a previously emitted fast signal ages beyond its valid window, it enters the Change Wall as `ROLLED_OFF` rather than lingering indefinitely.


## Owned Release Controller

Radar now has a release controller between evidence selection and public archive publication.

The controller will only auto-release a Radar edition to the owned Radar archive when all of the following are true:

- at least one material signal cleared the edition threshold
- at least two source records are present
- every published claim is bound to known sources
- every selected signal is still fresh at release time
- no selected signal remains `UNKNOWN`
- propagation candidates remain `INFERRED` with `causal_claim: false`
- unattended political/government publication is not present
- the generated long-form prose clears the developed-paragraph structural gate

Quiet editions remain quiet. Political/government editions can still be staged for sourced editorial review, but the unattended owned-release path fails closed.

Production enables owned Radar archive release by default. Override with:

`RADAR_OWNED_RELEASE_ENABLED=true|false`

A successful owned release writes:

```
.runtime/radar/releases/
  index.json
  receipts.jsonl
  <release-slug>/
    release.json
    index.html
    hero.svg

.runtime/radar/clip-outbox/
  <release-slug>.json
```

The generated visual is an evidence-derived SVG showing the strongest materiality signals. It is explicitly labeled as an editorial triage visualization, not a probability or forecast.

The Clip outbox is a real distribution handoff boundary, but writing the outbox does not claim that Facebook, LinkedIn, Instagram, TikTok, YouTube, or any other external platform was actually published.

### Release surfaces

- `GET /api/radar/releases`
- `GET /api/radar/releases/latest`
- `GET /api/radar/corrections`
- `GET /radar/releases/:slug/`
- `GET /radar/releases/:slug/hero.svg`
- `POST /api/radar/release` requires `RADAR_INTERNAL_TOKEN`

## Correction Watch

Publication is not the end of the evidence lifecycle. After an owned release, every resident cycle compares the released signal snapshot with the current Radar state.

A correction candidate is written when a released signal:

- receives a newer underlying observation
- changes truth state
- becomes contested
- closes
- rolls off its freshness window

Corrections are append-only. The original release remains preserved, which makes the public record auditable instead of silently rewriting history.

## Gravity editorial discovery (opt-in)

Set RADAR_EDITORIAL_DISCOVERY_ENABLED=true on the admitted existing Radar resident only. The same cycle attempts NASA news releases and NASA APOD RSS; this is a narrow first source lane, not worldwide coverage. Fixed HTTPS endpoints, no redirects, bounded bodies, source publication dates, 72-hour intake window. The RSS subset parser is intentionally conservative. A headline is a reported discovery lead, not event verification, an editorial article, or permission to reuse media. No candidate is inserted into worldstate, the public Radar edition or owned archive release.

The existing state directory receives editorial-discovery.json with current-cycle leads and recent previously seen leads; URL identity suppresses repeat discovery counts across restarts. Outage retains prior leads as not rechecked; all-source failure returns null new-lead count. Existing cycle receipts carry counts and source states, not headlines. This is a private discovery snapshot, not an authenticated Harbor delivery queue. Enable only after existing owner runtime commissioning, source reachability and test verification. Article verification, rights, original media, Page mapping, provider readback and signed handoff remain separate. No new scheduler or spend.

## Approved public-package delivery (existing cycle, opt-in)

The existing #2348 GitHub action-request channel now has a native adapter, not a new scheduler. RADAR_HARBOR_DELIVERY_ENABLED=true activates it only in an admitted owner Radar process. RADAR_HARBOR_APPROVAL_FILE, RADAR_HARBOR_TOKEN_FILE and RADAR_HARBOR_STATE_DIR refer to pre-existing independently owner-controlled private bindings. No secrets or approvals in GitHub, incoming stories, public routes or CI. The approval is a separate owner-installed 0600 file in a 0700 directory, schema evercraft.harbor.public-package-delivery-approval.v1, with package_id, revision, commit, manifest_path, manifest_sha256, approved_at, expires_at, github_actor_id, destination=harbor-issue-2348, public_projection_reviewed=true and delivery_approved=true. It must bind a genuinely reviewed immutable public manifest; do not create a grant from a feed item. Use the existing approved GitHub identity, not a replacement credential; /user must match the approved actor ID. The adapter never prints the token.

Each existing resident cycle attempts at most one approved package. It verifies manifest bytes from a pinned commit and checks complete bounded issue history before exclusive local claim. It refuses any previous package reference (even a new revision); uncertain POST outcomes require reconciliation and never automatically resend. Use the single admitted owner state directory; do not enable on multiple independent writers. A GitHub comment readback is issue_handoff_verified only, not Harbor pickup, Facebook publication or earnings. The standing editorial, account and provider gates remain in force. Real approval production and authenticated runtime binding are still required; do not commission this source-only candidate merely because fixtures pass. Previous handoff comments remain valid and must be reconciled, not resent. No native key, account, secret, new scheduled process, social post or private media transfer is supplied by this change.


### Private source capture

When the existing editorial discovery opt-in is enabled, Radar attempts up to three current-cycle article captures per tick from the exact feed-allowlisted HTTPS hosts (no redirects). The private `editorial-source-capture.json` snapshot retains up to 24 fresh article records, with a 72-hour source window and a 1 MiB decoded body cap per article. Identical captured lead revisions are not fetched again by this stage; failed captures back off for 30 minutes. A changed lead requires a new capture, and failure cannot masquerade as a current successful capture. Corrupt capture state holds rather than resets.

Raw HTML is untrusted evidence, not instructions, an approved asset or verified copy. The digest identifies decoded UTF-8 content, not a provider signature. Do not render this snapshot, send it to Harbor or use it as an instruction prompt. Only aggregate counts appear in cycle receipts. Capacity holds are explicit; this bounded snapshot is not an archival store. An independent claim review, freshness recheck, rights verification, original production, approval and authenticated delivery still remain necessary. No additional scheduler or paid inference.


### Research packet staging

The same opt-in cycle also writes private `editorial-research-packets.json`. Each candidate binds a stable research ID to the captured source URL, source publication time, headline and SHA-256. A deliberately conservative article/paragraph subset extracts up to eight inert excerpts with exact UTF-16 offsets into the original captured text. Unsupported markup, ambiguous article containers, stale or absent current feed leads, and digest mismatches hold. This is not a general HTML parser, sanitizer, source authentication or independent fact check. Captured articles are not re-fetched solely because a feed repeats its lead; a fresh article check is required before editorial acceptance.

Every packet has zero verified claims, unknown rights, no event timestamp and no publication authority until independently reviewed. A future consumer must bind to the latest completed cycle receipt with matching observation time, revalidate the source digest and freshness, treat excerpts as untrusted data rather than instructions, and never reuse a previous snapshot after a disabled/held/failed cycle. No raw excerpts are exposed in public projections or handed to Harbor. Claim verification, editorial approval and actual original production remain separate.


### Systemia research work nomination

Radar writes private `editorial-review-nominations.json` in the same existing opt-in cycle. A stable mission/goal/work/dedupe identity binds each nomination to the exact research packet digest and captured source digest. Identical source revisions produce the same work identity across ticks and restarts. The nominated route is TOWI/Systemia research; it is not proof that a TOWI worker or adapter is installed. A source outage withdraws the current nomination but does not delete any previously admitted goal.

The owner-side consumer must match the latest completed Radar receipt and packet observation time, recompute the packet digest and source capture integrity, check freshness, reconcile against the canonical durable goal ledger, then use Systemia goal admission and the existing Saban capability/lease and residual-capacity rules. Do not create a parallel queue of admitted goals or repeat an in-flight attempt. Existing customer/revenue/deadline work retains priority. The nomination itself carries no raw excerpts, dispatch permission, publication permission, or verified claims; admitted and dispatched counts stay zero. No consumer, credential binding, research execution or external publication is claimed by this source change.


### Owner-side durable research admission

`systemia/organism/gravity-research-goal-admission.mjs` is an explicit owner-side library for the existing Systemia goal authority, not a Radar service or scheduler. It requires separately provisioned, non-overlapping, owner-private Radar and canonical goal directories, and defaults to zero new goals. A trusted capacity allocator may admit up to three new goals per invocation after reserving commercial and deadline capacity. Do not point this library at a second queue or create an alternative canonical goal root.

The reader requires a current successful completed Radar cycle (15-minute age limit), matching snapshot times and nomination digest, recomputed research and nomination contents, and an unchanged latest receipt. The existing goal runtime and revision-fenced goal store persist one waiting goal for the exact research revision. Existing goal identities and source bindings are checked without overwriting any task progress; conflicts hold. Newly admitted goals have a unique research work type, explicit TOWI/Systemia provider key, and unresolved signed human gate. No worker is launched. The goal contains digest references, not excerpts; if the source evidence is no longer retained or fresh at dispatch, hold rather than reconstructing it.

The owner-side caller, canonical directory binding, approved specialist capability, signed authorization, evidence retention and execution-time freshness check are not commissioned here. No proof of live TOWI execution or Saban lease is implied. The resident fixture exercises zero default capacity, first admission, exact replay preservation, stale cycle and tampered nomination rejection under existing Radar CI. Do not enable a new scheduler or invoke the adapter automatically until the owner authority route and live acceptance receipts are verified.


### Signed local research draft execution

The explicit owner-side `systemia/organism/gravity-local-review-dispatch.mjs` adapter connects a single authorized, current research goal to the existing Raven inference gateway on loopback port 4322. It requires a real stored signed goal approval, one residual attempt of owner-assigned capacity, private review directory, existing gateway token file, and exact locally configured model. Health must report Ollama with local-only support; every inference request enforces local_only=true. No hosted provider fallback, new scheduler or additional paid inference is introduced.

The existing durable goal dispatcher persists the attempt before the callback. The callback rereads the exact current research snapshot, verifies the live attempt and writes an exclusive intent before a bounded inference request. A completed response is stored as an untrusted private draft with its prompt/output hashes and reported gateway receipt. It never constitutes verified facts or editorial approval. The existing gated dispatcher quarantines every result pending independent reconciliation; no automatic replay, publication, or completion promotion. The owner must separately supply the signed authorization, existing capacity assignment and runtime bindings. The source fixture uses a synthetic gateway and signing key, not live inference. This is an initial analyst draft route, not an independently verified TOWI investigation or proof of a Saban lease.


### Independent review acceptance

The owner-side `systemia/organism/gravity-independent-review.mjs` reader binds a signed human research review to the exact current Radar packet, retained local draft, intent and held goal attempt. The reviewer key must be independently owner-pinned and cryptographically distinct from the original approval key. Claimed corroboration requires at least two declared independent source families and URLs, including the exact primary capture. Changed draft bytes, changed review text, missing source lineage, stale inputs and reused keys hold. The review is read-only and leaves the existing recovery hold untouched.

An accepted reviewer attestation establishes accountability and integrity, not independent retrieval or factual truth. Source independence and capture receipts must be independently verified before editorial qualification; the function neither fetches secondary sources nor grants rights, publication, completion or replay authority. The current tests exercise synthetic source captures, local inference and keys only. No live reviewer enrollment, private host activation or new scheduler is included.


### Independent source readback and commissioning checkpoint

`systemia/organism/gravity-source-readback.mjs` independently retrieves the exact HTTPS URLs in a current authenticated review, but only after every URL and declared independence family matches the owner-supplied approved source registry. Default budget is zero; maximum six requests per invocation, each with a ten-second timeout, one MiB body cap, no redirects, no credentials and no paid model inference. The owner runtime must provide trustworthy public-source DNS/egress controls and never enroll internal destinations. The signed review and held goal are rechecked after retrieval. Any missing source, changed decoded UTF-8 digest, stale cycle or unapproved scope holds; matching bytes do not verify a source's claims, semantic independence or media rights. Dynamic HTML may legitimately change and require fresh review. No raw fetched content is returned or published.

Commissioning checklist (not completed by source changes):
1. Verify all workflows against the exact PR head, then integrate the reviewed release through the existing owned deployment route.
2. Read the real Radar resident's installed revision, private state root, discovery flag and latest successful cycle receipt. Never start a duplicate clock.
3. Bind the canonical Systemia goal directory and owner-approved residual capacity; obtain an actual admission receipt and a distinct signed local-review attempt with the existing Raven/Ollama gateway.
4. Enroll the independent reviewer and public-source registry through owner authority; verify the fresh source readback and independent claim review.
5. Connect the existing company editorial and original media production gates, then accept a specific approved immutable Harbor package through the existing delivery adapter. Obtain Harbor pickup and independently confirmed provider readback. No personal profile authorization, public metrics or internal receipts.
6. Reconcile the seven previously assigned Gravity stories and Harbor redundant radar/intake state from actual receipts; no duplicate assignments or stale reposts.

The new source reader is an explicit owner-side operation, not a scheduled consumer. Test fixtures are synthetic; no live deployment, TOWI execution, Saban capacity lease, Harbor pickup or publication is established here.


### Gravity editorial production bridge

The explicit owner-side `systemia/organism/gravity-editorial-production.mjs` operation runs fresh source readback from a signed independent review and invokes the existing Journal `runEditorialClaimPreflight` / Claim Reactor. Missing event dates, insufficient declared source families, contested/unsupported claims, stale source readback and canonical preflight blockers hold. All reviewer text remains reported evidence; no synthetic observational, statistical or causal evidence is invented.

A passing candidate contains a private claim-bound original-writing brief and a Fallen production seed. It preserves exact reviewed claims, source identifiers, uncertainty, required story sections and meaningful original/rights-cleared visual requirements. No geographic coordinates, charts, footage, copy approval or media rights are fabricated. Actual editorial writing, independent 10/10 review, semantic source independence, production, destination authorization, Systemia release and provider verification remain separate gates. This adapter does not render or publish, enroll a reviewer, or run on a new clock. The integrated fixture is synthetic and no resident activation is implied.
