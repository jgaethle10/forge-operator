import assert from 'node:assert/strict';
import {STUDY_WINDOWS,validatePlacementStudy,placementConfig} from './workload-memory.mjs';

export const SHARDS=Object.freeze(['local','sparse','mixed'].flatMap(p=>[1,2,3].map(i=>p+'-'+i)));
const sum=xs=>xs.reduce((a,b)=>a+b,0);
const median=xs=>{const s=[...xs].sort((a,b)=>a-b),m=Math.floor(s.length/2);return s.length%2?s[m]:(s[m-1]+s[m])/2;};
const ratio=(a,b)=>a/b;
export function summarizePlacement(receipts){
  assert.equal(receipts.length,SHARDS.length);
  const seen=new Set(),cgroups=new Set(),cases=[];
  let records=null,inputBytes=null;
  for(const receipt of receipts){
    assert.equal(receipt.schema,'evercraft.research.memory-packet.private-benchmark-receipt.v1');
    assert.equal(receipt.status,'verified');assert.equal(receipt.scope,'private_cohort');
    const b=receipt.benchmark,label=b.label,shard=label.replace(/^private-placement-/,'');
    assert.ok(SHARDS.includes(shard)&&!seen.has(shard));seen.add(shard);
    validatePlacementStudy(b,label);
    records??=b.records;inputBytes??=receipt.input_observation.bytes;
    assert.equal(b.records,records);assert.equal(receipt.input_observation.bytes,inputBytes);
    assert.ok(Number.isSafeInteger(inputBytes)&&inputBytes>0);
    const g=receipt.saban_grant,e=g.enforcement,m=receipt.resource_observation;
    assert.equal(g.admission.admitted,true);
    for(const k of ['logical_agents','physical_workers','work_items','max_attempts_per_job'])assert.equal(g.admission[k],1);
    assert.equal(e.cpu_quota_percent,100);assert.equal(e.cpu_quota_period_usec,100000);
    assert.equal(e.memory_max_bytes,536870912);assert.equal(e.memory_swap_max_bytes,0);assert.equal(e.tasks_max,16);assert.equal(e.runtime_max_seconds,180);
    assert.equal(m.cpu_quota_usec,100000);assert.equal(m.cpu_period_usec,100000);assert.equal(m.memory_max_bytes,536870912);
    assert.ok(Number.isSafeInteger(m.memory_peak_bytes)&&m.memory_peak_bytes>0&&m.memory_peak_bytes<=536870912);
    assert.equal(m.memory_swap_max_bytes,0);assert.equal(m.memory_swap_current_bytes,0);assert.equal(m.pids_max,16);
    for(const k of ['max','oom','oom_kill'])assert.equal(m.memory_events[k],0);
    assert.equal(m.pids_events.max,0);assert.equal(m.network_namespace_isolated,true);
    assert.match(m.cgroup_path_sha256,/^[a-f0-9]{64}$/);assert.ok(!cgroups.has(m.cgroup_path_sha256));cgroups.add(m.cgroup_path_sha256);
    assert.equal(receipt.input_observation.unchanged_during_run,true);
    for(const k of ['regular_file','owner_only_permissions'])assert.equal(receipt.input_observation[k],true);
    for(const k of ['private_payloads_in_receipt','signing_keys_in_receipt','production_mutation','source_archive_write','external_network'])assert.equal(receipt.controls[k],false);
    assert.equal(receipt.controls.external_cash_spend_usd,0);
    for(const c of b.cases)cases.push({shard,profile:b.profile,cache_capacity_bytes:c.cache_capacity_bytes,...c});
  }
  // A fixed layout is chosen using aggregate TRAINING scores only, separately
  // for each observation window, and compared on identical evaluation cases.
  const windows=STUDY_WINDOWS.map(n=>{
    const fixed=cases[0].layouts.map(l=>({name:l.name,
      train_numerator:sum(cases.map(c=>{const r=c.layouts.find(x=>x.name===l.name);return n*r.stored_bytes+24*r.training[n].logical_bytes;}))
    })).sort((a,b)=>a.train_numerator-b.train_numerator||a.name.localeCompare(b.name))[0].name;
    const rows=cases.map(c=>{
      const d=c.decisions.find(x=>x.training_queries===n),f=c.layouts.find(x=>x.name===fixed);
      return {shard:c.shard,profile:c.profile,cache_capacity_bytes:c.cache_capacity_bytes,...d,
        fixed_test_cost:f.stored_bytes+f.test.logical_bytes,normalized_regret:ratio(d.regret_bytes,d.oracle_test_cost)};
    });
    const selected=sum(rows.map(r=>r.selected_test_cost)),oracle=sum(rows.map(r=>r.oracle_test_cost)),
      mono=sum(rows.map(r=>r.baseline_test_cost)),fixedCost=sum(rows.map(r=>r.fixed_test_cost));
    return {training_queries:n,cases:rows.length,oracle_matches:rows.filter(r=>r.regret_bytes===0).length,
      beats_monolithic:rows.filter(r=>r.selected_test_cost<r.baseline_test_cost).length,fixed_train_selected:fixed,
      selected_cost:selected,oracle_cost:oracle,monolithic_cost:mono,fixed_cost:fixedCost,
      aggregate_normalized_regret:ratio(selected-oracle,oracle),median_normalized_regret:median(rows.map(r=>r.normalized_regret)),
      worst_normalized_regret:Math.max(...rows.map(r=>r.normalized_regret)),
      savings_vs_monolithic:ratio(mono-selected,mono),savings_vs_fixed:ratio(fixedCost-selected,fixedCost),
      exploratory_regret_gate_pass:ratio(selected-oracle,oracle)<=0.1,rows};
  });
  return {schema:'evercraft.research.placement-study-summary.v1',status:'verified_complete',records,
    shards:seen.size,distinct_cgroups:cgroups.size,layout_query_executions:sum(receipts.map(r=>r.benchmark.layout_query_executions)),
    evaluation_cases:cases.length,paired_decisions:cases.length*STUDY_WINDOWS.length,
    scope:'one corpus; synthetic seed replication; logical byte objective; no production or independent cohort claim',windows};
}
