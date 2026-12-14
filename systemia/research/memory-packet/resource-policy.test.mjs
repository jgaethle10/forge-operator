import test from 'node:test';
import assert from 'node:assert/strict';
import { loadMemoryPacketSabanContract, resolveMemoryPacketResourcePolicy } from './resource-policy.mjs';

test('Saban admits exactly one private benchmark worker with a fixed resource envelope',()=>{
  const grant=resolveMemoryPacketResourcePolicy();
  assert.equal(grant.schema,'evercraft.saban.research-resource-grant.v1');
  assert.equal(grant.admission.admitted,true);
  assert.equal(grant.admission.logical_agents,1);
  assert.equal(grant.admission.physical_workers,1);
  assert.equal(grant.admission.max_attempts_per_job,1);
  assert.equal(grant.enforcement.cpu_quota_percent,100);
  assert.equal(grant.enforcement.cpu_quota_period_usec,100000);
  assert.equal(grant.enforcement.memory_max_bytes,512*1024*1024);
  assert.equal(grant.enforcement.memory_swap_max_bytes,0);
  assert.equal(grant.enforcement.tasks_max,16);
  assert.equal(grant.enforcement.runtime_max_seconds,180);
  assert.equal(grant.side_effects.private_payloads_in_receipt,false);
});
test('Saban contract rejects side-effect permission widening',()=>{
  const contract=loadMemoryPacketSabanContract();
  contract.side_effects.default='allow';
  assert.throws(()=>resolveMemoryPacketResourcePolicy(contract),/saban_resource_admission_denied/);
});
test('resource policy rejects CPU quota above the declared ceiling',()=>{
  const contract=loadMemoryPacketSabanContract();
  contract.resources.cpu_units_per_worker=2;
  assert.throws(()=>resolveMemoryPacketResourcePolicy(contract),/saban_resource_cpu_ceiling_exceeded/);
});
test('resource policy rejects memory above the declared ceiling',()=>{
  const contract=loadMemoryPacketSabanContract();
  contract.resources.memory_mb_per_worker=1024;
  assert.throws(()=>resolveMemoryPacketResourcePolicy(contract),/saban_resource_memory_ceiling_exceeded/);
});
test('resource policy rejects swap allowance',()=>{
  const contract=loadMemoryPacketSabanContract();
  contract.resource_enforcement.memory_swap_max_bytes=1;
  assert.throws(()=>resolveMemoryPacketResourcePolicy(contract),/saban_resource_swap_must_be_disabled/);
});
test('resource policy rejects runtime longer than the Saban lease',()=>{
  const contract=loadMemoryPacketSabanContract();
  contract.resource_enforcement.runtime_max_seconds=181;
  assert.throws(()=>resolveMemoryPacketResourcePolicy(contract),/saban_resource_runtime_invalid/);
});
test('resource policy rejects an unsupported cgroup version',()=>{
  const contract=loadMemoryPacketSabanContract();
  contract.resource_enforcement.cgroup_version=1;
  assert.throws(()=>resolveMemoryPacketResourcePolicy(contract),/saban_resource_enforcer_unsupported/);
});
