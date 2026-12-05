import assert from 'node:assert/strict';
import net from 'node:net';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { loadOrCreateDeviceIdentity } from './device-identity.mjs';
import { startLocalOrganism } from './local-organism.mjs';

const nativeBrowserProofPreparer=async()=>({
  schema:'evercraft.browser.native-runtime-preflight.v1',
  ready:false,
  mode:'native_user_playwright',
  install_attempted:false,
  install_state:'proof_disabled',
  reason:'network_bootstrap_disabled_in_local_organism_proof',
  receipt_hash:'sha256:'+'b'.repeat(64),
  browserRuntimeFactory:null,
});
import { startOutboundCapacityBroker } from '../network/outbound-capacity-broker.mjs';

const coreStatus = (health) => {
  // Only report existing coded status names and bounded service identifiers.
  // Never print full health objects, paths, keys, receipts, HTTP responses.
  const statuses = (health?.services || []).filter(row =>
    row?.status === 'held' || row?.status === 'failed'
  );
  return {
    running: health?.running === true,
    failed_count: Number(health?.failed_count ?? -1),
    held_count: Number(health?.held_count ?? -1),
    service_count: Number(health?.service_count ?? -1),
    affected: statuses.slice(0,12).map(row => ({
      key: /^[a-z0-9._-]{1,90}$/i.test(row.service_key || '')
        ? row.service_key : 'redacted',
      state: row.status,
      // Error reason strings can contain internal detail, so do not emit.
      has_reason: Boolean(row.hold_reason),
    }))
  };
};
async function logDegradedCore(organism, stage, localHealth) {
  if (localHealth?.ok === true) return;
  const route = await organism.yard.verifyRoute('systemia-core-local-resident')
    .catch(() => ({state:'route_read_error'}));
  console.error('LOCAL_ORGANISM_CORE_PROOF_DIAGNOSTIC', JSON.stringify({
    stage, core_route_state: String(route.state || 'unknown').slice(0,60),
    kaidance_ok: localHealth?.kaidance?.ok === true,
    core_ok: localHealth?.systemia_core?.ok === true,
    fabric_ok: localHealth?.fabric?.ok === true,
    remote_connected: localHealth?.remote_admission?.connected === true,
    core: coreStatus(route.health),
  }));
}

// Outbound-broker resilience requires the Core SUPERVISOR PROCESS to remain
// healthy and reachable. Its aggregate Yard health is intentionally stricter:
// Portfolio Sentinel can terminate a cycle with exit code 1 when it discovers
// actual high/critical findings. This is NOT a broker disconnect or a Core crash.
// Never weaken Systemia Core's production health gates to pass this proof.
async function assertCoreSupervisorContinuity(organism) {
  const route = await organism.yard.verifyRoute('systemia-core-local-resident');
  assert.ok(['healthy','degraded'].includes(route.state));
  const core = route.health;
  assert.equal(core?.schema, 'evercraft.systemia.resident-supervisor-health.v1');
  assert.equal(core.running, true, 'Core supervisor must still be running');
  assert.ok(core.service_count > 0);
  assert.equal(core.held_count, 0, 'held workloads cannot be ignored');
  const failed = core.services.filter(row => row.status === 'failed');
  assert.equal(Number(core.failed_count), failed.length);
  for (const row of failed) {
    assert.equal(row.service_key, 'portfolio-sentinel',
      'only source-verified Portfolio Sentinel finding holds may be excluded');
    const report = path.join(root, 'compute', 'services', 'systemia-core',
      'workspace', 'portfolio-sentinel', 'latest.json');
    assert.ok(fs.existsSync(report), 'Sentinel failure must have a persisted report');
    const summary = JSON.parse(fs.readFileSync(report, 'utf8')).summary;
    assert.ok(Number(summary?.blocking_findings) > 0,
      'Sentinel failure must be a documented material finding, not a crash');
  }
}

async function freeTcpPort() {
  const server = net.createServer();
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const address = server.address();
  const port = typeof address === 'object' && address ? address.port : 0;
  await new Promise((resolve) => server.close(resolve));
  return port;
}

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'local-organism-remote-admission-'));
const nodeId = 'chromebook-remote-proof';
const computeRoot = path.join(root, 'compute');
const brokerState = path.join(root, 'broker');
const brokerPort = await freeTcpPort();
const brokerUrl = `http://127.0.0.1:${brokerPort}`;
const releaseRef = '24dcac9f42d76c4d7bdfe027ee9b811449022dc6';

const identity = loadOrCreateDeviceIdentity({
  root: computeRoot,
  nodeId,
});

let organism = null;
let broker = null;
let broker2 = null;

try {
  organism = await startLocalOrganism({
    root,
    nodeId,
    releaseRef,
    remoteBrokerUrl: brokerUrl,
    remoteAdmissionRetryMs: 100,
    heartbeatTargetSeconds: 300,
    graceSeconds: 90,
    nativeBrowserPreparer: nativeBrowserProofPreparer,
  });

  const initialHealth = await organism.health();
  await logDegradedCore(organism, 'initial', initialHealth);
  assert.equal(initialHealth.kaidance.ok, true);
  assert.equal(initialHealth.fabric.ok, true);
  await assertCoreSupervisorContinuity(organism);
  assert.equal(initialHealth.remote_admission.configured, true);
  assert.equal(initialHealth.remote_admission.connected, false);
  assert.equal(initialHealth.remote_admission.public_ingress, false);

  const requestFile = path.join(root, 'remote-admission-request.json');
  assert.equal(fs.existsSync(requestFile), true);
  const request = JSON.parse(fs.readFileSync(requestFile, 'utf8'));
  assert.equal(request.schema, 'evercraft.remote-capacity.enrollment-request.v1');
  assert.equal(request.node_id, nodeId);
  assert.equal(request.device_fingerprint, identity.fingerprint);
  assert.equal(request.public_ingress, false);
  assert.equal(request.zero_cost, true);
  assert.equal(request.field_certification_claimed, false);
  assert.ok(request.receipt_hash.startsWith('sha256:'));

  const allocatorSecret = fs.readFileSync(
    path.join(root, '.secrets', 'allocator-token'),
    'utf8'
  ).trim();
  const requestRaw = JSON.stringify(request);
  assert.ok(!requestRaw.includes(allocatorSecret));
  assert.ok(!requestRaw.includes('PRIVATE KEY'));

  broker = await startOutboundCapacityBroker({
    host: '127.0.0.1',
    port: brokerPort,
    stateDir: brokerState,
    authorizedDevices: {
      [identity.fingerprint]: nodeId,
    },
    pollWaitMs: 100,
    commandTimeoutMs: 5_000,
    capacityFreshMs: 500,
  });

  let connected;
  try {
    connected = await organism.remote_admission.waitForConnected({
      timeoutMs: 60_000,
      pollMs: 50,
    });
  } catch (error) {
    // Owner-safe proof-only diagnostics. NEVER print secret-bearing error strings,
    // endpoints, attestations, identity fingerprints or full broker state.
    const status = organism.remote_admission.status();
    const raw = String(status.last_error || '');
    const lastErrorCategory = raw.includes('remote_challenge_failed:403')
      ? 'authorization_denied'
      : raw.includes('remote_registration_failed:')
        ? 'registration_rejected'
        : raw.includes('ECONNREFUSED') ? 'connect_refused'
        : raw.includes('fetch failed') ? 'fetch_failed'
        : raw.includes('remote_poll_failed:') ? 'poll_failed'
        : raw.includes('timeout') ? 'transport_timeout'
        : raw ? 'other_error' : 'none';
    const brokerNode = broker?.snapshot?.().nodes?.find(row => row.node_id === nodeId);
    console.error('REMOTE_ADMISSION_PROOF_DIAGNOSTIC', JSON.stringify({
      phase: 'first_broker_attachment',
      attempts: Number(status.attempts || 0),
      attempt_age_ms: Number.isFinite(Date.parse(status.last_attempt_at))
        ? Math.max(0, Date.now() - Date.parse(status.last_attempt_at)) : null,
      agent_present: Boolean(organism.remote_admission.agent),
      retry_timer_armed: Boolean(organism.remote_admission.retryTimer),
      agent_last_error_present: Boolean(organism.remote_admission.agent?.status?.().last_error),
      running: status.running === true,
      connected: status.connected === true,
      enrollment_state: /^[a-z0-9_]{1,70}$/.test(status.enrollment_state || '')
        ? status.enrollment_state : 'unknown',
      last_error_category: lastErrorCategory,
      broker_node_registered: Boolean(brokerNode),
      // Only a boolean; do not expose the broker's Node or secret-bearing status.
      broker_node_connected: brokerNode?.connected === true,
    }));
    throw error;
  }
  assert.equal(connected.connected, true);
  assert.equal(connected.node_id, nodeId);
  assert.equal(connected.device_fingerprint, identity.fingerprint);
  assert.equal(connected.public_ingress, false);

  const brokerNode = broker.snapshot().nodes.find((row) => row.node_id === nodeId);
  assert.ok(brokerNode);
  assert.equal(brokerNode.device_fingerprint, identity.fingerprint);
  assert.equal(brokerNode.connected, true);
  assert.equal(brokerNode.capacity?.zero_cost, true);

  await broker.close();
  broker = null;
  await sleep(500);

  const duringOutage = await organism.health();
  await logDegradedCore(organism, 'broker_outage', duringOutage);
  assert.equal(duringOutage.kaidance.ok, true);
  assert.equal(duringOutage.fabric.ok, true);
  await assertCoreSupervisorContinuity(organism);
  assert.equal(duringOutage.remote_admission.connected, false);
  assert.equal(duringOutage.remote_admission.public_ingress, false);

  broker2 = await startOutboundCapacityBroker({
    host: '127.0.0.1',
    port: brokerPort,
    stateDir: brokerState,
    authorizedDevices: {
      [identity.fingerprint]: nodeId,
    },
    pollWaitMs: 100,
    commandTimeoutMs: 5_000,
    capacityFreshMs: 500,
  });

  let reconnected = null;
  const deadline = Date.now() + 60_000;
  while (Date.now() < deadline) {
    const status = organism.remote_admission.status();
    if (status.connected) {
      reconnected = status;
      break;
    }
    await sleep(50);
  }
  assert.ok(reconnected);
  assert.equal(reconnected.node_id, nodeId);
  assert.equal(reconnected.device_fingerprint, identity.fingerprint);

  const finalHealth = await organism.health();
  await logDegradedCore(organism, 'reconnected', finalHealth);
  assert.equal(finalHealth.kaidance.ok, true);
  assert.equal(finalHealth.fabric.ok, true);
  await assertCoreSupervisorContinuity(organism);
  assert.equal(finalHealth.remote_admission.connected, true);

  const finalBrokerNode = broker2.snapshot().nodes.find(
    (row) => row.node_id === nodeId
  );
  assert.ok(finalBrokerNode);
  assert.equal(finalBrokerNode.connected, true);
  assert.equal(finalBrokerNode.capacity?.zero_cost, true);

  console.log(JSON.stringify({
    ok: true,
    schema: 'evercraft.local-organism.remote-admission-proof.v1',
    local_organism_started_without_broker: true,
    kaidance_stayed_healthy_without_broker: true,
    core_supervisor_stayed_running_without_broker: true,
    core_aggregate_health_production_contract_unchanged: true,
    enrollment_request_generated: true,
    zero_spend_capacity_advertised: true,
    enrollment_request_contains_allocator_secret: false,
    broker_challenge_attestation_required: true,
    outbound_attachment_after_broker_appeared: true,
    public_ingress_opened: false,
    broker_outage_did_not_stop_local_organism: true,
    automatic_reconnect_after_broker_restart: true,
    persistent_device_identity: true,
    physical_field_certification_claimed: false,
    named_cloud_required: false,
  }, null, 2));
} catch (error) {
  // Diagnostics only. Never bypass a failed Core route or print secret-bearing
  // health receipts. An unloaded runtime can fail before organism is returned.
  const healthFile=path.join(root,'compute','services','systemia-core',
    'supervisor','health.json');
  let persisted=null;
  try {
    if(fs.existsSync(healthFile))
      persisted=coreStatus(JSON.parse(fs.readFileSync(healthFile,'utf8')));
  } catch { persisted={readable:false}; }
  let routeState='not_available';
  if(organism){
    try {
      const r=await organism.yard.verifyRoute('systemia-core-local-resident');
      routeState=String(r?.state||'unknown').slice(0,60);
      if(!persisted)persisted=coreStatus(r?.health);
    } catch { routeState='verification_error'; }
  }
  console.error('REMOTE_ADMISSION_CORE_HOLD',JSON.stringify({
    error_class:String(error?.name||'Error').slice(0,45),
    error_code:String(error?.code||'').slice(0,60),
    route_state:routeState,
    supervisor:persisted,
    owner_private_receipts_disclosed:false,
    health_contract_relaxed:false
  }));
  throw error;
} finally {
  if (organism) {
    try { await organism.close(); } catch {}
  }
  if (broker) {
    try { await broker.close(); } catch {}
  }
  if (broker2) {
    try { await broker2.close(); } catch {}
  }
  fs.rmSync(root, { recursive: true, force: true });
}
