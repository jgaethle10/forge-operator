// Adapted from EO-001 resource readback at 1e89a0c914fd2d59d789e91a32ed475ace720973.
// Independent observer for a named Census commissioning service. No start,
// stop, reservation, command execution, or authorization of research.
import fs from 'node:fs';
import path from 'node:path';
import {spawnSync} from 'node:child_process';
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
 const p=spawnSync('/usr/bin/systemctl',['--user','show',unit,'-p','Id','-p','LoadState','-p','ActiveState','-p','MainPID','-p','ControlGroup','-p','InvocationID'],{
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
