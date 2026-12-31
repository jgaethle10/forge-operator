import { createHash, createHmac, timingSafeEqual, randomUUID } from 'node:crypto';
import { mkdir, readFile, writeFile, link, unlink } from 'node:fs/promises';
import { resolve, join } from 'node:path';

const kinds = Object.freeze({
  evermaps: 'discovery',
  eventwave: 'attendance',
  home: 'community_contribution',
  seasonally: 'community_contribution',
  eps: 'service_completed',
  findmypart: 'order_fulfilled'
});
const fields = ['producer', 'kind', 'event_id', 'market_id', 'receipt_id', 'occurred_at'];
const validId = value => typeof value === 'string' && /^sandbox-[a-z0-9][a-z0-9-]{0,79}$/.test(value);
const sha = text => createHash('sha256').update(text).digest('hex');

function canonical(event) {
  if (!event || typeof event !== 'object' || Array.isArray(event) ||
      Object.keys(event).length !== fields.length ||
      !fields.every(key => Object.hasOwn(event, key))) throw new Error('invalid_event_shape');
  if (!Object.hasOwn(kinds, event.producer) || kinds[event.producer] !== event.kind)
    throw new Error('producer_kind_mismatch');
  for (const field of ['event_id', 'market_id', 'receipt_id'])
    if (!validId(event[field])) throw new Error('sandbox_identifier_required');
  if (typeof event.occurred_at !== 'string' ||
      !Number.isFinite(Date.parse(event.occurred_at)) ||
      new Date(event.occurred_at).toISOString() !== event.occurred_at)
    throw new Error('invalid_event_timestamp');
  return JSON.stringify(Object.fromEntries(fields.map(key => [key, event[key]])));
}

function mac(payload, key) {
  if (!Buffer.isBuffer(key) || key.length < 32) throw new Error('sandbox_key_required');
  return createHmac('sha256', key).update('evercraft-rewards-sandbox-v1\n' + payload).digest('hex');
}

export function signSandboxEvent(event, key) {
  return mac(canonical(event), key);
}

// Explicit local synthetic proof only. Not a customer ledger or public HTTP endpoint.
export function createSandboxActivityLedger({ stateDir, producerKeys, enabled = false } = {}) {
  if (enabled !== true || typeof stateDir !== 'string' || !stateDir)
    throw new Error('sandbox_not_enabled');
  const root = resolve(stateDir, 'rewards-sandbox-v1');
  const keys = new Map(Object.keys(kinds).filter(p => Object.hasOwn(producerKeys ?? {}, p))
    .map(p => [p, Buffer.from(producerKeys[p])]));
  async function record(event, signature, { now = new Date() } = {}) {
    const payload = canonical(event);
    // Work from a detached canonical snapshot, not caller-owned mutable properties.
    const input = JSON.parse(payload);
    const expected = mac(payload, keys.get(input.producer));
    if (typeof signature !== 'string' || !/^[a-f0-9]{64}$/.test(signature) ||
        !timingSafeEqual(Buffer.from(signature, 'hex'), Buffer.from(expected, 'hex')))
      throw new Error('signature_invalid');
    const age = now.getTime() - Date.parse(input.occurred_at);
    if (!Number.isFinite(age) || age < -60_000 || age > 86_400_000)
      throw new Error('event_outside_replay_window');
    await mkdir(root, { recursive: true, mode: 0o700 });
    // Dedupe on source receipt as well as producer; a changed event ID cannot replay a receipt.
    const id = sha(input.producer + '\n' + input.receipt_id);
    const file = join(root, id + '.json');
    const receipt = {
      schema: 'evercraft.rewards.sandbox-activity.v1',
      receipt_id: id, event_digest: sha(payload),
      producer: input.producer, kind: input.kind, market_id: input.market_id,
      status: 'synthetic_activity_only', economic_write_authority: false
    };
    const temp = join(root, randomUUID() + '.tmp');
    await writeFile(temp, JSON.stringify(receipt) + '\n', { flag: 'wx', mode: 0o600 });
    try {
      try {
        await link(temp, file);
        return { ...receipt, duplicate: false };
      } catch (error) {
        if (error.code !== 'EEXIST') throw error;
        const existing = JSON.parse(await readFile(file, 'utf8'));
        if (existing.event_digest !== receipt.event_digest ||
            existing.receipt_id !== id || existing.economic_write_authority !== false)
          throw new Error('receipt_conflict');
        return { ...receipt, duplicate: true };
      }
    } finally {
      await unlink(temp);
    }
  }
  return { record };
}

export function sandboxCapabilities() {
  return { schema: 'evercraft.rewards.sandbox-capabilities.v1',
    producers: Object.keys(kinds), active_merchants_verified: null,
    economic_write_authority: false, public_activation: false, outreach: false };
}
