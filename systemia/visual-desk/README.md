# Evercraft Visual Desk

Evercraft Visual Desk is the high-frequency visual publishing lane between Systemia's evidence/data systems, Fallen's heavier production stack, the owned public edge, and Evercraft Clip.

It exists for the simple social formats that should not require a cinematic production job:

- geographic comparisons
- routes and movement
- before/after or change-over-time maps
- ranked places
- physical-world signals
- infrastructure coverage
- weather, fire, smoke, river, flight, shipping and mobility explainers
- compact evidence-backed visual facts

The rule is intentionally small:

```
signal -> visual story -> owned page -> share card -> Clip handoff
```

## Why this lane exists

Fallen can already produce sophisticated geography/time/scale stories, but high-frequency social publishing needs a cheaper path. A useful visual should be able to become a durable Evercraft URL and platform-ready creative without waiting for a full film pipeline.

Visual Desk does not replace Fallen. It feeds it when motion, richer maps, video, voiceover or cinematic treatment is justified.

## Story contract

Input uses `evercraft.visual-story.v1`.

Required:

- `title`
- `evidenceState`: `observed`, `reported`, `modeled`, `inferred`, or `synthetic`
- at least one `sourceRefs` entry
- at least one geographic point

Example:

```json
{
  "schema": "evercraft.visual-story.v1",
  "title": "Three places, one visual question",
  "subtitle": "A source-backed geography story.",
  "evidenceState": "reported",
  "sourceRefs": ["https://example.org/source"],
  "points": [
    {"id":"a","label":"A","lat":46.6,"lon":-120.5,"value":20},
    {"id":"b","label":"B","lat":47.6,"lon":-122.3,"value":35}
  ],
  "lines": [{"from":"a","to":"b"}]
}
```

## Build

```bash
node systemia/visual-desk/factory.mjs ./story.json ./public/visuals
```

Optional canonical origin:

```bash
EVERCRAFT_VISUAL_ORIGIN=https://fabric.systemiacommandcenters.com/visuals \
  node systemia/visual-desk/factory.mjs ./story.json ./public/visuals
```

Each story emits:

- `index.html`: responsive owned page with canonical, OpenGraph and Twitter metadata
- `card-feed.svg`: deterministic 1080 x 1350 feed creative
- `card-square.svg`: deterministic 1080 x 1080 square creative
- `card-story.svg`: deterministic 1080 x 1920 vertical/Reel creative
- `motion.html`: deterministic 1080 x 1920 motion stage with exact-time and exact-frame render controls for Fallen workers
- `manifest.json`: URL, evidence, platform assets and digest metadata
- `story.json`: normalized story payload
- `clip-handoff.json`: downstream Evercraft Clip bundle with destination-specific preferred assets

The build artifact itself has `publicationAuthority:false`. Existing Clip policy, verified adapters, authorization and provider receipts remain the publication gate.

## Operating doctrine

A social visual is not allowed to cosmetically upgrade evidence. Modeled stays modeled. Inferred stays inferred. Synthetic stays synthetic. Source references are part of the artifact identity.

The fast lane should be used by Radar, FAIE, TOWI, Journal, Worldstate and other Systemia sources when the story is primarily visual. Use Fallen when motion or production value materially improves the explanation.

The target is not "post more graphics." The target is a reusable loop where every strong visual can become:

1. an Evercraft-owned URL,
2. a native social creative,
3. a source/evidence package,
4. a distribution handoff,
5. a durable object we can update, cite and reuse.


## Batch factory

Source-backed story objects live under `systemia/visual-desk/stories`. Build every admitted story into one public surface with:

```bash
node systemia/visual-desk/build-all.mjs systemia/visual-desk/stories public/visuals
```

The batch build also emits `index.json`, giving Clip, Journal, Radar and other Evercraft systems one machine-readable inventory of the current visual catalog.

The motion stage deliberately exposes `window.__evercraftRenderAt(seconds)` and `window.__evercraftRenderFrame(frame, fps)` instead of relying on wall-clock playback. This means the same story can become a deterministic Reel/Short through the existing Fallen exact-frame renderer without screen-recording a browser animation.


## Radar admission bridge

Radar can now hand Visual Desk evidence-bound spatial candidates instead of forcing a human to re-key a story.

The bridge is deliberately receipt-driven:

```
Radar signal
  -> adversarial/freshness gate
  -> deterministic visual-priority score
  -> spatial admission
  -> evercraft.visual-story.v1
  -> Visual Desk factory
  -> Clip handoff
```

The score is not a secret engagement prediction. It is an auditable weighted combination of Radar materiality, anomaly, reliability, change state, truth state, freshness, spatial richness and source density. Every factor is emitted with the candidate.

Political/government signals, stale signals, unknown truth state, missing provenance and missing geospatial measurements fail closed. A candidate never receives publication authority.

The USGS earthquake collector preserves source latitude, longitude and depth in its measurements so Radar no longer discards geometry before visual admission. Visual Desk does not draw connecting lines between earthquake points because proximity is not evidence of causation or a route.


## Radar materialization outbox

Radar does not write directly into Fabric's Visual Desk runtime directory. Those services have independent runtime boundaries and may run with private temporary filesystems.

Instead, every Radar cycle materializes admitted visual candidates inside the Radar state directory:

```
visual-admission.json
visual-desk-outbox/
  index.json
  radar-<signal-key>.json
```

Each story JSON is directly consumable as `evercraft.visual-story.v1`. The index binds the story to its Radar edition, signal, observation, deterministic visual-priority score, score factors, source references and SHA-256 digest. The index is the active queue; historical story files may remain for lineage even when they are no longer active.

This outbox is a transport boundary, not a publication boundary. It carries `publicationAuthority:false`. A separate authenticated transporter must move admitted stories into the live Fabric Visual Desk, after which Clip remains responsible for social publication policy and provider receipts.


## Authenticated Radar transport

The Radar outbox can cross the process boundary through `systemia/visual-desk/transporter.mjs`.

Fabric exposes `POST /api/visuals/ingest` only when a private ingest credential is configured. The endpoint:

- requires bearer authentication,
- validates `evercraft.visual-desk.transport-envelope.v1`,
- recomputes the canonical Visual Desk story digest,
- rejects digest mismatch,
- deduplicates exact replay,
- rejects a reused slug with different content,
- materializes the normal owned page/cards/motion bundle,
- refreshes the Visual Desk catalog,
- never grants social publication authority.

The owned-edge installer and updater mint the credential into `/var/lib/evercraft/fabric-secrets/visual-ingest-token` with restricted permissions. The secret itself is not written into `fabric.env` or receipts.

Radar auto-detects that token file when it is co-resident with Fabric and uses the loopback ingest endpoint. If the file is absent, Radar leaves transport held. Remote Radar nodes require deliberate endpoint and credential provisioning rather than inheriting local trust.

The production external canary verifies the ingest route without mutating production by requiring an unauthenticated request to fail with HTTP 401.

## Graphics Command integration

Visual Desk now routes each normalized story through `systemia/graphics-command` before materializing social assets. Graphics Command selects the visual treatment, requires hero-first mobile composition, emits 4:5 / square / 9:16 poster targets, runs the scroll-stop gate, and produces a source-bound Fallen World Intelligence stage input. Visual Desk keeps legacy cards for compatibility, but Clip-facing preferred assets are the directed posters.

The production boundary remains unchanged: a passing graphics gate or successful render does not grant publication authority.


## Nonspatial evidence preview batch

Prepare explicit `evercraft.visual-desk.evidence-card.v1` story objects for research, teaching, engineering, product or commercial concepts. Do not invent geography to satisfy the spatial factory.

```bash
node systemia/visual-desk/evidence-preview-batch.mjs systemia/visual-desk/evidence-preview/stories.json
node --test systemia/visual-desk/evidence-card.test.mjs systemia/visual-desk/evidence-preview-batch.test.mjs
```

The batch writes a fresh mode-0700 temporary directory, three SVG formats per story and exact source snapshots with SHA-256 hashes and an index. Duplicate IDs or invalid input hold the entire batch. No public output, live queue reader, provider calls or publication authorization. Graphics Command/Fallen creative QA, Harbor editorial review and Clip approval/readback remain separate. The three source-bound specimens are review candidates, not release-ready posts. The input must be prepared from verified sources and cleared for the intended audience; the renderer does not itself establish factual accuracy or rights.
