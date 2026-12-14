import test from 'node:test';
import assert from 'node:assert/strict';
import {ByteCache,makeTrace,chooseLayout,workloadBenchmark} from './workload-memory.mjs';

test('byte cache evicts least recent entry, retains hot entries and never exceeds capacity',()=>{
  const c=new ByteCache(6),load=()=>Buffer.alloc(3,1);
  c.get('a',load);c.get('b',load);c.get('a',()=>{throw Error('unexpected fetch')});
  c.get('c',load);
  assert.equal(c.entries.has('b'),false);
  assert.equal(c.entries.has('a'),true);
  assert.deepEqual(c.metrics(),{logical_bytes:9,cache_hits:1,object_fetches:3,evictions:1,cache_peak_bytes:6});
});
test('zero capacity and oversized buffers are never retained',()=>{
  for(const cap of [0,2]){
    const c=new ByteCache(cap);c.get('a',()=>Buffer.alloc(3));c.get('a',()=>Buffer.alloc(3));
    assert.equal(c.metrics().logical_bytes,6);assert.equal(c.metrics().cache_hits,0);assert.equal(c.used,0);
  }
  assert.throws(()=>new ByteCache(-1),/cache_capacity/);
});
test('trace is reproducible, bounded, unique per query and distinct across seeds',()=>{
  for(const profile of ['sparse','local','mixed']){
    const a=makeTrace(100,profile,1),b=makeTrace(100,profile,2);
    assert.deepEqual(a,makeTrace(100,profile,1));
    assert.notDeepEqual(a,b);
    for(const q of a){assert.equal(q.length,new Set(q).size);assert.ok(q.every(i=>i>=0&&i<100));}
  }
  assert.ok(makeTrace(100,'local',1).some(q=>q[0]%5!==0));
  assert.throws(()=>makeTrace(0,'local',1),/trace_config/);
});
test('layout choice uses training only and charges stored bytes',()=>{
  const rows=[{name:'a',stored_bytes:100,train:{logical_bytes:80},test:{logical_bytes:99999}},{name:'b',stored_bytes:200,train:{logical_bytes:0},test:{logical_bytes:0}}];
  assert.equal(chooseLayout(rows),'a');
  rows[0].test.logical_bytes=0;rows[1].test.logical_bytes=99999;
  assert.equal(chooseLayout(rows),'a');
  assert.throws(()=>chooseLayout([]),/selection_input/);
});
test('full replay authenticates every request and reports finite cache and test regret',()=>{
  const records=Array.from({length:23},(_,i)=>({id:'r-'+i,payload:'shared context '.repeat(40)+i}));
  const report=workloadBenchmark(records);
  assert.equal(report.cases.length,9);
  assert.notEqual(report.train_seed,report.test_seed);
  for(const c of report.cases){
    assert.equal(c.layouts.length,6);
    assert.equal(c.selected_test_cost-c.oracle_test_cost,c.regret_bytes);
    assert.ok(c.regret_bytes>=0);
    for(const l of c.layouts)for(const phase of ['train','test']){
      assert.equal(l[phase].queries,24);assert.ok(l[phase].cache_peak_bytes<=c.cache_capacity_bytes);
      if(c.cache_capacity_bytes===0)assert.equal(l[phase].cache_hits,0);
    }
  }
  assert.ok(!JSON.stringify(report).includes(records[0].payload));
});
