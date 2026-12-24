import fs from 'node:fs';
import os from 'node:os';
import { spawnSync } from 'node:child_process';

function nonNegative(value){
  const n=Number(value);
  return Number.isFinite(n)?Math.max(0,n):0;
}

export function parseNvidiaSmiInventory(stdout=''){
  const gpus=[];
  for(const raw of String(stdout||'').split(/\r?\n/)){
    const line=raw.trim();
    if(!line) continue;
    const match=line.match(/^(.*),\s*([0-9.]+)\s*$/);
    if(!match) continue;
    const name=match[1].trim();
    const memoryMb=nonNegative(match[2]);
    if(!name||!memoryMb) continue;
    gpus.push({name,memory_mb:Math.round(memoryMb)});
  }
  return gpus;
}

function storage(root,fsModule){
  try{
    if(typeof fsModule.statfsSync!=='function') return null;
    const stat=fsModule.statfsSync(root);
    const blockSize=Number(stat.bsize||stat.frsize||0);
    const availableBlocks=Number(stat.bavail??stat.bfree??0);
    if(!Number.isFinite(blockSize)||!Number.isFinite(availableBlocks)) return null;
    return Math.max(0,(blockSize*availableBlocks)/(1024**3));
  }catch{
    return null;
  }
}

export function detectHardwareCapacity({
  root='.',
  osModule=os,
  fsModule=fs,
  run=spawnSync,
}={}){
  const cpuUnits=Math.max(1,Number(osModule.cpus?.()?.length||1));
  const memoryMb=Math.max(64,Math.floor(Number(osModule.totalmem?.()||0)/1024/1024));
  const storageGb=storage(root,fsModule);

  let nvidia=[];
  let gpuProbe='unavailable';
  try{
    const result=run(
      'nvidia-smi',
      ['--query-gpu=name,memory.total','--format=csv,noheader,nounits'],
      {encoding:'utf8',timeout:1500,windowsHide:true}
    );
    if(result?.status===0){
      nvidia=parseNvidiaSmiInventory(result.stdout);
      gpuProbe=nvidia.length?'observed_nvidia_smi':'observed_no_nvidia_gpu';
    }
  }catch{}

  const gpuModels=[...new Set(nvidia.map((gpu)=>gpu.name.toLowerCase()))];
  const vramMb=nvidia.reduce((sum,gpu)=>sum+gpu.memory_mb,0);

  return {
    schema:'evercraft.compute.hardware-capacity.v1',
    cpu_units:cpuUnits,
    memory_mb:memoryMb,
    storage_gb:storageGb==null?0:Number(storageGb.toFixed(2)),
    gpu_units:nvidia.length,
    vram_mb:vramMb,
    gpu_models:gpuModels,
    gpu_inventory:nvidia,
    evidence:{
      cpu:'os.cpus',
      memory:'os.totalmem',
      storage:storageGb==null?'unavailable':'fs.statfs',
      gpu:gpuProbe,
    },
    observed_at:new Date().toISOString(),
  };
}

/** Review-only ceiling for a small CPU pilot on the WSL owner node.
 * Instantaneous observation is not a Yard grant, a reservation or a dispatch.
 * Never treat the WSL virtual disk maximum as physical backing capacity.
 */
export function assessEconomicHeadroom({sample,now=new Date()}={}){
 const age=new Date(now).getTime()-Date.parse(sample?.observed_at);
 const keys=['logical_threads','guest_idle_fraction','host_idle_fraction','guest_available_mb','host_available_mb','guest_free_gib','host_free_gib'];
 const valid=Number.isFinite(age)&&age>=-1000&&age<=60000&&
  sample?.environment==='wsl2_nextgen_review'&&
  keys.every(k=>typeof sample[k]==='number'&&Number.isFinite(sample[k])&&sample[k]>=0)&&
  Number.isSafeInteger(sample.logical_threads)&&sample.logical_threads>=1&&
  sample.guest_idle_fraction<=1&&sample.host_idle_fraction<=1;
 const hold=[];
 let threads=0,memory=0;
 if(!valid)hold.push('missing_invalid_or_stale_capacity_sample');
 else{
  // Owner policy defaults, not measured costs or permanent capacity.
  // Reserve at least 4 GiB RAM in BOTH layers and 64 GiB on BOTH disks.
  // Do not reserve host or guest memory from this observation.
  if(Math.min(sample.guest_free_gib,sample.host_free_gib)<64)hold.push('storage_recovery_reserve');
  if(Math.min(sample.guest_available_mb,sample.host_available_mb)<6144)hold.push('memory_headroom_below_reserve_plus_pilot');
  if(sample.logical_threads<4||Math.min(sample.guest_idle_fraction,sample.host_idle_fraction)<0.75)hold.push('cpu_headroom_below_pilot_threshold');
  if(!hold.length){threads=2;memory=2048;}
 }
 return {schema:'evercraft.compute.economic-headroom-review.v1',
  observed_at:new Date(now).toISOString(),
  status:hold.length?'held':'bounded_pilot_candidate',reasons:hold,
  candidate_cpu_threads:threads,candidate_memory_mb:memory,
  minimum_disk_reserve_gib:64,minimum_memory_reserve_mb:4096,
  measurement_is_reservation:false,capacity_granted:false,dispatch_authorized:false,
  third_party_workloads_authorized:false,profit_verified:false,
  next_gate:hold.length?'wait_or_reconcile_capacity':'existing_yard_reservation_and_workload_scope_review'};
}
