import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile, readFile, readdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createDirectHttpLineageRemote } from './http-remote.mjs';
import { LargeObjectStore } from './large-object.mjs';
import { fetchLargeObject, pushLargeObject } from './large-object-remote.mjs';
import { startLineageRemoteRuntime } from './yard-remote-runtime.mjs';

const chunking = {
  minChunkBytes: 16 * 1024,
  averageChunkBytes: 32 * 1024,
  maxChunkBytes: 64 * 1024,
};

test('large masters replicate by missing chunks and materialize byte-identically', async () => {
  const sourceRoot = await mkdtemp(join(tmpdir(), 'lineage-large-source-'));
  const targetRoot = await mkdtemp(join(tmpdir(), 'lineage-large-target-'));
  const remoteRoot = await mkdtemp(join(tmpdir(), 'lineage-large-remote-'));
  const runtime = await startLineageRemoteRuntime({ stateDir: remoteRoot });
  try {
    const source = new LargeObjectStore(sourceRoot);
    const target = new LargeObjectStore(targetRoot);
    await source.init();
    await target.init();

    const firstBytes = Buffer.concat([
      Buffer.alloc(180_000, 'A'),
      Buffer.alloc(180_000, 'B'),
      Buffer.alloc(180_000, 'C'),
    ]);
    const secondBytes = Buffer.concat([
      Buffer.alloc(180_000, 'A'),
      Buffer.from('CUT-INSERT-17'),
      Buffer.alloc(180_000, 'B'),
      Buffer.alloc(180_000, 'C'),
    ]);

    const first = await source.putBuffer(firstBytes, {
      logicalName: 'studio-master-v1.mov',
      mediaType: 'video/quicktime',
      chunking,
    });
    const second = await source.putBuffer(secondBytes, {
      logicalName: 'studio-master-v2.mov',
      mediaType: 'video/quicktime',
      chunking,
    });

    const remote = createDirectHttpLineageRemote(runtime.service_url);
    const firstPush = await pushLargeObject({
      store: source,
      remote,
      manifestId: first.manifest_id,
      concurrency: 4,
    });
    assert.ok(firstPush.transferred_chunks > 0);
    assert.ok(firstPush.transferred_chunks <= firstPush.chunks);
    assert.equal(firstPush.transferred_chunks + firstPush.reused_chunks, firstPush.chunks);

    const secondPush = await pushLargeObject({
      store: source,
      remote,
      manifestId: second.manifest_id,
      concurrency: 4,
    });
    assert.ok(secondPush.reused_chunks > 0, 'edited master should reuse unchanged remote chunks');
    assert.ok(
      secondPush.transferred_chunks < secondPush.chunks,
      'edited master should transfer fewer chunks than total'
    );

    const fetched = await fetchLargeObject({
      store: target,
      remote,
      manifestId: second.manifest_id,
      concurrency: 4,
    });
    assert.ok(fetched.transferred_chunks > 0);
    assert.ok(fetched.transferred_chunks <= secondPush.chunks);
    assert.equal(fetched.transferred_chunks + fetched.reused_chunks, secondPush.chunks);
    assert.deepEqual(await target.materialize(second.manifest_id), secondBytes);

    const secondFetch = await fetchLargeObject({
      store: target,
      remote,
      manifestId: second.manifest_id,
      concurrency: 4,
    });
    assert.equal(secondFetch.transferred_chunks, 0);
    assert.equal(secondFetch.reused_chunks, secondPush.chunks);
  } finally {
    await runtime.close();
    await rm(sourceRoot, { recursive: true, force: true });
    await rm(targetRoot, { recursive: true, force: true });
    await rm(remoteRoot, { recursive: true, force: true });
  }
});

test('corrupt remote chunks are not treated as reusable and are repaired on push', async () => {
  const sourceRoot = await mkdtemp(join(tmpdir(), 'lineage-large-repair-source-'));
  const remoteRoot = await mkdtemp(join(tmpdir(), 'lineage-large-repair-remote-'));
  const runtime = await startLineageRemoteRuntime({ stateDir: remoteRoot });
  try {
    const source = new LargeObjectStore(sourceRoot);
    await source.init();
    const bytes = Buffer.concat([
      Buffer.alloc(90_000, 'X'),
      Buffer.alloc(90_000, 'Y'),
    ]);
    const stored = await source.putBuffer(bytes, {
      logicalName: 'world-cache.bin',
      chunking,
    });
    const manifest = await source.readManifest(stored.manifest_id);
    const remote = createDirectHttpLineageRemote(runtime.service_url);

    await pushLargeObject({ store: source, remote, manifestId: stored.manifest_id });
    const victim = manifest.chunks[0];
    await writeFile(runtime.large_object_store.chunkPath(victim.id), Buffer.from('corrupt'));

    assert.equal(await remote.hasChunk(victim.id), false);

    const repaired = await pushLargeObject({
      store: source,
      remote,
      manifestId: stored.manifest_id,
    });
    assert.ok(repaired.transferred_chunks >= 1);
    assert.equal(await remote.hasChunk(victim.id), true);
    assert.deepEqual(await runtime.large_object_store.materialize(stored.manifest_id), bytes);
  } finally {
    await runtime.close();
    await rm(sourceRoot, { recursive: true, force: true });
    await rm(remoteRoot, { recursive: true, force: true });
  }
});


// A reproducible test fixture, not a physical radiation model. Only copies of
// synthetic bytes are mutated; each selected byte receives exactly one bit flip.
function seededBitFault(bytes, seed, count) {
  assert.ok(Number.isInteger(count) && count > 0 && count <= bytes.length);
  const changed = Buffer.from(bytes);
  const offsets = new Set();
  let state = seed >>> 0;
  while (offsets.size < count) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    let offset = state % changed.length;
    while (offsets.has(offset)) offset = (offset + 1) % changed.length;
    offsets.add(offset);
    changed[offset] ^= 1 << ((state >>> 24) & 7);
  }
  return changed;
}
const independentDigest = bytes => createHash('sha256').update(bytes).digest('hex');

test('seeded same-length bit faults are detected, contained and repaired byte-for-byte', async () => {
  const root = await mkdtemp(join(tmpdir(), 'lineage-seeded-fault-'));
  let runtime;
  try {
    const source = new LargeObjectStore(join(root, 'source'));
    const target = new LargeObjectStore(join(root, 'target'));
    await source.init();
    await target.init();
    runtime = await startLineageRemoteRuntime({ stateDir: join(root, 'remote') });
    const remote = createDirectHttpLineageRemote(runtime.service_url);
    // Deterministic non-customer fixture with distinct chunks.
    const bytes = Buffer.concat(Array.from({ length: 6144 }, (_, i) =>
      createHash('sha256').update('lineage-fixture:' + i).digest()));
    const expected = independentDigest(bytes);
    const stored = await source.putBuffer(bytes, { logicalName: 'synthetic.bin', chunking });
    const manifest = await source.readManifest(stored.manifest_id);
    assert.equal(manifest.content_sha256, expected);
    assert.ok(manifest.chunks.length > 1);
    await pushLargeObject({ store: source, remote, manifestId: stored.manifest_id, concurrency: 1 });
    const victim = manifest.chunks[manifest.chunks.length - 1];
    const original = await source.getChunk(victim.id);
    assert.ok(original.length >= 33);
    const remotePath = runtime.large_object_store.chunkPath(victim.id);
    const outputDir = join(root, 'output');
    const output = join(outputDir, 'accepted.bin');
    await runtime.large_object_store.writeToFile(stored.manifest_id, output);
    assert.deepEqual(await readFile(output), bytes);

    for (const count of [1, 33]) {
      const mutated = seededBitFault(original, 1337, count);
      assert.deepEqual(mutated, seededBitFault(original, 1337, count));
      assert.equal(mutated.length, original.length);
      assert.equal(mutated.filter((byte, i) => byte !== original[i]).length, count);
      assert.ok(mutated.every((byte, i) => {
        const difference = byte ^ original[i];
        return (difference & (difference - 1)) === 0;
      }));
      assert.notEqual(independentDigest(mutated), victim.id);
      await writeFile(remotePath, mutated);
      assert.equal(await remote.hasChunk(victim.id), false);
      await assert.rejects(runtime.large_object_store.verify(stored.manifest_id), /digest mismatch/i);
      await assert.rejects(runtime.large_object_store.writeToFile(stored.manifest_id, output), /digest mismatch/i);
      assert.deepEqual(await readFile(output), bytes, 'failed write must preserve last accepted output');
      assert.deepEqual(await readdir(outputDir), ['accepted.bin'], 'failed write must remove temporary output');
      assert.deepEqual(await source.getChunk(victim.id), original);
      const repaired = await pushLargeObject({ store: source, remote, manifestId: stored.manifest_id, concurrency: 1 });
      assert.ok(repaired.transferred_chunks >= 1);
      assert.equal(await remote.hasChunk(victim.id), true);
      const restored = await runtime.large_object_store.materialize(stored.manifest_id);
      assert.deepEqual(restored, bytes);
      assert.equal(independentDigest(restored), expected);
      const repeat = await pushLargeObject({ store: source, remote, manifestId: stored.manifest_id, concurrency: 1 });
      assert.equal(repeat.transferred_chunks, 0);
    }

    await fetchLargeObject({ store: target, remote, manifestId: stored.manifest_id, concurrency: 1 });
    await writeFile(target.chunkPath(victim.id), seededBitFault(original, 1337, 33));
    assert.equal(await target.hasChunk(victim.id), false);
    await assert.rejects(target.materialize(stored.manifest_id), /digest mismatch/i);
    const repaired = await fetchLargeObject({ store: target, remote, manifestId: stored.manifest_id, concurrency: 1 });
    assert.ok(repaired.transferred_chunks >= 1);
    const restored = await target.materialize(stored.manifest_id);
    assert.deepEqual(restored, bytes);
    assert.equal(independentDigest(restored), expected);
    const repeat = await fetchLargeObject({ store: target, remote, manifestId: stored.manifest_id, concurrency: 1 });
    assert.equal(repeat.transferred_chunks, 0);
  } finally {
    if (runtime) await runtime.close();
    await rm(root, { recursive: true, force: true });
  }
});


test('shared corruption in every eligible replica holds until independently verified bytes become available', async () => {
  const root = await mkdtemp(join(tmpdir(), 'lineage-all-replicas-fault-'));
  let runtime;
  try {
    const source = new LargeObjectStore(join(root, 'source'));
    await source.init();
    runtime = await startLineageRemoteRuntime({ stateDir: join(root, 'remote') });
    const remote = createDirectHttpLineageRemote(runtime.service_url);
    // Fixture bytes are the independent test oracle, not a recovery source
    // available to either replication operation during the held interval.
    const bytes = Buffer.concat(Array.from({ length: 6144 }, (_, i) =>
      createHash('sha256').update('replica-fault-fixture:' + i).digest()));
    const stored = await source.putBuffer(bytes, { logicalName: 'synthetic.bin', chunking });
    const manifest = await source.readManifest(stored.manifest_id);
    await pushLargeObject({ store: source, remote, manifestId: stored.manifest_id, concurrency: 1 });
    const victim = manifest.chunks[manifest.chunks.length - 1];
    const original = await source.getChunk(victim.id);
    assert.ok(original.length >= 33);
    const damaged = seededBitFault(original, 1337, 33);
    assert.notEqual(independentDigest(damaged), victim.id);
    const localPath = source.chunkPath(victim.id);
    const remotePath = runtime.large_object_store.chunkPath(victim.id);
    await writeFile(localPath, damaged);
    await writeFile(remotePath, damaged);
    assert.equal(await source.hasChunk(victim.id), false);
    assert.equal(await remote.hasChunk(victim.id), false);
    // Agreement between replicas is not integrity when both agree on bad bytes.
    assert.deepEqual(await readFile(localPath), await readFile(remotePath));
    await assert.rejects(pushLargeObject({ store: source, remote, manifestId: stored.manifest_id, concurrency: 1 }), /digest mismatch/i);
    await assert.rejects(fetchLargeObject({ store: source, remote, manifestId: stored.manifest_id, concurrency: 1 }));
    await assert.rejects(source.verify(stored.manifest_id), /digest mismatch/i);
    await assert.rejects(runtime.large_object_store.verify(stored.manifest_id), /digest mismatch/i);
    const output = join(root, 'accepted.bin');
    const accepted = Buffer.from('previous independently accepted output');
    await writeFile(output, accepted);
    await assert.rejects(source.writeToFile(stored.manifest_id, output), /digest mismatch/i);
    assert.deepEqual(await readFile(output), accepted);
    assert.deepEqual(await readFile(localPath), damaged);
    assert.deepEqual(await readFile(remotePath), damaged);

    // Explicitly supply an intact, digest-matching fixture after the hold.
    // No inference, guessing or reconstruction from the hash is attempted.
    assert.equal(independentDigest(original), victim.id);
    assert.equal((await source.putChunk(original)).id, victim.id);
    await pushLargeObject({ store: source, remote, manifestId: stored.manifest_id, concurrency: 1 });
    const restored = await runtime.large_object_store.materialize(stored.manifest_id);
    assert.deepEqual(restored, bytes);
    assert.equal(independentDigest(restored), independentDigest(bytes));
    await source.writeToFile(stored.manifest_id, output);
    assert.deepEqual(await readFile(output), bytes);

    // A syntactically valid but altered manifest must also be rejected.
    const manifestPath = runtime.large_object_store.manifestPath(stored.manifest_id);
    const changedManifest = { ...manifest,
      content_sha256: (manifest.content_sha256[0] === '0' ? '1' : '0') + manifest.content_sha256.slice(1) };
    await writeFile(manifestPath, JSON.stringify(changedManifest));
    assert.equal(await remote.hasLargeManifest(stored.manifest_id), false);
    await assert.rejects(runtime.large_object_store.readManifest(stored.manifest_id), /digest mismatch/i);
    await assert.rejects(fetchLargeObject({ store: source, remote, manifestId: stored.manifest_id, concurrency: 1 }));
    assert.deepEqual(await source.materialize(stored.manifest_id), bytes);
    const manifestRepair = await pushLargeObject({ store: source, remote, manifestId: stored.manifest_id, concurrency: 1 });
    assert.equal(manifestRepair.manifest_transferred, true);
    assert.equal(manifestRepair.transferred_chunks, 0);
    assert.deepEqual(await runtime.large_object_store.materialize(stored.manifest_id), bytes);
  } finally {
    if (runtime) await runtime.close();
    await rm(root, { recursive: true, force: true });
  }
});
