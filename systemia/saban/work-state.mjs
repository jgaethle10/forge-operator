import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

function nowIso(now = Date.now()) {
  return new Date(now).toISOString();
}

function id(prefix, seed) {
  return `${prefix}-${crypto.createHash('sha256').update(String(seed)).digest('hex').slice(0, 16)}`;
}

export function createWorkState({ softwareId, assignments, leaseSeconds = 300, maxAttempts = 3, createdAt = Date.now() }) {
  const jobs = {};
  for (const assignment of assignments || []) {
    const jobId = id('job', `${softwareId}:${assignment.agent_id}:${assignment.work?.kind}:${assignment.work?.key}`);
    jobs[jobId] = {
      job_id: jobId,
      software_id: softwareId,
      agent_id: assignment.agent_id,
      idempotency_key: assignment.idempotency_key || null,
      role: assignment.role,
      work: assignment.work,
      item: assignment.item ?? null,
      state: 'queued',
      attempts: 0,
      max_attempts: maxAttempts,
      lease_seconds: leaseSeconds,
      lease: null,
      checkpoint: null,
      result: null,
      metrics: null,
      error: null,
      created_at: nowIso(createdAt),
      updated_at: nowIso(createdAt)
    };
  }

  return {
    schema: 'evercraft.saban.work-state.v1',
    software_id: softwareId,
    created_at: nowIso(createdAt),
    updated_at: nowIso(createdAt),
    jobs
  };
}

// Lease expiry means the outcome is unknown, not that execution failed.
function holdJob(job, now, reason) {
  job.state = 'recovery_hold';
  job.recovery_hold = {
    schema: 'evercraft.saban.lease-recovery-hold.v1',
    reason,
    attempt: job.attempts,
    lease: structuredClone(job.lease ?? null),
    held_at: nowIso(now),
    external_effect: 'unknown',
    auto_replay_allowed: false
  };
  job.error = { code: 'lease_recovery_required', message: 'Authoritative outcome reconciliation required before retry.' };
  job.lease = null;
  job.updated_at = nowIso(now);
}

function validClock(now) {
  if (!Number.isSafeInteger(now) || now < 0 || now > 8640000000000000) throw new Error('Invalid lease clock');
}
function leaseTtl(job, override, now) {
  const ttl = Number(override ?? job.lease_seconds ?? 300);
  if (!Number.isSafeInteger(ttl) || ttl < 1 || !Number.isSafeInteger(now + ttl * 1000) || now + ttl * 1000 > 8640000000000000) throw new Error('Invalid lease TTL');
  return ttl;
}
function leaseProblem(job, now) {
  const lease = job.lease;
  if (!lease || typeof lease.lease_id !== 'string' || !lease.lease_id || !Number.isSafeInteger(job.attempts) || job.attempts < 1 || lease.attempt !== job.attempts || typeof lease.worker_id !== 'string' || !lease.worker_id) return 'unfenced_or_invalid_lease';
  const acquired = Date.parse(lease.acquired_at), heartbeat = Date.parse(lease.heartbeat_at), expires = Date.parse(lease.expires_at);
  if (![acquired, heartbeat, expires].every(Number.isFinite) || acquired > heartbeat || heartbeat >= expires || heartbeat > now) return 'invalid_lease_clock';
  if (expires <= now) return 'lease_expired_outcome_unknown';
  return null;
}
function requireLease(job, { workerId, expectedAttempt, leaseId, now }) {
  validClock(now);
  if (job.state !== 'leased' || job.lease?.worker_id !== workerId || job.lease?.lease_id !== leaseId || !leaseId || job.attempts !== expectedAttempt || !Number.isSafeInteger(expectedAttempt) || leaseProblem(job, now)) {
    throw new Error('Lease rejected: stale, expired, or unfenced attempt');
  }
}

export function expireLeases(state, now = Date.now()) {
  validClock(now);
  let changed = false;
  for (const job of Object.values(state.jobs || {})) {
    const reason = job.state === 'leased' ? leaseProblem(job, now)
      : ['queued', 'dead_letter'].includes(job.state) && job.error?.code === 'lease_expired' ? 'legacy_expiry_outcome_unknown' : null;
    if (!reason) continue;
    holdJob(job, now, reason);
    changed = true;
  }
  if (changed) state.updated_at = nowIso(now);
  return state;
}

export function leaseNext(state, { workerId, now = Date.now(), leaseSeconds = null } = {}) {
  if (typeof workerId !== 'string' || !workerId.trim()) throw new Error('workerId is required');
  expireLeases(state, now);
  if (Object.values(state.jobs || {}).some(job => job.state === 'recovery_hold')) return null;

  const job = Object.values(state.jobs || {})
    .filter((row) => row.state === 'queued')
    .sort((a, b) =>
      a.attempts - b.attempts ||
      a.created_at.localeCompare(b.created_at) ||
      a.job_id.localeCompare(b.job_id)
    )[0];

  if (!job) return null;

  const ttl = leaseTtl(job, leaseSeconds, now);
  if (!Number.isSafeInteger(job.attempts) || job.attempts < 0 || !Number.isSafeInteger(job.max_attempts) || job.attempts >= job.max_attempts) throw new Error('Invalid queued attempt budget');
  job.attempts += 1;
  job.state = 'leased';
  job.lease = {
    worker_id: workerId,
    lease_id: crypto.randomUUID(),
    attempt: job.attempts,
    acquired_at: nowIso(now),
    heartbeat_at: nowIso(now),
    expires_at: nowIso(now + ttl * 1000)
  };
  job.updated_at = nowIso(now);
  state.updated_at = nowIso(now);
  return structuredClone(job);
}

export function heartbeat(state, { jobId, workerId, expectedAttempt, leaseId, now = Date.now(), leaseSeconds = null }) {
  const job = state.jobs?.[jobId];
  if (!job) throw new Error(`Unknown job: ${jobId}`);
  requireLease(job, { workerId, expectedAttempt, leaseId, now });

  const ttl = leaseTtl(job, leaseSeconds, now);
  job.lease.heartbeat_at = nowIso(now);
  job.lease.expires_at = nowIso(now + ttl * 1000);
  job.updated_at = nowIso(now);
  state.updated_at = nowIso(now);
  return structuredClone(job);
}

export function checkpoint(state, { jobId, workerId, expectedAttempt, leaseId, data, now = Date.now() }) {
  const job = state.jobs?.[jobId];
  if (!job) throw new Error(`Unknown job: ${jobId}`);
  requireLease(job, { workerId, expectedAttempt, leaseId, now });

  job.checkpoint = {
    attempt: expectedAttempt,
    lease_id: leaseId,
    at: nowIso(now),
    data: data ?? null
  };
  job.updated_at = nowIso(now);
  state.updated_at = nowIso(now);
  return structuredClone(job);
}

export function complete(state, { jobId, workerId, expectedAttempt, leaseId, result, metrics = null, now = Date.now() }) {
  const job = state.jobs?.[jobId];
  if (!job) throw new Error(`Unknown job: ${jobId}`);
  requireLease(job, { workerId, expectedAttempt, leaseId, now });

  job.state = 'completed';
  job.result = result ?? null;
  job.metrics = metrics ?? job.metrics ?? null;
  job.error = null;
  job.lease = null;
  job.updated_at = nowIso(now);
  state.updated_at = nowIso(now);
  return structuredClone(job);
}

// A thrown adapter error does not establish that an external effect did not occur.
export function holdUnknownOutcome(state, { jobId, workerId, expectedAttempt, leaseId, now = Date.now() }) {
  const job = state.jobs?.[jobId];
  if (!job) throw new Error(`Unknown job: ${jobId}`);
  requireLease(job, { workerId, expectedAttempt, leaseId, now });
  holdJob(job, now, 'adapter_error_outcome_unknown');
  state.updated_at = nowIso(now);
  return structuredClone(job);
}

export function fail(state, { jobId, workerId, expectedAttempt, leaseId, error, retry = true, now = Date.now() }) {
  const job = state.jobs?.[jobId];
  if (!job) throw new Error(`Unknown job: ${jobId}`);
  requireLease(job, { workerId, expectedAttempt, leaseId, now });

  const canRetry = retry && job.attempts < job.max_attempts;
  job.state = canRetry ? 'queued' : 'dead_letter';
  job.error = {
    code: error?.code || 'worker_failed',
    message: error?.message || String(error || 'Worker failed.')
  };
  job.lease = null;
  job.updated_at = nowIso(now);
  state.updated_at = nowIso(now);
  return structuredClone(job);
}

export function summarizeWorkState(state, now = Date.now()) {
  state = structuredClone(state);
  expireLeases(state, now);
  const counts = {};
  for (const job of Object.values(state.jobs || {})) {
    counts[job.state] = (counts[job.state] || 0) + 1;
  }
  const durations = Object.values(state.jobs || {})
    .map((job) => Number(job.metrics?.duration_ms))
    .filter((value) => Number.isFinite(value) && value >= 0)
    .sort((a, b) => a - b);
  const p95Index = durations.length
    ? Math.min(durations.length - 1, Math.ceil(durations.length * 0.95) - 1)
    : -1;

  return {
    software_id: state.software_id,
    total: Object.keys(state.jobs || {}).length,
    counts,
    checkpointed: Object.values(state.jobs || {}).filter((job) => job.checkpoint).length,
    retried: Object.values(state.jobs || {}).filter((job) => job.attempts > 1).length,
    timing: {
      measured_jobs: durations.length,
      total_duration_ms: durations.reduce((sum, value) => sum + value, 0),
      average_duration_ms: durations.length
        ? Math.round(durations.reduce((sum, value) => sum + value, 0) / durations.length)
        : null,
      p95_duration_ms: p95Index >= 0 ? durations[p95Index] : null
    }
  };
}


export function saveWorkState(file, state) {
  const target = path.resolve(file);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  const temp = `${target}.tmp`;
  fs.writeFileSync(temp, JSON.stringify(state, null, 2) + '\n');
  fs.renameSync(temp, target);
  return target;
}

export function loadWorkState(file) {
  const target = path.resolve(file);
  const state = JSON.parse(fs.readFileSync(target, 'utf8'));
  if (state?.schema !== 'evercraft.saban.work-state.v1' || !state?.jobs) {
    throw new Error(`Invalid Saban work state: ${file}`);
  }
  return state;
}
