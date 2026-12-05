import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { EvercraftPassport } from '../passport/passport.mjs';
import { RemoteOperatorGateway, executeRemoteOperatorMcpRpc } from '../remote-operator/mcp-gateway.mjs';
import { createRemoteOperatorPassportVerifier, remoteOperatorPermitBinding } from '../remote-operator/passport-approval-verifier.mjs';
import { startNodeSeed } from '../compute/node-seed.mjs';
import { startOutboundCapacityBroker } from './outbound-capacity-broker.mjs';
import { startOutboundNodeAgent } from './outbound-node-agent.mjs';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'evercraft-remote-operator-e2e-'));
const computeRoot = path.join(root, 'compute');
const operatorHome = path.join(root, 'operator-home');
const operatorState = path.join(root, 'operator-state');
const brokerState = path.join(root, 'broker');
fs.mkdirSync(operatorHome, { recursive: true });
fs.writeFileSync(path.join(operatorHome, 'hello.txt'), 'hello from node\n');
fs.mkdirSync(path.join(operatorHome, '.ssh'), { recursive: true });
fs.writeFileSync(path.join(operatorHome, '.ssh', 'id_ed25519'), 'do-not-return');

const allocatorToken = 'local-allocator-proof-' + 'a'.repeat(32);
let seed;
let broker;
let agent;

async function request(url, { method = 'GET', token = '', body } = {}) {
  const headers = {};
  if (token) headers.authorization = 'Bearer ' + token;
  if (body !== undefined) headers['content-type'] = 'application/json';
  const response = await fetch(url, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  return {
    status: response.status,
    body: text ? JSON.parse(text) : null,
  };
}

try {
  seed = await startNodeSeed({
    root: computeRoot,
    nodeId: 'remote-operator-proof-node',
    host: '127.0.0.1',
    port: 0,
    advertiseHost: '127.0.0.1',
    allocatorToken,
    placementLabels: ['private', 'outbound-only', 'personal-compute'],
    remoteOperatorRoots: { home: operatorHome },
    remoteOperatorStateDir: operatorState,
    announce: false,
  });

  broker = await startOutboundCapacityBroker({
    host: '127.0.0.1',
    port: 0,
    stateDir: brokerState,
    authorizedDevices: {
      [seed.device_fingerprint]: seed.node_id,
    },
    commandTimeoutMs: 20_000,
    pollWaitMs: 25,
  });

  agent = await startOutboundNodeAgent({
    brokerUrl: broker.endpoint,
    localCapacityEndpoint: seed.endpoint,
    localAllocatorToken: allocatorToken,
    pollBackoffMs: 25,
  });

  const grant = broker.controlGrant(seed.node_id);
  assert.ok(grant);
  assert.equal(grant.node_id, seed.node_id);
  assert.ok(grant.allocator_token);

  const denied = await request(grant.capacity_endpoint + '/v1/operator/status');
  assert.equal(denied.status, 401);

  const status = await request(grant.capacity_endpoint + '/v1/operator/status', {
    token: grant.allocator_token,
  });
  assert.equal(status.status, 200);
  assert.equal(status.body.ok, true);
  assert.deepEqual(status.body.roots, ['home']);
  assert.equal(status.body.execution.interactive_tty, false);

  const read = await request(grant.capacity_endpoint + '/v1/operator/fs/read', {
    method: 'POST',
    token: grant.allocator_token,
    body: { root_key: 'home', path: 'hello.txt' },
  });
  assert.equal(read.status, 200);
  assert.equal(read.body.content, 'hello from node\n');


  // The same existing remote broker route transports byte-exact pages.
  const sample = Buffer.from('routed 🦃 multi-byte source\n', 'utf8');
  fs.writeFileSync(path.join(operatorHome, 'paged-source.txt'), sample);
  const pieces = [];
  let nextOffset = 0;
  let stableSha = null;
  while (nextOffset !== null) {
    const response = await request(grant.capacity_endpoint + '/v1/operator/fs/read', {
      method: 'POST',
      token: grant.allocator_token,
      body: {
        root_key: 'home',
        path: 'paged-source.txt',
        encoding: 'base64',
        max_bytes: 7,
        offset_bytes: nextOffset,
        ...(stableSha ? { expected_sha256: stableSha } : {}),
      },
    });
    assert.equal(response.status, 200);
    const chunk = response.body;
    assert.equal(chunk.read_mode, 'paged');
    assert.equal(chunk.file_bytes, sample.length);
    assert.equal(chunk.offset_bytes, nextOffset);
    if (stableSha) assert.equal(chunk.sha256, stableSha);
    stableSha ||= chunk.sha256;
    pieces.push(Buffer.from(chunk.content, 'base64'));
    assert.equal(chunk.truncated, chunk.next_offset_bytes !== null);
    nextOffset = chunk.next_offset_bytes;
    assert.ok(pieces.length < 20);
  }
  assert.ok(pieces.length > 1);
  assert.deepEqual(Buffer.concat(pieces), sample);
  const invalidContinuation = await request(grant.capacity_endpoint + '/v1/operator/fs/read', {
    method: 'POST',
    token: grant.allocator_token,
    body: {
      root_key: 'home', path: 'paged-source.txt', encoding: 'base64',
      max_bytes: 7, offset_bytes: 7,
    },
  });
  assert.equal(invalidContinuation.status, 422);
  assert.equal(invalidContinuation.body.error, 'operator_expected_file_sha256_required');

  const sensitive = await request(grant.capacity_endpoint + '/v1/operator/fs/read', {
    method: 'POST',
    token: grant.allocator_token,
    body: { root_key: 'home', path: '.ssh/id_ed25519' },
  });
  assert.equal(sensitive.status, 422);
  assert.equal(sensitive.body.error, 'operator_sensitive_path_denied');

  const writeDenied = await request(grant.capacity_endpoint + '/v1/operator/fs/write', {
    method: 'POST',
    token: grant.allocator_token,
    body: { root_key: 'home', path: 'result.txt', content: 'blocked' },
  });
  assert.equal(writeDenied.status, 422);
  assert.equal(writeDenied.body.error, 'operator_write_approval_required');

  const write = await request(grant.capacity_endpoint + '/v1/operator/fs/write', {
    method: 'POST',
    token: grant.allocator_token,
    body: {
      root_key: 'home',
      path: 'result.txt',
      content: 'written through Evercraft Remote Operator\n',
      approval_ref: 'proof:owner-approved',
    },
  });
  assert.equal(write.status, 200);
  assert.equal(
    fs.readFileSync(path.join(operatorHome, 'result.txt'), 'utf8'),
    'written through Evercraft Remote Operator\n'
  );

  const exec = await request(grant.capacity_endpoint + '/v1/operator/exec', {
    method: 'POST',
    token: grant.allocator_token,
    body: {
      root_key: 'home',
      cwd: '.',
      program: 'git',
      args: ['--version'],
      timeout_ms: 10_000,
      approval_ref: 'proof:owner-approved',
    },
  });
  assert.equal(exec.status, 200);
  assert.equal(exec.body.ok, true);
  assert.match(exec.body.stdout, /git version/i);

  // Commissioning proof: use the real gateway, real temporary Passport ledger,
  // encrypted outbound broker and real NodeSeed subprocess, not a mocked fetch.
  // All authority here is synthetic and confined to this ephemeral lab.
  const owner = 'owner:remote-operator-e2e-proof';
  const client = 'synthetic-client-' + randomUUID();
  const passport = new EvercraftPassport({stateDir:path.join(root,'passport')});
  const ownerGrant = passport.issueGrant({
    idempotency_key:randomUUID(), authority_state:'manual_authorized',
    authority_receipt_ref:'synthetic-e2e-only', subject_ref:owner,
    issuer_ref:'synthetic-e2e-authority', product:'evercraft.remote-operator',
    scopes:['remote_operator.remote_exec'],
    starts_at:new Date(Date.now()-1000).toISOString(),
    ends_at:new Date(Date.now()+600000).toISOString(),
  }).grant;
  const gateway = new RemoteOperatorGateway({
    capacityEndpoint:grant.capacity_endpoint, controlToken:grant.allocator_token,
    clientToken:client,
    approvalVerifier:createRemoteOperatorPassportVerifier({passport,ownerSubjectRef:owner}),
  });
  const invoke = (name,args,token=client)=>executeRemoteOperatorMcpRpc({
    rpc:{jsonrpc:'2.0',id:42,method:'tools/call',params:{name,arguments:args}},
    gateway,authorization:'Bearer '+token,
  });
  const sha = value=>'sha256:'+createHash('sha256')
    .update(typeof value==='string'?value:JSON.stringify(value)).digest('hex');
  const readStatus=await invoke('remote_operator_status',{});
  assert.equal(readStatus.result.structuredContent.ok,true);
  assert.deepEqual(readStatus.result.structuredContent.roots,['home']);
  const network=await invoke('remote_network_status',{});
  assert.equal(network.result.structuredContent.authority.read_only,true);
  const args={
    root_key:'home',cwd:'.',program:'git',args:['--version'],timeout_ms:10000,
    approval_ref:'permit_'+randomUUID(),
  };
  const bound=remoteOperatorPermitBinding({
    action:'remote_exec',root_key:'home',node_id:seed.node_id,
    approval_ref:args.approval_ref,payload_sha256:sha(args).slice(7),
  });
  const ledgerFile=path.join(operatorState,'operator-receipts.jsonl');
  const countExec=()=>fs.readFileSync(ledgerFile,'utf8').trim().split('\n')
    .map(JSON.parse).filter(x=>x.operation==='exec').length;
  const before=countExec();
  assert.ok((await invoke('remote_exec',args)).error);
  assert.equal(countExec(),before);
  passport.mintActionPermit({
    idempotency_key:randomUUID(),permit_id:bound.permit_id,
    grant_id:ownerGrant.grant_id,actor_ref:owner,scope:bound.scope,
    resource_ref:bound.resource_ref,request_fingerprint:bound.request_fingerprint,
    ttl_seconds:90,
  });
  assert.ok((await invoke('remote_exec',args,'invalid-client')).error);
  assert.ok((await invoke('remote_exec',{...args,args:['status']})).error);
  assert.equal(passport.getActionPermitState(args.approval_ref).active,true);
  assert.equal(countExec(),before);
  const authorized=await invoke('remote_exec',args);
  assert.ok(!authorized.error, authorized.error?.message);
  const result=authorized.result.structuredContent;
  assert.equal(result.ok,true);
  assert.equal(result.exit_code,0);
  assert.match(result.stdout,/git version/i);
  const {receipt_hash,...body}=result.receipt;
  assert.equal(receipt_hash,sha(body));
  assert.equal(body.approval_ref,args.approval_ref);
  assert.equal(body.args_sha256,sha(args.args));
  assert.equal(body.stdout_sha256,sha(result.stdout));
  assert.equal(body.stderr_sha256,sha(result.stderr));
  assert.ok(fs.readFileSync(ledgerFile,'utf8').trim().split('\n')
    .map(JSON.parse).some(x=>x.receipt_hash===receipt_hash));
  assert.equal(passport.getActionPermitState(args.approval_ref).consumed,true);
  assert.ok((await invoke('remote_exec',args)).error);
  assert.equal(countExec(),before+1);

  const receipts = fs.readFileSync(
    path.join(operatorState, 'operator-receipts.jsonl'),
    'utf8'
  );
  assert.equal(receipts.includes('hello from node'), false);
  assert.equal(receipts.includes('do-not-return'), false);
  assert.equal(receipts.includes('written through Evercraft'), false);

  console.log(JSON.stringify({
    ok: true,
    schema: 'evercraft.remote-operator.e2e-proof.v1',
    transport: 'outbound-only',
    public_ingress: false,
    exact_device_authorization: true,
    control_grant_required: true,
    encrypted_command_envelope: 'evercraft.secure-envelope.v1',
    sensitive_path_read_blocked: true,
    mutation_approval_required: true,
    remote_filesystem_verified: true,
    remote_execution_verified: true,
    passport_gateway_to_node_real_subprocess_verified: true,
    exact_execution_receipt_hash_verified: true,
    replay_blocked_before_second_execution: true,
    synthetic_local_lab_only: true,
    physical_nextgen_verified: false,
    plaintext_operation_payloads_persisted_in_receipts: false,
    hash_bound_paged_read_verified_through_broker: true,
  }, null, 2));
} finally {
  if (agent) await agent.close();
  if (broker) await broker.close();
  if (seed) await seed.close();
  fs.rmSync(root, { recursive: true, force: true });
}
