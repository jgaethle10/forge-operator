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
    node --test systemia/research/memory-packet/lineage-interop.test.mjs
    node --test systemia/research/memory-packet/saban-interop.test.mjs
    node systemia/research/memory-packet/benchmark.mjs --synthetic

The private-input runner accepts a local JSON array of { "id": "...", "payload": "..." } objects using --private-input <path>. It emits aggregate measurements only, never record contents, paths or keys. Do not copy private historical corpora into GitHub or public CI.

## Historical cohort observation

A read-only analysis of the payload-only slice from 100 privately archived dispatch orders found 918,765 characters split into 713 exact chunks, of which 205 were unique and 508 were repeated occurrences. Exact chunk deduplication removed 50,526 payload characters (5.50%), but repeating 64-character hashes in every reference erased that benefit.

A byte-accurate JSON serialization model using the real payloads and identifiers, with fixed-width placeholders for SHA-256 digests (64 hex characters) and Ed25519 signatures (128 hex characters), measured:
- Full-record signed layout: 971,694 bytes.
- String-hash packet: 980,753 bytes (0.93% larger than full-record).
- Compact-index packet: 939,229 bytes (3.34% smaller than full-record and 4.23% smaller than string-hash packet).

The codec currently accepts only record IDs and payload strings; other DispatchOrder fields are outside this benchmark slice. The placeholders preserve exact serialized field widths; this is a size-model result, not an actual cryptographic encode, gzip, CPU or RSS benchmark on the private cohort. The original payloads remain in private archives and were not uploaded to GitHub.

## Synthetic benchmark interpretation

CI compares three equally authenticated formats on repeated, unique and archive-shaped synthetic cohorts. The archive-shaped cohort mirrors the observed structure (100 records, 713 references, 205 unique chunks) but uses deterministic high-entropy synthetic payloads, not historical text. Benchmarks include raw JSON bytes, gzip bytes, encode/reconstruct timings and process-lifetime maximum RSS. RSS is not an isolated per-operation peak. Separate tests store the compact packet in the existing Lineage large-object store and the encrypted two-node Saban MicroSeed storage path. Both verify their own storage integrity, recover exact bytes, and then independently verify the application signature and pin. The Saban test uses an ephemeral root-signed keyring, local agents and credentials, with zero external cash spend. Ephemeral test keys only.

The compact-index regression suite includes a deterministic one-byte corruption sweep across the entire canonical artifact, a truncation sweep at every byte boundary, and Unicode roundtrips. Latest dedicated CI run 49179675568 totals 87 passing tests across three codec suites, the keyring suite and two storage interoperability suites, with zero failures. The earlier 300-record, 50.34% UTF-16 size-reduction and 1502-check result belongs to a separate unsigned in-memory experiment; it is not a result for these implementations. The first CI benchmark compared an authenticated packet with an unauthenticated gzip baseline and is superseded.

## Boundaries

300 records, 16 references per record, 32768 UTF-16 units and 131072 UTF-8 bytes per reconstructed record, 32 MiB raw JSON before parsing. UTF-8 cap is secondary to the UTF-16 cap; no claim of independent byte-limit saturation. These are logical limits, not Linux memory/CPU enforcement or streaming file admission. Tests reject missing/wrong references, altered chunks, altered record identity, signature substitution, wrong expected pin, mismatched embedded pin, duplicate JSON keys, noncanonical whitespace, unknown fields, unreferenced chunks and replay of a different signed manifest. The compact-index suite also performs deterministic one-byte corruption and truncation sweeps. Ephemeral test keys are not a production trust store.

The existing Saban ambient-memory fabric provides encrypted object transport and storage; Lineage provides immutable objects. These codecs are application-layer research only, not replacements for either.

## University learning task

Explain why a hash stored beside mutable data is not an independent trust anchor. Demonstrate why a valid signature from the wrong key and a valid alternate signed manifest must fail. Compare full-record, string-hash and compact-index encodings on repetitive and unique cohorts. Distinguish exact recovery from verified truth or authority.

## Remaining gates

Persistent trust anchor and key custody/rotation, held-out private corpus replay using the local runner, CPU/RSS enforcement under existing Saban resource admission, streaming input, parser fuzzing, canonicalization/schema review, cross-batch/global deduplication, storage/transport integration review, Systemia regression and actual owned-runtime proof. No production activation, migration or paid inference authorized by this candidate.
