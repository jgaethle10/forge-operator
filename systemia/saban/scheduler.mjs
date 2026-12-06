import {
  leaseNext,
  expireLeases,
  complete,
  fail,
  holdUnknownOutcome,
  summarizeWorkState,
  saveWorkState
} from './work-state.mjs';

export async function runScheduler({
  state,
  adapter,
  physicalWorkers,
  plan,
  contract,
  rootDir = process.cwd(),
  statePath = null
}) {
  if (!adapter || typeof adapter.runAssignment !== 'function') {
    throw new Error('Scheduler requires an adapter with runAssignment().');
  }

  // On restart, an apparently live lease may still have a running producer.
  // A new scheduler invocation cannot adopt it or infer that the producer stopped.
  expireLeases(state);
  if (Object.values(state.jobs || {}).some(job => job.state === 'leased')) {
    const error = new Error('Saban active lease exists: verify prior worker before starting another scheduler invocation');
    error.code = 'SABAN_ACTIVE_LEASE';
    throw error;
  }
  const workerCount = Math.max(1, Number.parseInt(String(physicalWorkers || 1), 10) || 1);

  async function runWorker(index) {
    const workerId = `worker-${String(index + 1).padStart(3, '0')}`;

    while (true) {
      const leased = leaseNext(state, { workerId });
      if (!leased) {
        if (statePath) saveWorkState(statePath, state);
        return;
      }
      if (statePath) saveWorkState(statePath, state);

      const startedAt = Date.now();
      let result, adapterError, failed = false;
      try {
        result = await adapter.runAssignment({
          assignment: {
            agent_id: leased.agent_id,
            idempotency_key: leased.idempotency_key || null,
            role: leased.role,
            work: leased.work,
            item: leased.item
          },
          plan,
          contract,
          rootDir
        });
      } catch (error) {
        failed = true;
        adapterError = error;
      }
      // A persistence or finalization failure is not an adapter failure.
      // Never mark a previously completed action as retryable because save failed.
      const finishedAt = Date.now();
      expireLeases(state, finishedAt);
      const current = state.jobs[leased.job_id];
      if (current.state === 'recovery_hold') {
        if (statePath) saveWorkState(statePath, state);
        return;
      }
      const fence = { jobId: leased.job_id, workerId, expectedAttempt: leased.attempts, leaseId: leased.lease.lease_id, now: finishedAt };
      if (failed) {
        // Only a trusted adapter's explicit pre-effect contract permits retry.
        // A generic exception, timeout, or lost reply leaves the outcome unknown.
        if (adapter.retryPreEffectErrors !== true || adapterError?.code !== 'SABAN_PRE_EFFECT_RETRY') {
          holdUnknownOutcome(state, fence);
          if (statePath) saveWorkState(statePath, state);
          return;
        }
        fail(state, {
          ...fence,
          error: {
            code: 'adapter_error',
            message: adapterError instanceof Error ? adapterError.message : String(adapterError)
          },
          retry: true // Explicit pre-effect contract, not proof from a generic exception.
        });
      } else {
        complete(state, { ...fence, result, metrics: { duration_ms: Math.max(0, finishedAt - startedAt), worker_id: workerId } });
      }
      if (statePath) saveWorkState(statePath, state);
    }
  }

  await Promise.all(
    Array.from({ length: workerCount }, (_, index) => runWorker(index))
  );

  expireLeases(state);
  if (statePath) saveWorkState(statePath, state);
  const summary = summarizeWorkState(state);
  if (summary.counts.recovery_hold) {
    // Do not return a successful swarm receipt or let multiplier run its reconciler.
    const error = new Error('Saban recovery hold: inspect authoritative outcome before retry');
    error.code = 'SABAN_RECOVERY_HOLD';
    error.summary = summary;
    throw error;
  }

  return {
    schema: 'evercraft.saban.scheduler-receipt.v1',
    generated_at: new Date().toISOString(),
    worker_count: workerCount,
    summary,
    state
  };
}
