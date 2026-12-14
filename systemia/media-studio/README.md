# Fallen

Fallen is Evercraft's owned media creation engine for turning photos, video, audio and plain-language direction into editable media projects, commercials, shorts, films and episodic series.

The durable product boundary lives above any single foundation model. Fallen owns the project graph, story direction, asset identity, continuity, canon, edit decisions, provenance, render graph, receipts and future provider routing. Image, video, speech, music and SFX models are replaceable production departments.

## What works now

- Commercial, social-short, short-film and episodic story structures.
- Prompt-aware shot allocation.
- Semantic must-show coverage: concrete subjects named in a brief (for example ships, tanks, wildfire, aircraft, charging infrastructure) are checked against source assets and become explicit production needs when missing, instead of being replaced by generic text cards.
- Image and video source inputs.
- FFprobe metadata inspection.
- FFmpeg normalization and MP4 assembly.
- 9:16, 16:9 and 1:1 output.
- Basic push-in movement for stills.
- Rights and provenance tracking.
- Hard rejection of explicitly restricted assets.
- Explicit generation requests for missing or optional synthetic coverage.
- Fallen Series Bible with stable characters, locations, props, brands and style entities.
- Immutable character trait locks.
- Locked canon facts with fail-closed contradiction detection.
- Per-character voice profile locks.
- Asset-to-character identity binding.
- Dialogue plans that cannot silently substitute an unlocked voice.
- Continuity contracts automatically injected into synthetic coverage requests.
- Bible digests and episode canon receipts for reproducible continuity auditing.
- Proposed-canon output for human review rather than silently rewriting the show's history.
- Provider-neutral production work graph for generated shots and voice-locked dialogue.
- Verified creative-department router that refuses declared-but-unverified providers.
- Capability routing for reference identity, voice locks, timing, rights and provenance requirements.
- Production admission gate for artifact digests, continuity digests, commercial rights, provenance, timing and locked voices.
- Verified identity-evidence threshold gate before generated visuals can enter an episode.
- Episode-level production reconciliation that fails closed if any artifact is rejected.
- Saban production inventory export plus a bounded eight-role Fallen production contract.
- Deterministic tests for the core director and Series Mode continuity gate.

## Commands

```bash
npm run media:studio -- plan systemia/media-studio/example.project.json ./tmp/plan.json
npm run media:studio -- render ./tmp/plan.json ./tmp/output.mp4
npm run media:studio -- build systemia/media-studio/example.project.json ./tmp/output.mp4 ./tmp/plan.json
npm run media:studio -- series <episode.project.json> <series-bible.json> <series-plan.json>
npm run media:studio -- inventory <series-plan.json> <saban-inventory.json>
npm run proof:saban-fallen
npm run test:media-studio
```

## Series Mode

A series bible uses the schema `evercraft.fallen.series-bible.v1`.

It can lock:

- character identity and immutable physical traits;
- character voice profile IDs;
- locations and landmark traits;
- props and recurring objects;
- brand identity;
- visual/style rules;
- canon facts established by earlier episodes.

An episode may submit continuity claims and dialogue. Fallen checks those requests against the bible before compiling the film plan. Locked contradictions fail closed. New canon is emitted as proposed canon for review instead of being silently committed.

The resulting `evercraft.fallen.series-plan.v1` contains:

- the normal editable film plan;
- the complete continuity report;
- voice-locked dialogue cues;
- proposed canon;
- a SHA-256 digest of the source bible;
- a SHA-256 canon receipt for the episode;
- continuity instructions attached to every requested generated shot.

This is the foundation for recurring cartoons, serialized films, recurring commercial characters and brand campaigns where identity must survive across many generations and editing sessions.

## Creative Council

Fallen now has a separate pre-production swarm called the **Fallen Creative Council**. It is registered in Saban as `fallen-creative-council` and fans fourteen owned creative roles across each planned scene or semantic coverage gap before provider execution.

The current crew is intentionally cross-system rather than a new isolated team:

- **Little Red Studio** owns story architecture, world building and brand art direction.
- **ForensiScope Create** owns visual evidence scouting and documentary-truth boundaries.
- **Fallen** owns cinematography, data graphics and edit rhythm.
- **Kaidance** owns sound direction.
- **Human Experience Sentinel** owns the beauty judgment.

Four additional audio production specialists now complement the original sound director: voice-performance director, music composer, sound-design engineer and mixing engineer. Their output is direction and rejection criteria, not an unverified provider render or a claim that anyone has listened to the final mix.

Each role returns a structured note. Saban reconciles the notes into an `evercraft.fallen.creative-council-reconciliation.v1` receipt with one **creative genome** per shot. The genome contains story, camera, coverage, graphics, world, edit, sound, art-direction, truth and beauty constraints plus a unioned rejection contract. A scene cannot silently pass as "finished" merely because it rendered.

The council is deliberately provider-neutral. It performs no model call by itself and creates no synthetic media claim. Its job is to make the downstream asset search/generation request much harder to misunderstand, and to give provider output a concrete visual contract to satisfy.

Build a council inventory from a film plan:

```bash
npm run media:studio -- council ./tmp/plan.json ./tmp/creative-council.json
```

Run the bounded Saban proof:

```bash
npm run proof:saban-fallen-creative
```

## Shot Tournament

Fallen now has a second governed swarm after the Creative Council: the **Shot Tournament**. The Creative Council defines what a shot must accomplish; the tournament decides which produced candidate is allowed to advance.

The jury uses eight independent roles:

- subject coverage
- composition
- motion
- continuity
- documentary truth
- brand fidelity
- beauty
- editability

The tournament is evidence-bound. Visual scores must come from verified observation receipts with evidence references. Missing visual evidence blocks a judge instead of inventing a quality score from metadata or filenames. Truth checks are fail-closed: incomplete provenance, unknown source state, or unlabeled synthetic/modelled visualization cannot advance.

Hard-fail dimensions such as subject coverage, continuity, truth and editability eliminate a candidate regardless of how attractive it is. This prevents a visually impressive but incorrect or misleading render from winning on aesthetics alone.

### Deliberate candidate exploration

Before generation, Fallen can compile multiple **different visual strategies** for each Creative Council shot instead of cloning one prompt with different random seeds. World-intelligence scenes explore source-first documentary, spatial/data fusion, cinematic scale, and proof/detail treatments. Product/workflow scenes explore real product capture, spatial workflow, data proof, and human context. Every variant inherits the same must-show, truth, provenance and brand constraints, plus the reconciled Creative Council directives and rejection contract.

```bash
npm run media:studio -- explore ./tmp/creative-bundle.json ./tmp/exploration.json
```

The tournament therefore compares competing creative hypotheses, not merely stochastic variants of the same idea.

### Visual Observer packets

Before a candidate enters the jury, Fallen can produce a deterministic observation bundle. The observer verifies the artifact digest, probes media shape, samples evenly distributed frames, hashes every sampled frame, measures objective motion activity for video, and emits an objective editability receipt. Visual analyzers must cite the packet's artifact or frame hashes in any additional subject/composition/motion/continuity/brand/beauty receipt; receipts citing evidence outside the packet are rejected.

```bash
npm run media:studio -- observe ./tmp/candidate.json ./tmp/observation.json ./tmp/frames
```

This keeps the visual jury grounded in the exact candidate bytes it is judging.

Build a tournament inventory:

```bash
npm run media:studio -- tournament ./tmp/candidates.json ./tmp/tournament.json
```

Run the bounded Saban proof:

```bash
npm run proof:saban-fallen-tournament
```

## Journal education bridge

Fallen can now accept the canonical Evercraft Journal production contract `evercraft.fallen.journal.production.v1` and compile a render-ready world-intelligence Visual Stage without granting publication authority.

The bridge is deliberately fail-closed. It requires package, mission and work identity; source and evidence lineage; a releasable freshness state; fresh volatile claims; resolved visual-rights state; and visual-layer source references that are already present in the approved Journal package. Stale, contradicted, unknown or out-of-package current-state evidence is rejected before the visual stage is created.

Compile a Journal package into a Fallen stage:

```bash
npm run media:studio -- journal-story ./tmp/journal-brief.json ./tmp/journal-stage.json ./tmp/journal-stage.receipt.json
```

The resulting receipt binds the Journal package identity to the Fallen stage and explicitly sets `publication_authority: false`. Rendering and Evercraft Clip distribution remain separate downstream gates.

## World Forge

Fallen includes **World Forge**, the Studio's native 3D/spatial authoring layer. Its canonical project schema lives above any one renderer, so the editable world remains Evercraft-owned.

Current implementation includes scene hierarchy, editable meshes, PBR material contracts, modifier stacks, procedural graph contracts, animation/simulation contracts, versioned receipt-backed mutations, a WebGL2 editor at `/fallen/world-forge`, typed command planning, cinematic-shot binding, and the owned `evercraft-native-wireframe-v1` preview renderer.

```bash
npm run media:studio -- world-forge-validate ./tmp/world.json ./tmp/world.validation.json
npm run media:studio -- world-forge-mutate ./tmp/world-mutation.json ./tmp/world-mutation.result.json
npm run media:studio -- world-forge-render-plan ./tmp/world-render.json ./tmp/world-render.plan.json
npm run media:studio -- world-forge-shot ./tmp/world-shot.json ./tmp/world-shot.contract.json
npm run media:studio -- world-forge-preview ./tmp/world-preview.json ./tmp/world-preview.svg ./tmp/world-preview.receipt.json
```

The native wireframe renderer is deliberately preview-only. It emits a digest-backed receipt and does not claim production-render or publication authority.

See `WORLD_FORGE.md` for the architecture and roadmap.

## Visual Stage

Fallen now has a deterministic layered graphics surface above the legacy clip concatenator. A visual stage contains a virtual camera plus independently animated media, text, shape, geo, metric and timeline layers. Layers support local translation, scale, rotation, perspective, parallax and evidence state.

The stage compiler emits a self-contained browser surface with explicit `window.__evercraftRenderAt(seconds)` and `window.__evercraftRenderFrame(frame)` controls. A render worker can therefore request an exact frame repeatedly and receive the same composition rather than recording a wall-clock animation.

Evidence state is part of the scene graph. Modeled, inferred and synthetic visualization layers require source references, and the browser renderer visually distinguishes modeled/inferred/synthetic geo routes from observed/source-grounded routes.

Build a browser-renderable stage:

```bash
npm run media:studio -- stage ./tmp/stage.json ./tmp/stage.html
```

### World-intelligence compiler

A structured world-intelligence story can compile directly into a visual stage with real subject footage, an optional Evercraft set plate, a map plate, routes, tracked points, metrics and a timeline:

```bash
npm run media:studio -- world-intel ./tmp/story.json ./tmp/world-stage.json ./tmp/world-stage.html
```

This is intended for Week in Motion, TOWI, FAIE and other geography/time/scale-heavy stories where the visuals need to carry the explanation rather than sit behind typography.

## World Forge glTF / GLB scene intake

The native World Forge editor at `/fallen/world-forge` can import glTF 2.0 and GLB 2.0 into its canonical project schema. Scene hierarchy, local transforms, shared geometry assets, scalar PBR material state and embedded PNG texture assets are preserved, with source and rights declarations recorded in the import receipt.

Use **Import glTF / GLB** in the editor for browser uploads up to 4 MB. For larger local files, prepare a payload containing `sourcePath` and explicit `options` (`sourceRef`, `rightsState`, `license`) and run:

```bash
npm run media:studio -- world-forge-import-gltf ./tmp/gltf-import.json ./tmp/imported.world-forge.json ./tmp/import.receipt.json
```

The current slice decodes embedded non-interlaced 8-bit PNG images from data URIs or bufferViews into bounded RGBA8 assets, with sRGB/linear semantics and sampler metadata. Browser import is capped at 4 MB source, 32 primitives, 25,000 vertices and 4 MiB decoded texture bytes; the local CLI has higher but still bounded ceilings. It does not fetch external image URLs or decode JPEG/WebP/interlaced PNG. Cameras, skins, animations and morph targets remain unsupported; unsupported geometry/extensions and external buffer URLs fail closed. glTF remains an interchange input, not a replacement project format or an external renderer dependency.

## Evercraft Studio World

Week in Motion now has a canonical virtual headquarters instead of disposable backgrounds. The world schema fixes room identity, set-plate asset IDs, camera anchors, display geometry and permitted room-to-room transitions so episodes can revisit recognizable spaces without silently rebuilding the building every week.

The first world contains seven recurring rooms:

- Lobby
- Global Operations
- Product Gallery
- Research Lab
- Field Bay
- Proof Room
- Observation Deck

Display surfaces are named contracts such as `subject-wall`, `world-wall`, `ops-strip`, `hero-product`, `evidence-wall` and `receipt-wall`. Story content binds to those surfaces while the room geometry remains canon. A stable world digest lets later production receipts prove which studio layout an episode used.

Compile one room:

```bash
npm run media:studio -- studio-room ./tmp/global-ops.json ./tmp/global-ops.stage.json
```

Compile a room journey:

```bash
npm run media:studio -- studio-journey ./tmp/week-journey.json ./tmp/week-journey.plan.json
```

The journey compiler fails closed on room movements that are not in the studio transition graph instead of inventing new hallways or changing geography between episodes.


## Virtual Production Stage

Studio World room cards are useful for previews, but they are not the final Week in Motion grammar. Fallen's **Virtual Production Stage** compiles the canonical HQ into one continuous world-space so the camera and host can physically travel through it.

The compiler adds:

- one shared stage spanning multiple canonical rooms rather than concatenated room cards;
- an evidence-bound host performance layer from an approved image or alpha-video asset;
- mandatory host identity evidence and source references, with synthetic host identity rejected;
- host movement tracks that continue through room transitions;
- camera modes for host-follow, wide reveals and pushes into named display surfaces;
- room-local motion shifted onto the episode clock so screens and graphics wake up when the host reaches that department;
- looping performance plates for longer walkthroughs;
- preserved evidence state and provenance on the product screens inside the environment.

Compile a hosted episode:

```bash
npm run media:studio -- virtual-production ./tmp/week-episode.json ./tmp/week-production-plan.json ./tmp/week-stage.html
```

Prepare a real host performance plate before rendering:

```bash
npm run media:studio -- host-plate ./tmp/host-plate-prep.json ./tmp/host-plate.receipt.json
```

The host-plate path accepts an already-alpha source or chroma-keys an explicitly supplied performance recording into VP9 WebM with alpha, strips audio, hashes the input/output, and emits an identity/provenance receipt. This gives the studio a practical route for a real founder walkthrough without fabricating a likeness.

A beat may also mount a transparent foreground occlusion plate above the host. That lets architecture, desks, railings and door frames pass in front of the presenter while the canonical room remains behind them, creating a proper 2.5D set instead of a person pasted over a background.

The output is one Visual Stage suitable for the existing private Fallen Render Workers and distributed exact-frame renderer. Render completion still does not grant publication authority.

The production boundary is deliberate: Fallen can move an approved host reference through the world, but it will not fabricate a founder identity merely because a script asks for one. A real Week in Motion host pass requires an approved Jesse reference/performance asset or another explicitly licensed host asset.

## Visual Model Fabric

Fallen's visual quality ceiling cannot be the browser/FFmpeg compositor. The compositor is the stage and finishing room; cinematic generation belongs behind a provider-neutral model fabric.

The Visual Model Fabric routes a shot request across multiple verified visual engines while preserving the Creative Council brief, continuity digest, identity references, start/end frames, motion references, rights requirements, provenance requirements and target media shape. Candidate fanout prefers provider diversity so a shot tournament compares genuinely different cameras instead of four variants from one engine.

A routed candidate is never publishable by itself. Every generated artifact must return a digest-bound execution receipt, survive visual observation and the Shot Tournament, pass production admission, and only then enter the virtual-production timeline.

A model declaration is not an execution claim. An external visual engine only becomes usable when its adapter is independently verified; missing, unverified or failed adapters fail closed and cannot contribute a candidate.

The fabric also models governed finishing passes. Lip-sync and upscaling happen after tournament selection so expensive finishing work is not wasted on losing candidates and the winning source digest remains traceable.

```bash
npm run media:studio -- model-plan ./tmp/visual-model-payload.json ./tmp/model-plan.json
npm run media:studio -- finish-plan ./tmp/finish-payload.json ./tmp/finish-plan.json
```


### Camera adapters

The first provider adapters are intentionally subordinate to Fallen:

- **ElevenLabs / Veo 3.1**: asynchronous video generation through the current ElevenLabs Image & Video API, with start/end-frame provider assets, local artifact capture, SHA-256 receipts and explicit commercial-rights state.
- **Runway / Gen-4.5**: text-to-video or start-frame image-to-video through the current Runway task API, with local artifact capture and provider task receipts.

Neither adapter becomes executable because a credential happens to exist. Both require `verified=true` **and** an explicit paid-generation authorization flag. Provider failures stay candidate failures; they never become accepted assets.

Provider-generated media enters Fallen as `generated_visualization`, never as observed evidence. It must become a Shot Tournament candidate, win selection, and then pass the timeline/production-grade contracts before it can replace a clip.
### Non-destructive timeline

Fallen now keeps the edit alive instead of flattening every generation into a final render. The timeline core stores reusable assets on named video/overlay/voice/music/SFX/caption tracks and uses optimistic versioning for safe edits.

A regenerated shot can replace one clip **in place** while preserving its clip identity, start time, duration and downstream timing. Moving or trimming a clip produces a digest-bound mutation receipt rather than silently rewriting the project.

This is the editing contract the Studio Agent layer can target: plan a change, mutate one bounded part of the timeline, preserve everything else, then hand the result back to a human or another governed agent.

### Production-grade gate

CI specimens prove mechanics, not aesthetics. Fallen now has an explicit production-grade gate so a mannequin, test fixture, geometry-only set or text-dominant composition cannot silently become a finished Week in Motion scene.

A publishable beat must carry real/verified capture, licensed media, continuity-bound cinematic generation, or meaningful data visualization as hero media. Host-visible beats require identity binding. Generated cinematic media requires continuity binding. Test fixtures are forbidden.

```bash
npm run media:studio -- production-grade ./tmp/beats.json ./tmp/production-grade.json
```

This gate intentionally separates **renderer proof** from **editorial-quality output**.


## Visual themes

The Visual Stage carries a renderer-level theme contract instead of relying on scattered hard-coded CSS. Theme identity participates in the stage digest, so changing the visual system changes the reproducible render identity.

The canonical `evercraft-core-v1` theme uses the current Evercraft palette:

- Core Black: `#080B0B`
- Engineering White: `#F5F5F2`
- Titanium: `#B7BDC5`
- Champagne Gold: `#B79A56`
- Electric Ice Blue: `#4FB8FF`

Theme tokens drive stage background, primary and secondary text, metrics, evidence badges, map grids, observed routes, modeled routes, tracked points and timeline elements. Public-source evidence defaults toward Electric Ice; modeled, inferred and synthetic visualization defaults toward Champagne Gold.

Both the browser preview and private Chromium renderer consume the same theme contract. World-intelligence scenes and the canonical Evercraft Studio World opt into `evercraft-core-v1` by default.

## Distributed rendering

Visual Stage frames can be sharded across multiple private Fallen Render Workers. The planner creates exact, non-overlapping frame ranges; workers render only their assigned lattice slice; the coordinator retrieves each PNG through the worker's authenticated artifact endpoint, re-hashes the bytes locally, proves full no-gap/no-duplicate coverage, and only then assembles the master with FFmpeg.

A render job ID is separate from the shared asset scope ID. Multiple frame shards can therefore reuse one staged source-media scope instead of copying the same large footage once per shard.

Create a plan:

```bash
npm run media:studio -- render-plan ./tmp/render-plan-input.json ./tmp/distributed-plan.json
```

Run the coordinator:

```bash
FALLEN_RENDER_WORKERS='[{"id":"node-a","url":"https://renderer-a","token":"..."},{"id":"node-b","url":"https://renderer-b","token":"..."}]' \
  node systemia/media-studio/distributed-render-coordinator.mjs \
  ./tmp/distributed-plan.json ./tmp/master.mp4 ./tmp/master.receipt.json
```

The final receipt binds the stage digest, complete ordered frame-hash lattice, worker shard receipts, assembled MP4 hash, and explicitly leaves publication authority downstream.

## Architecture direction

1. **Understand**: sample source media, identify exact moments, people, products, locations and scene semantics.
2. **Remember**: maintain persistent series/brand bibles, identity fingerprints, canon and approved evolution.
3. **Direct**: turn intent into a storyboard, camera language, dialogue, performance direction and coverage plan.
4. **Generate**: compile provider-neutral production needs, then route only to verified departments that satisfy continuity, rights, provenance, timing and media-shape requirements.
5. **Reconcile**: compare generated assets against identity, canon, provenance and quality requirements before accepting them.
6. **Edit**: preserve scene-level regeneration and non-destructive versions instead of flattening the project too early.
7. **Render**: assemble deterministic platform-ready outputs with audio mixing, captions and delivery variants.
8. **Scale**: export bounded production needs to Saban, where independent guards verify continuity, identity requirements, voice, rights, provenance and timing before reconciliation.
9. **Distribute**: package only admitted outputs for Evercraft Clip and other authorized publishing lanes.

## Visual coverage rule

Fallen now treats named physical subjects as a coverage contract. If a brief says battleships, tanks, wildfire, aircraft, charging stations or another recognized concrete subject, the plan records whether that subject is actually represented by source media. Missing subjects produce explicit generation requests with minimum on-screen time and a prohibition on substituting generic typography. Documentary/source-grounded media is preferred for real-world events; synthetic material must remain labeled visualization rather than evidence.

## Next engineering slices

- Visual identity fingerprints from approved reference assets.
- Scene-level visual understanding and exact-moment selection.
- Provider-neutral image/video generation adapters.
- Voice generation, performance direction and voice-consistency verification.
- Music and SFX planning, ducking, stems and loudness normalization.
- Automated lip-sync and dialogue timing adapters.
- Multi-track editor UI and single-shot regeneration.
- Continuity QA that compares generated frames against the series bible before accepting them.
- Provider execution adapters behind the now-registered Saban production contract.
- Saban fanout for shot generation and variant exploration with deterministic post-generation reconciliation.
- ForensiScope ingest for long source footage and reusable scene retrieval.
- Kaidance scoring/music handoff and Evercraft Clip delivery.
- Metered API/MCP access, workspaces and reusable brand/series kits.

## Safety and provenance

Unknown rights produce a warning. Restricted assets fail closed. Synthetic shots remain synthetic in provenance. Fallen must not invent factual product claims simply because a commercial prompt asks for them. Series canon changes should remain explicit and reviewable.

## Release state

The current code is a source-stage engine with executable planning/rendering slices, deterministic continuity tests, production-admission tests, and a bounded Saban production proof. It must not be advertised as a publicly live end-to-end creative platform until deployment, provider execution and real media canaries are independently verified.


## Phenomenon Canvas

Fallen now has a dedicated evidence-bound renderer for stories where the physical process itself should carry the explanation: currents, winds, rivers, smoke transport, migration, traffic flow, aircraft movement and other time-varying fields.

The contract deliberately forces restraint. One visual answers one phenomenon. Motion, color and brightness must each have an explicit semantic meaning, and all field provenance must resolve to the approved source set before rendering. A modeled field stays labeled MODELED rather than being cosmetically promoted into an observation.

The renderer compiles into a first-class `evercraft.fallen.visual-stage.v1` with a governed `phenomenon` layer. That means the same source package can drive vertical social cuts, widescreen explainers and the existing distributed exact-frame render fabric instead of screen-recording a wall-clock animation.

Compile a browser preview or a distributed-render stage:

```bash
npm run media:studio -- phenomenon ./tmp/phenomenon.json ./tmp/phenomenon.html ./tmp/phenomenon.receipt.json
npm run media:studio -- phenomenon-stage ./tmp/phenomenon.json ./tmp/phenomenon.stage.json ./tmp/phenomenon.receipt.json
```

The owned render workers explicitly admit this bounded layer while continuing to reject arbitrary HTML, unmanifested local files and external web media. The receipt records the evidence state, source references, streamline/sample counts and the stage digest. Render completion does not grant publication authority. Evercraft Clip remains downstream.


## Cinematic Sequence continuity

Fallen now has a scene-level continuity compiler above individual model calls. It treats a sequence as one physical performance instead of a bag of unrelated prompts.

The contract locks:

- character blocking from shot start to shot end;
- screen direction and the 180-degree axis;
- dialogue eyelines and conversational geography;
- location/environment references;
- character identity references;
- lens, shot scale and camera movement intent;
- action-continuity IDs across cuts;
- selected-shot end-frame carryover into the next generated shot.

Continuous shots fail closed when the prior verified end frame is missing. An in-progress action cannot silently teleport a character to a new side of the frame, reverse facing direction, or cross the established axis unless the shot explicitly declares an axis reset. That reset also breaks automatic end-frame carryover so the geography must be re-established deliberately.

Compile a scene:

```bash
npm run media:studio -- cinematic-sequence ./tmp/sequence.json ./tmp/sequence-plan.json
```

Bind a verified prior end frame into one shot's provider-neutral visual request:

```bash
npm run media:studio -- cinematic-shot ./tmp/shot-binding.json ./tmp/visual-request.json
```

This layer does not generate media or grant publication authority. It makes downstream Veo, Runway and future visual engines obey the same physical scene grammar and gives Shot Tournament/continuity QA an explicit contract to judge against.

## Fallen Sessions / PulseGrid

Fallen Sessions is the music-production surface inside Fallen. PulseGrid is its canonical session engine.

The music layer follows the same durable boundary as the rest of Fallen: the project graph is Evercraft-owned while synthesis, effects and future third-party devices remain replaceable execution departments.

The canonical graph lives in `pulsegrid-session.ts` and models transport, tracks, scenes, clips, notes, step probability, microtiming, automation, track DSP and reversible edit receipts. `pulsegrid-clock-worklet.js` provides the audio-thread timing source used by the browser engine alpha.

Non-negotiable rules:

- human UI, controllers, code and agents edit the same session graph;
- machine edits return explicit reversible receipts;
- source recordings and imported assets retain provenance;
- public discovery state is separate from commercial readiness;
- Fallen Sessions may be publicly discoverable while checkout remains disabled;
- PulseGrid integrates with Fallen rather than evolving as a separate hidden DAW codebase.

### PulseGrid 0.6 composition graph

PulseGrid clips are no longer fixed to one 16-step bar. The canonical graph supports 1–16 bars per clip while preserving a 16-step-per-bar musical grid for the current engine.

Notes now have stable IDs and semantic operations for add, move, resize and delete. Clip-length changes resize steps, probability, microtiming and automation together; shrinking a clip deterministically removes or trims out-of-range notes instead of leaving corrupt hidden state.

These mutations return reversible receipts with before/after state so human UI, controllers and agents can share one edit model.

### PulseGrid 0.7 executable undo

PulseGrid receipts now retain the exact semantic operation request that produced them, and reversible receipts can be deterministically applied in reverse through `undoPulseGridReceipt`.

Undo is state-aware rather than cosmetic. It restores transport values, track DSP parameters, individual steps, note additions/moves/resizes/deletions, and full pre-edit clip snapshots for destructive clip-length changes. Every undo is validated against the canonical session graph and creates its own receipt linked to the original receipt through `undo_of`.

This makes the promise of reversible agent edits executable inside the engine rather than merely descriptive metadata.

### PulseGrid 0.8 variation forks

PulseGrid can fork a source clip into another scene through `clip.fork_variation` without mutating the source. The new clip receives a distinct identity while preserving musical content, and its provenance records `parent_clip_id`, source scene and the actor that created the branch.

This gives agents and musicians a native “try another idea without sacrificing this one” primitive. Later edits to the variation are isolated from the source, and executable undo restores the destination scene that existed before the fork.

### PulseGrid 0.9 atomic edit plans

PulseGrid can now apply a named musical intent as an atomic transaction through `applyPulseGridTransaction`. A plan may contain up to 128 canonical operations. Every child edit is executed against a private working session; if any child fails, the caller receives an error and the source session remains untouched.

A successful plan emits child receipts linked by one transaction ID plus a parent `transaction.apply` receipt containing the explicit intent, affected targets, child receipt IDs, and pre/post session-state snapshots. Undoing the parent transaction restores the complete pre-plan musical state while preserving the audit trail.

This is the execution boundary for future semantic requests such as “make the chorus hit harder”: the model must resolve the request into explicit graph operations, then commit them as one validated reversible plan instead of issuing unrelated mutations.

### PulseGrid 0.10 browser-native core

The canonical PulseGrid session engine no longer imports Node's `crypto` module. Runtime graph IDs use `globalThis.crypto.randomUUID()` where available, with a clearly non-security fallback reserved only for local graph identity.

`pulsegrid-browser.ts` is now the explicit browser entrypoint for the same canonical engine used by Node/CI. The media-studio test suite bundles that entrypoint with esbuild using `platform: browser` and fails if a Node-only dependency leaks back into the core.

This removes the architectural excuse for maintaining a separate browser-side session model. The next UI integration should import this entrypoint and adapt presentation/audio execution around it rather than reimplementing musical state.

### PulseGrid 0.11 canonical UI

The Forge React shell now exposes `/fallen-sessions` as a first-class product route. The UI imports `pulsegrid-browser.ts` directly, so editing a note, changing clip length, forking a variation, running an atomic creative plan, undoing a receipt and exporting the graph all operate on the same canonical PulseGrid engine used by CI and Systemia.

The route currently emphasizes graph editing and provenance rather than pretending the browser surface has already replaced the earlier audio workstation prototype. The next integration slice is to move the proven Web Audio/MIDI execution layer behind this same canonical graph.

Architecture tests enforce that the UI imports the canonical browser entrypoint and does not define its own `createPulseGridSession` implementation.

### PulseGrid 0.12 canonical audio execution

The canonical browser graph now has a Web Audio execution adapter in `pulsegrid-audio.ts`. The adapter does not own musical state. It accepts PulseGrid sessions, snapshots them for playback, and schedules sound from the same clips, notes, steps, probability, microtiming, track filter/delay, mute and solo state edited by the UI and agents.

The `/fallen-sessions` route now has Play/Stop and a live playhead. Session mutations update the playback snapshot, and changing scenes retargets the same audio engine.

Current audio boundary: synth and drum execution are live; canonical audio-asset storage for the Audio Take track is not yet represented in the shared graph, so imported/recorded media is intentionally not fabricated by this adapter. The earlier standalone recording/MIDI prototype remains evidence for the next asset-store migration slice.

### PulseGrid 0.13 reusable DSP + worklet timing

The canonical browser audio layer now keeps one reusable filter/delay bus per PulseGrid track instead of constructing a new feedback network on every scheduled step. Track buses are created and removed only as the canonical track set changes, parameter automation is scheduled onto those stable nodes, and `close()` deterministically disconnects every bus.

Transport timing now prefers the existing `pulsegrid-clock-worklet.js` AudioWorklet. The worklet emits future audio-clock timestamps that the adapter uses to schedule canonical scene events. Browsers without AudioWorklet support, or environments where worklet module loading fails, fall back explicitly to the prior AudioContext lookahead scheduler.

The UI exposes clock mode, browser-reported latency and live DSP-bus count. Static architecture tests prove that `scheduleStep` reuses the track-bus map, that the worklet and fallback paths both exist, that clock/DSP cleanup is explicit, and that the adapter remains a consumer of `PulseGridSession` rather than a second musical state owner.

Stopping playback keeps the bounded track buses warm for the next play cycle. Closing the engine tears down the worklet, clock sink, every track bus, master node and AudioContext.


### PulseGrid 0.24 canonical arrangement graph

The arrangement matrix that was already present in `PulseGridSession` is now an explicit editable graph surface instead of latent state. Each track owns a fixed sixteen-bar arrangement row; each slot is either empty or references one of that track's canonical scenes.

Arrangement edits use the reversible `arrangement.set_slot` operation. The operation resolves rows by canonical track identity, validates bar and scene bounds, emits an explicit receipt target, participates in atomic edit plans, and can be undone without bypassing graph validation. Session validation now rejects malformed arrangement dimensions and out-of-range scene references.

Fallen Sessions exposes the same matrix as a horizontally scrollable track-by-bar editor. The browser does not mutate `session.arrangement` directly.

Transport remains scene playback in this slice. Arrangement playback is intentionally deferred until the audio scheduler consumes the canonical timeline itself; the UI states that boundary instead of implying the timeline is already audible.
