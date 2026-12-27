import test from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { RemoteAdmissionKeeper } from '../systemia/compute/remote-admission-keeper.mjs';
import { startOutboundNodeAgent } from '../systemia/network/outbound-node-agent.mjs';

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


test('an indefinitely stalled initial fetch is aborted before the retry window expires', async () => {
  const originalFetch = globalThis.fetch;
  let observedAbort = false;
  let requestCount = 0;
  globalThis.fetch = (_url, { signal } = {}) => new Promise((_, reject) => {
    requestCount++;
    const abort = () => {
      observedAbort = true;
      reject(signal?.reason || new Error('registration_aborted'));
    };
    if (signal?.aborted) return abort();
    signal?.addEventListener('abort', abort, { once: true });
  });
  let watchdogHandle;
  const watchdog = new Promise((_,reject) => {
    // AbortSignal.timeout uses an unref'ed timer; hold this test's event loop
    // until the cancellation is observed, or fail with a hard upper bound.
    watchdogHandle = setTimeout(
      () => reject(new Error('registration_timeout_watchdog_exceeded')), 6_000
    );
  });
  try {
    await assert.rejects(
      Promise.race([
        startOutboundNodeAgent({
          brokerUrl:'http://127.0.0.1:1',
          localCapacityEndpoint:'http://127.0.0.1:1',
          localAllocatorToken:'TEST_ONLY_NOT_A_REAL_SECRET',
          registrationTimeoutMs: 1_000,
        }),
        watchdog,
      ]),
      (error) => error?.name === 'TimeoutError' || error?.name === 'AbortError'
    );
    assert.equal(observedAbort, true,
      'initial registration must cancel stalled requests instead of hanging');
    assert.equal(requestCount, 1,
      'failed initial capacity request must not attempt broker authorization');
  } finally {
    clearTimeout(watchdogHandle);
    globalThis.fetch = originalFetch;
  }
});
