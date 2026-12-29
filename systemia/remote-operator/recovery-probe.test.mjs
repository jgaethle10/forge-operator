import test from 'node:test';
import assert from 'node:assert/strict';
import { probeRemoteRecovery } from './recovery-probe.mjs';
const NODE='evercraft-node002-nextgen';
const now=Date.parse('2026-11-29T20:00:00Z');
const identity={node_id:NODE,device_fingerprint:'sha256:'+'a'.repeat(64),
  broker_instance_id:'remote_broker_'+'b'.repeat(24),deployment_receipt_ref:'sha256:'+'c'.repeat(64)};
const token='synthetic-private-control-token';
const endpoint='https://example.invalid/nodes/'+NODE;
const health={ok:true,schema:'evercraft.remote-capacity.broker-health.v1',
  service:'remote-capacity-broker',runtime:'Evercraft Compute',
  instance_id:identity.broker_instance_id,deployment_receipt_bound:true,
  deployment_receipt_ref:identity.deployment_receipt_ref,secure_envelope_schema:'evercraft.secure-envelope.v1'};
const capacity={protocol:'evercraft.capacity.v1',runtime:'Evercraft Compute',node_id:NODE,
  device_fingerprint:identity.device_fingerprint,remote_transport:'evercraft.outbound-capacity.v1',
  remote_last_seen_at:new Date(now).toISOString(),public_ingress:false};
const status={ok:true,schema:'evercraft.remote-operator.status.v1',instance_id:'remote_operator_'+'d'.repeat(20),
  roots:['home'],filesystem:{sensitive_path_read_block:true},
  receipt_semantics:'hashes_and_metadata_only',
  execution:{mode:'bounded-program',interactive_tty:false,root_privilege:false,ambient_secret_environment_forwarded:false,programs:['git','systemctl']},
  network_observation:{schema:'evercraft.node-network-observation.v1',authority:{read_only:true},private_detail:'never-print-this'}};
function setup(bodies=[health,capacity,status,health,capacity]){
  const calls=[];
  const fetchImpl=async(url,opts)=>{
    calls.push({url,opts});
    const body=bodies[calls.length-1];
    if(body instanceof Error)throw body;
    return new Response(JSON.stringify(body),{status:200});
  };
  return {calls,run:overrides=>probeRemoteRecovery({endpoint,token,expectedIdentity:JSON.stringify(identity),fetchImpl,now:()=>now,...overrides})};
}
test('missing credentials or independent pin never makes a request',async()=>{
  const {calls,run}=setup();
  assert.equal((await run({token:''})).configured,false);
  assert.equal((await run({expectedIdentity:''})).state,'independent_identity_or_endpoint_unavailable');
  assert.equal((await run({expectedIdentity:'{}'})).state,'independent_identity_pin_required');
  assert.equal(calls.length,0);
});
test('wrong node, HTTP and credentials in URL rejected before traffic',async()=>{
  const {calls,run}=setup();
  for(const bad of ['http://example.invalid/nodes/'+NODE,'https://example.invalid/nodes/other','https://u:p@example.invalid/nodes/'+NODE]){
    assert.equal((await run({endpoint:bad})).state,'exact_https_nextgen_endpoint_required');
  }
  assert.equal(calls.length,0);
});
test('mismatched broker or stale/wrong device never receives bearer',async()=>{
  for(const [bodies,want] of [
    [[{...health,instance_id:'other'}],'broker_health_or_identity_mismatch'],
    [[health,{...capacity,device_fingerprint:'sha256:'+'e'.repeat(64)}],'device_identity_or_freshness_mismatch'],
    [[health,{...capacity,remote_last_seen_at:new Date(now-60000).toISOString()}],'device_identity_or_freshness_mismatch'],
  ]){
    const {calls,run}=setup(bodies);
    assert.equal((await run()).state,want);
    assert.ok(calls.every(x=>!x.opts.headers.authorization));
  }
});
test('HTTP 200 arbitrary payload or root privileged operator cannot pass',async()=>{
  for(const bad of [{ok:true},{...status,execution:{...status.execution,root_privilege:true}}]){
    const {run}=setup([health,capacity,bad]);
    assert.equal((await run()).state,'remote_operator_contract_invalid');
  }
});
test('real status contract projection stays redacted and only status receives bearer',async()=>{
  const {calls,run}=setup();
  const result=await run();
  assert.equal(result.state,'authenticated_status_matches_pinned_identity');
  assert.equal(result.physical_device_independently_attested_by_probe,false);
  assert.equal(result.maintenance_mutation_performed,false);
  assert.equal(calls.length,5);
  assert.ok(calls.every(x=>x.opts.method==='GET'&&x.opts.redirect==='error'));
  assert.deepEqual(calls.filter(x=>x.opts.headers.authorization).map(x=>x.url),[endpoint+'/v1/operator/status']);
  const output=JSON.stringify(result);
  for(const privateValue of [token,identity.device_fingerprint,identity.deployment_receipt_ref,identity.broker_instance_id,'never-print-this'])assert.ok(!output.includes(privateValue));
});
test('post-status broker rotation or stale capacity prevents readiness',async()=>{
  const {run}=setup([health,capacity,status,{...health,instance_id:'other'},capacity]);
  const result=await run();
  assert.equal(result.state,'identity_continuity_lost');
  assert.equal(result.broker_pin_matches,false);
});
test('transport failure is redacted and never a readiness claim',async()=>{
  const {run}=setup([new Error(token)]);
  const result=await run();
  assert.equal(result.state,'remote_operator_probe_error');
  assert.ok(!JSON.stringify(result).includes(token));
});

test('receipt privacy contract cannot be omitted or downgraded',async()=>{
  for(const value of [undefined,null,'plaintext_payloads','hashes_and_metadata_only_extra']){
    const {calls,run}=setup([health,capacity,{...status,receipt_semantics:value}]);
    const result=await run();
    assert.equal(result.state,'remote_operator_contract_invalid');
    assert.equal(result.operator_contract_verified,false);
    assert.equal(result.authenticated_status_observed,true);
    assert.equal(result.mutation_performed,false);
    assert.equal(calls.length,3);
  }
});

test('shared bounded status contract rejects malformed roots and duplicate programs at pinned admission',async()=>{
  for(const bad of [
    {...status,roots:['home','../private']},
    {...status,execution:{...status.execution,programs:['git','git']}},
    {...status,roots:['evercraft']},
    {...status,execution:{...status.execution,programs:['systemctl']}},
    {...status,network_observation:{...status.network_observation,authority:{read_only:false}}},
  ]){
    const {calls,run}=setup([health,capacity,bad]);
    const result=await run();
    assert.equal(result.state,'remote_operator_contract_invalid');
    assert.equal(result.operator_contract_verified,false);
    assert.equal(result.mutation_performed,false);
    assert.equal(calls.length,3);
  }
});
