import { createHash, sign, verify, createPublicKey } from 'node:crypto';

export const LIMITS = Object.freeze({ records: 300, refs: 16, units: 32768, bytes: 131072, artifactBytes: 32 * 1024 * 1024 });
const schema = 'evercraft.research.memory-packet.v1';
const sha = value => createHash('sha256').update(value).digest('hex');
const hash = value => sha(JSON.stringify(value));
const fail = code => { throw new Error(code); };
const digest = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const validId = id => typeof id === 'string' && /^[a-zA-Z0-9_-]{1,128}$/.test(id);
const exactKeys = (value, keys) => object(value) && Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key));
const manifestBytes = manifest => Buffer.from(JSON.stringify(manifest), 'utf8');
function bounds(payload) {
  if (typeof payload !== 'string' || payload.length > LIMITS.units || Buffer.byteLength(payload) > LIMITS.bytes) fail('payload_budget');
}
function checkKey(key) {
  const publicKey = key?.type === 'public' ? key : createPublicKey(key);
  if (publicKey.asymmetricKeyType !== 'ed25519') fail('key_type');
  return publicKey;
}
export function encode(records, privateKey) {
  if (!Array.isArray(records) || !records.length || records.length > LIMITS.records) fail('record_budget');
  if (privateKey?.type !== 'private' || privateKey.asymmetricKeyType !== 'ed25519') fail('key_type');
  const dict = Object.create(null), packets = [], entries = [], seen = new Set();
  for (const record of records) {
    if (!exactKeys(record, ['id', 'payload'])) fail('record_format');
    const { id, payload } = record;
    if (!validId(id) || seen.has(id)) fail('record_identity');
    seen.add(id); bounds(payload);
    const chunks = payload.split(/(?=Root mission:\s*[a-f0-9]{24})/g);
    if (chunks.length > LIMITS.refs) fail('reference_budget');
    const refs = chunks.map(chunk => { const key = hash(chunk); dict[key] = chunk; return key; });
    packets.push({ id, refs }); entries.push({ id, record: hash({ id, payload }) });
  }
  const manifest = { schema, entries };
  const bytes = manifestBytes(manifest);
  const artifact = { dict, packets, manifest, signature: sign(null, bytes, privateKey).toString('hex'), manifestPin: sha(bytes) };
  if (Buffer.byteLength(JSON.stringify(artifact)) > LIMITS.artifactBytes) fail('artifact_budget');
  return artifact;
}
// The key AND expected pin must come from a trusted channel, never the artifact.
// Raw JSON length is checked before parsing; no historical text is executable authority.
export function reconstruct(raw, trustedPublicKey, expectedPin) {
  if (!Buffer.isBuffer(raw) || raw.length > LIMITS.artifactBytes) fail('artifact_budget');
  if (!digest(expectedPin)) fail('external_pin_required');
  const source = new TextDecoder('utf-8', { fatal: true }).decode(raw);
  const artifact = JSON.parse(source);
  if (JSON.stringify(artifact) !== source) fail('noncanonical_json');
  if (!exactKeys(artifact, ['dict', 'packets', 'manifest', 'signature', 'manifestPin'])) fail('format');
  const { dict, packets, manifest, signature, manifestPin } = artifact;
  if (!object(dict) || !exactKeys(manifest, ['schema', 'entries']) || manifest.schema !== schema || !Array.isArray(manifest.entries) || !Array.isArray(packets)) fail('format');
  if (!packets.length || packets.length > LIMITS.records || packets.length !== manifest.entries.length) fail('record_budget');
  const bytes = manifestBytes(manifest);
  if (sha(bytes) !== expectedPin || manifestPin !== expectedPin) fail('manifest_pin');
  if (typeof signature !== 'string' || !/^[a-f0-9]{128}$/.test(signature) || !verify(null, bytes, checkKey(trustedPublicKey), Buffer.from(signature, 'hex'))) fail('manifest_signature');
  if (Object.keys(dict).length > LIMITS.records * LIMITS.refs) fail('dictionary_budget');
  const seen = new Set(), used = new Set(), output = [];
  for (let i = 0; i < packets.length; i++) {
    const p = packets[i], entry = manifest.entries[i];
    if (!exactKeys(p, ['id', 'refs']) || !exactKeys(entry, ['id', 'record']) || !validId(p.id) || seen.has(p.id) || p.id !== entry.id || !digest(entry.record)) fail('record_identity');
    seen.add(p.id);
    if (!Array.isArray(p.refs) || !p.refs.length || p.refs.length > LIMITS.refs) fail('reference_budget');
    let units = 0, bytesUsed = 0; const chunks = [];
    for (const ref of p.refs) {
      if (!digest(ref) || !Object.hasOwn(dict, ref)) fail('missing_reference');
      const chunk = dict[ref]; bounds(chunk); used.add(ref);
      units += chunk.length; bytesUsed += Buffer.byteLength(chunk);
      if (units > LIMITS.units || bytesUsed > LIMITS.bytes) fail('reconstruction_budget');
      if (hash(chunk) !== ref) fail('chunk_digest');
      chunks.push(chunk);
    }
    const payload = chunks.join('');
    if (hash({ id: p.id, payload }) !== entry.record) fail('record_digest');
    output.push({ id: p.id, payload });
  }
  if (used.size !== Object.keys(dict).length) fail('unused_chunk');
  return output;
}
