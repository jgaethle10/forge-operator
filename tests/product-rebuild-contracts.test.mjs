import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

const read = path => JSON.parse(fs.readFileSync(path, 'utf8'));

test('owned rebuild contracts preserve product separation and safety boundaries', () => {
  const atlas = read('registry/product-rebuilds/evernest-atlas.v1.json');
  const classroom = read('registry/product-rebuilds/infinite-classroom.v1.json');

  assert.equal(atlas.schema, 'evercraft.product-rebuild-contract.v1');
  assert.equal(classroom.schema, atlas.schema);
  assert.equal(atlas.product_key, 'evernest-atlas');
  assert.equal(classroom.product_key, 'infinite-classroom');
  assert.notEqual(atlas.product_key, classroom.product_key);

  assert.equal(atlas.legacy_provider.dependency_allowed, false);
  assert.equal(classroom.legacy_provider.dependency_allowed, false);
  assert.equal(atlas.canonical_state, 'source_owned_preview');
  assert.equal(classroom.canonical_state, 'source_owned_preview');

  assert.equal(atlas.audience.minor_directed_runtime, false);
  assert.equal(classroom.audience.minor_directed_runtime, true);
  assert.equal(atlas.privacy.server_submission, false);
  assert.equal(classroom.privacy.public_preview_server_submission, false);
  assert.equal(classroom.privacy.cross_learner_model_training, false);

  assert.equal(atlas.kaidance.heartbeat_seconds, 300);
  assert.equal(classroom.kaidance.heartbeat_seconds, 300);
  assert.equal(atlas.kaidance.automatic_publication, false);
  assert.equal(classroom.kaidance.automatic_publication, false);

  assert(atlas.release_gates.includes('authenticated private-data architecture before server persistence'));
  assert(classroom.release_gates.includes('parent or guardian consent controls'));
});
