import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { resolveLocalOrganismNodeId } from '../systemia/compute/local-organism.mjs';
import { loadOrCreateDeviceIdentity } from '../systemia/compute/device-identity.mjs';

test('the explicit NodeSeed ID takes precedence over the saved owner binding', () => {
  assert.equal(resolveLocalOrganismNodeId('owner-selected-node', 'previous-bound-node'), 'owner-selected-node');
  assert.equal(resolveLocalOrganismNodeId(null, 'previous-bound-node'), 'previous-bound-node');
  assert.equal(resolveLocalOrganismNodeId('', 'previous-bound-node'), 'previous-bound-node');
});

test('no owner binding retains the legacy hostname fallback', () => {
  const fallback = `chromebook-${os.hostname().replace(/[^a-zA-Z0-9._-]/g, '-')}`;
  assert.equal(resolveLocalOrganismNodeId(null, ''), fallback);
});

test('release promotion reuses enrolled NodeSeed identity without rotating keys', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'evercraft-node-identity-'));
  try {
    const originalId = 'owner-nextgen-existing-device';
    const original = loadOrCreateDeviceIdentity({ root, nodeId: originalId });
    const promotedId = resolveLocalOrganismNodeId(null, originalId);
    const afterPromotion = loadOrCreateDeviceIdentity({ root, nodeId: promotedId });

    assert.equal(promotedId, originalId);
    assert.equal(afterPromotion.node_id, original.node_id);
    assert.equal(afterPromotion.fingerprint, original.fingerprint);
    assert.equal(afterPromotion.public_key_pem, original.public_key_pem);
    assert.equal(afterPromotion.private_key_pem, original.private_key_pem);
    assert.throws(
      () => loadOrCreateDeviceIdentity({ root, nodeId: resolveLocalOrganismNodeId(null, '') }),
      /device_identity_node_id_mismatch/
    );
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('the user-service entrypoint consumes the configured owner NodeSeed identity', () => {
  const file = new URL('../systemia/compute/local-organism.mjs', import.meta.url);
  const source = fs.readFileSync(file, 'utf8');
  assert.match(
    source,
    /nodeId:\s*resolveLocalOrganismNodeId\(arg\('--node-id'\), process\.env\.EVERCRAFT_LOCAL_ORGANISM_NODE_ID\)/
  );
});
