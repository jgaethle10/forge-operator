import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { rewardsHeartbeatProof } from './heartbeat-proof.mjs';
const root = fileURLToPath(new URL('../../', import.meta.url));
test('Rewards heartbeat is opt-in and no process runs by default', () => {
  const r = rewardsHeartbeatProof({ root, spawn: () => { throw Error('unexpected'); } });
  assert.equal(r.status, 'not_enabled');
  assert.equal(r.proof_executed, false);
  assert.equal(r.active_merchants_verified, null);
});
test('only fixed local test is allowed, with bounded execution and no economic authority', () => {
  let calls = 0;
  const r = rewardsHeartbeatProof({ root, enabled: true, spawn: (exe, args, options) => {
    calls++;
    assert.equal(exe, process.execPath);
    assert.deepEqual(args, ['--test', 'systemia/rewards/community-activity.test.mjs']);
    assert.equal(options.timeout, 15000);
    assert.deepEqual(Object.keys(options.env), ['PATH']);
    return { status: 0 };
  } });
  assert.equal(calls, 1);
  assert.equal(r.status, 'synthetic_proof_passed');
  assert.match(r.source_fingerprint, /^sha256:[a-f0-9]{64}$/);
  for (const key of ['economic_write_authority', 'public_activation', 'outreach_authorized', 'real_activity_verified'])
    assert.equal(r[key], false);
});
test('failed child, timeout or missing source fail closed', () => {
  assert.equal(rewardsHeartbeatProof({ root, enabled: true, spawn: () => ({status: 1}) }).status, 'synthetic_proof_failed');
  assert.equal(rewardsHeartbeatProof({ root, enabled: true, spawn: () => ({status: null, error: Error('timeout')}) }).status, 'synthetic_proof_failed');
  assert.equal(rewardsHeartbeatProof({ root: '/nonexistent-rewards-proof-root', enabled: true }).status, 'held_source_or_execution');
});
test('real bounded subprocess executes synthetic ledger regression', () => {
  const r = rewardsHeartbeatProof({ root, enabled: true });
  assert.equal(r.status, 'synthetic_proof_passed');
  assert.equal(r.real_activity_verified, false);
});
