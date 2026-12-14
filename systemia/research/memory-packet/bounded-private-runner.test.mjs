import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { assertAppliedLimits, isNetworkNamespaceIsolated, parseJsonOutput, privateInputIdentity, resourceOutcome } from './bounded-private-runner.mjs';

const enforcement={
  cpu_quota_percent:100,
  cpu_quota_period_usec:100000,
  memory_max_bytes:536870912,
  memory_swap_max_bytes:0,
  tasks_max:16,
};

function metrics(){
  return {
    cpu_quota_usec:100000,
    cpu_period_usec:100000,
    memory_max_bytes:536870912,
    memory_swap_max_bytes:0,
    memory_peak_bytes:121634816,
    memory_swap_current_bytes:0,
    memory_events:{low:0,high:0,max:0,oom:0,oom_kill:0},
    pids_max:16,
    pids_current:1,
    pids_events:{max:0},
  };
}

test('validates all applied cgroup limits against the Saban grant',()=>{
  assert.doesNotThrow(()=>assertAppliedLimits(metrics(),enforcement));
});
test('fails closed when memory limit is not actually applied',()=>{
  assert.throws(()=>assertAppliedLimits({...metrics(),memory_max_bytes:null},enforcement),/cgroup_memory_max_not_applied/);
});
test('fails closed when CPU quota is not actually applied',()=>{
  assert.throws(()=>assertAppliedLimits({...metrics(),cpu_quota_usec:null},enforcement),/cgroup_cpu_quota_not_applied/);
});
test('fails closed when swap or task limits are not applied',()=>{
  assert.throws(()=>assertAppliedLimits({...metrics(),memory_swap_max_bytes:null},enforcement),/cgroup_swap_limit_not_applied/);
  assert.throws(()=>assertAppliedLimits({...metrics(),pids_max:null},enforcement),/cgroup_tasks_max_not_applied/);
});
test('detects memory cap and OOM events even if the process returns',()=>{
  const result=resourceOutcome({...metrics(),memory_events:{low:0,high:0,max:1,oom:1,oom_kill:1}},enforcement);
  assert.equal(result.ok,false);
  assert.deepEqual(result.reasons,['memory_max_event','memory_oom_event','memory_oom_kill_event']);
});
test('detects PID cap events even when the process exits normally',()=>{
  const result=resourceOutcome({...metrics(),pids_events:{max:1}},enforcement);
  assert.equal(result.ok,false);
  assert.deepEqual(result.reasons,['task_limit_event']);
});
test('accepts only an exact-roundtrip benchmark summary',()=>{
  const summary={label:'private-cohort',all_exact_roundtrip:true,equally_authenticated:true,records:100};
  assert.deepEqual(parseJsonOutput(JSON.stringify(summary),'private-cohort'),summary);
  assert.throws(()=>parseJsonOutput(JSON.stringify({...summary,all_exact_roundtrip:false}),'private-cohort'),/benchmark_output_invalid/);
  assert.throws(()=>parseJsonOutput(JSON.stringify(summary),'synthetic-preflight'),/benchmark_output_invalid/);
});
test('private input requires a regular owner-only file',()=>{
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'evercraft-private-input-'));
  try{
    const file=path.join(root,'cohort.json');
    fs.writeFileSync(file,'[]',{mode:0o600});
    assert.equal(privateInputIdentity(file).identity.size,2);
    fs.chmodSync(file,0o640);
    assert.throws(()=>privateInputIdentity(file),/private_input_permissions_must_be_owner_only/);
    fs.chmodSync(file,0o600);
    const link=path.join(root,'cohort-link.json');
    fs.symlinkSync(file,link);
    assert.throws(()=>privateInputIdentity(link),/private_input_must_be_regular_file/);
  }finally{fs.rmSync(root,{recursive:true,force:true});}
});

test('requires a distinct network namespace for isolated execution',()=>{
  assert.equal(isNetworkNamespaceIsolated('net:[100]','net:[200]'),true);
  assert.equal(isNetworkNamespaceIsolated('net:[100]','net:[100]'),false);
  assert.equal(isNetworkNamespaceIsolated('','net:[200]'),false);
});
