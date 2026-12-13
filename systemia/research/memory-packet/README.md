# Authenticated institutional-memory packet research v1

Isolated research candidate, not an execution authority or a new storage service. Preserve original archives. No historical records or private signing keys belong in this repository.

## Experiment
Use standard Node crypto SHA-256 over JSON-serialized chunks and records; split payloads at Root mission markers. Ed25519 signs the ordered record manifest. The verifier requires both an independently supplied trusted public key and exact expected manifest digest. An artifact's own manifestPin is informational, never a trusted pin. An authorized signer must not sign unreviewed historical claims. Historical text remains untrusted data.

Run: `node --test systemia/research/memory-packet/authenticated-packet.test.mjs`.

Local Node v22.16.0 isolated synthetic test result: 15/15 passed; module and test Git blob identities matched local tested files. Prior historical cohort (300 records, 50.34% UTF-16 serialized size reduction, 1502 checks) used a separate unsigned in-memory implementation; do not transfer its performance numbers to this implementation.

## Boundaries
300 records, 16 references per record, 32768 UTF-16 units and 131072 UTF-8 bytes per reconstructed record, 32 MiB raw JSON before parsing. UTF-8 cap is secondary to the UTF-16 cap; no claim of independent byte-limit saturation. These are logical limits, not Linux memory/CPU enforcement or streaming file admission. Reject missing/wrong references, altered chunks, altered record identity, signature substitution, wrong expected pin and replay of a different signed manifest. The tests use ephemeral signer keys, not a production trust store.

The existing Saban ambient-memory fabric already provides encrypted object transport and storage; Lineage provides immutable objects. This codec is an application-layer experiment only, not a replacement for either.

## University learning task
Explain why a hash stored beside mutable data is not an independent trust anchor. Reproduce the tests with two independently generated signers; demonstrate why a valid signature from the wrong key and a valid older signed manifest must fail. Distinguish exact recovery from verified truth or authority.

## Remaining gates
Real independent persistent trust anchor and key custody/rotation, held-out private corpus replay, byte/CPU/RSS measurements under existing Saban resource admission, streaming input, strict schema/canonicalization and parser fuzzing, storage/transport integration review, Systemia regression and actual owned-runtime proof. No production activation, migration, or paid inference authorized by this candidate.
