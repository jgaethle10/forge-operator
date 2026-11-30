# Founders Arena II: Living World (optional mode)
Keep the public standalone campaign in PR #2663 unchanged. This new mode is a shared persistent strategy world, not a replacement for private campaigns. Start with a single owned authoritative world on NextGen; no new timer or third-party runtime. Systemia admits and verifies work, Kaidance supplies existing five-minute opportunities for bounded world progression. Never equate a company heartbeat with an already executed game tick.

## Source prototype
- Deterministic axial hex map, frontier admission and append-only map expansion as space becomes scarce.
- Existing cities and terrain preserved. New capitals spaced at least 3 hexes apart.
- Bounded maximum radius 24, 128 participants; actual admission may hit terrain capacity earlier. No unlimited scaling claim.
- Pure revision-checked state transitions: join, adjacent land claim, authorized clock advance, basic resource production and public redacted snapshot.
- No live multiplayer, networking, durable database, browser integration, independent LLM civilizations, narration, or production changes in this slice.
- Eight direct pure-core checks passed in the authoring environment; 64 admissions yielded radius 16 and 817 tiles. Committed Node regression suite awaits execution in CI/owned hardware.

## Integration gates
1. Reuse the World Engine's canonical snapshot/replay concepts; implement schema-validated durable snapshots, transactional append-only command ledger, unique command IDs and exact-once heartbeat slot admission. JSON round-trip alone is not persistence.
2. Use a distinct server-authoritative strategy contract, not the existing 40-object Worlds vault schema. Authenticate player sessions and bind actor server-side; never trust actor, resources, revision or clock authority supplied by browsers. Reject stale writes, apply atomic transactions, bound history and resource counters, backup/restore, rate-limit, enforce moderation and recovery. Keep the clock identity private. Use owner-approved test participants only until security gates pass.
3. Add separate opt-in Living World entry in existing game, start with private invites. Read-only public observer projection; join requests, revision-aware commands, frontier map rendering. Do not embed credentials or private infrastructure addresses. Preserve offline campaign behavior.
4. Register bounded review work with existing Systemia/Kaidance runner after inspecting current canonical integration; no parallel scheduler. Deduplicate using admitted heartbeat slot and ledger transaction. Keep manual player actions responsive; clock progression separate. Pause world growth when capacity or safety thresholds trip.
5. Add offline protection (bounded resource accrual, no irreversible unattended conquest during initial pilot); add diplomacy, AI stewardship, seasonal worlds and fair conflict rules only after multiplayer persistence and fairness tests.
6. Add optional Bella narration and sovereign model influence through private service boundaries, not arbitrary public requests. Publish only approved game narration and safe public state.
7. Verify two independent clients, simultaneous join, stale and forged requests, restart recovery, backup restore, duplicate tick, mobile UX and HTTPS. Do not advertise a live persistent world until receipts support it.

Public static release remains independent; no dependency on this draft.

## Persistent pilot store (next slice)
`systemia/founders-arena/living-world-pilot-store.mjs` adds a native Node 22 SQLite transaction boundary, private 0600 database, hashed invite credentials, revocation, compare-and-set revision checks via the core, idempotent request receipts, monotonic admitted clock slots, bounded resources and recent history, and snapshot digest verification. The operator methods are NOT exposed through HTTP. The actual Systemia admission hook, service transport, browser clients, protected backup/restore and two-client hardware proof are still pending. Snapshot digest detects accidental corruption, not malicious rewriting by an administrator. Existing Worlds CI now explicitly invokes the core and pilot-store test files. Run locally with `node --test systemia/founders-arena/living-world-core.test.mjs systemia/founders-arena/living-world-pilot-store.test.mjs` on an approved Node 22.13+ host. Do not activate against production data or announce multiplayer before review.

## Private two-client transport
The next slice adds a loopback-only HTTP listener, same-origin invite-gated actions, public-safe observer snapshot, and a lightweight browser map for joining and claiming land. Credentials are held in memory by the browser; never share them in a URL or chat. There are no HTTP admin, invite or clock endpoints. A standalone operator CLI supports serve, invite, revoke and inspect. On reviewed source, Node 22.13+, use a new dedicated test directory:

```bash
node --test systemia/founders-arena/living-world-*.test.mjs
node systemia/founders-arena/living-world-pilot-cli.mjs serve "$HOME/.local/state/evercraft/founders-arena-pilot" 8798
# second private terminal (token printed once, do not paste in logs):
node systemia/founders-arena/living-world-pilot-cli.mjs invite "$HOME/.local/state/evercraft/founders-arena-pilot"
```
Open http://127.0.0.1:8798/ on the same host; invite a second local browser profile separately. Manual refresh is intentional; no automatic progression. Test both clients and restart. Do not expose the listener via the public edge: production auth/session lifecycle, rate limits, backup drills, real device acceptance, clock admission integration and full game simulation remain separate gates. Existing CI now invokes the HTTP test; earlier core/store CI step passed, latest transport CI pending at commit time.

## Bounded optional stewardship
Manual is the default. An authenticated player may delegate growth or reserve mode for 1–12 admitted ticks and cancel immediately. Growth may claim at most one adjacent free plains/forest hex at close of tick, only when the player did not claim that tick and has at least eight gold, preserving five after cost. Reserve mode makes no discretionary expenditure. Expired grants reset to manual; revocation cancels active delegation transactionally. Stewardship is rule-based, not model inference; no attacks, transfers or treaty authority. The existing slot gate prevents replay, and no clock is started by this code. New core and persistent-store regression tests are included in existing CI; verify latest head before pilot use. The earlier two-client HTTP test step passed in Worlds CI run 46349734658; this is not public multiplayer or physical-device verification.

## Existing company heartbeat integration (source only)
The company CLI has an optional dynamic import after its durable company watermark. It is disabled by default and refuses CI, unconfigured/nonprivate output roots, root execution, missing pilot DB and unsafe pilot state. The adapter uses the already-recorded company slot and the same SQLite transaction for world mutation plus slot watermark; duplicate company invocations may retry safely. Gaps do not catch up. Only after independent review, an initialized private pilot and resident deployment may an operator set SYSTEMIA_FOUNDERS_ARENA_PILOT_ENABLED=true in the existing resident environment. No timer or second process is installed. The bridge emits a private CLI receipt, not a public Kaidance status or signed mission admission. Latest CI and hardware execution remain pending.
The player endpoint now provides a text briefing based on current authoritative state and up to 30 retained events. It is not a since-last-login report. Bella is a planned voice selection (af_bella); no synthesized audio is returned or claimed. The earlier governor test step passed in run 46349919231; new heartbeat tests await CI.

## First international market (private pilot)
Civilizations can list food and timber for an exact total gold price, purchase available listings, or cancel their own. Forest tiles generate timber on admitted ticks. Listings expire after eight world ticks and each seller is limited to four active listings. Non-escrow inventory is rechecked at settlement: the listing may become unavailable if the seller spends goods elsewhere. Goods and gold transfer in one revision-checked SQLite transaction; replay receipts prevent duplicate settlement. Capacity checks refuse overflow, revoked invites withdraw listings, and public snapshots expose civilization names rather than internal actor IDs. The observer market is read-only. The authenticated browser can list, buy, cancel and refresh. New core/store regression tests are committed to existing CI; latest execution and browser acceptance are pending. No real-money payments, shipping routes, autonomous merchant activity, public deployment or external services are implied.
