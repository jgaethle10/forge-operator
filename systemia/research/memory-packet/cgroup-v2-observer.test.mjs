import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseUnifiedCgroupPath, readCgroupV2Metrics } from './cgroup-v2-observer.mjs';

function fixture(){
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'evercraft-cgroup-'));
  const relative='/user.slice/user-1000.slice/app.slice/benchmark.service';
  const directory=path.join(root,relative.slice(1));
  fs.mkdirSync(directory,{recursive:true});
  const files={
    'cpu.max':'100000 100000',
    'cpu.stat':'usage_usec 81234\nnr_periods 120\nnr_throttled 3\nthrottled_usec 2000',
    'memory.max':'536870912',
    'memory.peak':'121634816',
    'memory.current':'8388608',
    'memory.swap.max':'0',
    'memory.swap.current':'0',
    'memory.events':'low 0\nhigh 0\nmax 0\noom 0\noom_kill 0',
    'pids.max':'16',
    'pids.current':'1',
    'pids.events':'max 0',
  };
  for(const [name,value] of Object.entries(files))fs.writeFileSync(path.join(directory,name),value);
  return {root,relative,directory,cleanup:()=>fs.rmSync(root,{recursive:true,force:true})};
}

test('parses one unified cgroup-v2 entry',()=>{
  assert.equal(parseUnifiedCgroupPath('0::/user.slice/app.slice/test.service\n'),'/user.slice/app.slice/test.service');
});
test('rejects missing unified cgroup-v2 entry',()=>{
  assert.throws(()=>parseUnifiedCgroupPath('2:cpu:/user.slice\n'),/cgroup_v2_unified_entry_required/);
});
test('rejects duplicate unified cgroup-v2 entries',()=>{
  assert.throws(()=>parseUnifiedCgroupPath('0::/a\n0::/b\n'),/cgroup_v2_unified_entry_required/);
});
test('rejects parent traversal in cgroup path',()=>{
  assert.throws(()=>parseUnifiedCgroupPath('0::/user.slice/../escape\n'),/cgroup_path_invalid/);
});
test('reads bounded CPU, memory, swap and task counters without exposing cgroup path',()=>{
  const f=fixture();
  try{
    const metrics=readCgroupV2Metrics({procCgroupText:`0::${f.relative}\n`,cgroupRoot:f.root});
    assert.equal(metrics.cpu_quota_usec,100000);
    assert.equal(metrics.cpu_period_usec,100000);
    assert.equal(metrics.cpu_usage_usec,81234);
    assert.equal(metrics.cpu_nr_throttled,3);
    assert.equal(metrics.memory_max_bytes,536870912);
    assert.equal(metrics.memory_peak_bytes,121634816);
    assert.equal(metrics.memory_swap_max_bytes,0);
    assert.equal(metrics.memory_events.oom_kill,0);
    assert.equal(metrics.pids_max,16);
    assert.equal(metrics.pids_current,1);
    assert.equal(metrics.pids_events.max,0);
    assert.equal(Object.hasOwn(metrics,'cgroup_path'),false);
    assert.match(metrics.cgroup_path_sha256,/^[a-f0-9]{64}$/);
  }finally{f.cleanup();}
});
test('represents unbounded cgroup limits explicitly rather than inventing ceilings',()=>{
  const f=fixture();
  try{
    fs.writeFileSync(path.join(f.directory,'memory.max'),'max');
    fs.writeFileSync(path.join(f.directory,'cpu.max'),'max 100000');
    const metrics=readCgroupV2Metrics({procCgroupText:`0::${f.relative}\n`,cgroupRoot:f.root});
    assert.equal(metrics.memory_max_bytes,null);
    assert.equal(metrics.cpu_quota_usec,null);
  }finally{f.cleanup();}
});
test('rejects malformed CPU quota and missing required counters',()=>{
  const f=fixture();
  try{
    fs.writeFileSync(path.join(f.directory,'cpu.max'),'not-a-quota');
    assert.throws(()=>readCgroupV2Metrics({procCgroupText:`0::${f.relative}\n`,cgroupRoot:f.root}),/cgroup_cpu_max_invalid/);
    fs.writeFileSync(path.join(f.directory,'cpu.max'),'100000 100000');
    fs.writeFileSync(path.join(f.directory,'memory.events'),'oom 0\noom_kill 0');
    assert.throws(()=>readCgroupV2Metrics({procCgroupText:`0::${f.relative}\n`,cgroupRoot:f.root}),/cgroup_memory_events_missing/);
  }finally{f.cleanup();}
});
