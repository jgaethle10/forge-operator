import test from 'node:test';
import assert from 'node:assert/strict';
import { benchmarkOne, balancedPlan, summarizeTrials, CODECS } from './codec-trial.mjs';
const records=[{id:'example-1',payload:'Root mission: 0123456789abcdef01234567 a repeated string'},{id:'example-2',payload:'Root mission: 0123456789abcdef01234567 a repeated string'}];
const results=Object.fromEntries(CODECS.map(c=>[c,benchmarkOne(c,records)]));
for(const codec of CODECS)test(codec+' independently authenticates gzip roundtrip',()=>{
  const r=results[codec];
  assert.equal(r.codec,codec);assert.equal(r.records,2);assert.equal(r.all_exact_roundtrip,true);
  assert.equal(r.gzip_exact_roundtrip,true);assert.ok(r.raw_bytes>0&&r.gzip_bytes>0);
  assert.ok(!JSON.stringify(r).includes(records[0].payload));
});
test('invalid codec and record schema rejected',()=>{
  assert.throws(()=>benchmarkOne('unknown',records),/unknown_codec/);
  assert.throws(()=>benchmarkOne('full',[{...records[0],extra:1}]),/invalid_records/);
});
test('all six orders balance each codec twice in each position',()=>{
  const plan=balancedPlan();assert.equal(plan.length,18);
  assert.equal(new Set(Array.from({length:6},(_,i)=>plan.slice(i*3,i*3+3).map(x=>x.codec).join(','))).size,6);
  for(const c of CODECS)for(let p=1;p<=3;p++)assert.equal(plan.filter(x=>x.codec===c&&x.position===p).length,2);
});
function fixture(){
  return balancedPlan().map((entry,i)=>{
    const hash=i.toString(16).padStart(64,'0');
    return {...entry,receipt:{
      schema:'evercraft.research.memory-packet.private-benchmark-receipt.v1',status:'verified',scope:'private_cohort',
      benchmark:{...results[entry.codec],worker_cgroup_path_sha256:hash},
      resource_observation:{network_namespace_isolated:true,memory_peak_within_limit:true,no_memory_limit_events:true,no_oom_events:true,no_pid_limit_events:true,
        cpu_quota_usec:100000,cpu_period_usec:100000,memory_max_bytes:536870912,memory_swap_max_bytes:0,pids_max:16,
        cgroup_path_sha256:hash,memory_peak_bytes:100000,cpu_usage_usec:200000,cpu_throttled_usec:0},
      input_observation:{unchanged_during_run:true,owner_only_permissions:true,bytes:1000},
      controls:{private_payloads_in_receipt:false,signing_keys_in_receipt:false,external_network:false,source_archive_write:false,production_mutation:false,external_cash_spend_usd:0}
    }};
  });
}
test('summary requires eighteen fresh verified cgroups and reports per-objective results',()=>{
  const s=summarizeTrials(fixture());assert.equal(s.trials,18);assert.equal(s.distinct_service_cgroups,18);assert.equal(s.record_format_roundtrips,36);
  for(const c of CODECS)assert.equal(s.by_codec[c].trials,6);
  assert.ok(CODECS.includes(s.observed_winners.gzip_size));
});
test('missing, reordered, or duplicate-cgroup trial fails closed',()=>{
  assert.throws(()=>summarizeTrials(fixture().slice(1)),/incomplete_plan/);
  const a=fixture();[a[0],a[1]]=[a[1],a[0]];assert.throws(()=>summarizeTrials(a),/trial_not_verified/);
  const b=fixture();b[1].receipt.resource_observation.cgroup_path_sha256=b[0].receipt.resource_observation.cgroup_path_sha256;
  b[1].receipt.benchmark.worker_cgroup_path_sha256=b[0].receipt.benchmark.worker_cgroup_path_sha256;
  assert.throws(()=>summarizeTrials(b),/trial_not_verified/);
});
test('rejects changed input size, failed gzip, missing isolation and child cgroup mismatch',()=>{
  const a=fixture();a[2].receipt.input_observation.bytes++;assert.throws(()=>summarizeTrials(a),/cohort_changed/);
  const b=fixture();b[2].receipt.benchmark.gzip_exact_roundtrip=false;assert.throws(()=>summarizeTrials(b),/trial_not_verified/);
  const c=fixture();c[2].receipt.resource_observation.network_namespace_isolated=false;assert.throws(()=>summarizeTrials(c),/trial_not_verified/);
  const d=fixture();d[2].receipt.benchmark.worker_cgroup_path_sha256='f'.repeat(64);assert.throws(()=>summarizeTrials(d),/trial_not_verified/);
});
