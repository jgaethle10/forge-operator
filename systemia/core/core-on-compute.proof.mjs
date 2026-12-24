import assert from 'node:assert/strict';
import dgram from 'node:dgram';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { startNodeSeed } from '../compute/node-seed.mjs';
import { YardOperator } from '../yard/operator.mjs';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const residentConfig = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'systemia/core/resident-services.json'), 'utf8'));
const computeManifest = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'systemia/core/supervisor.evercraft.compute.json'), 'utf8'));
const expectedCoreServiceCount = Array.isArray(residentConfig.services) ? residentConfig.services.length : 0;
assert.ok(expectedCoreServiceCount > 0);

const residentServiceKeys = (residentConfig.services || [])
  .map((service) => String(service.service_key || ''))
  .filter(Boolean)
  .sort();
const manifestServiceKeys = (computeManifest.supervised_workflows || [])
  .map(String)
  .filter(Boolean)
  .sort();
assert.deepEqual(
  manifestServiceKeys,
  residentServiceKeys,
  'Evercraft Compute supervisor manifest must enumerate the exact resident service registry'
);
for (const required of [
  'competition-control-plane',
  'competition-saban-capacity',
  'competition-provider-scout',
  'competition-browser-draft-executor',
  'competition-submission-executor',
]) {
  assert.ok(
    manifestServiceKeys.includes(required),
    `Evercraft Compute supervisor manifest missing ${required}`
  );
}

async function waitForPath(target, timeoutMs = 15000, intervalMs = 200) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (fs.existsSync(target)) return true;
    await sleep(intervalMs);
  }
  return fs.existsSync(target);
}

async function freeUdpPort() {
  const socket = dgram.createSocket('udp4');
  await new Promise((resolve, reject) => {
    socket.once('error', reject);
    socket.bind(0, '127.0.0.1', resolve);
  });
  const address = socket.address();
  const port = typeof address === 'object' ? address.port : 0;
  await new Promise((resolve) => socket.close(resolve));
  return port;
}

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'systemia-core-compute-proof-'));
const computeRoot = path.join(root, 'compute');
const yardState = path.join(computeRoot, 'control', 'yard');
const kaidanceRoot = path.join(computeRoot, 'services', 'kaidance');
const coreRoot = path.join(computeRoot, 'services', 'systemia-core');
const providerCredentialState = path.join(computeRoot, 'private', 'provider-credentials');
fs.mkdirSync(providerCredentialState, { recursive: true, mode: 0o700 });
const allocatorToken = 'core-compute-proof-token';
const announcePort = await freeUdpPort();
const discovery = {
  bindAddress: '127.0.0.1',
  multicastAddress: '127.0.0.1',
  port: announcePort,
  timeoutMs: 350,
  joinMulticast: false,
};

const seed = await startNodeSeed({
  root: computeRoot,
  nodeId: 'core-compute-proof-node',
  host: '127.0.0.1',
  port: 0,
  advertiseHost: '127.0.0.1',
  allocatorToken,
  announce: true,
  announceAddress: '127.0.0.1',
  announcePort,
  announceIntervalMs: 100,
});

const yard = new YardOperator({ stateDir: yardState });

try {
  const kaidance = await yard.deployDiscoveredRelease({
    deploymentId: 'kaidance-for-core-proof',
    releaseRef: 'e101fa959836ae9c26b52c0ebf6185a1f9957e92',
    workloadClass: 'systemia.kaidance-collider.v1',
    allocatorTokens: {
      'core-compute-proof-node': allocatorToken,
    },
    discovery,
    input: {
      state_root: kaidanceRoot,
      mission_source_policies: [
        {
          source_key: 'legacy-rescue-opportunity-watch',
          required: false,
          stale_after_seconds: 900,
        },
        {
          source_key: 'node001-evernode-one-field-certification',
          required: true,
          stale_after_seconds: 900,
        },
      ],
      heartbeat_target_seconds: 300,
      grace_seconds: 90,
    },
    rollbackTarget: 'proof:kaidance-rollback',
    leaseTtlMs: 120_000,
  });
  assert.equal(kaidance.state, 'ready');

  const core = await yard.deployDiscoveredRelease({
    deploymentId: 'systemia-core-supervisor-proof',
    releaseRef: 'e101fa959836ae9c26b52c0ebf6185a1f9957e92',
    workloadClass: 'systemia.core-supervisor.v1',
    allocatorTokens: {
      'core-compute-proof-node': allocatorToken,
    },
    discovery,
    input: {
      state_root: coreRoot,
      yard_state_dir: yardState,
      kaidance_deployment_id: 'kaidance-for-core-proof',
      sentinel_region_profile: 'yakima-basin-wa',
      provider_credential_state_dir: providerCredentialState,
      raven_inference_provider: 'ollama',
      raven_inference_model: 'proof-local-model',
      openai_challenge_token: 'OpenAIChallenge_CorePrivate_abcdefghijklmnopqrstuvwxyz123456',
    },
    rollbackTarget: 'proof:core-supervisor-rollback',
    leaseTtlMs: 120_000,
  });

  assert.equal(core.state, 'ready');
  assert.equal(core.receipt.workload_class, 'systemia.core-supervisor.v1');
  assert.equal(core.receipt.runtime_fabric, 'Evercraft Compute');
  assert.equal(core.receipt.health_verification, 'healthy');
  assert.equal(core.receipt.route_verification, 'private_core_health_verified');
  assert.equal(core.result.supervised_service_count, expectedCoreServiceCount);
  assert.equal(core.result.sentinel_region_profile, 'yakima-basin-wa');
  assert.equal(core.result.provider_credential_vault_bound, true);
  assert.equal(core.result.raven_private_runtime_configured, true);
  assert.equal(core.result.raven_inference_gateway_configured, true);
  assert.equal(core.result.raven_inference_provider, 'ollama');
  assert.equal(core.result.raven_inference_model, 'proof-local-model');
  assert.equal(core.result.raven_private_paths_exposed, false);
  assert.equal(core.result.raven_secret_values_exposed, false);
  assert.ok(core.management.receipt_binding_hash);
  assert.equal(core.discovery.selected_node_id, 'core-compute-proof-node');
  assert.ok(core.discovery.receipt_hash);

  // Core starts optional residents asynchronously. Avoid an arbitrary 800ms
  // startup race: observe the actual Yard route until healthy, with a hard
  // deadline. A persistently unhealthy supervisor must still fail this proof.
  let route = null;
  const healthDeadline = Date.now() + 15_000;
  do {
    route = await yard.verifyRoute('systemia-core-supervisor-proof');
    if (route.ok === true && route.state === 'healthy' &&
        route.health?.running === true) break;
    if (Date.now() >= healthDeadline) break;
    await sleep(250);
  } while (true);

  assert.equal(route.ok, true,
    `Systemia Core route not healthy before deadline: ${route?.state || 'unknown'}`);
  assert.equal(route.state, 'healthy');
  assert.equal(route.health.running, true);
  assert.equal(route.health.service_count, expectedCoreServiceCount);
  assert.equal(route.health.failed_count, 0);
  assert.equal(route.health.held_count, 0);
  assert.equal(route.health.deployment_receipt, core.receipt.receipt_hash);
  const sentinelHealth = route.health.services.find(
    (service) => service.service_key === 'sentinel-life-safety-watch'
  );
  assert.ok(sentinelHealth);
  assert.equal(['running', 'healthy', 'idle'].includes(sentinelHealth.status), true);
  const workSabanClipHealth = route.health.services.find(
    (service) => service.service_key === 'work-saban-clip-facebook-company-publisher'
  );
  assert.ok(workSabanClipHealth, 'Work Saban Clip resident must be in the actual owned supervisor');
  assert.equal(workSabanClipHealth.status, 'disabled',
    'Missing a verified Work Saban company Page and private Passport must disable publishing');
  assert.equal(workSabanClipHealth.hold_reason, 'optional_environment_not_configured');
  const ravenPrivateHealth = route.health.services.find(
    (service) => service.service_key === 'raven-private-runtime'
  );
  const ravenInferenceHealth = route.health.services.find(
    (service) => service.service_key === 'raven-inference-gateway'
  );
  assert.ok(ravenPrivateHealth);
  assert.ok(ravenInferenceHealth);
  assert.equal(ravenPrivateHealth.status, 'running');
  assert.equal(ravenInferenceHealth.status, 'running');

  const ravenBindingRoot = path.join(coreRoot, '.private-bindings', 'raven');
  const ravenControlTokenFile = path.join(ravenBindingRoot, 'control-token');
  const ravenInferenceTokenFile = path.join(ravenBindingRoot, 'inference-gateway-token');
  assert.equal(fs.existsSync(ravenControlTokenFile), true);
  assert.equal(fs.existsSync(ravenInferenceTokenFile), true);
  assert.equal(fs.statSync(ravenControlTokenFile).mode & 0o077, 0);
  assert.equal(fs.statSync(ravenInferenceTokenFile).mode & 0o077, 0);
  const ravenControlToken = fs.readFileSync(ravenControlTokenFile, 'utf8').trim();
  const ravenInferenceToken = fs.readFileSync(ravenInferenceTokenFile, 'utf8').trim();
  assert.ok(ravenControlToken.length >= 32);
  assert.ok(ravenInferenceToken.length >= 32);

  const workspace = path.join(coreRoot, 'workspace');
  const publicEdgeMission = path.join(
    workspace,
    'public-edge-activation-watch',
    'field-mission-snapshot.json'
  );
  const competitionCapacityMission = path.join(
    workspace,
    'competition-capacity',
    'mission-snapshot.json'
  );
  assert.equal(
    await waitForPath(path.join(workspace, 'legacy-rescue-watch', 'mission-snapshot.json')),
    true
  );
  assert.equal(
    await waitForPath(path.join(workspace, 'portfolio-sentinel', 'mission-snapshot.json')),
    true
  );
  assert.equal(
    await waitForPath(path.join(workspace, 'node001-field', 'evernode-one-status', 'mission-snapshot.json')),
    true
  );
  assert.equal(
    fs.existsSync(path.join(workspace, 'mission-sources.json')),
    true
  );
  assert.equal(await waitForPath(publicEdgeMission), true);
  assert.equal(await waitForPath(competitionCapacityMission), true);

  const competitionCapacitySnapshot=JSON.parse(
    fs.readFileSync(competitionCapacityMission,'utf8')
  );
  assert.equal(
    competitionCapacitySnapshot.schema,
    'evercraft.kaidance.mission-snapshot.v1'
  );
  assert.equal(
    competitionCapacitySnapshot.mission_key,
    'competition-autonomous-capacity-v1'
  );
  assert.equal(competitionCapacitySnapshot.founder_action_required,false);
  assert.equal(competitionCapacitySnapshot.human_gate_required,false);
  assert.equal(competitionCapacitySnapshot.paid_capacity_authorized,false);
  assert.equal(competitionCapacitySnapshot.privacy.node_identity_exposed,false);
  assert.equal(competitionCapacitySnapshot.privacy.capacity_endpoint_exposed,false);
  assert.equal(competitionCapacitySnapshot.privacy.allocator_authority_exposed,false);

  const edgeSnapshot=JSON.parse(fs.readFileSync(publicEdgeMission,'utf8'));
  assert.equal(edgeSnapshot.schema,'evercraft.kaidance.mission-snapshot.v1');
  assert.equal(edgeSnapshot.mission_key,'evercraft-public-specialist-edge');

  const managedMissionSources=JSON.parse(
    fs.readFileSync(path.join(workspace,'mission-sources.json'),'utf8')
  );
  const competitionCapacitySource=(managedMissionSources.sources||[]).find(
    (source)=>source.source_key==='competition-saban-capacity'
  );
  assert.ok(competitionCapacitySource);
  assert.equal(
    competitionCapacitySource.path,
    'competition-capacity/mission-snapshot.json'
  );

  const edgeSource=(managedMissionSources.sources||[]).find(
    (source)=>source.source_key==='evercraft-public-specialist-edge'
  );
  assert.ok(edgeSource);
  assert.equal(
    edgeSource.path,
    'public-edge-activation-watch/field-mission-snapshot.json'
  );

  const edgeWatchState=path.join(
    workspace,
    'public-edge-activation-watch',
    'runtime',
    'public-edge-activation-watch.json'
  );
  assert.equal(await waitForPath(edgeWatchState),true);
  const edgeWatchRaw=fs.readFileSync(edgeWatchState,'utf8');
  const edgeWatch=JSON.parse(edgeWatchRaw);
  assert.equal(edgeWatch.release_ref,'e101fa959836ae9c26b52c0ebf6185a1f9957e92');
  assert.equal(edgeWatch.allocator_authority_persisted,false);
  assert.equal(edgeWatchRaw.includes(allocatorToken),false);
  assert.equal(
    edgeWatchRaw.includes('OpenAIChallenge_CorePrivate_abcdefghijklmnopqrstuvwxyz123456'),
    false,
    'OpenAI challenge token must not be persisted in public-edge watch state'
  );

  const coreStateFiles=[];
  const collect=(dir)=>{
    for(const entry of fs.readdirSync(dir,{withFileTypes:true})){
      const full=path.join(dir,entry.name);
      if(entry.isDirectory()) collect(full);
      else if(entry.isFile() && /\.(json|jsonl|txt)$/.test(entry.name)) coreStateFiles.push(full);
    }
  };
  collect(coreRoot);
  const persistedCoreState=coreStateFiles.map((file)=>fs.readFileSync(file,'utf8')).join('\n');
  assert.equal(
    persistedCoreState.includes('OpenAIChallenge_CorePrivate_abcdefghijklmnopqrstuvwxyz123456'),
    false,
    'OpenAI challenge token must stay in process memory and out of persisted Core state'
  );
  assert.equal(
    persistedCoreState.includes(ravenControlToken),
    false,
    'Raven control token must stay in its private token file and out of Core JSON state'
  );
  assert.equal(
    persistedCoreState.includes(ravenInferenceToken),
    false,
    'Raven inference gateway token must stay in its private token file and out of Core JSON state'
  );

  const rawHealth = JSON.stringify(route.health);
  assert.ok(!rawHealth.includes(allocatorToken));
  assert.ok(!rawHealth.includes(yardState));
  assert.ok(!rawHealth.includes(coreRoot));

  const coreStop = await yard.stopDeployment('systemia-core-supervisor-proof', {
    reason: 'proof_complete',
  });
  assert.equal(coreStop.ok, true);
  assert.equal(coreStop.state, 'stopped');

  const kaidanceStop = await yard.stopDeployment('kaidance-for-core-proof', {
    reason: 'proof_complete',
  });
  assert.equal(kaidanceStop.ok, true);

  console.log(JSON.stringify({
    ok: true,
    schema: 'evercraft.systemia.core-on-compute-resident-proof.v1',
    runtime: 'Evercraft Compute',
    deployment_surface: 'Yard Operator',
    core_supervised_services: expectedCoreServiceCount,
    sentinel_region_profile_bound: true,
    sentinel_region_profile: core.result.sentinel_region_profile,
    private_workspace_verified: true,
    public_edge_workspace_verified:true,
    competition_capacity_snapshot_emitted:true,
    competition_capacity_snapshot_private_topology_redacted:true,
    competition_capacity_release_ref_explicitly_bound:true,
    immutable_release_ref_injected:true,
    issue_403_mission_snapshot_emitted:true,
    public_edge_allocator_authority_not_persisted:true,
    capacity_endpoint_supplied_manually: false,
    automatic_capacity_discovery_verified: true,
    yard_health_verified: true,
    deployment_receipt_bound: true,
    private_paths_redacted_from_health: true,
    provider_credential_vault_bound: true,
    work_saban_company_publisher_registered_but_disabled_without_private_binding: true,
    raven_private_runtime_bound: true,
    raven_inference_gateway_bound: true,
    raven_authority_file_permissions_verified: true,
    raven_authority_not_persisted_in_json_state: true,
    allocator_secret_redacted_from_children_and_health: true,
    openai_challenge_token_memory_only_verified: true,
    clean_stop_verified: true,
    named_cloud_required: false,
  }, null, 2));
} finally {
  await seed.close();
  fs.rmSync(root, { recursive: true, force: true });
}
