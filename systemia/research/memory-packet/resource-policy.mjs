import fs from 'node:fs';
import { admitMultiplicationRequest } from '../../saban/admission.mjs';

const MiB=1024*1024;
const fail=code=>{throw new Error(code);};

export function loadMemoryPacketSabanContract(){
  return JSON.parse(fs.readFileSync(new URL('./saban-resource-contract.json',import.meta.url),'utf8'));
}

export function resolveMemoryPacketResourcePolicy(contract=loadMemoryPacketSabanContract()){
  if(contract?.schema!=='evercraft.saban.research-resource-contract.v1')fail('saban_research_resource_contract_required');
  const admission=admitMultiplicationRequest({
    contract,
    requestedLogicalAgents:1,
    requestedPhysicalWorkers:1,
    requestedWorkItems:1,
    requestedAttempts:1,
    budget:contract.budget||{},
  });
  if(admission.admitted!==true)fail('saban_resource_admission_denied:'+admission.reason);
  if(admission.grant.logical_agents!==1||admission.grant.physical_workers!==1||admission.grant.max_attempts_per_job!==1)fail('saban_resource_grant_mismatch');

  const resources=contract.resources||{};
  const enforcement=contract.resource_enforcement||{};
  const cpuUnits=Number(resources.cpu_units_per_worker);
  const memoryMb=Number(resources.memory_mb_per_worker);
  const cpuQuotaPercent=cpuUnits*100*admission.grant.physical_workers;
  const memoryMaxBytes=memoryMb*MiB*admission.grant.physical_workers;
  const cpuQuotaPeriodUsec=Number(enforcement.cpu_quota_period_usec);
  const tasksMax=Number(enforcement.tasks_max);
  const runtimeMaxSeconds=Number(enforcement.runtime_max_seconds);
  const memorySwapMaxBytes=Number(enforcement.memory_swap_max_bytes);
  const memoryMaxMb=Number(enforcement.memory_max_mb);

  if(!Number.isFinite(cpuUnits)||cpuUnits<=0||!Number.isInteger(cpuQuotaPercent))fail('saban_resource_cpu_invalid');
  if(!Number.isFinite(memoryMb)||memoryMb<=0||!Number.isSafeInteger(memoryMaxBytes))fail('saban_resource_memory_invalid');
  if(enforcement.manager!=='systemd-user-transient-service'||enforcement.cgroup_version!==2)fail('saban_resource_enforcer_unsupported');
  if(!Number.isSafeInteger(cpuQuotaPeriodUsec)||cpuQuotaPeriodUsec<1000)fail('saban_resource_cpu_period_invalid');
  if(!Number.isSafeInteger(tasksMax)||tasksMax<2)fail('saban_resource_tasks_invalid');
  if(!Number.isSafeInteger(runtimeMaxSeconds)||runtimeMaxSeconds<1||runtimeMaxSeconds>admission.grant.lease_seconds)fail('saban_resource_runtime_invalid');
  if(memorySwapMaxBytes!==0)fail('saban_resource_swap_must_be_disabled');
  if(!Number.isFinite(memoryMaxMb)||memoryMaxMb<=0||memoryMb*admission.grant.physical_workers>memoryMaxMb)fail('saban_resource_memory_ceiling_exceeded');
  if(!Number.isFinite(Number(enforcement.cpu_quota_percent))||cpuQuotaPercent>Number(enforcement.cpu_quota_percent))fail('saban_resource_cpu_ceiling_exceeded');
  if(cpuQuotaPercent>1000)fail('saban_resource_cpu_unbounded');

  return {
    schema:'evercraft.saban.research-resource-grant.v1',
    software_id:contract.software_id,
    admission:{
      admitted:true,
      reason:admission.reason,
      logical_agents:admission.grant.logical_agents,
      physical_workers:admission.grant.physical_workers,
      work_items:admission.grant.work_items,
      max_attempts_per_job:admission.grant.max_attempts_per_job,
      lease_seconds:admission.grant.lease_seconds,
    },
    enforcement:{
      manager:enforcement.manager,
      cgroup_version:2,
      cpu_quota_percent:cpuQuotaPercent,
      cpu_quota_period_usec:cpuQuotaPeriodUsec,
      memory_max_bytes:memoryMaxBytes,
      memory_swap_max_bytes:memorySwapMaxBytes,
      tasks_max:tasksMax,
      runtime_max_seconds:runtimeMaxSeconds,
    },
    side_effects:{
      source_archive_write:false,
      external_network:false,
      production_mutation:false,
      external_cash_spend_usd:0,
      private_payloads_in_receipt:false,
    },
  };
}
