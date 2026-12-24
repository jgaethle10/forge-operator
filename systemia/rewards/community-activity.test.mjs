import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createSandboxActivityLedger, signSandboxEvent, sandboxCapabilities } from './community-activity.mjs';

const key = Buffer.alloc(32, 17);
const now = new Date('2026-11-30T18:00:00.000Z');
const event = { producer: 'eventwave', kind: 'attendance', event_id: 'sandbox-event-1',
  market_id: 'sandbox-yakima', receipt_id: 'sandbox-attendance-1', occurred_at: now.toISOString() };
async function fixture(t) {
  const stateDir = await mkdtemp(join(tmpdir(), 'rewards-proof-'));
  t.after(() => rm(stateDir, { recursive: true, force: true }));
  const options = { stateDir, producerKeys: { eventwave: key }, enabled: true };
  return { stateDir, options, ledger: createSandboxActivityLedger(options) };
}
test('disabled by default; no economic or public authority', () => {
  assert.throws(() => createSandboxActivityLedger(), /sandbox_not_enabled/);
  assert.equal(sandboxCapabilities().economic_write_authority, false);
  assert.equal(sandboxCapabilities().public_activation, false);
  assert.equal(sandboxCapabilities().active_merchants_verified, null);
});
test('signed synthetic event survives restart and concurrent retries exactly once', async t => {
  const { stateDir, options, ledger } = await fixture(t);
  const sig = signSandboxEvent(event, key);
  const results = await Promise.all(Array.from({ length: 8 }, () => ledger.record(event, sig, { now })));
  assert.equal(results.filter(r => !r.duplicate).length, 1);
  assert.equal((await readdir(join(stateDir, 'rewards-sandbox-v1'))).length, 1);
  const replay = await createSandboxActivityLedger(options).record(event, sig, { now });
  assert.equal(replay.duplicate, true);
  assert.equal(replay.economic_write_authority, false);
});
test('rejects same source receipt under changed event or market', async t => {
  const { ledger } = await fixture(t);
  await ledger.record(event, signSandboxEvent(event, key), { now });
  for (const patch of [{ event_id: 'sandbox-event-2' }, { market_id: 'sandbox-seattle' }]) {
    const changed = { ...event, ...patch };
    await assert.rejects(ledger.record(changed, signSandboxEvent(changed, key), { now }), /receipt_conflict/);
  }
});
test('rejects forged, stale, future and unconfigured producer events', async t => {
  const { ledger } = await fixture(t);
  await assert.rejects(ledger.record(event, '0'.repeat(64), { now }), /signature_invalid/);
  await assert.rejects(ledger.record(event, signSandboxEvent(event, key), { now: new Date(now.getTime() + 86_400_001) }), /replay_window/);
  await assert.rejects(ledger.record(event, signSandboxEvent(event, key), { now: new Date(now.getTime() - 60_001) }), /replay_window/);
  const other = { ...event, producer: 'eps', kind: 'service_completed' };
  await assert.rejects(ledger.record(other, signSandboxEvent(other, key), { now }), /sandbox_key_required/);
});
test('rejects real IDs, personal data, monetary fields and mismatched producers', () => {
  for (const patch of [{ market_id: 'yakima' }, { customer_email: 'test@example.invalid' },
    { points: 100 }, { kind: 'order_fulfilled' }]) {
    assert.throws(() => signSandboxEvent({ ...event, ...patch }, key));
  }
});
