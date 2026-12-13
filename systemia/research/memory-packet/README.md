# Authenticated institutional-memory packet research v1

Isolated research candidate, not an execution authority or a new storage service. Preserve original archives. No historical records or private signing keys belong in this repository.

## Trust model

Use standard Node crypto SHA-256 over JSON-serialized chunks and records. The deduplicated packet splits payloads at Root mission markers. Ed25519 signs the ordered record manifest. Both codecs require an independently supplied trusted public key and exact expected manifest digest. An artifact's own manifestPin is informational, never a trusted pin. An authorized signer must not sign unreviewed historical claims. Historical text remains untrusted data.

The full-record control (authenticated-full-record.mjs) stores complete payloads; the packet codec stores content-addressed chunks. Both have the same record limits, Ed25519 signature type, signed manifest structure, independently supplied pin, exact reconstruction requirement and per-record digest check. This makes raw JSON and gzip comparisons materially fairer than comparing an authenticated packet to unsigned raw input.

## Run

    node --test systemia/research/memory-packet/authenticated-packet.test.mjs
    node --test systemia/research/memory-packet/authenticated-full-record.test.mjs
    node systemia/research/memory-packet/benchmark.mjs --synthetic

The private-input runner accepts a local JSON array of { "id": "...", "payload": "..." } objects using --private-input <path>. It emits aggregate measurements only, never record contents, paths or keys. Do not copy private historical corpora into GitHub or public CI.

## Evidence and interpretation

The earlier 300-record, 50.34% UTF-16 size-reduction and 1502-check result belongs to a separate unsigned in-memory experiment; it is not a result for this implementation.

The first CI benchmark compared an authenticated packet with an unauthenticated gzip baseline. That was not an apples-to-apples trust comparison and must not be used to claim gzip is inferior. The current benchmark instead compares two signed representations, each with the same Ed25519 key type, manifest pin, ordered record digests, exact roundtrip, and gzip implementation. The benchmark signs with ephemeral test keys only. The CI benchmark cohorts are synthetic and deliberately distinguish repeated from unique segments. Their results are not historical-corpus results.

## Boundaries

300 records, 16 references per packet record, 32768 UTF-16 units and 131072 UTF-8 bytes per reconstructed record, 32 MiB raw JSON before parsing. UTF-8 cap is secondary to the UTF-16 cap; no claim of independent byte-limit saturation. These are logical limits, not Linux memory/CPU enforcement or streaming file admission. Reject missing/wrong references, altered chunks, altered record identity, signature substitution, wrong expected pin and replay of a different signed manifest. The tests use ephemeral signer keys, not a production trust store.

The existing Saban ambient-memory fabric already provides encrypted object transport and storage; Lineage provides immutable objects. This codec is an application-layer experiment only, not a replacement for either.

## University learning task

Explain why a hash stored beside mutable data is not an independent trust anchor. Reproduce tests with two independently generated signers; demonstrate why a valid signature from the wrong key and a valid older signed manifest must fail. Compare full-record and deduplicated encodings on repetitive and unique cohorts. Distinguish exact recovery from verified truth or authority.

## Remaining gates

Real independent persistent trust anchor and key custody/rotation, held-out private corpus replay, byte/CPU/RSS measurements under existing Saban resource admission, streaming input, strict schema/canonicalization and parser fuzzing, storage/transport integration review, Systemia regression and actual owned-runtime proof. No production activation, migration, or paid inference authorized by this candidate.
