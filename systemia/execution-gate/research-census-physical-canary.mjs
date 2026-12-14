// Explicit owner-local commissioning only: fixed inert service, never the scanner.
// No production registration, scheduler, capacity grant or paid computation.
import os from 'node:os';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {randomBytes} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {CENSUS} from './research-census-admission.mjs';
import {observeCensusAllocationCgroup,observeCensusAllocationCleanup} from './research-census-cgroup-observer.mjs';
const idPattern=/^private_census_[a-f0-9]{32}$/;
const hash=x=>typeof x==='string'&&/^sha256:[a-f0-9]{64}$/.test(x);
const held=(reason,extra={})=>({status:'held',reason,...extra,capacity_reserved:false,execution_authorized:false,scanner_executed:false});
function command(file,args){
 const r=spawnSync(file,args,{encoding:'utf8',stdio:['ignore','pipe','pipe'],timeout:15000,maxBuffer:8192});
 return !r.error&&r.status===0;
}
export function runCensusPhysicalCanary({authorize=false,hostname=os.hostname(),platform=process.platform,
 newId=()=> 'private_census_'+randomBytes(16).toString('hex'),invoke=command,
 observe=observeCensusAllocationCgroup,observeCleanup=observeCensusAllocationCleanup,sourceRoot=process.cwd()}={}){
 if(authorize!==true||platform!=='linux'||hostname.toLowerCase()!=='nextgen')return held('owner_nextgen_authorization_required');
 const id=newId();
 if(!idPattern.test(id||'')||typeof sourceRoot!=='string'||!sourceRoot.startsWith('/')||/[\s,:]/.test(sourceRoot)||path.resolve(sourceRoot)!==sourceRoot)return held('invalid_canary_identity');
 const unit='evercraft-census-attempt-'+id.slice('private_census_'.length)+'.service';
 const budget=CENSUS.budget;
 const args=['--user','--unit='+unit,'--property=Type=exec','--property=KillMode=control-group',
  '--property=Delegate=no','--property=NoNewPrivileges=yes','--property=SendSIGKILL=yes',
  '--property=TimeoutStopSec=5s','--property=RuntimeMaxSec='+budget.wall_seconds+'s',
  '--property=PrivateNetwork=yes','--property=ProtectSystem=strict','--property=ProtectHome=read-only',
  '--property=RestrictAddressFamilies=none','--property=SystemCallArchitectures=native',
  '--property=SystemCallFilter=~@network-io @mount io_uring_setup','--property=RestrictNamespaces=yes',
  '--property=PrivateMounts=yes','--property=StandardInput=null','--property=StandardOutput=null','--property=StandardError=null',
  '--property=ReadOnlyPaths=/sys/fs/cgroup',
  '--property=ReadOnlyPaths='+sourceRoot,
  '--property=MemoryMax='+budget.max_memory_bytes,'--property=TasksMax='+budget.max_tasks,
  '--property=CPUQuota='+(budget.cpu_quota_millicores/10)+'%','--','/bin/sh','-c','/usr/bin/sleep '+budget.wall_seconds+' & wait'];
 let started=false,stopAttempted=false;
 try{
  if(invoke('/usr/bin/systemd-run',args)!==true)return held('start_not_confirmed',{automatic_runtime_ceiling_requested:true});
  started=true;
  // Let the fixed inert child enter the exact unit cgroup before observing it.
  if(!command('/usr/bin/sleep',['0.1'])){
   stopAttempted=true;
   const stopConfirmed=invoke('/usr/bin/systemctl',['--user','stop',unit])===true;
   return held('descendant_settle_not_confirmed',{start_confirmed:true,stop_attempted:true,stop_confirmed,automatic_runtime_ceiling_requested:true});
  }
  const prior=observe({computeLeaseId:id,sourceRoot});
  const valid=o=>o?.status==='allocation_cgroup_observed'&&o.observation?.compute_lease_id===id&&
   o.observation.unit===unit&&o.observation.source_read_only_path===sourceRoot&&
   Array.isArray(o.observation.processes)&&o.observation.processes.length===2&&
   Array.isArray(o.observation.process_controls)&&o.observation.process_controls.length===2&&
   o.observation.process_controls.every((p,i)=>p&&p.pid===o.observation.processes[i].pid&&p.security?.no_new_privileges===true&&p.security?.capabilities_effective_zero===true&&
    p.security?.capabilities_permitted_zero===true&&p.security?.capabilities_ambient_zero===true&&p.security?.seccomp_mode===2)&&
   o.observation.processes.every(p=>p&&Number.isSafeInteger(p.pid)&&p.pid>1&&Number.isSafeInteger(p.start)&&p.start>0)&&
   new Set(o.observation.processes.map(p=>p.pid)).size===2&&
   o.observation.network_namespace!==undefined&&o.observation.network_isolation_verified===true&&
   o.observation.cgroup_hierarchy_read_only===true&&o.observation.descendant_escape_controls_verified===true&&
   o.observation.source_checkout_read_only===true&&o.observation.restrict_address_families==='none'&&
   o.observation.system_call_architectures==='native'&&o.observation.restrict_namespaces==='yes'&&
   o.observation.private_mounts===true&&o.observation.stdio_null===true&&
   o.observation.system_call_filter_verified===true&&hash(o.observation_ref)&&o.resource_limits_observed===true;
  if(!valid(prior))return held('active_observation_unverified',{
   automatic_runtime_ceiling_requested:true,start_confirmed:true,unit,
   observer_reason:typeof prior?.reason==='string'?prior.reason:null,
   observer_failed_check:typeof prior?.failed_check==='string'?prior.failed_check:null
  });
  // Check the same invocation immediately before stopping. Do not stop a
  // replacement or retry an uncertain start/stop. RuntimeMaxSec is a backstop,
  // not observed cleanup or evidence of absolute descendant containment.
  const current=observe({computeLeaseId:id,sourceRoot});
  if(!valid(current)||prior.observation_ref!==current.observation_ref)return held('invocation_changed',{automatic_runtime_ceiling_requested:true});
  stopAttempted=true;
  if(invoke('/usr/bin/systemctl',['--user','stop',unit])!==true)return held('stop_not_confirmed',{automatic_runtime_ceiling_requested:true});
  const cleanup=observeCleanup({prior});
  if(cleanup?.status!=='allocation_cgroup_empty_observed'||cleanup.cgroup_subtree_empty!==true||cleanup.processes_gone!==true||
   cleanup.descendant_escape_excluded!==true||cleanup.observation?.descendant_escape_excluded!==true||
   cleanup.observation?.observed_process_count!==2||
   cleanup.descendant_escape_controls_verified!==true||cleanup.observation?.descendant_escape_controls_verified!==true||
   cleanup.observation?.compute_lease_id!==id||cleanup.observation.allocation_observation_ref!==prior.observation_ref||
   !hash(cleanup.observation_ref))return held('cleanup_not_confirmed',{automatic_runtime_ceiling_requested:true});
  return {status:'inert_attempt_lifecycle_observed',allocation_observation_ref:prior.observation_ref,
   cleanup_observation_ref:cleanup.observation_ref,resource_limits_observed:true,cgroup_subtree_empty:true,
   capacity_reserved:false,capacity_released:false,descendant_escape_excluded:true,descendant_escape_controls_verified:true,
   network_namespace_separated:true,network_address_families_restricted:true,network_isolation_verified:true,
   cgroup_hierarchy_read_only_verified:true,source_checkout_read_only_verified:true,
   execution_authorized:false,scanner_executed:false};
 }catch{return held('canary_lifecycle_uncertain',{start_confirmed:started,stop_attempted:stopAttempted,automatic_runtime_ceiling_requested:true});}
}
if(process.argv[1]&&fileURLToPath(import.meta.url)===path.resolve(process.argv[1])){
 const result=runCensusPhysicalCanary({authorize:process.argv.length===3&&process.argv[2]==='--commission-owned-canary'});
 console.log(JSON.stringify(result,null,2));
 if(result.status!=='inert_attempt_lifecycle_observed')process.exitCode=1;
}
