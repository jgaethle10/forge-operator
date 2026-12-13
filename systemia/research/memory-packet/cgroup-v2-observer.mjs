import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';

const fail=code=>{throw new Error(code);};
const sha=value=>createHash('sha256').update(value).digest('hex');

function parseCounter(value,code){
  const raw=String(value).trim();
  if(!/^\d+$/.test(raw))fail(code);
  const number=Number(raw);
  if(!Number.isSafeInteger(number))fail(code);
  return number;
}

function readLimit(directory,name){
  const raw=fs.readFileSync(path.join(directory,name),'utf8').trim();
  if(raw==='max')return null;
  return parseCounter(raw,'cgroup_limit_invalid:'+name);
}

function parseKeyValues(text,code){
  const out={};
  for(const line of String(text).trim().split(/\n+/)){
    const match=/^([a-z_]+)\s+(\d+)$/.exec(line.trim());
    if(!match||Object.hasOwn(out,match[1]))fail(code);
    out[match[1]]=parseCounter(match[2],code);
  }
  return out;
}

export function parseUnifiedCgroupPath(procCgroupText){
  const matches=String(procCgroupText).split(/\n/).filter(line=>/^0::\//.test(line));
  if(matches.length!==1)fail('cgroup_v2_unified_entry_required');
  const relative=matches[0].slice(3);
  const parts=relative.split('/');
  if(!relative.startsWith('/')||parts.some(part=>part==='..')||relative.includes('\\0'))fail('cgroup_path_invalid');
  return relative;
}

export function readCgroupV2Metrics({
  procCgroupText=fs.readFileSync('/proc/self/cgroup','utf8'),
  cgroupRoot='/sys/fs/cgroup',
}={}){
  const relative=parseUnifiedCgroupPath(procCgroupText);
  const root=fs.realpathSync(cgroupRoot);
  const directory=path.resolve(root,relative.slice(1));
  if(directory!==root&&!directory.startsWith(root+path.sep))fail('cgroup_path_escape');
  const read=name=>fs.readFileSync(path.join(directory,name),'utf8').trim();
  const cpu=read('cpu.max').split(/\s+/);
  if(cpu.length!==2)fail('cgroup_cpu_max_invalid');
  const cpuQuota=cpu[0]==='max'?null:parseCounter(cpu[0],'cgroup_cpu_quota_invalid');
  const cpuPeriod=parseCounter(cpu[1],'cgroup_cpu_period_invalid');
  if(cpuPeriod<=0||(cpuQuota!==null&&cpuQuota<=0))fail('cgroup_cpu_max_invalid');
  const cpuStat=parseKeyValues(read('cpu.stat'),'cgroup_cpu_stat_invalid');
  const memoryEvents=parseKeyValues(read('memory.events'),'cgroup_memory_events_invalid');
  const pidsEvents=parseKeyValues(read('pids.events'),'cgroup_pids_events_invalid');
  for(const required of ['usage_usec','nr_periods','nr_throttled','throttled_usec']){
    if(!Object.hasOwn(cpuStat,required))fail('cgroup_cpu_stat_missing:'+required);
  }
  for(const required of ['low','high','max','oom','oom_kill']){
    if(!Object.hasOwn(memoryEvents,required))fail('cgroup_memory_events_missing:'+required);
  }
  if(!Object.hasOwn(pidsEvents,'max'))fail('cgroup_pids_events_missing:max');
  const memoryMax=readLimit(directory,'memory.max');
  const memorySwapMax=readLimit(directory,'memory.swap.max');
  const pidsMax=readLimit(directory,'pids.max');
  const memoryPeak=parseCounter(read('memory.peak'),'cgroup_memory_peak_invalid');
  const memoryCurrent=parseCounter(read('memory.current'),'cgroup_memory_current_invalid');
  const memorySwapCurrent=parseCounter(read('memory.swap.current'),'cgroup_memory_swap_current_invalid');
  const pidsCurrent=parseCounter(read('pids.current'),'cgroup_pids_current_invalid');
  return {
    schema:'evercraft.research.cgroup-v2-observation.v1',
    cgroup_path_sha256:sha(relative),
    cpu_quota_usec:cpuQuota,
    cpu_period_usec:cpuPeriod,
    cpu_usage_usec:cpuStat.usage_usec,
    cpu_nr_periods:cpuStat.nr_periods,
    cpu_nr_throttled:cpuStat.nr_throttled,
    cpu_throttled_usec:cpuStat.throttled_usec,
    memory_max_bytes:memoryMax,
    memory_peak_bytes:memoryPeak,
    memory_current_bytes:memoryCurrent,
    memory_swap_max_bytes:memorySwapMax,
    memory_swap_current_bytes:memorySwapCurrent,
    memory_events:memoryEvents,
    pids_max:pidsMax,
    pids_current:pidsCurrent,
    pids_events:pidsEvents,
  };
}
