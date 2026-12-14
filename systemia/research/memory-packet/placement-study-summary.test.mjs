import test from 'node:test';
import assert from 'node:assert/strict';
import {SHARDS,summarizePlacement} from './placement-study-summary.mjs';
import {placementConfig} from './workload-memory.mjs';
const names=['monolithic','indexed_1','group_2','group_5','group_10','group_20'];
function receipts(){
  return SHARDS.map((shard,i)=>{
    const label='private-placement-'+shard,config=placementConfig(label);
    const metrics=(n,bytes)=>({queries:n,requested_records:n,logical_bytes:bytes,cache_hits:0,object_fetches:n,evictions:0,cache_peak_bytes:0});
    const cases=[0,16384,65536].map(cap=>({
      cache_capacity_bytes:cap,layouts:names.map((name,j)=>({name,stored_bytes:100+j,
        training:Object.fromEntries([24,96,384].map(n=>[n,metrics(n,n*(j===2?1:10+j))])),
        test:metrics(24,24*(j===2?2:10+j))})),
      decisions:[24,96,384].map(n=>({training_queries:n,selected_on_train:'group_2',test_oracle:'group_2',selected_test_cost:150,oracle_test_cost:150,baseline_test_cost:340,regret_bytes:0}))
    }));
    return {schema:'evercraft.research.memory-packet.private-benchmark-receipt.v1',status:'verified',scope:'private_cohort',
      benchmark:{label,...config,records:100,all_exact_roundtrip:true,equally_authenticated:true,ephemeral_test_key:true,training_windows:[24,96,384],evaluation_queries:24,layout_query_executions:7344,cases},
      saban_grant:{admission:{admitted:true,logical_agents:1,physical_workers:1,work_items:1,max_attempts_per_job:1},
        enforcement:{cpu_quota_percent:100,cpu_quota_period_usec:100000,memory_max_bytes:536870912,memory_swap_max_bytes:0,tasks_max:16,runtime_max_seconds:180}},
      resource_observation:{cpu_quota_usec:100000,cpu_period_usec:100000,memory_max_bytes:536870912,memory_peak_bytes:1000,memory_swap_max_bytes:0,memory_swap_current_bytes:0,pids_max:16,memory_events:{max:0,oom:0,oom_kill:0},pids_events:{max:0},network_namespace_isolated:true,cgroup_path_sha256:i.toString(16).padStart(64,'0')},
      input_observation:{bytes:1000,unchanged_during_run:true,regular_file:true,owner_only_permissions:true},
      controls:{private_payloads_in_receipt:false,signing_keys_in_receipt:false,production_mutation:false,source_archive_write:false,external_network:false,external_cash_spend_usd:0}};
  });
}
test('complete paired receipt set and fixed train-only baseline',()=>{
  const s=summarizePlacement(receipts());
  assert.equal(s.layout_query_executions,66096);assert.equal(s.paired_decisions,81);assert.equal(s.distinct_cgroups,9);
  for(const w of s.windows){assert.equal(w.fixed_train_selected,'group_2');assert.equal(w.oracle_matches,27);assert.equal(w.aggregate_normalized_regret,0);}
});
test('rejects missing, duplicate and resource-violating evidence',()=>{
  const r=receipts();assert.throws(()=>summarizePlacement(r.slice(1)));
  assert.throws(()=>summarizePlacement([...r.slice(1),r[1]]));
  r[1].resource_observation.cgroup_path_sha256=r[0].resource_observation.cgroup_path_sha256;
  assert.throws(()=>summarizePlacement(r));
  const s=receipts();s[0].resource_observation.memory_events.oom=1;assert.throws(()=>summarizePlacement(s));
});
test('rejects tampered decisions and mismatched corpus metadata',()=>{
  const r=receipts();r[0].benchmark.cases[0].decisions[0].selected_test_cost++;
  assert.throws(()=>summarizePlacement(r));
  const s=receipts();s[0].input_observation.bytes++;assert.throws(()=>summarizePlacement(s));
});
