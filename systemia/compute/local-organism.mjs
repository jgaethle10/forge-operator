#!/usr/bin/env node
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash, randomBytes } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { startNodeSeed } from './node-seed.mjs';
import { createResidentFabricCredentialProvider } from './fabric-resident-credentials.mjs';
import { YardOperator } from '../yard/operator.mjs';
import { RemoteAdmissionKeeper } from './remote-admission-keeper.mjs';
import { prepareNativeBrowserRuntime } from '../evercraft-web/browser-worker/native-runtime.mjs';

const MODULE_FILE = fileURLToPath(import.meta.url);
const CODE_ROOT = path.resolve(path.dirname(MODULE_FILE), '../..');

const sha = (value) => createHash('sha256').update(
  typeof value === 'string' ? value : JSON.stringify(value)
).digest('hex');

function arg(name, fallback = null) {
  const i = process.argv.indexOf(name);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}

function atomicJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(value, null, 2) + '\n', { mode: 0o600 });
  fs.renameSync(tmp, file);
}

function loadOrCreateSecret(file) {
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  if (!fs.existsSync(file)) {
    fs.writeFileSync(file, randomBytes(32).toString('hex') + '\n', { mode: 0o600 });
  }
  return fs.readFileSync(file, 'utf8').trim();
}

function sourceReleaseRef() {
  const explicit = String(process.env.EVERCRAFT_RELEASE_REF || '').trim();
  if (/^[a-f0-9]{40}$/i.test(explicit)) return explicit;
  try {
    const value = execFileSync('git', ['rev-parse', 'HEAD'], {
      cwd: CODE_ROOT,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
    if (/^[a-f0-9]{40}$/i.test(value)) return value;
  } catch {}
  const files = [
    'systemia/compute/runtime-node.mjs',
    'systemia/compute/node-seed.mjs',
    'systemia/compute/remote-operator.mjs',
    'systemia/network/outbound-node-agent.mjs',
    'systemia/yard/operator.mjs',
    'systemia/core/resident-supervisor.mjs',
    'systemia/collider/runtime.mjs',
  ];
  const digest = createHash('sha256');
  for (const rel of files) {
    const file = path.join(CODE_ROOT, rel);
    digest.update(rel);
    digest.update(fs.readFileSync(file));
  }
  return digest.digest('hex').slice(0, 40);
}

function nodeIdDefault() {
  return `chromebook-${os.hostname().replace(/[^a-zA-Z0-9._-]/g, '-')}`;
}

// The owner-bound NodeSeed identity must survive releases and host label changes.
// Never replace the enrolled device ID with a generated fallback during upgrade.
export function resolveLocalOrganismNodeId(cliNodeId = null, envNodeId = process.env.EVERCRAFT_LOCAL_ORGANISM_NODE_ID) {
  return cliNodeId || envNodeId || nodeIdDefault();
}

// Dynamic by default; explicit stable port is owner configuration, not ingress authorization.
export function resolveFabricLoopbackPort(value = 0) {
  if (typeof value !== 'number' && typeof value !== 'string') {
    throw new Error('invalid Fabric loopback port');
  }
  if (!/^(0|[1-9][0-9]{0,4})$/.test(String(value))) {
    throw new Error('invalid Fabric loopback port');
  }
  const port = Number(value);
  if (port !== 0 && (port < 1024 || port > 65535 || port === 8787)) {
    throw new Error('invalid Fabric loopback port');
  }
  return port;
}

// General MCP health is deliberately insufficient for explicitly requested
// Visual write admission. Do not serialize the capability or its fingerprints.
export function checkTrustedVisualWriteAdmission({route,record,capability,port}={}){
 try{
  const h=route?.health;
  if(!Number.isInteger(port)||port<1024||port>65535||port===8787||
     record?.result?.local_url!=='http://127.0.0.1:'+port||
     route?.state!=='public_route_unbound'||route?.local_health_ok!==true||
     !record?.result?.instance_id||h?.instance_id!==record.result.instance_id||
     !record?.receipt?.receipt_hash||h?.deployment_receipt_ref!==record.receipt.receipt_hash||
     h?.visual_writer_mode!=='trusted_write'||h?.visual_writer_authority!=='held'||
     h?.visual_write_admission!=='admitted'||h?.visual_write_phase!=='ready'||
     h?.visual_write_in_process_only!==true||h?.visual_desk_ingest_ready!==false||
     h?.visual_desk_ready!==false||record?.public_route?.verified===true||
     typeof capability?.state!=='function'||typeof capability?.materialize!=='function'||typeof capability?.commit!=='function')return false;
  const state=capability.state();
  return state?.status==='ready'&&state?.canWrite===true&&state?.authority==='held'&&state?.publicationAuthority===false;
 }catch{return false;}
}

// Startup evidence only: ordinary health is not a current grant attestation.
export function checkTrustedVisualPresentationAdmission({route,record,port,galleryRequired=false}={}){
 const h=route?.health;
 return Number.isInteger(port)&&port>=1024&&port<=65535&&port!==8787&&
  record?.result?.local_url==='http://127.0.0.1:'+port&&route?.state==='public_route_unbound'&&
  route?.local_health_ok===true&&Boolean(record?.result?.instance_id)&&h?.instance_id===record.result.instance_id&&
  Boolean(record?.receipt?.receipt_hash)&&h?.deployment_receipt_ref===record.receipt.receipt_hash&&
  record?.public_route?.verified!==true&&h?.visual_writer_mode==='signed_presented'&&
  h?.visual_writer_authority==='held'&&h?.visual_signed_delivery_admission==='presented_delivery_admitted'&&
  h?.visual_signed_delivery_session_admitted===true&&h?.visual_signed_presentation_session_admitted===true&&
  h?.visual_signed_delivery_scope==='loopback_only_no_publication'&&h?.visual_desk_ingest_ready===false&&
  h?.visual_desk_ready===false&&h?.visual_write_in_process_only===false&&
  (!galleryRequired||h?.visual_signed_derivative_gallery_session_admitted===true);
}
async function verifyPresentedCatalog(port,trust){
 try{
  const expected=trust?.catalogGrant?.body?.catalogSha256;
  if(typeof expected!=='string'||!/^[a-f0-9]{64}$/.test(expected))return false;
  const res=await fetch('http://127.0.0.1:'+port+'/visuals/index.json',{redirect:'error',signal:AbortSignal.timeout(5000)});
  const length=Number(res.headers.get('content-length'));
  if(res.status!==200||res.headers.get('content-type')!=='application/json; charset=utf-8'||!Number.isSafeInteger(length)||length<1||length>1024*1024){await res.body?.cancel();return false;}
  const reader=res.body.getReader(),digest=createHash('sha256');let total=0;
  try{
   while(true){const {done,value}=await reader.read();if(done)break;total+=value.byteLength;if(total>length)return false;digest.update(value);}
   return total===length&&digest.digest('hex')===expected;
  }finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
 }catch{return false;}
}

// Read back the fixed generated gallery routes, without relying on health alone.
async function verifyPresentedGallery(port,trust){
 try{
  const expected=trust?.derivativeGalleryTrust?.galleryGrant?.body?.gallerySha256;
  if(typeof expected!=='string'||!/^[a-f0-9]{64}$/.test(expected))return false;
  const routes=['/visuals/derivatives/gallery/','/visuals/derivatives/gallery/managed/','/visuals/derivatives/gallery/standalone/'];
  const entries=[];
  for(const route of routes){
   const res=await fetch('http://127.0.0.1:'+port+route,{redirect:'error',signal:AbortSignal.timeout(5000)});
   const length=Number(res.headers.get('content-length'));
   if(res.status!==200||res.headers.get('content-type')!=='text/html; charset=utf-8'||res.headers.get('cross-origin-resource-policy')!=='same-origin'||
    res.headers.get('content-security-policy')!=="default-src 'none'; script-src 'none'; img-src 'self'; sandbox allow-same-origin; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"||
    !Number.isSafeInteger(length)||length<1||length>1024*1024){await res.body?.cancel();return false;}
   const reader=res.body.getReader(),digest=createHash('sha256');let total=0;
   try{
    while(true){const {done,value}=await reader.read();if(done)break;total+=value.byteLength;if(total>length)return false;digest.update(value);}
    if(total!==length)return false;
    entries.push({route,bytes:total,sha256:digest.digest('hex')});
   }finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
  }
  return createHash('sha256').update(JSON.stringify({schema:'evercraft.visual-derivative-gallery-manifest.v1',entries})).digest('hex')===expected;
 }catch{return false;}
}

export async function startLocalOrganism({
  root,
  nodeId = nodeIdDefault(),
  releaseRef = sourceReleaseRef(),
  heartbeatTargetSeconds = 300,
  graceSeconds = 90,
  remoteBrokerUrl = '',
  remoteAdmissionRetryMs = 5_000,
  remoteOperatorEnabled = false,
  clipEpsIngressUrl = '',
  clipSharedSecretFile = '',
  ravenInferenceProvider = '',
  ravenInferenceModel = '',
  ravenProviderCredentialStateDir = '',
  ravenOllamaOrigin = '',
  // Explicitly requested owner-controlled admission; off by default.
  leilandObservatory = null,
  companyHeartbeatEnabled = false,
  zeroSpendCapacity = true,
  fabricLoopbackPort = 0,
  fabricEdgeCredentialsEnabled = false,
  fabricCommercialIntakeMode = 'legacy',
  fabricFaieWriterMode = 'legacy',
  fabricVisualWriterMode = 'legacy',
  fabricVisualStateDir = '',
  fabricVisualOrigin = '',
  fabricVisualExpectedFingerprint = '',
  fabricVisualPresentedTrust = null,
  fabricVisualWriteTrust = null,
  fabricVisualWriterLockOptions = undefined,
  nativeBrowserBootstrap = true,
  nativeBrowserPreparer = prepareNativeBrowserRuntime,
  placementLabels = ['opportunistic', 'private', 'outbound-only', 'personal-compute', 'persistent-storage'],
} = {}) {
  if (!root) throw new Error('root is required');
  if (!/^[a-f0-9]{40}$/i.test(String(releaseRef || ''))) {
    throw new Error('releaseRef must be a 40-character immutable source reference');
  }

  if (!['legacy','standby','exclusive'].includes(fabricCommercialIntakeMode)) throw Error('commercial_intake_mode_invalid');
  if (!['legacy','standby','exclusive'].includes(fabricFaieWriterMode)) throw Error('faie_writer_mode_invalid');
  if (!['legacy','standby','recovered_readonly','trusted_write','signed_presented'].includes(fabricVisualWriterMode)) throw Error('visual_writer_mode_invalid');
  const fabricPort = resolveFabricLoopbackPort(fabricLoopbackPort);
  if(fabricVisualWriterMode==='trusted_write'&&fabricPort===0)throw Error('visual_write_port_required');
  if(fabricVisualWriterMode==='trusted_write'&&!fabricVisualWriteTrust)throw Error('visual_write_trust_required');
  if(fabricVisualWriterMode==='signed_presented'&&fabricPort===0)throw Error('visual_presented_port_required');
  if(fabricVisualWriterMode==='signed_presented'&&!fabricVisualPresentedTrust)throw Error('visual_presented_trust_required');
  const presentedTrust=fabricVisualWriterMode==='signed_presented'?structuredClone(fabricVisualPresentedTrust):null;
  const galleryRequired=Boolean(presentedTrust&&Object.hasOwn(presentedTrust,'derivativeGalleryTrust'));
  if(galleryRequired&&!presentedTrust.derivativeGalleryTrust?.galleryGrant)throw Error('visual_gallery_trust_required');
  const organismRoot = path.resolve(root);
  const residentFabricCredentialProvider = createResidentFabricCredentialProvider({
    root: organismRoot, port: fabricPort, enabled: fabricEdgeCredentialsEnabled,
  });
  const computeRoot = path.join(organismRoot, 'compute');
  const controlRoot = path.join(computeRoot, 'control');
  const yardState = path.join(controlRoot, 'yard');
  const kaidanceRoot = path.join(computeRoot, 'services', 'kaidance');
  const coreRoot = path.join(computeRoot, 'services', 'systemia-core');
  const secretFile = path.join(organismRoot, '.secrets', 'allocator-token');
  const allocatorToken = loadOrCreateSecret(secretFile);
  const remoteOperatorState = path.join(controlRoot, 'remote-operator');

  fs.mkdirSync(organismRoot, { recursive: true, mode: 0o700 });

  const browserRuntimeStateDir = path.join(organismRoot, 'browser-runtime');
  const browserBootstrapFile = path.join(browserRuntimeStateDir, 'bootstrap.json');
  let nativeBrowser = {
    schema: 'evercraft.browser.native-runtime-preflight.v1',
    ready: false,
    mode: 'native_user_playwright',
    install_attempted: false,
    install_state: 'disabled',
    reason: 'native_browser_bootstrap_disabled',
    browserRuntimeFactory: null,
  };
  if (nativeBrowserBootstrap === true && typeof nativeBrowserPreparer === 'function') {
    const bootstrapStartedAt = new Date().toISOString();
    atomicJson(browserBootstrapFile, {
      schema: 'evercraft.browser.native-bootstrap-state.v1',
      state: 'preparing',
      release_ref: releaseRef,
      authority: 'user_space_only',
      root_privileges_used: false,
      system_package_manager_used: false,
      started_at: bootstrapStartedAt,
      updated_at: bootstrapStartedAt,
    });
    try {
      nativeBrowser = await nativeBrowserPreparer({
        sourceDir: path.join(
          CODE_ROOT,
          'systemia',
          'evercraft-web',
          'browser-worker'
        ),
        stateDir: browserRuntimeStateDir,
        allowInstall: true,
      });
    } catch (error) {
      nativeBrowser = {
        schema: 'evercraft.browser.native-runtime-preflight.v1',
        ready: false,
        mode: 'native_user_playwright',
        install_attempted: false,
        install_state: 'failed',
        reason: String(error?.message || error).slice(0, 800),
        browserRuntimeFactory: null,
      };
    }
    const bootstrapFinishedAt = new Date().toISOString();
    atomicJson(browserBootstrapFile, {
      schema: 'evercraft.browser.native-bootstrap-state.v1',
      state: nativeBrowser.ready === true ? 'ready' : 'held',
      release_ref: releaseRef,
      native_browser_ready: nativeBrowser.ready === true,
      preflight_receipt_hash: nativeBrowser.receipt_hash || null,
      install_attempted: nativeBrowser.install_attempted === true,
      install_state: nativeBrowser.install_state || null,
      reason: nativeBrowser.ready === true ? null : nativeBrowser.reason || null,
      authority: 'user_space_only',
      root_privileges_used: false,
      system_package_manager_used: false,
      started_at: bootstrapStartedAt,
      updated_at: bootstrapFinishedAt,
    });
  }

  let admittedClipSecretFile = '';
  const sourceClipSecretFile = String(clipSharedSecretFile || '').trim();
  if (sourceClipSecretFile) {
    const source = path.resolve(sourceClipSecretFile);
    const secret = fs.readFileSync(source, 'utf8').trim();
    if (!secret) throw new Error('clip shared secret file is empty');
    const bindingDir = path.join(computeRoot, '.private-bindings');
    fs.mkdirSync(bindingDir, { recursive: true, mode: 0o700 });
    admittedClipSecretFile = path.join(bindingDir, 'clip-shared-secret');
    fs.writeFileSync(admittedClipSecretFile, secret + '\n', { mode: 0o600 });
  }

  const seed = await startNodeSeed({
    root: computeRoot,
    nodeId,
    host: '127.0.0.1',
    port: 0,
    advertiseHost: '127.0.0.1',
    allocatorToken,
    placementLabels,
    zeroCost: zeroSpendCapacity === true,
    residentFabricCredentialProvider,
    residentSourceReleaseRef: releaseRef,
    residentCommercialIntakeMode: fabricCommercialIntakeMode,
    residentFaieWriterMode: fabricFaieWriterMode,
    residentVisualWriterMode: fabricVisualWriterMode,
    residentVisualStateDir: fabricVisualStateDir,
    residentVisualOrigin: fabricVisualOrigin,
    residentVisualExpectedFingerprint: fabricVisualExpectedFingerprint,
    residentVisualPresentedTrust: presentedTrust,
    residentVisualPresentedPort: fabricPort,
    residentVisualWriteTrust: fabricVisualWriteTrust,
    residentVisualWritePort: fabricPort,
    residentVisualWriterLockOptions: fabricVisualWriterLockOptions,
    browserRuntimeFactory:
      nativeBrowser.ready === true &&
      typeof nativeBrowser.browserRuntimeFactory === 'function'
        ? nativeBrowser.browserRuntimeFactory
        : null,
    remoteOperatorRoots: remoteOperatorEnabled ? {
      home: os.homedir(),
      evercraft: CODE_ROOT,
      state: organismRoot,
    } : null,
    remoteOperatorStateDir: remoteOperatorEnabled ? remoteOperatorState : '',
    announce: false,
  });

  const yard = new YardOperator({ stateDir: yardState });
  let kaidance = null;
  let core = null;
  let fabric = null;
  let remoteAdmission = null;

  try {
    kaidance = await yard.deployRelease({
      deploymentId: 'kaidance-local-resident',
      releaseRef,
      workloadClass: 'systemia.kaidance-collider.v1',
      capacityEndpoint: seed.endpoint,
      allocatorToken,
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
        heartbeat_target_seconds: heartbeatTargetSeconds,
        grace_seconds: graceSeconds,
      },
      rollbackTarget: 'local-organism:kaidance-previous',
      leaseTtlMs: 3_600_000,
    });
    yard.startContinuityKeeper('kaidance-local-resident', {
      leaseTtlMs: 3_600_000,
      renewEveryMs: 1_800_000,
      checkpointEveryMs: 60_000,
    });

    core = await yard.deployRelease({
      deploymentId: 'systemia-core-local-resident',
      releaseRef,
      workloadClass: 'systemia.core-supervisor.v1',
      capacityEndpoint: seed.endpoint,
      allocatorToken,
      input: {
        state_root: coreRoot,
        yard_state_dir: yardState,
        kaidance_deployment_id: 'kaidance-local-resident',
        // Only owner-approved activation; existing Systemia Core supervisor owns this cadence.
        company_heartbeat_enabled: companyHeartbeatEnabled === true,
        clip_eps_ingress_url: String(clipEpsIngressUrl || '').trim(),
        clip_shared_secret_file: admittedClipSecretFile,
        raven_inference_provider: String(ravenInferenceProvider || '').trim(),
        raven_inference_model: String(ravenInferenceModel || '').trim(),
        provider_credential_state_dir: String(ravenProviderCredentialStateDir || '').trim(),
        raven_ollama_origin: String(ravenOllamaOrigin || '').trim(),
        ...(leilandObservatory ? {leiland_observatory:leilandObservatory} : {}),
      },
      rollbackTarget: 'local-organism:core-previous',
      leaseTtlMs: 3_600_000,
    });
    yard.startLeaseKeeper('systemia-core-local-resident', {
      ttlMs: 3_600_000,
      renewEveryMs: 1_800_000,
    });

    fabric = await yard.deployRelease({
      deploymentId: 'evercraft-fabric-local-resident',
      releaseRef,
      workloadClass: 'systemia.fabric-local-mcp.v1',
      capacityEndpoint: seed.endpoint,
      allocatorToken,
      input: { port: fabricPort },
      rollbackTarget: 'local-organism:fabric-previous',
      leaseTtlMs: 3_600_000,
    });
    if (fabricPort !== 0 && fabric.result.local_url !== 'http://127.0.0.1:' + fabricPort) {
      throw new Error('Fabric stable loopback origin mismatch');
    }
    yard.startLeaseKeeper('evercraft-fabric-local-resident', {
      ttlMs: 3_600_000,
      renewEveryMs: 1_800_000,
    });

    const kaidanceRoute = await yard.verifyRoute('kaidance-local-resident');
    const coreRoute = await yard.verifyRoute('systemia-core-local-resident');
    const fabricRoute = await yard.verifyRoute('evercraft-fabric-local-resident');
    const fabricLocalHealthy =
      fabricRoute.ok === true ||
      (
        fabricRoute.state === 'public_route_unbound' &&
        fabricRoute.local_health_ok === true
      );
    if (!kaidanceRoute.ok || !coreRoute.ok || !fabricLocalHealthy) {
      // Redacted startup evidence: preserve the existing fail-closed gate.
      // Never serialize full health, exception text, URLs or receipt values.
      const states = new Set(['healthy','degraded','unreachable','missing','public_route_unbound','public_route_verified','public_route_mismatch','public_route_unreachable','local_origin_unreachable']);
      const summarize = route => ({
        ok: route?.ok === true,
        state: states.has(route?.state) ? route.state : 'other',
        health_present: Boolean(route?.health),
      });
      const count = value => Number.isSafeInteger(value) && value >= 0 ? value : null;
      const evidence = {
        schema: 'evercraft.local-organism.startup-route-failure.v1',
        kaidance: {
          ...summarize(kaidanceRoute),
          coverage_receipt_valid: kaidanceRoute.health?.coverage_receipt_valid === true,
          pulse_healthy: kaidanceRoute.health?.state === 'healthy',
        },
        core: {
          ...summarize(coreRoute),
          running: coreRoute.health?.running === true,
          failed_count: count(coreRoute.health?.failed_count),
          held_count: count(coreRoute.health?.held_count),
          service_count: count(coreRoute.health?.service_count),
          failed_service_keys: (Array.isArray(coreRoute.health?.services) ? coreRoute.health.services : [])
            .filter(service => service?.status === 'failed' || service?.status === 'held')
            .map(service => /^[a-z0-9-]{1,64}$/.test(String(service.service_key || '')) ? service.service_key : 'redacted')
            .slice(0, 32),
        },
        fabric: {
          ...summarize(fabricRoute),
          local_health_ok: fabricRoute.local_health_ok === true,
          accepted_by_gate: fabricLocalHealthy,
          read_only: fabricRoute.health?.read_only === true,
          edge_attestation_supported: fabricRoute.health?.edge_attestation_supported === true,
        },
      };
      throw new Error('local organism route verification failed: ' + JSON.stringify(evidence));
    }

    const visualWriteAdmitted=fabricVisualWriterMode==='trusted_write'&&checkTrustedVisualWriteAdmission({
      route:fabricRoute,record:fabric,capability:seed.compute.getVisualWriteCapability(fabric.result.service_id),port:fabricPort
    });
    if(fabricVisualWriterMode==='trusted_write'&&!visualWriteAdmitted)throw Error('local_organism_visual_write_admission_failed');
    const visualPresentationAdmitted=fabricVisualWriterMode==='signed_presented'&&checkTrustedVisualPresentationAdmission({
      route:fabricRoute,record:fabric,port:fabricPort,galleryRequired
    })&&!seed.compute.getVisualWriteCapability(fabric.result.service_id)&&await verifyPresentedCatalog(fabricPort,presentedTrust);
    if(fabricVisualWriterMode==='signed_presented'&&!visualPresentationAdmitted)throw Error('local_organism_visual_presentation_admission_failed');
    const visualGalleryAdmitted=galleryRequired&&visualPresentationAdmitted&&await verifyPresentedGallery(fabricPort,presentedTrust);
    if(galleryRequired&&!visualGalleryAdmitted)throw Error('local_organism_visual_gallery_admission_failed');
    const pulse = await yard.getKaidancePulse('kaidance-local-resident');

    const enrollmentRequest = {
      schema: 'evercraft.remote-capacity.enrollment-request.v1',
      node_id: seed.node_id,
      device_fingerprint: seed.device_fingerprint,
      transport: 'evercraft.outbound-capacity.v1',
      public_ingress: false,
      local_compute_scope: 'loopback_only',
      field_certification_claimed: false,
      release_ref: releaseRef,
      zero_cost: seed.zero_cost === true,
      native_browser_runtime_ready: nativeBrowser.ready === true,
      native_browser_runtime_receipt:
        nativeBrowser.receipt_hash || null,
      requested_at: new Date().toISOString(),
    };
    enrollmentRequest.receipt_hash = `sha256:${sha(enrollmentRequest)}`;
    atomicJson(
      path.join(organismRoot, 'remote-admission-request.json'),
      enrollmentRequest
    );

    if (String(remoteBrokerUrl || '').trim()) {
      remoteAdmission = new RemoteAdmissionKeeper({
        brokerUrl: String(remoteBrokerUrl).trim(),
        localCapacityEndpoint: seed.endpoint,
        localAllocatorToken: allocatorToken,
        retryBaseMs: remoteAdmissionRetryMs,
      });
      remoteAdmission.start();
    }

    const body = {
      schema: 'evercraft.local-organism-receipt.v1',
      node_id: seed.node_id,
      device_fingerprint: seed.device_fingerprint,
      runtime: 'Evercraft Compute',
      deployment_surface: 'Yard Operator',
      release_ref: releaseRef,
      zero_spend_capacity: seed.zero_cost === true,
      native_browser_runtime: {
        ready: nativeBrowser.ready === true,
        mode: nativeBrowser.mode || 'native_user_playwright',
        install_attempted: nativeBrowser.install_attempted === true,
        install_state: nativeBrowser.install_state || null,
        chromium_version: nativeBrowser.chromium_version || null,
        receipt_hash: nativeBrowser.receipt_hash || null,
        reason: nativeBrowser.ready === true ? null : nativeBrowser.reason || null,
        sudo_used: false,
        system_package_manager_used: false,
      },
      public_ingress: false,
      node_endpoint_scope: 'loopback_only',
      kaidance: {
        deployment_receipt: kaidance.receipt.receipt_hash,
        state: pulse.state,
        cycle_number: pulse.cycle_number,
        field_attestation: pulse.field_attestation.state,
      },
      systemia_core: {
        deployment_receipt: core.receipt.receipt_hash,
        supervised_service_count: coreRoute.health.service_count,
        state: coreRoute.state,
      },
      fabric: {
        deployment_receipt: fabric.receipt.receipt_hash,
        service_id: fabric.result.service_id,
        state: fabricRoute.state,
        visual_write_startup_admitted:visualWriteAdmitted,
        visual_presentation_startup_admitted:visualPresentationAdmitted,
        visual_derivative_gallery_startup_admitted:visualGalleryAdmitted,
        outbound_service_relay_supported:
          fabric.result.outbound_service_relay_supported === true,
        operator_edge_attestation_supported:
          fabric.result.operator_edge_attestation_supported === true,
        public_ingress: false,
      },
      remote_admission: {
        configured: Boolean(String(remoteBrokerUrl || '').trim()),
        state: remoteAdmission?.status().connected ? 'connected' :
          String(remoteBrokerUrl || '').trim() ? 'connecting_or_degraded' : 'not_configured',
        enrollment_request_receipt: enrollmentRequest.receipt_hash,
        public_ingress: false,
      },
      remote_operator: {
        enabled: Boolean(remoteOperatorEnabled),
        root_keys: remoteOperatorEnabled ? ['home', 'evercraft', 'state'] : [],
        public_ingress: false,
        authority: remoteOperatorEnabled ? 'allocator_control_grant_required' : 'disabled',
      },
      physical_field_certification_claimed: false,
      named_cloud_required: false,
      started_at: new Date().toISOString(),
    };
    const receipt = {
      ...body,
      receipt_hash: `sha256:${sha(body)}`,
    };
    atomicJson(path.join(organismRoot, 'local-organism-receipt.json'), receipt);

    return {
      schema: 'evercraft.local-organism.v1',
      root: organismRoot,
      release_ref: releaseRef,
      seed,
      yard,
      kaidance,
      core,
      fabric,
      getVisualWriteCapability:()=>seed.compute.getVisualWriteCapability(fabric.result.service_id),
      pulse,
      receipt,
      enrollment_request: enrollmentRequest,
      remote_admission: remoteAdmission,
      health: async () => {
        const [kaidanceHealth, coreHealth, fabricHealth] = await Promise.all([
          yard.verifyRoute('kaidance-local-resident'),
          yard.verifyRoute('systemia-core-local-resident'),
          yard.verifyRoute('evercraft-fabric-local-resident'),
        ]);
        const fabricOk =
          fabricHealth.ok === true ||
          (
            fabricHealth.state === 'public_route_unbound' &&
            fabricHealth.local_health_ok === true
          );
        return {
          schema: 'evercraft.local-organism-health.v1',
          node_id: seed.node_id,
          ok: kaidanceHealth.ok && coreHealth.ok && fabricOk,
          kaidance: {
            ok: kaidanceHealth.ok,
            state: kaidanceHealth.state,
          },
          systemia_core: {
            ok: coreHealth.ok,
            state: coreHealth.state,
          },
          fabric: {
            ok: fabricOk,
            state: fabricHealth.state,
            service_id: fabric.result.service_id,
            outbound_service_relay_supported:
              fabric.result.outbound_service_relay_supported === true,
          },
          remote_admission: remoteAdmission
            ? remoteAdmission.status()
            : {
                schema: 'evercraft.local-organism.remote-admission-status.v1',
                configured: false,
                running: false,
                connected: false,
                public_ingress: false,
                local_compute_scope: 'loopback_only',
                secure_envelope_schema: 'evercraft.secure-envelope.v1',
                attempts: 0,
                connected_at: null,
                last_attempt_at: null,
                last_error: null,
              },
          observed_at: new Date().toISOString(),
        };
      },
      close: async () => {
        if (remoteAdmission) {
          try { await remoteAdmission.close(); } catch {}
        }
        yard.stopLeaseKeeper('evercraft-fabric-local-resident');
        yard.stopLeaseKeeper('systemia-core-local-resident');
        yard.stopContinuityKeeper('kaidance-local-resident');
        try {
          await yard.stopDeployment('evercraft-fabric-local-resident', {
            reason: 'local_organism_shutdown',
          });
        } catch {}
        try {
          await yard.stopDeployment('systemia-core-local-resident', {
            reason: 'local_organism_shutdown',
          });
        } catch {}
        try {
          await yard.stopDeployment('kaidance-local-resident', {
            reason: 'local_organism_shutdown',
          });
        } catch {}
        await seed.close();
      },
    };
  } catch (error) {
    yard.stopLeaseKeeper('evercraft-fabric-local-resident');
    yard.stopLeaseKeeper('systemia-core-local-resident');
    yard.stopContinuityKeeper('kaidance-local-resident');
    if (remoteAdmission) {
      try { await remoteAdmission.close(); } catch {}
    }
    if (fabric) {
      try {
        await yard.stopDeployment('evercraft-fabric-local-resident', {
          reason: 'local_organism_start_failed',
        });
      } catch {}
    }
    if (core) {
      try {
        await yard.stopDeployment('systemia-core-local-resident', {
          reason: 'local_organism_start_failed',
        });
      } catch {}
    }
    if (kaidance) {
      try {
        await yard.stopDeployment('kaidance-local-resident', {
          reason: 'local_organism_start_failed',
        });
      } catch {}
    }
    await seed.close();
    throw error;
  }
}

const isCli = process.argv[1] && path.resolve(process.argv[1]) === MODULE_FILE;
if (isCli) {
  const root = path.resolve(
    arg('--root', path.join(os.homedir(), '.local', 'state', 'evercraft', 'organism'))
  );
  const organism = await startLocalOrganism({
    root,
    nodeId: resolveLocalOrganismNodeId(arg('--node-id'), process.env.EVERCRAFT_LOCAL_ORGANISM_NODE_ID),
    releaseRef: arg('--release-ref', sourceReleaseRef()),
    remoteBrokerUrl: arg(
      '--remote-broker',
      process.env.EVERCRAFT_REMOTE_BROKER_URL || ''
    ),
    remoteOperatorEnabled: String(
      process.env.EVERCRAFT_REMOTE_OPERATOR_ENABLED || ''
    ).toLowerCase() === 'true',
    clipEpsIngressUrl: arg(
      '--clip-eps-ingress-url',
      process.env.EVERCRAFT_CLIP_EPS_INGRESS_URL || ''
    ),
    clipSharedSecretFile: arg(
      '--clip-shared-secret-file',
      process.env.SYSTEMIA_CLIP_SHARED_SECRET_FILE || ''
    ),
    ravenInferenceProvider: process.env.RAVEN_INFERENCE_PROVIDER || '',
    ravenInferenceModel: process.env.RAVEN_INFERENCE_MODEL || '',
    ravenProviderCredentialStateDir:
      process.env.RAVEN_PROVIDER_CREDENTIAL_STATE_DIR ||
      process.env.EVERCRAFT_CREDENTIAL_STATE_DIR ||
      '',
    ravenOllamaOrigin: process.env.RAVEN_OLLAMA_ORIGIN || '',
    companyHeartbeatEnabled: process.env.SYSTEMIA_KAIDANCE_COMPANY_HEARTBEAT_ENABLED === 'true',
    // Service manager must explicitly enable and supply both bindings;
    // no default publication root or guessed release is ever authorized.
    leilandObservatory:
      process.env.LEILAND_SUPERVISED_ADMISSION === 'true'
        ? {
          enabled: true,
          release_sha: process.env.LEILAND_RELEASE_SHA || '',
          publication_root: process.env.LEILAND_PUBLICATION_ROOT || '',
        }
        : null,
    zeroSpendCapacity: String(
      process.env.EVERCRAFT_LOCAL_ZERO_SPEND ?? 'true'
    ).toLowerCase() !== 'false',
    fabricLoopbackPort: process.env.EVERCRAFT_FABRIC_MANAGED_LOOPBACK_PORT ?? '0',
    fabricEdgeCredentialsEnabled: process.env.EVERCRAFT_FABRIC_MANAGED_EDGE_CREDENTIALS === 'true',
    fabricCommercialIntakeMode: process.env.EVERCRAFT_FABRIC_MANAGED_COMMERCIAL_INTAKE_MODE ?? 'legacy',
    fabricFaieWriterMode: process.env.EVERCRAFT_FABRIC_MANAGED_FAIE_WRITER_MODE ?? 'legacy',
    fabricVisualWriterMode: process.env.EVERCRAFT_FABRIC_MANAGED_VISUAL_WRITER_MODE ?? 'legacy',
    fabricVisualStateDir: process.env.EVERCRAFT_FABRIC_MANAGED_VISUAL_STATE_DIR ?? '',
    fabricVisualOrigin: process.env.EVERCRAFT_FABRIC_MANAGED_VISUAL_ORIGIN ?? '',
    fabricVisualExpectedFingerprint: process.env.EVERCRAFT_FABRIC_MANAGED_VISUAL_EXPECTED_FINGERPRINT ?? '',
    nativeBrowserBootstrap: String(
      process.env.EVERCRAFT_NATIVE_BROWSER_BOOTSTRAP ?? 'true'
    ).toLowerCase() !== 'false',
    placementLabels: String(
      process.env.EVERCRAFT_LOCAL_NODE_LABELS ||
      'opportunistic,private,outbound-only,personal-compute,persistent-storage'
    ).split(',').map((label) => label.trim().toLowerCase()).filter(Boolean),
  });

  console.log(JSON.stringify({
    schema: organism.schema,
    node_id: organism.seed.node_id,
    device_fingerprint: organism.seed.device_fingerprint,
    release_ref: organism.release_ref,
    kaidance_state: organism.pulse.state,
    kaidance_field_attestation: organism.pulse.field_attestation.state,
    systemia_core_state: organism.receipt.systemia_core.state,
    remote_admission: organism.remote_admission
      ? organism.remote_admission.status()
      : {
          configured: false,
          connected: false,
          public_ingress: false,
        },
    remote_admission_request_receipt:
      organism.enrollment_request.receipt_hash,
    remote_operator: organism.receipt.remote_operator,
    zero_spend_capacity: organism.receipt.zero_spend_capacity === true,
    native_browser_runtime: organism.receipt.native_browser_runtime || null,
    public_ingress: false,
    named_cloud_required: false,
    receipt_hash: organism.receipt.receipt_hash,
  }, null, 2));

  let closing = false;
  const close = async () => {
    if (closing) return;
    closing = true;
    await organism.close();
    process.exit(0);
  };
  process.on('SIGINT', close);
  process.on('SIGTERM', close);
}
