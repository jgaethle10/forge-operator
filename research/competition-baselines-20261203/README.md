# Competition baseline sprint — 2026-12-03
Parent #2117. Registration confirmed separately. New isolated research code, not deployed sponsor integrations. No external data, private source, spend or public submission. Run `node research/competition-baselines-20261203/baselines.mjs`; 18/18 assertions passed in the authoring JS runtime, Node/CI readback pending. These are sanity checks, not comparative performance benchmarks.

## DECK — Dec 7, 1pm PT
Rules: https://deckthepixels.devpost.com/rules. Three equal criteria: sponsor-tool craftsmanship, novelty, cohesive finished design. Entrant-only likeness, no third-party branding, sweater image and card image plus visible Photoshop layers and honest process answers. Individual entrant must drive creation. Candidate prompt seeds for entrant to adapt in Nano Banana inside Photoshop:
- System Overload: knitted circuit traces buckle into tangled tinsel; mismatched pixel snowflakes, overflowing decorative LEDs, absurdly large knitted error ornaments; deliberate red/green/purple clashes, no logos. Card echoes an overloaded holiday control room with one clearly framed self-avatar.
- Gingerbread Datacenter: lumpy gingerbread servers, frosting cables, candy-cane cooling fans, knitted gumdrop status lights; card depicts a confectionery server room.
- Emergency Festivity: a comically overengineered knit machine with spiraling ornaments and overloaded holiday dials, patchwork neon wool and ugly pom-poms; card depicts the same machine's festive workshop.
Generate distinct sweater candidates, compare actual images on the three criteria with 1–5 internal scores and recorded reasons, refine winner, match card motifs, preserve layers and actual prompt iterations. No artwork or score claimed yet. Owner must use Photoshop Nano Banana and self-avatar; no substitute generator.

## QNX — Dec 15, 11am PT
https://qnx.devpost.com/rules. Four equal criteria: working platform engineering, complete design, real-world impact, novelty. Host tooling candidate; validate actual QNX 8 SDK/log interface; run a controlled fault-injection benchmark with normal exits, duplicate faults, delayed recovery and clock disorder; measure event classification precision/recall and time-to-diagnosis vs manual inspection. Current four assertions cover synthetic event handling only. No QNX SDK/runtime run.

## CODEGEIST — Dec 22 noon PT
https://codegeist2026.devpost.com/rules. Five equal criteria: implementation, design, impact, novelty, demo. Forge issue panel; benchmark time and correctness of evidence review vs standard Jira workflow on blinded synthetic cases; install into a clean dev site; verify permissions server-side, not a caller-supplied flag. Current gate takes prevalidated inputs; it is not auth or a cryptographic receipt verifier. Five fixture assertions passed.

## CLOUD9 — Jan 12 11am PT
https://cloud9.devpost.com/details/submission-specifics and https://cloud9.devpost.com/rules. Candidate Category 1: utility cast tendencies, not actual landing positions unless independently supported. Build team/map/player/patch/side filtering, event-to-round deduplication, sample counts, spatial heatmaps and out-of-time validation against a simple frequency baseline. Current synthetic frequency helper counts events, not distinct rounds, and is not calibrated; no match data or coach insight claimed. Three fixture checks passed. Required JetBrains usage and dataset access pending.

## TWILIO — Jan 25 5pm PT
https://twilio.devpost.com/rules. Five equal criteria: implementation, design, impact, novelty, live-call presentation. Candidate voice parts intake. Six synthetic state transitions passed; no speech/model or Twilio integration. Next implement terminal-state enforcement, field normalization, consent withdrawal, duplicate-event protection and safe human handoff; evaluate task completion, correct part identification, p50/p95 turn latency, interruptions and ambiguous model numbers using a rights-clean fixture corpus. Genuine supported voice call and zero-charge gate before submission.

## Admission and continuity
No production changes, no scheduler, no automatic publishing. Route through existing Systemia/Kaidance admission, #2117 and Revenue & Deadline Radar. Record actual sponsor tool execution separately; do not claim full entry from baseline. Keep FindMyPart and paid customers protected.


## V2 adversarial checkpoint
Commit d6c8d92ae875d092e6c37b131d18af8a176ef0c9 adds hardened.mjs, retaining V1 for comparison. Run `node research/competition-baselines-20261203/hardened.mjs`. Actual authoring-JS assertion result **32/32**: QNX 6, Forge 9, Cloud9 7, voice 10. The V2 commit subject mistakenly says 33; the executable suite and this record are authoritative. These checks are synthetic and do not establish sponsor-platform integration, performance superiority or production readiness. 
- QNX: deterministic timestamp/sequence ordering, invalid event accounting, duplicate identity suppression and unresolved failures. Need actual SDK/log mapping, conflicting-ID rejection and clock-source proof.
- Forge: issue/revision binding, revocation, exclusive expiry, future evidence checks, strict booleans and malformed input rejection. Caller-supplied flags remain fixtures, not authentication or signature validation. Need real server-side authorization and verified receipts.
- Cloud9: unique match/round denominator, empty-round inclusion, cohort restrictions, sparse-support warning. Need actual authorized GRID schema, completed-round availability timestamp and leakage-controlled evaluation; ten-round threshold is exploratory, not statistically justified. Frequencies are descriptive, not predictive performance.
- Twilio: explicit event identity, normalized fields, correction invalidation, terminal-state checks and local consent withdrawal. Need persistent dedupe, bounded session storage, downstream review queue cancellation/deletion, actual Twilio call and voice latency tests. Do not claim deletion outside the fixture state.
- DECK: still requires genuine entrant-operated Nano Banana in Photoshop and comparison of actual candidate artwork; no final artwork or submission yet.

Next gated milestone: sponsor-specific adapters, independent runtime checks, measured comparison to baseline, and actual deliverable evidence. No production modifications, external calls, purchases or new scheduler.