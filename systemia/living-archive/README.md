# The Living Archive — internal operations review surface

Reuse the existing Evercraft Institutional Memory product (#1932), its Living Archive identity and Evercraft OS/Mnemosyne & Context product context. Reconcile existing continuity work (#1922), Portfolio Sentinel and any recovered memory services before introducing a writer or store. This is a review prototype, not a second canonical memory system or a public release.

## Run locally
Open `site/index.html` directly in a browser on an authorized owned device. No build, network dependency, server, login or scheduler is included. Never serve the internal interface publicly or paste raw archive contents. Use only reviewed, redacted, explicitly approved metadata. A browser reload clears the session; export review drafts before closing. The import example is synthetic and not automatically loaded.

## Integration contract (proposed, not implemented)
1. Keep source archives immutable in owned private storage. Reconcile archive manifest, original database/source identity, record ID, sequence and SHA-256 using the recovery tooling. Resume from existing durable cursors; prove contiguous coverage or explicit gaps. Do not reinterpret ingestion order as event chronology. Quarantine conflicting duplicate IDs or sequence/hash changes rather than overwriting evidence.
2. An authorized existing Systemia memory/recovery adapter projects bounded redacted metadata into the exact `evercraft.archive.projection.v1` contract documented in the UI. Private source identifiers must be mapped to opaque references; exclude secrets, PII, private paths, raw prompts and third-party content without rights. Privacy flags in an input are assertions, not enforcement; the adapter must enforce ACL, redaction, rights, and integrity before handing off. Import batches in source order (1–10,000 each); the UI checks schema, uniqueness, increasing sequence and required reference presence, not actual archive hashes/signatures.
3. Store authorized review events separately from source evidence, with reviewer ID, timestamp, previous event, justification, confidence and receipt IDs. State transitions: raw history -> reviewed evidence; verified lesson only with authorized independent validation; hypotheses remain hypotheses; planned work requires admission; completed current action requires a current execution receipt and acceptance verification. Never promote imported historical status or a draft into operational fact solely from a browser selection.
4. Export `evercraft.archive.review-drafts.v1` as a proposal only. Existing Systemia admission must check active GitHub issues/PRs, canonical project identity, existing mission and pending dispatch, owner, permissions, prerequisites and spending gates. Bind an idempotency key to source identity + evidence digest + proposed action identity; enforce durable concurrency and deduplication. Route to current issue or propose a sanitized new issue when no match. GitHub remains canonical for code/work; private evidence remains on owned infrastructure. Kaidance consumes approved changes on its existing heartbeat; no additional cron/timer/agent loop.
5. Return admission, execution and acceptance receipts into private review projections, linking commercial, research, continuity, engineering and rebuild lanes. No revenue claims from a historical opportunity or a proposed action. Commercial case study must use separately approved, sanitized evidence; use existing Knowledge Activation and Institutional Memory offers rather than new payment rails.
6. At scale, use an existing owned private query/index service if suitable; otherwise propose one after inventory. Provide cursor pagination, source stream high-water marks, server-side filters and per-view counts, failure clustering backed by actual evidence, and review/action event persistence. UI's session-only pagination is not a production archive index.

## Acceptance gates
- Confirm existing memory/recovery/runtime ownership and active work, no duplicate scheduler or store.
- Verify a bounded real archive batch against original bytes, manifest, record order, uniqueness, privacy exclusions and durable cursor; keep archive read-only.
- Demonstrate authorized end-to-end search, evidence lookup, review receipt, conflict-checked action admission into an existing issue/mission and current completion receipt.
- Negative cases: conflicting duplicate, gaps, fabricated receipt, stale evidence, sensitive fields, unauthorized view, repeated export/admission, concurrent review, stale project, rejected task; no archive mutation.
- Verify authorized owner-only serving on NextGen/Penguin, not public GitHub Pages or third-party runtime. No Base44. Rollback and release receipt required.
- Independently test browser UI, large-batch limits and adapter performance. No runtime/deployment or actual recovery import is asserted by this branch.

## Observed prototype checks
JavaScript parsed; initial validator passed 10 synthetic checks (ordered batch, duplicate, out-of-order, unknown raw field, privacy marker, unsupported completion, noncanonical issue URL, invalid date, reference-backed assertion shape, cross-batch duplicate). Subsequent update parsed and uses tuple identity, groups repeated failure signals by system/capability, and leaves raw history visible until authoritative review. No browser or live archive tests performed yet.

## Review-to-action bridge
`preflight.mjs` is a read-only adapter boundary. It accepts the browser's review draft export (at most 250 proposals per batch), requires local authorized-review, verified-evidence and complete work-coverage resolvers, compares the exact original record identity and hash, reconciles existing missions/issues, and suppresses duplicate action identities within a batch. Unknown, unavailable or conflicting work is held. The bridge emits proposals only, with stable canonical action identity material; the existing Systemia admission layer must perform a fresh atomic recheck and durable cross-batch deduplication.

Reuse the existing One-Body contract (`systemia/organism/ONE_BODY.md`), ambient memory fabric and source-vault custody where applicable. The source vault covers committed Git objects, not recovered database history; do not confuse its proof with archive record verification. No new database, writer, scheduler, provider or automatic dispatch was added.

Run the synthetic proof on the owned host:
```sh
node systemia/living-archive/preflight.proof.mjs
```
All 17 assertions passed when the committed JavaScript was evaluated with equivalent assertions in a sandbox. Native Node execution, real resolvers, durable admission and actual private archive evidence are unverified. The next gate is to bind existing authenticated local resolvers without introducing another store or heartbeat, then run a bounded real record through preflight.
