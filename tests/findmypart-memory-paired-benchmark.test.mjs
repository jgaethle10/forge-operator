import test from 'node:test';
import assert from 'node:assert/strict';
import {runMemoryBenchmark} from '../systemia/findmypart/memory-paired-benchmark.mjs';
test('paired benchmark freezes the denominator and retains all candidate decisions',()=>{
 const r=runMemoryBenchmark();
 assert.equal(r.fixture_count,10);
 assert.match(r.fixture_digest,/^[a-f0-9]{64}$/);
 assert.deepEqual(r,runMemoryBenchmark());
 assert.equal(r.baseline_evaluations,30);
 assert.equal(r.challenger_evaluations,30);
 assert.equal(r.safety_regressions,0);
 assert.ok(r.results.every(x=>x.decision_parity&&x.external_search_lanes_removed===0));
 assert.equal(r.provider_calls,0);
 assert.equal(r.verified_repairs,0);
 assert.equal(r.measured_latency_ms,null);
 assert.equal(r.measured_cost_usd,null);
});
test('exact memory improves ordering while incomplete, stale and changed identity cannot',()=>{
 const r=runMemoryBenchmark();
 const byId=id=>r.results.find(x=>x.id===id);
 assert.equal(byId('exact_positive').rank_delta,-2);
 for(const id of ['near_miss','incomplete_identity','stale_catalog','volatile_inventory'])assert.equal(byId(id).rank_delta,0);
 assert.equal(byId('no_qualified_candidate').challenger.first_review_candidate_rank,null);
});
test('misleading memory is a regression, not a hidden success',()=>{
 const r=runMemoryBenchmark();
 assert.equal(r.results.find(x=>x.id==='misleading_negative').rank_delta,2);
 assert.equal(r.rank_regressions,1);
 assert.equal(r.improved_rank_cases,2);
 assert.equal(r.promotion_gate,'hold_regression_review');
 assert.equal(r.production_authorized,false);
});
