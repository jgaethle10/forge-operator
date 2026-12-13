// Adapted from EO-001 resource readback at 1e89a0c914fd2d59d789e91a32ed475ace720973.
// Independent observer for a named Census commissioning service. No start,
// stop, reservation, command execution, or authorization of research.
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {CENSUS} from './research-census-admission.mjs';
const unitPattern=/^evercraft-census-probe-[a-f0-9]{32}\.service$/;
const hex32=/^[a-f0-9]{32}$/;
const segment=/^[A-Za-z0-9_.@:\\-]+$/;
const requireTrue=(ok)=>{if(!ok)throw Error('unverified_cgroup');};
function positive(s){
 requireTrue(typeof s==='string'&&/^[1-9][0-9]*$/.test(s));
 const n=Number(s);requireTrue(Number.isSafeInteger(n));return n;
}
function bounded(read,file,max=128){
 const s=read(file);requireTrue(typeof s==='string'&&Buffer.byteLength(s)<=max);return s.trim();
}
function manager(unit){
 const p=spawnSync('/usr/bin/systemctl',['--user','show',unit,'-p','Id','-p','LoadState','-p','ActiveState','-p','MainPID','-p','ControlGroup','-p','InvocationID','-p','KillMode','-p','Delegate','-p','NoNewPrivileges','-p','PrivateNetwork','-p','ProtectSystem','-p','ProtectHome','-p','RestrictAddressFamilies'],{
  encoding:'utf8',timeout:5000,maxBuffer:8192,stdio:['ignore','pipe','pipe']});
 requireTrue(!p.error&&p.status===0);
 return Object.fromEntries(p.stdout.trim().split('\n').map(l=>{const i=l.indexOf('=');requireTrue(i>0);return [l.slice(0,i),l.slice(i+1)];}));
}
function state(s,unit){
 requireTrue(s?.Id===unit&&s.LoadState==='loaded'&&s.ActiveState==='active'&&hex32.test(s.InvocationID));
 const pid=positive(s.MainPID);requireTrue(pid>1);
 const group=s.ControlGroup;requireTrue(typeof group==='string'&&group.startsWith('/'));
 const parts=group.slice(1).split('/');
 requireTrue(parts.at(-1)===unit&&parts.every(v=>segment.test(v)&&v!=='.'&&v!=='..'));
 return {pid,group,invocation:s.InvocationID};
}
function processStart(read,pid){
 const s=bounded(read,'/proc/'+pid+'/stat',4096),end=s.lastIndexOf(')');
 requireTrue(s.startsWith(pid+' (')&&end>0);
 const fields=s.slice(end+1).trim().split(/\s+/);
 requireTrue(fields.length>=20);return positive(fields[19]);
}
export function observeCensusProbeCgroup({unit,read=p=>fs.readFileSync(p,'utf8'),show=manager}={}){
 try{
  requireTrue(process.platform==='linux'&&unitPattern.test(unit||''));
  const first=state(show(unit),unit),{pid,group,invocation}=first;
  requireTrue(pid!==process.pid);
  const started=processStart(read,pid);
  const membership=()=>bounded(read,'/proc/'+pid+'/cgroup',4096)==='0::'+group;
  requireTrue(membership());
  const leaf=path.join('/sys/fs/cgroup',group);
  requireTrue(leaf==='/sys/fs/cgroup'+group);
  const profile=()=>{
   const memory=positive(bounded(read,leaf+'/memory.max'));
   const tasks=positive(bounded(read,leaf+'/pids.max'));
   const cpu=bounded(read,leaf+'/cpu.max').split(/\s+/);
   requireTrue(cpu.length===2);
   const quota=positive(cpu[0]),period=positive(cpu[1]);
   requireTrue(memory===CENSUS.budget.max_memory_bytes&&tasks===CENSUS.budget.max_tasks&&
    BigInt(quota)*1000n===BigInt(period)*BigInt(CENSUS.budget.cpu_quota_millicores));
   requireTrue(bounded(read,leaf+'/cgroup.events',4096).split('\n').includes('populated 1'));
   return {memory,tasks,quota,period};
  };
  const limits=profile(),second=state(show(unit),unit);
  requireTrue(JSON.stringify(first)===JSON.stringify(second)&&processStart(read,pid)===started&&membership()&&JSON.stringify(profile())===JSON.stringify(limits));
  return {status:'probe_cgroup_observed',unit,invocation_id:invocation,independent_memory_cpu_tasks_readback:true,
   execution_authorized:false,allocation_reserved:false,network_isolation_verified:false,descendant_cleanup_verified:false};
 }catch{return {status:'held',reason:'probe_cgroup_unverified',execution_authorized:false,allocation_reserved:false}}
}

// Attempt-specific independent observation; no commands other than systemctl
// show, no new resource manager. The private supervisor must retain this
// observation and stop the exact invocation before requesting cleanup proof.
const digest=x=>'sha256:'+createHash('sha256').update(JSON.stringify(x)).digest('hex');
const bootPattern=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/;
const allocationIdPattern=/^private_census_[a-f0-9]{32}$/;
const allocationUnit=id=>'evercraft-census-attempt-'+id.slice('private_census_'.length)+'.service';
const boot=read=>{const id=bounded(read,'/proc/sys/kernel/random/boot_id');requireTrue(bootPattern.test(id));return id;};
const statIdentity=(stat,p)=>{
 const s=stat(p);requireTrue(s.isDirectory()&&!s.isSymbolicLink()&&typeof s.dev==='bigint'&&typeof s.ino==='bigint'&&s.ino>0n);
 return {dev:s.dev.toString(),ino:s.ino.toString()};
};
const kernelStat=p=>fs.lstatSync(p,{bigint:true});
const fileRead=p=>fs.readFileSync(p,'utf8');
const stable=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const policy=s=>s.KillMode==='control-group'&&s.Delegate==='no'&&s.NoNewPrivileges==='yes'&&
 s.PrivateNetwork==='yes'&&s.ProtectSystem==='strict'&&s.ProtectHome==='read-only'&&
 s.RestrictAddressFamilies==='AF_UNIX';
const namespaceStat=p=>fs.statSync(p,{bigint:true});
function namespaceIdentity(stat,p){const s=stat(p);return {dev:s.dev.toString(),ino:s.ino.toString()};}
function mountReadOnly(read,pid,target){
 // A path inherits the options of its most-specific covering mount. Requiring
 // an exact mountpoint is incorrect when ProtectSystem=strict remounts an
 // ancestor (for example /tmp) read-only without creating a child mount.
 const rows=bounded(read,'/proc/'+pid+'/mountinfo',262144).split('\n').filter(Boolean)
  .map(row=>row.split(' ')).filter(fields=>fields.length>6&&fields[4]&&fields[5]);
 const covering=rows.filter(fields=>{
  const mountpoint=fields[4];
  return mountpoint==='/'?target.startsWith('/'):target===mountpoint||target.startsWith(mountpoint+'/');
 }).sort((a,b)=>b[4].length-a[4].length);
 requireTrue(covering.length>0);
 return covering[0][5].split(',').includes('ro');
}
function population(read,leaf){
 const rows=bounded(read,leaf+'/cgroup.events',4096).split('\n').filter(x=>x.startsWith('populated '));
 requireTrue(rows.length===1&&/^populated [01]$/.test(rows[0]));return rows[0]==='populated 1';
}
export function observeCensusAllocationCgroup({computeLeaseId,sourceRoot,read=fileRead,show=manager,stat=kernelStat,nsStat=namespaceStat}={}){
 let failedCheck='input_validation';
 try{
  requireTrue(process.platform==='linux'&&allocationIdPattern.test(computeLeaseId||'')&&
   typeof sourceRoot==='string'&&sourceRoot.startsWith('/')&&!/[\s,:]/.test(sourceRoot)&&path.resolve(sourceRoot)===sourceRoot);
  const unit=allocationUnit(computeLeaseId);
  const readActive=()=>{
   failedCheck='systemd_identity';
   const raw=show(unit),s=state(raw,unit),leaf='/sys/fs/cgroup'+s.group;
   failedCheck='systemd_sandbox_policy';
   requireTrue(policy(raw)&&s.pid!==process.pid);
   failedCheck='process_identity';
   const started=processStart(read,s.pid);
   failedCheck='cgroup_membership';
   requireTrue(bounded(read,'/proc/'+s.pid+'/cgroup',4096)==='0::'+s.group);
   failedCheck='kernel_resource_limits';
   const memory=positive(bounded(read,leaf+'/memory.max')),tasks=positive(bounded(read,leaf+'/pids.max'));
   const cpu=bounded(read,leaf+'/cpu.max').split(/\s+/);
   requireTrue(cpu.length===2);
   const quota=positive(cpu[0]),period=positive(cpu[1]);
   requireTrue(memory===CENSUS.budget.max_memory_bytes&&tasks===CENSUS.budget.max_tasks&&
    BigInt(quota)*1000n===BigInt(period)*BigInt(CENSUS.budget.cpu_quota_millicores)&&population(read,leaf));
   failedCheck='network_namespace_isolation';
   const net=namespaceIdentity(nsStat,'/proc/'+s.pid+'/ns/net');
   const hostNet=namespaceIdentity(nsStat,'/proc/self/ns/net');
   requireTrue(!stable(net,hostNet));
   failedCheck='mount_namespace_isolation';
   const mnt=namespaceIdentity(nsStat,'/proc/'+s.pid+'/ns/mnt');
   const hostMnt=namespaceIdentity(nsStat,'/proc/self/ns/mnt');
   requireTrue(!stable(mnt,hostMnt));
   failedCheck='root_read_only_mount';
   requireTrue(mountReadOnly(read,s.pid,'/'));
   failedCheck='checkout_read_only_mount';
   requireTrue(mountReadOnly(read,s.pid,sourceRoot));
   failedCheck='boot_and_cgroup_identity';
   return {unit,compute_lease_id:computeLeaseId,source_read_only_path:sourceRoot,
    boot_id:boot(read),invocation_id:s.invocation,control_group:s.group,pid:s.pid,
    process_start:started,cgroup_identity:statIdentity(stat,leaf),
    network_namespace:net,mount_namespace:mnt,root_filesystem_read_only:true,
    source_checkout_read_only:true,restrict_address_families:'AF_UNIX',
    limits:{memory,tasks,quota,period}};
  };
  failedCheck='active_observation';
  const first=readActive();
  const second=readActive();
  failedCheck='stable_second_observation';
  requireTrue(stable(first,second));
  const observation={schema:'evercraft.compute.census-cgroup-observation.v1',...first};
  return {status:'allocation_cgroup_observed',observation,observation_ref:digest(observation),
   resource_limits_observed:true,capacity_reserved:false,execution_authorized:false};
 }catch{return {status:'held',reason:'allocation_cgroup_unverified',failed_check:failedCheck,
  capacity_reserved:false,execution_authorized:false};}
}
export function observeCensusAllocationCleanup({prior,read=fileRead,show=manager,stat=kernelStat}={}){
 try{
  const o=prior?.observation;
  requireTrue(process.platform==='linux'&&prior?.status==='allocation_cgroup_observed'&&
   o?.schema==='evercraft.compute.census-cgroup-observation.v1'&&prior.observation_ref===digest(o)&&
   allocationIdPattern.test(o.compute_lease_id)&&o.unit===allocationUnit(o.compute_lease_id)&&
   hex32.test(o.invocation_id)&&bootPattern.test(o.boot_id)&&typeof o.control_group==='string'&&o.control_group.startsWith('/'));
  const parts=o.control_group.slice(1).split('/');
  requireTrue(parts.at(-1)===o.unit&&parts.every(v=>segment.test(v)&&v!=='.'&&v!=='..'));
  const leaf='/sys/fs/cgroup'+o.control_group;
  const readStopped=()=>{
   requireTrue(boot(read)===o.boot_id);
   const s=show(o.unit);
   requireTrue(s?.Id===o.unit&&['loaded','not-found'].includes(s.LoadState)&&s.ActiveState==='inactive'&&s.MainPID==='0'&&
    ['',o.invocation_id,'0'.repeat(32)].includes(s.InvocationID)&&['',o.control_group].includes(s.ControlGroup));
   let identity;
   try{identity=statIdentity(stat,leaf);}catch(e){if(e?.code!=='ENOENT')throw e;}
   if(identity){
    requireTrue(stable(identity,o.cgroup_identity)&&!population(read,leaf));
   }
   // Missing files alone are not enough: require stable manager state,
   // the same boot and the exact originally observed leaf.
   return {load:s.LoadState,invocation:s.InvocationID,group:s.ControlGroup,leaf_state:identity?'empty':'absent'};
  };
  const result=readStopped();requireTrue(stable(result,readStopped()));
  const observation={schema:'evercraft.compute.census-cgroup-cleanup-observation.v1',
   compute_lease_id:o.compute_lease_id,allocation_observation_ref:prior.observation_ref,boot_id:o.boot_id,
   invocation_id:o.invocation_id,leaf_state:result.leaf_state};
  return {status:'allocation_cgroup_empty_observed',observation,observation_ref:digest(observation),
   cgroup_subtree_empty:true,descendant_escape_excluded:false,capacity_released:false};
 }catch{return {status:'held',reason:'allocation_cleanup_unverified',cgroup_subtree_empty:false,capacity_released:false};}
}
