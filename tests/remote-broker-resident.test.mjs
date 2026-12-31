import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {startNodeSeed} from '../systemia/compute/node-seed.mjs';
import {
  startPrivateBroker,loopbackFromReceipt,verifyCapacity,verifyBrokerHealth,assertFreshBrokerTrustState,approvedResidentOrigin,refreshResidentRoute,brokerFailureEvidence,
} from '../systemia/yard/remote-broker-resident.mjs';

const fingerprint='sha256:'+'a'.repeat(64);
const receipt={
  schema:'evercraft.compute.nodeseed-receipt.v1',
  node_id:'test-node',device_fingerprint:fingerprint,
  endpoint:'http://10.0.0.40:4848',
};
test('NodeSeed receipt is bound to loopback, never advertised LAN',()=>{
  assert.equal(loopbackFromReceipt(receipt),'http://127.0.0.1:4848');
  assert.throws(()=>loopbackFromReceipt({...receipt,endpoint:'https://10.0.0.40:4848'}));
  assert.throws(()=>loopbackFromReceipt({...receipt,endpoint:'http://user:pass@10.0.0.40:4848'}));
});
test('live capacity requires exact device identity and broker workload',()=>{
  const capacity={
    protocol:'evercraft.capacity.v1',node_id:'test-node',
    device_fingerprint:fingerprint,supported_workloads:['systemia.remote-capacity-broker.v1'],
  };
  assert.equal(verifyCapacity(receipt,capacity),true);
  assert.throws(()=>verifyCapacity(receipt,{...capacity,node_id:'impostor'}));
  assert.throws(()=>verifyCapacity(receipt,{...capacity,supported_workloads:[]}));
});
test('broker health must match both instance and Yard receipt',()=>{
  const record={result:{instance_id:'same'},receipt:{receipt_hash:'sha256:abc'}};
  const health={
    ok:true,service:'remote-capacity-broker',runtime:'Evercraft Compute',
    instance_id:'same',deployment_receipt_bound:true,
    deployment_receipt_ref:'sha256:abc',
    secure_envelope_schema:'evercraft.secure-envelope.v1',
  };
  assert.equal(verifyBrokerHealth(health,record),true);
  assert.throws(()=>verifyBrokerHealth({...health,deployment_receipt_bound:false},record));
  assert.throws(()=>verifyBrokerHealth({...health,instance_id:'impostor'},record));
});
test('real private Yard broker deploy / resume / stop uses no public route',async()=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'evercraft-remote-broker-resident-'));
  const allocatorToken='isolated-proof-allocator-secret';
  const seed=await startNodeSeed({
    root,nodeId:'local-resident-proof',
    host:'127.0.0.1',port:0,advertiseHost:'127.0.0.1',
    allocatorToken,announce:false,
  });
  try{
    const first=await startPrivateBroker({root,allocatorToken,port:0,requirePhysical:false});
    assert.equal(first.mode,'deployed');
    const health=await fetch(first.localUrl+'/v1/remote/health').then(r=>r.json());
    assert.equal(health.authorized_devices,0);
    assert.equal(health.deployment_receipt_bound,true);
    assert.equal(health.instance_id,first.record.result.instance_id);
    const route=await first.yard.verifyRoute('evercraft-remote-broker-resident');
    assert.equal(route.ok,false);
    assert.equal(route.state,'public_route_unbound');

    const resumed=await startPrivateBroker({
      root,allocatorToken,port:Number(new URL(first.localUrl).port),
      requirePhysical:false,
    });
    assert.equal(resumed.mode,'resumed');
    assert.equal(resumed.record.result.instance_id,first.record.result.instance_id);

    // Simulate a cold-recovery attempt without touching the live broker:
    // port 0 is not the original listener, while Yard still says ready.
    // The supervisor must HOLD instead of invoking deployRelease and
    // silently rotating the broker instance or its receipt binding.
    const before=resumed.yard.deploymentStatus('evercraft-remote-broker-resident');
    assert.equal(before.state,'ready');
    await assert.rejects(
      startPrivateBroker({root,allocatorToken,port:0,requirePhysical:false}),
      /resident_broker_cold_recovery_requires_manual_cutover/
    );
    const after=resumed.yard.deploymentStatus('evercraft-remote-broker-resident');
    assert.equal(after.state,'ready');
    assert.equal(after.result.instance_id,before.result.instance_id);
    assert.equal(after.receipt.receipt_hash,before.receipt.receipt_hash);

    await resumed.yard.stopDeployment('evercraft-remote-broker-resident',{reason:'proof_complete'});
    const status=JSON.parse(fs.readFileSync(path.join(root,'remote-broker-resident/status.json'),'utf8'));
    assert.equal(status.public_https_verified,false);
    assert.equal(status.production_remote_device_authorized_by_this_runner,false);
  }finally{
    await seed.close();
    fs.rmSync(root,{recursive:true,force:true});
  }
});

test('cold trust guard refuses historical records, malformed files and symlinks',()=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'broker-cold-trust-'));
  try{
    assert.equal(assertFreshBrokerTrustState(root),true);
    for(const [name,schema,key] of [
      ['device-authorizations.json','evercraft.remote-capacity.device-authorizations.v1','decisions'],
      ['control-grants.json','evercraft.remote-capacity.control-grants.v1','grants'],
      ['pending-enrollments.json','evercraft.remote-capacity.pending-enrollments.v1','requests'],
    ]){
      const file=path.join(root,name);
      fs.writeFileSync(file,JSON.stringify({schema,[key]:{old:{}}}));
      assert.throws(()=>assertFreshBrokerTrustState(root),/historical_trust_requires_manual_cutover/);
      fs.writeFileSync(file,JSON.stringify({schema,[key]:{}}));
      assert.equal(assertFreshBrokerTrustState(root),true);
      fs.writeFileSync(file,'broken');
      assert.throws(()=>assertFreshBrokerTrustState(root),/trust_state_unsafe/);
      fs.unlinkSync(file);
      fs.symlinkSync(path.join(root,'absent'),file);
      assert.throws(()=>assertFreshBrokerTrustState(root),/trust_state_unsafe/);
      fs.unlinkSync(file);
    }
  }finally{fs.rmSync(root,{recursive:true,force:true});}
});

test('resident public binding is explicitly approved and remains on the lease-owning Yard instance',async()=>{
  const origin='https://broker.example.invalid';
  assert.equal(approvedResidentOrigin(),null);
  assert.throws(()=>approvedResidentOrigin(origin,''),/approval_required/);
  for(const bad of ['http://broker.example.invalid','https://user:pass@broker.example.invalid','https://broker.example.invalid/path','https://broker.example.invalid/?x=y'])
    assert.throws(()=>approvedResidentOrigin(bad,'owner:test'),/https_origin_required/);
  assert.equal(approvedResidentOrigin(origin,'owner:test'),origin);
  const record={result:{instance_id:'test-instance'},receipt:{receipt_hash:'test-receipt'}};
  const health={ok:true,service:'remote-capacity-broker',runtime:'Evercraft Compute',
    instance_id:'test-instance',deployment_receipt_bound:true, deployment_receipt_ref:'test-receipt',
    secure_envelope_schema:'evercraft.secure-envelope.v1'};
  let writes=0, holds=0;
  const yard={withdrawBrokerPublicRoute(id){
    assert.equal(id,'evercraft-remote-broker-resident');
    holds++;
    delete record.public_route;
  },async verifyPublicRoute(id,opts){
    assert.equal(id,'evercraft-remote-broker-resident');
    assert.deepEqual(opts,{origin,allowLoopbackProof:false});
    writes++;
    return record.public_route={verified:true,scope:'public_https',origin,
      instance_id:record.result.instance_id,deployment_receipt_hash:record.receipt.receipt_hash};
  }};
  const fetchHealth=async url=>{assert.equal(url,origin+'/v1/remote/health');return health;};
  assert.equal((await refreshResidentRoute({yard,record,origin:null,fetchHealth})).public_https_verified,false);
  assert.equal(writes,0);
  assert.equal((await refreshResidentRoute({yard,record,origin,fetchHealth})).public_https_verified,true);
  assert.equal(record.public_route.origin,origin);
  assert.equal(writes,1);
  assert.equal((await refreshResidentRoute({yard,record,origin,fetchHealth:async()=>({...health,instance_id:'wrong'})})).public_https_verified,false);
  assert.equal(writes,1);
  assert.equal(holds,1);
  assert.equal(record.public_route,undefined);
  assert.equal((await refreshResidentRoute({yard,record,origin,fetchHealth:async()=>{throw Error('offline')}})).public_route_state,'hold');
  assert.equal(writes,1);
  assert.equal(holds,2);
});

test('resident failure evidence distinguishes renewal from local health without leaking exception payloads',()=>{
  assert.deepEqual(brokerFailureEvidence('lease_renewal',Error('lease_renewal_not_ok')),{failure_phase:'lease_renewal',failure_code:'lease_renewal_not_ok'});
  assert.deepEqual(brokerFailureEvidence('local_health',new TypeError('fetch failed',{cause:{code:'ECONNREFUSED'}})),{failure_phase:'local_health',failure_code:'ECONNREFUSED'});
  assert.deepEqual(brokerFailureEvidence('local_health',Error('resident_broker_health_identity_or_receipt_mismatch')),{failure_phase:'local_health',failure_code:'resident_broker_health_identity_or_receipt_mismatch'});
  assert.deepEqual(brokerFailureEvidence('local_health',Error('local_http_503')),{failure_phase:'local_health',failure_code:'local_http_503'});
  assert.deepEqual(brokerFailureEvidence('secret-phase',Error('token=fixture-secret')),{failure_phase:'unknown',failure_code:'unclassified'});
});
