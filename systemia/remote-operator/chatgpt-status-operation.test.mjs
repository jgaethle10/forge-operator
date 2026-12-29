import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { EvercraftIdentity } from '../identity/identity.mjs';
import { verifyEvercraftSession } from '../evercraft-home/identity.mjs';
import { EvercraftPassport } from '../passport/passport.mjs';
import { createChatGPTStatusOperation } from './chatgpt-status-operation.mjs';

const NODE='evercraft-node002-nextgen', OWNER='user:synthetic-owner';
const scope='remote_operator.remote_operator_status', product='evercraft.remote-operator';
const issuer='https://issuer.example.test', resource='https://mcp.example.test/mcp';
const clientId='synthetic-client', issuerSubject='synthetic-issuer-owner';
const endpoint='https://broker.example.test/nodes/'+NODE;
const controlToken='synthetic-server-control-credential';
const pin={node_id:NODE,device_fingerprint:'sha256:'+'a'.repeat(64),
  broker_instance_id:'remote_broker_'+'b'.repeat(24),
  deployment_receipt_ref:'sha256:'+'c'.repeat(64)};
const health={ok:true,schema:'evercraft.remote-capacity.broker-health.v1',
  service:'remote-capacity-broker',runtime:'Evercraft Compute',
  instance_id:pin.broker_instance_id,deployment_receipt_bound:true,
  deployment_receipt_ref:pin.deployment_receipt_ref,secure_envelope_schema:'evercraft.secure-envelope.v1'};
const status={ok:true,schema:'evercraft.remote-operator.status.v1',
  instance_id:'remote_operator_'+'d'.repeat(20),roots:['home'],
  filesystem:{sensitive_path_read_block:true},receipt_semantics:'hashes_and_metadata_only',
  execution:{mode:'bounded-program',interactive_tty:false,root_privilege:false,
    ambient_secret_environment_forwarded:false,programs:['git','systemctl']},
  network_observation:{schema:'evercraft.node-network-observation.v1',
    authority:{read_only:true},private_detail:'synthetic-private-network-detail'}};

function setup(t,{grantScopes=[scope],grantResources=['node:'+NODE]}={}){
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'evercraft-status-operation-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  const now=Date.now(), clock=()=>now;
  const identity=new EvercraftIdentity({stateDir:path.join(dir,'identity')});
  const password='synthetic-'+randomBytes(24).toString('hex');
  const signingSecret=randomBytes(32).toString('hex');
  identity.bootstrapOwner({subjectRef:OWNER,login:'synthetic.owner',displayName:'Synthetic Owner',
    password,authorityReceiptRef:'synthetic-fixture'});
  const authentication=identity.authenticatePassword({login:'synthetic.owner',password});
  const signed=identity.issueSession(authentication,{signingSecret,now:new Date(now)});
  const session=verifyEvercraftSession(signed.token,signingSecret,{now:new Date(now)});
  const passport=new EvercraftPassport({stateDir:path.join(dir,'passport')});
  passport.issueGrant({idempotency_key:'fixture-grant',subject_ref:OWNER,
    issuer_ref:'synthetic-identity-authority',product,scopes:grantScopes,
    resource_refs:grantResources,starts_at:new Date(now-60000).toISOString(),
    ends_at:new Date(now+60000).toISOString(),authority_state:'verified_identity_authority',
    authority_receipt_ref:'synthetic-fixture'});
  const claims={iss:issuer,sub:issuerSubject,client_id:clientId,aud:resource,
    scope,session_id:session.session_id,iat:Math.floor(now/1000)-1,
    exp:Math.floor(now/1000)+60};
  const config={issuer,resource,clientId,issuerSubject,ownerSubjectRef:OWNER,nodeId:NODE,
    identity,passport,clock,
    // Only the issuer transport is simulated. Identity, signed-session verification
    // and Passport are the actual implementations with isolated temporary stores.
    verifyAccessToken:async token=>{if(token!=='synthetic-access-token')throw Error('bad token');return claims},
    resolveOwnerSession:async()=>verifyEvercraftSession(signed.token,signingSecret,{now:new Date(now)})};
  const capacity={protocol:'evercraft.capacity.v1',runtime:'Evercraft Compute',
    node_id:NODE,device_fingerprint:pin.device_fingerprint,
    remote_transport:'evercraft.outbound-capacity.v1',remote_last_seen_at:new Date(now).toISOString(),
    public_ingress:false};
  const request={authorization:'Bearer synthetic-access-token',tool:'remote_operator_status',arguments:{}};
  const calls=[];
  const revoke=()=>identity.revokeSession({sessionId:session.session_id,subjectRef:OWNER});
  const build=({bodies=[health,capacity,status,health,capacity],onFetch=()=>{},...overrides}={})=>
    createChatGPTStatusOperation({admissionConfig:config,endpoint,controlToken,
      expectedIdentity:pin,fetchImpl:async(url,opts)=>{
        calls.push({url,opts});onFetch(calls.length);
        const body=bodies[calls.length-1];if(body instanceof Error)throw body;
        return new Response(JSON.stringify(body),{status:200});
      },...overrides});
  return {build,request,calls,revoke,capacity,claims};
}

test('actual Identity and Passport plus pinned probe: only authenticated GET status; redacted receipt',async t=>{
  const f=setup(t),out=await f.build()(f.request);
  assert.equal(out.ok,true);assert.equal(out.node_id,NODE);
  assert.equal(out.physical_device_independently_attested,false);
  assert.equal(out.private_tunnel_traffic_independently_verified,false);
  assert.equal(out.execution_authorized,false);assert.equal(out.mutation_performed,false);
  assert.equal(f.calls.length,5);
  assert.ok(f.calls.every(c=>c.opts.method==='GET'&&c.opts.redirect==='error'));
  assert.deepEqual(f.calls.filter(c=>c.opts.headers.authorization).map(c=>c.url),
    [endpoint+'/v1/operator/status']);
  const text=JSON.stringify(out);
  for(const privateValue of [controlToken,'synthetic-access-token',pin.device_fingerprint,
    pin.deployment_receipt_ref,pin.broker_instance_id,'synthetic-private-network-detail',OWNER])
    assert.ok(!text.includes(privateValue));
});
test('invalid token, server control credential and execution tool cannot touch broker',async t=>{
  const f=setup(t),run=f.build();
  for(const req of [{...f.request,authorization:'Bearer invalid'},
    {...f.request,authorization:'Bearer '+controlToken},
    {...f.request,tool:'remote_exec'},{...f.request,arguments:{node_id:'other'}}])
    await assert.rejects(run(req),/remote_operator_status_denied/);
  assert.equal(f.calls.length,0);
});
test('real Passport broad grant is insufficient',async t=>{
  const f=setup(t,{grantScopes:['remote_operator.*']});
  await assert.rejects(f.build()(f.request),/remote_operator_status_denied/);
  assert.equal(f.calls.length,0);
});
test('real Identity revocation denies before broker traffic',async t=>{
  const f=setup(t);f.revoke();
  await assert.rejects(f.build()(f.request),/remote_operator_status_denied/);
  assert.equal(f.calls.length,0);
});
test('real Identity revocation during status I/O withholds result',async t=>{
  const f=setup(t);
  await assert.rejects(f.build({onFetch:n=>{if(n===3)f.revoke()}})(f.request),
    /remote_operator_status_denied/);
  assert.equal(f.calls.length,5);
});
test('wrong broker pin never receives control bearer and no receipt',async t=>{
  const f=setup(t);
  await assert.rejects(f.build({bodies:[{...health,instance_id:'other'}]})(f.request),
    /remote_operator_status_unverified/);
  assert.equal(f.calls.length,1);assert.ok(!f.calls[0].opts.headers.authorization);
});
test('wrong target node fails without network traffic',async t=>{
  const f=setup(t);
  await assert.rejects(f.build({endpoint:'https://broker.example.test/nodes/other'})(f.request),
    /remote_operator_status_unverified/);
  assert.equal(f.calls.length,0);
});
test('invalid remote status contract cannot produce a success receipt',async t=>{
  const f=setup(t);
  await assert.rejects(f.build({bodies:[health,f.capacity,{ok:true}]})(f.request),
    /remote_operator_status_unverified/);
  assert.equal(f.calls.length,3);
});
test('broker identity rotation after status withholds receipt',async t=>{
  const f=setup(t);
  await assert.rejects(f.build({bodies:[health,f.capacity,status,
    {...health,instance_id:'other'},f.capacity]})(f.request),/remote_operator_status_unverified/);
  assert.equal(f.calls.length,5);
});
