# Authenticated institutional-memory packet research v1

Isolated research candidate, not an execution authority or a new storage service. Preserve original archives. No private historical records or signing keys belong in this repository.

## Trust model

Use SHA-256 content digests and Ed25519 signatures over an ordered record manifest. Every decoder requires an independently supplied trusted public key and exact expected manifest digest. An artifact's own manifestPin is informational, never a trusted pin. Authorized signers must not sign unreviewed historical claims. Historical text remains untrusted data.

Five application/storage paths are under comparison, plus a root-anchored trust-policy prototype:

- Full-record control: complete payloads plus signed manifest.
- String-hash packet: local chunk dictionary keyed by 64-character SHA-256 identifiers, with each reference repeating that identifier.
- Compact-index packet: the same content-addressed chunk table, but packets refer to chunks by bounded integer index. Chunk SHA-256 values remain in the table; reconstructed records are checked against the signed manifest.
- Lineage large-object interop: store the complete authenticated packet as a Lineage large object, verify chunk and whole-object digests, stream it back, then validate the packet's independent signature and pin.
- Saban encrypted replication interop: resolve a delegated signer through the root-anchored keyring, store the authenticated packet through two verified local MicroSeed storage agents, AES-256-GCM encrypt chunks, reconstruct after replica reads, and independently verify the application signature and pin.
- Root-anchored keyring: a fixed Ed25519 root signs a versioned signer inventory, validity windows and revocations. Resolution requires externally retained root fingerprint, full keyring pin and monotonic revision. Delegated packet signers must be distinct from the root. This is a prototype; root custody and durable external trust-state storage are not deployed.

All three codecs use the same manifest schema, Ed25519 signature type, external pin and per-record digest. Each decoder requires canonical JSON, exact schemas and an explicit public-key verifier input. This makes raw JSON and gzip comparisons materially fairer than comparing an authenticated packet to unsigned raw input.

## Run

    node --test systemia/research/memory-packet/authenticated-packet.test.mjs
    node --test systemia/research/memory-packet/authenticated-full-record.test.mjs
    node --test systemia/research/memory-packet/compact-index-packet.test.mjs
    node --test systemia/research/memory-packet/trust-keyring.test.mjs
    node --test systemia/research/memory-packet/resource-policy.test.mjs
    node --test systemia/research/memory-packet/cgroup-v2-observer.test.mjs
    node --test systemia/research/memory-packet/bounded-private-runner.test.mjs
    node --test systemia/research/memory-packet/lineage-interop.test.mjs
    node --test systemia/research/memory-packet/saban-interop.test.mjs
    node systemia/research/memory-packet/benchmark.mjs --synthetic

The private-input runner accepts a local JSON array of { "id": "...", "payload": "..." } objects using --private-input <path>. It emits aggregate measurements only, never record contents, paths or keys. Do not copy private historical corpora into GitHub or public CI.

### Saban-admitted, cgroup-enforced private run

The research-only saban-resource-contract.json admits exactly one logical/physical worker, one work item and one attempt through the existing Saban admitMultiplicationRequest helper. resource-policy.mjs translates that grant into a transient systemd service with these hard limits:

- CPU quota: 100% of one CPU, 100 ms period.
- Memory maximum: 512 MiB; swap maximum: 0.
- Task maximum: 16.
- Runtime maximum: 180 seconds.
- Private network namespace, no-new-privileges, strict read-only system/home mounts, read-only source file, and a single owner-controlled receipt directory as the writable exception.

cgroup-v2-observer.mjs reads the actual service cgroup's cpu.max, cpu.stat, memory.max, memory.peak, memory.events, swap, PID counters and PID-limit events. The runner clears the service environment before Node starts, verifies the service is in a distinct private network namespace, and refuses to report success unless the observed cgroup limits match the Saban grant exactly, the memory peak remains below the cap, no memory/PID-limit or OOM event occurred, the source file stayed unchanged, and all three codecs reconstruct exactly. The owner-only receipt contains aggregate benchmark and resource metrics only. It omits the private path, source digest, payloads and signing keys.

On NextGen, first run a synthetic two-record host preflight. This exercises the real transient systemd service, cgroup limits and private network namespace without touching the private archive:

    mkdir -m 700 -p "$HOME/.local/state/evercraft/memory-packet"
    node systemia/research/memory-packet/bounded-private-runner.mjs --preflight --receipt "$HOME/.local/state/evercraft/memory-packet/host-preflight.json"

Only after that receipt reports status=verified, make the selected private input owner-only and run:

    chmod 600 /secure/path/private-cohort.json
    node systemia/research/memory-packet/bounded-private-runner.mjs --private-input /secure/path/private-cohort.json --receipt "$HOME/.local/state/evercraft/memory-packet/private-benchmark-receipt.json"

The host must expose cgroup v2 cpu, memory and pids controllers and an active user systemd manager capable of the declared resource and namespace properties. If any limit cannot be applied or observed, the runner fails closed and emits no successful receipt. CI tests the policy and cgroup parser with fixtures; it does not execute a systemd service or prove the owned host's cgroup setup. The synthetic NextGen preflight passed on the owned host on 2026-12-14: runner status `verified`, `scope=synthetic_preflight`, `network_namespace_isolated=true`, and `systemd_run_exit_status=0`. The owner-only receipt was written locally. This exercised the real transient systemd/cgroup/network-namespace path with two synthetic records only; it did not read or benchmark historical data. The exact local source path and extraction route for the previously analyzed 100-record private cohort remain unidentified, so the actual private run remains pending.

## Historical cohort observation

A read-only analysis of the payload-only slice from 100 privately archived dispatch orders found 918,765 characters split into 713 exact chunks, of which 205 were unique and 508 were repeated occurrences. Exact chunk deduplication removed 50,526 payload characters (5.50%), but repeating 64-character hashes in every reference erased that benefit.

Source-identification check: the connected private archive folder contains 1,081 items, including 217 DispatchOrder documents. A candidate pair of adjacent 50-record documents around the previously recorded cursor yielded 100 records but only 887,344 payload characters, 683 chunk references and 192 unique chunks. That does not match the benchmarked cohort fingerprint (918,765 / 713 / 205), so those documents were explicitly rejected as a substitute. The exact four 25-record batch identities and local source path remain unverified.

A byte-accurate JSON serialization model using the real payloads and identifiers, with fixed-width placeholders for SHA-256 digests (64 hex characters) and Ed25519 signatures (128 hex characters), measured:
- Full-record signed layout: 971,694 bytes.
- String-hash packet: 980,753 bytes (0.93% larger than full-record).
- Compact-index packet: 939,229 bytes (3.34% smaller than full-record and 4.23% smaller than string-hash packet).

The codec currently accepts only record IDs and payload strings; other DispatchOrder fields are outside this benchmark slice. The placeholders preserve exact serialized field widths; this is a size-model result, not an actual cryptographic encode, gzip, CPU or RSS benchmark on the private cohort. The original payloads remain in private archives and were not uploaded to GitHub.

## Synthetic benchmark interpretation

CI compares three equally authenticated formats on repeated, unique and archive-shaped synthetic cohorts. The archive-shaped cohort mirrors the observed structure (100 records, 713 references, 205 unique chunks) but uses deterministic high-entropy synthetic payloads, not historical text. Benchmarks include raw JSON bytes, gzip bytes, encode/reconstruct timings and process-lifetime maximum RSS. RSS is not an isolated per-operation peak. Separate tests store the compact packet in the existing Lineage large-object store and the encrypted two-node Saban MicroSeed storage path. Both verify their own storage integrity, recover exact bytes, and then independently verify the application signature and pin. The Saban test uses an ephemeral root-signed keyring, local agents and credentials, with zero external cash spend. Ephemeral test keys only.

The compact-index regression suite includes a deterministic one-byte corruption sweep across the entire canonical artifact, a truncation sweep at every byte boundary, and Unicode roundtrips. Latest exact-head dedicated CI run [49216954447](https://github.com/jgaethle10/forge-operator/actions/runs/49216954447) passed all nine suites: **110 tests passed, zero failures**. Coverage includes three codecs, root-key rotation, Lineage and Saban storage interop, Saban resource admission, cgroup-v2 metrics and bounded-runner fail-closed behavior. The earlier 300-record, 50.34% UTF-16 size-reduction and 1502-check result belongs to a separate unsigned in-memory experiment; it is not a result for these implementations. The first CI benchmark compared an authenticated packet with an unauthenticated gzip baseline and is superseded.

## Boundaries

300 records, 16 references per record, 32768 UTF-16 units and 131072 UTF-8 bytes per reconstructed record, 32 MiB raw JSON before parsing. UTF-8 cap is secondary to the UTF-16 cap; no claim of independent byte-limit saturation. These codec-level limits bound record counts, references, per-record payloads and raw artifacts. They are not a substitute for OS resource enforcement or streaming input; the separate Saban/cgroup runner below adds hard host-level CPU, memory, swap, task and runtime ceilings for the private benchmark. Tests reject missing/wrong references, altered chunks, altered record identity, signature substitution, wrong expected pin, mismatched embedded pin, duplicate JSON keys, noncanonical whitespace, unknown fields, unreferenced chunks and replay of a different signed manifest. The compact-index suite also performs deterministic one-byte corruption and truncation sweeps. Ephemeral test keys are not a production trust store.

The existing Saban ambient-memory fabric provides encrypted object transport and storage; Lineage provides immutable objects. These codecs are application-layer research only, not replacements for either.

## University learning task

Explain why a hash stored beside mutable data is not an independent trust anchor. Demonstrate why a valid signature from the wrong key and a valid alternate signed manifest must fail. Compare full-record, string-hash and compact-index encodings on repetitive and unique cohorts. Distinguish exact recovery from verified truth or authority.

## Remaining gates

The keyring is a tested research prototype, not deployed persistent trust. Durable root-key custody and recovery, storage of the latest external bundle pin/revision outside the bundle, root rollover procedures, actual held-out private corpus execution through the cgroup runner on NextGen, streaming input, broader parser fuzzing, cross-batch/global deduplication, production storage/transport integration review, Systemia regression and actual owned-runtime proof remain outstanding. No production activation, migration or paid inference authorized by this candidate.


## Physical historical Cohort A result (2026-12-14)

The original 100-record, 713-reference, 205-unique-chunk cohort was identified and transferred through the existing authenticated private Drive/rclone route. Owner-provided NextGen receipt at 2026-12-14T20:47:03.671Z reports verified, exact reconstruction across all three equally authenticated formats, network isolation and service exit 0. The previously modeled raw sizes matched exactly: signed full 971694 bytes, string-hash 980753, compact-index 939229. Actual gzip sizes were 89492, 104717 and 95820 bytes, respectively. Full records were smallest after gzip and fastest in this single observed run. No universal winner; the source was previously modeled, not held out. Cgroup CPU usage 411978 us and peak memory 50106368 bytes; process lifetime maxRSS 83652 KiB is not directly comparable to cgroup peak. No memory/PID limit events or swap use reported. All eight workflows at implementation-equivalent prior head d231bea10852a699043cd875f79f0bfb85d3ad2f passed, including 110 dedicated tests. No durable signing keys or private payloads in GitHub.

## Balanced comparison lane

`balanced-private-comparison.mjs` runs six permutations of three codecs, 18 sequential fresh Saban-admitted systemd services, six trials per format. Every format occupies every ordinal position twice. Each child authenticates its gzip roundtrip, reports timings separately for encode/gzip/gunzip/reconstruction, process CPU/maxRSS and Linux VmHWM/VmRSS when available. The runner requires the child cgroup identity to match its admitted service and rejects non-isolated network namespaces before starting the benchmark. Each service has an independent cgroup receipt. The driver verifies the input SHA-256 before and after each trial and refuses missing, duplicate or out-of-order evidence. Reports min/median/max and observed winners separately by size and latency objective. These winners describe measured observations, not a predictive production format selector. Independent ephemeral test keys, a single corpus, and sequential host conditions still limit generalizability. A future independently selected corpus is required.

    node systemia/research/memory-packet/balanced-private-comparison.mjs --private-input /secure/cohort.json --sha256 <verified-input-sha256> --receipt-dir /secure/new-comparison-directory

The receipt directory must not already exist. The private corpus should be a temporary owner-only regular file. Run on the already validated NextGen host. The new comparison is not physically validated until all 18 fresh service receipts and summary exist. CI uses synthetic inputs and resource fixtures, never historical payloads.


## Selective retrieval experiment

The physical counterbalanced Cohort A experiment subsequently passed all 18 distinct services and 1,800 record-format roundtrips. The full-record gzip median was 89,493 bytes, compact 95,822.5, string-hash 104,718. Full median complete decode was 17.543 ms versus compact 23.833 and string 28.410; timing ranges overlap. All eight CI workflows on 00d97c35ca815c070b4bc7658c2393e3ac673e96 passed. These observations describe one previously modeled cohort.

The new selective lane compares three layouts: monolithic authenticated full-record gzip (download/reconstruct all records), individually gzip-compressed indexed full payloads, and individually gzip-compressed indexed semantic chunks. The indexed controls share a signed manifest schema, external pin and Ed25519 verification. Each fetched object is hash checked, bounded gunzip is required, and each selected record's signed digest must match. All indexed manifests are also gzip-compressed for the transport comparison. Only requested objects are fetched; the cache is local to one query. Deterministic ordinal queries request 1, 5, 20 and all records (bounded to at most 300 records per packet). Each query starts cold, including the complete compressed signed manifest; the final all-record query verifies every record. The model counts logical compressed bytes and callback fetches, not actual network traffic, disk usage, metadata overhead of a real object store, or retrieval latency. Corruption of unrelated objects is outside partial-read verification scope until those objects are fetched. It is an in-memory research model, not production Lineage or Saban storage activation.

    node systemia/research/memory-packet/bounded-private-runner.mjs --private-input /secure/cohort.json --selective --receipt /secure/new-selective-receipt.json

Use the verified private rclone transfer and existing bounded runner on NextGen. The actual historical selective experiment remains pending until a physical receipt exists. A distinct historical cohort and real storage adapter tests remain future gates.


## Physical selective result and grouped-memory extension

NextGen selective Cohort A receipt at 2026-12-14T21:09:01.077Z passed. Cold logical retrieval of 1/5/20/100 records used 89494 bytes for monolithic gzip each time, 13088/25030/70659/312437 bytes for indexed full, and 19611/32716/80525/321078 bytes for indexed chunks. Indexed full saved 85.38%, 72.03%, 21.05% at the three sparse workloads; indexed layouts grew total storage by approximately 3.5x. No actual network latency measured.

The grouped-memory experiment adds contiguous groups of 2, 5, 10, and 20 records. It retains monolithic gzip and the previous individually indexed full-record control. Each group is independently gzip-compressed and content-addressed; its signed manifest authenticates each record digest and group location, and the reader verifies every record in a fetched group before returning a requested record. For each layout, compare 1/5/20/all records using spread and clustered ordinal requests, independent cold caches, and exact warm repeats. The signed header is gzip-compressed and counted once per cold query. Warm-repeat byte counts assume retention of the complete fetched objects and authenticated header within the bounded packet; monolithic warm repeat assumes the entire archive stays cached. These are logical transfer bytes, not physical storage, bandwidth or latency. Report fetched-object count and distinct verified records to expose retrieval amplification. Grouping is contiguous ordinal grouping, not learned semantic clustering; results cannot establish production tier selection or workload frequency.

    node systemia/research/memory-packet/bounded-private-runner.mjs --private-input /secure/cohort.json --grouped --receipt /secure/new-grouped-receipt.json

Physical grouped benchmark pending. Reuse the already authenticated owner-private rclone path and exact source pin. Keep prior result and draft status. A previous Forge checks run failed during FFmpeg installation (exit 124); this unrelated setup failure is not evidence of a failing research test or a passing full repository gate.


## Physical grouped result and workload replay

NextGen grouped Cohort A receipt at 2026-12-14T21:22:59.861Z verified all 48 layout/query comparisons. Group 20 stored 102124 bytes versus monolithic 89494, a 14.11% overhead. A clustered 20-record query fetched 25043 logical compressed bytes including header, a 72.02% saving relative to monolithic. Individual indexing won the fixed sparse dispersed queries, and monolithic won full retrieval. These clustered queries were aligned with group boundaries.

The new workload lane replays deterministic synthetic sparse, local and mixed (sparse/local/bulk) traces on the same real corpus. Local start positions vary; sparse selections are unique within each query. Each profile uses 24 training queries and 24 distinct-seed evaluation queries; training and evaluation each start with empty caches. Compare all six layouts under compressed cross-query LRU capacities of 0, 16 KiB and 64 KiB. Header and compressed objects share the same byte budget, oversized objects are served without retention, and decoded readers are discarded after each query. Every requested record is verified against the original; cached compressed bytes are reauthenticated when read. This is a finite compressed-buffer cache model, not a bound on total JS heap or the query-local decoded working set.

The experimental selection objective is stored bytes once plus all logical fetch bytes across 24 queries, with equal weights. Select using training only; report evaluation regret against the evaluation oracle and comparison to monolithic. This is not an actual cost model, automatic migration, production tier activation, or a trace of real agent behavior. Distinct synthetic seeds are not an independently held-out historical corpus.

    node systemia/research/memory-packet/bounded-private-runner.mjs --private-input /secure/cohort.json --workload --receipt /secure/new-workload-receipt.json

Actual owned-host workload result completed; see the receipt analysis below. Existing private rclone transfer and exact pinned checkout remain the execution path.


## Physical finite-cache workload replay: Cohort A (2026-12-14)

Owner-provided aggregate receipt completed 2026-12-14T21:39:00.799Z; exact source pin `a5056ee4d2301519b8bc6300e24b395fac084c78`, private transfer hash check and checkout verification passed. Isolated service exit 0. Six layouts x three profiles x three cache sizes x two splits x 24 queries = 2,592 layout-query executions (not independent statistical replicates). All exact roundtrips and equal authentication reported. Original 100-record Cohort A remains previously examined; traces are synthetic. Eight of eight exact-head GitHub workflows completed successfully, including dedicated research CI run 49398630848.

| Profile | Cache KiB | Training choice | Evaluation oracle | Selected cost bytes | Oracle cost bytes | Savings vs monolithic |
|---|---:|---|---|---:|---:|---:|
| Sparse | 0 | group_2 | group_2 | 728465 | 728465 | 67.44% |
| Sparse | 16 | group_2 | group_2 | 656991 | 656991 | 70.63% |
| Sparse | 64 | group_2 | group_2 | 472592 | 472592 | 78.88% |
| Local | 0 | group_5 | group_5 | 811401 | 811401 | 63.73% |
| Local | 16 | group_20 | group_5 | 870634 | 799700 | 61.09% |
| Local | 64 | group_20 | group_10 | 550748 | 425906 | 75.38% |
| Mixed | 0 | group_20 | group_20 | 1376474 | 1376474 | 38.48% |
| Mixed | 16 | group_20 | group_20 | 1239555 | 1239555 | 44.60% |
| Mixed | 64 | group_20 | group_20 | 917723 | 917723 | 58.98% |

Selection matches oracle 7/9 and beats monolithic in 9/9. Equal-case aggregate selected cost 7,624,583 vs monolithic 20,135,925 (62.13% reduction) and oracle 7,428,807 (2.64% excess). Fixed-layout control selected by lowest aggregate training cost is group_10 (8,567,100 train; 8,427,584 evaluation), so adaptive per-case selection reduces evaluation objective by 9.53% versus that control. The case aggregation charges storage once per case, not once for a shared physical archive; it is not a measured system-wide saving. Local misses: 70,934 bytes / 8.87% oracle excess at 16 KiB; 124,842 bytes / 29.31% at 64 KiB. Preserve these negative findings. The selector assumes profile and cache capacity are known, not inferred from arbitrary production traffic.

Resource observation: one CPU quota 100000/100000 usec; CPU usage 15,424,274 usec; 151/154 periods throttled; memory peak 68,866,048 bytes (65.68 MiB) under 512 MiB cap; zero swap, memory/OOM/PID limit events; network namespace isolated. Source unchanged; no production mutation, source archive write, private payloads or keys in receipt, or external cash spend reported. Transfer happened before isolation. Logical compressed fetch bytes exclude actual disk/network latency and decoded memory.

### Exploratory objective sensitivity (post-run receipt analysis; not independent validation)

Recomputed each layout's training and evaluation score as w * stored_bytes + logical_fetch_bytes using the existing per-layout aggregates. No replay or new physical experiment. The original prespecified w=1 remains the primary result; do not choose w from these evaluation outcomes. Equal weighting of nine cases is illustrative.

| Storage weight w | Oracle matches | Aggregate savings vs monolithic | Aggregate excess vs oracle |
|---:|---:|---:|---:|
| 0 | 8/9 | 68.81% | 2.38% |
| 0.25 | 8/9 | 67.04% | 2.16% |
| 0.5 | 8/9 | 65.31% | 1.97% |
| 1 | 7/9 | 62.13% | 2.64% |
| 2 | 5/9 | 57.33% | 2.03% |
| 4 | 6/9 | 50.39% | 2.76% |
| 8 | 6/9 | 40.81% | 1.24% |
| 16 | 8/9 | 29.01% | 0.12% |

The winner depends on relative storage/fetch prices; these illustrative weights do not establish economic savings. At w=0 the storage term is ignored by design.

### Next experiment protocol (proposed, not executed)

Before changing the selector, freeze its current rules and preregister multiple independent trace seeds, longer training windows (24/96/384 where bounded resources permit), a distinct historical cohort selected without observing its size/compressibility outcomes, and a train-only fixed-layout baseline. Compare candidate selectors on identical paired traces, fresh caches and held-out evaluation windows; report per-case normalized regret, median and worst case, baseline savings, selection stability and all failures. Include local shift and sparse/local/bulk distribution shifts. Treat seeds on one corpus as within-corpus replication, not independent historical cohorts. Proposed gates: exact authenticated reconstruction, cache peaks <= configured limits, no resource/side-effect violations, and no more than 10% aggregate normalized regret versus oracle on each held-out cohort; report worst-case regret separately even if aggregate gate passes. Profile recognition, physical adapter timing and calibrated storage/fetch/CPU costs remain separate open experiments. No migration or production activation authorized.


### Paired placement study candidate

Three preregistered seed pairs across sparse/local/mixed profiles. Each of nine bounded services runs six layouts x three caches x (384 training + 24 evaluation) = 7,344 authenticated layout-query executions, 66,096 total if all complete. Training checkpoints at 24/96/384 are prefixes of the same cold-start trace; evaluation starts cold on a distinct seed. Compare all three decisions on the same 24-query evaluation trace. Normalize training traffic to 24 queries before adding stored bytes once. The original 24-query selection rule is the paired control. Report negative results and per-seed/profile/cache regret; no selecting windows retrospectively as if independently validated. No resource limit changes or automatic migration.

    node systemia/research/memory-packet/bounded-private-runner.mjs --private-input /secure/cohort.json --placement-study local-1 --receipt /secure/placement-local-1.json

Valid shard names: sparse-1 through sparse-3, local-1 through local-3, mixed-1 through mixed-3. Each uses existing one-CPU, 512 MiB, zero-swap, 16-task, 180-second limits. A timeout is a failed shard, not permission to relax limits. Cohort A remains development data; independent corpus selection, real traces, distribution-shift evaluation, global fixed-layout aggregation and physical adapter measurements remain open. Candidate not physically executed yet.

The sequential paired driver runs all nine shards (local first), checks the exact private input SHA-256 before and after each service, preserves owner-only receipts in a new directory, and writes a summary only when all nine valid distinct cgroups complete. No retry or limit increase on failure. The summary recomputes train-only fixed-layout baselines per observation window, oracle regret, median/worst case, paired comparisons and an exploratory 10% aggregate regret gate. This gate on Cohort A is not an independent validation result. Storage is charged once per case, not once for a shared archive.

    node systemia/research/memory-packet/paired-private-placement.mjs --private-input /secure/cohort.json --sha256 VERIFIED_INPUT_SHA256 --receipt-dir /secure/new-placement-study

Driver and summary require physical execution; synthetic tests use aggregate fixtures only.


## Physical paired placement study: Cohort A (2026-12-14)

Owner-provided NextGen terminal evidence at implementation pin `bcf43320f8cc2a407dd9bf9d2495fd3fa1b05c14`: exact private transfer SHA-256 verified, 11/11 focused tests passed, all nine shards PASS, summary verified_complete, nine distinct cgroups, 66,096 authenticated layout-query executions, 27 evaluation cases and 81 paired decisions. All eight exact-head GitHub workflows succeeded (dedicated research run 49402417963). The owner retains original shard receipts locally; [aggregate row transcription](placement-a-20261214-evidence.json) contains all 81 decision rows and recomputed totals, no payloads or private paths. It is not a copy of the original individual shard receipts. No new historical records recovered. No production activation.

| Training queries | Oracle matches | Beats monolithic | Aggregate regret | Worst regret | Savings vs monolithic | Savings vs train-selected fixed group_10 |
|---:|---:|---:|---:|---:|---:|---:|
| 24 | 18/27 | 27/27 | 0.7927% | 5.0554% | 63.0806% | 12.5675% |
| 96 | 19/27 | 27/27 | 0.7438% | 5.0554% | 63.0985% | 12.6100% |
| 384 | 17/27 | 27/27 | 1.0312% | 18.7074% | 62.9933% | 12.3607% |

Aggregate oracle 22,126,892 bytes; monolithic 60,408,075; train-selected fixed group_10 25,508,025. Selected costs 22,302,293 / 22,291,468 / 22,355,054. All three windows pass the exploratory <=10% aggregate regret gate. They do not all pass a 10% worst-case bound; no such bound was prespecified. Storage is charged per case, not once per shared corpus.

Paired post-run analysis: 24 to 96 improves one case (local-3 at 64 KiB, 10,825 bytes) and ties 26. 96 to 384 improves one, worsens three and ties 23. The worst 384 case is local-1 at 64 KiB: selected group_10 costs 445,383 vs group_20 oracle 375,194 (70,189 excess). Local access accounts for 150,691 / 139,866 / 199,046 regret bytes across windows; sparse 12,125 / 12,125 / 16,531; mixed 12,585 at every window. Local regret accounts for about 85% of overall regret at each window. The additional training did not monotonically improve performance; 96 is the best observed window in this sample, not an independently validated optimum.

### Next protocol frozen before a distinct corpus

Retain the existing 24/96/384 paired selector unchanged and run the exact implementation pin above on a distinct 100-record historical cohort selected by a deterministic source-order rule, excluding all Cohort A IDs before evaluation. Record selection rule, source lineage and local content hash before benchmark; do not choose records on the basis of compression, retrieval performance or previous results. Verify disjoint IDs locally, never export payloads or IDs. Existing cohort B candidates require provenance/disjointness verification; do not assume they are valid. Report all 27 cases per window and preserve all nine receipts, including failures. The exploratory aggregate <=10% normalized regret remains fixed; report worst case, profile breakdown and paired differences without optimizing the window against evaluation.

Confound to isolate in a subsequent matched experiment: long training prefixes start cold once, while evaluation is a cold 24-query run. Normalizing total training bytes by window length does not necessarily normalize cache warm-up effects. Compare the unchanged continuous-prefix control to training on consecutive 24-query blocks with cache reset per block, using the same traces and fixed evaluation horizon. This is a hypothesis, not an established cause of the 384-query regression. Fresh holdout seeds and a distinct corpus are required for any tuned selector claim. Real storage measurements, distribution shift and migration-cost accounting remain open.

### Distinct historical cohort admission candidate

The owner-only local verifier checks the pinned original Cohort A, independently supplied SHA-256 pin for candidate B, exact 100-record schema, unique IDs within each cohort, and zero intersecting IDs. It reports aggregate exact-payload and chunk-hash overlap counts separately, never hashes or IDs individually. These checks do not prove unbiased selection or independent source provenance; the receipt explicitly leaves those gates false. Prior candidate B was described as 887344 UTF-16 units, 683 refs, 192 unique chunks, but its local downloads were not available in the earlier diagnostic. Do not treat that fingerprint as a verified acquisition or selection record. Freeze the earlier paired-study implementation bcf43320f8cc2a407dd9bf9d2495fd3fa1b05c14 for unchanged evaluation after provenance and disjointness are established.

    node systemia/research/memory-packet/cohort-disjointness.mjs --cohort-a /secure/a.json --cohort-b /secure/b.json --b-sha256 PRECOMMITTED_B_SHA256 --receipt /secure/new-disjointness-receipt.json

No actual cohort B content, pin or provenance has been verified by this candidate. No production changes.
