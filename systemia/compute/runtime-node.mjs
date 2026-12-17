import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { createHash, randomBytes } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { once } from 'node:events';
import { bootstrapPrivateOrigin } from '../core/bootstrap/private-origin.mjs';
import { KaidanceRuntime, startKaidanceHealthService } from '../collider/runtime.mjs';
import { createNodeAttestation } from './device-identity.mjs';
import { COMPLETION_WORKLOAD, validCompletionNonce, signContentHashCompletion } from './signed-content-hash-completion.mjs';
import { SystemiaCoreResidentSupervisor } from '../core/resident-supervisor.mjs';
import {planOwnedCompanyHeartbeat} from './kaidance-company-resident-admission.mjs';
import { resolveLeilandCoreBindings } from '../leiland/core-admission.mjs';
import { runRegisteredAssignment } from '../saban/registered-worker.mjs';
import { startChumPublicOrigin } from '../chum/public-origin-runtime.mjs';
import { startOutboundCapacityBroker } from '../network/outbound-capacity-broker.mjs';
import {
  browserContainerAvailable,
  startBrowserContainer,
} from '../evercraft-web/browser-worker/container-runtime.mjs';
import { startRivetReportRuntime } from '../rivet/report-runtime.mjs';
import { startAliEvSourceRuntime } from '../aliev/source-runtime.mjs';
import { startForensicRecordRuntime } from '../forensic-record/runtime.mjs';
import { startForensicRecordPublicRuntime } from '../forensic-record/public-runtime.mjs';
import { extractPublicForensicSnapshot } from '../migrations/base44-exit/forensic-record-public-extractor.mjs';
import { importPublicForensicSnapshot } from '../migrations/base44-exit/forensic-record-public-snapshot-importer.mjs';
import { startSpecialistHandoffRuntime } from '../mcp/specialist-handoff-runtime.mjs';
import { startFabricLocalRuntime } from '../mcp/fabric-local-runtime.mjs';
import { startPublicEdgeRuntime } from '../network/public-edge-runtime.mjs';
import { startFederatedServiceBridge } from '../network/federated-service-bridge.mjs';
import { startEvercraftHomeServer } from '../evercraft-home/server.mjs';
import { startPeopleLayerRuntime } from '../people/service-runtime.mjs';
import { startLineageRemoteRuntime } from '../lineage/yard-remote-runtime.mjs';
import { LineageStore } from '../lineage/core.mjs';
import { startLineageControlRoom } from '../lineage/control-room.mjs';
import { startEvercraftEdgeDnsRuntime } from './evercraft-edge-dns-runtime.mjs';
import { validatePublicEdgeAdmission } from '../network/public-edge-tls.mjs';
import { transcriptionCapabilityStatus } from '../forensiscope/transcription-engine.mjs';
import { EvercraftRemoteOperator } from './remote-operator.mjs';
import { NodeSeedMicroWorkloads, runNodeSeedRegisteredWorkload } from './nodeseed-registered-worker.mjs';
import {createClassroomNodeProbeWorker,CLASSROOM_NODE_WORKLOAD} from '../classroom/node002-compute-probe.mjs';
import {createCemeterySnapshotReceiver,CEMETERY_RESTORE_WORKLOAD} from '../evermaps/cemetery/snapshot-receiver.mjs';
import {createCemeteryNodeWorker,CEMETERY_WORKLOAD} from '../evermaps/cemetery/node002-ingest-worker.mjs';
import { detectHardwareCapacity } from './hardware-inventory.mjs';

const CODE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

const sha = (value) => createHash('sha256').update(
  typeof value === 'string' ? value : JSON.stringify(value)
).digest('hex');

class ReceiptChain {
  constructor(nodeId) {
    this.nodeId = nodeId;
    this.seq = 0;
    this.previous = 'GENESIS';
  }
  issue(type, data = {}) {
    const body = {
      schema: 'evercraft.compute.receipt.v1',
      node_id: this.nodeId,
      seq: ++this.seq,
      type,
      at: new Date().toISOString(),
      previous_hash: this.previous,
      ...data,
    };
    const receipt = { ...body, receipt_hash: sha(body) };
    this.previous = receipt.receipt_hash;
    return receipt;
  }
}

async function readJson(req, maxBytes = 16 * 1024 * 1024) {
  const chunks = [];
  let bytes = 0;
  for await (const chunk of req) {
    bytes += chunk.length;
    if (bytes > maxBytes) throw new Error('request_body_too_large');
    chunks.push(chunk);
  }
  const raw = Buffer.concat(chunks).toString('utf8');
  return raw ? JSON.parse(raw) : {};
}

function send(res, status, body) {
  const data = Buffer.from(JSON.stringify(body));
  res.writeHead(status, {
    'content-type': 'application/json',
    'content-length': data.length,
  });
  res.end(data);
}

function bearer(req) {
  const value = String(req.headers.authorization || '');
  return value.startsWith('Bearer ') ? value.slice(7) : '';
}

const BRIDGED_WORKLOADS = new Set([
  'systemia.evercraft-web-browser.v1',
  'systemia.specialist-handoff-mcp.v1',
  'systemia.fabric-local-mcp.v1',
  'systemia.rivet-report-runtime.v1',
  'systemia.lineage-remote.v1',
  'systemia.lineage-control-room.v1',
  'systemia.people-layer.v1',
]);

const BRIDGE_REQUEST_HEADERS = new Set([
  'accept',
  'content-type',
  'authorization',
  'mcp-session-id',
  'last-event-id',
  'x-evercraft-browser-claim',
  'origin',
  'referer',
  'user-agent',
]);

const BRIDGE_RESPONSE_HEADERS = new Set([
  'content-type',
  'cache-control',
  'content-security-policy',
  'referrer-policy',
  'x-content-type-options',
  'x-frame-options',
  'location',
  'mcp-session-id',
]);

function bridgeHeaders(input, allow) {
  const out = {};
  for (const [rawKey, rawValue] of Object.entries(input || {})) {
    const key = String(rawKey || '').toLowerCase();
    if (!allow.has(key)) continue;
    const value = Array.isArray(rawValue)
      ? rawValue.map(String).join(', ')
      : String(rawValue ?? '');
    if (!value || value.length > 8192) continue;
    out[key] = value;
  }
  return out;
}

function bridgeServiceOrigin(entry) {
  if (entry?.workload_class === 'systemia.evercraft-web-browser.v1') {
    return String(entry?.runtime?.localPublicUrl || '');
  }
  if (
    entry?.workload_class === 'systemia.specialist-handoff-mcp.v1' ||
    entry?.workload_class === 'systemia.fabric-local-mcp.v1'
  ) {
    return String(entry?.runtime?.url || '');
  }
  if (entry?.workload_class === 'systemia.rivet-report-runtime.v1') {
    return String(entry?.runtime?.service_url || '');
  }
  if (entry?.workload_class === 'systemia.lineage-remote.v1') {
    return String(entry?.runtime?.service_url || '');
  }
  if (entry?.workload_class === 'systemia.lineage-control-room.v1') {
    return String(entry?.runtime?.service_url || '');
  }
  if (entry?.workload_class === 'systemia.people-layer.v1') {
    return String(entry?.runtime?.service_url || '');
  }
  return '';
}

function bridgeRouteAllowed(entry, method, requestPath) {
  if (entry?.workload_class === 'systemia.lineage-control-room.v1') {
    if (method !== 'GET') return false;
    if (requestPath === '/' || requestPath === '/health') return true;
    return /^\/v1\/(?:snapshot|commit|diff|integrity)(?:\?[^#]*)?$/.test(requestPath);
  }
  if (entry?.workload_class === 'systemia.lineage-remote.v1') {
    if (method === 'GET' && ['/health', '/v1/refs'].includes(requestPath)) return true;
    if (
      method === 'POST' &&
      /^\/v1\/(?:ref\/(?:read|cas)|object\/(?:has|get|put)|chunk\/(?:has|get|put)|large\/manifest\/(?:has|get|put))$/.test(requestPath)
    ) return true;
    return false;
  }
  if (entry?.workload_class !== 'systemia.rivet-report-runtime.v1') return true;
  if (method === 'GET' && requestPath === '/health') return true;
  if (method === 'POST' && requestPath === '/v1/reports') return true;
  if (
    method === 'GET' &&
    /^\/v1\/report-jobs\/[^/?#]+\/progress$/.test(requestPath)
  ) return true;
  if (
    method === 'GET' &&
    /^\/v1\/reports\/[^/?#]+(?:\/source)?$/.test(requestPath)
  ) return true;
  return false;
}

function assertLoopbackBridgeOrigin(value) {
  const url = new URL(String(value || ''));
  const host = url.hostname.toLowerCase();
  if (url.protocol !== 'http:') throw new Error('service_bridge_origin_must_be_http_loopback');
  if (!['127.0.0.1','localhost','::1'].includes(host)) {
    throw new Error('service_bridge_origin_must_be_loopback');
  }
  return url.origin;
}

function normalizeBridgePath(value) {
  const raw = String(value || '/');
  if (!raw.startsWith('/') || raw.startsWith('//')) throw new Error('service_bridge_path_invalid');
  const parsed = new URL(raw, 'http://bridge.invalid');
  if (parsed.origin !== 'http://bridge.invalid') throw new Error('service_bridge_path_invalid');
  return parsed.pathname + parsed.search;
}

async function bridgeResidentHttp(entry, input = {}) {
  if (!BRIDGED_WORKLOADS.has(entry?.workload_class)) {
    throw new Error('resident_service_not_bridgeable');
  }
  const method = String(input.method || 'GET').toUpperCase();
  if (!['GET','HEAD','POST','DELETE','OPTIONS'].includes(method)) {
    throw new Error('resident_service_bridge_method_not_allowed');
  }
  const origin = assertLoopbackBridgeOrigin(bridgeServiceOrigin(entry));
  const requestPath = normalizeBridgePath(input.path);
  if (!bridgeRouteAllowed(entry, method, requestPath)) {
    throw new Error('rivet_report_bridge_route_not_allowed');
  }
  const target = new URL(requestPath, origin);
  const encoded = String(input.body_base64 || '');
  if (encoded.length > 12 * 1024 * 1024) throw new Error('resident_service_bridge_body_too_large');
  const body = encoded ? Buffer.from(encoded, 'base64') : null;
  if (body && body.length > 8 * 1024 * 1024) throw new Error('resident_service_bridge_body_too_large');

  const response = await fetch(target, {
    method,
    headers: bridgeHeaders(input.headers, BRIDGE_REQUEST_HEADERS),
    body: ['GET','HEAD'].includes(method) ? undefined : body,
    redirect: 'manual',
  });
  const raw = Buffer.from(await response.arrayBuffer());
  if (raw.length > 8 * 1024 * 1024) throw new Error('resident_service_bridge_response_too_large');

  const responseHeaders = {};
  for (const [key, value] of response.headers.entries()) {
    if (!BRIDGE_RESPONSE_HEADERS.has(key.toLowerCase())) continue;
    if (key.toLowerCase() === 'location') {
      try {
        const location = new URL(value, origin);
        responseHeaders[key] = location.origin === origin
          ? location.pathname + location.search + location.hash
          : '/';
      } catch {
        responseHeaders[key] = '/';
      }
      continue;
    }
    responseHeaders[key] = value;
  }

  return {
    status: response.status,
    headers: responseHeaders,
    body_base64: raw.toString('base64'),
    request_path_hash: sha(requestPath),
    request_bytes: body?.length || 0,
    response_bytes: raw.length,
  };
}

function isWithin(root, target) {
  const relative = path.relative(root, target);
  return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative));
}

function atomicJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o750 });
  const tmp = `${file}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(value, null, 2) + '\n', { mode: 0o600 });
  fs.renameSync(tmp, file);
}

function loadOrCreatePrivateToken(file) {
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  if (!fs.existsSync(file)) {
    fs.writeFileSync(file, randomBytes(32).toString('hex') + '\n', { mode: 0o600 });
  }
  fs.chmodSync(file, 0o600);
  const token = fs.readFileSync(file, 'utf8').trim();
  if (Buffer.byteLength(token, 'utf8') < 32) {
    throw new Error('private_runtime_token_invalid');
  }
  return file;
}

function normalizeRavenInferenceConfig(input = {}) {
  const provider = String(input.raven_inference_provider || '').trim().toLowerCase();
  const model = String(input.raven_inference_model || '').trim();
  const configured = Boolean(provider || model);
  if (!configured) return { configured: false, provider: '', model: '', ollama_origin: '' };
  if (!['ollama', 'gemini', 'openai'].includes(provider)) {
    throw new Error('raven_inference_provider_invalid');
  }
  if (!/^[a-zA-Z0-9._:-]{1,160}$/.test(model)) {
    throw new Error('raven_inference_model_invalid');
  }
  const rawOllamaOrigin = String(input.raven_ollama_origin || '').trim();
  if (rawOllamaOrigin && provider !== 'ollama') {
    throw new Error('raven_ollama_origin_without_ollama_provider');
  }
  if (rawOllamaOrigin) {
    const parsed = new URL(rawOllamaOrigin);
    if (
      parsed.protocol !== 'http:' ||
      !['127.0.0.1', 'localhost', '::1'].includes(parsed.hostname)
    ) {
      throw new Error('raven_ollama_origin_must_be_loopback_http');
    }
  }
  return {
    configured: true,
    provider,
    model,
    ollama_origin: rawOllamaOrigin,
  };
}

function hashFileSha256(file) {
  const hash = createHash('sha256');
  const fd = fs.openSync(file, 'r');
  const buffer = Buffer.allocUnsafe(1024 * 1024);
  try {
    while (true) {
      const bytes = fs.readSync(fd, buffer, 0, buffer.length, null);
      if (!bytes) break;
      hash.update(buffer.subarray(0, bytes));
    }
  } finally {
    fs.closeSync(fd);
  }
  return `sha256:${hash.digest('hex')}`;
}

function safeMissionSourceKey(value) {
  const key = String(value || '').trim();
  if (!/^[a-zA-Z0-9._-]{1,96}$/.test(key)) {
    throw new Error('mission_source_key_invalid');
  }
  return key;
}

function validateMissionIngressSnapshot(snapshot) {
  if (!snapshot || snapshot.schema !== 'evercraft.kaidance.mission-snapshot.v1') {
    throw new Error('mission_snapshot_schema_invalid');
  }
  const counts = snapshot.counts || {};
  const scanned = Math.max(0, Number(counts.scanned || 0));
  const changed = Math.max(0, Number(counts.changed || 0));
  const admitted = Math.max(0, Number(counts.admitted || 0));
  const held = Math.max(0, Number(counts.held || 0));
  if (changed > scanned) throw new Error('mission_snapshot_changed_exceeds_scanned');
  if (admitted + held > changed) {
    throw new Error('mission_snapshot_disposition_exceeds_changed');
  }
  return {
    ...snapshot,
    counts: { scanned, changed, admitted, held },
    snapshot_ref: String(snapshot.snapshot_ref || ''),
    observed_at: String(snapshot.observed_at || ''),
    evidence_refs: Array.isArray(snapshot.evidence_refs)
      ? snapshot.evidence_refs.map(String).slice(0, 500)
      : [],
  };
}

function bootIdHash() {
  try {
    const file = '/proc/sys/kernel/random/boot_id';
    if (!fs.existsSync(file)) return null;
    return `sha256:${sha(fs.readFileSync(file, 'utf8').trim())}`;
  } catch {
    return null;
  }
}

function executableAvailable(command) {
  const result = spawnSync(command, ['-version'], {
    stdio: 'ignore'
  });
  return result.status === 0;
}

function safeCommandText(command,args=[]){
  try{
    const result=spawnSync(command,args,{
      encoding:'utf8',
      timeout:3000,
      maxBuffer:256*1024,
      stdio:['ignore','pipe','ignore'],
    });
    return result.status===0?String(result.stdout||'').trim():'';
  }catch{
    return '';
  }
}

function detectedGpuModels(){
  const models=[];
  const nvidia=safeCommandText('nvidia-smi',[
    '--query-gpu=name',
    '--format=csv,noheader'
  ]);
  for(const line of nvidia.split(/\r?\n/).map(x=>x.trim()).filter(Boolean)){
    models.push(line.slice(0,160));
  }
  if(!models.length){
    const pci=safeCommandText('lspci',[]);
    for(const line of pci.split(/\r?\n/)){
      if(!/(vga compatible controller|3d controller|display controller)/i.test(line))continue;
      const cleaned=line.replace(/^[0-9a-f:.]+\s+/i,'').trim();
      if(cleaned)models.push(cleaned.slice(0,160));
    }
  }
  return [...new Set(models)].slice(0,16);
}

function safeHardwareSummary({memoryMb,storageGb}={}){
  const cpus=os.cpus()||[];
  const cpuModel=String(cpus[0]?.model||'').trim().slice(0,160)||null;
  const gpuModels=detectedGpuModels();
  const logicalThreads=Math.max(1,cpus.length||1);
  const memory=Math.max(64,Number(memoryMb||0));
  const recommendedConcurrency=Math.max(
    1,
    Math.min(
      logicalThreads,
      Math.floor(memory/512),
      64
    )
  );
  return {
    schema:'evercraft.compute.safe-hardware-summary.v1',
    cpu:{
      architecture:os.arch(),
      model:cpuModel,
      logical_threads:logicalThreads,
    },
    memory_mb:memory,
    free_storage_gb:Math.max(0,Number(storageGb||0)),
    accelerators:{
      gpu_count:gpuModels.length,
      gpu_models:gpuModels,
      detection_state:gpuModels.length?'observed_local':'none_observed',
    },
    recommended_concurrency:{
      value:recommendedConcurrency,
      state:'inferred_from_cpu_and_memory',
    },
    sensitive_identifiers_included:false,
  };
}

async function writeHashedRequest(req, target, maxBytes) {
  const hash = createHash('sha256');
  let bytes = 0;
  const stream = fs.createWriteStream(target, { mode: 0o600 });

  try {
    for await (const chunk of req) {
      bytes += chunk.length;
      if (bytes > maxBytes) {
        throw new Error('staged_blob_too_large');
      }
      hash.update(chunk);
      if (!stream.write(chunk)) await once(stream, 'drain');
    }
    stream.end();
    await once(stream, 'finish');
    return {
      bytes,
      digest: hash.digest('hex')
    };
  } catch (error) {
    stream.destroy();
    fs.rmSync(target, { force: true });
    throw error;
  }
}

function configuredExecutableAvailable({
  enabled,
  executable
}) {
  if (String(enabled || '').toLowerCase() !== 'true') return false;
  const command = String(executable || '').trim();
  if (!command) return false;
  if (path.isAbsolute(command)) return fs.existsSync(command);
  return executableAvailable(command);
}

function boundedLeaseTtl(value, fallback) {
  const requested = Number(value || fallback);
  if (!Number.isFinite(requested)) return fallback;
  return Math.max(30_000, Math.min(86_400_000, Math.floor(requested)));
}

function sabanAssignmentIdentity(software, assignment) {
  const explicit = String(assignment?.idempotency_key || '').trim();
  if (explicit) return explicit;

  return 'sha256:' + sha({
    software,
    agent_id: assignment?.agent_id || null,
    role: assignment?.role || null,
    work: assignment?.work || null,
    item: {
      kind: assignment?.item?.kind || null,
      key: assignment?.item?.key || null
    }
  });
}

function sabanAssignmentFingerprint(software, assignment) {
  const normalized = structuredClone(assignment || {});
  if (normalized?.item?.raw?.source?.path) normalized.item.raw.source.path = null;
  if (normalized?.item?.raw?.authorized_source?.path) normalized.item.raw.authorized_source.path = null;
  return 'sha256:' + sha({ software, assignment: normalized });
}

function normalizePlacementLabels(values = []) {
  const input = Array.isArray(values) ? values : String(values || '').split(',');
  return [...new Set(input
    .map((value) => String(value || '').trim().toLowerCase())
    .filter((value) => /^[a-z0-9][a-z0-9._-]{0,63}$/.test(value))
  )].slice(0, 32);
}

export async function startEvercraftComputeNode({
  nodeId = 'evercraft-compute-local',
  root,
  host = '127.0.0.1',
  port = 0,
  leaseTtlMs = 30_000,
  allocatorToken = '',
  deviceIdentity = null,
  placementLabels = [],
  failureDomain = '',
  zeroCost = false,
  browserRuntimeFactory = null,
  residentFabricCredentialProvider = null,
  residentSourceReleaseRef = null,
  residentCommercialIntakeMode = 'legacy',
  residentFaieWriterMode = 'legacy',
  residentVisualWriterMode = 'legacy',
  residentVisualStateDir = '',
  residentVisualOrigin = '',
  residentVisualExpectedFingerprint = '',
  residentVisualPresentedTrust = null,
  residentVisualPresentedPort = 0,
  residentVisualWriteTrust = null,
  residentVisualWritePort = 0,
  residentVisualWriterLockOptions = undefined,
  remoteOperatorRoots = null,
  remoteOperatorStateDir = '',
  maxStagedBlobBytes = Number(process.env.EVERCRAFT_MAX_STAGED_BLOB_BYTES || 2147483648),
  classroomProbeEnabled = process.env.EVERCRAFT_CLASSROOM_NODE002_PROBE_ENABLED === 'true',
  classroomProbePort = Number(process.env.EVERCRAFT_CLASSROOM_LLAMA_PORT || 8080),
} = {}) {
  if (!root) throw new Error('root is required');
  if (residentSourceReleaseRef !== null && (typeof residentSourceReleaseRef !== 'string' || !/^[a-f0-9]{40}$/i.test(residentSourceReleaseRef))) {
    throw new Error('invalid resident source release ref');
  }
  if (!['legacy','standby','exclusive'].includes(residentCommercialIntakeMode)) throw Error('commercial_intake_mode_invalid');
  if (!['legacy','standby','exclusive'].includes(residentFaieWriterMode)) throw Error('faie_writer_mode_invalid');
  if (!['legacy','standby','recovered_readonly','trusted_write','signed_presented'].includes(residentVisualWriterMode)) throw Error('visual_writer_mode_invalid');
  if(residentVisualWriterMode==='trusted_write'&&(!Number.isInteger(residentVisualWritePort)||residentVisualWritePort<1||residentVisualWritePort>65535))throw Error('visual_write_port_required');
  if(residentVisualWriterMode==='signed_presented'&&(!Number.isInteger(residentVisualPresentedPort)||residentVisualPresentedPort<1024||residentVisualPresentedPort>65535||residentVisualPresentedPort===8787))throw Error('visual_presented_port_required');
  // Only owner-local in-process configuration. Snapshot before HTTP admission.
  const visualPresentedDeliveryTrust=residentVisualWriterMode==='signed_presented'?structuredClone(residentVisualPresentedTrust):null;
  const visualWriteTrust=residentVisualWriterMode==='trusted_write'?structuredClone(residentVisualWriteTrust):null;
  const visualWriteLockOptions=['trusted_write','signed_presented'].includes(residentVisualWriterMode)?structuredClone(residentVisualWriterLockOptions):undefined;
  const loopbackHost = host === '127.0.0.1' || host === '::1' || host === 'localhost';
  const allocatorTokenHash = allocatorToken ? sha(String(allocatorToken)) : null;
  if (!loopbackHost && !allocatorTokenHash) {
    throw new Error('allocatorToken is required when Evercraft Compute listens beyond loopback');
  }
  if (deviceIdentity && String(deviceIdentity.node_id || '') !== String(nodeId)) {
    throw new Error('deviceIdentity node_id must match Compute nodeId');
  }
  const allowedRoot = path.resolve(root);
  const remoteOperator = remoteOperatorRoots
    ? new EvercraftRemoteOperator({
        roots: remoteOperatorRoots,
        stateDir: String(remoteOperatorStateDir || path.join(allowedRoot, '.evercraft', 'remote-operator')),
      })
    : null;
  if (remoteOperator && !allocatorTokenHash) {
    throw new Error('remote operator requires allocatorToken');
  }
  const nodePlacementLabels = normalizePlacementLabels(placementLabels);
  const processStartedAt = new Date(Date.now() - process.uptime() * 1000).toISOString();
  const hostBootIdHash = bootIdHash();
  const chain = new ReceiptChain(nodeId);
  const executableCapabilities = {
    ffmpeg: executableAvailable('ffmpeg'),
    ffprobe: executableAvailable('ffprobe')
  };
  const freeStorageGb = (() => {
    try {
      const stat = fs.statfsSync(allowedRoot);
      const bytes = Number(stat.bavail) * Number(stat.bsize);
      return Number.isFinite(bytes) ? Number((bytes / (1024 ** 3)).toFixed(3)) : 0;
    } catch {
      return 0;
    }
  })();
  const totalMemoryMb=Math.max(64,Math.floor(os.totalmem()/1024/1024));
  const hardwareSummary=safeHardwareSummary({
    memoryMb:totalMemoryMb,
    storageGb:freeStorageGb,
  });
  const hardwareCapacity=detectHardwareCapacity({root:allowedRoot});
  const publicEdgeCapability = (() => {
    const baseDomain = String(process.env.EVERCRAFT_PUBLIC_EDGE_BASE_DOMAIN || '').trim();
    const tlsKeyPath = String(process.env.EVERCRAFT_PUBLIC_EDGE_TLS_KEY_PATH || '').trim();
    const tlsCertPath = String(process.env.EVERCRAFT_PUBLIC_EDGE_TLS_CERT_PATH || '').trim();
    const publicPort = Number(process.env.EVERCRAFT_PUBLIC_EDGE_PORT || 443);
    const configured = Boolean(baseDomain && tlsKeyPath && tlsCertPath);
    if (!configured) {
      return {
        configured: false,
        ready: false,
        public_https: false,
        reason: 'tls_environment_not_configured'
      };
    }
    try {
      const admission = validatePublicEdgeAdmission({
        mode: 'wildcard_https',
        baseDomain,
        tlsKeyPath,
        tlsCertPath,
        publicPort
      });
      return {
        configured: true,
        ready: admission.ready === true,
        public_https: admission.public_https === true,
        base_domain: admission.tls?.base_domain || baseDomain,
        public_port: admission.public_port || publicPort,
        certificate_fingerprint256: admission.tls?.certificate_fingerprint256 || null,
        certificate_valid_to: admission.tls?.certificate_valid_to || null,
        founder_login_required: false
      };
    } catch (error) {
      return {
        configured: true,
        ready: false,
        public_https: false,
        reason: error instanceof Error ? error.message : String(error)
      };
    }
  })();

  const evercraftHomeIdentityCapability = (() => {
    const signingSecret = String(process.env.EVERCRAFT_IDENTITY_SECRET || '').trim();
    const signingKeyId = String(process.env.EVERCRAFT_IDENTITY_KEY_ID || 'primary').trim();
    const identityStateValue = String(process.env.EVERCRAFT_IDENTITY_STATE_DIR || '').trim();
    const passportStateValue = String(process.env.EVERCRAFT_PASSPORT_STATE_DIR || '').trim();

    const identityStateRoot = identityStateValue ? path.resolve(identityStateValue) : '';
    const passportStateRoot = passportStateValue ? path.resolve(passportStateValue) : '';
    const identityWithinRoot = Boolean(identityStateRoot && isWithin(allowedRoot, identityStateRoot));
    const passportWithinRoot = Boolean(passportStateRoot && isWithin(allowedRoot, passportStateRoot));
    const identityStatePresent = Boolean(
      identityWithinRoot &&
      fs.existsSync(path.join(identityStateRoot, 'login-index.json'))
    );
    const passportStatePresent = Boolean(
      passportWithinRoot &&
      fs.existsSync(path.join(passportStateRoot, 'grants.jsonl'))
    );
    const signingMaterialPresent = Buffer.byteLength(signingSecret, 'utf8') >= 32;
    const signingKeyValid = /^[a-zA-Z0-9._:-]{1,80}$/.test(signingKeyId);
    const ready = Boolean(
      identityStatePresent &&
      passportStatePresent &&
      signingMaterialPresent &&
      signingKeyValid
    );

    return {
      configured: Boolean(identityStateValue || passportStateValue || signingSecret),
      ready,
      identity_state_present: identityStatePresent,
      passport_state_present: passportStatePresent,
      signing_material_present: signingMaterialPresent,
      signing_key_configured: signingKeyValid && signingMaterialPresent,
      secret_material_exposed: false,
      private_state_within_admitted_root:
        Boolean(identityWithinRoot && passportWithinRoot),
      reason: ready
        ? null
        : !identityWithinRoot || !passportWithinRoot
          ? 'identity_or_passport_state_outside_admitted_root'
          : !identityStatePresent
            ? 'identity_state_not_bootstrapped'
            : !passportStatePresent
              ? 'passport_state_not_bootstrapped'
              : !signingMaterialPresent
                ? 'identity_signing_material_missing'
                : 'identity_signing_key_invalid',
    };
  })();

  const browserWorkerSourceDir = path.join(
    CODE_ROOT,
    'systemia',
    'evercraft-web',
    'browser-worker'
  );
  const browserRuntimeReady =
    typeof browserRuntimeFactory === 'function' ||
    browserContainerAvailable();

  const forensiscopeTranscriptionCapability = transcriptionCapabilityStatus();
  const serviceCapabilities = {
    forensiscope_transcription: forensiscopeTranscriptionCapability.ready === true,
    evercraft_web_browser: browserRuntimeReady,
    evercraft_home_identity: evercraftHomeIdentityCapability,
    public_edge: publicEdgeCapability,
    remote_operator: remoteOperator ? {
      ready: true,
      transport: 'evercraft.outbound-capacity.v1',
      public_ingress: false,
      roots: remoteOperator.status().roots,
      execution_mode: remoteOperator.status().execution.mode,
    } : {
      ready: false,
      reason: 'not_enabled',
    }
  };
  const leases = new Map();
  const services = new Map();
  const pendingBrowserStarts = new Set();
  const pendingFabricStarts = new Set();
  const releasingBrowserLeases = new Set();
  let closing = false;
  let closePromise;
  const stagedBlobs = new Map();
  const sabanInflight = new Map();
  const leaseArtifactAccess = new Map();
  const sabanIdempotencyDir = path.join(allowedRoot, '.evercraft', 'saban-idempotency');
  const sabanArtifactStore = path.join(allowedRoot, '.evercraft', 'saban-artifacts');
  const maxReturnedArtifactBytes = Number(
    process.env.EVERCRAFT_MAX_RETURNED_ARTIFACT_BYTES || 536870912
  );

  const sabanIdempotencyPath = (cacheKey) =>
    path.join(sabanIdempotencyDir, `${cacheKey}.json`);

  const readSabanIdempotency = (cacheKey) => {
    const file = sabanIdempotencyPath(cacheKey);
    if (!fs.existsSync(file)) return null;

    const record = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (record?.schema !== 'evercraft.saban.idempotency-record.v1') {
      throw new Error('saban_idempotency_record_schema_invalid');
    }

    const { record_hash: recordHash, ...body } = record;
    const expectedHash = 'sha256:' + sha(body);
    if (!recordHash || recordHash !== expectedHash) {
      throw new Error('saban_idempotency_record_integrity_failed');
    }
    return record;
  };

  const writeSabanIdempotency = (cacheKey, record) => {
    atomicJson(sabanIdempotencyPath(cacheKey), {
      ...record,
      record_hash: 'sha256:' + sha(record)
    });
  };

  const stagedLeaseDir = (leaseId) =>
    path.join(allowedRoot, '.evercraft', 'staged', String(leaseId));

  const artifactWorkDir = (leaseId) =>
    path.join(allowedRoot, '.evercraft', 'saban-work', String(leaseId));

  const artifactStorePath = (sha256, extension = '.bin') => {
    const digest = String(sha256 || '').replace(/^sha256:/, '').toLowerCase();
    if (!/^[a-f0-9]{64}$/.test(digest)) throw new Error('saban_artifact_digest_invalid');
    const safeExtension = /^\.[a-z0-9]{1,8}$/.test(String(extension || '').toLowerCase())
      ? String(extension).toLowerCase()
      : '.bin';
    return path.join(sabanArtifactStore, `${digest}${safeExtension}`);
  };

  const cleanupStagedLease = (leaseId) => {
    stagedBlobs.delete(leaseId);
    leaseArtifactAccess.delete(leaseId);
    fs.rmSync(stagedLeaseDir(leaseId), { recursive: true, force: true });
    fs.rmSync(artifactWorkDir(leaseId), { recursive: true, force: true });
  };

  const rewriteArtifactPaths = (value, pathMap, byId) => {
    if (Array.isArray(value)) {
      return value.map((entry) => rewriteArtifactPaths(entry, pathMap, byId));
    }
    if (!value || typeof value !== 'object') return value;

    const next = {};
    for (const [key, entry] of Object.entries(value)) {
      if (
        key === 'path' &&
        typeof entry === 'string' &&
        pathMap.has(path.resolve(entry))
      ) {
        continue;
      }
      next[key] = rewriteArtifactPaths(entry, pathMap, byId);
    }

    const artifact = next.artifact_id ? byId.get(String(next.artifact_id)) : null;
    if (artifact) {
      next.artifact_sha256 = artifact.sha256;
      next.portable = true;
    }
    return next;
  };

  const registerWorkerArtifacts = (leaseId, workerResult) => {
    const clone = structuredClone(workerResult);
    const descriptors = Array.isArray(clone?.result?.artifacts)
      ? clone.result.artifacts
      : [];
    if (!descriptors.length) {
      return { worker_result: clone, artifacts: [] };
    }

    const workRoot = path.resolve(artifactWorkDir(leaseId));
    fs.mkdirSync(workRoot, { recursive: true, mode: 0o700 });
    fs.mkdirSync(sabanArtifactStore, { recursive: true, mode: 0o700 });

    const manifest = [];
    const pathMap = new Map();
    const byId = new Map();
    for (const descriptor of descriptors) {
      const sourcePath = path.resolve(String(descriptor?.path || ''));
      if (!sourcePath || !isWithin(workRoot, sourcePath)) {
        throw new Error('saban_artifact_path_outside_lease_work_root');
      }
      if (!fs.existsSync(sourcePath) || !fs.statSync(sourcePath).isFile()) {
        throw new Error('saban_artifact_missing');
      }
      const stat = fs.statSync(sourcePath);
      if (stat.size > maxReturnedArtifactBytes) {
        throw new Error('saban_artifact_too_large');
      }

      const observedHash = hashFileSha256(sourcePath);
      if (descriptor.sha256 && descriptor.sha256 !== observedHash) {
        throw new Error('saban_artifact_hash_mismatch');
      }
      if (
        descriptor.size_bytes != null &&
        Number(descriptor.size_bytes) !== Number(stat.size)
      ) {
        throw new Error('saban_artifact_size_mismatch');
      }

      const extension = /^\.[a-z0-9]{1,8}$/.test(
        String(descriptor.extension || path.extname(sourcePath) || '.bin').toLowerCase()
      )
        ? String(descriptor.extension || path.extname(sourcePath) || '.bin').toLowerCase()
        : '.bin';
      const target = artifactStorePath(observedHash, extension);
      if (!fs.existsSync(target)) {
        fs.copyFileSync(sourcePath, target);
        fs.chmodSync(target, 0o600);
      }
      if (hashFileSha256(target) !== observedHash) {
        throw new Error('saban_artifact_store_integrity_failed');
      }

      const rawArtifactId = String(descriptor.artifact_id || observedHash);
      const artifactId = /^[a-zA-Z0-9._:-]{1,128}$/.test(rawArtifactId)
        ? rawArtifactId
        : observedHash;
      const rawMediaType = String(descriptor.media_type || 'application/octet-stream');
      const mediaType = /^[a-zA-Z0-9.+-]+\/[a-zA-Z0-9.+-]+$/.test(rawMediaType)
        ? rawMediaType
        : 'application/octet-stream';
      const portable = {
        schema: 'evercraft.saban.portable-artifact.v1',
        artifact_id: artifactId,
        kind: descriptor.kind || null,
        sha256: observedHash,
        size_bytes: stat.size,
        extension,
        media_type: mediaType,
        portable: true
      };
      manifest.push(portable);
      pathMap.set(sourcePath, portable);
      byId.set(portable.artifact_id, portable);
    }

    if (!leaseArtifactAccess.has(leaseId)) leaseArtifactAccess.set(leaseId, new Map());
    for (const artifact of manifest) {
      leaseArtifactAccess.get(leaseId).set(
        artifact.sha256.replace(/^sha256:/, ''),
        artifact
      );
    }

    clone.result = rewriteArtifactPaths(clone.result, pathMap, byId);
    clone.result.artifacts = manifest;
    return { worker_result: clone, artifacts: manifest };
  };

  const grantWorkerArtifactAccess = (leaseId, workerResult) => {
    const manifest = Array.isArray(workerResult?.result?.artifacts)
      ? workerResult.result.artifacts
      : [];
    if (!manifest.length) return [];
    if (!leaseArtifactAccess.has(leaseId)) leaseArtifactAccess.set(leaseId, new Map());

    for (const artifact of manifest) {
      const stored = artifactStorePath(artifact.sha256, artifact.extension);
      if (!fs.existsSync(stored) || !fs.statSync(stored).isFile()) {
        throw new Error('saban_artifact_missing_for_replay');
      }
      if (hashFileSha256(stored) !== artifact.sha256) {
        throw new Error('saban_artifact_replay_integrity_failed');
      }
      leaseArtifactAccess.get(leaseId).set(
        artifact.sha256.replace(/^sha256:/, ''),
        artifact
      );
    }
    return manifest;
  };

  const stagedBlobFor = (leaseId, digest) =>
    stagedBlobs.get(leaseId)?.get(digest) || null;
  const classroomProbeAdmitted = nodeId === 'evercraft-node002-nextgen' && classroomProbeEnabled === true;
  const classroomProbe = classroomProbeAdmitted ? createClassroomNodeProbeWorker({
    nodeId,stateDir:path.join(allowedRoot,'.evercraft','classroom-probe'),
    port:classroomProbePort,enabled:true,
  }) : null;
  const cemeteryWarehouse=process.env.EVERCRAFT_CEMETERY_WAREHOUSE || '';
  const cemeteryNode=nodeId==='evercraft-node002-nextgen';
  const cemeteryRestore=cemeteryNode && process.env.EVERCRAFT_CEMETERY_RESTORE_ENABLED==='true' ? createCemeterySnapshotReceiver({nodeId,warehouse:cemeteryWarehouse,approvedDigest:process.env.EVERCRAFT_CEMETERY_APPROVED_DIGEST,enabled:true}) : null;
  const cemeteryIngest=cemeteryNode && process.env.EVERCRAFT_CEMETERY_INGEST_ENABLED==='true' && !cemeteryRestore ? createCemeteryNodeWorker({nodeId,warehouse:cemeteryWarehouse,enabled:true}) : null;
  const supported = new Set([
    'systemia.private-core-origin.v1',
    'systemia.core-supervisor.v1',
    'systemia.kaidance-collider.v1',
    'systemia.chum-public-origin.v1',
    'systemia.remote-capacity-broker.v1',
    'systemia.aliev-source-runtime.v1',
    'systemia.forensic-record-runtime.v1',
    'systemia.forensic-record-public-runtime.v1',
    'systemia.rivet-report-runtime.v1',
    'systemia.specialist-handoff-mcp.v1',
    'systemia.fabric-local-mcp.v1',
    'systemia.public-edge.v1',
    'systemia.evercraft-edge-dns.v1',
    'systemia.federated-service-bridge.v1',
    'systemia.evercraft-home.v1',
    'systemia.lineage-remote.v1',
    'systemia.lineage-control-room.v1',
    'systemia.people-layer.v1',
    'saban.logical-agent',
    'saban.multiplier-assignment.v1',
  ]);
  for (const workloadClass of NodeSeedMicroWorkloads) {
    supported.add(workloadClass);
  }
  if (classroomProbeAdmitted) supported.add(CLASSROOM_NODE_WORKLOAD);
  if (cemeteryRestore) supported.add(CEMETERY_RESTORE_WORKLOAD);
  if (cemeteryIngest) supported.add(CEMETERY_WORKLOAD);
  if (browserRuntimeReady) {
    supported.add('systemia.evercraft-web-browser.v1');
  }

  async function stopService(serviceId, reason = 'operator_requested') {
    const entry = services.get(serviceId);
    if (!entry) return null;
    if (!entry.stopPromise) {
      entry.stopPromise = (async () => {
        await entry.service.close();
        services.delete(serviceId);
        return chain.issue('service.stopped', {
          service_id: serviceId,
          lease_id: entry.lease_id,
          workload_class: entry.workload_class,
          reason,
        });
      })();
    }
    try { return await entry.stopPromise; }
    catch (error) { entry.stopPromise = null; throw error; }
  }

  const leaseMonitor = setInterval(() => {
    const now = Date.now();
    for (const [serviceId, entry] of services.entries()) {
      const lease = leases.get(entry.lease_id);
      if (!lease || lease.expires_at < now) {
        stopService(serviceId, 'lease_expired').catch(() => {});
      }
    }
    for (const [leaseId, lease] of leases.entries()) {
      if (lease.expires_at < now) {
        cleanupStagedLease(leaseId);
        leases.delete(leaseId);
      }
    }
  }, 1_000);
  leaseMonitor.unref?.();

  const server = http.createServer(async (req, res) => {
    try {
      if (
        (req.method === 'GET' && req.url === '/v1/operator/status') ||
        (req.method === 'POST' && /^\/v1\/operator\/(?:fs\/(?:list|read|write)|exec)$/.test(String(req.url || '')))
      ) {
        if (!remoteOperator) return send(res, 404, { error: 'remote_operator_not_enabled' });
        if (!allocatorTokenHash || sha(bearer(req)) !== allocatorTokenHash) {
          return send(res, 401, { error: 'remote_operator_auth_required' });
        }
        try {
          if (req.method === 'GET') {
            return send(res, 200, {
              ...remoteOperator.status(),
              network_observation: await remoteOperator.networkStatus(),
            });
          }
          const body = await readJson(req);
          if (req.url === '/v1/operator/fs/list') {
            return send(res, 200, remoteOperator.list(body));
          }
          if (req.url === '/v1/operator/fs/read') {
            return send(res, 200, remoteOperator.read(body));
          }
          if (req.url === '/v1/operator/fs/write') {
            return send(res, 200, remoteOperator.write(body));
          }
          if (req.url === '/v1/operator/exec') {
            const result = await remoteOperator.exec(body);
            return send(res, result.ok ? 200 : 422, result);
          }
        } catch (error) {
          return send(res, 422, { error: error instanceof Error ? error.message : String(error) });
        }
      }

      if (req.method === 'GET' && req.url === '/v1/health') {
        return send(res, 200, {
          ok: true,
          node_id: nodeId,
          runtime: 'Evercraft Compute',
          supported_workloads: [...supported],
          placement_labels: nodePlacementLabels,
          resident_services: services.size,
        });
      }

      if (req.method === 'POST' && req.url === '/v1/field-enrollment-packet') {
        if (allocatorTokenHash) {
          const authorization = String(req.headers.authorization || '');
          const presented = authorization.startsWith('Bearer ') ? authorization.slice(7) : '';
          if (!presented || sha(presented) !== allocatorTokenHash) {
            return send(res, 401, { error: 'allocator_auth_required' });
          }
        } else if (!loopbackHost) {
          return send(res, 401, { error: 'allocator_auth_required' });
        }

        if (!deviceIdentity) {
          return send(res, 422, { error: 'device_identity_unavailable' });
        }

        const fieldFile = path.join(allowedRoot, 'field-evidence-candidate.json');
        const edgeFile = path.join(allowedRoot, 'public-edge-admission-receipt.json');
        if (!fs.existsSync(fieldFile)) {
          return send(res, 404, { error: 'field_evidence_candidate_missing' });
        }
        if (!fs.existsSync(edgeFile)) {
          return send(res, 404, { error: 'public_edge_admission_receipt_missing' });
        }

        let fieldCandidate;
        let edgeAdmission;
        try {
          fieldCandidate = JSON.parse(fs.readFileSync(fieldFile, 'utf8'));
          edgeAdmission = JSON.parse(fs.readFileSync(edgeFile, 'utf8'));
        } catch {
          return send(res, 422, { error: 'field_enrollment_packet_unreadable' });
        }

        const fingerprint = String(deviceIdentity.fingerprint || '');
        const expectedEvidenceDigest = fieldCandidate?.evidence
          ? `sha256:${sha(JSON.stringify(fieldCandidate.evidence))}`
          : '';
        const { receipt_hash: edgeReceiptHash, ...edgeReceiptBody } =
          edgeAdmission && typeof edgeAdmission === 'object'
            ? edgeAdmission
            : {};
        const expectedEdgeReceiptHash =
          edgeAdmission && typeof edgeAdmission === 'object'
            ? `sha256:${sha(JSON.stringify(edgeReceiptBody))}`
            : '';
        const fieldEvidenceIntegrityValid =
          fieldCandidate?.evidence_digest === expectedEvidenceDigest;
        const edgeAdmissionIntegrityValid =
          edgeReceiptHash === expectedEdgeReceiptHash;

        const packetValid = Boolean(
          fieldEvidenceIntegrityValid &&
          edgeAdmissionIntegrityValid &&
          fieldCandidate?.schema === 'evercraft.node001.field-evidence-candidate.v1' &&
          fieldCandidate?.ready_for_yard_enrollment === true &&
          fieldCandidate?.evidence?.node_id === nodeId &&
          fieldCandidate?.evidence?.device_fingerprint === fingerprint &&
          edgeAdmission?.schema === 'evercraft.node001.public-edge-field-candidate.v1' &&
          edgeAdmission?.applied === true &&
          edgeAdmission?.runtime_advertisement_verified === true &&
          edgeAdmission?.ready_for_public_edge_enrollment === true &&
          edgeAdmission?.node_id === nodeId &&
          edgeAdmission?.device_fingerprint === fingerprint &&
          edgeAdmission?.private_key_exposed === false &&
          edgeAdmission?.certificate_bytes_exposed === false &&
          publicEdgeCapability?.ready === true &&
          publicEdgeCapability?.public_https === true &&
          edgeAdmission?.base_domain === publicEdgeCapability?.base_domain &&
          Number(edgeAdmission?.public_port) === Number(publicEdgeCapability?.public_port) &&
          edgeAdmission?.certificate_fingerprint256 ===
            publicEdgeCapability?.certificate_fingerprint256 &&
          nodePlacementLabels.includes('public-edge') &&
          nodePlacementLabels.includes('gateway')
        );
        if (!packetValid) {
          return send(res, 422, { error: 'field_enrollment_packet_not_ready' });
        }

        const packet = {
          schema: 'evercraft.compute.field-enrollment-packet.v1',
          node_id: nodeId,
          device_fingerprint: fingerprint,
          field_candidate: fieldCandidate,
          public_edge_admission: edgeAdmission,
          tls_private_key_included: false,
          tls_certificate_bytes_included: false,
          allocator_authority_included: false,
          generated_at: new Date().toISOString(),
        };
        return send(res, 200, {
          ok: true,
          packet,
          receipt: chain.issue('field-enrollment.packet-issued', {
            device_fingerprint: fingerprint,
            field_evidence_digest: fieldCandidate.evidence_digest || null,
            public_edge_admission_receipt: edgeAdmission.receipt_hash || null,
          }),
        });
      }

      if (req.method === 'GET' && req.url === '/v1/capacity') {
        return send(res, 200, {
          protocol: 'evercraft.capacity.v1',
          node_id: nodeId,
          runtime: 'Evercraft Compute',
          platform: `${process.platform}/${process.arch}`,
          supported_workloads: [...supported],
          placement_labels: nodePlacementLabels,
          failure_domain: String(failureDomain || '') || null,
          zero_cost: zeroCost === true,
          public_ingress: nodePlacementLabels.includes('public-ingress'),
          allocation: 'explicit_lease',
          allocation_auth: allocatorTokenHash ? 'bearer' : 'loopback_only',
          resident_services_supported: true,
          lease_renewal_supported: true,
          device_fingerprint: deviceIdentity?.fingerprint || null,
          attestation_supported: Boolean(deviceIdentity),
          capacity_hint: {
            cpu_units: hardwareCapacity.cpu_units,
            memory_mb: totalMemoryMb,
            storage_gb: freeStorageGb,
            gpu_units: hardwareCapacity.gpu_units,
            gpu_count: hardwareCapacity.gpu_units,
            vram_mb: hardwareCapacity.vram_mb,
            gpu_models: hardwareCapacity.gpu_models,
            hardware_evidence: hardwareCapacity.evidence,
            recommended_concurrency:hardwareSummary.recommended_concurrency.value,
            hardware:hardwareSummary,
            executables: executableCapabilities,
            services: serviceCapabilities
          },
          expires_at: new Date(Date.now() + 60_000).toISOString(),
        });
      }

      if (req.method === 'POST' && req.url === '/v1/attest') {
        if (!deviceIdentity) {
          return send(res, 503, { error: 'device_identity_unavailable' });
        }
        if (allocatorTokenHash) {
          const authorization = String(req.headers.authorization || '');
          const presented = authorization.startsWith('Bearer ') ? authorization.slice(7) : '';
          if (!presented || sha(presented) !== allocatorTokenHash) {
            return send(res, 401, { error: 'allocator_auth_required' });
          }
        }
        const body = await readJson(req);
        const attestation = createNodeAttestation({
          identity: deviceIdentity,
          nonce: body.nonce,
          supportedWorkloads: [...supported],
          placementLabels: nodePlacementLabels,
          processStartedAt,
          bootIdHash: hostBootIdHash,
        });
        return send(res, 200, {
          ok: true,
          attestation,
          receipt: chain.issue('node.attestation.issued', {
            device_fingerprint: deviceIdentity.fingerprint,
            nonce_hash: sha(String(body.nonce || '')),
          }),
        });
      }

      if (req.method === 'POST' && req.url === '/v1/leases') {
        if (allocatorTokenHash) {
          const authorization = String(req.headers.authorization || '');
          const presented = authorization.startsWith('Bearer ') ? authorization.slice(7) : '';
          if (!presented || sha(presented) !== allocatorTokenHash) {
            return send(res, 401, { error: 'allocator_auth_required' });
          }
        }
        const body = await readJson(req);
        const workloadClass = String(body.workload_class || '');
        if (!supported.has(workloadClass)) {
          return send(res, 422, { error: 'unsupported_workload' });
        }
        const ttlMs = boundedLeaseTtl(body.requested_ttl_ms, leaseTtlMs);
        const leaseId = `lease_${randomBytes(8).toString('hex')}`;
        const token = randomBytes(24).toString('hex');
        const expiresAt = Date.now() + ttlMs;
        leases.set(leaseId, {
          token_hash: sha(token),
          workload_class: workloadClass,
          expires_at: expiresAt,
        });
        return send(res, 201, {
          lease_id: leaseId,
          token,
          workload_class: workloadClass,
          expires_at: new Date(expiresAt).toISOString(),
          receipt: chain.issue('capacity.lease.granted', {
            lease_id: leaseId,
            workload_class: workloadClass,
            expires_at: new Date(expiresAt).toISOString(),
          }),
        });
      }

      const renew = req.url?.match(/^\/v1\/leases\/([^/]+)\/renew$/);
      if (req.method === 'POST' && renew) {
        const leaseId = renew[1];
        const body = await readJson(req);
        const lease = leases.get(leaseId);
        if (!lease || lease.token_hash !== sha(body.token || '')) {
          return send(res, 401, { error: 'invalid_lease' });
        }
        const ttlMs = boundedLeaseTtl(body.requested_ttl_ms, leaseTtlMs);
        lease.expires_at = Date.now() + ttlMs;
        return send(res, 200, {
          ok: true,
          lease_id: leaseId,
          expires_at: new Date(lease.expires_at).toISOString(),
          receipt: chain.issue('capacity.lease.renewed', {
            lease_id: leaseId,
            workload_class: lease.workload_class,
            expires_at: new Date(lease.expires_at).toISOString(),
          }),
        });
      }

      const blobUpload = req.url?.match(/^\/v1\/leases\/([^/]+)\/blobs\/([a-f0-9]{64})$/i);
      if (req.method === 'PUT' && blobUpload) {
        const leaseId = blobUpload[1];
        const digest = blobUpload[2].toLowerCase();
        const lease = leases.get(leaseId);
        const authorization = String(req.headers.authorization || '');
        const presented = authorization.startsWith('Bearer ') ? authorization.slice(7) : '';

        if (!lease || !presented || lease.token_hash !== sha(presented)) {
          return send(res, 401, { error: 'invalid_lease' });
        }
        if (lease.expires_at < Date.now()) {
          return send(res, 410, { error: 'expired_lease' });
        }
        if (lease.workload_class !== 'saban.multiplier-assignment.v1') {
          return send(res, 422, { error: 'blob_staging_not_allowed_for_workload' });
        }

        const extension = String(req.headers['x-evercraft-blob-extension'] || '.bin').toLowerCase();
        if (!/^\.[a-z0-9]{1,8}$/.test(extension)) {
          return send(res, 422, { error: 'invalid_blob_extension' });
        }

        const existing = stagedBlobFor(leaseId, digest);
        if (existing) {
          return send(res, 200, {
            ok: true,
            blob_ref: `sha256:${digest}`,
            size_bytes: existing.size_bytes,
            extension: existing.extension,
            deduplicated: true,
            receipt: chain.issue('blob.stage.reused', {
              lease_id: leaseId,
              sha256: `sha256:${digest}`,
              size_bytes: existing.size_bytes
            })
          });
        }

        const dir = stagedLeaseDir(leaseId);
        fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
        const temp = path.join(dir, `.${digest}.${randomBytes(4).toString('hex')}.partial`);
        const target = path.join(dir, `${digest}${extension}`);
        const written = await writeHashedRequest(req, temp, maxStagedBlobBytes);

        if (written.digest !== digest) {
          fs.rmSync(temp, { force: true });
          return send(res, 422, {
            error: 'staged_blob_hash_mismatch',
            expected: `sha256:${digest}`,
            observed: `sha256:${written.digest}`
          });
        }

        fs.renameSync(temp, target);
        if (!stagedBlobs.has(leaseId)) stagedBlobs.set(leaseId, new Map());
        stagedBlobs.get(leaseId).set(digest, {
          path: target,
          size_bytes: written.bytes,
          extension
        });

        return send(res, 201, {
          ok: true,
          blob_ref: `sha256:${digest}`,
          size_bytes: written.bytes,
          extension,
          deduplicated: false,
          receipt: chain.issue('blob.staged', {
            lease_id: leaseId,
            sha256: `sha256:${digest}`,
            size_bytes: written.bytes
          })
        });
      }

      if (req.method === 'POST' && req.url === '/v1/jobs') {
        const body = await readJson(req);
        const lease = leases.get(body.lease_id);
        if (!lease || lease.token_hash !== sha(body.token || '')) {
          return send(res, 401, { error: 'invalid_lease' });
        }
        if (lease.expires_at < Date.now()) {
          return send(res, 410, { error: 'expired_lease' });
        }
        const workloadClass = String(body.workload_class || lease.workload_class || '');
        if (workloadClass !== lease.workload_class || !supported.has(workloadClass)) {
          return send(res, 422, { error: 'workload_not_admitted' });
        }

        if (workloadClass === CEMETERY_RESTORE_WORKLOAD || workloadClass === CEMETERY_WORKLOAD) {
          const worker=workloadClass===CEMETERY_RESTORE_WORKLOAD?cemeteryRestore:cemeteryIngest;
          if(!worker)return send(res,403,{error:'cemetery_workload_disabled'});
          const key=String(body.idempotency_key||body.input?.idempotency_key||'');
          if(body.input?.idempotency_key && body.input.idempotency_key!==key)
            return send(res,422,{error:'cemetery_job_identity_conflict'});
          try{
            const result=await worker.execute({payload:body.input?.payload,idempotencyKey:key});
            return send(res,200,{ok:true,node_id:nodeId,workload_class:workloadClass,
              result,receipt:chain.issue('cemetery.scoped.executed',{
                lease_id:body.lease_id,workload_class:workloadClass,idempotency_key:key,
                result_sha256:sha(JSON.stringify(result)),public_release:false
              })});
          }catch(error){
            const code=String(error?.message||'');
            return send(res,422,{error:/^(cemetery|migration)_[a-z0-9_]+$/.test(code)?code:'cemetery_execution_held'});
          }
        }

        if (workloadClass === CLASSROOM_NODE_WORKLOAD) {
          if (!classroomProbe) return send(res, 403, {error:'classroom_workload_disabled'});
          const idempotencyKey=String(body.idempotency_key||body.input?.idempotency_key||'');
          let worker;
          try {
            worker=await classroomProbe.execute({
              payload:body.input?.payload??null,
              idempotencyKey,
            });
          } catch(error) {
            const code=String(error?.message||'classroom_probe_held');
            return send(res,code==='classroom_idempotency_conflict'?409:422,{
              error:/^classroom_[a-z0-9_]+$/.test(code)?code:'classroom_probe_held'
            });
          }
          return send(res,200,{
            ok:true,node_id:nodeId,workload_class:CLASSROOM_NODE_WORKLOAD,
            result:worker.result,worker_receipt:worker,
            deduplicated:worker.deduplicated===true,
            idempotency_key:idempotencyKey,
            receipt:chain.issue(
              worker.deduplicated===true?'classroom.probe.reused':'classroom.probe.executed',{
                lease_id:body.lease_id,
                workload_class:CLASSROOM_NODE_WORKLOAD,
                idempotency_key:idempotencyKey,
                worker_receipt_hash:worker.receipt_hash,
                student_data_used:false,
                outbound_execution_granted:false,
              }),
          });
        }

        if (NodeSeedMicroWorkloads.includes(workloadClass)) {
          // Only an explicit request for the harmless existing hash workload
          // can obtain a task-bound signature. Reject before any execution.
          const wantsCompletionSignature = Object.hasOwn(body, 'completion_nonce');
          if (wantsCompletionSignature &&
              (workloadClass !== COMPLETION_WORKLOAD ||
               !validCompletionNonce(body.completion_nonce) || !deviceIdentity?.private_key_pem ||
               !deviceIdentity?.public_key_pem)) {
            return send(res, 422, {error:'signed_completion_not_admitted'});
          }
          const idempotencyKey = String(
            body.idempotency_key ||
            body.input?.idempotency_key ||
            ''
          ).trim();
          if (!idempotencyKey) {
            return send(res, 422, { error: 'registered_worker_idempotency_key_required' });
          }
          let worker;
          try {
            worker = runNodeSeedRegisteredWorkload({
              nodeId,
              workloadClass,
              payload: body.input?.payload ?? body.payload ?? null,
              idempotencyKey,
              stateDir: path.join(allowedRoot, '.evercraft', 'registered-worker'),
            });
          } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            if (message === 'nodeseed_registered_worker_idempotency_conflict') {
              return send(res, 409, { error: message });
            }
            return send(res, 422, { error: message });
          }
          const completionResponse = {
            ok: true,
            node_id: nodeId,
            workload_class: workloadClass,
            result: worker.result,
            worker_receipt: worker,
            deduplicated: worker.deduplicated === true,
            idempotency_key: idempotencyKey,
            receipt: chain.issue(
              worker.deduplicated === true
                ? 'registered-workload.reused'
                : 'registered-workload.executed',
              {
                lease_id: body.lease_id,
                workload_class: workloadClass,
                idempotency_key: idempotencyKey,
                worker_receipt_hash: worker.receipt_hash,
              }
            ),
          };
          if (wantsCompletionSignature) {
            completionResponse.completion_signature = signContentHashCompletion({
              identity: deviceIdentity, response: completionResponse, nonce: body.completion_nonce,
            });
          }
          return send(res, 200, completionResponse);
        }

        if (workloadClass === 'saban.logical-agent') {
          const checkpoint = {
            step: Number(body.checkpoint?.step || 0) + 1,
            state: body.checkpoint?.state ?? body.payload ?? null,
            last_node: nodeId,
          };
          const receipt = chain.issue('workload.executed', {
            lease_id: body.lease_id,
            workload_class: body.workload_class,
            agent_id: String(body.agent_id || ''),
          });
          return send(res, 200, {
            ok: true,
            node_id: nodeId,
            checkpoint,
            receipt,
          });
        }

        if (workloadClass === 'saban.multiplier-assignment.v1') {
          const software = String(body.input?.software || '');
          let assignment = body.input?.assignment;
          if (!software || !assignment) {
            return send(res, 422, { error: 'registered_assignment_required' });
          }

          const blobDigestRaw = assignment?.item?.raw?.source?.blob_sha256;
          if (blobDigestRaw) {
            const digest = String(blobDigestRaw).replace(/^sha256:/, '').toLowerCase();
            if (!/^[a-f0-9]{64}$/.test(digest)) {
              return send(res, 422, { error: 'invalid_staged_blob_reference' });
            }
            const staged = stagedBlobFor(body.lease_id, digest);
            if (!staged) {
              return send(res, 422, { error: 'staged_blob_not_found' });
            }
            assignment = structuredClone(assignment);
            assignment.item.raw.source = {
              ...assignment.item.raw.source,
              path: staged.path,
              sha256: `sha256:${digest}`
            };
          }

          const idempotencyKey = sabanAssignmentIdentity(software, assignment);
          const assignmentFingerprint = sabanAssignmentFingerprint(software, assignment);
          const cacheKey = sha(`${software}:${idempotencyKey}`);
          const existing = readSabanIdempotency(cacheKey);

          if (existing && existing.assignment_fingerprint !== assignmentFingerprint) {
            return send(res, 409, {
              error: 'idempotency_key_conflict',
              idempotency_key: idempotencyKey
            });
          }

          const makeReusedResponse = (record, reuseKind) => {
            const artifacts = grantWorkerArtifactAccess(
              body.lease_id,
              record.worker_result
            );
            return {
              ok: true,
              node_id: nodeId,
              workload_class: body.workload_class,
              result: record.worker_result,
              checkpoint: record.checkpoint,
              artifacts,
              deduplicated: true,
              idempotency_key: idempotencyKey,
              receipt: chain.issue('saban.assignment.reused', {
                lease_id: body.lease_id,
                workload_class: body.workload_class,
                software_id: record.worker_result?.software_id || software,
                agent_id: record.worker_result?.agent_id || assignment.agent_id,
                idempotency_key: idempotencyKey,
                reuse_kind: reuseKind,
                portable_artifacts: artifacts.length
              })
            };
          };

          if (existing) {
            return send(res, 200, makeReusedResponse(existing, 'durable_cache'));
          }

          const executeOnce = async () => {
            const workerResult = await runRegisteredAssignment({
              software,
              assignment: { ...assignment, idempotency_key: idempotencyKey },
              rootDir: CODE_ROOT,
              executionContext: {
                media_roots: [stagedLeaseDir(body.lease_id)],
                artifact_root: artifactWorkDir(body.lease_id)
              }
            });
            const registeredArtifacts = registerWorkerArtifacts(
              body.lease_id,
              workerResult
            );
            const portableWorkerResult = registeredArtifacts.worker_result;
            const checkpoint = {
              step: Number(body.checkpoint?.step || 0) + 1,
              state: {
                software_id: portableWorkerResult.software_id,
                agent_id: portableWorkerResult.agent_id,
                idempotency_key: portableWorkerResult.idempotency_key || idempotencyKey,
                work: portableWorkerResult.work,
                result: portableWorkerResult.result,
              },
              last_node: nodeId,
            };
            const record = {
              schema: 'evercraft.saban.idempotency-record.v1',
              created_at: new Date().toISOString(),
              software_id: portableWorkerResult.software_id,
              idempotency_key: idempotencyKey,
              assignment_fingerprint: assignmentFingerprint,
              worker_result: portableWorkerResult,
              checkpoint
            };
            writeSabanIdempotency(cacheKey, record);
            return record;
          };

          let inflight = sabanInflight.get(cacheKey);
          if (inflight && inflight.assignment_fingerprint !== assignmentFingerprint) {
            return send(res, 409, {
              error: 'idempotency_key_conflict',
              idempotency_key: idempotencyKey
            });
          }

          const reusedInflight = Boolean(inflight);
          if (!inflight) {
            inflight = {
              assignment_fingerprint: assignmentFingerprint,
              promise: executeOnce()
            };
            sabanInflight.set(cacheKey, inflight);
          }

          let record;
          try {
            record = await inflight.promise;
          } finally {
            if (!reusedInflight) sabanInflight.delete(cacheKey);
          }

          if (reusedInflight) {
            return send(res, 200, makeReusedResponse(record, 'inflight'));
          }

          const artifacts = grantWorkerArtifactAccess(
            body.lease_id,
            record.worker_result
          );
          return send(res, 200, {
            ok: true,
            node_id: nodeId,
            workload_class: body.workload_class,
            result: record.worker_result,
            checkpoint: record.checkpoint,
            artifacts,
            deduplicated: false,
            idempotency_key: idempotencyKey,
            receipt: chain.issue('saban.assignment.executed', {
              lease_id: body.lease_id,
              workload_class: body.workload_class,
              software_id: record.worker_result.software_id,
              agent_id: record.worker_result.agent_id,
              idempotency_key: idempotencyKey,
              portable_artifacts: artifacts.length,
            })
          });
        }

        if (workloadClass === 'systemia.private-core-origin.v1') {
          const target = path.resolve(String(body.input?.target_path || ''));
          if (!target || !isWithin(allowedRoot, target)) {
            return send(res, 403, { error: 'target_outside_admitted_root' });
          }
          const result = bootstrapPrivateOrigin({
            target,
            allowExisting: Boolean(body.input?.allow_existing),
          });
          const receipt = chain.issue('workload.completed', {
            lease_id: body.lease_id,
            workload_class: body.workload_class,
            result_schema: result.schema,
          });
          return send(res, 200, {
            ok: true,
            node_id: nodeId,
            workload_class: body.workload_class,
            result,
            receipt,
          });
        }

        if (workloadClass === 'systemia.aliev-source-runtime.v1') {
          const stateRoot = path.resolve(String(
            body.input?.state_root || path.join(allowedRoot, '.evercraft', 'aliev-source-runtime')
          ));
          if (!isWithin(allowedRoot, stateRoot)) {
            return send(res, 403, { error: 'aliev_source_state_outside_admitted_root' });
          }
          const runtime = await startAliEvSourceRuntime({
            stateDir: stateRoot,
            host: '127.0.0.1',
            port: Number(body.input?.port || 0),
            systemiaMachineKey: process.env.SYSTEMIA_MACHINE_KEY || '',
            ingestToken: process.env.ALIEV_OWNED_INGEST_TOKEN || '',
          });
          const serviceId = `svc_${randomBytes(8).toString('hex')}`;
          services.set(serviceId, {
            lease_id: body.lease_id,
            workload_class: body.workload_class,
            runtime,
            service: runtime,
          });
          const result = {
            schema: 'evercraft.compute.resident-service.v1',
            service_id: serviceId,
            workload_class: body.workload_class,
            service_url: null,
            local_url: runtime.service_url,
            source_url: runtime.source_url,
            ingest_url: runtime.ingest_url,
            batch_ingest_url: runtime.batch_ingest_url,
            domain_ingest_url: runtime.domain_ingest_url,
            domain_health_url: runtime.domain_health_url,
            health_path: `/v1/services/${serviceId}/health`,
            public_route_required: false,
            private_source_runtime: true,
            instance_id: runtime.instance_id,
          };
          const receipt = chain.issue('service.started', {
            lease_id: body.lease_id,
            service_id: serviceId,
            workload_class: body.workload_class,
            result_schema: result.schema,
            instance_id: runtime.instance_id,
          });
          return send(res, 200, {
            ok: true,
            node_id: nodeId,
            workload_class: body.workload_class,
            result,
            receipt,
          });
        }

        if (workloadClass === 'systemia.forensic-record-runtime.v1') {
          const stateRoot = path.resolve(String(
            body.input?.state_root || path.join(allowedRoot, '.evercraft', 'forensic-record-runtime')
          ));
          if (!isWithin(allowedRoot, stateRoot)) {
            return send(res, 403, { error: 'forensic_record_state_outside_admitted_root' });
          }

          const requirePublicSeed = body.input?.require_public_seed === true;
          const bootstrapPublicSnapshot = body.input?.bootstrap_public_snapshot === true;
          const seedFile = path.join(stateRoot, 'seed-receipt.json');
          let seedReceipt = null;
          let seedState = 'not_required';

          if (fs.existsSync(seedFile)) {
            try {
              seedReceipt = JSON.parse(fs.readFileSync(seedFile, 'utf8'));
            } catch {
              return send(res, 422, { error: 'forensic_record_seed_receipt_invalid' });
            }
            if (
              seedReceipt?.schema !== 'evercraft.forensic-record.owned-seed-receipt.v1' ||
              seedReceipt?.complete !== true ||
              seedReceipt?.base44_runtime_required !== false ||
              seedReceipt?.public_cutover_authorized !== false
            ) {
              return send(res, 422, { error: 'forensic_record_seed_receipt_not_admissible' });
            }
            seedState = 'reused_verified_seed';
          } else if (requirePublicSeed) {
            if (!bootstrapPublicSnapshot) {
              return send(res, 422, { error: 'forensic_record_public_seed_required' });
            }
            if (fs.existsSync(stateRoot) && fs.readdirSync(stateRoot).length > 0) {
              return send(res, 422, { error: 'forensic_record_partial_state_without_seed_receipt' });
            }

            const siteUrl = String(
              body.input?.public_snapshot_site_url || 'https://filescompanion.com/'
            ).trim();
            const apiOrigin = String(
              body.input?.public_snapshot_api_origin || ''
            ).trim();
            let site;
            let api;
            try {
              site = new URL(siteUrl);
              api = new URL(apiOrigin);
            } catch {
              return send(res, 400, { error: 'forensic_record_public_seed_url_invalid' });
            }
            const siteLoopback = ['127.0.0.1','localhost','::1'].includes(site.hostname);
            const apiLoopback = ['127.0.0.1','localhost','::1'].includes(api.hostname);
            if (
              !(
                (site.protocol === 'https:' && site.hostname === 'filescompanion.com') ||
                (site.protocol === 'http:' && siteLoopback)
              )
            ) {
              return send(res, 403, { error: 'forensic_record_public_seed_site_not_allowed' });
            }
            if (
              !(
                (api.protocol === 'http:' && apiLoopback)
              )
            ) {
              return send(res, 403, { error: 'forensic_record_public_seed_api_not_allowed' });
            }

            fs.mkdirSync(allowedRoot, { recursive: true, mode: 0o750 });
            const bootstrapRoot = fs.mkdtempSync(
              path.join(allowedRoot, '.forensic-record-public-bootstrap-')
            );
            try {
              await extractPublicForensicSnapshot({
                siteUrl: site.toString(),
                apiOrigin: api.origin,
                outDir: bootstrapRoot,
              });
              seedReceipt = importPublicForensicSnapshot({
                snapshotDir: bootstrapRoot,
                stateDir: stateRoot,
              });
              seedState = 'bootstrapped_from_public_migration_source';
            } finally {
              fs.rmSync(bootstrapRoot, { recursive: true, force: true });
            }
          }

          if (requirePublicSeed && seedReceipt?.complete !== true) {
            return send(res, 422, { error: 'forensic_record_verified_seed_required' });
          }

          let forensicIngestToken = String(process.env.FORENSIC_RECORD_INGEST_TOKEN || '').trim();
          let ingestAuthority = 'private_environment';
          if (!forensicIngestToken) {
            const privateDir = path.join(stateRoot, '.private');
            const tokenFile = path.join(privateDir, 'ingest-token');
            fs.mkdirSync(privateDir, { recursive: true, mode: 0o700 });
            if (!fs.existsSync(tokenFile)) {
              fs.writeFileSync(tokenFile, randomBytes(32).toString('hex')+'\n', { mode: 0o600 });
            }
            fs.chmodSync(tokenFile, 0o600);
            forensicIngestToken = fs.readFileSync(tokenFile, 'utf8').trim();
            if (Buffer.byteLength(forensicIngestToken, 'utf8') < 32) {
              return send(res, 422, { error: 'forensic_record_generated_ingest_token_invalid' });
            }
            ingestAuthority = 'generated_private_compute_state';
          }

          const runtime = await startForensicRecordRuntime({
            stateDir: stateRoot,
            host: '127.0.0.1',
            port: Number(body.input?.port || 0),
            systemiaMachineKey: process.env.SYSTEMIA_MACHINE_KEY || '',
            ingestToken: forensicIngestToken,
          });
          const serviceId = `svc_${randomBytes(8).toString('hex')}`;
          services.set(serviceId, {
            lease_id: body.lease_id,
            workload_class: body.workload_class,
            runtime,
            service: runtime,
          });
          const result = {
            schema: 'evercraft.compute.resident-service.v1',
            service_id: serviceId,
            workload_class: body.workload_class,
            service_url: null,
            local_url: runtime.service_url,
            health_path: `/v1/services/${serviceId}/health`,
            public_route_required: true,
            private_source_runtime: true,
            seed_required: requirePublicSeed,
            seed_state: seedState,
            seed_source_manifest_sha256: seedReceipt?.source_manifest_sha256 || null,
            seed_finding_rows: Number(seedReceipt?.corpus_health?.finding_rows || 0),
            seed_unique_finding_numbers: Number(seedReceipt?.corpus_health?.unique_finding_numbers || 0),
            seed_duplicate_number_extra_rows: Number(seedReceipt?.corpus_health?.duplicate_number_extra_rows || 0),
            ingest_authority: ingestAuthority,
            ingest_token_exposed: false,
            instance_id: runtime.instance_id,
          };
          const receipt = chain.issue('service.started', {
            lease_id: body.lease_id,
            service_id: serviceId,
            workload_class: body.workload_class,
            result_schema: result.schema,
            instance_id: runtime.instance_id,
            seed_required: requirePublicSeed,
            seed_state: seedState,
            seed_source_manifest_sha256: result.seed_source_manifest_sha256,
            seed_finding_rows: result.seed_finding_rows,
            ingest_authority: ingestAuthority,
            ingest_token_exposed: false,
          });
          return send(res, 200, {
            ok: true,
            node_id: nodeId,
            workload_class: body.workload_class,
            result,
            receipt,
          });
        }

        if (workloadClass === 'systemia.forensic-record-public-runtime.v1') {
          const stateRoot = path.resolve(String(
            body.input?.state_root || path.join(allowedRoot, '.evercraft', 'forensic-record-runtime')
          ));
          if (!isWithin(allowedRoot, stateRoot)) {
            return send(res, 403, { error: 'forensic_record_public_state_outside_admitted_root' });
          }

          let runtime;
          try {
            runtime = await startForensicRecordPublicRuntime({
              stateDir: stateRoot,
              host: '127.0.0.1',
              port: Number(body.input?.port || 0),
              requireSeed: body.input?.require_seed !== false,
              maxRequestsPerMinute: Number(body.input?.max_requests_per_minute || 240),
            });
          } catch (error) {
            return send(res, 422, {
              error: error instanceof Error ? error.message : String(error),
            });
          }

          const serviceId = `svc_${randomBytes(8).toString('hex')}`;
          services.set(serviceId, {
            lease_id: body.lease_id,
            workload_class: body.workload_class,
            runtime,
            service: runtime,
          });
          const result = {
            schema: 'evercraft.compute.resident-service.v1',
            service_id: serviceId,
            workload_class: body.workload_class,
            service_url: null,
            local_url: runtime.service_url,
            health_path: `/v1/services/${serviceId}/health`,
            public_route_required: true,
            public_read_only: true,
            safe_projection: true,
            write_routes_exposed: false,
            instance_id: runtime.instance_id,
          };
          const receipt = chain.issue('service.started', {
            lease_id: body.lease_id,
            service_id: serviceId,
            workload_class: body.workload_class,
            result_schema: result.schema,
            instance_id: runtime.instance_id,
            public_read_only: true,
            write_routes_exposed: false,
          });
          return send(res, 200, {
            ok: true,
            node_id: nodeId,
            workload_class: body.workload_class,
            result,
            receipt,
          });
        }

        if (workloadClass === 'systemia.rivet-report-runtime.v1') {
          const stateRoot = path.resolve(String(
            body.input?.state_root || path.join(allowedRoot, '.evercraft', 'rivet-report-runtime')
          ));
          if (!isWithin(allowedRoot, stateRoot)) {
            return send(res, 403, { error: 'rivet_report_state_outside_admitted_root' });
          }

          const sourceUrl = String(
            body.input?.source_url ||
            process.env.ALIEV_YARD_SOURCE_URL ||
            ''
          ).trim();
          if (!sourceUrl) {
            return send(res, 503, { error: 'aliev_owned_source_url_required' });
          }
          let source;
          try {
            source = new URL(sourceUrl);
          } catch {
            return send(res, 400, { error: 'aliev_owned_source_url_invalid' });
          }
          if (/(^|\\.)base44\\.app$/i.test(source.hostname)) {
            return send(res, 403, { error: 'aliev_owned_source_must_not_use_base44' });
          }
          const loopbackSource = ['127.0.0.1', 'localhost', '::1'].includes(source.hostname);
          if (source.protocol !== 'https:' && !loopbackSource) {
            return send(res, 403, { error: 'aliev_owned_source_must_use_https' });
          }

          const runtime = await startRivetReportRuntime({
            stateDir: stateRoot,
            host: '127.0.0.1',
            port: Number(body.input?.port || 0),
            sourceUrl,
            systemiaMachineKey: process.env.SYSTEMIA_MACHINE_KEY || '',
            teamToken: process.env.RIVET_YARD_TEAM_TOKEN || ''
          });
          const serviceId = `svc_${randomBytes(8).toString('hex')}`;
          services.set(serviceId, {
            lease_id: body.lease_id,
            workload_class: body.workload_class,
            runtime,
            service: runtime,
          });

          const result = {
            schema: 'evercraft.compute.resident-service.v1',
            service_id: serviceId,
            workload_class: body.workload_class,
            service_url: null,
            local_url: runtime.service_url,
            health_path: `/v1/services/${serviceId}/health`,
            public_route_required: true,
            public_health_path: '/health',
            report_path: runtime.report_path,
            progress_path_template: runtime.progress_path_template,
            instance_id: runtime.instance_id,
            authenticated_report_api: true,
          };
          const receipt = chain.issue('service.started', {
            lease_id: body.lease_id,
            service_id: serviceId,
            workload_class: body.workload_class,
            result_schema: result.schema,
            instance_id: runtime.instance_id,
          });
          return send(res, 200, {
            ok: true,
            node_id: nodeId,
            workload_class: body.workload_class,
            result,
            receipt,
          });
        }

        if (workloadClass === 'systemia.people-layer.v1') {
          const stateValue = String(
            body.input?.state_root ||
            process.env.PEOPLE_STATE_DIR ||
            ''
          ).trim();
          if (!stateValue) {
            return send(res, 422, { error: 'people_state_dir_required' });
          }
          const stateRoot = path.resolve(stateValue);
          if (!isWithin(allowedRoot, stateRoot)) {
            return send(res, 403, { error: 'people_state_dir_outside_admitted_root' });
          }

          const tokenFileValue = String(
            body.input?.admin_token_file ||
            process.env.PEOPLE_ADMIN_TOKEN_FILE ||
            ''
          ).trim();
          if (!tokenFileValue) {
            return send(res, 422, { error: 'people_admin_token_file_required' });
          }
          const adminTokenFile = path.resolve(tokenFileValue);
          if (!isWithin(allowedRoot, adminTokenFile)) {
            return send(res, 403, { error: 'people_admin_token_file_outside_admitted_root' });
          }
          if (!fs.existsSync(adminTokenFile) || !fs.statSync(adminTokenFile).isFile()) {
            return send(res, 422, { error: 'people_admin_token_file_missing' });
          }
          if ((fs.statSync(adminTokenFile).mode & 0o077) !== 0) {
            return send(res, 422, { error: 'people_admin_token_file_permissions_too_open' });
          }

          const mailKeysValue = String(
            body.input?.mail_delivery_public_keys_file ||
            process.env.PEOPLE_MAIL_DELIVERY_PUBLIC_KEYS_FILE ||
            ''
          ).trim();
          const mailDeliveryPublicKeysFile = mailKeysValue ? path.resolve(mailKeysValue) : undefined;
          if (mailDeliveryPublicKeysFile) {
            if (!isWithin(allowedRoot, mailDeliveryPublicKeysFile)) {
              return send(res, 403, { error: 'people_mail_public_keys_file_outside_admitted_root' });
            }
            if (!fs.existsSync(mailDeliveryPublicKeysFile) || !fs.statSync(mailDeliveryPublicKeysFile).isFile()) {
              return send(res, 422, { error: 'people_mail_public_keys_file_missing' });
            }
            if ((fs.statSync(mailDeliveryPublicKeysFile).mode & 0o077) !== 0) {
              return send(res, 422, { error: 'people_mail_public_keys_file_permissions_too_open' });
            }
          }

          const runtime = await startPeopleLayerRuntime({
            stateDir: stateRoot,
            adminTokenFile,
            mailDeliveryPublicKeysFile,
            host: '127.0.0.1',
            port: Number(body.input?.port || 0),
          });
          const serviceId = `svc_${randomBytes(8).toString('hex')}`;
          services.set(serviceId, {
            lease_id: body.lease_id,
            workload_class: body.workload_class,
            runtime,
            service: runtime,
          });

          const result = {
            schema: 'evercraft.compute.resident-service.v1',
            service_id: serviceId,
            workload_class: body.workload_class,
            service_url: null,
            local_url: runtime.service_url,
            health_path: `/v1/services/${serviceId}/health`,
            public_route_required: true,
            public_health_path: '/health',
            ui_path: '/people',
            consent_path: '/people/consent',
            verify_email_path: '/people/verify-email',
            authenticated_operator_api: true,
            public_person_token_flows: true,
            base44_runtime_dependency: false,
            instance_id: runtime.instance_id,
          };
          const receipt = chain.issue('service.started', {
            lease_id: body.lease_id,
            service_id: serviceId,
            workload_class: body.workload_class,
            result_schema: result.schema,
          });
          return send(res, 200, {
            ok: true,
            node_id: nodeId,
            workload_class: body.workload_class,
            result,
            receipt,
          });
        }

        if (workloadClass === 'systemia.evercraft-home.v1') {
          const identitySecret = String(process.env.EVERCRAFT_IDENTITY_SECRET || '').trim();
          if (!identitySecret) {
            return send(res, 422, { error: 'evercraft_identity_secret_required' });
          }

          const identityStateValue = String(
            body.input?.identity_state_dir ||
            process.env.EVERCRAFT_IDENTITY_STATE_DIR ||
            ''
          ).trim();
          if (!identityStateValue) {
            return send(res, 422, { error: 'evercraft_identity_state_dir_required' });
          }
          const identityStateRoot = path.resolve(identityStateValue);
          if (!isWithin(allowedRoot, identityStateRoot)) {
            return send(res, 403, { error: 'evercraft_identity_state_outside_admitted_root' });
          }

          const credentialStateValue = String(
            body.input?.provider_credential_state_dir ||
            process.env.EVERCRAFT_CREDENTIAL_STATE_DIR ||
            path.join(identityStateRoot, 'provider-credentials')
          ).trim();
          const credentialStateRoot = path.resolve(credentialStateValue);
          if (!isWithin(allowedRoot, credentialStateRoot)) {
            return send(res, 403, { error: 'evercraft_provider_credential_state_outside_admitted_root' });
          }

          const passportStateRoot = path.resolve(String(
            body.input?.passport_state_dir ||
            process.env.EVERCRAFT_PASSPORT_STATE_DIR ||
            ''
          ));
          if (!String(body.input?.passport_state_dir || process.env.EVERCRAFT_PASSPORT_STATE_DIR || '').trim()) {
            return send(res, 422, { error: 'evercraft_passport_state_dir_required' });
          }
          if (!isWithin(allowedRoot, passportStateRoot)) {
            return send(res, 403, { error: 'evercraft_passport_state_outside_admitted_root' });
          }

          const yardStateValue = String(
            body.input?.yard_state_dir ||
            process.env.EVERCRAFT_YARD_STATE_DIR ||
            ''
          ).trim();
          const yardStateRoot = yardStateValue ? path.resolve(yardStateValue) : '';
          if (yardStateRoot && !isWithin(allowedRoot, yardStateRoot)) {
            return send(res, 403, { error: 'evercraft_yard_state_outside_admitted_root' });
          }

          const ravenWorkTokenValue = String(
            body.input?.raven_work_token_file || ''
          ).trim();
          const ravenWorkTokenFile = ravenWorkTokenValue
            ? path.resolve(ravenWorkTokenValue)
            : '';
          if (ravenWorkTokenFile) {
            if (!isWithin(allowedRoot, ravenWorkTokenFile)) {
              return send(res, 403, { error: 'evercraft_raven_token_file_outside_admitted_root' });
            }
            if (!fs.existsSync(ravenWorkTokenFile) || !fs.statSync(ravenWorkTokenFile).isFile()) {
              return send(res, 422, { error: 'evercraft_raven_token_file_missing' });
            }
            if ((fs.statSync(ravenWorkTokenFile).mode & 0o077) !== 0) {
              return send(res, 422, { error: 'evercraft_raven_token_file_permissions_too_open' });
            }
          }

          const ravenWorkUrlValue = String(
            body.input?.raven_work_url ||
            (ravenWorkTokenFile ? 'http://127.0.0.1:4321' : '')
          ).trim();
          if (ravenWorkUrlValue) {
            if (!ravenWorkTokenFile) {
              return send(res, 422, { error: 'evercraft_raven_work_url_requires_token_file' });
            }
            let ravenWorkUrl;
            try {
              ravenWorkUrl = new URL(ravenWorkUrlValue);
            } catch {
              return send(res, 422, { error: 'evercraft_raven_work_url_invalid' });
            }
            if (
              ravenWorkUrl.protocol !== 'http:' ||
              !['127.0.0.1', 'localhost', '::1'].includes(ravenWorkUrl.hostname)
            ) {
              return send(res, 403, { error: 'evercraft_raven_work_url_must_be_loopback_http' });
            }
          }

          const ravenReceiptDir = ravenWorkTokenFile
            ? path.join(identityStateRoot, 'raven-execution-receipts')
            : '';

          const runtime = await startEvercraftHomeServer({
            host: '127.0.0.1',
            port: Number(body.input?.port || 0),
            authMode: 'passport',
            identitySecret,
            passportStateDir: passportStateRoot,
            identityStateDir: identityStateRoot,
            credentialStateDir: credentialStateRoot,
            yardStateDir: yardStateRoot,
            serviceOrigins: {
              ...process.env,
              ...(ravenWorkTokenFile ? {
                RAVEN_NEXUS_WORK_URL: ravenWorkUrlValue,
                RAVEN_NEXUS_WORK_TOKEN_FILE: ravenWorkTokenFile,
                EVERCRAFT_RAVEN_RECEIPT_DIR: ravenReceiptDir,
              } : {}),
            },
          });

          const serviceId = `svc_${randomBytes(8).toString('hex')}`;
          services.set(serviceId, {
            lease_id: body.lease_id,
            workload_class: body.workload_class,
            runtime,
            service: runtime,
          });

          const result = {
            schema: 'evercraft.compute.resident-service.v1',
            service_id: serviceId,
            workload_class: body.workload_class,
            service_url: null,
            local_url: runtime.url,
            health_path: `/v1/services/${serviceId}/health`,
            public_route_required: true,
            public_health_path: '/api/health',
            instance_id: runtime.instanceId,
            auth_mode: runtime.authMode,
            private_origin_only: true,
            provider_independent_boot: true,
            raven_readonly_execution_configured: Boolean(ravenWorkTokenFile),
            raven_work_authority_exposed: false,
          };
          const receipt = chain.issue('service.started', {
            lease_id: body.lease_id,
            service_id: serviceId,
            workload_class: body.workload_class,
            result_schema: result.schema,
            instance_id: runtime.instanceId,
          });
          return send(res, 200, {
            ok: true,
            node_id: nodeId,
            workload_class: body.workload_class,
            result,
            receipt,
          });
        }

        if (workloadClass === 'systemia.federated-service-bridge.v1') {
          const relayUrl = String(body.input?.relay_url || '').trim();
          const relayToken = String(body.input?.relay_token || '');
          if (!relayUrl || !relayToken) {
            return send(res, 422, { error: 'federated_service_relay_authority_required' });
          }
          const runtime = await startFederatedServiceBridge({
            relayUrl,
            relayToken,
            host:'127.0.0.1',
            port:Number(body.input?.port || 0),
            maxBodyBytes:Number(body.input?.max_body_bytes || 8 * 1024 * 1024),
          });
          const serviceId = `svc_${randomBytes(8).toString('hex')}`;
          services.set(serviceId, {
            lease_id: body.lease_id,
            workload_class: body.workload_class,
            runtime,
            service: runtime,
          });
          const result = {
            schema:'evercraft.compute.resident-service.v1',
            service_id:serviceId,
            workload_class:body.workload_class,
            service_url:null,
            local_url:runtime.url,
            health_path:`/v1/services/${serviceId}/health`,
            public_route_required:false,
            instance_id:runtime.instanceId,
            loopback_only:true,
            remote_transport:'evercraft.outbound-capacity.v1',
            relay_authority_exposed:false,
            relay_authority_persisted:false,
          };
          const receipt = chain.issue('service.started', {
            lease_id:body.lease_id,
            service_id:serviceId,
            workload_class:body.workload_class,
            result_schema:result.schema,
            instance_id:runtime.instanceId,
          });
          return send(res,200,{
            ok:true,
            node_id:nodeId,
            workload_class:body.workload_class,
            result,
            receipt,
          });
        }

        if (workloadClass === 'systemia.evercraft-edge-dns.v1') {
          const rawSnapshot = String(body.input?.snapshot_path || '').trim();
          if (!rawSnapshot) {
            return send(res, 422, { error: 'edge_dns_snapshot_path_required' });
          }
          const snapshotPath = path.resolve(rawSnapshot);
          if (!isWithin(allowedRoot, snapshotPath)) {
            return send(res, 403, { error: 'edge_dns_snapshot_outside_admitted_root' });
          }
          if (!fs.existsSync(snapshotPath) || !fs.statSync(snapshotPath).isFile()) {
            return send(res, 404, { error: 'edge_dns_snapshot_missing' });
          }

          const rawQueryReceiptPath = String(body.input?.query_receipt_path || '').trim();
          const queryReceiptPath = rawQueryReceiptPath ? path.resolve(rawQueryReceiptPath) : '';
          if (queryReceiptPath && !isWithin(allowedRoot, queryReceiptPath)) {
            return send(res, 403, { error: 'edge_dns_query_receipt_outside_admitted_root' });
          }

          const dnsHost = String(body.input?.dns_host || '127.0.0.1');
          const loopbackDns =
            dnsHost === '127.0.0.1' ||
            dnsHost === '::1' ||
            dnsHost === 'localhost';
          if (!loopbackDns && body.input?.allow_public_bind !== true) {
            return send(res, 403, { error: 'edge_dns_public_bind_requires_explicit_authority' });
          }

          const runtime = await startEvercraftEdgeDnsRuntime({
            snapshotPath,
            dnsHost,
            dnsPort: Number(body.input?.dns_port || 1053),
            healthHost: '127.0.0.1',
            healthPort: Number(body.input?.health_port || 0),
            queryReceiptPath,
            receiptQname: String(body.input?.receipt_qname || ''),
          });
          const serviceId = `svc_${randomBytes(8).toString('hex')}`;
          services.set(serviceId, {
            lease_id: body.lease_id,
            workload_class: body.workload_class,
            runtime,
            service: runtime,
          });
          const result = {
            schema: 'evercraft.compute.resident-service.v1',
            service_id: serviceId,
            workload_class: body.workload_class,
            service_url: null,
            local_url: runtime.healthUrl.replace(/\/health$/, ''),
            health_path: `/v1/services/${serviceId}/health`,
            public_route_required: false,
            authoritative_dns: true,
            recursive_dns: false,
            dns_host: dnsHost,
            dns_port: Number(body.input?.dns_port || 1053),
            snapshot_sha256: runtime.initialSnapshotHash,
            instance_id: runtime.instanceId,
          };
          const receipt = chain.issue('service.started', {
            lease_id: body.lease_id,
            service_id: serviceId,
            workload_class: body.workload_class,
            result_schema: result.schema,
            instance_id: runtime.instanceId,
            snapshot_sha256: runtime.initialSnapshotHash,
          });
          return send(res, 200, {
            ok: true,
            node_id: nodeId,
            workload_class: body.workload_class,
            result,
            receipt,
          });
        }

        if (workloadClass === 'systemia.public-edge.v1') {
          const controlHost = String(body.input?.control_host || '127.0.0.1');
          const mode = String(body.input?.mode || 'proof_loopback');
          const runtime = await startPublicEdgeRuntime({
            controlHost,
            controlPort: Number(body.input?.control_port || 0),
            controlToken: String(body.input?.control_token || process.env.EVERCRAFT_PUBLIC_EDGE_CONTROL_TOKEN || ''),
            mode,
            publicHost: String(body.input?.public_host || '0.0.0.0'),
            publicPort: Number(body.input?.public_port || process.env.EVERCRAFT_PUBLIC_EDGE_PORT || 443),
            baseDomain: String(body.input?.base_domain || process.env.EVERCRAFT_PUBLIC_EDGE_BASE_DOMAIN || ''),
            tlsKeyPath: String(body.input?.tls_key_path || process.env.EVERCRAFT_PUBLIC_EDGE_TLS_KEY_PATH || ''),
            tlsCertPath: String(body.input?.tls_cert_path || process.env.EVERCRAFT_PUBLIC_EDGE_TLS_CERT_PATH || ''),
            allowPrivateUpstream: body.input?.allow_private_upstream === true,
            defaultLeaseTtlMs: Number(body.input?.default_lease_ttl_ms || 3600000),
          });
          const runtimeHealth = runtime.health();
          if (mode === 'wildcard_https') {
            const admitted =
              publicEdgeCapability?.ready === true &&
              publicEdgeCapability?.public_https === true &&
              runtimeHealth.public_https === true &&
              runtimeHealth.base_domain === publicEdgeCapability.base_domain &&
              Number(runtimeHealth.public_listen_port) === Number(publicEdgeCapability.public_port) &&
              runtimeHealth.tls_admission?.certificate_fingerprint256 ===
                publicEdgeCapability.certificate_fingerprint256;
            if (!admitted) {
              await runtime.close();
              return send(res, 422, { error: 'public_edge_runtime_admission_drift' });
            }
          }

          const serviceId = `svc_${randomBytes(8).toString('hex')}`;
          services.set(serviceId, {
            lease_id: body.lease_id,
            workload_class: body.workload_class,
            runtime,
            service: runtime,
          });
          const result = {
            schema: 'evercraft.compute.resident-service.v1',
            service_id: serviceId,
            workload_class: body.workload_class,
            service_url: null,
            local_url: runtime.controlUrl,
            admitted_edge_certificate_fingerprint256:
              mode === 'wildcard_https'
                ? runtimeHealth.tls_admission?.certificate_fingerprint256 || null
                : null,
            health_path: `/v1/services/${serviceId}/health`,
            public_route_provider: true,
            route_protocol: 'evercraft.public-route.v1',
            mode,
            instance_id: runtime.instanceId,
          };
          const receipt = chain.issue('service.started', {
            lease_id: body.lease_id,
            service_id: serviceId,
            workload_class: body.workload_class,
            result_schema: result.schema,
            instance_id: runtime.instanceId,
          });
          return send(res, 200, {
            ok: true,
            node_id: nodeId,
            workload_class: body.workload_class,
            result,
            receipt,
          });
        }

        if (workloadClass === 'systemia.fabric-local-mcp.v1') {
          if (!deviceIdentity) {
            return send(res, 422, { error: 'fabric_local_device_identity_required' });
          }
          const stillAdmitted=()=>!closing&&!releasingBrowserLeases.has(body.lease_id)&&leases.get(body.lease_id)===lease&&lease.expires_at>=Date.now();
          if(!stillAdmitted())return send(res,410,{error:'fabric_start_admission_ended'});
          const startup=(async()=>{
          const residentCredentials = typeof residentFabricCredentialProvider === 'function'
            ? residentFabricCredentialProvider(body.input)
            : null;
          const runtime = await startFabricLocalRuntime({
            host: '127.0.0.1',
            port: Number(body.input?.port || 0),
            catalog: Array.isArray(body.input?.fabric_catalog)
              ? body.input.fabric_catalog
              : null,
            challengeToken: residentCredentials?.challengeToken ?? String(body.input?.openai_challenge_token || ''),
            visualIngestToken: residentCredentials?.visualIngestToken ?? '',
            // Bound by the local Compute startup, not allocator request release_ref.
            residentSourceReleaseRef,
            // Only trusted local startup policy, never body.input.
            commercialIntakeMode: residentCommercialIntakeMode,
            faieWriterMode: residentFaieWriterMode,
            visualWriterMode: (residentVisualWriterMode==='trusted_write'&&Number(body.input?.port||0)!==residentVisualWritePort)||(residentVisualWriterMode==='signed_presented'&&Number(body.input?.port||0)!==residentVisualPresentedPort)?'standby':residentVisualWriterMode,
            visualPresentedDeliveryTrust,
            visualWriteTrust,
            visualWriterLockOptions:visualWriteLockOptions,
            visualStateDir: residentVisualStateDir,
            visualOrigin: residentVisualOrigin,
            visualExpectedFingerprint: residentVisualExpectedFingerprint,
            nodeAttestationProvider: async (nonce) => createNodeAttestation({
              identity: deviceIdentity,
              nonce,
              supportedWorkloads: [...supported],
              placementLabels: nodePlacementLabels,
              processStartedAt,
              bootIdHash: hostBootIdHash,
            }),
          });
          if(!stillAdmitted()){await runtime.close();return send(res,410,{error:'fabric_start_admission_ended'});}
          const serviceId = `svc_${randomBytes(8).toString('hex')}`;
          services.set(serviceId, {
            lease_id: body.lease_id,
            workload_class: body.workload_class,
            runtime,
            service: runtime,
          });
          const result = {
            schema: 'evercraft.compute.resident-service.v1',
            service_id: serviceId,
            workload_class: body.workload_class,
            service_url: null,
            local_url: runtime.url,
            health_path: `/v1/services/${serviceId}/health`,
            public_route_required: true,
            public_health_path: '/health',
            instance_id: runtime.instanceId,
            outbound_service_relay_supported: true,
            operator_edge_attestation_supported: true,
            allocator_authority_exposed: false,
          };
          const receipt = chain.issue('service.started', {
            lease_id: body.lease_id,
            service_id: serviceId,
            workload_class: body.workload_class,
            result_schema: result.schema,
            instance_id: runtime.instanceId,
          });
          return send(res, 200, {
            ok: true,
            node_id: nodeId,
            workload_class: body.workload_class,
            result,
            receipt,
          });
          })();
          pendingFabricStarts.add(startup);
          try{return await startup;}finally{pendingFabricStarts.delete(startup);}
        }

        if (workloadClass === 'systemia.specialist-handoff-mcp.v1') {
          const serviceHost = String(body.input?.host || '127.0.0.1');
          const loopbackService =
            serviceHost === '127.0.0.1' ||
            serviceHost === '::1' ||
            serviceHost === 'localhost';
          if (!loopbackService && body.input?.allow_public_bind !== true) {
            return send(res, 403, { error: 'explicit_public_bind_authority_required' });
          }

          const runtime = await startSpecialistHandoffRuntime({
            host: serviceHost,
            port: Number(body.input?.port || 0),
            gatewayUrl: String(
              body.input?.gateway_url ||
              process.env.EVERCRAFT_MACHINE_COMMERCE_GATEWAY_URL ||
              ''
            ),
            fabricCatalog: Array.isArray(body.input?.fabric_catalog)
              ? body.input.fabric_catalog
              : null,
            fabricMcpPath: String(body.input?.fabric_mcp_path || '/mcp'),
            openAiChallengeToken: String(body.input?.openai_challenge_token || ''),
          });
          const serviceId = `svc_${randomBytes(8).toString('hex')}`;
          services.set(serviceId, {
            lease_id: body.lease_id,
            workload_class: body.workload_class,
            runtime,
            service: runtime,
          });

          const result = {
            schema: 'evercraft.compute.resident-service.v1',
            service_id: serviceId,
            workload_class: body.workload_class,
            service_url: null,
            local_url: runtime.url,
            health_path: `/v1/services/${serviceId}/health`,
            public_route_required: true,
            public_health_path: '/health',
            instance_id: runtime.instanceId,
            specialist_paths: [
              String(body.input?.fabric_mcp_path || '/mcp'),
              '/mcp/ibmi-rescue',
              '/mcp/foundry-app-escape',
              '/mcp/site-survive',
              '/mcp/systemia-remote-ops',
            ],
            openai_challenge_path: '/.well-known/openai-apps-challenge',
            openai_challenge_configured: Boolean(String(body.input?.openai_challenge_token || '').trim()),
            read_only_specialist_handoff: true,
          };
          const receipt = chain.issue('service.started', {
            lease_id: body.lease_id,
            service_id: serviceId,
            workload_class: body.workload_class,
            result_schema: result.schema,
            instance_id: runtime.instanceId,
          });
          return send(res, 200, {
            ok: true,
            node_id: nodeId,
            workload_class: body.workload_class,
            result,
            receipt,
          });
        }

        if (workloadClass === 'systemia.evercraft-web-browser.v1') {
          if (!browserRuntimeReady) {
            return send(res, 503, { error: 'browser_runtime_unavailable' });
          }

          const stillAdmitted = () => !closing &&
            !releasingBrowserLeases.has(body.lease_id) &&
            leases.get(body.lease_id) === lease && lease.expires_at >= Date.now();
          if (!stillAdmitted()) return send(res, 410, {error:'browser_start_admission_ended'});

          // Track the whole asynchronous start, including registration or
          // cleanup, before yielding to shutdown.
          const startup = (async () => {
          const factory = typeof browserRuntimeFactory === 'function'
            ? browserRuntimeFactory
            : startBrowserContainer;
          const runtime = await factory({
            sourceDir: browserWorkerSourceDir,
            maxConcurrency: Number(body.input?.max_concurrency || 2),
            imageTag: String(body.input?.image_tag || ''),
          });
          const serviceId = `svc_${randomBytes(8).toString('hex')}`;
          const authHandoffSupported = typeof runtime.createAuthSession === 'function';
          const delegatedDraftAutomationSupported =
            typeof runtime.delegatedSnapshot === 'function' &&
            typeof runtime.delegatedAction === 'function';
          services.set(serviceId, {
            lease_id: body.lease_id,
            workload_class: body.workload_class,
            runtime,
            service: runtime,
          });

          // The lease or node may have ended while the factory awaited a
          // real listener. Keep ownership in services until close succeeds.
          if (!stillAdmitted()) {
            await stopService(serviceId, 'browser_start_admission_ended');
            return send(res, 410, {error:'browser_start_admission_ended'});
          }

          const result = {
            schema: 'evercraft.compute.resident-service.v1',
            service_id: serviceId,
            workload_class: body.workload_class,
            service_url: null,
            local_url: runtime.localPublicUrl || null,
            health_path: `/v1/services/${serviceId}/health`,
            invoke_path: `/v1/services/${serviceId}/browser`,
            auth_handoff_create_path: authHandoffSupported ? `/v1/services/${serviceId}/browser/auth-session` : null,
            delegated_snapshot_path: delegatedDraftAutomationSupported ? `/v1/services/${serviceId}/browser/delegated/snapshot` : null,
            delegated_action_path: delegatedDraftAutomationSupported ? `/v1/services/${serviceId}/browser/delegated/action` : null,
            public_render_path: '/v1/browser/render',
            public_handoff_path_template: authHandoffSupported ? '/handoff/{session_id}' : null,
            public_health_path: '/health',
            instance_id: runtime.instanceId || null,
            mode: authHandoffSupported ? 'public_read_only_plus_human_handoff' : 'public_read_only',
            auth_handoff_supported: authHandoffSupported,
            delegated_draft_automation_supported: delegatedDraftAutomationSupported,
            delegated_final_submission_authority: false,
            delegated_payment_authority: false,
            delegated_new_terms_authority: false,
            browser_engine: 'playwright-chromium',
            private_worker_endpoint_exposed: false,
          };
          const receipt = chain.issue('service.started', {
            lease_id: body.lease_id,
            service_id: serviceId,
            workload_class: body.workload_class,
            result_schema: result.schema,
            instance_id: result.instance_id,
          });
          return send(res, 200, {
            ok: true,
            node_id: nodeId,
            workload_class: body.workload_class,
            result,
            receipt,
          });
          })();
          pendingBrowserStarts.add(startup);
          try { return await startup; }
          finally { pendingBrowserStarts.delete(startup); }
        }

        if (workloadClass === 'systemia.chum-public-origin.v1') {
          const defaultPublicRoot = path.join(CODE_ROOT, 'public');
          const requestedPublicRoot = body.input?.public_root
            ? path.resolve(String(body.input.public_root))
            : defaultPublicRoot;
          const admittedPublicRoot =
            isWithin(allowedRoot, requestedPublicRoot) ||
            isWithin(defaultPublicRoot, requestedPublicRoot);

          if (!admittedPublicRoot) {
            return send(res, 403, { error: 'chum_public_root_outside_admitted_roots' });
          }

          const serviceHost = String(body.input?.host || '127.0.0.1');
          const loopbackService =
            serviceHost === '127.0.0.1' ||
            serviceHost === '::1' ||
            serviceHost === 'localhost';
          if (!loopbackService && body.input?.allow_public_bind !== true) {
            return send(res, 403, { error: 'explicit_public_bind_authority_required' });
          }

          const runtime = await startChumPublicOrigin({
            publicRoot: requestedPublicRoot,
            host: serviceHost,
            port: Number(body.input?.port || 0),
            publicOrigin: String(body.input?.public_origin || ''),
            productDomain: String(body.input?.product_domain || 'evercraft.app'),
          });
          const serviceId = `svc_${randomBytes(8).toString('hex')}`;
          services.set(serviceId, {
            lease_id: body.lease_id,
            workload_class: body.workload_class,
            runtime,
            service: runtime,
          });

          const result = {
            schema: 'evercraft.compute.resident-service.v1',
            service_id: serviceId,
            workload_class: body.workload_class,
            service_url: null,
            local_url: runtime.url,
            health_path: `/v1/services/${serviceId}/health`,
            public_origin_candidate: runtime.publicOrigin || null,
            product_domain: runtime.productDomain,
            instance_id: runtime.instanceId,
            read_only_public_origin: true,
          };
          const receipt = chain.issue('service.started', {
            lease_id: body.lease_id,
            service_id: serviceId,
            workload_class: body.workload_class,
            result_schema: result.schema,
            instance_id: runtime.instanceId,
          });
          return send(res, 200, {
            ok: true,
            node_id: nodeId,
            workload_class: body.workload_class,
            result,
            receipt,
          });
        }

        if (workloadClass === 'systemia.remote-capacity-broker.v1') {
          const stateRoot = path.resolve(String(body.input?.state_root || ''));
          if (!stateRoot || !isWithin(allowedRoot, stateRoot)) {
            return send(res, 403, { error: 'remote_broker_state_outside_admitted_root' });
          }

          const authorizedDevices =
            body.input?.authorized_devices &&
            typeof body.input.authorized_devices === 'object' &&
            !Array.isArray(body.input.authorized_devices)
              ? body.input.authorized_devices
              : {};
          const entries = Object.entries(authorizedDevices);
          for (const [fingerprint, expectedNode] of entries) {
            if (!/^sha256:[a-f0-9]{64}$/i.test(String(fingerprint))) {
              return send(res, 422, { error: 'remote_broker_device_fingerprint_invalid' });
            }
            if (
              String(expectedNode) !== '*' &&
              !/^[a-zA-Z0-9._-]{1,128}$/.test(String(expectedNode))
            ) {
              return send(res, 422, { error: 'remote_broker_node_id_invalid' });
            }
          }

          const broker = await startOutboundCapacityBroker({
            host: '127.0.0.1',
            port: Number(body.input?.port || 0),
            stateDir: stateRoot,
            authorizedDevices,
            challengeTtlMs: Number(body.input?.challenge_ttl_ms || 60_000),
            sessionTtlMs: Number(body.input?.session_ttl_ms || 30 * 60_000),
            commandTimeoutMs: Number(body.input?.command_timeout_ms || 15_000),
            pollWaitMs: Number(body.input?.poll_wait_ms || 5_000),
            capacityFreshMs: Number(body.input?.capacity_fresh_ms || 15_000),
          });
          const serviceId = `svc_${randomBytes(8).toString('hex')}`;
          services.set(serviceId, {
            lease_id: body.lease_id,
            workload_class: body.workload_class,
            runtime: broker,
            service: broker,
          });

          const result = {
            schema: 'evercraft.compute.resident-service.v1',
            service_id: serviceId,
            workload_class: body.workload_class,
            service_url: null,
            local_url: broker.endpoint,
            health_path: `/v1/services/${serviceId}/health`,
            public_route_required: true,
            public_health_path: '/v1/remote/health',
            instance_id: broker.instance_id,
            secure_envelope_schema: 'evercraft.secure-envelope.v1',
          };
          const receipt = chain.issue('service.started', {
            lease_id: body.lease_id,
            service_id: serviceId,
            workload_class: body.workload_class,
            result_schema: result.schema,
            instance_id: broker.instance_id,
          });
          return send(res, 200, {
            ok: true,
            node_id: nodeId,
            workload_class: body.workload_class,
            result,
            receipt,
          });
        }

        if (workloadClass === 'systemia.core-supervisor.v1') {
          const stateRoot = path.resolve(String(body.input?.state_root || ''));
          const yardStateDir = path.resolve(String(body.input?.yard_state_dir || ''));
          const kaidanceDeploymentId = String(body.input?.kaidance_deployment_id || '').trim();
          const releaseRef = String(body.release_ref || '').trim();

          if (!stateRoot || !yardStateDir || !kaidanceDeploymentId) {
            return send(res, 422, { error: 'core_supervisor_runtime_bindings_required' });
          }
          if (!isWithin(allowedRoot, stateRoot) || !isWithin(allowedRoot, yardStateDir)) {
            return send(res, 403, { error: 'core_supervisor_path_outside_admitted_root' });
          }
          if (!/^[a-f0-9]{40}$/i.test(releaseRef)) {
            return send(res, 422, { error: 'core_supervisor_immutable_release_ref_required' });
          }

          const workspaceRoot = path.join(stateRoot, 'workspace');
          const companyHeartbeat = planOwnedCompanyHeartbeat({
            enabled: body.input?.company_heartbeat_enabled === true,
            workspaceRoot,
          });
          const legacyOut = path.join(workspaceRoot, 'legacy-rescue-watch');
          const portfolioSentinelOut = path.join(workspaceRoot, 'portfolio-sentinel');
          const node001Field = path.join(workspaceRoot, 'node001-field', 'evernode-one');
          const node001Status = path.join(workspaceRoot, 'node001-field', 'evernode-one-status');
          const remoteDeviceTrustWatchOut = path.join(
            workspaceRoot,
            'remote-device-trust-watch'
          );
          const competitionCapacityOut = path.join(
            workspaceRoot,
            'competition-capacity'
          );
          const publicEdgeOut = path.join(
            workspaceRoot,
            'public-edge-activation-watch'
          );
          const publicEdgeState = path.join(publicEdgeOut, 'runtime');
          const publisherLedger = path.join(workspaceRoot, 'mission-publisher', 'ledger.json');
          const missionSourcesConfig = path.join(workspaceRoot, 'mission-sources.json');
          fs.mkdirSync(workspaceRoot, { recursive: true, mode: 0o750 });
          if (companyHeartbeat.enabled) {
            // Owned source-receipt directory, never a public mission vault.
            const outputDir=companyHeartbeat.out_dir;
            fs.mkdirSync(outputDir,{recursive:true,mode:0o700});
            const directory=fs.lstatSync(outputDir);
            if(!directory.isDirectory()||directory.isSymbolicLink()||(directory.mode&0o077))
              return send(res,422,{error:'company_heartbeat_private_directory_required'});
          }
          atomicJson(missionSourcesConfig, {
            schema: 'evercraft.kaidance.mission-fabric-config.v1',
            sources: [
              {
                source_key: 'legacy-rescue-opportunity-watch',
                path: 'legacy-rescue-watch/mission-snapshot.json',
                required: false,
                stale_after_seconds: 900,
              },
              {
                source_key: 'evercraft-social-continuity-watch',
                path: 'clip-social-continuity/mission-snapshot.json',
                required: false,
                stale_after_seconds: 900,
              },
              {
                source_key: 'work-saban-clip-delivery-watch',
                path: 'work-saban-clip-delivery-watch/mission-snapshot.json',
                required: false,
                stale_after_seconds: 900,
              },
              {
                source_key: 'portfolio-sentinel',
                path: 'portfolio-sentinel/mission-snapshot.json',
                required: false,
                stale_after_seconds: 900,
              },
              {
                source_key: 'node001-evernode-one-field-certification',
                path: 'node001-field/evernode-one-status/mission-snapshot.json',
                required: true,
                stale_after_seconds: 900,
              },
              {
                source_key: 'remote-device-trust-watch',
                path: 'remote-device-trust-watch/mission-snapshot.json',
                required: true,
                stale_after_seconds: 900,
              },
              {
                source_key: 'competition-saban-capacity',
                path: 'competition-capacity/mission-snapshot.json',
                required: false,
                stale_after_seconds: 900,
              },
              {
                source_key: 'evercraft-public-specialist-edge',
                path: 'public-edge-activation-watch/field-mission-snapshot.json',
                required: false,
                stale_after_seconds: 900,
              },
              ...companyHeartbeat.mission_sources,
            ],
          });

          const ravenInference = normalizeRavenInferenceConfig(body.input || {});
          const ravenPrivateStateRoot = path.join(stateRoot, 'raven-private');
          const ravenPrivateBindingsRoot = path.join(stateRoot, '.private-bindings', 'raven');
          let ravenControlTokenFile = '';
          let ravenInferenceGatewayTokenFile = '';
          if (ravenInference.configured) {
            ravenControlTokenFile = loadOrCreatePrivateToken(
              path.join(ravenPrivateBindingsRoot, 'control-token')
            );
            ravenInferenceGatewayTokenFile = loadOrCreatePrivateToken(
              path.join(ravenPrivateBindingsRoot, 'inference-gateway-token')
            );
          }

          const providerCredentialStateValue = String(
            body.input?.provider_credential_state_dir ||
            process.env.EVERCRAFT_CREDENTIAL_STATE_DIR ||
            (process.env.EVERCRAFT_IDENTITY_STATE_DIR
              ? path.join(process.env.EVERCRAFT_IDENTITY_STATE_DIR, 'provider-credentials')
              : '')
          ).trim();
          const providerCredentialStateRoot = providerCredentialStateValue
            ? path.resolve(providerCredentialStateValue)
            : '';
          if (
            providerCredentialStateRoot &&
            !isWithin(allowedRoot, providerCredentialStateRoot)
          ) {
            return send(res, 403, { error: 'core_provider_credential_state_outside_admitted_root' });
          }

          // Work Saban Clip uses private state on the admitted owned Compute root.
          // Account identity is supplied by the operator, never inferred or hard-coded.
          const workSabanPassportValue = String(
            body.input?.passport_state_dir || process.env.EVERCRAFT_PASSPORT_STATE_DIR || ''
          ).trim();
          const workSabanPassportRoot = workSabanPassportValue
            ? path.resolve(workSabanPassportValue) : '';
          if (workSabanPassportRoot && !isWithin(allowedRoot, workSabanPassportRoot)) {
            return send(res, 403, { error: 'core_clip_passport_state_outside_admitted_root' });
          }
          const workSabanFacebookPageId = String(
            body.input?.work_saban_facebook_page_id ||
            process.env.EVERCRAFT_CLIP_WORK_SABAN_FACEBOOK_PAGE_ID || ''
          ).trim();
          if (workSabanFacebookPageId && !/^\d{5,30}$/.test(workSabanFacebookPageId)) {
            return send(res, 422, { error: 'core_clip_facebook_page_id_invalid' });
          }
          const workSabanCredentialRef = String(
            body.input?.work_saban_facebook_credential_ref ||
            process.env.EVERCRAFT_CLIP_WORK_SABAN_FACEBOOK_CREDENTIAL_REF || ''
          ).trim();
          if (workSabanCredentialRef && !/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/.test(workSabanCredentialRef)) {
            return send(res, 422, { error: 'core_clip_facebook_credential_ref_invalid' });
          }

          // An admitted Core service may opt into the already-registered
          // Leiland resident, but only with exact, pre-provisioned workspace
          // and source-release bindings. No binding is inherited accidentally.
          let leilandEnv;
          try {
            leilandEnv = resolveLeilandCoreBindings({
              admission: body.input?.leiland_observatory,
              releaseRef,
              repoRoot: CODE_ROOT,
              workspaceRoot,
            });
          } catch (error) {
            const code = String(error?.message || '');
            return send(res, 422, {
              error: /^leiland_[a-z_]{3,90}$/.test(code)
                ? code : 'leiland_admission_invalid',
            });
          }

          const serviceEnv = {
            NODE_ENV: String(process.env.NODE_ENV || 'production'),
            EVERCRAFT_RELEASE_REF: releaseRef,
            SYSTEMIA_YARD_STATE_DIR: yardStateDir,
            KAIDANCE_DEPLOYMENT_ID: kaidanceDeploymentId,
            SYSTEMIA_WORKSPACE_ROOT: workspaceRoot,
            ...companyHeartbeat.service_env,
            SYSTEMIA_LEGACY_RESCUE_SIGNALS_FILE: path.join(
              workspaceRoot,
              'legacy-rescue-watch',
              'signals.json'
            ),
            SYSTEMIA_LEGACY_RESCUE_OUT_DIR: legacyOut,
            SYSTEMIA_PORTFOLIO_SENTINEL_OUT_DIR: portfolioSentinelOut,
            SYSTEMIA_NODE001_FIELD_DIR: node001Field,
            SYSTEMIA_NODE001_STATUS_DIR: node001Status,
            EVERCRAFT_NODE001_FIELD_MISSION_STATE: path.join(node001Status, 'latest.json'),
            EVERCRAFT_PUBLIC_EDGE_ARTIFACT_DIR: publicEdgeOut,
            EVERCRAFT_PUBLIC_EDGE_STATE_DIR: publicEdgeState,
            SYSTEMIA_REMOTE_BROKER_DEPLOYMENT_ID: String(
              body.input?.remote_broker_deployment_id || ''
            ).trim(),
            SYSTEMIA_REMOTE_DEVICE_TRUST_WATCH_OUT_DIR:
              remoteDeviceTrustWatchOut,
            SYSTEMIA_COMPETITION_SABAN_CAPACITY_RECEIPT:
              path.join(competitionCapacityOut, 'latest.json'),
            SYSTEMIA_COMPETITION_BROWSER_RELEASE_REF: releaseRef,
            SYSTEMIA_CLIP_SOCIAL_WATCH_RECEIPT: path.join(
              workspaceRoot,
              'clip-social-continuity',
              'latest.json'
            ),
            SYSTEMIA_CLIP_SOCIAL_RECEIPTS_DIR: path.join(
              workspaceRoot,
              'clip-social-publish-receipts'
            ),
            SYSTEMIA_WORK_SABAN_CLIP_STATE_DIR: path.join(
              workspaceRoot,
              'work-saban-clip-publisher'
            ),
            SYSTEMIA_WORK_SABAN_DELIVERY_WATCH_OUT: path.join(
              workspaceRoot,
              'work-saban-clip-delivery-watch',
              'latest.json'
            ),
            EVERCRAFT_CREDENTIAL_STATE_DIR: providerCredentialStateRoot,
            EVERCRAFT_PASSPORT_STATE_DIR: workSabanPassportRoot,
            EVERCRAFT_CLIP_WORK_SABAN_FACEBOOK_PAGE_ID: workSabanFacebookPageId,
            EVERCRAFT_CLIP_WORK_SABAN_FACEBOOK_CREDENTIAL_REF: workSabanCredentialRef,
            SYSTEMIA_MISSION_SOURCES_CONFIG: missionSourcesConfig,
            SYSTEMIA_MISSION_PUBLISHER_LEDGER: publisherLedger,
            SYSTEMIA_SENTINEL_REGION_PROFILE: String(
              body.input?.sentinel_region_profile || ''
            ).trim(),
            EVERCRAFT_CLIP_EPS_INGRESS_URL: String(
              body.input?.clip_eps_ingress_url || ''
            ).trim(),
            SYSTEMIA_CLIP_SHARED_SECRET_FILE: String(
              body.input?.clip_shared_secret_file || ''
            ).trim(),
            SYSTEMIA_EPS_SOCIAL_STATE_DIR: path.join(
              workspaceRoot,
              'eps-social-continuity'
            ),
            RAVEN_PROVIDER_CREDENTIAL_STATE_DIR: providerCredentialStateRoot,
            RAVEN_PRIVATE_STATE_DIR: ravenInference.configured ? ravenPrivateStateRoot : '',
            RAVEN_PRIVATE_CONTROL_TOKEN_FILE: ravenControlTokenFile,
            RAVEN_INFERENCE_GATEWAY_TOKEN_FILE: ravenInferenceGatewayTokenFile,
            RAVEN_INFERENCE_PROVIDER: ravenInference.provider,
            RAVEN_INFERENCE_MODEL: ravenInference.model,
            RAVEN_PRIVATE_PORT: ravenInference.configured ? '4321' : '',
            RAVEN_INFERENCE_GATEWAY_PORT: ravenInference.configured ? '4322' : '',
            RAVEN_OLLAMA_ORIGIN: ravenInference.ollama_origin,
            ...leilandEnv,
          };

          if (serviceEnv.EVERCRAFT_CLIP_EPS_INGRESS_URL) {
            let parsedClipIngress;
            try {
              parsedClipIngress = new URL(serviceEnv.EVERCRAFT_CLIP_EPS_INGRESS_URL);
            } catch {
              return send(res, 422, { error: 'clip_eps_ingress_url_invalid' });
            }
            if (parsedClipIngress.protocol !== 'https:') {
              return send(res, 422, { error: 'clip_eps_ingress_url_https_required' });
            }
          }

          if (serviceEnv.SYSTEMIA_CLIP_SHARED_SECRET_FILE) {
            const clipSecretFile = path.resolve(serviceEnv.SYSTEMIA_CLIP_SHARED_SECRET_FILE);
            if (!isWithin(allowedRoot, clipSecretFile)) {
              return send(res, 403, { error: 'clip_shared_secret_file_outside_admitted_root' });
            }
            if (!fs.existsSync(clipSecretFile) || !fs.statSync(clipSecretFile).isFile()) {
              return send(res, 422, { error: 'clip_shared_secret_file_missing' });
            }
            serviceEnv.SYSTEMIA_CLIP_SHARED_SECRET_FILE = clipSecretFile;
          }

          const supervisor = new SystemiaCoreResidentSupervisor({
            repoRoot: CODE_ROOT,
            configPath: path.join(CODE_ROOT, 'systemia', 'core', 'resident-services.json'),
            stateDir: path.join(stateRoot, 'supervisor'),
            env: serviceEnv,
            // Archive admission is owner-local only, not a remote input or a new service.
            privateRevenueArchive: companyHeartbeat.enabled && kaidanceDeploymentId === 'kaidance-local-resident' ? {
              enabled: process.env.SYSTEMIA_KAIDANCE_GMAIL_ARCHIVE_ENABLED === 'true',
            } : null,
            // Only local owner configuration, never remote request input.
            privateResearch: companyHeartbeat.enabled ? {
              enabled: process.env.SYSTEMIA_KAIDANCE_RD_CONTINUITY_ENABLED === 'true',
              authorityRoot: process.env.SYSTEMIA_KAIDANCE_RD_AUTHORITY_ROOT || '',
            } : null,
          });
          const health = supervisor.start({ immediateCycles: true });
          const serviceId = `svc_${randomBytes(8).toString('hex')}`;
          const service = {
            close: async () => supervisor.stop(),
          };
          services.set(serviceId, {
            lease_id: body.lease_id,
            workload_class: body.workload_class,
            runtime: supervisor,
            service,
          });
          const result = {
            schema: 'evercraft.compute.resident-service.v1',
            service_id: serviceId,
            workload_class: body.workload_class,
            service_url: null,
            health_path: `/v1/services/${serviceId}/health`,
            supervised_service_count: health.service_count,
            sentinel_region_profile: serviceEnv.SYSTEMIA_SENTINEL_REGION_PROFILE || null,
            provider_credential_vault_bound: Boolean(
              serviceEnv.RAVEN_PROVIDER_CREDENTIAL_STATE_DIR
            ),
            raven_private_runtime_configured: ravenInference.configured,
            raven_inference_gateway_configured: ravenInference.configured,
            raven_inference_provider: ravenInference.provider || null,
            raven_inference_model: ravenInference.model || null,
            raven_private_paths_exposed: false,
            raven_secret_values_exposed: false,
          };
          const receipt = chain.issue('service.started', {
            lease_id: body.lease_id,
            service_id: serviceId,
            workload_class: body.workload_class,
            result_schema: result.schema,
          });
          return send(res, 200, {
            ok: true,
            node_id: nodeId,
            workload_class: body.workload_class,
            result,
            receipt,
          });
        }

        if (workloadClass === 'systemia.lineage-remote.v1') {
          const remoteKey = String(body.input?.remote_key || 'default').trim();
          if (!/^[a-zA-Z0-9._-]{1,80}$/.test(remoteKey)) {
            return send(res, 422, { error: 'lineage_remote_key_invalid' });
          }
          const stateRoot = path.resolve(String(
            body.input?.state_root ||
            path.join(allowedRoot, '.evercraft', 'lineage-remotes', remoteKey)
          ));
          if (!isWithin(allowedRoot, stateRoot)) {
            return send(res, 403, { error: 'lineage_remote_state_outside_admitted_root' });
          }

          const runtime = await startLineageRemoteRuntime({
            stateDir: stateRoot,
            host: '127.0.0.1',
            port: 0,
            maxObjectBytes: 5 * 1024 * 1024,
          });
          const serviceId = `svc_${randomBytes(8).toString('hex')}`;
          services.set(serviceId, {
            lease_id: body.lease_id,
            workload_class: body.workload_class,
            runtime,
            service: runtime,
          });
          const result = {
            schema: 'evercraft.compute.resident-service.v1',
            service_id: serviceId,
            workload_class: body.workload_class,
            service_url: null,
            health_path: `/v1/services/${serviceId}/health`,
            protocol: 'evercraft.lineage.remote.v1',
            remote_key: remoteKey,
            public_route_required: false,
            authority_material_exposed: false,
          };
          const receipt = chain.issue('service.started', {
            lease_id: body.lease_id,
            service_id: serviceId,
            workload_class: body.workload_class,
            result_schema: result.schema,
            remote_key: remoteKey,
            protocol: result.protocol,
          });
          return send(res, 200, {
            ok: true,
            node_id: nodeId,
            workload_class: body.workload_class,
            result,
            receipt,
          });
        }

        if (workloadClass === 'systemia.lineage-control-room.v1') {
          const requestedWorkspaceRoot = path.resolve(String(
            body.input?.workspace_root || allowedRoot
          ));
          if (!isWithin(allowedRoot, requestedWorkspaceRoot)) {
            return send(res, 403, {
              error: 'lineage_control_room_workspace_outside_admitted_root',
            });
          }

          let workspaceRoot;
          try {
            const admittedRealRoot = fs.realpathSync(allowedRoot);
            workspaceRoot = fs.realpathSync(requestedWorkspaceRoot);
            if (!isWithin(admittedRealRoot, workspaceRoot)) {
              return send(res, 403, {
                error: 'lineage_control_room_workspace_outside_admitted_root',
              });
            }
          } catch {
            return send(res, 422, {
              error: 'lineage_control_room_workspace_unreadable',
            });
          }

          const lineageStore = new LineageStore(workspaceRoot);
          try {
            await lineageStore.ensureInitialized();
          } catch {
            return send(res, 422, {
              error: 'lineage_control_room_workspace_not_initialized',
            });
          }

          const runtime = await startLineageControlRoom({
            store: lineageStore,
            host: '127.0.0.1',
            port: 0,
          });
          const serviceId = `svc_${randomBytes(8).toString('hex')}`;
          services.set(serviceId, {
            lease_id: body.lease_id,
            workload_class: body.workload_class,
            runtime,
            service: runtime,
          });
          const result = {
            schema: 'evercraft.compute.resident-service.v1',
            service_id: serviceId,
            workload_class: body.workload_class,
            service_url: null,
            health_path: `/v1/services/${serviceId}/health`,
            protocol: 'evercraft.lineage.control-room.v1',
            mode: 'read_only',
            public_route_required: false,
            authority_material_exposed: false,
            mutation_authority: false,
            publication_authority: false,
            deployment_authority: false,
            payment_authority: false,
            private_data_authority: false,
          };
          const receipt = chain.issue('service.started', {
            lease_id: body.lease_id,
            service_id: serviceId,
            workload_class: body.workload_class,
            result_schema: result.schema,
            protocol: result.protocol,
            mode: result.mode,
            workspace_root_hash: sha(workspaceRoot),
            mutation_authority: false,
          });
          return send(res, 200, {
            ok: true,
            node_id: nodeId,
            workload_class: body.workload_class,
            result,
            receipt,
          });
        }

        if (workloadClass === 'systemia.kaidance-collider.v1') {
          const stateRoot = path.resolve(String(body.input?.state_root || ''));
          const snapshotPath = path.resolve(String(
            body.input?.snapshot_path || path.join(stateRoot, 'mission-snapshot.json')
          ));
          if (!stateRoot || !isWithin(allowedRoot, stateRoot) || !isWithin(allowedRoot, snapshotPath)) {
            return send(res, 403, { error: 'kaidance_path_outside_admitted_root' });
          }

          const managedPolicies = Array.isArray(body.input?.mission_source_policies)
            ? body.input.mission_source_policies
            : null;
          let missionFabricRoot = '';
          let missionFabricConfigPath = body.input?.mission_fabric_config_path
            ? path.resolve(String(body.input.mission_fabric_config_path))
            : '';
          let missionFabricAllowedRoot = body.input?.mission_fabric_allowed_root
            ? path.resolve(String(body.input.mission_fabric_allowed_root))
            : (missionFabricConfigPath ? path.dirname(missionFabricConfigPath) : '');

          if (managedPolicies) {
            if (missionFabricConfigPath) {
              return send(res, 422, { error: 'managed_and_external_mission_fabric_conflict' });
            }
            missionFabricRoot = path.join(stateRoot, 'mission-fabric');
            const providersDir = path.join(missionFabricRoot, 'providers');
            fs.mkdirSync(providersDir, { recursive: true, mode: 0o750 });
            const seen = new Set();
            const sources = managedPolicies.map((policy) => {
              const sourceKey = safeMissionSourceKey(policy?.source_key);
              if (seen.has(sourceKey)) throw new Error('mission_source_key_duplicate');
              seen.add(sourceKey);
              return {
                source_key: sourceKey,
                path: `providers/${sourceKey}.json`,
                required: policy?.required === true,
                stale_after_seconds: Math.max(30, Number(policy?.stale_after_seconds || 900)),
              };
            });
            missionFabricConfigPath = path.join(missionFabricRoot, 'mission-sources.json');
            missionFabricAllowedRoot = missionFabricRoot;
            atomicJson(missionFabricConfigPath, {
              schema: 'evercraft.kaidance.mission-fabric-config.v1',
              sources,
            });
          }

          if (missionFabricConfigPath && (
            !isWithin(allowedRoot, missionFabricConfigPath) ||
            !isWithin(allowedRoot, missionFabricAllowedRoot)
          )) {
            return send(res, 403, { error: 'kaidance_mission_fabric_outside_admitted_root' });
          }

          const runtime = new KaidanceRuntime({
            root: stateRoot,
            colliderKey: String(body.input?.collider_key || 'systemia-collider'),
            heartbeatTargetSeconds: Number(body.input?.heartbeat_target_seconds || 300),
            graceSeconds: Number(body.input?.grace_seconds || 90),
            deploymentReceipt: String(body.input?.deployment_receipt || ''),
            snapshotPath,
            missionFabricConfigPath,
            missionFabricAllowedRoot,
            initialCheckpoint: body.input?.initial_checkpoint || null,
          });
          const serviceId = `svc_${randomBytes(8).toString('hex')}`;
          const service = await startKaidanceHealthService({
            runtime,
            host: '127.0.0.1',
            port: 0,
          });
          services.set(serviceId, {
            lease_id: body.lease_id,
            workload_class: body.workload_class,
            runtime,
            service,
            mission_fabric_root: missionFabricRoot || null,
            mission_fabric_config_path: missionFabricConfigPath || null,
          });
          const result = {
            schema: 'evercraft.compute.resident-service.v1',
            service_id: serviceId,
            workload_class: body.workload_class,
            service_url: null,
            health_path: `/v1/services/${serviceId}/health`,
            mission_ingress_supported: Boolean(missionFabricRoot),
            mission_ingress_path: missionFabricRoot
              ? `/v1/services/${serviceId}/missions`
              : null,
            heartbeat_target_seconds: runtime.state.heartbeat_target_seconds,
          };
          const receipt = chain.issue('service.started', {
            lease_id: body.lease_id,
            service_id: serviceId,
            workload_class: body.workload_class,
            result_schema: result.schema,
          });
          return send(res, 200, {
            ok: true,
            node_id: nodeId,
            workload_class: body.workload_class,
            result,
            receipt,
          });
        }
      }

      const serviceHealth = req.url?.match(/^\/v1\/services\/([^/]+)\/health$/);
      if (req.method === 'GET' && serviceHealth) {
        const entry = services.get(serviceHealth[1]);
        if (!entry) return send(res, 404, { error: 'service_not_found' });
        return send(res, 200, await entry.runtime.health());
      }

      const residentHttpBridge = req.url?.match(
        /^\/v1\/services\/([^/]+)\/http-bridge$/
      );
      if (req.method === 'POST' && residentHttpBridge) {
        const entry = services.get(residentHttpBridge[1]);
        if (!entry) return send(res, 404, { error: 'service_not_found' });
        if (!allocatorTokenHash || sha(bearer(req)) !== allocatorTokenHash) {
          return send(res, 401, { error: 'allocator_auth_required' });
        }
        if (!BRIDGED_WORKLOADS.has(entry.workload_class)) {
          return send(res, 422, { error: 'resident_service_not_bridgeable' });
        }
        const body = await readJson(req, 16 * 1024 * 1024);
        try {
          const proxied = await bridgeResidentHttp(entry, body);
          return send(res, 200, {
            ok: true,
            status: proxied.status,
            headers: proxied.headers,
            body_base64: proxied.body_base64,
            receipt: chain.issue('resident-service.http-bridge', {
              service_id: residentHttpBridge[1],
              lease_id: entry.lease_id,
              workload_class: entry.workload_class,
              method: String(body.method || 'GET').toUpperCase(),
              request_path_hash: proxied.request_path_hash,
              request_bytes: proxied.request_bytes,
              response_status: proxied.status,
              response_bytes: proxied.response_bytes,
              request_content_recorded: false,
              response_content_recorded: false,
            }),
          });
        } catch (error) {
          return send(res, 422, {
            error: error instanceof Error ? error.message : String(error),
          });
        }
      }

      const specialistIdentityAttestation = req.url?.match(
        /^\/v1\/services\/([^/]+)\/specialist-identity-attestation$/
      );
      if (req.method === 'POST' && specialistIdentityAttestation) {
        const entry = services.get(specialistIdentityAttestation[1]);
        if (!entry) return send(res, 404, { error: 'service_not_found' });
        const body = await readJson(req);
        const lease = leases.get(entry.lease_id);
        if (!lease || lease.token_hash !== sha(body.token || '')) {
          return send(res, 401, { error: 'invalid_lease' });
        }
        if (entry.workload_class !== 'systemia.specialist-handoff-mcp.v1') {
          return send(res, 422, { error: 'specialist_identity_attestation_not_supported' });
        }

        let health;
        try {
          health = entry.runtime.setIdentityAttestation({
            deviceFingerprint: body.device_fingerprint,
            edgeAttestationReceipt: body.edge_attestation_receipt,
            specialistAttestationReceipt: body.specialist_attestation_receipt,
            fieldVerified: body.field_verified === true,
            fieldEnrollmentReceipt: body.field_enrollment_receipt,
            publicEdgeAdmissionReceipt: body.public_edge_admission_receipt,
            sameDeviceBinding: body.same_device_binding === true,
          });
        } catch (error) {
          return send(res, 422, { error: String(error?.message || error) });
        }

        return send(res, 200, {
          ok: true,
          identity_attestation_bound: health.identity_attestation_bound === true,
          same_device_binding: health.same_device_binding === true,
          device_fingerprint: health.device_fingerprint || null,
          edge_attestation_receipt_ref: health.edge_attestation_receipt_ref || null,
          specialist_attestation_receipt_ref: health.specialist_attestation_receipt_ref || null,
          field_enrollment_bound: health.field_enrollment_bound === true,
          field_verified: health.field_verified === true,
          field_enrollment_receipt_ref: health.field_enrollment_receipt_ref || null,
          public_edge_admission_receipt_ref: health.public_edge_admission_receipt_ref || null,
          receipt: chain.issue('specialist.identity-attestation.bound', {
            service_id: specialistIdentityAttestation[1],
            lease_id: entry.lease_id,
            workload_class: entry.workload_class,
            device_fingerprint: health.device_fingerprint || null,
            edge_attestation_receipt_ref: health.edge_attestation_receipt_ref || null,
            specialist_attestation_receipt_ref: health.specialist_attestation_receipt_ref || null,
            field_verified: health.field_verified === true,
            field_enrollment_receipt_ref: health.field_enrollment_receipt_ref || null,
            public_edge_admission_receipt_ref: health.public_edge_admission_receipt_ref || null,
            same_device_binding: health.same_device_binding === true,
          }),
        });
      }

      const publicRouteCapabilities = req.url?.match(
        /^\/v1\/services\/([^/]+)\/public-route-capabilities$/
      );
      if (req.method === 'POST' && publicRouteCapabilities) {
        const entry = services.get(publicRouteCapabilities[1]);
        if (!entry) return send(res, 404, { error: 'service_not_found' });
        const body = await readJson(req);
        const lease = leases.get(entry.lease_id);
        if (!lease || lease.token_hash !== sha(body.token || '')) {
          return send(res, 401, { error: 'invalid_lease' });
        }
        if (entry.workload_class !== 'systemia.public-edge.v1') {
          return send(res, 422, { error: 'public_route_provider_not_supported' });
        }
        const capabilities = entry.runtime.capabilities();
        return send(res, 200, {
          ok: true,
          ...capabilities,
          receipt: chain.issue('public-edge.capabilities.read', {
            service_id: publicRouteCapabilities[1],
            lease_id: entry.lease_id,
            workload_class: entry.workload_class,
            provider_instance_id: capabilities.instance_id || null,
          }),
        });
      }

      const publicRouteLeaseCreate = req.url?.match(
        /^\/v1\/services\/([^/]+)\/public-route-leases$/
      );
      if (req.method === 'POST' && publicRouteLeaseCreate) {
        const entry = services.get(publicRouteLeaseCreate[1]);
        if (!entry) return send(res, 404, { error: 'service_not_found' });
        const body = await readJson(req);
        const lease = leases.get(entry.lease_id);
        if (!lease || lease.token_hash !== sha(body.token || '')) {
          return send(res, 401, { error: 'invalid_lease' });
        }
        if (entry.workload_class !== 'systemia.public-edge.v1') {
          return send(res, 422, { error: 'public_route_provider_not_supported' });
        }
        const routeLease = await entry.runtime.createRouteLease(body.route || {});
        return send(res, 201, {
          ok: true,
          ...routeLease,
          receipt: chain.issue('public-edge.route-lease.created', {
            service_id: publicRouteLeaseCreate[1],
            lease_id: entry.lease_id,
            workload_class: entry.workload_class,
            route_lease_id: routeLease.lease_id,
            deployment_id: routeLease.deployment_id,
            deployment_receipt_hash: routeLease.deployment_receipt_hash,
            instance_id: routeLease.instance_id,
          }),
        });
      }

      const publicRouteLeaseRenew = req.url?.match(
        /^\/v1\/services\/([^/]+)\/public-route-leases\/([^/]+)\/renew$/
      );
      if (req.method === 'POST' && publicRouteLeaseRenew) {
        const entry = services.get(publicRouteLeaseRenew[1]);
        if (!entry) return send(res, 404, { error: 'service_not_found' });
        const body = await readJson(req);
        const lease = leases.get(entry.lease_id);
        if (!lease || lease.token_hash !== sha(body.token || '')) {
          return send(res, 401, { error: 'invalid_lease' });
        }
        if (entry.workload_class !== 'systemia.public-edge.v1') {
          return send(res, 422, { error: 'public_route_provider_not_supported' });
        }
        const renewed = await entry.runtime.renewRouteLease(
          publicRouteLeaseRenew[2],
          Number(body.ttl_ms || 3600000)
        );
        return send(res, renewed.renewed ? 200 : 404, {
          ...renewed,
          receipt: chain.issue('public-edge.route-lease.renewed', {
            service_id: publicRouteLeaseRenew[1],
            lease_id: entry.lease_id,
            workload_class: entry.workload_class,
            route_lease_id: publicRouteLeaseRenew[2],
            renewed: renewed.renewed === true,
            origin: renewed.origin || null,
            expires_at: renewed.expires_at || null,
            origin_changed: renewed.origin_changed === true,
          }),
        });
      }

      const publicRouteLeaseRelease = req.url?.match(
        /^\/v1\/services\/([^/]+)\/public-route-leases\/([^/]+)\/release$/
      );
      if (req.method === 'POST' && publicRouteLeaseRelease) {
        const entry = services.get(publicRouteLeaseRelease[1]);
        if (!entry) return send(res, 404, { error: 'service_not_found' });
        const body = await readJson(req);
        const lease = leases.get(entry.lease_id);
        if (!lease || lease.token_hash !== sha(body.token || '')) {
          return send(res, 401, { error: 'invalid_lease' });
        }
        if (entry.workload_class !== 'systemia.public-edge.v1') {
          return send(res, 422, { error: 'public_route_provider_not_supported' });
        }
        const released = await entry.runtime.releaseRouteLease(
          publicRouteLeaseRelease[2],
          String(body.reason || 'operator_requested')
        );
        return send(res, released.released ? 200 : 404, {
          ...released,
          receipt: chain.issue('public-edge.route-lease.released', {
            service_id: publicRouteLeaseRelease[1],
            lease_id: entry.lease_id,
            workload_class: entry.workload_class,
            route_lease_id: publicRouteLeaseRelease[2],
            released: released.released === true,
          }),
        });
      }

      const remoteCapacityNodes = req.url?.match(
        /^\/v1\/services\/([^/]+)\/remote-capacity-nodes$/
      );
      if (req.method === 'POST' && remoteCapacityNodes) {
        const entry = services.get(remoteCapacityNodes[1]);
        if (!entry) return send(res, 404, { error: 'service_not_found' });
        const body = await readJson(req);
        const lease = leases.get(entry.lease_id);
        if (!lease || lease.token_hash !== sha(body.token || '')) {
          return send(res, 401, { error: 'invalid_lease' });
        }
        if (entry.workload_class !== 'systemia.remote-capacity-broker.v1') {
          return send(res, 422, { error: 'remote_capacity_nodes_not_supported' });
        }
        const snapshot = entry.runtime.snapshot();
        const nodes = Array.isArray(snapshot?.nodes) ? snapshot.nodes : [];
        return send(res, 200, {
          ok: true,
          nodes,
          count: nodes.length,
          receipt: chain.issue('remote-capacity.nodes.read', {
            service_id: remoteCapacityNodes[1],
            lease_id: entry.lease_id,
            workload_class: entry.workload_class,
            node_count: nodes.length,
          }),
        });
      }

      const remoteServiceRelay = req.url?.match(
        /^\/v1\/services\/([^/]+)\/remote-service-relay$/
      );
      if (req.method === 'POST' && remoteServiceRelay) {
        const entry = services.get(remoteServiceRelay[1]);
        if (!entry) return send(res, 404, { error: 'service_not_found' });
        const body = await readJson(req);
        const lease = leases.get(entry.lease_id);
        if (!lease || lease.token_hash !== sha(body.token || '')) {
          return send(res, 401, { error: 'invalid_lease' });
        }
        if (entry.workload_class !== 'systemia.remote-capacity-broker.v1') {
          return send(res, 422, { error: 'remote_service_relay_not_supported' });
        }
        let relay;
        try {
          relay = await entry.runtime.createServiceRelay({
            nodeId:String(body.node_id || ''),
            serviceId:String(body.service_id || ''),
            ttlMs:Number(body.ttl_ms || 30 * 60_000),
          });
        } catch (error) {
          return send(res, 422, { error:String(error?.message || error) });
        }
        return send(res, 201, {
          ok:true,
          relay_id:relay.relay_id,
          node_id:relay.node_id,
          device_fingerprint:relay.device_fingerprint,
          service_id:relay.service_id,
          target_service:relay.target_service||null,
          relay_token:relay.relay_token,
          proxy_path:relay.proxy_path,
          expires_at:relay.expires_at,
          relay_token_persisted:false,
          allocator_token_exposed:false,
          receipt:chain.issue('remote-capacity.service-relay.created',{
            service_id:remoteServiceRelay[1],
            lease_id:entry.lease_id,
            workload_class:entry.workload_class,
            remote_node_id:relay.node_id,
            remote_service_id:relay.service_id,
            relay_receipt_hash:relay.receipt_hash,
            expires_at:relay.expires_at,
            relay_token_persisted:false,
            allocator_token_exposed:false,
          }),
        });
      }

      const remoteServiceRelayRenew = req.url?.match(
        /^\/v1\/services\/([^/]+)\/remote-service-relay\/([^/]+)\/renew$/
      );
      if (req.method === 'POST' && remoteServiceRelayRenew) {
        const entry = services.get(remoteServiceRelayRenew[1]);
        if (!entry) return send(res, 404, { error: 'service_not_found' });
        const body = await readJson(req);
        const lease = leases.get(entry.lease_id);
        if (!lease || lease.token_hash !== sha(body.token || '')) {
          return send(res, 401, { error: 'invalid_lease' });
        }
        if (entry.workload_class !== 'systemia.remote-capacity-broker.v1') {
          return send(res, 422, { error: 'remote_service_relay_not_supported' });
        }
        let renewed;
        try {
          renewed = entry.runtime.renewServiceRelay(
            remoteServiceRelayRenew[2],
            Number(body.ttl_ms || 30 * 60_000)
          );
        } catch (error) {
          return send(res, 422, { error: String(error?.message || error) });
        }
        return send(res, renewed.renewed ? 200 : 404, {
          ...renewed,
          receipt: chain.issue('remote-capacity.service-relay.renewed', {
            service_id: remoteServiceRelayRenew[1],
            lease_id: entry.lease_id,
            workload_class: entry.workload_class,
            relay_id: remoteServiceRelayRenew[2],
            renewed: renewed.renewed === true,
            expires_at: renewed.expires_at || null,
            relay_token_rotated: false,
          }),
        });
      }

      const remoteServiceRelayRelease = req.url?.match(
        /^\/v1\/services\/([^/]+)\/remote-service-relay\/([^/]+)\/release$/
      );
      if (req.method === 'POST' && remoteServiceRelayRelease) {
        const entry = services.get(remoteServiceRelayRelease[1]);
        if (!entry) return send(res, 404, { error: 'service_not_found' });
        const body = await readJson(req);
        const lease = leases.get(entry.lease_id);
        if (!lease || lease.token_hash !== sha(body.token || '')) {
          return send(res, 401, { error: 'invalid_lease' });
        }
        if (entry.workload_class !== 'systemia.remote-capacity-broker.v1') {
          return send(res, 422, { error: 'remote_service_relay_not_supported' });
        }
        const released=entry.runtime.releaseServiceRelay(
          remoteServiceRelayRelease[2],
          String(body.reason || 'released')
        );
        return send(res, released.released ? 200 : 404, {
          ...released,
          receipt:chain.issue('remote-capacity.service-relay.released',{
            service_id:remoteServiceRelayRelease[1],
            lease_id:entry.lease_id,
            workload_class:entry.workload_class,
            relay_id:remoteServiceRelayRelease[2],
            released:released.released===true,
          }),
        });
      }

      const remoteControlGrant = req.url?.match(
        /^\/v1\/services\/([^/]+)\/remote-control-grant$/
      );
      if (req.method === 'POST' && remoteControlGrant) {
        const entry = services.get(remoteControlGrant[1]);
        if (!entry) return send(res, 404, { error: 'service_not_found' });
        const body = await readJson(req);
        const lease = leases.get(entry.lease_id);
        if (!lease || lease.token_hash !== sha(body.token || '')) {
          return send(res, 401, { error: 'invalid_lease' });
        }
        if (entry.workload_class !== 'systemia.remote-capacity-broker.v1') {
          return send(res, 422, { error: 'remote_control_grant_not_supported' });
        }
        const grant = entry.runtime.controlGrant(String(body.node_id || ''));
        if (!grant) return send(res, 404, { error: 'remote_node_control_grant_unavailable' });
        return send(res, 200, {
          ok: true,
          node_id: grant.node_id,
          device_fingerprint: grant.device_fingerprint,
          control_token: grant.allocator_token,
          receipt: chain.issue('remote-capacity.control-grant.read', {
            service_id: remoteControlGrant[1],
            lease_id: entry.lease_id,
            workload_class: entry.workload_class,
            remote_node_id: grant.node_id,
            device_fingerprint: grant.device_fingerprint,
          }),
        });
      }

      const remotePendingEnrollment = req.url?.match(
        /^\/v1\/services\/([^/]+)\/remote-pending-enrollments$/
      );
      if (req.method === 'POST' && remotePendingEnrollment) {
        const entry = services.get(remotePendingEnrollment[1]);
        if (!entry) return send(res, 404, { error: 'service_not_found' });
        const body = await readJson(req);
        const lease = leases.get(entry.lease_id);
        if (!lease || lease.token_hash !== sha(body.token || '')) {
          return send(res, 401, { error: 'invalid_lease' });
        }
        if (entry.workload_class !== 'systemia.remote-capacity-broker.v1') {
          return send(res, 422, { error: 'remote_pending_enrollments_not_supported' });
        }
        const pending = entry.runtime.pendingEnrollmentRequests();
        return send(res, 200, {
          ok: true,
          pending,
          count: pending.length,
          receipt: chain.issue('remote-capacity.pending-enrollments.read', {
            service_id: remotePendingEnrollment[1],
            lease_id: entry.lease_id,
            workload_class: entry.workload_class,
            pending_count: pending.length,
          }),
        });
      }

      const remoteDeviceAuthorization = req.url?.match(
        /^\/v1\/services\/([^/]+)\/remote-device-(authorize|revoke)$/
      );
      if (req.method === 'POST' && remoteDeviceAuthorization) {
        const entry = services.get(remoteDeviceAuthorization[1]);
        if (!entry) return send(res, 404, { error: 'service_not_found' });
        const body = await readJson(req);
        const lease = leases.get(entry.lease_id);
        if (!lease || lease.token_hash !== sha(body.token || '')) {
          return send(res, 401, { error: 'invalid_lease' });
        }
        if (entry.workload_class !== 'systemia.remote-capacity-broker.v1') {
          return send(res, 422, { error: 'remote_device_authorization_not_supported' });
        }

        const action = remoteDeviceAuthorization[2];
        let decision;
        try {
          const args = {
            deviceFingerprint: body.device_fingerprint,
            nodeId: body.node_id,
            approvalRef: body.approval_ref,
          };
          decision = action === 'authorize'
            ? entry.runtime.authorizeDevice(args)
            : entry.runtime.revokeDevice(args);
        } catch (error) {
          return send(res, 422, {
            error: String(error?.message || error),
          });
        }

        return send(res, 200, {
          ok: true,
          action,
          node_id: decision.node_id,
          device_fingerprint: decision.device_fingerprint,
          approval_ref: decision.approval_ref,
          decision_receipt_hash: decision.receipt_hash,
          live_session_disconnected:
            decision.live_session_disconnected ?? null,
          receipt: chain.issue(`remote-capacity.device.${action}`, {
            service_id: remoteDeviceAuthorization[1],
            lease_id: entry.lease_id,
            workload_class: entry.workload_class,
            remote_node_id: decision.node_id,
            device_fingerprint: decision.device_fingerprint,
            decision_receipt_hash: decision.receipt_hash,
            approval_ref: decision.approval_ref,
          }),
        });
      }

      const missionIngress = req.url?.match(/^\/v1\/services\/([^/]+)\/missions\/([^/]+)$/);
      if (req.method === 'POST' && missionIngress) {
        const entry = services.get(missionIngress[1]);
        if (!entry) return send(res, 404, { error: 'service_not_found' });
        const body = await readJson(req);
        const lease = leases.get(entry.lease_id);
        if (!lease || lease.token_hash !== sha(body.token || '')) {
          return send(res, 401, { error: 'invalid_lease' });
        }
        if (entry.workload_class !== 'systemia.kaidance-collider.v1' ||
            !entry.mission_fabric_root ||
            !entry.mission_fabric_config_path) {
          return send(res, 422, { error: 'mission_ingress_not_supported' });
        }

        let sourceKey;
        try {
          sourceKey = safeMissionSourceKey(missionIngress[2]);
        } catch (error) {
          return send(res, 422, { error: String(error?.message || error) });
        }
        const config = JSON.parse(fs.readFileSync(entry.mission_fabric_config_path, 'utf8'));
        const source = (config.sources || []).find((row) => row.source_key === sourceKey);
        if (!source) return send(res, 404, { error: 'mission_source_not_declared' });

        let snapshot;
        try {
          snapshot = validateMissionIngressSnapshot(body.snapshot);
        } catch (error) {
          return send(res, 422, { error: String(error?.message || error) });
        }
        const destination = path.resolve(
          path.dirname(entry.mission_fabric_config_path),
          String(source.path || '')
        );
        if (!isWithin(entry.mission_fabric_root, destination)) {
          return send(res, 403, { error: 'mission_source_path_outside_fabric_root' });
        }
        atomicJson(destination, snapshot);

        const receipt = chain.issue('mission.snapshot.accepted', {
          service_id: missionIngress[1],
          lease_id: entry.lease_id,
          workload_class: entry.workload_class,
          source_key: sourceKey,
          snapshot_ref: snapshot.snapshot_ref || null,
          snapshot_hash: `sha256:${sha(JSON.stringify(snapshot))}`,
        });
        return send(res, 200, {
          ok: true,
          source_key: sourceKey,
          snapshot_ref: snapshot.snapshot_ref || null,
          receipt,
        });
      }

      const serviceCycle = req.url?.match(/^\/v1\/services\/([^/]+)\/cycle$/);
      if (req.method === 'POST' && serviceCycle) {
        const entry = services.get(serviceCycle[1]);
        if (!entry) return send(res, 404, { error: 'service_not_found' });
        const body = await readJson(req);
        const lease = leases.get(entry.lease_id);
        if (!lease || lease.token_hash !== sha(body.token || '')) {
          return send(res, 401, { error: 'invalid_lease' });
        }
        if (entry.workload_class !== 'systemia.kaidance-collider.v1') {
          return send(res, 422, { error: 'cycle_trigger_not_supported' });
        }
        const result = await entry.runtime.runOnce(new Date());
        return send(res, 200, {
          ok: true,
          service_id: serviceCycle[1],
          cycle_result: result,
          receipt: chain.issue('service.cycle.attempted', {
            service_id: serviceCycle[1],
            lease_id: entry.lease_id,
            workload_class: entry.workload_class,
            result: result.ok === true ? 'completed' : `held:${result.hold || 'unknown'}`,
          }),
        });
      }

      const browserInvoke = req.url?.match(/^\/v1\/services\/([^/]+)\/browser$/);
      if (req.method === 'POST' && browserInvoke) {
        const entry = services.get(browserInvoke[1]);
        if (!entry) return send(res, 404, { error: 'service_not_found' });
        const body = await readJson(req);
        const lease = leases.get(entry.lease_id);
        if (!lease || lease.token_hash !== sha(body.token || '')) {
          return send(res, 401, { error: 'invalid_lease' });
        }
        if (entry.workload_class !== 'systemia.evercraft-web-browser.v1') {
          return send(res, 422, { error: 'browser_invoke_not_supported' });
        }
        const result = await entry.runtime.browse(body.job || {});
        return send(res, 200, {
          ok: true,
          service_id: browserInvoke[1],
          result,
          receipt: chain.issue('browser.render.executed', {
            service_id: browserInvoke[1],
            lease_id: entry.lease_id,
            workload_class: entry.workload_class,
            requested_url_sha256: sha(String(body.job?.url || '')),
            evidence_receipt_sha256: result?.evidence_receipt_sha256 || null,
          }),
        });
      }

      const browserAuthSession = req.url?.match(/^\/v1\/services\/([^/]+)\/browser\/auth-session$/);
      if (req.method === 'POST' && browserAuthSession) {
        const entry = services.get(browserAuthSession[1]);
        if (!entry) return send(res, 404, { error: 'service_not_found' });
        const body = await readJson(req);
        const lease = leases.get(entry.lease_id);
        if (!lease || lease.token_hash !== sha(body.token || '')) {
          return send(res, 401, { error: 'invalid_lease' });
        }
        if (entry.workload_class !== 'systemia.evercraft-web-browser.v1') {
          return send(res, 422, { error: 'browser_auth_handoff_not_supported' });
        }
        if (typeof entry.runtime.createAuthSession !== 'function') {
          return send(res, 503, { error: 'browser_auth_handoff_unavailable' });
        }
        const result = await entry.runtime.createAuthSession(body.job || {});
        return send(res, 200, {
          ok: true,
          service_id: browserAuthSession[1],
          result,
          receipt: chain.issue('browser.auth_handoff.created', {
            service_id: browserAuthSession[1],
            lease_id: entry.lease_id,
            workload_class: entry.workload_class,
            requested_url_sha256: sha(String(body.job?.url || '')),
            session_id_sha256: sha(String(result?.session_id || '')),
            expires_at: result?.expires_at || null,
            secret_material_recorded: false,
          }),
        });
      }

      const browserDelegatedSnapshot = req.url?.match(/^\/v1\/services\/([^/]+)\/browser\/delegated\/snapshot$/);
      if (req.method === 'POST' && browserDelegatedSnapshot) {
        const entry = services.get(browserDelegatedSnapshot[1]);
        if (!entry) return send(res, 404, { error: 'service_not_found' });
        const body = await readJson(req);
        const lease = leases.get(entry.lease_id);
        if (!lease || lease.token_hash !== sha(body.token || '')) {
          return send(res, 401, { error: 'invalid_lease' });
        }
        if (entry.workload_class !== 'systemia.evercraft-web-browser.v1') {
          return send(res, 422, { error: 'browser_delegated_snapshot_not_supported' });
        }
        if (typeof entry.runtime.delegatedSnapshot !== 'function') {
          return send(res, 503, { error: 'browser_delegated_automation_unavailable' });
        }
        const result = await entry.runtime.delegatedSnapshot(String(body.session_id || ''));
        return send(res, 200, {
          ok: true,
          service_id: browserDelegatedSnapshot[1],
          result,
          receipt: chain.issue('browser.delegated_snapshot.executed', {
            service_id: browserDelegatedSnapshot[1],
            lease_id: entry.lease_id,
            workload_class: entry.workload_class,
            session_id_sha256: sha(String(body.session_id || '')),
            screenshot_sha256: result?.screenshot_sha256 || null,
            final_submission_authority: false,
            payment_authority: false,
            new_terms_authority: false,
          }),
        });
      }

      const browserDelegatedAction = req.url?.match(/^\/v1\/services\/([^/]+)\/browser\/delegated\/action$/);
      if (req.method === 'POST' && browserDelegatedAction) {
        const entry = services.get(browserDelegatedAction[1]);
        if (!entry) return send(res, 404, { error: 'service_not_found' });
        const body = await readJson(req);
        const lease = leases.get(entry.lease_id);
        if (!lease || lease.token_hash !== sha(body.token || '')) {
          return send(res, 401, { error: 'invalid_lease' });
        }
        if (entry.workload_class !== 'systemia.evercraft-web-browser.v1') {
          return send(res, 422, { error: 'browser_delegated_action_not_supported' });
        }
        if (typeof entry.runtime.delegatedAction !== 'function') {
          return send(res, 503, { error: 'browser_delegated_automation_unavailable' });
        }
        const result = await entry.runtime.delegatedAction(
          String(body.session_id || ''),
          body.action || {}
        );
        return send(res, 200, {
          ok: true,
          service_id: browserDelegatedAction[1],
          result,
          receipt: chain.issue('browser.delegated_action.executed', {
            service_id: browserDelegatedAction[1],
            lease_id: entry.lease_id,
            workload_class: entry.workload_class,
            session_id_sha256: sha(String(body.session_id || '')),
            action_type: String(body.action?.type || ''),
            action_intent: String(body.action?.intent || ''),
            selector_sha256: body.action?.selector ? sha(String(body.action.selector)) : null,
            secret_text_recorded: false,
            final_submission_authority: false,
            payment_authority: false,
            new_terms_authority: false,
          }),
        });
      }

      const serviceCheckpoint = req.url?.match(/^\/v1\/services\/([^/]+)\/checkpoint$/);
      if (req.method === 'POST' && serviceCheckpoint) {
        const entry = services.get(serviceCheckpoint[1]);
        if (!entry) return send(res, 404, { error: 'service_not_found' });
        const body = await readJson(req);
        const lease = leases.get(entry.lease_id);
        if (!lease || lease.token_hash !== sha(body.token || '')) {
          return send(res, 401, { error: 'invalid_lease' });
        }
        if (entry.workload_class !== 'systemia.kaidance-collider.v1') {
          return send(res, 422, { error: 'checkpoint_not_supported' });
        }
        const checkpoint = entry.runtime.checkpoint();
        return send(res, 200, {
          ok: true,
          service_id: serviceCheckpoint[1],
          checkpoint,
          receipt: chain.issue('service.checkpoint.captured', {
            service_id: serviceCheckpoint[1],
            lease_id: entry.lease_id,
            workload_class: entry.workload_class,
            state_hash: checkpoint.state_hash,
          }),
        });
      }

      const serviceDeploymentReceipt = req.url?.match(/^\/v1\/services\/([^/]+)\/deployment-receipt$/);
      if (req.method === 'POST' && serviceDeploymentReceipt) {
        const entry = services.get(serviceDeploymentReceipt[1]);
        if (!entry) return send(res, 404, { error: 'service_not_found' });
        const body = await readJson(req);
        const lease = leases.get(entry.lease_id);
        if (!lease || lease.token_hash !== sha(body.token || '')) {
          return send(res, 401, { error: 'invalid_lease' });
        }
        const health = entry.runtime.setDeploymentReceipt(String(body.receipt_ref || ''));
        return send(res, 200, {
          ok: true,
          service_id: serviceDeploymentReceipt[1],
          health,
          receipt: chain.issue('service.deployment-receipt.bound', {
            service_id: serviceDeploymentReceipt[1],
            lease_id: entry.lease_id,
            workload_class: entry.workload_class,
            deployment_receipt_ref: String(body.receipt_ref || ''),
          }),
        });
      }

      const serviceStop = req.url?.match(/^\/v1\/services\/([^/]+)\/stop$/);
      if (req.method === 'POST' && serviceStop) {
        const entry = services.get(serviceStop[1]);
        if (!entry) return send(res, 404, { error: 'service_not_found' });
        const body = await readJson(req);
        const lease = leases.get(entry.lease_id);
        if (!lease || lease.token_hash !== sha(body.token || '')) {
          return send(res, 401, { error: 'invalid_lease' });
        }
        const receipt = await stopService(serviceStop[1], 'operator_requested');
        return send(res, 200, { ok: true, receipt });
      }

      const artifactDownload = req.url?.match(
        /^\/v1\/leases\/([^/]+)\/artifacts\/([a-f0-9]{64})$/i
      );
      if (req.method === 'GET' && artifactDownload) {
        const leaseId = artifactDownload[1];
        const digest = artifactDownload[2].toLowerCase();
        const lease = leases.get(leaseId);
        const authorization = String(req.headers.authorization || '');
        const presented = authorization.startsWith('Bearer ')
          ? authorization.slice(7)
          : '';

        if (!lease || !presented || lease.token_hash !== sha(presented)) {
          return send(res, 401, { error: 'invalid_lease' });
        }
        if (lease.expires_at < Date.now()) {
          return send(res, 410, { error: 'expired_lease' });
        }

        const artifact = leaseArtifactAccess.get(leaseId)?.get(digest);
        if (!artifact) return send(res, 404, { error: 'artifact_not_granted' });

        const stored = artifactStorePath(artifact.sha256, artifact.extension);
        if (!fs.existsSync(stored) || hashFileSha256(stored) !== artifact.sha256) {
          return send(res, 409, { error: 'artifact_integrity_failed' });
        }

        const stat = fs.statSync(stored);
        res.writeHead(200, {
          'content-type': artifact.media_type || 'application/octet-stream',
          'content-length': stat.size,
          'x-evercraft-sha256': artifact.sha256,
          'x-evercraft-artifact-id': artifact.artifact_id
        });
        fs.createReadStream(stored).pipe(res);
        return;
      }

      const release = req.url?.match(/^\/v1\/leases\/([^/]+)\/release$/);
      if (req.method === 'POST' && release) {
        const leaseId = release[1];
        const body = await readJson(req);
        const lease = leases.get(leaseId);
        if (!lease || lease.token_hash !== sha(body.token || '')) {
          return send(res, 401, { error: 'invalid_lease' });
        }
        if (releasingBrowserLeases.has(leaseId)) return send(res, 409, {error:'lease_release_in_progress'});
        releasingBrowserLeases.add(leaseId);
        try {
          for (const [serviceId, entry] of services.entries()) {
            if (entry.lease_id === leaseId) await stopService(serviceId, 'lease_released');
          }
          cleanupStagedLease(leaseId);
          leases.delete(leaseId);
        } finally { releasingBrowserLeases.delete(leaseId); }
        return send(res, 200, {
          ok: true,
          receipt: chain.issue('capacity.lease.released', {
            lease_id: leaseId,
            workload_class: lease.workload_class,
          }),
        });
      }

      if (req.method === 'DELETE' && req.url?.startsWith('/v1/leases/')) {
        return send(res, 405, {
          error: 'authenticated_release_required',
          release_method: 'POST /v1/leases/:id/release',
        });
      }

      return send(res, 404, { error: 'not_found' });
    } catch (error) {
      return send(res, 500, { error: error instanceof Error ? error.message : String(error) });
    }
  });

  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, resolve);
  });

  const address = server.address();
  const actualPort = typeof address === 'object' && address ? address.port : port;
  const endpoint = `http://${host}:${actualPort}`;

  return {
    node_id: nodeId,
    endpoint,
    allowed_root: allowedRoot,
    placement_labels: nodePlacementLabels,
    // Not an HTTP operation and never serialized into receipts.
    getVisualWriteCapability(serviceId){
      const entry=services.get(serviceId);
      const admitted=()=>{const active=entry&&leases.get(entry.lease_id);return !closing&&entry&&services.get(serviceId)===entry&&!entry.stopPromise&&!releasingBrowserLeases.has(entry.lease_id)&&active&&active.expires_at>=Date.now()&&entry.workload_class==='systemia.fabric-local-mcp.v1'&&entry.runtime.visualWrite;};
      if(!admitted())return null;
      const invoke=(method,arg)=>admitted()?entry.runtime.visualWrite[method](arg):{status:'managed_write_not_admitted',publicationAuthority:false};
      return Object.freeze({state:()=>invoke('state'),materialize:input=>invoke('materialize',input),commit:approval=>invoke('commit',approval)});
    },
    close: () => {
      if (closePromise) return closePromise;
      closing = true;
      clearInterval(leaseMonitor);
      closePromise = (async () => {
        // No new browser startups admitted after closing=true. A factory
        // already in flight must settle and relinquish its listener first.
        await Promise.allSettled([...pendingBrowserStarts,...pendingFabricStarts]);
        for (const serviceId of [...services.keys()]) {
          await stopService(serviceId, 'compute_node_shutdown');
        }
        await new Promise((resolve, reject) =>
          server.close((error) => error ? reject(error) : resolve())
        );
      })();
      return closePromise;
    },
  };
}
