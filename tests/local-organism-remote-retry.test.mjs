import test from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { RemoteAdmissionKeeper } from '../systemia/compute/remote-admission-keeper.mjs';

test('unavailable broker retries with real callback timer and close cancels further attempts', async () => {
  // Force a deterministic local transport refusal. No network, service, or
  // credential access; a Promise-based timer silently breaks this contract.
  const originalFetch = globalThis.fetch;
  let refusedRequests = 0;
  globalThis.fetch = async () => {
    refusedRequests++;
    throw new TypeError('fetch failed');
  };
  const keeper = new RemoteAdmissionKeeper({
    brokerUrl: 'http://127.0.0.1:1',
    localCapacityEndpoint: 'http://127.0.0.1:1',
    localAllocatorToken: 'TEST_ONLY_NOT_A_REAL_SECRET',
    retryBaseMs: 250,
    retryMaxMs: 250,
  });
  try {
    keeper.start();
    const deadline = Date.now() + 6000;
    while (keeper.status().attempts < 3 && Date.now() < deadline) {
      await delay(30);
    }
    const status = keeper.status();
    assert.ok(status.attempts >= 3,
      'first failure must schedule actual bounded retry attempts');
    assert.ok(refusedRequests >= 3);
    assert.equal(status.connected, false);
    assert.equal(status.public_ingress, false);
    assert.equal(status.enrollment_state, 'not_requested');
    await keeper.close();
    const afterClose = keeper.status().attempts;
    await delay(450);
    assert.equal(keeper.status().attempts, afterClose,
      'closing the keeper must cancel callback retry timer');
    assert.equal(keeper.status().running, false);
  } finally {
    await keeper.close();
    globalThis.fetch = originalFetch;
  }
});
